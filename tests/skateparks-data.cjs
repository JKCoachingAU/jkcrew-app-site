// Park Finder data: the OpenStreetMap normaliser and the snapshot validator,
// on hand-written map features. No network.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const tool = await import(pathToFileURL(path.join(__dirname, '..', 'tools/update-skateparks.mjs')).href);
  let checks = 0;
  const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };
  const throws = (fn, re, label) => { assert.throws(fn, re, label); checks++; };

  eq(tool.kindsOf({ sport: 'skateboard' }), 's', 'Skate park');
  eq(tool.kindsOf({ sport: 'skateboard;bmx' }), 'sb', 'Skate and BMX');
  eq(tool.kindsOf({ sport: 'bmx', name: 'Leppington Pump Track' }), 'p', 'A BMX-tagged pump track is a pump track');
  eq(tool.kindsOf({ sport: 'pump_track' }), 'p', 'Pump track tag');
  eq(tool.kindsOf({ sport: 'bmx' }), 'b', 'BMX track');
  eq(tool.kindsOf({ leisure: 'track', name: 'Pumptrack Mitte' }), 'p', 'Pump track by name');
  eq(tool.flagsOf({ lit: 'yes' }), 1, 'Lit');
  eq(tool.flagsOf({ indoor: 'yes' }), 2, 'Indoor');
  eq(tool.flagsOf({ lit: 'yes', covered: 'yes' }), 3, 'Lit and covered');
  eq(tool.flagsOf({ lit: 'no' }), 0, 'Not lit');

  const rows = tool.normalise([
    { type: 'way', id: 11, center: { lat: -33.888396, lon: 150.883284 }, tags: { leisure: 'pitch', sport: 'skateboard', name: '  Bonnyrigg\nSkatepark ' } },
    { type: 'node', id: 12, lat: -33.88842, lon: 150.88331, tags: { leisure: 'pitch', sport: 'skateboard' } },
    { type: 'node', id: 13, lat: -33.88842, lon: 150.88331, tags: { leisure: 'track', sport: 'bmx', name: 'Pump track' } },
    { type: 'node', id: 14, lat: -33.9, lon: 150.9, tags: { leisure: 'pitch', sport: 'skateboard', access: 'private' } },
    { type: 'node', id: 15, lat: -33.9, lon: 150.9, tags: { 'disused:leisure': 'pitch', sport: 'skateboard' } },
    { type: 'way', id: 16, tags: { leisure: 'pitch', sport: 'skateboard' } },
    { type: 'area', id: 17, lat: 1, lon: 1, tags: { sport: 'skateboard' } },
    { type: 'relation', id: 18, center: { lat: 52.46, lon: 13.57 }, tags: { leisure: 'pitch', sport: 'skateboard;bmx', name: 'Mellowpark', lit: 'yes' } },
  ]);
  eq(rows, [
    ['n13', 'Pump track', -33.88842, 150.88331, 'p', 0],
    ['w11', 'Bonnyrigg Skatepark', -33.8884, 150.88328, 's', 0],
    ['r18', 'Mellowpark', 52.46, 13.57, 'sb', 1],
  ], 'Duplicates, private, disused and unplaced features are dropped; names are cleaned');

  const good = tool.snapshot('AU', Array.from({ length: 300 }, (_, i) => [`n${i + 1}`, '', -28, 153, 's', 0]), '2026-12-23T00:00:00Z');
  eq(tool.validate(good).parks.length, 300, 'A full snapshot validates');
  throws(() => tool.validate({ ...good, parks: good.parks.slice(1) }), /only 299 parks/, 'A thin run is refused');
  throws(() => tool.validate({ ...good, parks: [...good.parks, ['n0', '<b>', 95, 1, 's', 0]] }), /invalid park row/, 'Bad coordinates are refused');
  throws(() => tool.validate({ ...good, country: 'FR' }), /Unsupported/, 'Unknown countries are refused');
  throws(() => tool.overpassQuery('FR'), /Unknown country/, 'Only the four countries are queried');
  eq(/ISO3166-1"="GB"/.test(tool.overpassQuery('GB')), true, 'The UK is queried by its ISO code');

  console.log(`skateparks-data: ${checks} checks passed`);
})().catch(error => { console.error(error); process.exit(1); });
