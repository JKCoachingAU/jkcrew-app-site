// Trick Tracker: the JKC trick list by level, filled in from a rider's landed
// Tricktionary tricks. Read-only: a trick shows as landed when the rider's
// Tricktionary holds a landed trick that matches it by name.
(function (global) {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

  // ---- Matching a Tricktionary title to a trick on the list ----
  // Riders and coaches write the same trick many ways ("TRUCK TUCK BAR SPINE",
  // "3 whip to bar box"). normalise() reduces a title to the trick itself and
  // strip() first removes where it was done, so both land on the same list key.
  const NORMALISE = [
    [/TOBOGGAN|T BOG/g, 'TBOG'], [/TAIL ?WHIP/g, 'WHIP'], [/DOWN WHIP/g, 'DOWNWHIP'], [/FINGER WHIP/g, 'FINGERWHIP'], [/BIKE FLIP/g, 'BIKEFLIP'],
    [/BARSPIN/g, 'BAR'], [/CANNON BALL/g, 'CANNONBALL'], [/SUPE?R? ?SEAT|SUPESEAT/g, 'SUPERSEAT'], [/INDY/g, 'INDIAN'], [/SUICIDE NO HANDER/g, 'SUICIDE'], [/TUCK NO HANDER|NO HANDER/g, 'TUCK'],
    [/CAN CAN/g, 'CAN'], [/NAC NAC/g, 'NAC'], [/FOOTED|FOOTER/g, 'FOOT'], [/HANDED|HANDER/g, 'HAND'], [/ ONE /g, ' 1 '], [/1HAND/g, '1 HAND'], [/QUADRUPLE/g, 'QUAD'], [/DOUBLE BACKFLIP/g, 'DOUBLE FLIP'],
    [/^ 3 WHIP/, ' 360 WHIP'], [/^ 3 BAR/, ' 360 BAR'], [/^ DOUBLE TRUCK/, ' 360 DOUBLE BAR'], [/^ TRUCK (?!DRIVER)/, ' 360 BAR '], [/^ BACKFLIP (?=\S)/, ' FLIP '], [/XUP/g, 'X UP'], [/TABLE ?TOP/g, 'TABLE'], [/TO /g, ''], [/\bBAR BAR\b/g, 'DOUBLE BAR'],
  ];
  function normalise(value) {
    let s = ' ' + String(value || '').toUpperCase().replace(/[-’']/g, ' ') + ' ';
    s = s.replace(/\s+/g, ' ');
    if (s === ' BAR TO BAR ') return 'BAR2BAR';
    if (/^ SUICIDE (NO HANDER )?TO BAR /.test(s)) return 'SUICIDE2BAR';
    for (const [from, to] of NORMALISE) s = s.replace(from, to);
    return s.replace(/\s+/g, ' ').trim();
  }
  const SHORTHAND = [
    [/\bSUPERSEATS?\b(?! (GRAB|IND))/g, 'SUPERSEAT GRAB'], [/TUCKIES|TUCKS?\b/g, 'TUCK'], [/\bINDY\b/g, 'INDIAN'], [/\bTABLES\b/g, 'TABLE'], [/\bBARS\b/g, 'BAR'], [/\bWHIPS\b/g, 'WHIP'], [/\bFLIPS\b/g, 'FLIP'], [/\bTBOGS\b/g, 'TBOG'], [/\bCANS\b/g, 'CAN'],
    [/BACKY|BACK FLIP|BACKFLIPS/g, 'BACKFLIP'], [/FRONT FLIP|FRONTY/g, 'FRONTFLIP'], [/\b(360'?S|3'?S|360S|THREE)\b/g, '360'], [/\b7\b/g, '720'], [/\b3\b(?! (BAR|WHIP)S? ?$)/g, '360'], [/\b3 /g, '360 '], [/\b5\b/g, '540'],
    [/X-?UPS?|XUPS?/g, 'X UP'], [/TYRE ?GRABS?|TIRE GRAB/g, 'TYRE GRAB'], [/NO FOOTED/g, 'NO FOOT'], [/TRUCK DRIVERS?/g, 'TRUCK'], [/\bFINGY\b/g, 'FINGERWHIP'], [/TURN DOWN/g, 'TURNDOWN'], [/LOOK BACK/g, 'LOOKBACK'], [/NO HANDERS/g, 'NO HANDER'],
    [/TRUCK( \d+)?$/g, '360 BAR'], [/BAR SPIN/g, 'BAR'], [/\bINDIANS\b/g, 'INDIAN'],
  ];
  const PLACES = /\b(THE|A|AN|TO (THE )?(RESI|FOAM|WOOD|CASE|MAT|BOX|LANDING)|INTO FOAM|BOX JUMP|BOX|BIG|SMALL|FAT|MINI|SPINE|AIRS?|RESI MAT|RESI|FOAM PIT|FOAM|WOOD|STEP ?UP|STEP ?DOWN|QUARTER ?PIPE|QUARTER|QTR|BANK|HIP|FLY ?OUT|TRANSFER|VERT|BOWL|ROLL IN|\d+ ?FT|\d+ ?FOOT(?! )|OPPOSITE|OPPO|OPP|SWITCH|ALLEY ?OOPS?|TOPSIDE|DOWNSIDE|BOTH WAYS|REGULAR|PERFECT|EXTENDED|CLEAN|DIALLED|SESSION|EVERY|VILLAGE|BEENO|BEENLEIGH|NERANG|PIZZEY|LEVEL|WARM UP|PRACTICE|LAND|OVER|ON|AT|IN LINE|IN|X ?\d+|\d+ ?X|TIMES|ROW|FULL|X3|HIGH|NEW|RAMP|PARK|LEFT|RIGHT|KICKER|SUB|MEGA|PUMP TRACK|JUMP|GAP|PLANTER|PYRAMID|VOLCANO|WEDGE|CASE|S)\b/g;
  function strip(value) {
    let s = String(value || '').toUpperCase().replace(/’/g, "'");
    s = s.replace(/\(.*?\)|[.!?"*]/g, ' ').replace(/[-_/]/g, ' ');
    for (const [from, to] of SHORTHAND) s = s.replace(from, to);
    s = s.replace(PLACES, ' ').replace(/\s+/g, ' ').trim().replace(/^(AND|TO|OF) |( AND| TO| OF)$/, '');
    return normalise(s);
  }
  // A whole line or run ("flip bar - 360 - truck") is several tricks, not one.
  const isLine = title => / - | – |,|\+|>|→|&| INTO | THEN /i.test(` ${title} `);
  function matchIndex(title, keys) {
    const t = String(title || '').toUpperCase().trim();
    if (!t || isLine(t)) return -1;
    const find = text => { const a = keys[strip(text)]; if (a !== undefined) return a; const b = keys[normalise(text)]; return b !== undefined ? b : -1; };
    let hit = find(t);
    if (hit >= 0) return hit;
    let u = t.replace(/^3 /, '360 ').replace(' T0 ', ' TO ').replace('TURNWDOWN', 'TURNDOWN').replace('CATCH WHIP', 'TO WHIP');
    u = u.replace(/ (THE )?(CHANNEL GAP|CHANNEL)$/, '');
    u = u.replace(/ (BIG |FAT |WATERFALL )?(SPINE|BOX|SPOX)( BACKWARDS)?( TO BOX)?( TAKEOFF)?$/, '');
    u = u.replace(/^TRUCK /, '360 BAR ').replace(/^DOUBLE TRUCK/, '360 DOUBLE BAR').replace(/^TRIPLE TRUCK/, '360 TRIPLE BAR');
    return find(u);
  }
  // Which box on the trick the landing belongs to: where (box, spine, air) and which way.
  function slotFor(trick, entry) {
    const text = ` ${String(entry.title || '').toUpperCase()} `;
    let way = /ALLEY ?OOP|ALLY ?OOP|ALLEOOP| OOPS? /.test(text) ? 'A' : (/ OPPO| OPPOSITE| OPP | SWITCH/.test(text) && !trick.n.includes('DOWNWHIP')) ? 'O' : 'R';
    const grouped = trick.s.some(slot => slot.includes(' '));
    if (!grouped) return trick.s.includes(way) ? way : trick.s[0] || '';
    const saved = { box: 'BOX', spine: 'SPINE', air: 'AIR' }[entry.tricktionaryCategory];
    let where = text.includes(' SPINE') ? 'SPINE' : / AIRS? | QUARTER| QTR| FLAIR| FLAIL| 540 | 900 | COPING| COPPING|\dFT/.test(text) ? 'AIR' : saved || 'BOX';
    const at = place => trick.s.filter(slot => slot.startsWith(place + ' '));
    let options = at(where);
    if (!options.length) options = at(saved || '') .length ? at(saved) : trick.s;
    return options.find(slot => slot.endsWith(' ' + way)) || options[0] || '';
  }
  // entries: landedTricktionaryEntries() output. Returns Map(trick name -> {count, slots:Set}).
  function landedFrom(entries, data) {
    const landed = new Map();
    for (const entry of entries || []) {
      const count = Number(entry.count || 0) + Number(entry.manualCount || 0);
      if (!(count > 0) || entry.tricktionaryCategory === 'foam') continue;
      const index = matchIndex(entry.title, data.keys);
      if (index < 0) continue;
      const trick = data.tricks[index];
      const record = landed.get(trick.n) || { count: 0, slots: new Set() };
      record.count += count;
      const slot = slotFor(trick, entry);
      if (slot) record.slots.add(slot);
      landed.set(trick.n, record);
    }
    return landed;
  }

  // ---- Loading the list (only when the tracker is first opened) ----
  let dataPromise = null;
  function loadData(version) {
    if (global.JKCrewTrickTrackerData) return Promise.resolve(global.JKCrewTrickTrackerData);
    if (!dataPromise) {
      dataPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `trick-tracker-data.js?v=${encodeURIComponent(version || '')}`;
        script.onload = () => global.JKCrewTrickTrackerData ? resolve(global.JKCrewTrickTrackerData) : reject(new Error('Trick list missing'));
        script.onerror = () => reject(new Error('Trick list did not load'));
        document.head.appendChild(script);
      }).catch(error => { dataPromise = null; throw error; });
    }
    return dataPromise;
  }

  // ---- The page ----
  const LEVELS = [
    { id: 'fundamentals', key: 'FUNDAMENTALS', name: 'Fundamentals', tag: 'Start here. Bike control first.' },
    { id: 'basics', key: 'BASICS', name: 'Basics', tag: 'Build the base. Own every one.' },
    { id: 'intermediate', key: 'INTERMEDIATE', name: 'Intermediate', tag: 'Spins, combos and your first flairs.' },
    { id: 'advanced', key: 'ADVANCED', name: 'Advanced', tag: 'Contest tricks. Run builders.' },
    { id: 'elite', key: 'ELITE', name: 'Elite', tag: 'World stage.' },
  ];
  const WAY = { R: 'Regular', O: 'Opposite', A: 'Alleyoop' };
  const ROTATIONS = [
    ['None', [['none', 'Straight', '']]],
    ['Spins', [['180', '180', '180'], ['360', '360', '360'], ['540', '540', '540'], ['720', '720', '720'], ['900', '900', '900'], ['1080', '1080', '1080']]],
    ['Flips', [['flip', 'Backflip', 'FLIP'], ['dflip', 'Double flip', 'DOUBLE FLIP'], ['front', 'Frontflip', 'FRONTFLIP'], ['barrel', 'Barrel roll', 'BARREL ROLL']]],
    ['Spin + flip', [['flair', 'Flair', 'FLAIR'], ['540flair', '540 flair', '540 FLAIR'], ['360flip', '360 flip', '360 FLIP'], ['cash', 'Cashroll', 'CASHROLL'], ['twister', 'Twister', 'TWISTER']]],
  ];
  const MOVES = [
    ['Bars + whips', ['BAR', 'BAR REWIND', 'WHIP', 'WINDSHIELD', 'DOWNWHIP']],
    ['Hands', ['TUCK', 'SUICIDE', 'X-UP', 'T-BOG', 'TURNDOWN', 'LOOKBACK', 'TABLETOP', 'INVERT', '1 HANDER']],
    ['Feet', ['CAN-CAN', 'NO FOOT CAN', 'NAC-NAC', '1 FOOTER', 'NO FOOTER']],
    ['Grabs + body', ['TYRE GRAB', 'SEAT GRAB', 'SUPERMAN', 'INDIAN', 'DISCO']],
  ];
  const NICKNAMES = [
    ['Truck', '360 + bar'], ['Double truck', '360 + double bar'], ['Rewind', 'Bar to opposite bar'], ['Truck rewind', '360 + bar to opposite bar'],
    ['Windshield', 'Whip to opposite whip'], ['Decade', '360 opposite whip'], ['360 flip', '360 + backflip'], ['Cashroll', '360 + frontflip'], ['Twister', '720 + frontflip'],
    ['Pendulum', 'No foot can to opposite no foot can'], ['Stovepipe', '1 hand X-up, done the other way around'],
    ['Helicopter', 'Flip double whip with a crankflip and a bar at the same time'], ['Predator', 'Double peg to opposite double peg'],
  ];
  const MULTIPLE = ['', '', 'DOUBLE ', 'TRIPLE ', 'QUAD '];

  // options: { root, version, entries, headHtml, riderName, onBack }
  async function mount(options) {
    const root = options.root;
    root.innerHTML = `<section class="trick-tracker-page">${options.headHtml || ''}<div class="tt-loading" role="status">Opening the Trick Tracker…</div></section>`;
    root.querySelector('[data-tt-back]')?.addEventListener('click', () => options.onBack?.());
    let data;
    try { data = await loadData(options.version); }
    catch (error) {
      if (!root.querySelector('.tt-loading')) return;
      root.querySelector('.tt-loading').outerHTML = `<div class="tt-error" role="alert"><strong>Couldn't open the Trick Tracker</strong><p>Check your connection and try again.</p><button class="secondary-btn" type="button" data-tt-retry>Try again</button></div>`;
      root.querySelector('[data-tt-retry]').onclick = () => mount(options);
      return;
    }
    const page = root.querySelector('.trick-tracker-page');
    if (!page || !page.querySelector('.tt-loading')) return; // navigated away while loading
    // The app's top bar stays stuck to the top of the screen. Park the level tabs
    // just under it, or they slide behind it and can't be tapped once you scroll.
    const topBar = document.querySelector('.topbar');
    const barHeight = topBar && ['sticky', 'fixed'].includes(getComputedStyle(topBar).position) ? Math.round(topBar.getBoundingClientRect().height) : 0;
    page.style.setProperty('--tt-top', `${barHeight}px`);
    const landed = landedFrom(options.entries, data);
    const isDone = trick => landed.has(trick.n);
    const state = { view: 'fundamentals', top: 'ALL', query: '', open: '', rotation: 'none', moves: [] };
    // Open on the highest level the rider has landed something in.
    for (const level of LEVELS) if (data.tricks.some(trick => trick.lv === level.key && isDone(trick))) state.view = level.id;
    const body = document.createElement('div');
    body.className = 'tt-body';
    page.querySelector('.tt-loading').replaceWith(body);

    function draw() {
      const total = data.tricks.filter(isDone).length;
      const tabs = LEVELS.map(level => `<button class="tt-tab" type="button" role="tab" data-tt-view="${level.id}" aria-selected="${state.view === level.id}">${level.name}</button>`).join('')
        + `<button class="tt-tab tt-tab--build" type="button" role="tab" data-tt-view="build" aria-selected="${state.view === 'build'}">Build a trick</button>`;
      body.innerHTML = `<div class="tt-summary"><strong>${total}</strong><span>of ${data.tricks.length} tricks landed${options.riderName ? ` by ${esc(options.riderName)}` : ''}</span></div><div class="tt-tabs" role="tablist" aria-label="Levels">${tabs}</div>${state.view === 'build' ? buildHtml() : levelHtml()}`;
      // Centre the chosen tab by moving the tab strip only. scrollIntoView also
      // moves the page, which threw riders back to the top on every tap.
      const strip = body.querySelector('.tt-tabs'), chosen = body.querySelector('.tt-tab[aria-selected="true"]');
      if (strip && chosen) strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
    }
    function levelHtml() {
      const index = LEVELS.findIndex(level => level.id === state.view), level = LEVELS[index];
      const all = data.tricks.filter(trick => trick.lv === level.key), done = all.filter(isDone).length;
      const percent = all.length ? Math.round(done / all.length * 100) : 0;
      const query = state.query.trim().toUpperCase();
      const list = all.filter(trick => (state.top === 'ALL' || trick.top === state.top) && (!query || trick.n.includes(query) || String(trick.note || '').toUpperCase().includes(query)));
      const groups = [], seen = new Map();
      for (const trick of list) {
        const key = `${trick.top}|${trick.gp}`;
        if (!seen.has(key)) { seen.set(key, groups.length); groups.push({ top: trick.top, gp: trick.gp, items: [] }); }
        groups[seen.get(key)].items.push(trick);
      }
      const order = { PARK: 0, STREET: 1, TECH: 2 };
      groups.sort((a, b) => order[a.top] - order[b.top]);
      const chips = ['ALL', 'PARK', 'STREET', 'TECH'].map(top => `<button class="tt-chip" type="button" data-tt-top="${top}" aria-pressed="${state.top === top}">${top[0] + top.slice(1).toLowerCase()}</button>`).join('');
      return `<div class="tt-level"><div class="eyebrow">Level ${index + 1} of ${LEVELS.length}</div><h2>${level.name}</h2><p>${level.tag}</p>
        <div class="tt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-label="${level.name} landed"><i style="width:${percent}%"></i></div>
        <div class="tt-barlabel"><span>${done} of ${all.length} landed</span><span>${percent}%</span></div></div>
        <div class="tt-tools">${chips}<input class="tt-search" type="search" placeholder="Search this level" aria-label="Search this level" value="${esc(state.query)}" data-tt-search></div>
        ${groups.length ? groups.map(group => `<div class="tt-group"><h3><span><em>${group.top[0] + group.top.slice(1).toLowerCase()}</em> · ${esc(group.gp[0] + group.gp.slice(1).toLowerCase())}</span><small>${group.items.filter(isDone).length} / ${group.items.length}</small></h3>${group.items.map(rowHtml).join('')}</div>`).join('') : `<div class="tt-empty">No tricks match. Try another filter.</div>`}
        <p class="tt-note">Filled in from landed tricks in the Tricktionary. Foam pit tricks and full lines don't count here.</p>`;
    }
    function rowHtml(trick) {
      const record = landed.get(trick.n), open = state.open === trick.n;
      return `<div class="tt-trick${record ? ' is-done' : ''}" data-tt-trick="${esc(trick.n)}"><button type="button" aria-expanded="${open}"><span class="tt-dot" aria-hidden="true"></span><span class="tt-name">${esc(trick.n)}${trick.note ? `<small>${esc(trick.note)}</small>` : ''}</span><span class="tt-count">${record ? `Landed ×${record.count}` : 'Not yet'}</span></button>${open ? slotsHtml(trick, record) : ''}</div>`;
    }
    function slotsHtml(trick, record) {
      const groups = {};
      for (const slot of trick.s) { const parts = slot.split(' '); const name = parts.length > 1 ? parts[0] : 'LANDED'; (groups[name] = groups[name] || []).push(slot); }
      return `<div class="tt-slots">${Object.entries(groups).map(([name, slots]) => `<div><span class="tt-slotlabel">${name[0] + name.slice(1).toLowerCase()}</span><span class="tt-slotrow">${slots.map(slot => `<span class="tt-slot${record?.slots.has(slot) ? ' is-on' : ''}">${WAY[slot.split(' ').pop()]}</span>`).join('')}</span></div>`).join('')}</div>`;
    }
    // Build a trick: one rotation plus up to three moves, named the way the list names it.
    const rotationOption = () => ROTATIONS.flatMap(group => group[1]).find(option => option[0] === state.rotation);
    function parts() {
      const out = [];
      for (const move of state.moves) { const last = out[out.length - 1]; if (last && last.move === move && last.count < 4) last.count++; else out.push({ move, count: 1 }); }
      return out.map(part => MULTIPLE[part.count] + part.move);
    }
    function builtName() {
      const rotation = rotationOption(), list = parts();
      if (!list.length) return state.rotation === 'none' ? '' : rotation[1].toUpperCase();
      return (rotation[2] ? rotation[2] + ' ' : '') + (list.length === 2 ? `${list[0]} TO ${list[1]}` : list.join(' '));
    }
    function nickname() {
      const list = parts();
      if (state.rotation !== '360' || !list.length) return '';
      const first = { 'BAR': 'TRUCK', 'DOUBLE BAR': 'DOUBLE TRUCK', 'TRIPLE BAR': 'TRIPLE TRUCK', 'QUAD BAR': 'QUAD TRUCK', 'BAR REWIND': 'TRUCK REWIND' }[list[0]];
      if (!first) return '';
      return list.length === 1 ? (first === 'TRUCK' ? 'TRUCK DRIVER' : first) : [first, ...list.slice(1)].join(list.length === 2 ? ' TO ' : ' ');
    }
    function listKey(name) {
      let s = ` ${name.toUpperCase().replace(/\s*\/.*$/, '')} `;
      const swaps = [[' TRUCK DRIVER ', ' 360 BAR '], [' BARSPIN ', ' BAR '], [' TAILWHIP ', ' WHIP '], [' TUCK NO-HANDER ', ' TUCK '], [' SUICIDE NO-HANDER ', ' SUICIDE '], [' NO-HANDER ', ' TUCK '], [' WINDSHIELD WIPER ', ' WINDSHIELD '], [' BACKFLIP ', ' FLIP '], [' TO ', ' '], [' BAR BAR ', ' DOUBLE BAR ']];
      for (let pass = 0; pass < 2; pass++) for (const [from, to] of swaps) s = s.split(from).join(to);
      return s.trim().replace(/\s+/g, ' ');
    }
    let listIndex = null;
    function buildHtml() {
      if (!listIndex) { listIndex = new Map(); for (const trick of data.tricks) { const key = listKey(trick.n); if (!listIndex.has(key)) listIndex.set(key, trick); } }
      const name = builtName(), rotation = rotationOption(), also = nickname(), hit = name ? listIndex.get(listKey(name)) : null;
      let status = '';
      if (hit) { const level = LEVELS.find(entry => entry.key === hit.lv); status = `On the trick list: <b>${level.name}</b>, listed as “${esc(hit.n)}”. ${isDone(hit) ? 'Landed.' : 'Not landed yet.'} <button class="tt-link" type="button" data-tt-jump="${esc(hit.n)}" data-tt-level="${level.id}">Show it</button>`; }
      else if (name) status = 'Not on the trick list yet.';
      // The result card can be off screen on a phone, so each step repeats the name beside its buttons.
      const mini = `<div class="tt-mini" aria-hidden="true">Your trick: <b>${name ? esc(name) : 'nothing picked yet'}</b></div>`;
      const order = move => state.moves.map((picked, index) => picked === move ? index + 1 : 0).filter(Boolean).join(' + ');
      return `<div class="tt-level"><div class="eyebrow">Trick builder</div><h2>Build a <span>trick</span></h2><p>Every trick is one rotation, then the moves you do during it, in order.</p></div>
        <div class="tt-result" aria-live="polite"><small>Your trick</small><strong>${name ? esc(name) : 'Pick a rotation or a move'}</strong>${also ? `<span class="tt-also">Also called: ${esc(also)}</span>` : ''}
          <div class="tt-sequence">${state.rotation !== 'none' ? `<span class="tt-pill tt-pill--rotation">${esc(rotation[1])}</span>` : ''}${state.moves.map((move, index) => `<button class="tt-pill" type="button" data-tt-remove="${index}" aria-label="Remove ${esc(move)}">${index + 1}. ${esc(move)} ✕</button>`).join('')}</div>
          ${status ? `<p>${status}</p>` : ''}${name ? `<button class="tt-clear" type="button" data-tt-clear>Clear</button>` : ''}</div>
        <div class="tt-step"><h3><b>1</b>Rotation</h3><p>What you and the bike do as a whole.</p>${mini}${ROTATIONS.map(([title, list]) => `<div class="tt-sub">${title}</div><div class="tt-options">${list.map(option => `<button class="tt-option" type="button" data-tt-rotation="${option[0]}" aria-pressed="${state.rotation === option[0]}">${option[1]}</button>`).join('')}</div>`).join('')}</div>
        <div class="tt-step"><h3><b>2</b>Moves</h3><p>Tap up to three, in the order you do them. Tap the same one twice for a double.</p>${mini}${MOVES.map(([title, list]) => `<div class="tt-sub">${title}</div><div class="tt-options">${list.map(move => `<button class="tt-option" type="button" data-tt-move="${move}" aria-pressed="${state.moves.includes(move)}" ${state.moves.length >= 3 ? 'disabled' : ''}>${move[0] + move.slice(1).toLowerCase()}${state.moves.includes(move) ? `<i>${order(move)}</i>` : ''}</button>`).join('')}</div>`).join('')}${state.moves.length ? `<button class="tt-undo" type="button" data-tt-remove="${state.moves.length - 1}">Undo last move</button>` : ''}</div>
        <div class="tt-step"><h3><b>3</b>Nicknames</h3><p>Shorthand for common pieces. Not new tricks.</p><dl class="tt-nicknames">${NICKNAMES.map(([term, meaning]) => `<div><dt>${term}</dt><dd>${meaning}</dd></div>`).join('')}</dl></div>`;
    }
    body.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target || !body.contains(target)) return;
      const set = target.dataset;
      if (set.ttView) { state.view = set.ttView; state.open = ''; }
      else if (set.ttTop) state.top = set.ttTop;
      else if (set.ttRotation) state.rotation = set.ttRotation;
      else if (set.ttMove) { if (state.moves.length < 3) state.moves.push(set.ttMove); }
      else if (set.ttRemove) state.moves.splice(Number(set.ttRemove), 1);
      else if ('ttClear' in set) { state.rotation = 'none'; state.moves = []; }
      else if (set.ttJump) { state.view = set.ttLevel; state.top = 'ALL'; state.query = ''; state.open = set.ttJump; draw(); body.querySelector(`[data-tt-trick="${CSS.escape(set.ttJump)}"]`)?.scrollIntoView({ block: 'center' }); return; }
      else if (target.parentElement?.dataset.ttTrick) { const name = target.parentElement.dataset.ttTrick; state.open = state.open === name ? '' : name; }
      else return;
      draw();
    });
    body.addEventListener('input', event => {
      if (!event.target.matches('[data-tt-search]')) return;
      state.query = event.target.value;
      const position = event.target.selectionStart;
      draw();
      const field = body.querySelector('[data-tt-search]');
      field.focus(); try { field.setSelectionRange(position, position); } catch (error) { /* search inputs may not allow it */ }
    });
    draw();
  }

  global.JKCrewTrickTracker = { mount, matchIndex, landedFrom, normalise, strip };
})(window);
