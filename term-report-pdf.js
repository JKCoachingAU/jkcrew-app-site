/* Draws one rider's term report as an A4 PDF, in the style of the JKC yearly report.
   Takes only the finished report data, so a saved report always comes out the same. */
(function () {
  'use strict';
  const W = 595.28, H = 841.89, M = 38, CYAN = '#12DFF1', INK = '#05070A', CARD = '#0D141C', LINE = '#26323E', GREY = '#AEB9C4';
  const RATINGS = { speed: 'Speed and flow', level: 'Trick level', air: 'Aerial awareness', pressure: 'Consistency under pressure', effort: 'Effort', attitude: 'Coachability and attitude', communication: 'Communication', diversity: 'Trick diversity' };
  // The built-in fonts cover Latin letters only, so swap or drop anything else (emoji, arrows).
  const clean = value => String(value ?? '').replace(/→/g, '>').replace(/\s+/g, ' ').replace(/[^\u0020-\u017e\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2022]/g, '').trim();
  const count = (n, one, many = `${one}s`) => `${n} ${Number(n) === 1 ? one : many}`;
  const shortDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  function build(report, photo = '') {
    const kit = window.JKCReportKit, doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4', compress: true });
    for (const name of ['BarlowCondensed', 'Oswald', 'Inter']) { doc.addFileToVFS(`${name}.ttf`, kit[name]); doc.addFont(`${name}.ttf`, name, 'normal'); }
    const rider = clean(report.name) || 'Rider', first = rider.split(' ')[0], rest = rider.split(' ').slice(1).join(' '), heading = `${rider} / ${report.termLabel} report`.toUpperCase();
    let page = 1;
    const text = (value, x, y, { font = 'Inter', size = 9.5, color = '#FFFFFF', align = 'left', width = 0, lead = 1.45, upper = false } = {}) => {
      doc.setFont(font, 'normal'); doc.setFontSize(size); doc.setTextColor(color);
      let out = clean(value); if (upper) out = out.toUpperCase();
      const lines = width ? doc.splitTextToSize(out, width) : [out];
      lines.forEach((line, index) => doc.text(line, x, y + index * size * lead, { align }));
      return y + (lines.length - 1) * size * lead;
    };
    const wide = (value, font, size) => { doc.setFont(font, 'normal'); doc.setFontSize(size); return doc.getTextWidth(clean(value)); };
    const fit = (value, font, size, max) => { let now = size; while (now > 10 && wide(value, font, now) > max) now -= 1; return now; };
    const clip = (value, font, size, max) => { let out = clean(value); if (wide(out, font, size) <= max) return out; while (out.length > 1 && wide(`${out}…`, font, size) > max) out = out.slice(0, -1).trimEnd(); return `${out}…`; };
    const box = (x, y, w, h, color = CARD, r = 10) => { doc.setFillColor(color); doc.roundedRect(x, y, w, h, r, r, 'F'); };
    const rule = (x, y, w, color = LINE) => { doc.setDrawColor(color); doc.setLineWidth(.7); doc.line(x, y, x + w, y); };
    const title = (one, two) => { const size = Math.min(fit(one.toUpperCase(), 'BarlowCondensed', 62, W - M * 2), fit(two.toUpperCase(), 'BarlowCondensed', 62, W - M * 2)); text(one, M, 138, { font: 'BarlowCondensed', size, upper: true }); text(two, M, 138 + size * .95, { font: 'BarlowCondensed', size, color: CYAN, upper: true }); return 138 + size * .95 + 34; };
    const label = (value, x, y, color = CYAN, size = 14) => text(value, x, y, { font: 'Oswald', size, color, upper: true });
    const sheet = () => { doc.setFillColor(INK); doc.rect(0, 0, W, H, 'F'); };
    const next = () => {
      doc.addPage(); page += 1; sheet();
      doc.addImage(kit.logo, 'PNG', M, 28, 42, 42, 'logo', 'FAST');
      text(heading, W - M, 52, { font: 'Oswald', size: 9.5, color: '#D5DCE3', align: 'right' });
      rule(M, H - 46, W - M * 2, '#1C5560');
      text('jkcoaching.com.au', M, H - 28, { size: 8, color: GREY }); text('@joshkcoaching', W / 2, H - 28, { size: 8, color: GREY, align: 'center' }); text(page, W - M, H - 28, { size: 8, color: GREY, align: 'right' });
    };

    // ---- Cover ----
    sheet();
    doc.addImage(kit.logo, 'PNG', M, 36, 96, 96, 'logo', 'FAST');
    if (photo) {
      const size = 330, x = W - M - size, y = 150;
      doc.saveGraphicsState(); doc.roundedRect(x, y, size, size, 18, 18, null); doc.clip(); doc.discardPath();
      doc.addImage(photo, 'JPEG', x, y, size, size, undefined, 'FAST'); doc.restoreGraphicsState();
    } else {
      const big = report.termLabel.split(' ').slice(0, 2).join(' ').toUpperCase(); text(big, M - 6, 490, { font: 'BarlowCondensed', size: fit(big, 'BarlowCondensed', 260, W - M * 2 + 12), color: '#101D27' });
    }
    doc.setFillColor(CYAN); doc.rect(0, 536, W, 7, 'F');
    const nameSize = Math.min(fit(first.toUpperCase(), 'BarlowCondensed', 104, W - M * 2 - 120), fit(`${rest}.`.toUpperCase(), 'BarlowCondensed', 104, W - M * 2));
    text(rest ? first : `${first}.`, M, 655, { font: 'BarlowCondensed', size: nameSize, color: rest ? '#FFFFFF' : CYAN, upper: true });
    if (rest) text(`${rest}.`, M, 655 + nameSize * .95, { font: 'BarlowCondensed', size: nameSize, color: CYAN, upper: true });
    report.termLabel.split(' ').slice(0, 2).join(' ').split('|').concat(report.termLabel.split(' ').slice(2), 'Report').forEach((line, index) => text(line, W - M, 596 + index * 27, { font: 'Oswald', size: 22, align: 'right', upper: true }));
    text(`${shortDate(report.from)} to ${shortDate(report.to)}`, M, H - 40, { size: 9, color: GREY }); text(`Coach: ${report.coachName}`, W - M, H - 40, { size: 9, color: GREY, align: 'right' });

    // ---- The term in numbers ----
    next();
    let y = title(`${count(report.days, 'training day')}.`, report.finished ? 'The term.' : 'So far.');
    const stats = [[report.fresh.length, 'New tricks', 'First time landed in the JKCREW app'], [report.landings, 'Landed tricks logged', 'In the JKCREW app'], [report.tries ? `${Math.round(report.hits / report.tries * 100)}%` : '', 'Percentage tricks', `${report.hits} of ${report.tries} attempts landed`], [report.days, 'Training days', `Across ${count(report.weeks.filter(w => w.days).length, 'week')}`]].filter(([value]) => value !== '' && value !== 0);
    if (stats.length) {
      const gap = 10, w = (W - M * 2 - gap * (stats.length - 1)) / stats.length;
      stats.forEach(([value, name, note], i) => { const x = M + i * (w + gap); box(x, y, w, 118); text(value, x + 13, y + 42, { font: 'BarlowCondensed', size: 38 }); const end = text(name, x + 13, y + 62, { font: 'Oswald', size: 10, color: CYAN, width: w - 22, lead: 1.25, upper: true }); text(note, x + 13, end + 14, { size: 8, color: GREY, width: w - 24 }); });
      y += 146;
    }
    label('Week by week', M, y); y += 14;
    const weeks = report.weeks, most = Math.max(1, ...weeks.map(w => w.landings)), cw = (W - M * 2) / weeks.length, area = 170;
    box(M, y, W - M * 2, area + 74);
    weeks.forEach((week, i) => {
      const x = M + 10 + i * ((W - M * 2 - 20) / weeks.length), bw = (W - M * 2 - 20) / weeks.length - 8, h = week.landings ? Math.max(3, week.landings / most * (area - 34)) : 0, base = y + area;
      doc.setFillColor(week.landings ? CYAN : LINE); doc.rect(x + 4, base - (h || 1.5), bw, h || 1.5, 'F');
      if (week.landings) text(week.landings, x + 4 + bw / 2, base - h - 6, { font: 'Oswald', size: 10, align: 'center' });
      text(shortDate(week.week).replace(' ', cw < 44 ? '\u2009' : ' '), x + 4 + bw / 2, base + 15, { size: cw < 44 ? 6.5 : 7.5, color: GREY, align: 'center' });
      text(week.days ? `${week.days}d` : '–', x + 4 + bw / 2, base + 30, { size: 8, color: week.days ? '#FFFFFF' : GREY, align: 'center' });
    });
    text('Bars show landed tricks logged each week. The number under each date is training days that week.', M + 14, y + area + 56, { size: 8, color: GREY });
    y += area + 102;
    const best = weeks.reduce((top, week) => week.landings > (top?.landings || 0) ? week : top, null);
    if (best) { box(M, y, W - M * 2, 66); label('Biggest week', M + 14, y + 25); text(`The week of ${shortDate(best.week)}: ${count(best.landings, 'landed trick')} over ${count(best.days, 'training day')}${best.fresh ? `, including ${count(best.fresh, 'new one')}` : ''}.`, M + 14, y + 47, { size: 10 }); }

    // ---- Tricks ----
    if (report.fresh.length || report.trust.length) {
      next();
      y = title(report.fresh.length ? `${count(report.fresh.length, 'new trick')}.` : 'The tricks.', report.fresh.length ? 'And counting.' : 'Dialled in.');
      if (report.fresh.length) {
        const shown = report.fresh.slice(0, 32), rows = Math.ceil(shown.length / 2), rowH = Math.min(25, 350 / rows), h = 52 + rows * rowH + 8, half = (W - M * 2 - 44) / 2;
        box(M, y, W - M * 2, h, CYAN); text('New learns', M + 14, y + 32, { font: 'BarlowCondensed', size: 26, color: '#00141A', upper: true });
        shown.forEach((trick, i) => { const x = M + 14 + (i >= rows ? half + 16 : 0), ty = y + 52 + (i % rows) * rowH; rule(x, ty - 2, half, '#0A9DAB'); text(clip(trick.toUpperCase(), 'Oswald', 10.5, half), x, ty + rowH * .62, { font: 'Oswald', size: 10.5, color: '#00141A' }); });
        y += h + 16;
      }
      if (report.trust.length) {
        const h = 50 + report.trust.length * 24 + 24; box(M, y, W - M * 2, h); label('Tricks to trust', M + 14, y + 27);
        report.trust.forEach((item, i) => { const ty = y + 52 + i * 24; text(clip(item.trick.toUpperCase(), 'Oswald', 10, 160), M + 14, ty, { font: 'Oswald', size: 10 }); doc.setFillColor(CYAN); doc.roundedRect(M + 184, ty - 8, Math.max(4, 250 * item.hits / item.tries), 9, 2, 2, 'F'); text(`${item.hits} of ${item.tries}`, W - M - 14, ty, { size: 9, align: 'right' }); });
        text('Landed out of attempts when counted for percentage in the JKCREW app.', M + 14, y + h - 13, { size: 8, color: GREY });
      }
    }

    // ---- The rider: only what a coach has filled in ----
    const rated = Object.keys(RATINGS).filter(key => Number(report.ratings?.[key]) > 0), lists = [['Strengths', report.strengths], ['Still building', report.building]].filter(([, list]) => list?.length);
    if (rated.length || lists.length) {
      next();
      y = title('The rider.', `${first} this term.`);
      if (rated.length) {
        label('Coach ratings', M, y); y += 24;
        rated.forEach(key => {
          const score = Number(report.ratings[key]), change = report.ratingsBefore?.[key] ? score - Number(report.ratingsBefore[key]) : 0;
          text(RATINGS[key], M, y, { font: 'Oswald', size: 10.5, upper: true }); text(`${score} / 5`, W - M, y, { font: 'Oswald', size: 11, align: 'right' });
          if (change) text(`${change > 0 ? '+' : '–'}${Math.abs(change)}`, W - M - 48, y, { font: 'Oswald', size: 9, color: change > 0 ? CYAN : GREY, align: 'right' });
          const seg = (W - M * 2 - 12) / 5;
          for (let i = 0; i < 5; i += 1) { const x = M + i * (seg + 3); doc.setFillColor(LINE); doc.rect(x, y + 6, seg, 8, 'F'); const part = Math.min(1, Math.max(0, score - i)); if (part) { doc.setFillColor(CYAN); doc.rect(x, y + 6, seg * part, 8, 'F'); } }
          y += 34;
        });
        y = text(`3 is competent, 4 is advanced, 5 is elite standard.${Object.keys(report.ratingsBefore || {}).length ? ' Small numbers show the change since the last report.' : ''}`, M, y, { size: 8, color: GREY }) + 22;
      }
      const gap = 12, w = (W - M * 2 - gap) / 2, tall = Math.max(0, ...lists.map(([, list]) => list.slice(0, 7).reduce((sum, item) => { doc.setFont('Inter', 'normal'); doc.setFontSize(9.5); return sum + doc.splitTextToSize(clean(item), w - 28).slice(0, 2).length * 13 + 12; }, 44)));
      lists.forEach(([name, list], i) => { const x = M + i * (w + gap); box(x, y, w, tall); label(name, x + 14, y + 26); let ty = y + 40; list.slice(0, 7).forEach(item => { rule(x + 14, ty, w - 28); doc.setFont('Inter', 'normal'); doc.setFontSize(9.5); const lines = doc.splitTextToSize(clean(item), w - 28).slice(0, 2); lines.forEach((line, n) => text(line, x + 14, ty + 15 + n * 13)); ty += lines.length * 13 + 12; }); });
    }

    // ---- What's next ----
    const focus = (report.focus || []).slice(0, 6), paragraphs = (report.note || '').split(/\n+/).map(clean).filter(Boolean);
    if (report.next.length || focus.length || paragraphs.length) {
      next();
      y = title('What’s next.', 'The next level.');
      if (report.next.length) {
        let x = M + 14, ty = y + 44; const chips = [];
        report.next.slice(0, 15).forEach(trick => { const name = clip(trick.toUpperCase(), 'Oswald', 10, 300), w = wide(name, 'Oswald', 10) + 20; if (x + w > W - M - 14) { x = M + 14; ty += 31; } chips.push([name, x, ty, w]); x += w + 7; });
        box(M, y, W - M * 2, ty + 38 - y); label('Tricks to work towards', M + 14, y + 27);
        chips.forEach(([name, cx, cy, w]) => { doc.setDrawColor('#5B6B78'); doc.setLineWidth(.8); doc.roundedRect(cx, cy, w, 24, 6, 6, 'S'); text(name, cx + 10, cy + 16, { font: 'Oswald', size: 10 }); });
        y = ty + 66;
      }
      if (focus.length) {
        label('The focus', M, y); y += 12;
        focus.forEach(line => { const [, head, body] = /^([^:]{1,40}):\s*(.+)$/.exec(line) || [null, '', line]; rule(M, y, W - M * 2); const a = head ? text(head, M, y + 19, { font: 'BarlowCondensed', size: 15, width: 140, lead: 1.05, upper: true }) : y; const b = text(body, head ? M + 156 : M, y + 17, { size: 9.5, color: '#D5DCE3', width: head ? W - M * 2 - 156 : W - M * 2 }); y = Math.max(a, b) + 12; });
        y += 20;
      }
      if (paragraphs.length) {
        const width = W - M * 2 - 28, heightOf = value => { doc.setFont('Inter', 'normal'); doc.setFontSize(10); return doc.splitTextToSize(value, width).length * 15 + 8; };
        const need = paragraphs.reduce((sum, p) => sum + heightOf(p), 62);
        if (y + need > H - 60) { next(); y = 104; }
        box(M, y, W - M * 2, Math.min(need, H - 64 - y)); label(`From ${report.coachName.split(/[ ,]/)[0]}`, M + 14, y + 27);
        let ty = y + 48; paragraphs.forEach(p => { text(p, M + 14, ty, { size: 10, width, lead: 1.5 }); ty += heightOf(p); });
        text(report.coachName, M + 14, ty + 2, { font: 'Oswald', size: 10.5, upper: true });
      }
    }
    doc.setProperties({ title: `${rider} ${report.termLabel} report`, author: report.coachName, creator: 'JKCREW' });
    return doc.output('arraybuffer');
  }

  // A plain zip with no compression (PDFs are already compressed), so "Export all" is one file.
  const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = bytes => { let c = 0xFFFFFFFF; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), parts = [], index = []; let at = 0;
    const head = (sig, fields) => { const view = new DataView(new ArrayBuffer(4 + fields.reduce((n, [size]) => n + size, 0))); view.setUint32(0, sig, true); let p = 4; for (const [size, value] of fields) { size === 2 ? view.setUint16(p, value, true) : view.setUint32(p, value, true); p += size; } return new Uint8Array(view.buffer); };
    for (const { name, data } of files) {
      const bytes = new Uint8Array(data), label = new TextEncoder().encode(name), sum = crc(bytes), common = [[2, 0x0800], [2, 0], [2, time], [2, day], [4, sum], [4, bytes.length], [4, bytes.length], [2, label.length], [2, 0]];
      const local = head(0x04034b50, [[2, 20], ...common]); parts.push(local, label, bytes);
      index.push(head(0x02014b50, [[2, 20], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), label); at += local.length + label.length + bytes.length;
    }
    const size = index.reduce((n, part) => n + part.length, 0);
    return new Blob([...parts, ...index, head(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])], { type: 'application/zip' });
  }
  window.JKCTermReportPdf = { build, zip, RATINGS };
})();
