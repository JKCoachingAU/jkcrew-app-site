// Park Finder favourites and trips: real SQL, synthetic identities, isolated
// PostgreSQL (PGlite). Never touches live data.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { PGlite } = require(process.env.JKCREW_PGLITE_PATH || '@electric-sql/pglite');
const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261223230000_park_finder.sql'), 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

(async () => {
  const db = new PGlite();
  let checks = 0;
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  const scalar = async (sql, args = []) => Object.values((await q(sql, args))[0])[0];
  const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };
  const ok = (a, label) => { assert(a, label); checks++; };
  const denied = async (fn, re, label) => { await assert.rejects(fn, re, label); checks++; };
  const actor = async (n, role = 'authenticated') => {
    await db.exec('reset role');
    await q("select set_config('request.jwt.claim.sub', $1, false)", [n ? id(n) : '']);
    await db.exec(`set role ${role}`);
  };
  const stop = (k, extra = {}) => ({ k, n: `Park ${k}`, la: -28.01, lo: 153.4, t: 's', ...extra });
  const fav = (n, key, extra = {}) => q(
    'insert into public.park_favourites (user_id, park_key, country, name, lat, lon, kinds) values ($1,$2,$3,$4,$5,$6,$7)',
    [extra.user || id(n), key, extra.country || 'AU', extra.name ?? 'Nerang Skate Park', extra.lat ?? -27.99, extra.lon ?? 153.33, extra.kinds || 's']);
  const trip = (n, stops, extra = {}) => scalar(
    'insert into public.park_trips (user_id, name, country, start_label, start_lat, start_lon, stops) values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning id',
    [extra.user || id(n), extra.name ?? 'Gold Coast trip', 'AU', extra.start ?? 'Gold Coast', -28.02, 153.4, JSON.stringify(stops)]);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema private;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema public, auth, private to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
      create table public.profiles (id uuid primary key, display_name text);
      insert into public.profiles values ('${id(1)}','Rider One'),('${id(2)}','Rider Two'),('${id(3)}','Parent Three');
    `);
    await db.exec(migration);
    await db.exec(migration); // re-runnable

    // Favourites: only the owner sees and changes them.
    await actor(1);
    await fav(1, 'w123');
    await fav(1, 'n9', { name: 'Pump track', kinds: 'p' });
    eq((await q('select park_key from public.park_favourites order by park_key')).map(r => r.park_key), ['n9', 'w123'], 'Rider sees own favourites');
    await denied(() => fav(1, 'w123'), /duplicate key/, 'A park is a favourite once');
    await denied(() => fav(1, 'w124', { user: id(2) }), /row-level security/, 'Cannot add a favourite for someone else');
    await denied(() => fav(1, 'x1'), /park_key/, 'Park keys are OpenStreetMap ids');
    await denied(() => fav(1, 'w5', { kinds: 'sx' }), /kinds/, 'Kinds are s, p or b');
    await denied(() => fav(1, 'w6', { country: 'FR' }), /country/, 'Only the four countries');
    await denied(() => fav(1, 'w7', { lat: 91 }), /lat/, 'Latitude is checked');
    await denied(() => q("update public.park_favourites set name = 'x'"), /permission denied/, 'Favourites are add/remove only');
    await actor(2);
    eq(await scalar('select count(*)::int from public.park_favourites'), 0, 'Another rider sees none');
    eq((await q("delete from public.park_favourites where park_key = 'w123' returning park_key")).length, 0, 'Another rider cannot remove them');
    await actor(null, 'anon');
    await denied(() => q('select * from public.park_favourites'), /permission denied/, 'Signed-out visitors have no access');
    await denied(() => q('select * from public.park_trips'), /permission denied/, 'Signed-out visitors cannot see trips');

    // Trips: valid shape only, owner only.
    await actor(1);
    const tripId = await trip(1, [stop('w1'), stop('n2', { t: 'sp' }), stop('r3', { t: 'b' })]);
    ok(tripId, 'Rider saves a trip');
    const before = (await q('select created_at, updated_at from public.park_trips where id = $1', [tripId]))[0];
    await denied(() => trip(1, []), /park_trips_stops_valid/, 'A trip needs a park');
    await denied(() => trip(1, Array.from({ length: 11 }, (_, i) => stop(`w${i + 1}`))), /park_trips_stops_valid/, 'Up to 10 parks');
    await denied(() => trip(1, [{ k: 'w1', n: 'A', la: 1, lo: 2 }]), /park_trips_stops_valid/, 'Every stop has its kinds');
    await denied(() => trip(1, [{ ...stop('w1'), home: 'secret' }]), /park_trips_stops_valid/, 'No extra fields in a stop');
    await denied(() => trip(1, [stop('w1', { la: '-28' })]), /park_trips_stops_valid/, 'Coordinates are numbers');
    await denied(() => trip(1, [stop('w1', { lo: 200 })]), /park_trips_stops_valid/, 'Longitude is checked');
    await denied(() => trip(1, [stop('bad')]), /park_trips_stops_valid/, 'Stop keys are OpenStreetMap ids');
    await denied(() => trip(1, [stop('w1', { n: ' ' })]), /park_trips_stops_valid/, 'Stops are named');
    await denied(() => trip(1, [stop('w1')], { name: '   ' }), /park_trips_name_check/, 'Trips are named');
    await denied(() => trip(1, { not: 'an array' }), /park_trips_stops_valid/, 'Stops are a list');
    await denied(() => trip(1, [stop('w1')], { user: id(2) }), /row-level security/, 'Cannot save a trip for someone else');

    await new Promise(resolve => setTimeout(resolve, 15));
    await q("update public.park_trips set name = 'Sunday trip', user_id = $2, created_at = '2000-01-01' where id = $1", [tripId, id(1)]);
    const after = (await q('select name, created_at, updated_at from public.park_trips where id = $1', [tripId]))[0];
    eq(after.name, 'Sunday trip', 'Owner renames the trip');
    eq(after.created_at.getTime(), before.created_at.getTime(), 'Created time cannot be changed');
    ok(after.updated_at > before.updated_at, 'Edits are stamped');
    await q('update public.park_trips set user_id = $2 where id = $1', [tripId, id(2)]);
    eq(await scalar('select user_id from public.park_trips where id = $1', [tripId]), id(1), 'A trip cannot be handed to someone else');

    await actor(2);
    eq(await scalar('select count(*)::int from public.park_trips'), 0, 'Another rider sees no trips');
    eq((await q("update public.park_trips set name = 'mine now' returning id")).length, 0, 'Another rider cannot edit it');
    eq((await q('delete from public.park_trips returning id')).length, 0, 'Another rider cannot delete it');

    // Limits.
    await actor(3);
    for (let i = 0; i < 300; i++) await fav(3, `n${1000 + i}`);
    await denied(() => fav(3, 'n5000'), /up to 300 favourite parks/, 'Favourites stop at 300');
    for (let i = 0; i < 50; i++) await trip(3, [stop('w1')]);
    await denied(() => trip(3, [stop('w1')]), /up to 50 saved trips/, 'Trips stop at 50');
    await actor(1);
    eq(await scalar('select count(*)::int from public.park_trips'), 1, 'Limits are per person');

    // Owner deletes; account removal cascades.
    eq((await q('delete from public.park_trips where id = $1 returning id', [tripId])).length, 1, 'Owner deletes own trip');
    eq((await q("delete from public.park_favourites where park_key = 'n9' returning park_key")).length, 1, 'Owner removes a favourite');
    await db.exec('reset role');
    await q('delete from public.profiles where id = $1', [id(3)]);
    eq(await scalar('select count(*)::int from public.park_favourites where user_id = $1', [id(3)]), 0, 'Favourites go with the account');
    eq(await scalar('select count(*)::int from public.park_trips where user_id = $1', [id(3)]), 0, 'Trips go with the account');

    console.log(`park-finder-db: ${checks} checks passed`);
  } finally {
    await db.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
