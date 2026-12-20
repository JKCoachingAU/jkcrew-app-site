#!/usr/bin/env node
// Builds the staging copy of the app into ./staging/.
//
// Staging is where a new version is tried before it goes live. It is the same
// build as the GB Squad copy (self-hosted fonts, own offline cache, GB welcome),
// connected ONLY to the staging database (Supabase project qvczjvjddtleduzdsyil,
// "JKC Staging London"). That database holds made-up test accounts only: never
// copy real JKCREW or GB Squad data into it.
//
//   node tools/build-staging-copy.mjs
//
// Order for a release: staging first, then the main app, then (after any new
// migration is applied to London) the GB copy.

import { buildCopy } from "./build-copy.mjs";

buildCopy({
  folder: "staging",
  url: "https://qvczjvjddtleduzdsyil.supabase.co",
  // Public anon key for the staging project (safe to publish, like the others).
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF2Y3pqdmpkZHRsZWR1emRzeWlsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc3NzA0NzUsImV4cCI6MjExMzM0NjQ3NX0.9ZdqCgUHJ11RaSvrtTf-tj4m-MvhvkBV1eeusSCLJxE",
  name: "JKC Performance App | STAGING",
  shortName: "JKC Staging",
  description: "Staging copy of the JKC Performance App. Test data only.",
  cachePrefix: "jkcrew-staging-shell-",
  banner: "STAGING · test data only · not the live app",
});
