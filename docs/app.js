// LearnIO : interface web. Toute la logique (automate simulé, physique de la
// scène) est dans le cœur Rust compilé en WebAssembly ; ce fichier ne fait
// qu'afficher son état et lui transmettre les actions de l'utilisateur.
'use strict';
(async function () {
  const $ = (id) => document.getElementById(id);
  const SVG = 'http://www.w3.org/2000/svg';

  // Description des entrées/sorties pour l'affichage. Les noms viennent du cœur.
  const META = {
    S1: ['%I0.0', "Capteur d'entrée : une caisse arrive"],
    S2: ['%I0.1', 'Capteur du poussoir : caisse devant le vérin'],
    V1_RENTRE: ['%I0.2', 'Vérin rentré'],
    V1_SORTI: ['%I0.3', 'Vérin sorti à fond'],
    BP_MARCHE: ['%I0.4', 'Bouton MARCHE'],
    BP_ARRET: ['%I0.5', 'Bouton ARRÊT'],
    M1: ['%Q0.0', 'Moteur du convoyeur'],
    V1: ['%Q0.1', 'Sortir le vérin'],
    H1: ['%Q0.2', 'Voyant du pupitre'],
  };
  const EXAMPLES = ['tri', 'simple', 'compteur'];
  const KEY = 'learnio.programme.v1';

  // ---------- Chargement du cœur ----------
  let X;
  try {
    const res = await fetch('learnio_core.wasm');
    if (!res.ok) throw new Error('fichier introuvable');
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
    X = instance.exports;
  } catch (e) {
    $('story').textContent = "Le simulateur n'a pas pu démarrer dans ce navigateur.";
    return;
  }
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const out = () => dec.decode(new Uint8Array(X.memory.buffer, X.out_ptr(), X.out_len()));
  function loadProgram(src) {
    const bytes = enc.encode(src);
    if (bytes.length > X.in_cap()) return [false, 'Programme trop long (maximum ' + X.in_cap() + ' caractères).'];
    new Uint8Array(X.memory.buffer, X.in_ptr(), bytes.length).set(bytes);
    const ok = X.load(bytes.length) === 0;
    return [ok, out()];
  }
  X.io_dump();
  const IO = out().trim().split('\n').map((l) => { const [name, dir] = l.split('\t'); return { name, input: dir === 'I' }; });
  const idx = (name) => IO.findIndex((v) => v.name === name);

  // ---------- Exemples ----------
  const examples = { vide: '// Écrivez votre programme ici.\n' };
  await Promise.all(EXAMPLES.map(async (n) => {
    try { const r = await fetch('exemples/' + n + '.txt'); if (r.ok) examples[n] = (await r.text()).slice(0, 16000); } catch (e) { /* exemple indisponible */ }
  }));

  // ---------- Dessin de la scène ----------
  const P = (x, y, z) => [400 + (x - y) * 34.6, 110 + (x + y) * 20 - z * 40];
  const pts = (a) => a.map((p) => P(p[0], p[1], p[2]).map((v) => v.toFixed(1)).join(',')).join(' ');
  const scene = $('scene');
  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    (parent || scene).appendChild(e);
    return e;
  }
  const poly = (a, fill, extra, parent) => el('polygon', Object.assign({ points: pts(a), fill }, extra || {}), parent);
  function line(a, b, attrs, parent) {
    const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]);
    return el('line', Object.assign({ x1: p[0], y1: p[1], x2: q[0], y2: q[1] }, attrs), parent);
  }
  // Sol et quadrillage
  poly([[0.2, 0.8, 0], [10, 0.8, 0], [10, 6.8, 0], [0.2, 6.8, 0]], '#1b2027', { stroke: '#2c333d' });
  for (let x = 2; x < 10; x += 2) line([x, 0.8, 0], [x, 6.8, 0], { stroke: '#262d36' });
  for (let y = 2; y < 6.8; y += 2) line([0.2, y, 0], [10, y, 0], { stroke: '#262d36' });
  // Vérin (derrière le convoyeur)
  line([5.85, 2.2, 0], [5.85, 2.2, 1], { stroke: '#3a4350', 'stroke-width': 4 });
  line([6.15, 2.2, 0], [6.15, 2.2, 1], { stroke: '#3a4350', 'stroke-width': 4 });
  poly([[5.7, 2.9, 1], [6.3, 2.9, 1], [6.3, 2.9, 1.5], [5.7, 2.9, 1.5]], '#4a5564');
  poly([[6.3, 1.6, 1], [6.3, 2.9, 1], [6.3, 2.9, 1.5], [6.3, 1.6, 1.5]], '#3d4754');
  poly([[5.7, 1.6, 1.5], [6.3, 1.6, 1.5], [6.3, 2.9, 1.5], [5.7, 2.9, 1.5]], '#66727f');
  // Capteur S2, à côté du vérin
  line([6.55, 2.85, 0], [6.55, 2.85, 2.1], { stroke: '#9aa4b2', 'stroke-width': 4, 'stroke-linecap': 'round' });
  const headS2 = el('circle', { cx: P(6.55, 2.85, 2.1)[0], cy: P(6.55, 2.85, 2.1)[1], r: 7, stroke: '#14181d', 'stroke-width': 2 });
  // Convoyeur
  poly([[1, 4.5, 1], [9, 4.5, 1], [9, 4.5, 0], [1, 4.5, 0]], '#232a33');
  poly([[9, 3, 1], [9, 4.5, 1], [9, 4.5, 0], [9, 3, 0]], '#1a1f26');
  poly([[1, 3, 1], [9, 3, 1], [9, 4.5, 1], [1, 4.5, 1]], '#2f3742', { stroke: '#465160' });
  const stripes = el('path', { fill: 'none', 'stroke-width': 3, 'stroke-linecap': 'round' });
  // Tige et plateau du vérin
  const rod = el('line', { stroke: '#c3cad4', 'stroke-width': 5, 'stroke-linecap': 'round' });
  const plate = el('polygon', { fill: '#aab4c0', stroke: '#14181d' });
  // Caisses sur le convoyeur
  const beltLayer = el('g', {});
  // Bac : fond, caisses tombées, parois avant
  poly([[5.3, 4.8, 0], [6.7, 4.8, 0], [6.7, 6, 0], [5.3, 6, 0]], '#10161d');
  poly([[5.3, 4.8, 0], [6.7, 4.8, 0], [6.7, 4.8, 0.6], [5.3, 4.8, 0.6]], '#1c2835');
  poly([[5.3, 4.8, 0], [5.3, 6, 0], [5.3, 6, 0.6], [5.3, 4.8, 0.6]], '#18222d');
  const binLayer = el('g', {});
  poly([[5.3, 6, 0], [6.7, 6, 0], [6.7, 6, 0.6], [5.3, 6, 0.6]], '#2b3a48', { stroke: '#3b4d60' });
  poly([[6.7, 4.8, 0], [6.7, 6, 0], [6.7, 6, 0.6], [6.7, 4.8, 0.6]], '#223040', { stroke: '#3b4d60' });
  // Capteur S1, devant le convoyeur
  line([2.5, 4.7, 0], [2.5, 4.7, 1.7], { stroke: '#9aa4b2', 'stroke-width': 4, 'stroke-linecap': 'round' });
  const headS1 = el('circle', { cx: P(2.5, 4.7, 1.7)[0], cy: P(2.5, 4.7, 1.7)[1], r: 7, stroke: '#14181d', 'stroke-width': 2 });
  // Étiquettes
  function chip(name, x, y, from) {
    line(from, from, { stroke: '#5b6573', x2: x + 46, y2: y + 12 });
    const g = el('g', { class: 'mono', 'font-size': 14, 'font-weight': 700 });
    const r = el('rect', { x, y, width: 92, height: 24, rx: 5, stroke: '#14181d' }, g);
    const t = el('text', { x: x + 46, y: y + 17, 'text-anchor': 'middle' }, g);
    t.textContent = name + ' ' + META[name][0];
    return { r, t, i: idx(name) };
  }
  const chips = [
    chip('S1', 200, 150, [2.5, 4.7, 1.7]),
    chip('V1', 440, 112, [6, 2.2, 1.5]),
    chip('S2', 580, 160, [6.55, 2.85, 2.1]),
    chip('M1', 622, 372, [9, 3.75, 0.5]),
  ];
  // Réserve de caisses
  const N_BOX = 8;
  const boxes = [];
  for (let i = 0; i < N_BOX; i++) {
    const g = el('g', {}, beltLayer);
    boxes.push({ g, a: el('polygon', { fill: '#a8731d' }, g), b: el('polygon', { fill: '#8a5d15' }, g), c: el('polygon', { fill: '#d99a2e', stroke: '#8a5d15' }, g) });
  }
  function drawBox(o, x, y, z, alpha) {
    const hx = 0.5, hy = 0.45, h = 0.8;
    o.a.setAttribute('points', pts([[x - hx, y + hy, z], [x + hx, y + hy, z], [x + hx, y + hy, z + h], [x - hx, y + hy, z + h]]));
    o.b.setAttribute('points', pts([[x + hx, y - hy, z], [x + hx, y + hy, z], [x + hx, y + hy, z + h], [x + hx, y - hy, z + h]]));
    o.c.setAttribute('points', pts([[x - hx, y - hy, z + h], [x + hx, y - hy, z + h], [x + hx, y + hy, z + h], [x - hx, y + hy, z + h]]));
    o.g.setAttribute('opacity', alpha.toFixed(2));
    const layer = y > 4.55 ? binLayer : beltLayer;
    if (o.g.parentNode !== layer) layer.appendChild(o.g);
    o.g.removeAttribute('display');
  }

  // ---------- Table des variables ----------
  const rows = [];
  IO.forEach((v, i) => {
    const m = META[v.name] || ['', ''];
    const row = document.createElement('div'); row.className = 'io';
    const nm = document.createElement('div'); nm.className = 'nm';
    const b = document.createElement('b'); b.className = 'mono'; b.textContent = v.name;
    const s = document.createElement('small'); s.textContent = m[0] + ' · ' + m[1];
    nm.append(b, s);
    const val = document.createElement('span'); val.className = 'val mono'; val.textContent = '0';
    const f = document.createElement('div'); f.className = 'force'; f.setAttribute('role', 'group'); f.setAttribute('aria-label', 'Forçage de ' + v.name);
    const fb = ['—', '0', '1'].map((t, mode) => {
      const bt = document.createElement('button'); bt.textContent = t; bt.className = 'mono';
      bt.setAttribute('aria-label', mode === 0 ? 'Ne pas forcer ' + v.name : 'Forcer ' + v.name + ' à ' + t);
      bt.addEventListener('click', () => X.set_force(i, mode));
      f.appendChild(bt); return bt;
    });
    row.append(nm, val, f);
    $(v.input ? 'ins' : 'outs').appendChild(row);
    rows.push({ val, fb });
  });

  // ---------- Commandes ----------
  function setRun(on) { X.set_run(on ? 1 : 0); }
  $('bRun').addEventListener('click', () => setRun(true));
  $('bStop').addEventListener('click', () => setRun(false));
  $('bReset').addEventListener('click', () => { X.reset(); });

  function pushButton(id, i) {
    const b = $(id); let t0 = 0, timer = 0, held = false;
    const down = () => { if (held) return; held = true; clearTimeout(timer); t0 = performance.now(); X.set_button(i, 1); b.classList.add('down'); };
    const up = () => {
      if (!held) return; held = false;
      // Un appui très bref reste visible au moins 150 ms, pour que l'automate le voie.
      timer = setTimeout(() => { X.set_button(i, 0); b.classList.remove('down'); }, Math.max(0, 150 - (performance.now() - t0)));
    };
    b.addEventListener('pointerdown', (e) => { try { b.setPointerCapture(e.pointerId); } catch (x) { /* sans capture */ } down(); });
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); down(); } });
    b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
    b.addEventListener('blur', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  pushButton('bpM', 0); // bouton 0 du cœur : MARCHE
  pushButton('bpA', 1); // bouton 1 du cœur : ARRÊT

  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((o) => o.setAttribute('aria-pressed', o === b));
    ['prog', 'vars', 'help'].forEach((t) => { $('tab-' + t).hidden = t !== b.dataset.tab; });
  }));

  const src = $('src');
  function charge(announce) {
    const [ok, msg] = loadProgram(src.value);
    const m = $('loadMsg');
    m.textContent = ok ? msg : msg + " L'ancien programme reste en place.";
    m.className = ok ? 'okmsg' : 'err';
    if (ok) { try { localStorage.setItem(KEY, src.value); } catch (e) { /* stockage indisponible */ } }
    if (!announce) m.textContent = '';
    return ok;
  }
  $('bLoad').addEventListener('click', () => charge(true));
  $('ex').addEventListener('change', () => { src.value = examples[$('ex').value] || examples.vide; charge(true); });

  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* stockage indisponible */ }
  src.value = (typeof saved === 'string' && saved.length > 0 && saved.length <= 16000) ? saved : (examples.tri || examples.vide);
  if (!charge(false)) { src.value = examples.tri || examples.vide; charge(false); }
  setRun(true);

  // ---------- Boucle d'affichage ----------
  const iM1 = idx('M1'), iV1 = idx('V1'), iH1 = idx('H1'), iS1 = idx('S1'), iS2 = idx('S2'), iRe = idx('V1_RENTRE');
  let last = performance.now(), slow = 0, lastErr = null;
  function frame(now) {
    X.step(Math.min(100, now - last)); last = now;
    const st = new Float32Array(X.memory.buffer, X.state_ptr(), X.state_len());
    const io = (i) => st[8 + i] > 0.5;
    const run = st[0] > 0.5, error = st[1] > 0.5;

    // Scène
    let d = '';
    for (let k = 0; k < 10; k++) {
      const x = 1 + ((st[6] + k * 0.8) % 8);
      const a = P(x, 3.1, 1), b = P(x, 4.4, 1);
      d += 'M' + a[0].toFixed(1) + ' ' + a[1].toFixed(1) + 'L' + b[0].toFixed(1) + ' ' + b[1].toFixed(1);
    }
    stripes.setAttribute('d', d);
    stripes.setAttribute('stroke', io(iM1) ? '#b98a2c' : '#465160');
    const py = 2.95 + st[5] * 1.75;
    const r0 = P(6, 2.9, 1.25), r1 = P(6, py, 1.25);
    rod.setAttribute('x1', r0[0]); rod.setAttribute('y1', r0[1]); rod.setAttribute('x2', r1[0]); rod.setAttribute('y2', r1[1]);
    plate.setAttribute('points', pts([[5.7, py, 1.05], [6.3, py, 1.05], [6.3, py, 1.5], [5.7, py, 1.5]]));
    const n = Math.min(N_BOX, Math.round(st[7]));
    const order = [];
    for (let k = 0; k < n; k++) order.push(k);
    order.sort((a, b) => (st[32 + a * 4] + st[33 + a * 4]) - (st[32 + b * 4] + st[33 + b * 4]));
    for (let k = 0; k < N_BOX; k++) {
      if (k < n) { const o = 32 + order[k] * 4; drawBox(boxes[k], st[o], st[o + 1], st[o + 2], st[o + 3]); }
      else boxes[k].g.setAttribute('display', 'none');
    }
    for (let k = 0; k < n; k++) boxes[k].g.parentNode.appendChild(boxes[k].g);
    headS1.setAttribute('fill', io(iS1) ? '#4ccb7f' : '#232a33');
    headS2.setAttribute('fill', io(iS2) ? '#4ccb7f' : '#232a33');
    for (const c of chips) {
      const on = io(c.i);
      c.r.setAttribute('fill', on ? '#4ccb7f' : '#232a33');
      c.t.setAttribute('fill', on ? '#14181d' : '#e6e9ed');
    }
    $('lamp').classList.toggle('on', io(iH1));

    // Panneaux (5 fois par seconde suffisent)
    if (now - slow > 200) {
      slow = now;
      $('cSorted').textContent = Math.round(st[3]);
      $('cLost').textContent = Math.round(st[4]);
      $('scan').textContent = Math.round(st[2]);
      $('ledRun').classList.toggle('on', run);
      $('ledStop').classList.toggle('on', !run);
      $('ledErr').classList.toggle('on', error);
      $('bRun').setAttribute('aria-pressed', run);
      $('bStop').setAttribute('aria-pressed', !run);
      let forced = false;
      rows.forEach((r, i) => {
        const on = io(i), f = Math.round(st[18 + i]);
        if (f) forced = true;
        r.val.textContent = on ? '1' : '0'; r.val.classList.toggle('on', on);
        r.fb.forEach((b, mode) => b.setAttribute('aria-pressed', mode === f));
      });
      X.error_dump(); const em = out();
      if (em !== lastErr) { lastErr = em; $('plcErr').textContent = em; $('plcErr').hidden = !em; }
      if (!$('tab-vars').hidden) {
        X.vars_dump();
        const lines = out().split('\n').filter(Boolean);
        const box = $('mems');
        if (box.childElementCount !== (lines.length || 1)) {
          box.textContent = '';
          if (!lines.length) { const p = document.createElement('p'); p.className = 'sub'; p.textContent = 'Ce programme ne déclare aucune variable interne.'; box.appendChild(p); }
          lines.forEach(() => {
            const row = document.createElement('div'); row.className = 'io';
            const nm = document.createElement('div'); nm.className = 'nm';
            nm.append(Object.assign(document.createElement('b'), { className: 'mono' }), document.createElement('small'));
            const v = document.createElement('span'); v.className = 'mono';
            row.append(nm, v); box.appendChild(row);
          });
        }
        lines.forEach((l, k) => {
          const [name, type, value] = l.split('\t'); const row = box.children[k];
          row.querySelector('b').textContent = name; row.querySelector('small').textContent = type; row.lastChild.textContent = value;
        });
      }
      let s, c = '#9aa4b2';
      if (error) { s = "L'automate s'est arrêté sur une erreur. Corrigez le programme, puis touchez RUN."; c = '#ff6b5e'; }
      else if (!run) { s = forced ? 'Automate en STOP : vous pilotez à la main avec les forçages.' : 'Automate en STOP : toutes les sorties sont à 0. Touchez RUN.'; c = '#f2b53a'; }
      else if (io(iV1)) { s = 'Le vérin pousse la caisse dans le bac.'; c = '#4ccb7f'; }
      else if (!io(iRe)) { s = 'Le vérin rentre, le convoyeur attend.'; c = '#4ccb7f'; }
      else if (io(iM1)) { s = 'Le convoyeur tourne et amène les caisses.'; c = '#4ccb7f'; }
      else if (io(iH1)) { s = 'Installation en marche.'; c = '#4ccb7f'; }
      else s = "L'automate tourne et attend : appuyez sur MARCHE.";
      if ($('story').textContent !== s) $('story').textContent = s;
      $('dot').style.background = c;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
