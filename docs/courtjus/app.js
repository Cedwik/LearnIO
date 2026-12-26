// Court-Jus : le site. Il affiche et transmet. Le cœur (Rust, WebAssembly) vérifie tout ce qui entre, donne les
// repères, les symboles (tableau 2.23 du RGIE), le schéma unifilaire et ce qui manque au dossier. Rien n'est envoyé sur internet.
// Règles : aucun HTML construit à partir de texte, aucun code évalué ; tout fichier, toute saisie et tout ce qui vient du stockage passe par le cœur.
(async () => {
  'use strict';
  const VERSION = '0.3.2', BUILD = '26/12/2026 21:40';
  const $ = (id) => document.getElementById(id);
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage refusé : le schéma reste dans la page */ } } };
  const K_DOC = 'courtjus.schema.v1', K_SEC = 'courtjus.secours.v1';
  const COTE = 6000, PAS = 10; // plan de 60 m, cotes en centimètres, posées de 10 en 10
  const SYMBOLE = 50; // largeur d'un symbole sur le plan, en centimètres : il grandit et rétrécit avec le plan, comme les murs
  const ENCRE = '#16242C', SEC = '#4A5A63';
  $('pastille').textContent = VERSION + ' · ' + BUILD;

  // ---------- Le cœur ----------
  let X = null, arrete = false;
  try {
    const res = await fetch('courtjus_core.wasm?v=' + VERSION);
    if (!res.ok) throw new Error('fichier absent');
    X = (await WebAssembly.instantiate(await res.arrayBuffer(), {})).instance.exports;
  } catch (e) { $('sousTitre').textContent = "Court-Jus n'a pas pu démarrer : rechargez la page."; return; }
  const enc = new TextEncoder(), dec = new TextDecoder();
  // Pointeur et longueur sont relus après l'appel : la mémoire du cœur peut avoir grandi.
  const out = () => { const p = X.out_ptr(), n = X.out_len(); return dec.decode(new Uint8Array(X.memory.buffer, p, n)); };
  // Si le cœur s'arrête sur une erreur, on ne le rappelle plus : son état est inconnu.
  function garde(f) {
    if (arrete) throw new Error('cœur arrêté');
    try { return f(); } catch (e) { arrete = true; $('sousTitre').textContent = 'Court-Jus s\'est arrêté sur une erreur : rechargez la page.'; throw e; }
  }
  const rend = (fn) => garde(() => { fn(); return out(); });
  function charge(texte) {
    return garde(() => {
      const b = enc.encode(texte);
      if (b.length > X.in_cap()) return [false, 'Schéma trop long.'];
      const p = X.in_ptr();
      new Uint8Array(X.memory.buffer, p, b.length).set(b);
      const ok = X.charge(b.length) === 0;
      return [ok, out()];
    });
  }

  // ---------- Les symboles (catalogue du cœur) ----------
  const CAT = {}, GROUPES = [['prises', 'Prises'], ['lumieres', 'Éclairage'], ['commandes', 'Interrupteurs et commandes'], ['appareils', 'Appareils'], ['sources', 'Sources'], ['boites', 'Boîtes'], ['amont', 'Avant le tableau']];
  rend(X.catalogue).split('\n').forEach((l) => { const f = l.split('\t'); if (f.length === 9) CAT[f[0]] = { id: f[0], gr: f[1], role: f[2], mq: f[3], hors: f[4] === '1', nom: f[7], des: f[8] }; });
  // Dessine un symbole dans `g`, centré. Le dessin vient du cœur : des chemins et de courts textes, rien d'autre.
  function dessineSym(g, id, marque, coul) {
    const s = CAT[id]; if (!s) return;
    const trait = (d, w) => g.appendChild(sv('path', { d, fill: 'none', stroke: coul, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    s.des.split(';').forEach((o) => {
      const k = o[0], r = o.slice(1);
      if (k === 'p') trait(r, 1.6);
      else if (k === 'g') trait(r, 0.9);
      else if (k === 'f') g.appendChild(sv('path', { d: r, fill: coul, stroke: coul, 'stroke-width': 0.8, 'stroke-linejoin': 'round' }));
      else if (k === 'w') g.appendChild(sv('path', { d: r, fill: '#fff', stroke: coul, 'stroke-width': 1.6 }));
      else if (k === '?') { if (marque && marque.indexOf(r[0]) >= 0) trait(r.slice(1), 1.1); }
      else if (k === 't' || k === 'm') {
        const a = r.split(','), txt = k === 't' ? a[3] : (marque || (s.mq === 'c' ? '?' : ''));
        if (txt) { const t = sv('text', { x: a[0], y: a[1], 'font-size': a[2], 'font-weight': 700, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: coul, stroke: 'none' }); t.textContent = txt; g.appendChild(t); }
      }
    });
  }
  const icone = (id, marque) => { const s = sv('svg', { viewBox: '-20 -17 40 34', 'aria-hidden': 'true' }); dessineSym(s, id, marque, ENCRE); return s; };
  const MQ0 = { n: '2', d: 'L' }; // mention de départ d'un symbole qui en porte une
  // Le symbole courant de chaque bouton rapide : le dernier choisi dans sa famille
  const FAM = { prises: 'prise_te', lumieres: 'lumiere', commandes: 'inter', appareils: 'appareil' };

  // ---------- Le schéma ----------
  // `doc` est la copie, pour l'affichage, de ce que le cœur a accepté : il n'est jamais rempli d'une autre source.
  let doc = null, uniTxt = '', manques = [], legende = [];
  let sel = '', outil = '', choisi = null, vue = 'plan';
  const hist = []; let hi = -1;
  function relis() {
    const d = { info: {}, alim: null, diffs: [], pieces: [], murs: [], baies: [], circuits: [], points: [], tab: null };
    rend(X.donnees).split('\n').forEach((l) => {
      const f = l.split('\t');
      if (f[0] === 'I') d.info = { titre: f[1], adresse: f[2], responsable: f[3], qualite: f[4], tva: f[5], numero: f[6], version: f[7], date: f[8], tension: f[9], nature: f[10], compteur: f[11] === '1', terre: f[12] === '1' };
      else if (f[0] === 'A') d.alim = { cond: +f[1], pose: f[2], cable: f[3] };
      else if (f[0] === 'D') d.diffs.push({ id: +f[1], a: +f[2], ma: +f[3], typ: f[4], amont: +f[5], etq: f[6], nb: +f[7] });
      else if (f[0] === 'P') d.pieces.push({ x: +f[1], y: +f[2], l: +f[3], h: +f[4], nom: f[5] });
      else if (f[0] === 'M') d.murs.push({ v: f[1] === 'v', f: +f[2], a: +f[3], b: +f[4], ext: f[5] === 'e' });
      else if (f[0] === 'O') d.baies.push({ porte: f[1] === 'porte', v: f[2] === 'v', x: +f[3], y: +f[4], l: +f[5], ok: f[6] === '1' });
      else if (f[0] === 'C') d.circuits.push({ l: f[1], fus: f[2] === '1', courbe: f[3], cal: +f[4], diff: +f[5], cond: +f[6], pose: f[7], ancien: f[8] === '1', cable: f[9], nom: f[10], n: +f[11], prot: f[12] });
      else if (f[0] === 'X') d.points.push({ c: f[1], n: +f[2], n2: +f[3], g: f[4], mq: f[5], x: +f[6], y: +f[7], t: f[8], rep: f[9] });
      else if (f[0] === 'B') d.tab = { x: +f[1], y: +f[2] };
    });
    doc = d; uniTxt = rend(X.unifilaire);
    manques = rend(X.controle).split('\n').filter(Boolean).map((l) => { const i = l.indexOf('\t'); return { ou: l.slice(0, i), quoi: l.slice(i + 1) }; });
    legende = rend(X.legende).split('\n').filter(Boolean).map((l) => { const f = l.split('\t'); return { g: f[0], mq: f[1], nom: f[2] }; });
    if (!doc.circuits.some((c) => c.l === sel)) sel = doc.circuits.length ? doc.circuits[0].l : '';
  }
  // Une saisie devient une ligne de texte : sans saut de ligne ni « | ». Le cœur revérifie de toute façon.
  const net = (s) => String(s == null ? '' : s).replace(/[|\u0000-\u001F\u007F]/g, ' ').trim();
  function ecris(d) {
    const L = ['courtjus 2'], i = d.info;
    [['titre', i.titre], ['adresse', i.adresse], ['responsable', i.responsable], ['qualite', i.qualite], ['tva', i.tva], ['numero', i.numero], ['version', i.version], ['date', i.date], ['tension', i.tension]].forEach((p) => { if (net(p[1])) L.push(p[0] + ' ' + net(p[1])); });
    L.push('nature ' + i.nature, 'compteur ' + (i.compteur ? 1 : 0), 'terre ' + (i.terre ? 1 : 0));
    if (d.alim && net(d.alim.cable)) L.push('alim ' + d.alim.cond + ' ' + d.alim.pose + ' ' + net(d.alim.cable));
    d.diffs.forEach((x) => L.push('diff ' + [x.id, x.a, x.ma, x.typ, x.amont].join(' ')));
    d.pieces.forEach((p) => L.push(('piece ' + p.x + ' ' + p.y + ' ' + p.l + ' ' + p.h + ' ' + net(p.nom)).trim()));
    d.baies.forEach((b) => L.push('baie ' + [b.porte ? 'porte' : 'fenetre', b.v ? 'v' : 'h', b.x, b.y, b.l].join(' ')));
    d.circuits.forEach((c) => L.push('circuit ' + [c.l, c.fus ? 'fus' : 'disj', c.courbe, c.cal, c.diff, c.cond, c.pose, c.ancien ? 1 : 0].join(' ') + ' ' + net(c.cable) + ' | ' + net(c.nom)));
    d.points.forEach((p) => L.push(('point ' + p.c + ' ' + (p.n2 ? p.n + '+' + p.n2 : p.n) + ' ' + p.g + ' ' + (net(p.mq).replace(/\s/g, '') || '-') + ' ' + p.x + ' ' + p.y + ' ' + net(p.t)).trim()));
    if (d.tab) L.push('tableau ' + d.tab.x + ' ' + d.tab.y);
    return L.join('\n') + '\n';
  }
  const copie = () => JSON.parse(JSON.stringify(doc));
  // Tout changement passe par ici : le cœur accepte ou refuse, et c'est sa version qui est gardée.
  function applique(d, quoi) {
    const r = charge(typeof d === 'string' ? d : ecris(d));
    if (!r[0]) { dis(r[1], true); return false; }
    const canon = rend(X.texte);
    hist.length = hi + 1; hist.push(canon); if (hist.length > 60) hist.shift(); hi = hist.length - 1;
    store.set(K_DOC, canon);
    relis(); tout();
    if (quoi) dis(quoi);
    return true;
  }
  function remonte(pas) {
    const k = hi + pas; if (k < 0 || k >= hist.length) return;
    if (!charge(hist[k])[0]) return;
    hi = k; store.set(K_DOC, hist[k]); choisi = null; relis(); tout();
  }
  const pluriel = (n, mot) => n + ' ' + mot + (n > 1 ? 's' : '');

  // ---------- Messages ----------
  let msgT = 0;
  function ligneNormale() {
    const c = doc.circuits.find((x) => x.l === sel);
    $('ligne').className = '';
    $('bModif').hidden = !c;
    let s;
    if (outil === 'piece') s = 'Glissez le doigt sur le plan pour tracer la pièce.';
    else if (outil === 'tableau') s = 'Touchez le plan à l\'endroit du tableau.';
    else if (outil === 'porte' || outil === 'fenetre') s = 'Touchez un mur pour y poser une ' + (outil === 'porte' ? 'porte.' : 'fenêtre.');
    else if (outil) s = 'Touchez le plan pour poser : ' + CAT[outil].nom + (CAT[outil].role === 'amont' ? '.' : ', circuit ' + sel + '.');
    else if (!c) s = 'Aucun circuit : touchez « + » pour créer le premier.';
    else s = [c.l, c.nom, c.prot, c.cable, 'DIFF ' + c.diff, pluriel(c.n, 'point')].filter(Boolean).join(' · ');
    $('ligneTxt').textContent = s;
  }
  function dis(m, err) {
    clearTimeout(msgT);
    $('ligne').className = err ? 'err' : '';
    $('ligneTxt').textContent = m;
    msgT = setTimeout(ligneNormale, err ? 7000 : 3500);
  }

  // ---------- Vue qui se déplace et s'agrandit ----------
  function vuePZ(box, svg, min, max) {
    const v = { s: 1, ox: 0, oy: 0, tout: true, min, max };
    v.taille = () => ({ w: box.clientWidth || 1, h: box.clientHeight || 1 });
    v.pose = () => { const t = v.taille(); svg.setAttribute('viewBox', v.ox + ' ' + v.oy + ' ' + t.w / v.s + ' ' + t.h / v.s); };
    // Les mesures se prennent sur le dessin lui-même, pas sur son cadre (qui a une bordure).
    v.monde = (cx, cy) => { const r = svg.getBoundingClientRect(); return { x: v.ox + (cx - r.left) / v.s, y: v.oy + (cy - r.top) / v.s }; };
    v.cadre = (b) => { const t = v.taille(); v.s = Math.max(min, Math.min(max, Math.min(t.w / b.w, t.h / b.h))); v.ox = b.x - (t.w / v.s - b.w) / 2; v.oy = b.y - (t.h / v.s - b.h) / 2; v.tout = true; };
    v.zoom = (f, cx, cy) => {
      const r = svg.getBoundingClientRect(), px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
      const wx = v.ox + px / v.s, wy = v.oy + py / v.s, s2 = Math.max(min, Math.min(max, v.s * f));
      if (Math.abs(s2 - v.s) < 1e-9) return false;
      v.s = s2; v.ox = wx - px / v.s; v.oy = wy - py / v.s; v.tout = false; return true;
    };
    return v;
  }
  // Un doigt : toucher, ou glisser (déplacer la vue, ou ce que `prise` rend). Deux doigts : agrandir et déplacer.
  function gestes(box, v, h) {
    const pts = new Map(); let g = null, pin = 0;
    box.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.zoom') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      try { box.setPointerCapture(e.pointerId); } catch (x) { /* pointeur déjà relâché */ }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, bouge: false, cible: e.target, drag: null };
      else { if (g && g.drag) g.drag.annule(); g = null; const a = [...pts.values()]; pin = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); }
    });
    box.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (pts.size >= 2) {
        const a = [...pts.values()], d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        v.ox -= dx / v.s / 2; v.oy -= dy / v.s / 2; v.tout = false;
        const z = pin > 0 && v.zoom(d / pin, (a[0].x + a[1].x) / 2, (a[0].y + a[1].y) / 2); pin = d;
        h.change(z); return;
      }
      if (!g || g.id !== e.pointerId) return;
      if (!g.bouge) { if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 8) return; g.bouge = true; g.drag = h.prise ? h.prise(g, v.monde(g.x0, g.y0)) : null; }
      if (g.drag) g.drag.va(v.monde(e.clientX, e.clientY));
      else { v.ox -= dx / v.s; v.oy -= dy / v.s; v.tout = false; h.change(false); }
    });
    const fin = (e, annule) => {
      if (!pts.delete(e.pointerId)) return;
      if (!g || g.id !== e.pointerId) return;
      const gg = g; g = null;
      if (gg.drag) { if (annule) gg.drag.annule(); else gg.drag.fin(v.monde(e.clientX, e.clientY)); }
      else if (!gg.bouge && !annule && h.touche) h.touche(gg, v.monde(e.clientX, e.clientY));
    };
    box.addEventListener('pointerup', (e) => fin(e, false));
    box.addEventListener('pointercancel', (e) => fin(e, true));
    box.addEventListener('wheel', (e) => { e.preventDefault(); if (v.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY)) h.change(true); }, { passive: false });
  }
  const boutonsZoom = (v, p, m, t) => { $(p).disabled = v.s >= v.max - 1e-9; $(m).disabled = v.s <= v.min + 1e-9; $(t).disabled = v.tout; };

  // ---------- Le plan de position ----------
  const VP = vuePZ($('planBox'), $('plan'), 0.03, 4);
  const cran = (n) => Math.max(0, Math.min(COTE, Math.round(n / PAS) * PAS));
  function bornes(d, marge) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const inc = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    d.pieces.forEach((p) => { inc(p.x, p.y); inc(p.x + p.l, p.y + p.h); });
    d.points.forEach((p) => inc(p.x, p.y));
    if (d.tab) inc(d.tab.x, d.tab.y);
    if (x1 < x0) { x0 = 0; y0 = 0; x1 = 800; y1 = 600; }
    return { x: x0 - marge, y: y0 - marge, w: Math.max(200, x1 - x0) + 2 * marge, h: Math.max(200, y1 - y0) + 2 * marge };
  }
  // Dessine le plan dans `svg`. `k` : centimètres du plan pour un point d'écran (ou de papier), pour les zones à toucher et
  // les traits. À l'écran, symboles, repères et noms ont une taille fixe sur le plan (`ks`) : agrandir le plan les agrandit.
  function dessinePlan(svg, k, ecran) {
    svg.textContent = '';
    const ks = ecran ? SYMBOLE / 22 : k;
    if (ecran) {
      const defs = sv('defs', {}), pat = sv('pattern', { id: 'metre', width: 100, height: 100, patternUnits: 'userSpaceOnUse' });
      pat.appendChild(sv('path', { d: 'M100 0H0V100', fill: 'none', stroke: '#DFE4E1', 'stroke-width': Math.max(1, k) }));
      defs.appendChild(pat); svg.appendChild(defs);
      svg.appendChild(sv('rect', { x: 0, y: 0, width: COTE, height: COTE, fill: 'url(#metre)', stroke: '#C5CCC9', 'stroke-width': 2 * k }));
    }
    // Un mur extérieur est épais, une cloison fine : c'est le cœur qui dit lequel est lequel.
    const mur = Math.max(6, 1.6 * k), murExt = Math.max(20, 5 * k);
    const epais = (v, f, c) => { const m = doc.murs.find((w) => w.v === v && w.f === f && w.a <= c && c <= w.b); return m && !m.ext ? mur : murExt; };
    doc.pieces.forEach((p, i) => {
      // Une pièce se choisit par son nom ou par ses murs ; son intérieur ne répond que si elle est choisie (pour la déplacer).
      const on = ecran && choisi && choisi.t === 'pc' && choisi.i === i;
      svg.appendChild(sv('rect', { x: p.x, y: p.y, width: p.l, height: p.h, fill: ecran ? 'rgba(255,255,255,.75)' : 'none', stroke: 'none', 'stroke-width': mur, 'pointer-events': on ? 'all' : 'stroke', 'data-t': 'pc', 'data-i': i }));
    });
    doc.murs.forEach((w) => svg.appendChild(sv('line', w.v ? { x1: w.f, y1: w.a, x2: w.f, y2: w.b } : { x1: w.a, y1: w.f, x2: w.b, y2: w.f })).setAttribute('style', 'pointer-events:none;stroke:' + ENCRE + ';stroke-width:' + (w.ext ? murExt : mur) + ';stroke-linecap:square'));
    // Portes et fenêtres : le mur s'ouvre. Une porte est un passage, une fenêtre un cadre dans l'épaisseur du mur.
    doc.baies.forEach((z, i) => {
      const e = epais(z.v, z.v ? z.x : z.y, z.v ? z.y : z.x) + 2 * k, on = ecran && choisi && choisi.t === 'bz' && choisi.i === i, coul = !z.ok && ecran ? '#8A4413' : on ? '#1D5FA6' : ENCRE;
      const g = sv('g', { transform: 'translate(' + z.x + ' ' + z.y + ')', 'data-t': 'bz', 'data-i': i }), l2 = z.l / 2, e2 = e / 2, fin = Math.max(1.5, 1.2 * k);
      const boite = (a, b, at) => sv('rect', Object.assign(z.v ? { x: -b, y: -a, width: 2 * b, height: 2 * a } : { x: -a, y: -b, width: 2 * a, height: 2 * b }, at));
      const trait = (x1, y1, x2, y2) => g.appendChild(sv('line', Object.assign(z.v ? { x1: y1, y1: x1, x2: y2, y2: x2 } : { x1, y1, x2, y2 }, { stroke: coul, 'stroke-width': fin })));
      if (ecran) g.appendChild(boite(Math.max(l2, 22 * k), Math.max(e2, 22 * k), { fill: 'transparent' }));
      if (on) g.appendChild(boite(l2 + 8 * ks, e2 + 8 * ks, { fill: 'rgba(29,95,166,.15)', class: 'cadre' }));
      g.appendChild(boite(l2, e2, { fill: '#fff' }));
      trait(-l2, -e2, -l2, e2); trait(l2, -e2, l2, e2);
      if (!z.porte) { trait(-l2, -e2 + fin, l2, -e2 + fin); trait(-l2, e2 - fin, l2, e2 - fin); trait(-l2, 0, l2, 0); }
      svg.appendChild(g);
    });
    doc.pieces.forEach((p, i) => {
      const on = ecran && choisi && choisi.t === 'pc' && choisi.i === i;
      if (on) svg.appendChild(sv('rect', { x: p.x, y: p.y, width: p.l, height: p.h, fill: 'none', stroke: '#1D5FA6', 'stroke-width': 3 * k, 'pointer-events': 'none' }));
      const t = sv('text', { x: p.x + murExt / 2 + 6 * ks, y: p.y + p.h - murExt / 2 - 7 * ks, 'font-size': 13 * ks, fill: SEC, 'data-t': 'pc', 'data-i': i }); t.textContent = p.nom || (ecran ? '(pièce sans nom)' : ''); svg.appendChild(t);
      // Au doigt, un mur fin ne se touche pas : une bande invisible de 22 points d'écran le double.
      if (ecran) svg.insertBefore(sv('rect', { x: p.x, y: p.y, width: p.l, height: p.h, fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(mur, 22 * k), 'pointer-events': 'stroke', 'data-t': 'pc', 'data-i': i }), svg.querySelector('g[data-t=bz]'));
      if (ecran) { const hb = Math.max(30 * ks, 44 * k), bb = { x: p.x + murExt / 2, y: p.y + p.h - murExt / 2 - hb, w: Math.min(p.l - mur, Math.max(150 * ks, 120 * k)), h: hb }; svg.appendChild(sv('rect', { x: bb.x, y: bb.y, width: Math.max(1, bb.w), height: bb.h, fill: 'transparent', 'data-t': 'pc', 'data-i': i })); }
      if (on) {
        const hd = sv('g', { 'data-t': 'hd', 'data-i': i, transform: 'translate(' + (p.x + p.l) + ' ' + (p.y + p.h) + ')' });
        hd.appendChild(sv('rect', { x: -22 * k, y: -22 * k, width: 44 * k, height: 44 * k, fill: 'transparent' }));
        hd.appendChild(sv('rect', { x: -7 * k, y: -7 * k, width: 14 * k, height: 14 * k, fill: '#1D5FA6', stroke: '#fff', 'stroke-width': 2 * k }));
        svg.appendChild(hd);
      }
    });
    const pose = (x, y, sym, marque, rep, on, fort, data) => {
      const g = sv('g', Object.assign({ transform: 'translate(' + x + ' ' + y + ')' }, data)), coul = on || !ecran ? ENCRE : SEC;
      // La zone à toucher, invisible, garde 44 points d'écran au moins, même quand le symbole est tout petit.
      // Le cadre que l'on voit (circuit choisi, point choisi) a la taille du symbole et suit le zoom comme lui.
      const d = Math.max(22 * k, 22 * ks);
      if (ecran) g.appendChild(sv('rect', { x: -d, y: -d, width: 2 * d, height: 2 * d, fill: 'transparent' }));
      if (ecran && (on || fort)) g.appendChild(sv('rect', { x: -22 * ks, y: -22 * ks, width: 44 * ks, height: 44 * ks, rx: 6 * ks, fill: on ? '#DCE8F5' : 'none', stroke: '#1D5FA6', 'stroke-width': (fort ? 3 : 1.5) * ks, 'pointer-events': 'none', class: 'cadre' }));
      const s = sv('g', { transform: 'translate(0 ' + (-5 * ks) + ') scale(' + ks * 22 / 24 + ')' });
      // Le tableau : un rectangle vide (« représentation générale d'un tableau de répartition et de manœuvre »)
      if (sym === 'tableau') s.appendChild(sv('path', { d: 'M-12-7h24v14H-12z', fill: 'none', stroke: coul, 'stroke-width': 1.6 }));
      else dessineSym(s, sym, marque, coul);
      g.appendChild(s);
      if (rep) { const t = sv('text', { x: 0, y: 19 * ks, 'font-size': 12 * ks, 'font-weight': 700, 'text-anchor': 'middle', fill: rep.slice(-1) === '?' && ecran ? '#8A4413' : coul }); t.textContent = rep; g.appendChild(t); }
      svg.appendChild(g); return g;
    };
    if (doc.tab) pose(doc.tab.x, doc.tab.y, 'tableau', '', 'TD', false, ecran && choisi && choisi.t === 'tb', { 'data-t': 'tb' });
    doc.points.forEach((p, i) => pose(p.x, p.y, p.g, p.mq, p.rep, p.c === sel, ecran && choisi && choisi.t === 'pt' && choisi.i === i, { 'data-t': 'pt', 'data-i': i }));
  }
  let planDu = false;
  let cadreDe = '';
  const planCadre = () => { const b = bornes(doc, 80); cadreDe = JSON.stringify(b); VP.cadre(b); };
  function planEcran(refait) {
    // « Voir tout » n'est vrai que tant que le dessin n'a pas grandi depuis le dernier cadrage
    if (VP.tout && cadreDe !== JSON.stringify(bornes(doc, 80))) VP.tout = false;
    if (refait) dessinePlan($('plan'), 1 / VP.s, true);
    VP.pose(); boutonsZoom(VP, 'pzPlus', 'pzMoins', 'pzTout');
  }
  const planPlus = () => { if (!planDu) { planDu = true; requestAnimationFrame(() => { planDu = false; planEcran(true); }); } };
  const bouge = (el, x, y) => el.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
  const dedans = (p, r) => p.x >= r.x && p.x <= r.x + r.l && p.y >= r.y && p.y <= r.y + r.h;
  // Le mur le plus proche d'un endroit touché (à 30 points d'écran au plus), et la place d'une baie de largeur `l` dessus.
  function accroche(m, l) {
    let mieux = null;
    doc.pieces.forEach((p) => [[false, p.y, p.x, p.x + p.l], [false, p.y + p.h, p.x, p.x + p.l], [true, p.x, p.y, p.y + p.h], [true, p.x + p.l, p.y, p.y + p.h]].forEach((e) => {
      const c = e[0] ? m.y : m.x, dist = Math.abs((e[0] ? m.x : m.y) - e[1]);
      if (c >= e[2] - 10 && c <= e[3] + 10 && (!mieux || dist < mieux.dist)) mieux = { dist, v: e[0], f: e[1], a: e[2], b: e[3], c };
    }));
    if (!mieux || mieux.dist > 30 / VP.s) return null;
    const ll = Math.min(l, Math.floor((mieux.b - mieux.a - 20) / 20) * 20); if (ll < 40) return null;
    const c = Math.round(Math.max(mieux.a + ll / 2 + 10, Math.min(mieux.b - ll / 2 - 10, mieux.c)) / 10) * 10;
    return mieux.v ? { v: true, x: mieux.f, y: c, l: ll } : { v: false, x: c, y: mieux.f, l: ll };
  }
  // Vrai si la baie est sur un côté de la pièce `p` ; `cote` : 'd' (droit), 'b' (bas) ou rien (n'importe lequel)
  const surBord = (z, p, cote) => (z.v
    ? (cote !== 'b' && (z.x === p.x + p.l || (!cote && z.x === p.x)) && z.y >= p.y && z.y <= p.y + p.h)
    : (cote !== 'd' && (z.y === p.y + p.h || (!cote && z.y === p.y)) && z.x >= p.x && z.x <= p.x + p.l));
  // Ce que le doigt vise. Là où les zones à toucher de plusieurs points se recouvrent, c'est le plus proche qui répond.
  function vise(cible, m) {
    const el = cible.closest ? cible.closest('[data-t]') : null;
    if (!el || el.getAttribute('data-t') !== 'pt') return el;
    const z = Math.max(22 / VP.s, SYMBOLE); let mieux = +el.getAttribute('data-i'), dmin = Infinity;
    doc.points.forEach((p, i) => { const dx = Math.abs(p.x - m.x), dy = Math.abs(p.y - m.y), dd = dx * dx + dy * dy; if (dx <= z && dy <= z && dd < dmin) { dmin = dd; mieux = i; } });
    return $('plan').querySelector('g[data-t=pt][data-i="' + mieux + '"]');
  }
  // Un nouvel interrupteur se relie de lui-même au dernier point du circuit que rien ne commande encore.
  function aCommander(c) {
    for (let i = doc.points.length - 1; i >= 0; i--) {
      const p = doc.points[i];
      if (p.c === c && CAT[p.g].role === 'num' && !doc.points.some((q) => q.c === c && CAT[q.g].role === 'cmd' && (q.n === p.n || q.n2 === p.n))) return p.n;
    }
    return 0;
  }
  gestes($('planBox'), VP, {
    change: (zoom) => { if (zoom) planPlus(); else planEcran(false); },
    prise: (g, m) => {
      const svg = $('plan');
      if (outil === 'piece') {
        const x0 = cran(m.x), y0 = cran(m.y), r = sv('rect', { x: x0, y: y0, width: 0, height: 0, fill: 'rgba(29,95,166,.12)', stroke: '#1D5FA6', 'stroke-width': 3 / VP.s });
        svg.appendChild(r);
        const boite = (q) => { const x1 = cran(q.x), y1 = cran(q.y); return { x: Math.min(x0, x1), y: Math.min(y0, y1), l: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }; };
        return {
          va: (q) => { const b = boite(q); r.setAttribute('x', b.x); r.setAttribute('y', b.y); r.setAttribute('width', b.l); r.setAttribute('height', b.h); },
          annule: () => r.remove(),
          fin: (q) => {
            r.remove(); const b = boite(q);
            if (b.l < 50 || b.h < 50) { dis('Pièce trop petite : 50 cm de côté au moins.', true); return; }
            const d = copie(); d.pieces.push({ x: b.x, y: b.y, l: Math.min(3000, b.l), h: Math.min(3000, b.h), nom: '' });
            outil = ''; choisi = { t: 'pc', i: d.pieces.length - 1 };
            if (applique(d, 'Pièce tracée : donnez-lui un nom.')) { const f = $('selBar').querySelector('input'); if (f) f.focus(); } else choisi = null;
          }
        };
      }
      if (outil) return null;
      const el = vise(g.cible, m); if (!el) return null;
      const t = el.getAttribute('data-t'), i = +el.getAttribute('data-i');
      if (t === 'pt' || t === 'tb') {
        const o = t === 'pt' ? doc.points[i] : doc.tab, dx = o.x - m.x, dy = o.y - m.y;
        const ou = (q) => ({ x: cran(q.x + dx), y: cran(q.y + dy) });
        return {
          va: (q) => { const n = ou(q); bouge(el, n.x, n.y); },
          annule: () => bouge(el, o.x, o.y),
          fin: (q) => { const n = ou(q), d = copie(); if (t === 'pt') { d.points[i].x = n.x; d.points[i].y = n.y; choisi = { t: 'pt', i }; if (doc.points[i].c !== '-') sel = doc.points[i].c; } else { d.tab = n; choisi = { t: 'tb' }; } applique(d); }
        };
      }
      if (t === 'bz') {
        const z = doc.baies[i], dx = z.x - m.x, dy = z.y - m.y;
        return {
          va: (q) => bouge(el, q.x + dx, q.y + dy),
          annule: () => bouge(el, z.x, z.y),
          fin: (q) => { const n = accroche({ x: q.x + dx, y: q.y + dy }, z.l); if (!n) { bouge(el, z.x, z.y); dis('Lâchez-la sur un mur assez long.', true); return; } const d = copie(); Object.assign(d.baies[i], n); choisi = { t: 'bz', i }; applique(d); }
        };
      }
      if (t === 'hd') {
        const p = doc.pieces[i], rect = svg.querySelector('rect[data-t="pc"][data-i="' + i + '"]');
        const dim = (q) => ({ l: Math.max(50, Math.min(3000, cran(q.x) - p.x, COTE - p.x)), h: Math.max(50, Math.min(3000, cran(q.y) - p.y, COTE - p.y)) });
        return {
          va: (q) => { const n = dim(q); rect.setAttribute('width', n.l); rect.setAttribute('height', n.h); bouge(el, p.x + n.l, p.y + n.h); },
          annule: () => planEcran(true),
          // Les portes et fenêtres des deux murs qui bougent les suivent
          fin: (q) => { const n = dim(q), d = copie(); d.pieces[i].l = n.l; d.pieces[i].h = n.h; d.baies.forEach((z) => { if (surBord(z, p, 'd')) z.x = p.x + n.l; else if (surBord(z, p, 'b')) z.y = p.y + n.h; }); applique(d); }
        };
      }
      if (t === 'pc' && choisi && choisi.t === 'pc' && choisi.i === i) {
        // La pièce choisie se déplace avec ce qu'elle contient
        const p = doc.pieces[i], dx = p.x - m.x, dy = p.y - m.y;
        const lies = doc.points.map((q, n) => (dedans(q, p) ? n : -1)).filter((n) => n >= 0), tabIn = doc.tab && dedans(doc.tab, p);
        const baies = doc.baies.map((z, n) => (surBord(z, p) ? n : -1)).filter((n) => n >= 0);
        const ou = (q) => ({ x: Math.max(0, Math.min(COTE - p.l, cran(q.x + dx))), y: Math.max(0, Math.min(COTE - p.h, cran(q.y + dy))) });
        const pose = (n) => { const d = copie(); d.pieces[i].x = n.x; d.pieces[i].y = n.y; lies.forEach((k) => { d.points[k].x += n.x - p.x; d.points[k].y += n.y - p.y; }); baies.forEach((k) => { d.baies[k].x += n.x - p.x; d.baies[k].y += n.y - p.y; }); if (tabIn) { d.tab.x += n.x - p.x; d.tab.y += n.y - p.y; } return d; };
        return {
          va: (q) => { const n = ou(q); svg.querySelectorAll('[data-i="' + i + '"][data-t=pc]').forEach((r) => { if (r.tagName === 'rect') { r.setAttribute('transform', 'translate(' + (n.x - p.x) + ' ' + (n.y - p.y) + ')'); r.setAttribute('stroke', r.getAttribute('fill') === 'none' || r.getAttribute('stroke') === 'transparent' ? r.getAttribute('stroke') : '#1D5FA6'); } }); },
          annule: () => planEcran(true),
          fin: (q) => { applique(pose(ou(q))); }
        };
      }
      return null;
    },
    touche: (g, m) => {
      if (outil === 'piece') { dis('Glissez le doigt sur le plan pour tracer la pièce.'); return; }
      if (outil === 'tableau') { const d = copie(); d.tab = { x: cran(m.x), y: cran(m.y) }; outil = ''; choisi = null; if (applique(d, 'Tableau posé.')) { choisi = { t: 'tb' }; tout(); } return; }
      if (outil === 'porte' || outil === 'fenetre') {
        const n = accroche(m, outil === 'porte' ? 80 : 120), nom = outil === 'porte' ? 'Porte' : 'Fenêtre';
        if (!n) { dis(doc.pieces.length ? 'Touchez un mur assez long : la ' + nom.toLowerCase() + ' s\'y pose.' : 'Tracez d\'abord une pièce.', true); return; }
        const d = copie(); d.baies.push(Object.assign({ porte: outil === 'porte' }, n)); choisi = null;
        applique(d, nom + ' posée, de ' + n.l + ' cm. Touchez encore un mur pour la suivante.');
        return;
      }
      if (outil) {
        if (m.x < 0 || m.y < 0 || m.x > COTE || m.y > COTE) { dis('Hors du plan.', true); return; }
        const s = CAT[outil], d = copie(), amont = s.role === 'amont';
        d.points.push({ c: amont ? '-' : sel, n: s.role === 'cmd' ? aCommander(sel) : 0, n2: 0, g: outil, mq: MQ0[s.mq] || '', x: cran(m.x), y: cran(m.y), t: '' }); choisi = null;
        if (applique(d)) {
          const p = doc.points[doc.points.length - 1];
          if (s.role === 'cmd' && !p.n) dis('Posé. Dites ce qu\'il commande : touchez-le, puis « Modifier ».');
          else dis((p.rep || s.nom) + ' posé. Touchez encore pour le suivant, ou le bouton pour arrêter.');
        }
        return;
      }
      const el = vise(g.cible, m), t = el ? el.getAttribute('data-t') : '';
      if (t === 'pt') { const i = +el.getAttribute('data-i'); choisi = { t: 'pt', i }; if (doc.points[i].c !== '-') sel = doc.points[i].c; }
      else if (t === 'tb') choisi = { t: 'tb' };
      else if (t === 'bz') choisi = { t: 'bz', i: +el.getAttribute('data-i') };
      else if (t === 'pc' || t === 'hd') choisi = { t: 'pc', i: +el.getAttribute('data-i') };
      else choisi = null;
      tout();
    }
  });
  $('pzPlus').addEventListener('click', () => { if (VP.zoom(1.4)) planEcran(true); });
  $('pzMoins').addEventListener('click', () => { if (VP.zoom(1 / 1.4)) planEcran(true); });
  $('pzTout').addEventListener('click', () => { planCadre(); planEcran(true); });

  // ---------- La barre de ce qui est choisi ----------
  function barre() {
    const b = $('selBar'); b.textContent = '';
    if (!choisi || (choisi.t === 'pt' && !doc.points[choisi.i]) || (choisi.t === 'pc' && !doc.pieces[choisi.i]) || (choisi.t === 'bz' && !doc.baies[choisi.i]) || (choisi.t === 'tb' && !doc.tab)) { choisi = null; b.hidden = true; return; }
    b.hidden = false;
    const sup = mk('button', 'danger', 'Supprimer');
    if (choisi.t === 'pt') {
      const p = doc.points[choisi.i], i = choisi.i, nom = CAT[p.g].nom;
      if (p.rep) b.appendChild(mk('span', 'nom', p.rep));
      b.appendChild(mk('span', null, nom + (p.t ? ', ' + p.t : '')));
      const m = mk('button', null, 'Modifier'); m.addEventListener('click', () => fichePoint(i)); b.appendChild(m);
      sup.addEventListener('click', () => { const d = copie(); d.points.splice(i, 1); choisi = null; applique(d, (p.rep || nom) + ' supprimé.'); });
    } else if (choisi.t === 'pc') {
      const i = choisi.i, f = mk('input'); f.type = 'text'; f.maxLength = 30; f.value = doc.pieces[i].nom; f.placeholder = 'Nom de la pièce'; f.setAttribute('aria-label', 'Nom de la pièce'); f.autocomplete = 'off';
      f.addEventListener('change', () => { const d = copie(); d.pieces[i].nom = f.value; applique(d); });
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); });
      b.appendChild(f);
      // La pièce supprimée emporte les portes et fenêtres qui ne sont plus sur aucun mur.
      sup.addEventListener('click', () => { const d = copie(); d.pieces.splice(i, 1); choisi = null; if (!charge(ecris(d))[0]) return; relis(); const d2 = copie(); d2.baies = d2.baies.filter((z) => z.ok); applique(d2, 'Pièce supprimée. Ses points restent en place.'); });
    } else if (choisi.t === 'bz') {
      const i = choisi.i, z = doc.baies[i], w = mk('div', 'lettres'); w.setAttribute('role', 'group'); w.setAttribute('aria-label', 'Largeur en centimètres');
      b.appendChild(mk('span', 'nom', z.porte ? 'Porte' : 'Fenêtre'));
      const larg = z.porte ? [70, 80, 90, 120, 160] : [60, 100, 140, 180, 240]; if (larg.indexOf(z.l) < 0) larg.push(z.l);
      larg.sort((x, y) => x - y).forEach((l) => { const c = mk('button', null, String(l)); c.setAttribute('aria-pressed', l === z.l); c.addEventListener('click', () => { if (l === z.l) return; const n = accroche(z, l); if (!n || n.l !== l) { dis('Ce mur est trop court pour ' + l + ' cm.', true); return; } const d = copie(); Object.assign(d.baies[i], n); applique(d); }); w.appendChild(c); });
      b.appendChild(w);
      sup.addEventListener('click', () => { const d = copie(); d.baies.splice(i, 1); choisi = null; applique(d, (z.porte ? 'Porte' : 'Fenêtre') + ' supprimée.'); });
    } else {
      b.append(mk('span', 'nom', 'TD'), mk('span', null, 'Tableau'));
      sup.addEventListener('click', () => { const d = copie(); d.tab = null; choisi = null; applique(d, 'Tableau retiré.'); });
    }
    b.appendChild(sup);
  }

  // ---------- La rangée de circuits et les outils ----------
  function rangee() {
    const r = $('rangee'); r.textContent = '';
    doc.circuits.forEach((c) => {
      const b = mk('button'); b.setAttribute('aria-pressed', c.l === sel); b.setAttribute('aria-label', 'Circuit ' + c.l + (c.nom ? ', ' + c.nom : '') + ', ' + c.prot);
      b.append(mk('span', 'a', c.prot), mk('span', 'l', c.l), mk('span', 'm'));
      b.addEventListener('click', () => { if (sel === c.l) { ficheCircuit(c.l); return; } sel = c.l; choisi = null; tout(); });
      r.appendChild(b);
    });
    if (doc.circuits.length < 26) {
      const p = mk('button', 'plus', '+'); p.setAttribute('aria-label', 'Ajouter un circuit');
      p.addEventListener('click', () => {
        const libre = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !doc.circuits.some((c) => c.l === l));
        const d = copie(); d.circuits.push({ l: libre, fus: false, courbe: 'C', cal: 20, diff: doc.diffs[0].id, cond: 3, pose: 'encastre', ancien: false, cable: 'XVB Cca 3G2,5', nom: '' }); sel = libre; choisi = null;
        if (applique(d)) ficheCircuit(libre);
      });
      r.appendChild(p);
    }
    const on = r.querySelector('[aria-pressed="true"]'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function prendOutil(o) {
    if (CAT[o] && CAT[o].role !== 'amont' && !sel) { dis('Créez d\'abord un circuit : touchez « + » dans la rangée.', true); return; }
    outil = outil === o ? '' : o; choisi = null; tout();
  }
  document.querySelectorAll('[data-fam]').forEach((b) => b.addEventListener('click', () => prendOutil(FAM[b.getAttribute('data-fam')])));
  document.querySelectorAll('[data-outil]').forEach((b) => b.addEventListener('click', () => prendOutil(b.getAttribute('data-outil'))));
  $('bSymboles').addEventListener('click', () => ficheSymboles(outil, (id) => { if (FAM[CAT[id].gr]) FAM[CAT[id].gr] = id; fermeFiche(); if (outil !== id) prendOutil(id); }));
  $('bAnnuler').addEventListener('click', () => remonte(-1));
  $('bRetablir').addEventListener('click', () => remonte(1));
  $('bModif').addEventListener('click', () => { if (sel) ficheCircuit(sel); });

  // ---------- Le schéma unifilaire ----------
  const VU = vuePZ($('uniBox'), $('uni'), 0.1, 4);
  let uniL = 460, uniH = 300, bandes = [];
  function dessineUni(svg, texte) {
    svg.textContent = ''; const bs = []; let L = 460, H = 300;
    texte.split('\n').forEach((l) => {
      const f = l.split(' ');
      if (f[0] === 'taille') { L = +f[1]; H = +f[2]; }
      else if (f[0] === 'bande') bs.push({ y: +f[1], h: +f[2] });
      else if (f[0] === 'ligne') svg.appendChild(sv('line', { x1: f[1], y1: f[2], x2: f[3], y2: f[4], stroke: ENCRE, 'stroke-width': 1.6, 'stroke-linecap': 'round' }));
      else if (f[0] === 'noeud') svg.appendChild(sv('circle', { cx: f[1], cy: f[2], r: 3, fill: ENCRE }));
      else if (f[0] === 'disque') svg.appendChild(sv('circle', { cx: f[1], cy: f[2], r: f[3], fill: '#fff' }));
      else if (f[0] === 'symbole' && CAT[f[1]]) { const g = sv('g', { transform: 'translate(' + f[2] + ' ' + f[3] + ')' }); dessineSym(g, f[1], f[4] === '-' ? '' : f[4], ENCRE); svg.appendChild(g); }
      else if (f[0] === 'texte') { const t = sv('text', { x: f[1], y: f[2], 'font-size': f[3], 'font-weight': f[4] === '1' ? 700 : 400, 'text-anchor': f[5] === 'm' ? 'middle' : f[5] === 'f' ? 'end' : 'start', fill: ENCRE }); t.textContent = f.slice(6).join(' '); svg.appendChild(t); }
    });
    return { L, H, bandes: bs };
  }
  function uniEcran(refait) {
    if (refait) { const r = dessineUni($('uni'), uniTxt); uniL = r.L; uniH = r.H; bandes = r.bandes; }
    VU.pose(); boutonsZoom(VU, 'uzPlus', 'uzMoins', 'uzTout');
  }
  const uniCadre = () => VU.cadre({ x: -10, y: -10, w: uniL + 20, h: uniH + 20 });
  // Au départ, le schéma entier s'il reste lisible ; sinon son début, à une taille lisible (on glisse pour voir la suite).
  const uniDepart = () => { uniCadre(); if (VU.s < 0.75) { VU.s = 0.75; VU.ox = -10; VU.oy = -10; VU.tout = false; } };
  gestes($('uniBox'), VU, { change: () => uniEcran(false) });
  $('uzPlus').addEventListener('click', () => { if (VU.zoom(1.4)) uniEcran(false); });
  $('uzMoins').addEventListener('click', () => { if (VU.zoom(1 / 1.4)) uniEcran(false); });
  $('uzTout').addEventListener('click', () => { uniCadre(); uniEcran(false); });
  $('bAlim').addEventListener('click', () => ficheAlim());

  // ---------- Fiches (panneau du bas) ----------
  let ferme = null, retour = null;
  function ouvre(titre, remplir) {
    const f = $('fiche'), haut = f.scrollTop, meme = !$('voile').hidden && f.firstChild && f.firstChild.textContent === titre; f.textContent = '';
    const h = mk('h2', null, titre); h.id = 'ficheTitre'; f.appendChild(h);
    remplir(f);
    const b = mk('button', 'primaire', 'Fermer'); b.addEventListener('click', fermeFiche); f.appendChild(b);
    if ($('voile').hidden) retour = document.activeElement;
    $('voile').hidden = false;
    // Une fiche reconstruite après un choix reste où l'on était ; une nouvelle fiche part du haut.
    if (meme) f.scrollTop = haut; else { f.scrollTop = 0; b.focus({ preventScroll: true }); }
  }
  function fermeFiche() { if ($('voile').hidden) return; $('voile').hidden = true; if (ferme) { const g = ferme; ferme = null; g(); } if (retour && retour.focus && document.contains(retour)) retour.focus(); retour = null; }
  $('voile').addEventListener('pointerdown', (e) => { if (e.target === $('voile')) fermeFiche(); });
  const champ = (lab, val, max, change, ph) => {
    const l = mk('label', null, lab), i = mk('input'); i.type = 'text'; i.maxLength = max; i.value = val; i.autocomplete = 'off'; if (ph) i.placeholder = ph;
    i.addEventListener('change', () => change(i.value)); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
    l.appendChild(i); return l;
  };
  // Un choix entre quelques valeurs : une rangée de boutons. `actifs` : la valeur choisie, ou la liste de celles qui le sont.
  const choix = (lab, liste, actifs, change) => {
    const w = mk('div'), t = mk('label', null, lab), s = mk('div', 'seg'), plusieurs = Array.isArray(actifs); s.setAttribute('role', 'group'); s.setAttribute('aria-label', lab);
    liste.forEach((o) => { const on = plusieurs ? actifs.indexOf(o[0]) >= 0 : o[0] === actifs, b = mk('button', null, o[1]); b.setAttribute('aria-pressed', on); b.addEventListener('click', () => { if (plusieurs || !on) change(o[0]); }); s.appendChild(b); });
    w.append(t, s); return w;
  };
  const avec = (liste, v, nom) => (liste.some((o) => o[0] === v) ? liste : liste.concat([[v, nom || String(v)]]));
  const POSES = [['encastre', 'Encastré'], ['apparent', 'Apparent'], ['conduit', 'En conduit'], ['conduit_encastre', 'Conduit encastré'], ['souterrain', 'Souterrain'], ['aerien', 'Aérien'], ['?', 'À préciser']];
  const condDe = (cable) => { const m = /(?:^|\D)([2-7])[Gx]\d/i.exec(cable); return m ? +m[1] : 0; };

  // Tous les symboles, par famille. `actuel` : celui qui est en place ; `prend(id)` : ce que l'on fait du choix.
  function ficheSymboles(actuel, prend, roles) {
    ouvre('Symboles', (f) => {
      f.appendChild(mk('p', 'note', 'Ce sont ceux du tableau 2.23 du RGIE. « Batterie » et « Autre symbole » n\'y sont pas : ils sont expliqués dans une légende, imprimée avec les schémas.'));
      GROUPES.forEach((gr) => {
        const ids = Object.keys(CAT).filter((id) => CAT[id].gr === gr[0] && (!roles || roles.indexOf(CAT[id].role) >= 0)); if (!ids.length) return;
        f.appendChild(mk('h3', null, gr[1]));
        const c = mk('div', 'cat');
        ids.forEach((id) => { const b = mk('button'); b.setAttribute('data-sym', id); b.setAttribute('aria-pressed', id === actuel); b.append(icone(id, MQ0[CAT[id].mq] === 'L' ? 'LSPD' : MQ0[CAT[id].mq] || (CAT[id].mq === 'c' ? 'abc' : '')), mk('span', null, CAT[id].nom)); b.addEventListener('click', () => prend(id)); c.appendChild(b); });
        f.appendChild(c);
      });
    });
  }
  function ficheCircuit(l) {
    const c = doc.circuits.find((x) => x.l === l); if (!c) return;
    // Un champ de texte ne reconstruit pas la fiche : le bouton que l'on touche juste après disparaîtrait sous le doigt.
    const maj = (f, garde) => { const d = copie(), k = d.circuits.find((x) => x.l === l); f(k, d); if (applique(d) && !garde) ficheCircuit(l); };
    ouvre('Circuit ' + l, (f) => {
      f.appendChild(champ('Nom', c.nom, 24, (v) => maj((k) => { k.nom = v; }, true), 'ex. Prises cuisine'));
      f.appendChild(choix('Protection', [[false, 'Disjoncteur'], [true, 'Fusible']], c.fus, (v) => maj((k) => { k.fus = v; k.courbe = v ? 'gG' : 'C'; })));
      f.appendChild(choix(c.fus ? 'Type du fusible' : 'Courbe du disjoncteur', (c.fus ? ['gG', 'aM'] : ['B', 'C', 'D']).map((n) => [n, n]), c.courbe, (v) => maj((k) => { k.courbe = v; })));
      f.appendChild(choix('Intensité nominale (ampères)', avec([6, 10, 16, 20, 25, 32, 40, 63].map((n) => [n, String(n)]), c.cal), c.cal, (v) => maj((k) => { k.cal = v; })));
      f.appendChild(champ('Câble : type et section', c.cable, 24, (v) => maj((k) => { k.cable = v; const n = condDe(v); if (n) k.cond = n; }), 'ex. XVB Cca 3G2,5'));
      f.appendChild(choix('Câbles courants (XVB Cca)', ['3G1,5', '3G2,5', '3G4', '3G6', '5G2,5', '5G6'].map((n) => ['XVB Cca ' + n, n]), c.cable, (v) => maj((k) => { k.cable = v; k.cond = condDe(v); })));
      f.appendChild(choix('Nombre de conducteurs', avec([2, 3, 4, 5].map((n) => [n, String(n)]), c.cond), c.cond, (v) => maj((k) => { k.cond = v; })));
      f.appendChild(choix('Mode de pose', POSES, c.pose, (v) => maj((k) => { k.pose = v; })));
      f.appendChild(choix('Différentiel qui le protège', doc.diffs.map((x) => [x.id, 'DIFF ' + x.id + ' · ' + x.etq]), c.diff, (v) => maj((k) => { k.diff = v; })));
      f.appendChild(choix('Partie ancienne (commencée avant le 1/10/1981)', [[false, 'Non'], [true, 'Oui']], c.ancien, (v) => maj((k) => { k.ancien = v; })));
      // L'ordre des numéros : celui où l'on rencontre les éléments en partant de la protection
      const nums = []; doc.points.forEach((p) => { if (p.c === l && CAT[p.g].role === 'num' && nums.indexOf(p.n) < 0) nums.push(p.n); }); nums.sort((a, b) => a - b);
      if (nums.length > 1) {
        f.appendChild(mk('label', null, 'Ordre des numéros, en partant de la protection'));
        const box = mk('div', 'rangs');
        nums.forEach((n, k) => {
          const pts = doc.points.filter((p) => p.c === l && CAT[p.g].role === 'num' && p.n === n), r = mk('div');
          r.append(mk('b', null, l + n), mk('span', null, CAT[pts[0].g].nom + (pts.length > 1 ? ' (x' + pts.length + ')' : '') + (pts[0].t ? ', ' + pts[0].t : '')));
          const va = (lab, aria, vers) => { const b = mk('button', null, lab); b.setAttribute('aria-label', aria + ' ' + l + n); b.disabled = vers < 1 || vers > nums.length; b.addEventListener('click', () => maj((kk, d) => { const ech = (v) => (v === n ? vers : v === vers ? n : v); d.points.forEach((p) => { if (p.c === l && CAT[p.g].role !== 'boite') { p.n = ech(p.n); if (p.n2) p.n2 = ech(p.n2); } }); })); return b; };
          r.append(va('↑', 'Monter', nums[k - 1] || 0), va('↓', 'Descendre', nums[k + 1] || 0)); box.appendChild(r);
        });
        f.appendChild(box);
      }
      if (c.n) f.appendChild(mk('p', 'note', 'Ce circuit a ' + pluriel(c.n, 'point') + ' : pour le supprimer, retirez-les ou passez-les sur un autre circuit.'));
      else { const s = mk('button', 'danger', 'Supprimer ce circuit'); s.addEventListener('click', () => { const d = copie(); d.circuits = d.circuits.filter((x) => x.l !== l); fermeFiche(); applique(d, 'Circuit ' + l + ' supprimé.'); }); f.appendChild(s); }
    });
  }
  function fichePoint(i) {
    const p = doc.points[i]; if (!p) return;
    const s = CAT[p.g];
    const maj = (f, garde) => { const d = copie(); f(d.points[i]); if (applique(d)) { if (doc.points[i].c !== '-') sel = doc.points[i].c; choisi = { t: 'pt', i }; tout(); if (!garde) fichePoint(i); } };
    ouvre(p.rep ? 'Point ' + p.rep : s.nom, (f) => {
      const sy = mk('div', 'symb'), ch = mk('button', null, 'Changer de symbole'); sy.append(icone(p.g, p.mq), mk('span', null, s.nom), ch); sy.firstChild.setAttribute('width', 40); sy.firstChild.setAttribute('height', 34); f.appendChild(sy);
      ch.addEventListener('click', () => ficheSymboles(p.g, (id) => {
        const n = CAT[id];
        if (n.role !== 'amont' && p.c === '-' && !sel) { fermeFiche(); dis('Créez d\'abord un circuit.', true); return; }
        maj((q) => { if (n.role !== s.role) { q.n = 0; q.n2 = 0; } q.g = id; if (n.mq !== s.mq) q.mq = MQ0[n.mq] || ''; q.c = n.role === 'amont' ? '-' : (q.c === '-' ? sel : q.c); });
      }));
      if (s.role !== 'amont') f.appendChild(choix('Circuit', doc.circuits.map((c) => [c.l, c.l]), p.c, (v) => maj((q) => { q.c = v; q.n = 0; q.n2 = 0; })));
      // Les numéros du circuit, pour dire ce qu'un point partage, commande ou précède
      const autres = []; doc.points.forEach((q, k) => { if (k !== i && q.c === p.c && CAT[q.g].role === 'num' && autres.indexOf(q.n) < 0) autres.push(q.n); }); autres.sort((a, b) => a - b);
      const nums = autres.map((n) => [n, p.c + n]);
      if (s.role === 'num') {
        const partage = doc.points.some((q, k) => k !== i && q.c === p.c && CAT[q.g].role === 'num' && q.n === p.n);
        if (nums.length) f.appendChild(choix('Même repère qu\'un autre point (commandés ensemble)', [[0, 'Non']].concat(nums), partage ? p.n : 0, (v) => maj((q) => { q.n = v; })));
      } else if (s.role === 'cmd') {
        if (nums.length) f.appendChild(choix('Commande (un ou deux numéros)', nums, [p.n, p.n2].filter(Boolean), (v) => maj((q) => { if (q.n === v) { q.n = q.n2; q.n2 = 0; } else if (q.n2 === v) q.n2 = 0; else if (!q.n) q.n = v; else q.n2 = v; })));
        else f.appendChild(mk('p', 'note', 'Posez d\'abord sur ce circuit le point lumineux ou l\'appareil que cette commande pilote : elle portera son numéro.'));
      } else if (s.role === 'boite') {
        f.appendChild(choix('Placée sur le circuit', nums.map((o) => [o[0], 'Avant ' + o[1]]).concat([[0, 'En fin de circuit']]), p.n, (v) => maj((q) => { q.n = v; })));
      }
      if (s.mq === 'n') f.appendChild(choix('Nombre', ['2', '3', '4', '5', '6'].map((n) => [n, n]), p.mq, (v) => maj((q) => { q.mq = v; })));
      else if (s.mq === 't') f.appendChild(choix('Technologie', [['', 'Non dite'], ['IR', 'Infrarouge'], ['RAD', 'Radar'], ['MIX', 'Les deux']], p.mq, (v) => maj((q) => { q.mq = v; })));
      else if (s.mq === 'd') f.appendChild(choix('Type de commande', [['L', 'Bouton local'], ['S', 'Sans fil'], ['P', 'Programmée'], ['D', 'Détection'], ['E', 'Extension par bouton']], p.mq.split(''), (v) => maj((q) => { q.mq = q.mq.indexOf(v) >= 0 ? q.mq.replace(v, '') : q.mq + v; })));
      else if (s.mq === 'c') f.appendChild(champ('Code écrit dans le symbole (4 lettres ou chiffres au plus)', p.mq, 4, (v) => maj((q) => { q.mq = v.replace(/[^\p{L}\p{N}]/gu, ''); }), 'ex. VMC'));
      f.appendChild(champ(s.hors && s.mq === 'c' ? 'Description, pour la légende' : s.gr === 'sources' ? 'Caractéristiques (facultatif)' : 'Texte (facultatif)', p.t, 30, (v) => maj((q) => { q.t = v; }, true), s.gr === 'sources' ? 'ex. 10 panneaux de 400 Wc' : s.hors ? 'ex. Ventilation mécanique' : 'ex. Four, Terrasse'));
      if (s.role === 'num') f.appendChild(mk('p', 'note', 'Le numéro suit l\'ordre du circuit : il se règle dans la fiche du circuit.'));
    });
  }
  function ficheAlim() {
    const maj = (f, garde) => { const d = copie(); f(d); if (applique(d) && !garde) ficheAlim(); };
    ouvre('Alimentation et différentiels', (f) => {
      const i = doc.info;
      f.appendChild(champ('Tension', i.tension, 24, (v) => maj((d) => { d.info.tension = v; }, true), 'ex. 230 V, 3x400 V + N'));
      f.appendChild(choix('Nature du courant', [['mono', 'Alternatif monophasé'], ['tri', 'Alternatif triphasé'], ['continu', 'Continu']], i.nature, (v) => maj((d) => { d.info.nature = v; })));
      f.appendChild(choix('Dessiner le compteur', [[true, 'Oui'], [false, 'Non']], i.compteur, (v) => maj((d) => { d.info.compteur = v; })));
      f.appendChild(choix('Dessiner la prise de terre et son sectionneur', [[true, 'Oui'], [false, 'Non']], i.terre, (v) => maj((d) => { d.info.terre = v; })));
      f.appendChild(champ('Câble d\'alimentation du tableau (vide : non dessiné)', doc.alim ? doc.alim.cable : '', 24, (v) => maj((d) => { d.alim = net(v) ? { cond: condDe(v) || (d.alim ? d.alim.cond : 3), pose: d.alim ? d.alim.pose : 'encastre', cable: v } : null; }), 'ex. XVB Cca 3G10'));
      if (doc.alim) {
        f.appendChild(choix('Ses conducteurs', avec([2, 3, 4, 5].map((n) => [n, String(n)]), doc.alim.cond), doc.alim.cond, (v) => maj((d) => { d.alim.cond = v; })));
        f.appendChild(choix('Son mode de pose', POSES, doc.alim.pose, (v) => maj((d) => { d.alim.pose = v; })));
      }
      doc.diffs.forEach((x, k) => {
        f.appendChild(mk('h3', null, 'DIFF ' + x.id + ' · ' + x.etq + ' type ' + x.typ));
        const m = (g) => maj((d) => g(d.diffs[k]));
        f.appendChild(choix('Intensité nominale (ampères)', avec([25, 40, 63, 80, 100].map((n) => [n, String(n)]), x.a), x.a, (v) => m((y) => { y.a = v; })));
        f.appendChild(choix('Sensibilité (mA)', avec([30, 100, 300, 500].map((n) => [n, String(n)]), x.ma), x.ma, (v) => m((y) => { y.ma = v; })));
        f.appendChild(choix('Type', ['A', 'AC', 'B', 'F'].map((n) => [n, n]), x.typ, (v) => m((y) => { y.typ = v; })));
        // Un différentiel se place sur l'alimentation, ou derrière un autre qui y est lui-même
        const devant = doc.diffs.filter((y) => y.id !== x.id && y.amont === 0 && !doc.diffs.some((z) => z.amont === x.id));
        if (devant.length) f.appendChild(choix('Placé', [[0, 'Sur l\'alimentation']].concat(devant.map((y) => [y.id, 'Derrière DIFF ' + y.id])), x.amont, (v) => m((y) => { y.amont = v; })));
        if (!x.nb && doc.diffs.length > 1) { const s = mk('button', 'danger', 'Supprimer DIFF ' + x.id); s.addEventListener('click', () => maj((d) => { d.diffs.splice(k, 1); })); f.appendChild(s); }
        else if (doc.diffs.length > 1) f.appendChild(mk('p', 'note', 'Il protège ' + pluriel(x.nb, 'départ') + ' : pour le supprimer, passez-les sur un autre différentiel.'));
      });
      if (doc.diffs.length < 8) {
        const a = mk('button', null, 'Ajouter un différentiel');
        a.addEventListener('click', () => maj((d) => { let id = 1; while (d.diffs.some((y) => y.id === id)) id++; const tete = d.diffs.find((y) => y.amont === 0); d.diffs.push({ id, a: 40, ma: 30, typ: 'A', amont: tete ? tete.id : 0 }); }));
        f.appendChild(a);
      }
    });
  }
  // La maison d'exemple de la version 0.1, telle qu'elle restait enregistrée chez qui n'avait rien dessiné : on montre la nouvelle à la place.
  const EX1 = ['courtjus 1', 'titre Maison d\'exemple', 'arrivee 230 V monophasé', 'general 300 40', 'piece 0 0 480 890 Séjour', 'piece 480 0 370 380 Cuisine', 'piece 480 380 370 220 Hall', 'piece 480 600 370 290 Salle de bain',
    'circuit A 10 300 XVB 3G1,5 | Éclairage', 'circuit B 20 300 XVB 3G2,5 | Prises séjour', 'circuit C 20 300 XVB 3G2,5 | Prises cuisine', 'circuit D 20 300 XVB 3G2,5 | Four', 'circuit E 16 30 XVB 3G2,5 | Salle de bain',
    'point A lumiere 240 400', 'point A inter 430 500', 'point A lumiere 660 180', 'point A inter 700 330', 'point B prise 30 150', 'point B prise 30 620', 'point B prise 250 30', 'point C prise 640 30', 'point C prise 820 200',
    'point D appareil 530 30 Four', 'point E lumiere 660 740', 'point E prise 820 790', 'tableau 800 490', ''].join('\n');
  function ficheReglages() {
    ouvre('Réglages', (f) => {
      const l = mk('div', 'liste'), msg = mk('p', 'note'); msg.setAttribute('role', 'status');
      const al = mk('button', null, 'Alimentation et différentiels'); al.addEventListener('click', ficheAlim); l.appendChild(al);
      const deux = (lab, conf, fait) => { const b = mk('button', null, lab); let t = 0; b.addEventListener('click', () => { if (b.textContent === lab) { b.textContent = conf; b.className = 'danger'; t = setTimeout(() => { b.textContent = lab; b.className = ''; }, 4000); } else { clearTimeout(t); fait(); } }); return b; };
      l.appendChild(deux('Nouveau schéma vide', 'Touchez encore pour tout effacer', () => { choisi = null; outil = ''; fermeFiche(); applique('courtjus 2\n', 'Schéma vide. « Annuler » le fait revenir.'); planCadre(); planEcran(true); }));
      l.appendChild(deux('Reprendre la maison d\'exemple', 'Touchez encore pour remplacer le schéma', () => { choisi = null; outil = ''; fermeFiche(); applique(rend(X.exemple), 'Maison d\'exemple. « Annuler » fait revenir votre schéma.'); planCadre(); planEcran(true); }));
      const ex = mk('button', null, 'Enregistrer dans un fichier');
      ex.addEventListener('click', () => {
        const a = mk('a'), url = URL.createObjectURL(new Blob([hist[hi]], { type: 'text/plain' }));
        a.href = url; a.download = 'Court-Jus_' + ((doc.info.titre || 'schema').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '_').slice(0, 40) || 'schema') + '.txt';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); msg.textContent = 'Fichier enregistré dans vos téléchargements.';
      });
      const inp = mk('input'); inp.type = 'file'; inp.accept = '.txt,text/plain'; inp.hidden = true; inp.setAttribute('aria-label', 'Fichier Court-Jus');
      inp.addEventListener('change', () => {
        const fi = inp.files && inp.files[0]; inp.value = ''; if (!fi) return;
        if (fi.size > 60000) { msg.textContent = 'Ce fichier est trop gros pour être un schéma Court-Jus.'; return; }
        fi.text().then((t) => { const r = charge(t); if (!r[0]) { msg.textContent = 'Fichier refusé. ' + r[1]; charge(hist[hi]); return; } choisi = null; outil = ''; fermeFiche(); applique(t, 'Fichier repris : ' + r[1] + '.'); planCadre(); planEcran(true); }, () => { msg.textContent = 'Fichier illisible.'; });
      });
      const re = mk('button', null, 'Reprendre un fichier'); re.addEventListener('click', () => inp.click());
      l.append(ex, re, inp, msg); f.appendChild(l);
      const a = mk('a', null, 'Retour à Learn I/O'); a.href = '../'; f.appendChild(a);
      f.appendChild(mk('p', 'note', 'Court-Jus ' + VERSION + ', du ' + BUILD + '. Schémas dessinés d\'après le Livre 1 du RGIE (section 3.1.2 et tableau 2.23). Logiciel libre sous licence MIT. Tout reste dans votre navigateur : rien n\'est envoyé sur internet.'));
    });
  }
  $('bRegl').addEventListener('click', ficheReglages);

  // ---------- Imprimer ----------
  const CHAMPS = [['fTitre', 'titre'], ['fAdresse', 'adresse'], ['fResp', 'responsable'], ['fQualite', 'qualite'], ['fTva', 'tva'], ['fNumero', 'numero'], ['fVersion', 'version'], ['fDate', 'date']];
  CHAMPS.forEach((p) => {
    $(p[0]).addEventListener('change', () => { const d = copie(); d.info[p[1]] = $(p[0]).value; if (!applique(d)) $(p[0]).value = doc.info[p[1]]; });
    $(p[0]).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(p[0]).blur(); });
  });
  // Aller là où un manque se corrige
  function vaA(ou) {
    if (ou === 'cartouche') { const c = CHAMPS.slice(1).find((p) => !$(p[0]).value); if (c) $(c[0]).focus(); return; }
    if (ou === 'alim') { ficheAlim(); return; }
    montre('plan');
    if (ou === 'tableau') { outil = 'tableau'; choisi = null; tout(); }
    else if (ou.indexOf('baie:') === 0) { choisi = { t: 'bz', i: +ou.slice(5) }; tout(); }
    else if (ou.indexOf('circuit:') === 0) { sel = ou.slice(8); choisi = null; tout(); ficheCircuit(sel); }
    else if (ou.indexOf('point:') === 0) { const i = +ou.slice(6); if (doc.points[i]) { choisi = { t: 'pt', i }; sel = doc.points[i].c; tout(); fichePoint(i); } }
    else if (ou === 'legende') { const i = doc.points.findIndex((p) => CAT[p.g].mq === 'c' && p.mq && !p.t); if (i >= 0) { choisi = { t: 'pt', i }; sel = doc.points[i].c; tout(); fichePoint(i); } }
  }
  const NATURES = { mono: 'Alternatif monophasé', tri: 'Alternatif triphasé', continu: 'Continu' };
  // Le cartouche porte les mentions de la sous-section 3.1.2.1, disposées comme sur les figures 3.1 et 3.2 du RGIE.
  function cartouche(quoi, n, total) {
    const c = mk('div', 'cart'), i = doc.info;
    const cas = (cls, pet, lignes, fort) => { const d = mk('div', cls); d.appendChild(mk('small', null, pet)); lignes.forEach((t) => d.appendChild(mk(fort ? 'b' : 'span', null, t)).after(mk('br'))); return d; };
    c.append(cas('h', 'Document', [quoi], true), cas('h', 'Installation', [i.titre || ''], true), cas('h c4', 'Numéro, version et date de la version', [[i.numero, i.version ? 'version ' + i.version : '', i.date].filter(Boolean).join(' · ')]), cas('h c2 d', 'Page', [n + ' / ' + total]),
      cas('c6', 'Adresse du lieu où est placée l\'installation électrique', [i.adresse]), cas('', 'Tension', [i.tension]), cas('d', 'Nature du courant', [NATURES[i.nature] || '']),
      cas('c6 s', 'Le responsable de l\'exécution du travail (nom, qualité et n° de TVA si d\'application) · signature et date', [[i.responsable, i.qualite, i.tva ? 'TVA ' + i.tva : ''].filter(Boolean).join(' · ')]),
      cas('c6 s d', 'Le délégué de l\'organisme agréé · signature et date', []));
    return c;
  }
  // La légende des symboles hors tableau, imprimée sur chaque page (sous-section 3.1.2.1)
  function blocLegende() {
    if (!legende.length) return null;
    const b = mk('div', 'leg'); b.appendChild(mk('b', null, 'Légende :'));
    legende.forEach((e) => { const s = mk('span'); s.append(icone(e.g, e.mq), mk('span', null, e.nom || '(à décrire)')); b.appendChild(s); });
    return b;
  }
  function prepare() {
    const P = $('print'); P.textContent = '';
    const tmp = sv('svg', {}), r = dessineUni(tmp, uniTxt), total = 1 + r.bandes.length;
    const page = (s, quoi, n) => { const p = mk('div', 'page'), l = blocLegende(); p.appendChild(s); if (l) p.appendChild(l); p.appendChild(cartouche(quoi, n, total)); P.appendChild(p); };
    // Page 1 : le plan de position, cadré sur ce qui est dessiné ; symboles d'environ 6 mm sur le papier
    const b = bornes(doc, 60), mm = Math.max(b.w / 270, b.h / 140), k = mm * 6 / 22;
    const s1 = sv('svg', { viewBox: b.x + ' ' + b.y + ' ' + b.w + ' ' + b.h, preserveAspectRatio: 'xMidYMid meet' });
    dessinePlan(s1, k, false); page(s1, 'Plan de position', 1);
    // Pages suivantes : le schéma unifilaire, une rangée de circuits par page
    r.bandes.forEach((bd, n) => {
      const s = sv('svg', { viewBox: '-60 ' + (bd.y - 6) + ' ' + (r.L + 70) + ' ' + (bd.h + 12), preserveAspectRatio: 'xMidYMin meet' });
      // Seule cette rangée est montrée : sans cela le début de la suivante dépasserait en bas de page.
      const defs = sv('defs', {}), cp = sv('clipPath', { id: 'bande' + n }), g = sv('g', { 'clip-path': 'url(#bande' + n + ')' });
      cp.appendChild(sv('rect', { x: -60, y: bd.y - 6, width: r.L + 70, height: bd.h + 12 })); defs.appendChild(cp); s.append(defs, g);
      dessineUni(g, uniTxt); page(s, 'Schéma unifilaire', n + 2);
    });
    return total;
  }
  $('bImprimer').addEventListener('click', () => { prepare(); window.print(); });
  window.addEventListener('beforeprint', prepare);

  // ---------- Onglets ----------
  const VUES = ['plan', 'uni', 'imp'];
  function montre(v) {
    vue = v; outil = v === 'plan' ? outil : '';
    $('vPlan').hidden = v !== 'plan'; $('vUni').hidden = v !== 'uni'; $('vImp').hidden = v !== 'imp';
    document.querySelectorAll('#onglets button').forEach((b) => b.setAttribute('aria-pressed', b.getAttribute('data-vue') === v));
    tout();
  }
  document.querySelectorAll('#onglets button').forEach((b) => b.addEventListener('click', () => montre(b.getAttribute('data-vue'))));
  // Glisser le doigt pour changer d'onglet, là où le geste n'appartient pas à un dessin
  [$('onglets'), $('vImp'), document.querySelector('header')].forEach((z) => {
    let x0 = 0, y0 = 0, ok = false;
    z.addEventListener('touchstart', (e) => { ok = e.touches.length === 1 && !e.target.closest('input'); if (ok) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } }, { passive: true });
    z.addEventListener('touchend', (e) => { if (!ok) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; if (Math.abs(dx) > 60 && Math.abs(dy) < 40) { const k = VUES.indexOf(vue) + (dx < 0 ? 1 : -1); if (k >= 0 && k < VUES.length) montre(VUES[k]); } }, { passive: true });
  });

  // ---------- Tout redessiner ----------
  let uniVu = '';
  function tout() {
    $('sousTitre').textContent = doc.info.titre || 'Schéma sans titre';
    document.title = (doc.info.titre ? doc.info.titre + ' · ' : '') + 'Court-Jus';
    if (vue === 'plan') {
      rangee(); barre();
      document.querySelectorAll('[data-outil]').forEach((b) => b.setAttribute('aria-pressed', b.getAttribute('data-outil') === outil));
      document.querySelectorAll('[data-fam]').forEach((b) => b.setAttribute('aria-pressed', !!CAT[outil] && FAM[b.getAttribute('data-fam')] === outil));
      $('bSymboles').setAttribute('aria-pressed', !!CAT[outil] && !Object.keys(FAM).some((k) => FAM[k] === outil));
      $('bAnnuler').disabled = hi <= 0; $('bRetablir').disabled = hi >= hist.length - 1;
      $('planBox').style.cursor = outil ? 'crosshair' : '';
      clearTimeout(msgT); ligneNormale();
      planEcran(true);
    } else if (vue === 'uni') {
      uniEcran(true);
      // La vue ne repart du début que si le dessin a changé de taille : sinon on garde l'endroit où l'on était.
      if (uniVu !== uniL + 'x' + uniH) { uniVu = uniL + 'x' + uniH; uniDepart(); uniEcran(false); }
      $('uniTxt').textContent = 'Dessiné tout seul à partir du plan : ' + pluriel(doc.points.length, 'point') + ', ' + pluriel(doc.circuits.length, 'circuit') + '.';
    } else {
      CHAMPS.forEach((p) => { if (document.activeElement !== $(p[0])) $(p[0]).value = doc.info[p[1]]; });
      const ul = $('manques'); ul.textContent = '';
      manques.forEach((m) => { const li = mk('li'), b = mk('button', null, m.quoi); b.addEventListener('click', () => vaA(m.ou)); li.appendChild(b); ul.appendChild(li); });
      ul.hidden = !manques.length; $('manquesTitre').hidden = !manques.length;
      $('manquesTitre').textContent = 'À compléter (' + manques.length + ')';
      const nb = dessineUni(sv('svg', {}), uniTxt).bandes.length;
      $('impTxt').textContent = (manques.length ? '' : 'Les deux schémas portent toutes les mentions demandées. ') + 'À imprimer : le plan de position (1 page) et le schéma unifilaire (' + pluriel(nb, 'page') + '), en A4 couché.';
    }
  }
  window.addEventListener('resize', () => { if (vue === 'plan') { if (VP.tout) planCadre(); planEcran(true); } else if (vue === 'uni') { if (VU.tout) uniCadre(); uniEcran(false); } });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!$('voile').hidden) fermeFiche(); else if (outil || choisi) { outil = ''; choisi = null; tout(); } return; }
    if (!$('voile').hidden || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); remonte(e.shiftKey ? 1 : -1); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); remonte(1); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && choisi && vue === 'plan') { const s = $('selBar').querySelector('button.danger'); if (s) { e.preventDefault(); s.click(); } }
  });

  // ---------- Démarrage ----------
  // Le schéma enregistré est revérifié par le cœur comme n'importe quel fichier (un schéma de la version 0.1 y est
  // traduit). S'il fait tomber le cœur, il est mis de côté et la page relancée une seule fois, pour ne jamais rester bloqué.
  let garde0 = store.get(K_DOC);
  if (garde0 === EX1) garde0 = null;
  let depart = false;
  try {
    depart = !!garde0 && charge(garde0)[0];
  } catch (e) {
    if (store.get(K_SEC) !== garde0) { store.set(K_SEC, garde0); store.set(K_DOC, ''); if (store.get(K_DOC) === '') location.reload(); }
    return;
  }
  if (!depart) charge(rend(X.exemple));
  hist.push(rend(X.texte)); hi = 0;
  relis();
  planCadre();
  tout();
  if (garde0 && !depart) dis('Le schéma enregistré n\'a pas pu être relu : voici la maison d\'exemple.', true);
  else if (depart && garde0.indexOf('courtjus 1') === 0) dis('Votre schéma a été mis au format du RGIE : voyez « À compléter » dans l\'onglet Imprimer.');
})();
