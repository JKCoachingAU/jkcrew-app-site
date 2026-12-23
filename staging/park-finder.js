// Park Finder (Shred Zone): skate parks, pump tracks and BMX tracks near a
// rider, their favourite parks, and trips that string a few parks into one
// ride day.
//
// Parks: OpenStreetMap data (© OpenStreetMap contributors, ODbL), published
// weekly to the `skateparks` data branch by tools/update-skateparks.mjs.
// Favourites and trips: public.park_favourites / public.park_trips, private to
// the signed-in person. "Near me" uses the device location on this screen
// only. It is never sent anywhere, and a trip started from it is saved with a
// position rounded to about 1 km.
(function (global) {
  'use strict';
  const FEED = 'https://raw.githubusercontent.com/JKCoachingAU/jkcrew-app-site/skateparks/';
  const COUNTRIES = [['AU', 'Australia'], ['DE', 'Germany'], ['US', 'USA'], ['GB', 'UK']];
  const PLACES = {
    AU: [['Gold Coast', -28.0167, 153.4000], ['Brisbane', -27.4698, 153.0251], ['Sydney', -33.8688, 151.2093], ['Western Sydney', -33.8150, 150.9900], ['Melbourne', -37.8136, 144.9631], ['Adelaide', -34.9285, 138.6007], ['Perth', -31.9505, 115.8605], ['Canberra', -35.2809, 149.1300]],
    DE: [['Berlin', 52.5200, 13.4050], ['Hamburg', 53.5511, 9.9937], ['Munich', 48.1351, 11.5820], ['Cologne', 50.9375, 6.9603], ['Frankfurt', 50.1109, 8.6821], ['Stuttgart', 48.7758, 9.1829]],
    US: [['Los Angeles', 34.0522, -118.2437], ['San Diego', 32.7157, -117.1611], ['San Francisco', 37.7749, -122.4194], ['Portland', 45.5152, -122.6784], ['New York', 40.7128, -74.0060], ['Philadelphia', 39.9526, -75.1652], ['Austin', 30.2672, -97.7431], ['Denver', 39.7392, -104.9903]],
    GB: [['London', 51.5072, -0.1276], ['Manchester', 53.4808, -2.2426], ['Bristol', 51.4545, -2.5879], ['Birmingham', 52.4862, -1.8904], ['Leeds', 53.8008, -1.5491], ['Glasgow', 55.8642, -4.2518]],
  };
  const KIND = { s: 'Skate park', p: 'Pump track', b: 'BMX track' };
  const KIND_FILTERS = [['all', 'All'], ['s', 'Skate parks'], ['p', 'Pump tracks'], ['b', 'BMX']];
  const RADII = [10, 25, 50, 100];
  const MAX_STOPS = 10;
  const PAGE = 40;
  const PREFS = 'jkcrew-park-finder';

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  function km(a, b) {
    const r = Math.PI / 180, dLat = (b.la - a.la) * r, dLon = (b.lo - a.lo) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.la * r) * Math.cos(b.la * r) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  const fmtKm = d => (d < 10 ? d.toFixed(1) : Math.round(d).toLocaleString('en-AU')) + ' km';
  const parkName = p => p.n || KIND[p.t[0]] || 'Park';
  const round2 = v => Math.round(v * 100) / 100;

  function nearestOrder(stops, start) {
    const left = stops.slice(), out = [];
    let here = start;
    while (left.length) {
      let best = 0;
      left.forEach((stop, i) => { if (km(here, stop) < km(here, left[best])) best = i; });
      here = left.splice(best, 1)[0];
      out.push(here);
    }
    return out;
  }
  function routeKm(stops, start) {
    let here = start, total = 0;
    const legs = stops.map(stop => { const d = km(here, stop); total += d; here = stop; return d; });
    return { legs, total };
  }
  function mapsUrl(stops, start) {
    if (!stops.length) return '';
    const at = p => `${p.la},${p.lo}`;
    const url = new URL('https://www.google.com/maps/dir/');
    url.searchParams.set('api', '1');
    if (start && !start.mine) url.searchParams.set('origin', at(start));
    url.searchParams.set('destination', at(stops[stops.length - 1]));
    if (stops.length > 1) url.searchParams.set('waypoints', stops.slice(0, -1).map(at).join('|'));
    url.searchParams.set('travelmode', 'driving');
    return url.href;
  }
  const directionsUrl = p => `https://www.google.com/maps/dir/?api=1&destination=${p.la},${p.lo}`;
  const stopFromPark = p => ({ k: p.k, n: parkName(p).slice(0, 120), la: p.la, lo: p.lo, t: p.t });
  const parkFromStop = (s, c) => ({ k: s.k, n: s.n, la: s.la, lo: s.lo, t: s.t, f: 0, c });

  const feeds = {};
  function loadCountry(iso, base, fetchImpl) {
    const key = base + iso;
    if (!feeds[key]) {
      feeds[key] = fetchImpl(`${base}${iso}.json`, { cache: 'no-cache' })
        .then(response => { if (!response.ok) throw new Error(`Parks HTTP ${response.status}`); return response.json(); })
        .then(data => {
          if (data?.schemaVersion !== 1 || data.country !== iso || !Array.isArray(data.parks)) throw new Error('Unsupported park data');
          const parks = [];
          for (const row of data.parks) {
            const [k, n, la, lo, t, f] = Array.isArray(row) ? row : [];
            if (!/^[nwr]\d{1,15}$/.test(k) || !(la >= -90 && la <= 90) || !(lo >= -180 && lo <= 180) || !/^[spb]{1,3}$/.test(t)) continue;
            parks.push({ k, n: typeof n === 'string' ? n.slice(0, 120) : '', la, lo, t, f: Number(f) || 0, c: iso });
          }
          return { parks, checkedAt: data.checkedAt };
        })
        .catch(error => { delete feeds[key]; throw error; });
    }
    return feeds[key];
  }

  const ICON = {
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.2-4.4-9.2-8.8C1.4 8.5 3.4 4.8 7 4.8c2 0 3.4 1 5 2.8 1.6-1.8 3-2.8 5-2.8 3.6 0 5.6 3.7 4.2 6.9-2 4.4-9.2 8.8-9.2 8.8Z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    tick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 21 3l-8.5 18-2-7.5Z"/></svg>',
    up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    locate: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/><circle cx="12" cy="12" r="7.5"/></svg>',
  };
  const TONE = { s: '#25ddc7', p: '#ffcf5c', b: '#ff7ab6' };

  function mount(options) {
    const { root, client, userId, headHtml = '', onBack } = options;
    const base = options.feedBase || FEED;
    const fetchImpl = options.fetch || global.fetch.bind(global);
    const geo = options.geolocation === undefined ? global.navigator?.geolocation : options.geolocation;
    let prefs = {};
    try { prefs = JSON.parse(global.localStorage.getItem(PREFS) || '{}') || {}; } catch (error) { prefs = {}; }
    const startCountry = PLACES[prefs.country] ? prefs.country : 'AU';
    const startPlace = PLACES[startCountry][Number(prefs.place)] ? Number(prefs.place) : 0;
    const place = (iso, i) => { const [label, la, lo] = PLACES[iso][i]; return { label, la, lo, mine: false }; };
    const st = {
      country: startCountry, place: startPlace, centre: place(startCountry, startPlace),
      kind: 'all', radius: 25, query: '', tab: 'find', limit: PAGE, hl: '',
      parks: null, checkedAt: '', loadError: false,
      favs: new Map(), trips: [], listsReady: false, listsError: false,
      draft: { id: null, name: '', stops: [], start: null, country: null },
      status: '', pendingDelete: '', busy: false, locating: false,
    };

    root.innerHTML = `<section class="park-finder-page">${headHtml}
      <div class="pf-controls">
        <div class="pf-countries" role="group" aria-label="Country" data-pf-countries></div>
        <div class="pf-where">
          <label class="pf-visually-hidden" for="pf-place">Parks near</label>
          <select id="pf-place" data-pf-place></select>
          <button class="pf-locate" type="button" data-pf-locate>${ICON.locate}<span>Near me</span></button>
        </div>
        <label class="pf-visually-hidden" for="pf-search">Search parks</label>
        <input id="pf-search" class="pf-search" type="search" placeholder="Search parks by name" autocomplete="off" enterkeyhint="search" maxlength="60" data-pf-search>
        <div class="pf-chips" role="group" aria-label="Park type" data-pf-kinds></div>
        <div class="pf-chips" role="group" aria-label="Distance" data-pf-radii></div>
      </div>
      <div class="pf-tabs" role="tablist" aria-label="Park Finder">
        <button type="button" role="tab" data-pf-tab="find">Find</button>
        <button type="button" role="tab" data-pf-tab="favs">Favourites <b data-pf-count="favs">0</b></button>
        <button type="button" role="tab" data-pf-tab="trips">Trips <b data-pf-count="trips">0</b></button>
      </div>
      <p class="pf-status" role="status" aria-live="polite" data-pf-status></p>
      <div class="pf-body">
        <div class="pf-mapbox"><svg class="pf-map" role="img" aria-label="Map of the parks around you" data-pf-map></svg><p class="pf-map-cap" data-pf-cap></p></div>
        <div class="pf-results" data-pf-results></div>
      </div>
      <p class="pf-credit">Park data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, updated weekly. A missing park can be added on OpenStreetMap and shows here within about a week.</p>
    </section>`;
    const page = root.querySelector('.park-finder-page');
    const $ = selector => page.querySelector(selector);
    const alive = () => page.isConnected;
    page.querySelector('[data-pf-back]')?.addEventListener('click', () => onBack?.());

    function savePrefs() {
      try { global.localStorage.setItem(PREFS, JSON.stringify({ country: st.country, place: st.place })); } catch (error) { /* private mode */ }
    }
    function setStatus(text) { st.status = text; const el = $('[data-pf-status]'); if (el) el.textContent = text; }

    // ---------- controls ----------
    function drawControls() {
      $('[data-pf-countries]').innerHTML = COUNTRIES.map(([iso, name]) => `<button type="button" data-pf-country="${iso}" aria-pressed="${st.country === iso}" aria-label="${name}">${iso === 'GB' ? 'UK' : iso}</button>`).join('');
      $('[data-pf-place]').innerHTML = (st.centre.mine ? '<option value="me" selected>Near me</option>' : '')
        + PLACES[st.country].map(([label], i) => `<option value="${i}"${!st.centre.mine && st.place === i ? ' selected' : ''}>Near ${esc(label)}</option>`).join('');
      $('[data-pf-locate]').disabled = !geo || st.locating;
      $('[data-pf-locate] span').textContent = st.locating ? 'Finding you…' : 'Near me';
      $('[data-pf-kinds]').innerHTML = KIND_FILTERS.map(([kind, label]) => `<button type="button" class="pf-chip" data-pf-kind="${kind}" aria-pressed="${st.kind === kind}">${kind === 'all' ? '' : `<i style="background:${TONE[kind]}"></i>`}${label}</button>`).join('');
      $('[data-pf-radii]').innerHTML = RADII.map(r => `<button type="button" class="pf-chip" data-pf-radius="${r}" aria-pressed="${st.radius === r}"${st.query ? ' disabled' : ''}>${r} km</button>`).join('');
      page.querySelectorAll('[data-pf-tab]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.pfTab === st.tab)));
      $('[data-pf-count="favs"]').textContent = st.favs.size;
      $('[data-pf-count="trips"]').textContent = st.trips.length;
      page.classList.toggle('pf-trips-view', st.tab === 'trips');
    }

    // ---------- lists ----------
    function visible() {
      if (!st.parks) return [];
      const q = st.query.trim().toLowerCase();
      const out = [];
      for (const p of st.parks) {
        if (st.kind !== 'all' && !p.t.includes(st.kind)) continue;
        if (q) { if (!(p.n.toLowerCase().includes(q) || KIND[p.t[0]].toLowerCase().includes(q))) continue; }
        const d = km(st.centre, p);
        if (!q && d > st.radius) continue;
        out.push({ p, d });
      }
      return out.sort((a, b) => a.d - b.d);
    }
    function tags(p) {
      return p.t.split('').map(kind => `<span class="pf-tag pf-tag--${kind}">${KIND[kind]}</span>`).join('')
        + (p.f & 1 ? '<span class="pf-tag">Lights</span>' : '') + (p.f & 2 ? '<span class="pf-tag">Indoor</span>' : '');
    }
    function card({ p, d }) {
      const fav = st.favs.has(p.k), inTrip = st.draft.stops.some(s => s.k === p.k), name = parkName(p);
      return `<article class="pf-card${st.hl === p.k ? ' is-highlighted' : ''}" data-pf-card="${esc(p.k)}">
        <div class="pf-card__main"><h3>${esc(name)}</h3><div class="pf-tags">${tags(p)}</div></div>
        <div class="pf-card__side">
          <span class="pf-km">${d === null ? esc(p.c === 'GB' ? 'UK' : p.c) : fmtKm(d)}</span>
          <div class="pf-card__actions">
            <button type="button" class="pf-icon pf-icon--fav" data-pf-fav="${esc(p.k)}" aria-pressed="${fav}" aria-label="${fav ? 'Remove' : 'Save'} ${esc(name)} ${fav ? 'from' : 'to'} favourites"${st.listsReady ? '' : ' disabled'}>${ICON.heart}</button>
            <button type="button" class="pf-icon" data-pf-add="${esc(p.k)}" aria-pressed="${inTrip}" aria-label="${inTrip ? 'Take' : 'Add'} ${esc(name)} ${inTrip ? 'out of' : 'to'} your trip">${inTrip ? ICON.tick : ICON.plus}</button>
            <a class="pf-icon" href="${esc(directionsUrl(p))}" target="_blank" rel="noopener noreferrer" aria-label="Directions to ${esc(name)}">${ICON.go}</a>
          </div>
        </div>
      </article>`;
    }
    function tray() {
      const n = st.draft.stops.length;
      if (!n || st.tab === 'trips') return '';
      const r = routeKm(st.draft.stops, st.draft.start);
      return `<div class="pf-tray"><span><strong>${n} park${n > 1 ? 's' : ''}</strong> in your trip · ${fmtKm(r.total)}</span><button type="button" class="pf-btn" data-pf-goto="trips">Plan trip →</button></div>`;
    }
    function drawFind() {
      const results = $('[data-pf-results]');
      if (st.loadError) { results.innerHTML = `<div class="pf-empty" role="alert"><strong>Couldn't load parks</strong><p>Check your connection and try again.</p><button type="button" class="pf-btn" data-pf-retry>Try again</button></div>`; return; }
      if (!st.parks) { results.innerHTML = '<div class="pf-empty pf-loading" role="status">Loading parks…</div>'; return; }
      const list = visible();
      if (!list.length) {
        const wider = RADII.find(r => r > st.radius);
        results.innerHTML = tray() + `<div class="pf-empty">${st.query ? `No parks called “${esc(st.query)}” in ${esc(COUNTRIES.find(c => c[0] === st.country)[1])}.` : `No ${st.kind === 'all' ? 'parks' : esc(KIND[st.kind].toLowerCase() + 's')} within ${st.radius} km of ${esc(st.centre.label)}.`}${wider && !st.query ? `<button type="button" class="pf-btn pf-btn--ghost" data-pf-radius="${wider}">Look within ${wider} km</button>` : ''}</div>`;
        return;
      }
      const shown = list.slice(0, st.limit);
      results.innerHTML = tray() + `<p class="pf-summary"><strong>${list.length}</strong> ${list.length === 1 ? 'park' : 'parks'} ${st.query ? 'found' : `within ${st.radius} km`}</p>`
        + shown.map(card).join('')
        + (list.length > shown.length ? `<button type="button" class="pf-btn pf-btn--ghost pf-more" data-pf-more>Show ${Math.min(PAGE, list.length - shown.length)} more</button>` : '');
    }
    function drawFavs() {
      const results = $('[data-pf-results]');
      if (!st.listsReady) { results.innerHTML = `<div class="pf-empty">${st.listsError ? 'Couldn’t load your favourites. Check your connection and try again.' : 'Loading your favourites…'}</div>`; return; }
      const list = [...st.favs.values()].map(p => ({ p, d: p.c === st.country ? km(st.centre, p) : null }))
        .sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9) || parkName(a.p).localeCompare(parkName(b.p)));
      results.innerHTML = tray() + (list.length ? list.map(card).join('') : '<div class="pf-empty">Tap the heart on any park to keep it here.</div>');
    }
    function drawTrips() {
      const results = $('[data-pf-results]');
      const D = st.draft, n = D.stops.length;
      const r = n ? routeKm(D.stops, D.start) : { legs: [], total: 0 };
      const editing = D.id && st.trips.some(t => t.id === D.id);
      const stops = D.stops.map((s, i) => `<li><span class="pf-num">${i + 1}</span>
        <div class="pf-stop"><strong>${esc(s.n)}</strong><span>${fmtKm(r.legs[i])} from ${i ? `stop ${i}` : esc(D.start.label)}</span></div>
        <div class="pf-stop__actions">
          <button type="button" class="pf-icon" data-pf-move="${i}" data-pf-dir="-1" aria-label="Move ${esc(s.n)} earlier"${i ? '' : ' disabled'}>${ICON.up}</button>
          <button type="button" class="pf-icon" data-pf-move="${i}" data-pf-dir="1" aria-label="Move ${esc(s.n)} later"${i < n - 1 ? '' : ' disabled'}>${ICON.down}</button>
          <button type="button" class="pf-icon" data-pf-remove="${i}" aria-label="Take ${esc(s.n)} out of the trip">${ICON.x}</button>
        </div></li>`).join('');
      const saved = st.trips.map(t => {
        const tr = routeKm(t.stops, t.start);
        return `<div class="pf-trip${t.id === D.id ? ' is-open' : ''}"><div><h3>${esc(t.name)}</h3><p>${t.stops.length} ${t.stops.length === 1 ? 'park' : 'parks'} · ${fmtKm(tr.total)} · from ${esc(t.start.label)}</p></div>
          <div class="pf-trip__actions"><button type="button" class="pf-btn pf-btn--ghost" data-pf-open="${esc(t.id)}">Open</button><button type="button" class="pf-btn pf-btn--ghost pf-btn--danger" data-pf-delete="${esc(t.id)}">${st.pendingDelete === t.id ? 'Tap again to delete' : 'Delete'}</button></div></div>`;
      }).join('');
      const link = n ? mapsUrl(D.stops, D.start) : '';
      results.innerHTML = `<section class="pf-plan" aria-labelledby="pf-plan-title">
          <h2 id="pf-plan-title">${editing ? 'Edit trip' : 'Plan a trip'}${n ? ` <span>${n} ${n === 1 ? 'park' : 'parks'}</span>` : ''}</h2>
          ${n ? `<ol class="pf-stops">${stops}</ol>
          <div class="pf-totals"><div><strong>${fmtKm(r.total)}</strong>as the crow flies</div><div><strong>${n}</strong>${n === 1 ? 'park' : 'parks'}</div></div>
          <div class="pf-actions"><button type="button" class="pf-btn pf-btn--ghost" data-pf-order${n < 2 ? ' disabled' : ''}>Best order</button><a class="pf-btn pf-btn--ghost" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open route in maps →</a></div>
          <label class="pf-label" for="pf-trip-name">Trip name</label>
          <div class="pf-actions"><input id="pf-trip-name" class="pf-input" type="text" maxlength="60" value="${esc(D.name)}" placeholder="${esc(D.start.label)} trip" data-pf-trip-name><button type="button" class="pf-btn" data-pf-save${st.busy || !st.listsReady ? ' disabled' : ''}>${editing ? 'Save changes' : 'Save trip'}</button></div>
          <button type="button" class="pf-btn pf-btn--ghost pf-new" data-pf-new>${editing ? 'Start a new trip' : 'Clear trip'}</button>`
          : `<p class="pf-hint">Tap + on parks in Find or Favourites to add up to ${MAX_STOPS}. Then put them in the best order and save the trip.</p><button type="button" class="pf-btn" data-pf-goto="find">Find parks →</button>`}
        </section>
        <section class="pf-saved" aria-labelledby="pf-saved-title"><h2 id="pf-saved-title">Saved trips</h2>
          ${!st.listsReady ? `<div class="pf-empty">${st.listsError ? 'Couldn’t load your trips.' : 'Loading your trips…'}</div>` : saved || '<div class="pf-empty">No saved trips yet.</div>'}
        </section>`;
    }
    function draw() {
      if (!alive()) return;
      drawControls();
      ({ find: drawFind, favs: drawFavs, trips: drawTrips })[st.tab]();
      setStatus(st.status);
      drawMap();
    }

    // ---------- map ----------
    const svg = $('[data-pf-map]');
    function drawMap() {
      if (!alive()) return;
      const w = Math.max(240, svg.clientWidth || 360), h = Math.max(200, svg.clientHeight || 300);
      const trip = st.tab === 'trips';
      const centre = trip && st.draft.start ? st.draft.start : st.centre;
      let pts;
      if (trip) pts = st.draft.stops;
      else if (st.tab === 'favs') pts = [...st.favs.values()].filter(p => p.c === st.country && km(centre, p) < 400);
      else pts = visible().slice(0, 400).map(x => x.p).filter(p => km(centre, p) < 400);
      const k = Math.cos(centre.la * Math.PI / 180);
      const xy = p => [(p.lo - centre.lo) * 111.32 * k, (p.la - centre.la) * 110.57];
      const mx = Math.max(st.tab === 'find' && !st.query ? st.radius * 0.7 : 3, ...pts.map(p => Math.abs(xy(p)[0])));
      const my = Math.max(st.tab === 'find' && !st.query ? st.radius * 0.7 : 3, ...pts.map(p => Math.abs(xy(p)[1])));
      const s = Math.min((w / 2 - 20) / mx, (h / 2 - 20) / my) / 1.05;
      const sx = x => w / 2 + x * s, sy = y => h / 2 - y * s;
      const reach = Math.hypot(w, h) / 2 / s;
      const step = [1, 2, 5, 10, 25, 50, 100, 250].find(v => reach / v <= 5) || 500;
      let out = '';
      for (let r = step; r * s < Math.hypot(w, h) / 2; r += step) out += `<circle cx="${w / 2}" cy="${h / 2}" r="${r * s}" class="pf-ring"/><text x="${w / 2 + 4}" y="${h / 2 - r * s - 4}" class="pf-ring-label">${r} km</text>`;
      if (trip && pts.length) out += `<polyline class="pf-route" points="${[[0, 0], ...pts.map(xy)].map(([x, y]) => `${sx(x)},${sy(y)}`).join(' ')}"/>`;
      out += `<circle cx="${w / 2}" cy="${h / 2}" r="7" class="pf-home"/><circle cx="${w / 2}" cy="${h / 2}" r="12" class="pf-home-ring"/><text x="${w / 2}" y="${h / 2 + 28}" text-anchor="middle" class="pf-home-label">${esc(centre.label)}</text>`;
      pts.forEach((p, i) => {
        const [x, y] = xy(p), X = sx(x), Y = sy(y);
        if (X < -20 || X > w + 20 || Y < -20 || Y > h + 20) return;
        const name = esc(parkName(p));
        if (trip) {
          out += `<g class="pf-pin" data-pf-pin="${esc(p.k)}"><circle cx="${X}" cy="${Y}" r="13" class="pf-stop-dot"/><text x="${X}" y="${Y + 5}" text-anchor="middle" class="pf-stop-num">${i + 1}</text><title>${name}</title></g>`;
        } else {
          const on = st.hl === p.k;
          out += `<g class="pf-pin" data-pf-pin="${esc(p.k)}"><circle cx="${X}" cy="${Y}" r="15" fill="transparent"/><circle cx="${X}" cy="${Y}" r="${on ? 8.5 : 5.5}" fill="${TONE[p.t[0]]}" class="pf-dot${on ? ' is-on' : ''}"/>${st.favs.has(p.k) ? `<circle cx="${X}" cy="${Y}" r="10" class="pf-fav-ring"/>` : ''}${on ? `<text x="${X + 13}" y="${Y + 4}" class="pf-pin-label">${name}</text>` : ''}<title>${name}</title></g>`;
        }
      });
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.innerHTML = out;
      $('[data-pf-cap]').textContent = trip
        ? (pts.length ? 'Your trip in order, from the start.' : 'Add parks to see your trip here.')
        : st.tab === 'favs' ? (pts.length ? `Your favourites around ${centre.label}.` : `No favourites near ${centre.label} yet.`)
        : st.parks ? `Tap a dot to find the park in the list.` : '';
    }
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (!alive()) { ro.disconnect(); return; } drawMap(); }) : null;
    ro?.observe(svg);

    // ---------- data ----------
    function loadParks() {
      const iso = st.country;
      st.parks = null; st.loadError = false;
      draw();
      loadCountry(iso, base, fetchImpl).then(data => {
        if (!alive() || st.country !== iso) return;
        st.parks = data.parks; st.checkedAt = data.checkedAt || '';
        draw();
      }).catch(error => {
        if (!alive() || st.country !== iso) return;
        console.error(error);
        st.loadError = true; draw();
      });
    }
    async function loadLists() {
      try {
        const [favs, trips] = await Promise.all([
          client.from('park_favourites').select('park_key,country,name,lat,lon,kinds,created_at').eq('user_id', userId).order('created_at', { ascending: true }),
          client.from('park_trips').select('id,name,country,start_label,start_lat,start_lon,stops,updated_at').eq('user_id', userId).order('updated_at', { ascending: false }),
        ]);
        if (favs.error) throw favs.error;
        if (trips.error) throw trips.error;
        if (!alive()) return;
        st.favs = new Map((favs.data || []).map(row => [row.park_key, { k: row.park_key, n: row.name, la: row.lat, lo: row.lon, t: row.kinds, f: 0, c: row.country }]));
        st.trips = (trips.data || []).map(tripFromRow);
        st.listsReady = true; st.listsError = false;
      } catch (error) {
        console.error(error);
        if (!alive()) return;
        st.listsError = true;
        setStatus('Couldn’t load your favourites and trips. Parks still work.');
      }
      draw();
    }
    const tripFromRow = row => ({
      id: row.id, name: row.name, country: row.country,
      start: { label: row.start_label, la: row.start_lat, lo: row.start_lon, mine: row.start_label === 'My location' },
      stops: (Array.isArray(row.stops) ? row.stops : []).map(s => parkFromStop(s, row.country)),
    });
    function findPark(key) {
      return st.parks?.find(p => p.k === key) || st.favs.get(key) || st.draft.stops.find(s => s.k === key) || null;
    }
    async function toggleFavourite(key) {
      const p = findPark(key);
      if (!p || !st.listsReady) return;
      const had = st.favs.has(key);
      if (had) st.favs.delete(key); else st.favs.set(key, { ...p, n: parkName(p) });
      draw();
      const result = had
        ? await client.from('park_favourites').delete().eq('user_id', userId).eq('park_key', key)
        : await client.from('park_favourites').insert({ user_id: userId, park_key: key, country: p.c, name: parkName(p).slice(0, 120), lat: p.la, lon: p.lo, kinds: p.t });
      if (!alive()) return;
      if (result.error) {
        console.error(result.error);
        if (had) st.favs.set(key, p); else st.favs.delete(key);
        setStatus(/300 favourite/.test(result.error.message || '') ? 'You can keep up to 300 favourite parks.' : 'That didn’t save. Check your connection and try again.');
        draw();
      } else setStatus(had ? `Removed ${parkName(p)} from favourites.` : `Saved ${parkName(p)} to favourites.`);
    }
    function toggleTrip(key) {
      const D = st.draft, i = D.stops.findIndex(s => s.k === key);
      if (i >= 0) { D.stops.splice(i, 1); setStatus(''); draw(); return; }
      const p = findPark(key);
      if (!p) return;
      if (D.stops.length && D.country && p.c !== D.country) { setStatus('A trip stays in one country. Save or clear this one first.'); draw(); return; }
      if (D.stops.length >= MAX_STOPS) { setStatus(`A trip can have up to ${MAX_STOPS} parks.`); draw(); return; }
      if (!D.stops.length && !D.id) {
        const c = st.centre;
        D.start = c.mine ? { label: 'My location', la: round2(c.la), lo: round2(c.lo), mine: true } : { label: c.label, la: c.la, lo: c.lo, mine: false };
        D.country = p.c;
        D.name = `${c.mine ? 'My' : c.label} trip`;
      }
      D.stops.push({ ...stopFromPark(p), c: p.c });
      setStatus(`Added ${parkName(p)} to your trip.`);
      draw();
    }
    async function saveTrip() {
      const D = st.draft;
      if (!D.stops.length || st.busy || !st.listsReady) return;
      const name = ($('[data-pf-trip-name]')?.value || '').trim().slice(0, 60) || `${D.start.label} trip`;
      const editing = D.id && st.trips.some(t => t.id === D.id);
      if (!editing && st.trips.length >= 50) { setStatus('You can keep up to 50 saved trips. Delete one to save another.'); draw(); return; }
      const row = { name, country: D.country, start_label: D.start.label.slice(0, 60), start_lat: D.start.la, start_lon: D.start.lo, stops: D.stops.map(stopFromPark) };
      st.busy = true; D.name = name; draw();
      const query = editing
        ? client.from('park_trips').update(row).eq('id', D.id).eq('user_id', userId)
        : client.from('park_trips').insert({ ...row, user_id: userId });
      const result = await query.select('id,name,country,start_label,start_lat,start_lon,stops,updated_at').single();
      st.busy = false;
      if (!alive()) return;
      if (result.error || !result.data) {
        console.error(result.error);
        setStatus('The trip didn’t save. Check your connection and try again.');
      } else {
        const trip = tripFromRow(result.data);
        st.trips = [trip, ...st.trips.filter(t => t.id !== trip.id)];
        D.id = trip.id;
        setStatus(`Saved “${trip.name}”.`);
      }
      draw();
    }
    async function deleteTrip(id) {
      const trip = st.trips.find(t => t.id === id);
      if (!trip) return;
      if (st.pendingDelete !== id) {
        st.pendingDelete = id; draw();
        setTimeout(() => { if (st.pendingDelete === id && alive()) { st.pendingDelete = ''; draw(); } }, 4000);
        return;
      }
      st.pendingDelete = '';
      const before = st.trips;
      st.trips = st.trips.filter(t => t.id !== id);
      if (st.draft.id === id) st.draft = { id: null, name: '', stops: [], start: null, country: null };
      draw();
      const result = await client.from('park_trips').delete().eq('id', id).eq('user_id', userId);
      if (!alive()) return;
      if (result.error) { console.error(result.error); st.trips = before; setStatus('Couldn’t delete that trip. Try again.'); }
      else setStatus(`Deleted “${trip.name}”.`);
      draw();
    }
    function locate() {
      if (!geo || st.locating) return;
      st.locating = true; setStatus('Finding parks near you…'); drawControls();
      geo.getCurrentPosition(position => {
        st.locating = false;
        if (!alive()) return;
        const here = { la: position.coords.latitude, lo: position.coords.longitude };
        let best = null;
        for (const [iso] of COUNTRIES) PLACES[iso].forEach(([, la, lo]) => { const d = km(here, { la, lo }); if (!best || d < best.d) best = { iso, d }; });
        if (!best || best.d > 2500) { setStatus('Park Finder covers Australia, Germany, the USA and the UK. Pick a city instead.'); draw(); return; }
        const changed = best.iso !== st.country;
        st.country = best.iso; st.centre = { label: 'Near me', ...here, mine: true }; st.hl = ''; st.limit = PAGE;
        setStatus('Showing parks near you. Your location stays on this device.');
        if (changed) loadParks(); else draw();
      }, () => {
        st.locating = false;
        if (!alive()) return;
        setStatus('Location is off, so pick a city instead.');
        draw();
      }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
    }

    // ---------- events ----------
    page.addEventListener('click', event => {
      const target = event.target.closest('button, [data-pf-pin]');
      if (!target || !page.contains(target) || target.disabled) return;
      const set = target.dataset;
      if (set.pfCountry && set.pfCountry !== st.country) {
        st.country = set.pfCountry; st.place = 0; st.centre = place(st.country, 0); st.hl = ''; st.limit = PAGE; st.query = '';
        $('[data-pf-search]').value = '';
        savePrefs(); loadParks(); return;
      }
      if (set.pfKind) { st.kind = set.pfKind; st.limit = PAGE; draw(); return; }
      if (set.pfRadius) { st.radius = Number(set.pfRadius); st.limit = PAGE; draw(); return; }
      if (set.pfTab || set.pfGoto) { st.tab = set.pfTab || set.pfGoto; st.pendingDelete = ''; draw(); if (set.pfGoto) page.scrollIntoView({ block: 'start' }); return; }
      if ('pfLocate' in set) { locate(); return; }
      if ('pfRetry' in set) { loadParks(); return; }
      if ('pfMore' in set) { st.limit += PAGE; draw(); return; }
      if (set.pfFav) { toggleFavourite(set.pfFav); return; }
      if (set.pfAdd) { toggleTrip(set.pfAdd); return; }
      if (set.pfPin) {
        if (st.tab === 'trips') return;
        st.hl = set.pfPin;
        const index = visible().findIndex(x => x.p.k === st.hl);
        if (st.tab === 'find' && index >= st.limit) st.limit = Math.ceil((index + 1) / PAGE) * PAGE;
        draw();
        page.querySelector(`[data-pf-card="${CSS.escape(st.hl)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      if (set.pfMove !== undefined) {
        const i = Number(set.pfMove), j = i + Number(set.pfDir), a = st.draft.stops;
        if (j >= 0 && j < a.length) { [a[i], a[j]] = [a[j], a[i]]; draw(); }
        return;
      }
      if (set.pfRemove !== undefined) { st.draft.stops.splice(Number(set.pfRemove), 1); if (!st.draft.stops.length && !st.draft.id) st.draft = { id: null, name: '', stops: [], start: null, country: null }; draw(); return; }
      if ('pfOrder' in set) { st.draft.stops = nearestOrder(st.draft.stops, st.draft.start); setStatus('Sorted into the shortest order from the start.'); draw(); return; }
      if ('pfSave' in set) { saveTrip(); return; }
      if ('pfNew' in set) { st.draft = { id: null, name: '', stops: [], start: null, country: null }; setStatus(''); draw(); return; }
      if (set.pfOpen) {
        const trip = st.trips.find(t => t.id === set.pfOpen);
        if (!trip) return;
        st.draft = { id: trip.id, name: trip.name, stops: trip.stops.map(s => ({ ...s })), start: { ...trip.start }, country: trip.country };
        setStatus(`Opened “${trip.name}”.`); draw(); page.scrollIntoView({ block: 'start' });
        return;
      }
      if (set.pfDelete) { deleteTrip(set.pfDelete); return; }
    });
    page.addEventListener('change', event => {
      if (!event.target.matches('[data-pf-place]') || event.target.value === 'me') return;
      st.place = Number(event.target.value); st.centre = place(st.country, st.place); st.hl = ''; st.limit = PAGE;
      savePrefs(); draw();
    });
    page.addEventListener('input', event => {
      if (event.target.matches('[data-pf-trip-name]')) { st.draft.name = event.target.value; return; }
      if (!event.target.matches('[data-pf-search]')) return;
      st.query = event.target.value.slice(0, 60); st.limit = PAGE; st.hl = '';
      if (st.tab !== 'find') st.tab = 'find';
      drawControls(); drawFind(); drawMap();
    });

    draw();
    loadParks();
    loadLists();
    return () => ro?.disconnect();
  }

  global.JKCrewParkFinder = { mount, nearestOrder, routeKm, mapsUrl, km, PLACES };
})(window);
