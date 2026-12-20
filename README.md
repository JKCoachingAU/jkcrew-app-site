# JKCREW Website

Public website build for the JKCREW BMX coaching app prototype.

## Releasing

1. Bump the version string in `app.js`, `index.html`, `sw.js` and `manifest.webmanifest`.
2. Run `node tools/sync-riley-mirror.mjs` so the Riley Chen test copy (`riley-test/`) matches the main app. The test account is sent to that copy after sign-in, so it only sees a release once this has been run.
3. Run the checks in `tests/`, starting with `node tests/smoke.mjs` (it confirms the Riley copy matches the main app).
4. Push to `main` (GitHub Pages deploys it).

The staging copy (`staging/`) is where a release is tried first: `node tools/build-staging-copy.mjs`. It uses its own database ("JKC Staging London") with made-up accounts only. Apply any new migration there first.

The GB Squad copy (`gb/`) is rebuilt separately with `node tools/build-gb-copy.mjs`, after any new database migration has also been applied to the London project.
