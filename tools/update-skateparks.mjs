#!/usr/bin/env node
// Builds the Park Finder data: skate parks, pump tracks and BMX tracks in
// Australia, Germany, the USA and the UK, from OpenStreetMap.
//
//   node tools/update-skateparks.mjs --output /tmp/skateparks
//
// Writes AU.json, DE.json, US.json and GB.json. The weekly workflow
// (.github/workflows/update-skateparks.yml) publishes them to the
// `skateparks` data branch, which the app reads. Nothing here touches the
// app's database or any rider's data.
//
// Data © OpenStreetMap contributors, available under the Open Database
// Licence (ODbL 1.0). The app shows that credit wherever parks appear.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const COUNTRIES = ["AU", "DE", "US", "GB"];
// A run that finds fewer parks than this is treated as broken, not published.
export const MINIMUM_PARKS = { AU: 300, DE: 500, US: 1000, GB: 300 };
const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const USER_AGENT = "JKCREW Park Finder weekly import (+https://github.com/JKCoachingAU/jkcrew-app-site)";

export function overpassQuery(iso) {
  if (!COUNTRIES.includes(iso)) throw new Error(`Unknown country ${iso}`);
  return `[out:json][timeout:600][maxsize:1073741824];
area["ISO3166-1"="${iso}"][admin_level=2]->.a;
(
  nwr["leisure"~"^(pitch|track|sports_centre|park)$"]["sport"~"skateboard|bmx|pump_track"](area.a);
  nwr["leisure"="track"]["name"~"[Pp]ump ?[Tt]rack"](area.a);
);
out center tags qt;`;
}

const round = value => Math.round(value * 1e5) / 1e5;
const clean = value => String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

// What a rider can ride there: s = skate park, p = pump track, b = BMX track.
export function kindsOf(tags = {}) {
  const sport = String(tags.sport || "").toLowerCase();
  const name = String(tags.name || "").toLowerCase();
  const pumpName = /pump ?track/.test(name);
  const kinds = new Set();
  if (/skateboard/.test(sport)) kinds.add("s");
  if (/pump_track/.test(sport) || pumpName) kinds.add("p");
  if (/bmx/.test(sport) && !pumpName) kinds.add("b");
  if (!kinds.size) kinds.add("s");
  return ["s", "p", "b"].filter(kind => kinds.has(kind)).join("");
}

// 1 = lit, 2 = indoor.
export function flagsOf(tags = {}) {
  let flags = 0;
  if (/^(yes|24\/7|automatic|sunset-sunrise)$/.test(String(tags.lit || ""))) flags |= 1;
  if (tags.indoor === "yes" || tags.covered === "yes" || /indoor/i.test(String(tags.name || ""))) flags |= 2;
  return flags;
}

// One compact row per park: [key, name, lat, lon, kinds, flags].
// Private or closed places are left out, and a park drawn twice (a point
// and an outline within 60 m, same kinds) appears once.
export function normalise(elements = []) {
  const rows = [];
  for (const element of elements) {
    const tags = element.tags || {};
    if (/^(private|no)$/.test(String(tags.access || ""))) continue;
    if (tags.disused || tags["disused:leisure"] || tags["abandoned:leisure"]) continue;
    const lat = element.lat ?? element.center?.lat;
    const lon = element.lon ?? element.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const prefix = { node: "n", way: "w", relation: "r" }[element.type];
    if (!prefix || !Number.isSafeInteger(element.id)) continue;
    rows.push([`${prefix}${element.id}`, clean(tags.name), round(lat), round(lon), kindsOf(tags), flagsOf(tags)]);
  }
  // Outlines and named parks win over loose points.
  const rank = row => (row[0][0] === "n" ? 0 : 2) + (row[1] ? 1 : 0);
  rows.sort((a, b) => rank(b) - rank(a) || a[0].localeCompare(b[0]));
  const kept = [], cells = new Map();
  const near = (a, b) => {
    const dLat = (a[2] - b[2]) * 111320, dLon = (a[3] - b[3]) * 111320 * Math.cos(a[2] * Math.PI / 180);
    return dLat * dLat + dLon * dLon < 60 * 60;
  };
  for (const row of rows) {
    const cx = Math.floor(row[2] * 1000), cy = Math.floor(row[3] * 1000);
    let duplicate = false;
    for (let x = cx - 1; x <= cx + 1 && !duplicate; x++) for (let y = cy - 1; y <= cy + 1 && !duplicate; y++) {
      duplicate = (cells.get(`${x}:${y}`) || []).some(other => other[4] === row[4] && near(other, row));
    }
    if (duplicate) continue;
    kept.push(row);
    const key = `${cx}:${cy}`;
    cells.set(key, [...(cells.get(key) || []), row]);
  }
  return kept.sort((a, b) => a[2] - b[2] || a[3] - b[3]);
}

export function snapshot(iso, parks, checkedAt = new Date().toISOString()) {
  return {
    schemaVersion: 1,
    country: iso,
    checkedAt,
    attribution: "© OpenStreetMap contributors",
    licence: "ODbL-1.0",
    fields: ["key", "name", "lat", "lon", "kinds", "flags"],
    parks,
  };
}

export function validate(data) {
  if (data?.schemaVersion !== 1 || !COUNTRIES.includes(data.country) || !Array.isArray(data.parks)) throw new Error("Unsupported park snapshot");
  if (data.parks.length < MINIMUM_PARKS[data.country]) throw new Error(`${data.country}: only ${data.parks.length} parks found, expected at least ${MINIMUM_PARKS[data.country]}`);
  for (const row of data.parks) {
    const [key, name, lat, lon, kinds, flags] = row;
    if (row.length !== 6 || !/^[nwr]\d{1,15}$/.test(key) || typeof name !== "string" || name.length > 120
      || !(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180) || !/^[spb]{1,3}$/.test(kinds) || !Number.isInteger(flags)) {
      throw new Error(`${data.country}: invalid park row ${JSON.stringify(row)}`);
    }
  }
  return data;
}

async function fetchCountry(iso) {
  let lastError;
  for (const endpoint of ENDPOINTS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": USER_AGENT },
          body: "data=" + encodeURIComponent(overpassQuery(iso)),
          signal: AbortSignal.timeout(660_000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(endpoint).host}`);
        const json = await response.json();
        if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new Error(json.remark);
        return json.elements || [];
      } catch (error) {
        lastError = error;
        console.warn(`${iso}: ${error.message} (attempt ${attempt})`);
        await new Promise(resolve => setTimeout(resolve, 60_000));
      }
    }
  }
  throw lastError;
}

async function main() {
  const index = process.argv.indexOf("--output");
  const output = index > 0 ? process.argv[index + 1] : null;
  if (!output) throw new Error("Usage: node tools/update-skateparks.mjs --output <folder>");
  mkdirSync(output, { recursive: true });
  for (const iso of COUNTRIES) {
    const elements = await fetchCountry(iso);
    const data = validate(snapshot(iso, normalise(elements)));
    writeFileSync(join(output, `${iso}.json`), JSON.stringify(data));
    console.log(`${iso}: ${data.parks.length} parks (${elements.length} map features)`);
    await new Promise(resolve => setTimeout(resolve, 15_000)); // be gentle with Overpass
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exit(1); });
}
