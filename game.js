// ================================================================
//  GOLF SOLITAIRE — PewPlay
//  @bg #234d2c
//  @accent #8bd450
//  @files art.js cards.js
//  Sette colonne da cinque carte: gioca una carta sopra o sotto quella
//  scoperta. Ogni mano è una buca; il punteggio è come a golf (meno è meglio).
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, easeInOut } = PP;
  const A = PP.art, C = window.Cards;

  const GAME_ID = 'golf-solitaire';
  const COURSES = [
    { label: 'Quick', desc: 'A single hole', holes: 1 },
    { label: 'Short', desc: 'Three holes', holes: 3 },
    { label: 'Full round', desc: 'Nine holes, total strokes', holes: 9 },
  ];
  const RULES = ['Classic', 'Easy'];
  const FELT = '#2b6a35', BACK = '#1f5f8f';

  let course = 1, rule = 0;
  let cols, stock, waste, hole, card, time, history, flying, between, total;
  let geo = {}, btns = {};

  function deal() {
    const deck = [];
    for (let s = 0; s < 4; s++) for (let k = 1; k <= 13; k++) deck.push({ r: k, s });
    PP.shuffle(deck);
    cols = Array.from({ length: 7 }, (_, i) => deck.slice(i * 5, i * 5 + 5));
    stock = deck.slice(35);
    waste = [stock.pop()];
    history = []; flying = [];
  }
  function start() {
    hole = 0; card = []; total = 0; time = 0; between = false;
    deal();
    store.set('played', store.get('played', 0) + 1);
  }

  const fits = (a, b) => { if (!b) return false; const d = Math.abs(a.r - b.r); return d === 1 || (rule === 1 && d === 12); };
  const top = () => waste[waste.length - 1];
  const left = () => cols.reduce((n, c) => n + c.length, 0);
  const playable = () => cols.map((c, i) => i).filter(i => cols[i].length && fits(cols[i][cols[i].length - 1], top()));
  const holeScore = () => (left() ? left() : -stock.length);

  function snapshot() { return { cols: cols.map(c => c.slice()), stock: stock.slice(), waste: waste.slice() }; }
  function undo() {
    const s = history.pop(); if (!s || between) return;
    ({ cols, stock, waste } = s); flying = [];
    sfx.tone(420, 0.08, 'sine', 0.08, 300);
  }
  function play(i) {
    history.push(snapshot());
    const c = cols[i].pop(), p = cardPos(i, cols[i].length);
    waste.push(c);
    flying.push({ card: c, x: p.x, y: p.y, tx: geo.waste.x, ty: geo.waste.y, t: 0 });
    sfx.tone(560 + Math.random() * 60, 0.05, 'triangle', 0.1);
    if (!left()) { PP.floatText('Hole in one!', PP.W / 2, geo.y0 + geo.ch, '#ffe08a', 24); endHole(); }
  }
  function draw1() {
    if (!stock.length || between) { sfx.tone(160, 0.08, 'square', 0.05); return; }
    history.push(snapshot());
    const c = stock.pop();
    waste.push(c);
    flying.push({ card: c, x: geo.stock.x, y: geo.stock.y, tx: geo.waste.x, ty: geo.waste.y, t: 0, flip: true });
    sfx.tone(320, 0.04, 'triangle', 0.07);
  }

  function endHole() {
    between = true;
    const sc = holeScore();
    card.push(sc); total += sc;
    const holes = COURSES[course].holes;
    if (card.length >= holes) return finish();
    PP.state = 'over';
    setTimeout(() => {
      PP.menu({
        kind: 'over', title: `Hole ${card.length} done`,
        score: { value: sc, label: sc === 1 ? 'stroke' : 'strokes' },
        text: sc <= 0 ? 'Cleared! Cards left in the deck count as minus strokes.' : `${sc} card${sc === 1 ? '' : 's'} left on the table.`,
        stats: [{ label: 'Total', value: total }, { label: 'Holes left', value: holes - card.length }],
        buttons: [{ label: 'Next hole', primary: true, onClick: () => { PP.hideMenu(); PP.state = 'playing'; between = false; deal(); } }, { label: 'Menu', onClick: PP.showMain }],
      });
    }, 900);
  }
  function finish() {
    const key = `best-${course}-${rule}`, b = store.get(key, null);
    const rec = b === null || total < b;
    if (rec) store.set(key, total);
    if (total <= 0 || rec) { sfx.win(); PP.burst(PP.W / 2, PP.H * 0.3, ['#8bd450', '#fff', '#ffe08a'], 60, 420, 5, 1.4, 300); } else sfx.lose();
    PP.game.overDelay = 1100;
    PP.result({ title: COURSES[course].holes > 1 ? 'Round complete' : 'Hole complete', score: total, label: 'strokes — lower is better', record: rec && b !== null,
      best: rec ? total : b, stats: COURSES[course].holes > 1 ? [{ label: 'Card', value: card.join(' · ') }] : [{ label: 'Time', value: fmt(time) }] });
  }
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 62, pad = 10;
    const side = W / H > 1.7;               // telefono in orizzontale: mazzo a lato
    const st = W / H < 0.8 ? 0.4 : 0.3;
    let cw;
    if (side) cw = Math.min((W - pad * 2) / (7.4 + 1.6), (H - top - pad) / (1.4 * (1 + 4 * st)), 104);
    else cw = Math.min((W - pad * 2) / 7.3, (H - top - pad - 24) / (1.4 * (1 + 4 * st) + 1.4 * 1.35), 104);
    const ch = cw * 1.4;
    const avail = side ? W - pad * 2 - cw * 1.6 : W - pad * 2;
    const gap = (Math.min(avail, cw * 9) - cw * 7) / 6;
    const tw = cw * 7 + gap * 6, th = ch * (1 + 4 * st);
    if (side) {
      const x0 = pad + cw * 1.6 + (avail - tw) / 2, y0 = top + Math.max(0, (H - top - pad - th) / 2);
      geo = { cw, ch, gap, step: ch * st, x0, y0, side, stock: { x: pad + cw * 0.2, y: y0 }, waste: { x: pad + cw * 0.2, y: y0 + ch * 1.3 } };
      return;
    }
    const y0 = top + Math.max(0, (H - top - pad - th - ch * 1.45) / 2);
    const by = y0 + th + ch * 0.3;
    geo = { cw, ch, gap, step: ch * st, x0: (W - tw) / 2, y0, stock: { x: W / 2 - cw * 1.35, y: by }, waste: { x: W / 2 + cw * 0.35, y: by } };
  }
  const cardPos = (i, k) => ({ x: geo.x0 + i * (geo.cw + geo.gap), y: geo.y0 + k * geo.step });

  function draw(ctx, W, H) {
    layout();
    A.table(ctx, W, H, FELT, { material: 'grass', scale: 0.6 });
    if (!cols) { A.grain(ctx, W, H, 0.05); return; }
    const { cw, ch } = geo;
    // "green" chiaro attorno al mazzo, come una buca
    const gp = geo.waste;
    ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = '#c9f29b';
    ctx.beginPath(); if (geo.side) ctx.ellipse(gp.x + cw / 2, gp.y, cw * 1.1, ch * 1.5, 0, 0, Math.PI * 2); else ctx.ellipse(W / 2, gp.y + ch / 2, cw * 2.6, ch * 0.85, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    const playing = PP.state === 'playing' && !between;
    const pl = playing && !flying.length ? playable() : [];
    cols.forEach((col, i) => col.forEach((c, k) => {
      const p = cardPos(i, k), topCard = k === col.length - 1;
      C.face(ctx, p.x, p.y, cw, ch, c, null, playing && topCard ? 0 : (playing ? 0.1 : 0));
    }));
    // mazzo
    const sp = geo.stock;
    if (stock.length) {
      const n = Math.min(4, Math.ceil(stock.length / 4));
      for (let k = n - 1; k >= 0; k--) C.back(ctx, sp.x - k * 1.6, sp.y - k * 1.6, cw, ch, BACK);
      if (playing && !pl.length && !flying.length && Math.sin(PP.time * 4) > 0) { ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(sp.x - 3, sp.y - 3, cw + 6, ch + 6, cw * 0.1); ctx.stroke(); }
    } else C.slot(ctx, sp.x, sp.y, cw, ch, '');
    PP.text(`${stock.length} in deck`, sp.x + cw / 2, sp.y + ch + (geo.side ? 9 : 12), Math.max(10, cw * 0.15), 'rgba(255,255,255,.65)', 'center', 700);
    const wp = geo.waste, shown = waste.length - flying.length;
    if (shown > 1) C.face(ctx, wp.x - 2, wp.y - 1, cw, ch, waste[shown - 2]);
    if (shown > 0) C.face(ctx, wp.x, wp.y, cw, ch, waste[shown - 1]);
    for (const f of flying) {
      const t = easeInOut(clamp(f.t, 0, 1));
      const x = lerp(f.x, f.tx, t), y = lerp(f.y, f.ty, t) - Math.sin(t * Math.PI) * 30;
      ctx.save(); ctx.translate(x + cw / 2, y + ch / 2);
      if (f.flip) { const k = Math.abs(Math.cos(t * Math.PI)); ctx.scale(Math.max(0.05, k), 1); if (t < 0.5) C.back(ctx, -cw / 2, -ch / 2, cw, ch, BACK); else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card); }
      else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card);
      ctx.restore();
    }
    PP.drawFx();
    // tabellone delle buche
    const holes = COURSES[course].holes;
    PP.text(`Hole ${Math.min(card.length + 1, holes)} of ${holes}`, 14, 22, 17, '#fff', 'left', 850);
    PP.text(`Total ${total} · on table ${left()}${rule ? ' · Easy' : ''}`, 14, 43, 11.5, 'rgba(255,255,255,.72)', 'left', 650);
    if (holes > 1 && W > 520) {
      const bw = 26, x0 = W / 2 - (holes * bw) / 2;
      for (let h = 0; h < holes; h++) {
        const x = x0 + h * bw, cur = h === card.length;
        ctx.fillStyle = cur ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.roundRect(x + 2, 12, bw - 4, 34, 6); ctx.fill();
        PP.text(`${h + 1}`, x + bw / 2, 21, 9, 'rgba(255,255,255,.55)', 'center', 700);
        PP.text(h < card.length ? `${card[h]}` : '–', x + bw / 2, 36, 13, h < card.length ? '#fff' : 'rgba(255,255,255,.35)', 'center', 800);
      }
    }
    let bx = W - 110 - 72; if (bx < 170) bx = W - 110 - 72;
    btns.undo = A.button(ctx, bx, 9, 72, 38, 'Undo', { disabled: !history.length || between });
    btns.end = !stock.length && !pl.length && playing && !flying.length ? A.button(ctx, geo.side ? W - 160 : W / 2 - 70, geo.side ? PP.H - 52 : Math.min(PP.H - 50, geo.stock.y + ch + 26), 140, 40, 'Finish hole', { primary: true, color: '#8bd450' }) : null;
    A.grain(ctx, W, H, 0.045);
  }

  // ── INPUT ───────────────────────────────────────
  const inCard = (p, q) => p.x >= q.x && p.x <= q.x + geo.cw && p.y >= q.y && p.y <= q.y + geo.ch;
  function pointerDown(p) {
    if (between) return;
    if (A.hit(p, btns.undo)) return undo();
    if (A.hit(p, btns.end)) return endHole();
    if (inCard(p, geo.stock)) return draw1();
    for (let i = 0; i < 7; i++) {
      const col = cols[i]; if (!col.length) continue;
      const q = cardPos(i, col.length - 1);
      if (p.x >= q.x && p.x <= q.x + geo.cw && p.y >= geo.y0 && p.y <= q.y + geo.ch) {
        if (fits(col[col.length - 1], top())) return play(i);
        PP.floatText(top().r === 13 && rule === 0 ? 'Nothing goes on a King' : 'Needs one higher or lower', q.x + geo.cw / 2, q.y - 4, '#ffd0d0', 13);
        sfx.tone(170, 0.06, 'square', 0.05);
        return;
      }
    }
  }
  function keyDown(code) {
    if (code === 'KeyZ' || code === 'Backspace') undo();
    else if (code === 'Space' || code === 'KeyD') draw1();
    else if (code === 'Enter' && btns.end) endHole();
  }
  function update(dt) {
    if (!between) time += dt;
    for (const f of flying) f.t += dt * 4.2;
    flying = flying.filter(f => f.t < 1);
  }

  function demo(n) {
    start();
    const steps = [0, 10, 18, 4][n];
    for (let k = 0; k < steps; k++) { const pl = playable(); if (pl.length) play(pl[0]); else draw1(); if (between) break; }
    if (n === 2 && !between) { card = [3, 0]; total = 3; hole = 2; }
    flying = []; PP.clearFx(); time = [0, 70, 140, 20][n];
  }

  function icon(c, S) {
    A.table(c, S, S, FELT, { material: 'grass', scale: 0.8, vignette: 0.6 });
    const w = S * 0.2, h = w * 1.4;
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) C.face(c, S * 0.17 + i * w * 1.12, S * 0.1 + k * h * 0.3, w, h, { r: [4, 9, 12, 2, 6, 10, 13, 8, 5][i * 3 + k], s: (i + k) % 4 });
    // bandierina
    c.strokeStyle = '#f4f1ea'; c.lineWidth = S * 0.018; c.beginPath(); c.moveTo(S * 0.72, S * 0.9); c.lineTo(S * 0.72, S * 0.58); c.stroke();
    c.fillStyle = '#e8413c'; c.beginPath(); c.moveTo(S * 0.72, S * 0.58); c.lineTo(S * 0.86, S * 0.63); c.lineTo(S * 0.72, S * 0.68); c.fill();
    A.shadow(c, S * 0.72, S * 0.9, S * 0.06, S * 0.02, 0.5);
    C.face(c, S * 0.26, S * 0.6, w * 1.05, h * 1.05, { r: 7, s: 1 });
  }

  PP.run({
    id: GAME_ID,
    title: 'Golf Solitaire',
    intro: 'Play cards one higher or one lower than the open card to clear seven columns.\nEach deal is a hole: fewer cards left means fewer strokes.',
    stats: () => { const b = store.get(`best-${course}-${rule}`, null); return [{ label: 'Best', value: b === null ? '–' : b, hi: true }, { label: 'Games', value: store.get('played', 0) }]; },
    choices: () => [
      { label: 'Course', style: 'cards', value: course, options: COURSES, onChange: i => { course = i; store.set('course', i); PP.showMain(); } },
      { label: 'Rules', value: rule, options: RULES, descs: ['Nothing can be played on a King', 'Kings and Aces connect'], onChange: i => { rule = i; store.set('rule', i); PP.showMain(); } },
    ],
    pauseText: () => `Hole ${card.length + 1} · total ${total}`,
    init() { course = store.get('course', 1); rule = store.get('rule', 0); },
    start, update, draw, pointerDown, keyDown, demo, icon,
  });
})();
