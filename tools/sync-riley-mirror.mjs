#!/usr/bin/env node
// Rebuilds ./riley-test/, the copy of the app that the Riley Chen test account
// is sent to straight after sign-in (see RILEY_TEST_ACCOUNT_ID in app.js).
//
// The test copy must match the main app at EVERY release, otherwise the test
// account keeps running an old version and never sees new features. Run this
// after bumping the version and before committing a release:
//
//   node tools/sync-riley-mirror.mjs
//
// The copy is identical to the main app except for its own offline cache name,
// so the two installed apps on the same web address never share a cache.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "riley-test");

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);

// Front-end files at the top level of the site.
let copied = 0;
for (const name of readdirSync(ROOT)) {
  const path = join(ROOT, name);
  if (!statSync(path).isFile()) continue;
  if (/\.(js|css)$/.test(name) || ["index.html", "privacy.html", "manifest.webmanifest"].includes(name)) { cpSync(path, join(OUT, name)); copied += 1; }
}

// Public folders the app loads at runtime. Fonts in vendor/fonts are only used by the GB copy.
cpSync(join(ROOT, "icons"), join(OUT, "icons"), { recursive: true });
cpSync(join(ROOT, "vendor"), join(OUT, "vendor"), { recursive: true, filter: (source) => !source.startsWith(join(ROOT, "vendor", "fonts")) });
mkdirSync(join(OUT, "data"));
cpSync(join(ROOT, "data", "uci-rankings.json"), join(OUT, "data", "uci-rankings.json"));

// Only the Bike Garage photos the app actually uses (listed in sw.js).
const worker = readFileSync(join(ROOT, "sw.js"), "utf8");
const photos = [...new Set(worker.match(/\.\/images\/bike-garage\/[A-Za-z0-9-]+\.webp/g) || [])];
if (!photos.length) throw new Error("No Bike Garage photos found in sw.js");
for (const photo of photos) {
  const to = join(OUT, photo);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(join(ROOT, photo), to);
}

// Its own offline cache, separate from the main app on the same web address.
const mainPrefix = 'const CACHE_PREFIX = "jkcrew-shell-";';
if (worker.split(mainPrefix).length - 1 !== 1) throw new Error("sw.js: expected exactly one main cache prefix line");
writeFileSync(join(OUT, "sw.js"), worker.replace(mainPrefix, 'const CACHE_PREFIX = "jkcrew-riley-shell-";'));

// Final checks: every file the offline shell lists must exist in the copy, and
// the app files must be byte-for-byte the same as the main app.
const missing = [...new Set(worker.match(/"\.\/[^"?]+(?:\?[^"]*)?"/g) || [])]
  .map((entry) => entry.slice(3, -1).split("?")[0])
  .filter((file) => file && !existsSync(join(OUT, file)));
if (missing.length) throw new Error(`Listed in sw.js but missing from riley-test: ${missing.join(", ")}`);
for (const file of ["app.js", "index.html", "styles.css", "manifest.webmanifest"]) {
  if (readFileSync(join(OUT, file), "utf8") !== readFileSync(join(ROOT, file), "utf8")) throw new Error(`${file} differs between the main app and riley-test`);
}
const version = readFileSync(join(OUT, "app.js"), "utf8").match(/RELEASE_VERSION = "([^"]+)"/)?.[1] || "unknown";
console.log(`Riley test copy rebuilt in riley-test/ (${copied} app files, ${photos.length} garage photos). Version ${version}.`);
