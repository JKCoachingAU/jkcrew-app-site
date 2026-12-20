#!/usr/bin/env node
// Builds the separate GB Squad copy of the app into ./gb/.
//
// The GB copy is the same app, connected ONLY to the GB Squad database in
// London (Supabase project llwzamuslyvrcduxnaov, eu-west-2). It never talks to
// the main JKCREW database. Run this after a release when the GB copy should
// pick up the same version:
//
//   node tools/build-gb-copy.mjs
//
// Database changes are separate: any new migration must also be applied to
// the London project before the rebuilt GB copy is published.

import { buildCopy } from "./build-copy.mjs";

buildCopy({
  folder: "gb",
  url: "https://llwzamuslyvrcduxnaov.supabase.co",
  key: "sb_publishable_vWccCJoLCcJbN3DpTsYvag_Q69nquN0",
  name: "JKC Performance App | GB Squad",
  shortName: "JKC GB Squad",
  description: "Private GB Squad copy of the JKC Performance App.",
  cachePrefix: "jkcrew-gb-shell-",
});
