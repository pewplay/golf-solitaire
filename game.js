// ================================================================
//  GOLF SOLITAIRE — PewPlay (originale PewPlay, revisionato 14/12/2026)
//  Mantenuti: sette colonne da cinque carte, corsi Quick/Short/Full
//  round (1/3/9 buche), regole Classic (niente sul Re) ed Easy
//  (Re e Asso si collegano), punteggio a colpi (carte rimaste, o
//  meno le carte nel mazzo se si libera tutto), undo illimitato,
//  carte disegnate da codice (cards.js), chiavi vecchie
//  golf-solitaire:course/rule/played/best-<corso>-<regola>/muted.
//  Nuovi: guscio pp-start/pp-panel, tema chiaro/scuro, Continue con
//  salvataggio automatico, Hint che cerca la catena più lunga,
//  tastiera completa, mosse invalide spiegate, pausa vera.
//  Shell: fairway a strisce, zero barre: percorso in alto a sinistra,
//  scoreboard colpi totali in alto al centro, fullscreen rosso +
//  pausa/audio in alto a destra (anche nel menu), barra azioni crema
//  in basso. Carte toccate direttamente (anche il mazzo).
// ================================================================
(function () {
  'use strict';
  var C = window.Cards;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), hudEl = $('hud-mode'),
      scoreEl = $('scoreboard'), barEl = $('bar'), msgEl = $('msg'), srEl = $('sr-status'),
      btnPause = $('btn-pause'), btnFs = $('btn-fullscreen');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var COURSES = [
    { label: 'Quick', holes: 1 },
    { label: 'Short course', holes: 3 },
    { label: 'Full round', holes: 9 }
  ];
  var RULES = ['Classic', 'Easy'];
  var BACK = '#1e6b3a';

  // ── salvataggi (prefisso gioco; vecchie chiavi intatte) ──
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('golf-solitaire:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('golf-solitaire:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('golf-solitaire:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── audio da codice ──
  var ac = null;
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* niente audio */ }
  }
  function winSound() { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone(f, 0.22, 'triangle', 0.1); }, i * 120); }); }

  // ── stato ──
  var course = 1, rule = 0;
  var cols, stock, waste, card, total, time, history, flying, particles;
  var between = false, pendingNext = false;
  var state = 'menu'; // menu | playing | paused | over
  var geo = { cw: 60, ch: 84, gap: 6, step: 25, x0: 8, y0: 70, side: false, stock: { x: 0, y: 0 }, waste: { x: 0, y: 0 } };
  var W = 0, H = 0;
  var hintMark = null, msgTimer = 0, cursorCol = 0, kbActive = false;
  var suppressSave = false;

  var SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  var RANKS = ['', 'Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'];
  var cardName = function (c) { return RANKS[c.r] + ' of ' + SUITS[c.s]; };
  var fmt = function (s) { return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  function shuffle(deck, rand) {
    var r = rand || Math.random;
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)), t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    return deck;
  }
  function deal(rand) {
    var deck = [], s, k;
    for (s = 0; s < 4; s++) for (k = 1; k <= 13; k++) deck.push({ r: k, s: s });
    shuffle(deck, rand);
    cols = [];
    for (var i = 0; i < 7; i++) cols.push(deck.slice(i * 5, i * 5 + 5));
    stock = deck.slice(35);
    waste = [stock.pop()];
    history = []; flying = []; particles = []; hintMark = null;
    between = false; pendingNext = false;
  }

  // ── regole (originali) ──
  function fits(a, b) {
    if (!a || !b) return false;
    var d = Math.abs(a.r - b.r);
    return d === 1 || (rule === 1 && d === 12);
  }
  var top = function () { return waste[waste.length - 1]; };
  var colTop = function (i) { return cols[i][cols[i].length - 1]; };
  var left = function () { return cols.reduce(function (n, c) { return n + c.length; }, 0); };
  function playable() {
    var out = [];
    for (var i = 0; i < 7; i++) if (cols[i].length && fits(colTop(i), top())) out.push(i);
    return out;
  }
  var holeScore = function () { return left() ? left() : -stock.length; };
  var canFinish = function () { return state === 'playing' && !between && !stock.length && !playable().length && left() > 0; };

  function freshRound(newCourse, countPlayed) {
    course = newCourse;
    store.set('course', course); store.set('rule', rule);
    card = []; total = 0; time = 0;
    deal();
    if (countPlayed) store.set('played', store.get('played', 0) + 1);
    enterGame();
    save();
    announce(COURSES[course].label + ', ' + RULES[rule] + ' rules. Hole 1 of ' + COURSES[course].holes +
      '. Open card ' + cardName(top()) + '. ' + playable().length + ' cards can play.');
  }
  function enterGame() {
    state = 'playing';
    startEl.classList.add('hidden'); overlayEl.classList.add('hidden');
    hudEl.classList.remove('hidden'); scoreEl.classList.remove('hidden'); btnPause.classList.remove('hidden'); barEl.classList.remove('hidden');
    cursorCol = 0; kbActive = false;
    layout(); updateHud();
  }

  // ── salvataggio automatico / Continue ──
  var pack = function (c) { return c ? [c.r, c.s] : null; };
  var packPile = function (p) { return p.map(pack); };
  function save() {
    if (suppressSave || !cols || state === 'menu') return;
    store.set('save', {
      course: course, rule: rule, card: card.slice(), total: total,
      time: Math.floor(time), pendingNext: pendingNext,
      cols: cols.map(packPile), stock: packPile(stock), waste: packPile(waste),
      history: history.map(function (s) {
        return { cols: s.cols.map(packPile), stock: packPile(s.stock), waste: packPile(s.waste) };
      })
    });
  }
  function loadSave() {
    var sv = store.get('save', null);
    if (!sv || !sv.cols || sv.cols.length !== 7 || !sv.waste || !sv.waste.length) return null;
    return sv; // il salvataggio si cancella solo a giro finito
  }
  function continueGame() {
    var sv = loadSave(); if (!sv) return;
    var un = function (a) { return a ? { r: a[0], s: a[1] } : null; };
    var unPile = function (p) { return p.map(un); };
    course = sv.course; rule = sv.rule;
    card = sv.card || []; total = sv.total || 0; time = sv.time || 0;
    cols = sv.cols.map(unPile); stock = unPile(sv.stock); waste = unPile(sv.waste);
    history = (sv.history || []).map(function (s) {
      return { cols: s.cols.map(unPile), stock: unPile(s.stock), waste: unPile(s.waste) };
    });
    flying = []; particles = []; hintMark = null; between = false;
    pendingNext = !!sv.pendingNext;
    if (pendingNext) deal();
    enterGame();
    save();
    announce('Continued the ' + COURSES[course].label + ': hole ' + (card.length + 1) +
      ' of ' + COURSES[course].holes + ', total ' + total + '. Open card ' + cardName(top()) + '.');
  }

  function snapshot() {
    return { cols: cols.map(function (c) { return c.slice(); }), stock: stock.slice(), waste: waste.slice() };
  }
  function neededRanks() {
    var r = top().r, out = [];
    if (r > 1) out.push(RANKS[r - 1]);
    else if (rule === 1) out.push('King');
    if (r < 13) out.push(RANKS[r + 1]);
    else if (rule === 1) out.push('Ace');
    return out;
  }
  function afterMove(verb) {
    hintMark = null;
    updateHud(); save();
    if (left() === 0) { endHole(); return; }
    var pl = playable();
    if (!stock.length && !pl.length) {
      showMsg('No moves left. Finish the hole for ' + left() + (left() === 1 ? ' stroke.' : ' strokes.'));
      announce('No moves left. Finish the hole for ' + left() + ' strokes.');
    } else {
      announce(verb + ' Open card ' + cardName(top()) + '. ' +
        (pl.length ? pl.length + (pl.length === 1 ? ' card can play.' : ' cards can play.')
                   : 'Nothing fits: draw from the deck (' + stock.length + ' left).'));
    }
  }
  function play(i) {
    if (state !== 'playing' || between) return false;
    if (!cols[i].length) { showMsg('Column ' + (i + 1) + ' is already clear.'); return false; }
    var c = colTop(i);
    if (!fits(c, top())) {
      tone(170, 0.06, 'square', 0.04);
      if (top().r === 13 && rule === 0) showMsg(cardName(c) + ' cannot go on a King: in Classic rules only a Queen fits (Aces connect only in Easy).');
      else showMsg(cardName(c) + ' cannot go on ' + cardName(top()) + ': play a ' + neededRanks().join(' or a ') + '.');
      return false;
    }
    history.push(snapshot());
    cols[i].pop();
    var p = cardPos(i, cols[i].length);
    waste.push(c);
    if (!reduced) flying.push({ card: c, x: p.x, y: p.y, tx: geo.waste.x, ty: geo.waste.y, t: 0 });
    tone(560 + Math.random() * 60, 0.05, 'triangle', 0.09);
    afterMove('Played ' + cardName(c) + ' from column ' + (i + 1) + '.');
    return true;
  }
  function draw1() {
    if (state !== 'playing' || between) return false;
    if (!stock.length) {
      tone(160, 0.08, 'square', 0.04);
      showMsg(playable().length ? 'The deck is empty: play what fits.' : 'The deck is empty and nothing fits. Finish the hole.');
      return false;
    }
    history.push(snapshot());
    var c = stock.pop();
    waste.push(c);
    if (!reduced) flying.push({ card: c, x: geo.stock.x, y: geo.stock.y, tx: geo.waste.x, ty: geo.waste.y, t: 0, flip: true });
    tone(320, 0.04, 'triangle', 0.07);
    afterMove('Drew ' + cardName(c) + '.');
    return true;
  }
  function undo() {
    if (state !== 'playing' || between) return;
    var s = history.pop();
    if (!s) { showMsg('Nothing to undo yet.'); return; }
    cols = s.cols; stock = s.stock; waste = s.waste;
    flying = []; hintMark = null;
    tone(420, 0.08, 'sine', 0.08, 300);
    updateHud(); save();
    announce('Move undone. Open card ' + cardName(top()) + ', ' + stock.length + ' in the deck.');
  }

  function endHole() {
    if (between) return;
    between = true;
    var sc = holeScore();
    card.push(sc); total += sc;
    var holes = COURSES[course].holes;
    updateHud();
    if (card.length >= holes) { finish(sc); return; }
    pendingNext = true;
    save();
    state = 'over';
    if (sc <= 0) { winSound(); burst(); }
    setTimeout(function () {
      showPanel('Hole ' + card.length + ' done', 'Golf Solitaire',
        (sc <= 0 ? 'Cleared the table! Cards left in the deck count as minus strokes.\n'
                 : sc + (sc === 1 ? ' card' : ' cards') + ' left on the table.\n') +
        'Hole score: ' + sc + ' · Total: ' + total + ' · Holes left: ' + (holes - card.length),
        'Next hole', function () {
          deal(); enterGame(); save();
          announce('Hole ' + (card.length + 1) + ' of ' + holes + '. Open card ' + cardName(top()) + '.');
        },
        'Main menu', toMenu);
    }, reduced ? 60 : 900);
    announce('Hole ' + card.length + ' done: ' + sc + ' strokes. Total ' + total + '.');
  }
  function finish(lastScore) {
    state = 'over';
    store.del('save');
    var key = 'best-' + course + '-' + rule, b = store.get(key, null);
    var rec = b === null || total < b;
    if (rec) store.set(key, total);
    if (total <= 0 || (rec && b !== null)) { winSound(); burst(); }
    else tone(330, 0.25, 'triangle', 0.08, 220);
    var holes = COURSES[course].holes;
    setTimeout(function () {
      showPanel(
        rec && b !== null ? 'New best score!' : (holes > 1 ? 'Round complete' : 'Hole complete'),
        'Golf Solitaire',
        'Total: ' + total + ' strokes — lower is better.\n' +
        (holes > 1 ? 'Scorecard: ' + card.join(' · ') + '\n' : '') +
        'Time: ' + fmt(time) + ' · Best (' + COURSES[course].label + ', ' + RULES[rule] + '): ' + (rec ? total : b) +
        (b === null ? ' (first score on this course)' : ''),
        'Play again', function () { freshRound(course, true); },
        'Main menu', toMenu);
    }, reduced ? 60 : 1000);
    announce('Round complete: ' + total + ' strokes.' + (rec && b !== null ? ' New best score!' : ''));
    updateHud();
  }
  function burst() {
    if (reduced) return;
    for (var i = 0; i < 60; i++) particles.push({
      x: W / 2, y: H * 0.32, vx: (Math.random() - 0.5) * 520, vy: -Math.random() * 420 - 60,
      life: 1.3 + Math.random(), col: ['#8bd450', '#fffdf4', '#ffd54a', '#e8413c'][i % 4]
    });
  }

  // ── hint: catena più lunga senza pescare ──
  function bestChain() {
    var heights = cols.map(function (c) { return c.length; });
    var best = [], nodes = 0;
    function dfs(hs, rank, path, leftCards) {
      if (path.length > best.length) best = path.slice();
      if (++nodes > 60000) return;
      if (path.length + leftCards <= best.length) return;
      var moves = [];
      for (var i = 0; i < 7; i++) {
        if (!hs[i]) continue;
        var c = cols[i][hs[i] - 1];
        var d = Math.abs(c.r - rank);
        if (d === 1 || (rule === 1 && d === 12)) moves.push(i);
      }
      moves.sort(function (a, b) { return hs[b] - hs[a]; });
      for (var m = 0; m < moves.length; m++) {
        var i2 = moves[m], c2 = cols[i2][hs[i2] - 1];
        hs[i2]--; path.push(i2);
        dfs(hs, c2.r, path, leftCards - 1);
        path.pop(); hs[i2]++;
        if (nodes > 60000) return;
      }
    }
    dfs(heights, top().r, [], left());
    return best;
  }
  function showHint() {
    if (state !== 'playing' || between) return;
    var chain = bestChain();
    if (chain.length) {
      var i = chain[0], c = colTop(i);
      hintMark = { col: i, until: performance.now() + 4500 };
      var text = 'Hint: play ' + cardName(c) + ' from column ' + (i + 1) + ' on ' + cardName(top()) +
        (chain.length > 1 ? ' — a run of ' + chain.length + ' cards is possible from there.'
                          : ' — it is the only card that fits.');
      showMsg(text); announce(text);
      tone(880, 0.07, 'sine', 0.06);
    } else if (stock.length) {
      hintMark = { draw: true, until: performance.now() + 4500 };
      var t2 = top().r === 13 && rule === 0
        ? 'Hint: only a Queen fits on a King, and none is open. Draw a card (' + stock.length + ' left).'
        : 'Hint: nothing fits on ' + cardName(top()) + '. Draw a card (' + stock.length + ' left).';
      showMsg(t2); announce(t2);
      tone(880, 0.07, 'sine', 0.06);
    } else {
      var t3 = 'Hint: no moves left. Finish the hole for ' + left() + (left() === 1 ? ' stroke.' : ' strokes.');
      showMsg(t3); announce(t3);
    }
  }

  // ── geometria (originale, con spazio per HUD e barra azioni) ──
  function layout() {
    /* reserve the HUD row(s) on top and the cream action bar below:
       the columns never slide under either */
    var portrait = W <= 640;
    var topPad = portrait ? 152 : (H <= 520 ? 82 : 118);
    var bottomPad = H <= 520 && !portrait ? 70 : 92;
    var pad = Math.max(12, Math.min(40, W * 0.03));
    var side = W / H > 1.7;               // telefono in orizzontale: mazzo a lato
    var st = W / H < 0.8 ? 0.4 : 0.3;
    var cw;
    if (side) cw = Math.min((W - pad * 2) / 9.0, (H - topPad - bottomPad) / (1.4 * (1 + 4 * st)), 118);
    else cw = Math.min((W - pad * 2) / 7.3, (H - topPad - bottomPad) / (1.4 * (1 + 4 * st) + 1.4 * 1.35), 118);
    cw = Math.max(28, cw);
    var ch = cw * 1.4;
    var avail = side ? W - pad * 2 - cw * 1.6 : W - pad * 2;
    var gap = (Math.min(avail, cw * 9) - cw * 7) / 6;
    var tw = cw * 7 + gap * 6, th = ch * (1 + 4 * st);
    if (side) {
      var x0 = pad + cw * 1.6 + (avail - tw) / 2;
      var y0 = topPad + Math.max(0, (H - topPad - bottomPad - th) / 2);
      geo = { cw: cw, ch: ch, gap: gap, step: ch * st, x0: x0, y0: y0, side: true,
              stock: { x: pad + cw * 0.2, y: y0 }, waste: { x: pad + cw * 0.2, y: y0 + ch * 1.18 } };
      return;
    }
    var y1 = topPad + Math.max(0, (H - topPad - bottomPad - th - ch * 1.45) / 2);
    var by = y1 + th + ch * 0.3;
    geo = { cw: cw, ch: ch, gap: gap, step: ch * st, x0: (W - tw) / 2, y0: y1, side: false,
            stock: { x: W / 2 - cw * 1.35, y: by }, waste: { x: W / 2 + cw * 0.35, y: by } };
  }
  var cardPos = function (i, k) { return { x: geo.x0 + i * (geo.cw + geo.gap), y: geo.y0 + k * geo.step }; };

  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  }
  window.addEventListener('resize', resize);

  // ── disegno ──
  function outline(x, y, w, h, col, dash) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, geo.cw * 0.11);
    ctx.lineWidth = 3; ctx.strokeStyle = col;
    if (dash) ctx.setLineDash([7, 5]);
    ctx.stroke(); ctx.restore();
  }
  function flag(x, y, s) {
    ctx.save();
    ctx.strokeStyle = '#f4f1ea'; ctx.lineWidth = Math.max(2, s * 0.05); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - s); ctx.stroke();
    ctx.fillStyle = '#e8413c';
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.55, y - s * 0.82); ctx.lineTo(x, y - s * 0.64); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(x, y + 2, s * 0.22, s * 0.07, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function draw() {
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    var g = ctx.createRadialGradient(W / 2, H * 0.38, 20, W / 2, H / 2, Math.max(W, H) * 0.85);
    if (light) { g.addColorStop(0, '#4a9a58'); g.addColorStop(1, '#2b6a35'); }
    else { g.addColorStop(0, '#2b6a35'); g.addColorStop(1, '#17351f'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // strisce da fairway falciato
    ctx.save(); ctx.globalAlpha = light ? 0.08 : 0.1; ctx.fillStyle = '#ffffff';
    var bw = Math.max(46, W / 14);
    for (var bx = 0; bx < W; bx += bw * 2) ctx.fillRect(bx, 0, bw, H);
    ctx.restore();
    // rough scuro ai bordi + linea crema, come il bordo del campo
    ctx.save();
    ctx.strokeStyle = light ? 'rgba(20,60,28,.5)' : 'rgba(0,0,0,.45)';
    ctx.lineWidth = Math.max(10, Math.min(20, W * 0.016));
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, W - ctx.lineWidth, H - ctx.lineWidth);
    ctx.strokeStyle = 'rgba(255,253,244,.4)'; ctx.lineWidth = 2;
    var inset = Math.max(10, Math.min(20, W * 0.016)) + 5;
    ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    // bunker di sabbia negli angoli bassi
    ctx.fillStyle = light ? 'rgba(238,220,170,.75)' : 'rgba(214,192,140,.5)';
    [[W * 0.06, H * 0.97, W * 0.13], [W * 0.95, H * 0.98, W * 0.11]].forEach(function (b) {
      ctx.beginPath(); ctx.ellipse(b[0], b[1], b[2], b[2] * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
    if (!cols) return;
    layout();
    var cw = geo.cw, ch = geo.ch, i, k;
    // "green" chiaro attorno alla carta scoperta, come una buca
    var gp = geo.waste;
    ctx.save(); ctx.globalAlpha = 0.2; ctx.fillStyle = '#c9f29b';
    ctx.beginPath();
    if (geo.side) ctx.ellipse(gp.x + cw / 2, gp.y + ch / 2, cw * 1.05, ch * 1.35, 0, 0, Math.PI * 2);
    else ctx.ellipse(W / 2, gp.y + ch / 2, cw * 2.6, ch * 0.85, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.restore();

    var playing = state === 'playing' && !between;
    var pl = playing ? playable() : [];
    for (i = 0; i < 7; i++) {
      var col = cols[i];
      if (!col.length) {
        var ep = cardPos(i, 0);
        C.slot(ctx, ep.x, ep.y, cw, ch, '');
        flag(ep.x + cw / 2, ep.y + ch * 0.72, ch * 0.42);
      }
      for (k = 0; k < col.length; k++) {
        var p = cardPos(i, k), isTop = k === col.length - 1;
        C.face(ctx, p.x, p.y, cw, ch, col[k], null, playing && !isTop ? 0.1 : 0);
      }
    }
    // mazzo
    var sp = geo.stock;
    if (stock.length) {
      var n = Math.min(4, Math.ceil(stock.length / 4));
      for (k = n - 1; k >= 0; k--) C.back(ctx, sp.x - k * 1.6, sp.y - k * 1.6, cw, ch, BACK);
      if (playing && !pl.length && (reduced || Math.sin(performance.now() / 250) > 0)) outline(sp.x, sp.y, cw, ch, '#ffe08a');
    } else C.slot(ctx, sp.x, sp.y, cw, ch, '');
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.font = '700 ' + Math.max(10, cw * 0.15) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (geo.side) ctx.fillText(stock.length + ' in deck', sp.x + cw / 2, sp.y - 12);
    else ctx.fillText(stock.length + ' in deck', sp.x + cw / 2, sp.y + ch + 13);
    ctx.restore();
    // carta scoperta (quelle in volo non sono ancora arrivate)
    var wp = geo.waste, shown = waste.length - flying.length;
    if (shown > 1) C.face(ctx, wp.x - 2, wp.y - 1, cw, ch, waste[shown - 2]);
    if (shown > 0) C.face(ctx, wp.x, wp.y, cw, ch, waste[shown - 1]);
    flying.forEach(function (f) {
      var t = clamp(f.t, 0, 1), e = t * t * (3 - 2 * t);
      var x = f.x + (f.tx - f.x) * e, y = f.y + (f.ty - f.y) * e - Math.sin(e * Math.PI) * 30;
      ctx.save(); ctx.translate(x + cw / 2, y + ch / 2);
      if (f.flip) {
        var kk = Math.abs(Math.cos(e * Math.PI));
        ctx.scale(Math.max(0.05, kk), 1);
        if (e < 0.5) C.back(ctx, -cw / 2, -ch / 2, cw, ch, BACK);
        else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card);
      } else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card);
      ctx.restore();
    });
    // evidenze: hint e cursore tastiera
    if (hintMark && performance.now() < hintMark.until) {
      if (hintMark.draw) outline(geo.stock.x, geo.stock.y, cw, ch, '#2fd47a');
      else if (cols[hintMark.col].length) {
        var hp = cardPos(hintMark.col, cols[hintMark.col].length - 1);
        outline(hp.x, hp.y, cw, ch, '#2fd47a');
        outline(geo.waste.x, geo.waste.y, cw, ch, '#ffd54a', true);
      }
    }
    if (kbActive && playing) {
      var cp = cols[cursorCol].length ? cardPos(cursorCol, cols[cursorCol].length - 1) : cardPos(cursorCol, 0);
      outline(cp.x, cp.y, cw, ch, '#ffffff');
    }
    particles.forEach(function (pt) {
      ctx.save(); ctx.globalAlpha = clamp(pt.life, 0, 1);
      ctx.fillStyle = pt.col; ctx.beginPath(); ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    });
  }

  var lastT = 0;
  function loop(t) {
    requestAnimationFrame(loop);
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
    if (state === 'playing' && !between) {
      time += dt;
      if (Math.floor(time) !== loop._sec) {
        loop._sec = Math.floor(time);
        if (Math.floor(time) % 5 === 0) save();
      }
    }
    flying.forEach(function (f) { f.t += dt * 4.2; });
    flying = flying.filter(function (f) { return f.t < 1; });
    particles.forEach(function (pt) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 520 * dt; pt.life -= dt; });
    particles = particles.filter(function (pt) { return pt.life > 0; });
    draw();
  }

  // ── input puntatore ──
  var inRect = function (p, x, y, w, h) { return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; };
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing' || between) return;
    kbActive = false;
    var p = { x: e.clientX, y: e.clientY };
    if (inRect(p, geo.stock.x, geo.stock.y, geo.cw, geo.ch)) { draw1(); e.preventDefault(); return; }
    if (inRect(p, geo.waste.x, geo.waste.y, geo.cw, geo.ch)) {
      showMsg('Open card: ' + cardName(top()) + '. Play a ' + neededRanks().join(' or a ') + '.' +
        (top().r === 13 && rule === 0 ? ' Aces connect only in Easy rules.' : ''));
      e.preventDefault(); return;
    }
    for (var i = 0; i < 7; i++) {
      if (!cols[i].length) continue;
      var q = cardPos(i, cols[i].length - 1);
      if (p.x >= q.x && p.x <= q.x + geo.cw && p.y >= geo.y0 && p.y <= q.y + geo.ch) {
        cursorCol = i;
        play(i);
        e.preventDefault();
        return;
      }
    }
  });

  // ── tastiera ──
  function describeColumn(i) {
    return cols[i].length
      ? 'Column ' + (i + 1) + ': ' + cardName(colTop(i)) + ' on top, ' + cols[i].length + ' cards.'
      : 'Column ' + (i + 1) + ' is clear.';
  }
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT') return;
    if (state === 'menu') return;
    if (e.code === 'KeyM') { toggleSound(); return; }
    if (e.code === 'Escape' && fsElement()) return; // Esc exits fullscreen, no pause/resume
    if (state === 'paused') { if (e.code === 'Escape' || e.code === 'KeyP') resume(); return; }
    if (state !== 'playing') return;
    var handled = true;
    if (e.code === 'Escape' || e.code === 'KeyP') pause();
    else if (e.code === 'KeyZ' || e.code === 'Backspace') undo();
    else if (e.code === 'KeyH') showHint();
    else if (e.code === 'KeyD') draw1();
    else if (e.code === 'Space') { if (tag === 'BUTTON') handled = false; else draw1(); }
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      kbActive = true;
      cursorCol = (cursorCol + (e.code === 'ArrowLeft' ? 6 : 1)) % 7;
      announce(describeColumn(cursorCol) + ' Open card ' + cardName(top()) + '.');
    } else if (e.code === 'Enter') {
      if (tag === 'BUTTON') handled = false;
      else if (canFinish()) endHole();
      else { kbActive = true; play(cursorCol); }
    } else if (/^Digit[1-7]$/.test(e.code)) {
      kbActive = true;
      cursorCol = Number(e.code.slice(5)) - 1;
      play(cursorCol);
    } else handled = false;
    if (handled) e.preventDefault();
  });

  // ── HUD / messaggi / pannelli ──
  function updateHud() {
    if (!cols) return;
    var holes = COURSES[course].holes;
    $('hud-mode-name').textContent = COURSES[course].label + ' · ' + RULES[rule];
    $('hud-mode-sub').textContent = rule ? 'Kings & Aces connect' : 'One rank up or down';
    $('hud-hole').textContent = 'Hole ' + Math.min(card.length + 1, holes) + ' of ' + holes;
    $('hud-total').textContent = total;
    $('hud-bar').style.width = (card.length / holes * 100) + '%';
    $('hud-table').textContent = left() + ' on table · ' + stock.length + ' in deck';
    $('btn-undo').disabled = !history.length || between;
    $('btn-draw').disabled = !stock.length || between;
    $('btn-finish').disabled = !canFinish();
  }
  function showMsg(text) {
    msgEl.textContent = text; msgEl.classList.remove('hidden');
    clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { msgEl.classList.add('hidden'); }, 3600);
  }
  function announce(text) { srEl.textContent = text; }
  var panelCb = {};
  function showPanel(eyebrow, title, text, primaryLabel, primaryCb, secondaryLabel, secondaryCb) {
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    var bp = $('ov-primary'), bs = $('ov-secondary');
    bp.textContent = primaryLabel; panelCb.primary = primaryCb;
    if (secondaryLabel) { bs.textContent = secondaryLabel; bs.classList.remove('hidden'); panelCb.secondary = secondaryCb; }
    else bs.classList.add('hidden');
    overlayEl.classList.remove('hidden');
    bp.focus();
  }
  $('ov-primary').addEventListener('click', function () { if (panelCb.primary) panelCb.primary(); });
  $('ov-secondary').addEventListener('click', function () { if (panelCb.secondary) panelCb.secondary(); });
  $('ov-menu').addEventListener('click', toMenu);

  function pause() {
    if (state !== 'playing') return;
    state = 'paused'; save();
    showPanel('Paused', 'Golf Solitaire',
      COURSES[course].label + ' · ' + RULES[rule] + ' · Hole ' + (card.length + 1) + ' of ' +
      COURSES[course].holes + '\nTotal ' + total + ' · ' + left() + ' on table · ' + fmt(time),
      'Resume', resume, 'Restart round', function () { freshRound(course, false); });
  }
  function resume() { if (state !== 'paused') return; state = 'playing'; overlayEl.classList.add('hidden'); updateHud(); }
  function toMenu() {
    if (state !== 'menu') save();
    state = 'menu';
    overlayEl.classList.add('hidden');
    hudEl.classList.add('hidden'); scoreEl.classList.add('hidden'); btnPause.classList.add('hidden'); barEl.classList.add('hidden');
    msgEl.classList.add('hidden');
    refreshStart();
    startEl.classList.remove('hidden');
  }
  var fsGuardUntil = 0;
  document.addEventListener('visibilitychange', function () { if (document.hidden && state === 'playing') pause(); });
  window.addEventListener('blur', function () {
    if (state === 'playing' && performance.now() > fsGuardUntil) pause();
  });

  function toggleSound() {
    muted = !muted; store.set('muted', muted); paintSound();
    if (!muted) tone(660, 0.06, 'triangle', 0.07);
  }
  function paintSound() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  $('btn-sound').addEventListener('click', function (e) { toggleSound(); e.currentTarget.blur(); });
  $('btn-pause').addEventListener('click', function (e) { pause(); e.currentTarget.blur(); });
  // fullscreen: red button inside the game, also in the menu.
  // iPhone Safari has no element fullscreen: button hidden.
  // If the request is refused (iframe without allowfullscreen) it hides.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', function () { fsGuardUntil = performance.now() + 800; syncFs(); });
  document.addEventListener('webkitfullscreenchange', function () { fsGuardUntil = performance.now() + 800; syncFs(); });
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur(); fsGuardUntil = performance.now() + 800;
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  [btnFs, btnPause, $('btn-sound')].forEach(function (b) {
    b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  });
  $('btn-undo').addEventListener('click', function (e) { undo(); e.currentTarget.blur(); });
  $('btn-hint').addEventListener('click', function (e) { showHint(); e.currentTarget.blur(); });
  $('btn-draw').addEventListener('click', function (e) { draw1(); e.currentTarget.blur(); });
  $('btn-finish').addEventListener('click', function (e) { if (canFinish()) endHole(); e.currentTarget.blur(); });

  // ── schermata iniziale ──
  function refreshStart() {
    $('btn-rule-0').setAttribute('aria-pressed', String(rule === 0));
    $('btn-rule-1').setAttribute('aria-pressed', String(rule === 1));
    $('rule-desc').textContent = rule === 0
      ? 'Nothing can be played on a King.'
      : 'Kings and Aces connect: play an Ace on a King and back.';
    var sv = loadSave(), bc = $('btn-continue');
    if (sv) {
      bc.textContent = 'Continue ' + COURSES[sv.course].label + ' — hole ' +
        Math.min((sv.card || []).length + 1, COURSES[sv.course].holes) + ' of ' +
        COURSES[sv.course].holes + ', total ' + (sv.total || 0);
      bc.classList.remove('hidden');
    } else bc.classList.add('hidden');
    var bests = [];
    COURSES.forEach(function (c, i) {
      var b = store.get('best-' + i + '-' + rule, null);
      if (b !== null) bests.push(c.label + ' ' + b);
    });
    var played = store.get('played', 0);
    $('record').textContent = bests.length
      ? 'Best (' + RULES[rule] + '): ' + bests.join(' · ') + (played ? ' · Rounds: ' + played : '')
      : 'Tip: count your options before drawing — a long run saves deck cards.';
  }
  [0, 1, 2].forEach(function (i) {
    $('btn-course-' + i).addEventListener('click', function () { freshRound(i, true); });
  });
  [0, 1].forEach(function (i) {
    $('btn-rule-' + i).addEventListener('click', function () {
      rule = i; store.set('rule', rule); refreshStart();
      tone(660, 0.05, 'triangle', 0.06);
    });
  });
  $('btn-continue').addEventListener('click', continueGame);

  // ── disposizioni per screenshot e prove ──
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1103515245 + 12345) >>> 0; return ((s >>> 16) & 0x7fff) / 0x8000; }; }
  function arrange(n) {
    suppressSave = true;
    course = n === 2 ? 2 : 1; rule = 0;
    if (n === 4 || n === 5) {
      // 4: una carta da liberare tutto · 5: bloccato, mazzo vuoto
      card = []; total = 0; time = 65; history = []; flying = []; particles = []; hintMark = null;
      between = false; pendingNext = false;
      if (n === 4) {
        cols = [[{ r: 9, s: 1 }], [], [], [], [], [], []];
        stock = [{ r: 5, s: 0 }, { r: 3, s: 2 }];
        waste = [{ r: 8, s: 0 }];
      } else {
        cols = [[{ r: 13, s: 0 }], [{ r: 4, s: 1 }], [{ r: 9, s: 3 }], [], [], [], []];
        stock = [];
        waste = [{ r: 13, s: 2 }];
      }
      enterGame(); updateHud();
      return;
    }
    var seeds = [0, 1234, 8812, 30210], steps = [0, 10, 18, 4], times = [0, 70, 140, 20];
    card = n === 2 ? [3, 0, -2] : [];
    total = n === 2 ? 1 : 0;
    time = times[n] || 0;
    deal(rng(seeds[n] || 1234));
    state = 'playing';
    for (var k = 0; k < (steps[n] || 0); k++) {
      var chain = bestChain();
      if (chain.length) play(chain[0]);
      else if (stock.length) draw1();
      else break;
      if (between) break;
    }
    flying = []; particles = []; hintMark = null;
    enterGame(); updateHud();
    if (n === 3) showHint();
  }
  window.__golf = {
    arrange: arrange,
    state: function () {
      return {
        state: state, course: course, rule: rule, card: card.slice(), total: total,
        time: Math.floor(time), between: between, pendingNext: pendingNext,
        cols: cols.map(function (c) { return c.map(function (x) { return [x.r, x.s]; }); }),
        stock: stock.map(function (x) { return [x.r, x.s]; }),
        waste: waste.map(function (x) { return [x.r, x.s]; }),
        left: left(), playable: playable(), canFinish: canFinish(),
        history: history.length, hint: bestChain()
      };
    },
    geo: function () { return { cw: geo.cw, ch: geo.ch, x0: geo.x0, y0: geo.y0, gap: geo.gap, step: geo.step, side: geo.side }; },
    cardXY: function (i) {
      var p = cardPos(i, Math.max(0, cols[i].length - 1));
      return { x: p.x + geo.cw / 2, y: p.y + geo.ch / 2 };
    },
    stockXY: function () { return { x: geo.stock.x + geo.cw / 2, y: geo.stock.y + geo.ch / 2 }; },
    wasteXY: function () { return { x: geo.waste.x + geo.cw / 2, y: geo.waste.y + geo.ch / 2 }; }
  };

  // ── avvio ──
  course = clamp(store.get('course', 1), 0, 2);
  rule = clamp(store.get('rule', 0), 0, 1);
  card = []; total = 0; time = 0;
  deal(rng(8812));
  resize(); paintSound(); refreshStart(); updateHud();
  requestAnimationFrame(loop);
})();
