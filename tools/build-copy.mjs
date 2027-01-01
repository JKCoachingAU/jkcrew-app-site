// Shared builder for the separate copies of the app (GB Squad, staging).
//
// A copy is the same app connected ONLY to its own database. It never talks to
// the main JKCREW database. See build-gb-copy.mjs and build-staging-copy.mjs.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const MAIN_REF = "soanwttlorlgdfrzbvtp";

// Replace text that must appear exactly `count` times, so a future change to
// the app cannot silently leave the GB copy pointing somewhere else.
function replaceExactIn(OUT, file, find, replacement, count = 1) {
  const path = join(OUT, file);
  const text = readFileSync(path, "utf8");
  const matches = typeof find === "string" ? text.split(find).length - 1 : (text.match(new RegExp(find.source, find.flags.includes("g") ? find.flags : `${find.flags}g`)) || []).length;
  if (matches !== count) throw new Error(`${file}: expected ${count} match(es) for ${find}, found ${matches}`);
  const next = typeof find === "string" ? text.split(find).join(replacement) : text.replace(new RegExp(find.source, find.flags.includes("g") ? find.flags : `${find.flags}g`), replacement);
  writeFileSync(path, next);
}

export function buildCopy({ folder, url, key, name, shortName, description, cachePrefix, banner = "" }) {
  const OUT = join(ROOT, folder);
  const replaceExact = (file, find, replacement, count = 1) => replaceExactIn(OUT, file, find, replacement, count);

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT);

  // Front-end files at the top level of the site.
  for (const name of readdirSync(ROOT)) {
    const path = join(ROOT, name);
    if (!statSync(path).isFile()) continue;
    if (/\.(js|css)$/.test(name) || ["index.html", "privacy.html", "manifest.webmanifest"].includes(name)) cpSync(path, join(OUT, name));
  }

  // Public folders the app loads at runtime.
  for (const folder of ["vendor", "icons", "data"]) cpSync(join(ROOT, folder), join(OUT, folder), { recursive: true });

  // Only the Bike Garage photos the app actually uses (listed in sw.js).
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");
  const photos = [...new Set(sw.match(/\.\/images\/bike-garage\/[A-Za-z0-9-]+\.webp/g) || [])];
  if (!photos.length) throw new Error("No Bike Garage photos found in sw.js");
  for (const photo of photos) {
    const from = join(ROOT, photo);
    const to = join(OUT, photo);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
  }

  // 1. Connect to the London database only.
  replaceExact("app.js", /const SUPABASE_URL = "https:\/\/[a-z0-9]+\.supabase\.co";/, `const SUPABASE_URL = "${url}";`);
  replaceExact("app.js", /const SUPABASE_KEY = "sb_publishable_[A-Za-z0-9_-]+";/, `const SUPABASE_KEY = "${key}";`);
  replaceExact("index.html", `<link rel="preconnect" href="https://${MAIN_REF}.supabase.co" crossorigin>`, `<link rel="preconnect" href="${url}" crossorigin>`);

  // 1b. GB Squad members get a one-time welcome banner on their first sign-in.
  replaceExact("app.js", "const GB_SQUAD_COPY = false;", "const GB_SQUAD_COPY = true;");

  // 2. The arcade game is shared with the main site, one folder up.
  replaceExact("app.js", "const yardFromRiley = /\\/riley-test(?:\\/index\\.html)?\\/?$/.test(window.location.pathname);", "const yardFromRiley = true; // GB copy: game files live one folder up.");

  // 3. A separate installed app with its own name, kept out of search engines.
  replaceExact("index.html", "<title>JK Coaching | BMX Progression</title>", `<title>${name}</title>\n  <meta name="robots" content="noindex, nofollow">\n  <meta name="referrer" content="strict-origin-when-cross-origin">`);
  replaceExact("index.html", '<meta name="apple-mobile-web-app-title" content="JK Coaching">', `<meta name="apple-mobile-web-app-title" content="${shortName}">`);
  replaceExact("index.html", '<meta name="application-name" content="JK Coaching">', `<meta name="application-name" content="${shortName}">`);
  replaceExact("index.html", "Install JK Coaching</button>", `Install ${shortName}</button>`);
  const manifest = JSON.parse(readFileSync(join(OUT, "manifest.webmanifest"), "utf8"));
  manifest.name = name;
  manifest.short_name = shortName;
  manifest.description = description;
  writeFileSync(join(OUT, "manifest.webmanifest"), `${JSON.stringify(manifest, null, 2)}\n`);

  // 3b. Fonts are served from this site (vendor/fonts), so the GB copy never
  //     sends visitors' IP addresses to Google Fonts.
  replaceExact("index.html", /\s*<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">/, "");
  replaceExact("index.html", /\s*<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>/, "");
  replaceExact("index.html", /<link media="print" onload="this\.media='all'" href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]+" rel="stylesheet">/, '<link rel="stylesheet" href="vendor/fonts/fonts.css">');

  // 4. Its own offline cache and notification handling, separate from the main app
  //    on the same web address.
  replaceExact("sw.js", 'const CACHE_PREFIX = "jkcrew-shell-";', `const CACHE_PREFIX = "${cachePrefix}";`);
  replaceExact("sw.js", "const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);", "const existing = clients.find((client) => client.url.startsWith(self.registration.scope));");

  // Final check: nothing in the GB copy may reference the main database.
  const leftovers = [];
  (function scan(dir) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { scan(path); continue; }
      if (!/\.(js|css|html|json|webmanifest)$/.test(name)) continue;
      const text = readFileSync(path, "utf8");
      if (text.includes(MAIN_REF) || text.includes("sb_publishable_Y93G0kTt") || /fonts\.(googleapis|gstatic)\.com/.test(text)) leftovers.push(path.slice(ROOT.length + 1));
    }
  })(OUT);
  if (leftovers.length) throw new Error(`Main database or Google Fonts still referenced in: ${leftovers.join(", ")}`);
  if (!existsSync(join(OUT, "sw.js"))) throw new Error("sw.js missing from the GB copy");

  if (banner) {
      replaceExact("index.html", "</body>", `<div style="position:fixed;left:0;right:0;bottom:0;z-index:2147483647;padding:4px 8px;background:#ffb300;color:#000;font:700 12px/1.3 system-ui,sans-serif;text-align:center;pointer-events:none">${banner}</div>\n</body>`);
    }

    console.log(`${shortName} copy built in ${folder}/ (${photos.length} garage photos). Connected only to ${url}.`);
}
