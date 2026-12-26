// Court-Jus : le site. Il affiche et transmet. Le cœur (Rust, WebAssembly) vérifie tout ce qui entre,
// donne les repères (A1, A2, B1…) et dessine le schéma unifilaire. Rien n'est envoyé sur internet.
// Règles : aucun HTML construit à partir de texte, aucun code évalué ; tout fichier, toute saisie et tout ce qui vient du stockage passe par le cœur.
(async () => {
  'use strict';
  const VERSION = '0.1.0', BUILD = '26/12/2026 20:09';
  const $ = (id) => document.getElementById(id);
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage refusé : le schéma reste dans la page */ } } };
  const K_DOC = 'courtjus.schema.v1', K_SEC = 'courtjus.secours.v1';
  const COTE = 6000, PAS = 10; // plan de 60 m, cotes en centimètres, posées de 10 en 10
  const GENRES = { prise: 'Prise', lumiere: 'Point lumineux', inter: 'Interrupteur', appareil: 'Appareil fixe' };
  // Symboles simplifiés, centrés sur leur point (à redessiner d'après la liste officielle)
  const SYM = {
    prise: 'M-7 3a7 7 0 0 1 14 0M0-4V-8M-4-8h8', lumiere: 'M-6-6l12 12M6-6L-6 6',
    inter: 'M-6.5 5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M-2 3l8-9M6-6l2.5 2.5', appareil: 'M-7-7h14v14H-7zM-3-3h6',
    disj: 'M0-14V-7M-3-10l6 6M3-10l-6 6M0 14V7L-7-6', diff: 'M0-14V-7M0 14V7L-7-6M-6 10.5a6 2.5 0 1 0 12 0a6 2.5 0 1 0-12 0',
    tableau: 'M-11-7h22v14H-11z'
  };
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

  // ---------- Le schéma ----------
  // `doc` est la copie, pour l'affichage, de ce que le cœur a accepté : il n'est jamais rempli d'une autre source.
  let doc = null, uniTxt = '';
  let sel = '', outil = '', choisi = null, vue = 'plan';
  const hist = []; let hi = -1;
  function relis() {
    const d = { info: { titre: '', adresse: '', responsable: '', date: '', arrivee: '', ma: 300, a: 40 }, pieces: [], circuits: [], points: [], tab: null };
    rend(X.donnees).split('\n').forEach((l) => {
      const f = l.split('\t');
      if (f[0] === 'I') d.info = { titre: f[1], adresse: f[2], responsable: f[3], date: f[4], arrivee: f[5], ma: +f[6], a: +f[7] };
      else if (f[0] === 'P') d.pieces.push({ x: +f[1], y: +f[2], l: +f[3], h: +f[4], nom: f[5] });
      else if (f[0] === 'C') d.circuits.push({ l: f[1], cal: +f[2], d30: f[3] === '1', cable: f[4], nom: f[5], n: +f[6] });
      else if (f[0] === 'X') d.points.push({ c: f[1], g: f[2], x: +f[3], y: +f[4], t: f[5], rep: f[6] });
      else if (f[0] === 'B') d.tab = { x: +f[1], y: +f[2] };
    });
    doc = d; uniTxt = rend(X.unifilaire);
    if (!doc.circuits.some((c) => c.l === sel)) sel = doc.circuits.length ? doc.circuits[0].l : '';
  }
  // Une saisie devient une ligne de texte : sans saut de ligne ni « | ». Le cœur revérifie de toute façon.
  const net = (s) => String(s == null ? '' : s).replace(/[|\u0000-\u001F\u007F]/g, ' ').trim();
  function ecris(d) {
    const L = ['courtjus 1'], i = d.info;
    [['titre', i.titre], ['adresse', i.adresse], ['responsable', i.responsable], ['date', i.date], ['arrivee', i.arrivee]].forEach((p) => { if (net(p[1])) L.push(p[0] + ' ' + net(p[1])); });
    L.push('general ' + i.ma + ' ' + i.a);
    d.pieces.forEach((p) => L.push(('piece ' + p.x + ' ' + p.y + ' ' + p.l + ' ' + p.h + ' ' + net(p.nom)).trim()));
    d.circuits.forEach((c) => L.push(('circuit ' + c.l + ' ' + c.cal + ' ' + (c.d30 ? 30 : 300) + ' ' + net(c.cable) + ' | ' + net(c.nom)).trim()));
    d.points.forEach((p) => L.push(('point ' + p.c + ' ' + p.g + ' ' + p.x + ' ' + p.y + ' ' + net(p.t)).trim()));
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

  // ---------- Messages ----------
  let msgT = 0;
  function ligneNormale() {
    const c = doc.circuits.find((x) => x.l === sel);
    $('ligne').className = '';
    $('bModif').hidden = !c;
    let s;
    if (outil === 'piece') s = 'Glissez le doigt sur le plan pour tracer la pièce.';
    else if (outil === 'tableau') s = 'Touchez le plan à l\'endroit du tableau.';
    else if (outil) s = 'Touchez le plan pour poser : ' + GENRES[outil].toLowerCase() + ', circuit ' + sel + '.';
    else if (!c) s = 'Aucun circuit : touchez « + » pour créer le premier.';
    else s = [c.l, c.nom, c.cal + ' A', c.cable, c.d30 ? 'différentiel 30 mA' : '', c.n + (c.n > 1 ? ' points' : ' point')].filter(Boolean).join(' · ');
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

  // ---------- Le plan (schéma de position) ----------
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
  // Dessine le plan dans `svg`. `k` : centimètres du plan pour un point d'écran (les symboles gardent leur taille).
  function dessinePlan(svg, k, ecran) {
    svg.textContent = '';
    const encre = '#16242C', sec = '#4A5A63';
    if (ecran) {
      const defs = sv('defs', {}), pat = sv('pattern', { id: 'metre', width: 100, height: 100, patternUnits: 'userSpaceOnUse' });
      pat.appendChild(sv('path', { d: 'M100 0H0V100', fill: 'none', stroke: '#DFE4E1', 'stroke-width': Math.max(1, k) }));
      defs.appendChild(pat); svg.appendChild(defs);
      svg.appendChild(sv('rect', { x: 0, y: 0, width: COTE, height: COTE, fill: 'url(#metre)', stroke: '#C5CCC9', 'stroke-width': 2 * k }));
    }
    const mur = Math.max(8, 2.2 * k);
    doc.pieces.forEach((p, i) => {
      const on = ecran && choisi && choisi.t === 'pc' && choisi.i === i;
      // Une pièce se choisit par son nom ou par ses murs ; son intérieur ne répond que si elle est choisie (pour la déplacer).
      svg.appendChild(sv('rect', { x: p.x, y: p.y, width: p.l, height: p.h, fill: ecran ? 'rgba(255,255,255,.75)' : 'none', stroke: on ? '#1D5FA6' : encre, 'stroke-width': mur, 'pointer-events': on ? 'all' : 'stroke', 'data-t': 'pc', 'data-i': i }));
      const t = sv('text', { x: p.x + mur / 2 + 6 * k, y: p.y + p.h - mur / 2 - 7 * k, 'font-size': 13 * k, fill: sec, 'data-t': 'pc', 'data-i': i }); t.textContent = p.nom || (ecran ? '(pièce sans nom)' : ''); svg.appendChild(t);
      // Au doigt, un mur fin ne se touche pas : une bande invisible de 22 points d'écran le double.
      if (ecran) svg.appendChild(sv('rect', { x: p.x, y: p.y, width: p.l, height: p.h, fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(mur, 22 * k), 'pointer-events': 'stroke', 'data-t': 'pc', 'data-i': i }));
      if (ecran) { const bb = { x: p.x + mur / 2, y: p.y + p.h - mur / 2 - 30 * k, w: Math.min(p.l - mur, 150 * k), h: 30 * k }; svg.appendChild(sv('rect', { x: bb.x, y: bb.y, width: Math.max(1, bb.w), height: bb.h, fill: 'transparent', 'data-t': 'pc', 'data-i': i })); }
      if (on) {
        const hd = sv('g', { 'data-t': 'hd', 'data-i': i, transform: 'translate(' + (p.x + p.l) + ' ' + (p.y + p.h) + ')' });
        hd.appendChild(sv('rect', { x: -22 * k, y: -22 * k, width: 44 * k, height: 44 * k, fill: 'transparent' }));
        hd.appendChild(sv('rect', { x: -7 * k, y: -7 * k, width: 14 * k, height: 14 * k, fill: '#1D5FA6', stroke: '#fff', 'stroke-width': 2 * k }));
        svg.appendChild(hd);
      }
    });
    const pose = (x, y, sym, rep, on, fort, data) => {
      const g = sv('g', Object.assign({ transform: 'translate(' + x + ' ' + y + ')' }, data));
      if (ecran) g.appendChild(sv('rect', { x: -22 * k, y: -22 * k, width: 44 * k, height: 44 * k, rx: 6 * k, fill: on ? '#DCE8F5' : 'transparent', stroke: on || fort ? '#1D5FA6' : 'none', 'stroke-width': (fort ? 3 : 1.5) * k }));
      const s = sv('g', { transform: 'translate(0 ' + (-5 * k) + ') scale(' + k * 26 / 24 + ')', fill: 'none', stroke: on || !ecran ? encre : sec, 'stroke-width': 1.8, 'stroke-linecap': 'round' });
      s.appendChild(sv('path', { d: SYM[sym] }));
      if (sym === 'tableau') s.appendChild(sv('path', { d: 'M-11-7h11v14H-11z', fill: on || !ecran ? encre : sec }));
      g.appendChild(s);
      const t = sv('text', { x: 0, y: 19 * k, 'font-size': 12 * k, 'font-weight': 700, 'text-anchor': 'middle', fill: on || !ecran ? encre : sec }); t.textContent = rep; g.appendChild(t);
      svg.appendChild(g); return g;
    };
    if (doc.tab) pose(doc.tab.x, doc.tab.y, 'tableau', 'TD', false, ecran && choisi && choisi.t === 'tb', { 'data-t': 'tb' });
    doc.points.forEach((p, i) => pose(p.x, p.y, p.g, p.rep, p.c === sel, ecran && choisi && choisi.t === 'pt' && choisi.i === i, { 'data-t': 'pt', 'data-i': i }));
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
      const el = g.cible.closest ? g.cible.closest('[data-t]') : null; if (!el) return null;
      const t = el.getAttribute('data-t'), i = +el.getAttribute('data-i');
      if (t === 'pt' || t === 'tb') {
        const o = t === 'pt' ? doc.points[i] : doc.tab, dx = o.x - m.x, dy = o.y - m.y;
        const ou = (q) => ({ x: cran(q.x + dx), y: cran(q.y + dy) });
        return {
          va: (q) => { const n = ou(q); bouge(el, n.x, n.y); },
          annule: () => bouge(el, o.x, o.y),
          fin: (q) => { const n = ou(q), d = copie(); if (t === 'pt') { d.points[i].x = n.x; d.points[i].y = n.y; choisi = { t: 'pt', i }; sel = doc.points[i].c; } else { d.tab = n; choisi = { t: 'tb' }; } applique(d); }
        };
      }
      if (t === 'hd') {
        const p = doc.pieces[i], rect = svg.querySelector('rect[data-t="pc"][data-i="' + i + '"]');
        const dim = (q) => ({ l: Math.max(50, Math.min(3000, cran(q.x) - p.x, COTE - p.x)), h: Math.max(50, Math.min(3000, cran(q.y) - p.y, COTE - p.y)) });
        return {
          va: (q) => { const n = dim(q); rect.setAttribute('width', n.l); rect.setAttribute('height', n.h); bouge(el, p.x + n.l, p.y + n.h); },
          annule: () => planEcran(true),
          fin: (q) => { const n = dim(q), d = copie(); d.pieces[i].l = n.l; d.pieces[i].h = n.h; applique(d); }
        };
      }
      if (t === 'pc' && choisi && choisi.t === 'pc' && choisi.i === i) {
        // La pièce choisie se déplace avec ce qu'elle contient
        const p = doc.pieces[i], dx = p.x - m.x, dy = p.y - m.y;
        const lies = doc.points.map((q, n) => (dedans(q, p) ? n : -1)).filter((n) => n >= 0), tabIn = doc.tab && dedans(doc.tab, p);
        const ou = (q) => ({ x: Math.max(0, Math.min(COTE - p.l, cran(q.x + dx))), y: Math.max(0, Math.min(COTE - p.h, cran(q.y + dy))) });
        const pose = (n) => { const d = copie(); d.pieces[i].x = n.x; d.pieces[i].y = n.y; lies.forEach((k) => { d.points[k].x += n.x - p.x; d.points[k].y += n.y - p.y; }); if (tabIn) { d.tab.x += n.x - p.x; d.tab.y += n.y - p.y; } return d; };
        return {
          va: (q) => { const vrai = doc, d = pose(ou(q)); doc = d; dessinePlan(svg, 1 / VP.s, true); doc = vrai; },
          annule: () => planEcran(true),
          fin: (q) => { applique(pose(ou(q))); }
        };
      }
      return null;
    },
    touche: (g, m) => {
      if (outil === 'piece') { dis('Glissez le doigt sur le plan pour tracer la pièce.'); return; }
      if (outil === 'tableau') { const d = copie(); d.tab = { x: cran(m.x), y: cran(m.y) }; outil = ''; choisi = { t: 'tb' }; applique(d, 'Tableau posé.'); return; }
      if (outil) {
        if (m.x < 0 || m.y < 0 || m.x > COTE || m.y > COTE) { dis('Hors du plan.', true); return; }
        const d = copie(); d.points.push({ c: sel, g: outil, x: cran(m.x), y: cran(m.y), t: '' }); choisi = null;
        if (applique(d)) dis(doc.points[doc.points.length - 1].rep + ' posé. Touchez encore pour le suivant, ou le bouton pour arrêter.');
        return;
      }
      const el = g.cible.closest ? g.cible.closest('[data-t]') : null, t = el ? el.getAttribute('data-t') : '';
      if (t === 'pt') { const i = +el.getAttribute('data-i'); choisi = { t: 'pt', i }; sel = doc.points[i].c; }
      else if (t === 'tb') choisi = { t: 'tb' };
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
    if (!choisi || (choisi.t === 'pt' && !doc.points[choisi.i]) || (choisi.t === 'pc' && !doc.pieces[choisi.i]) || (choisi.t === 'tb' && !doc.tab)) { choisi = null; b.hidden = true; return; }
    b.hidden = false;
    const sup = mk('button', 'danger', 'Supprimer');
    if (choisi.t === 'pt') {
      const p = doc.points[choisi.i], i = choisi.i;
      b.append(mk('span', 'nom', p.rep), mk('span', null, GENRES[p.g] + (p.t ? ', ' + p.t : '')));
      const m = mk('button', null, 'Modifier'); m.addEventListener('click', () => fichePoint(i)); b.appendChild(m);
      sup.addEventListener('click', () => { const d = copie(); d.points.splice(i, 1); choisi = null; applique(d, p.rep + ' supprimé.'); });
    } else if (choisi.t === 'pc') {
      const i = choisi.i, f = mk('input'); f.type = 'text'; f.maxLength = 30; f.value = doc.pieces[i].nom; f.placeholder = 'Nom de la pièce'; f.setAttribute('aria-label', 'Nom de la pièce'); f.autocomplete = 'off';
      f.addEventListener('change', () => { const d = copie(); d.pieces[i].nom = f.value; applique(d); });
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); });
      b.appendChild(f);
      sup.addEventListener('click', () => { const d = copie(); d.pieces.splice(i, 1); choisi = null; applique(d, 'Pièce supprimée. Ses points restent en place.'); });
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
      const b = mk('button'); b.setAttribute('aria-pressed', c.l === sel); b.setAttribute('aria-label', 'Circuit ' + c.l + (c.nom ? ', ' + c.nom : '') + ', ' + c.cal + ' A');
      b.append(mk('span', 'a', c.cal + ' A'), mk('span', 'l', c.l), mk('span', 'm'));
      b.addEventListener('click', () => { if (sel === c.l) { ficheCircuit(c.l); return; } sel = c.l; choisi = null; tout(); });
      r.appendChild(b);
    });
    if (doc.circuits.length < 26) {
      const p = mk('button', 'plus', '+'); p.setAttribute('aria-label', 'Ajouter un circuit');
      p.addEventListener('click', () => {
        const libre = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !doc.circuits.some((c) => c.l === l));
        const d = copie(); d.circuits.push({ l: libre, cal: 20, d30: false, cable: 'XVB 3G2,5', nom: '' }); sel = libre; choisi = null;
        if (applique(d)) ficheCircuit(libre);
      });
      r.appendChild(p);
    }
    const on = r.querySelector('[aria-pressed="true"]'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  document.querySelectorAll('[data-outil]').forEach((b) => b.addEventListener('click', () => {
    const o = b.getAttribute('data-outil');
    if (GENRES[o] && !sel) { dis('Créez d\'abord un circuit : touchez « + » dans la rangée.', true); return; }
    outil = outil === o ? '' : o; choisi = null; tout();
  }));
  $('bAnnuler').addEventListener('click', () => remonte(-1));
  $('bRetablir').addEventListener('click', () => remonte(1));
  $('bModif').addEventListener('click', () => { if (sel) ficheCircuit(sel); });

  // ---------- Le schéma unifilaire ----------
  const VU = vuePZ($('uniBox'), $('uni'), 0.1, 4);
  let uniL = 420, uniH = 300, bandes = [];
  function dessineUni(svg, texte) {
    svg.textContent = ''; const bs = []; let L = 420, H = 300;
    const encre = '#16242C';
    texte.split('\n').forEach((l) => {
      const f = l.split(' ');
      if (f[0] === 'taille') { L = +f[1]; H = +f[2]; }
      else if (f[0] === 'bande') bs.push({ y: +f[1], h: +f[2] });
      else if (f[0] === 'ligne') svg.appendChild(sv('line', { x1: f[1], y1: f[2], x2: f[3], y2: f[4], stroke: encre, 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
      else if (f[0] === 'noeud') svg.appendChild(sv('circle', { cx: f[1], cy: f[2], r: 3.2, fill: encre }));
      else if (f[0] === 'symbole' && SYM[f[1]]) { const g = sv('g', { transform: 'translate(' + f[2] + ' ' + f[3] + ')', fill: 'none', stroke: encre, 'stroke-width': 1.8, 'stroke-linecap': 'round' }); g.appendChild(sv('path', { d: SYM[f[1]] })); svg.appendChild(g); }
      else if (f[0] === 'texte') { const t = sv('text', { x: f[1], y: f[2], 'font-size': f[3], 'font-weight': f[4] === '1' ? 700 : 400, fill: encre }); t.textContent = f.slice(5).join(' '); svg.appendChild(t); }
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

  // ---------- Fiches (panneau du bas) ----------
  let ferme = null, retour = null;
  function ouvre(titre, remplir) {
    const f = $('fiche'); f.textContent = '';
    const h = mk('h2', null, titre); h.id = 'ficheTitre'; f.appendChild(h);
    remplir(f);
    const b = mk('button', 'primaire', 'Fermer'); b.addEventListener('click', fermeFiche); f.appendChild(b);
    if ($('voile').hidden) retour = document.activeElement;
    $('voile').hidden = false; b.focus();
  }
  function fermeFiche() { if ($('voile').hidden) return; $('voile').hidden = true; if (ferme) { const g = ferme; ferme = null; g(); } if (retour && retour.focus && document.contains(retour)) retour.focus(); retour = null; }
  $('voile').addEventListener('pointerdown', (e) => { if (e.target === $('voile')) fermeFiche(); });
  const champ = (lab, val, max, change, ph) => {
    const l = mk('label', null, lab), i = mk('input'); i.type = 'text'; i.maxLength = max; i.value = val; i.autocomplete = 'off'; if (ph) i.placeholder = ph;
    i.addEventListener('change', () => change(i.value)); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
    l.appendChild(i); return l;
  };
  // Un choix entre quelques valeurs : une rangée de boutons
  const choix = (lab, liste, actuel, change) => {
    const w = mk('div'), t = mk('label', null, lab), s = mk('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', lab);
    liste.forEach((o) => { const b = mk('button', null, o[1]); b.setAttribute('aria-pressed', o[0] === actuel); b.addEventListener('click', () => { if (o[0] !== actuel) change(o[0]); }); s.appendChild(b); });
    w.append(t, s); return w;
  };
  function ficheCircuit(l) {
    const c = doc.circuits.find((x) => x.l === l); if (!c) return;
    // Un champ de texte ne reconstruit pas la fiche : le bouton que l'on touche juste après disparaîtrait sous le doigt.
    const maj = (f, garde) => { const d = copie(), k = d.circuits.find((x) => x.l === l); f(k); if (applique(d) && !garde) ficheCircuit(l); };
    ouvre('Circuit ' + l, (f) => {
      f.appendChild(champ('Nom', c.nom, 24, (v) => maj((k) => { k.nom = v; }, true), 'ex. Prises cuisine'));
      const cals = [6, 10, 16, 20, 25, 32, 40, 63]; if (cals.indexOf(c.cal) < 0) cals.push(c.cal);
      f.appendChild(choix('Protection (ampères)', cals.map((n) => [n, String(n)]), c.cal, (v) => maj((k) => { k.cal = v; })));
      f.appendChild(champ('Câble', c.cable, 24, (v) => maj((k) => { k.cable = v; }, true), 'ex. XVB 3G2,5'));
      f.appendChild(choix('Câbles courants', ['XVB 3G1,5', 'XVB 3G2,5', 'XVB 3G4', 'XVB 3G6'].map((n) => [n, n.slice(4)]), c.cable, (v) => maj((k) => { k.cable = v; })));
      f.appendChild(choix('Différentiel', [[false, 'Général (' + doc.info.ma + ' mA)'], [true, '30 mA']], c.d30, (v) => maj((k) => { k.d30 = v; })));
      if (c.n) f.appendChild(mk('p', 'note', 'Ce circuit a ' + c.n + (c.n > 1 ? ' points' : ' point') + ' : pour le supprimer, retirez-les ou passez-les sur un autre circuit.'));
      else { const s = mk('button', 'danger', 'Supprimer ce circuit'); s.addEventListener('click', () => { const d = copie(); d.circuits = d.circuits.filter((x) => x.l !== l); fermeFiche(); applique(d, 'Circuit ' + l + ' supprimé.'); }); f.appendChild(s); }
    });
  }
  function fichePoint(i) {
    const p = doc.points[i]; if (!p) return;
    const maj = (f, garde) => { const d = copie(); f(d.points[i]); if (applique(d)) { sel = doc.points[i].c; choisi = { t: 'pt', i }; tout(); if (!garde) fichePoint(i); } };
    ouvre('Point ' + p.rep, (f) => {
      f.appendChild(choix('Genre', Object.keys(GENRES).map((g) => [g, GENRES[g]]), p.g, (v) => maj((q) => { q.g = v; })));
      f.appendChild(choix('Circuit', doc.circuits.map((c) => [c.l, c.l]), p.c, (v) => maj((q) => { q.c = v; })));
      f.appendChild(champ('Texte (facultatif)', p.t, 30, (v) => maj((q) => { q.t = v; }, true), 'ex. Four, Lave-linge'));
      f.appendChild(mk('p', 'note', 'Le repère suit le circuit : il se recalcule tout seul.'));
    });
  }
  function ficheReglages() {
    const maj = (f, garde) => { const d = copie(); f(d.info); if (applique(d) && !garde) ficheReglages(); };
    ouvre('Réglages', (f) => {
      f.appendChild(champ('Arrivée', doc.info.arrivee, 40, (v) => maj((k) => { k.arrivee = v; }, true), 'ex. 230 V monophasé'));
      const mas = [30, 100, 300, 500]; if (mas.indexOf(doc.info.ma) < 0) mas.push(doc.info.ma);
      f.appendChild(choix('Différentiel général (mA)', mas.map((n) => [n, String(n)]), doc.info.ma, (v) => maj((k) => { k.ma = v; })));
      const as = [25, 40, 63, 80, 100]; if (as.indexOf(doc.info.a) < 0) as.push(doc.info.a);
      f.appendChild(choix('Différentiel général (ampères)', as.map((n) => [n, String(n)]), doc.info.a, (v) => maj((k) => { k.a = v; })));
      const l = mk('div', 'liste'), msg = mk('p', 'note'); msg.setAttribute('role', 'status');
      const deux = (lab, conf, fait) => { const b = mk('button', null, lab); let t = 0; b.addEventListener('click', () => { if (b.textContent === lab) { b.textContent = conf; b.className = 'danger'; t = setTimeout(() => { b.textContent = lab; b.className = ''; }, 4000); } else { clearTimeout(t); fait(); } }); return b; };
      l.appendChild(deux('Nouveau schéma vide', 'Touchez encore pour tout effacer', () => { choisi = null; outil = ''; fermeFiche(); applique('courtjus 1\n', 'Schéma vide. « Annuler » le fait revenir.'); planCadre(); planEcran(true); }));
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
        fi.text().then((t) => { const r = charge(t); if (!r[0]) { msg.textContent = 'Fichier refusé. ' + r[1]; return; } choisi = null; outil = ''; fermeFiche(); applique(t, 'Fichier repris : ' + r[1] + '.'); planCadre(); planEcran(true); }, () => { msg.textContent = 'Fichier illisible.'; });
      });
      const re = mk('button', null, 'Reprendre un fichier'); re.addEventListener('click', () => inp.click());
      l.append(ex, re, inp, msg); f.appendChild(l);
      const a = mk('a', null, 'Retour à Learn I/O'); a.href = '../'; f.appendChild(a);
      f.appendChild(mk('p', 'note', 'Court-Jus ' + VERSION + ', du ' + BUILD + '. Logiciel libre sous licence MIT. Tout reste dans votre navigateur : rien n\'est envoyé sur internet.'));
    });
  }
  $('bRegl').addEventListener('click', ficheReglages);

  // ---------- Imprimer ----------
  [['fTitre', 'titre'], ['fAdresse', 'adresse'], ['fResp', 'responsable'], ['fDate', 'date']].forEach((p) => {
    $(p[0]).addEventListener('change', () => { const d = copie(); d.info[p[1]] = $(p[0]).value; if (!applique(d)) $(p[0]).value = doc.info[p[1]]; });
    $(p[0]).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(p[0]).blur(); });
  });
  function cartouche(quoi, n, total) {
    const c = mk('div', 'cart'), i = doc.info;
    const cas = (pet, gros, fort) => { const d = mk('div'); d.appendChild(mk('small', null, pet)); d.appendChild(mk(fort ? 'b' : 'span', null, gros)); return d; };
    c.append(cas('Titre', i.titre || 'Sans titre', true), cas('Document', quoi, true), cas('Arrivée et différentiel général', i.arrivee + ' · ' + i.ma + ' mA, ' + i.a + ' A'), cas('Page', n + ' / ' + total),
      cas('Adresse de l\'installation', i.adresse), cas('Responsable des travaux', i.responsable), cas('Date', i.date), cas('Signature', ''));
    return c;
  }
  function prepare() {
    const P = $('print'); P.textContent = '';
    const tmp = sv('svg', {}), r = dessineUni(tmp, uniTxt), total = 1 + r.bandes.length;
    // Page 1 : le schéma de position, cadré sur ce qui est dessiné ; symboles d'environ 6 mm sur le papier
    const b = bornes(doc, 60), mm = Math.max(b.w / 270, b.h / 150), k = mm * 6 / 26;
    const p1 = mk('div', 'page'), s1 = sv('svg', { viewBox: b.x + ' ' + b.y + ' ' + b.w + ' ' + b.h, preserveAspectRatio: 'xMidYMid meet' });
    dessinePlan(s1, k, false); p1.append(s1, cartouche('Schéma de position', 1, total)); P.appendChild(p1);
    // Pages suivantes : le schéma unifilaire, une rangée de circuits par page
    r.bandes.forEach((bd, n) => {
      const p = mk('div', 'page'), s = sv('svg', { viewBox: '-10 ' + (bd.y - 6) + ' ' + (r.L + 20) + ' ' + (bd.h + 12), preserveAspectRatio: 'xMidYMin meet' });
      // Seule cette rangée est montrée : sans cela le début de la suivante dépasserait en bas de page.
      const defs = sv('defs', {}), cp = sv('clipPath', { id: 'bande' + n }), g = sv('g', { 'clip-path': 'url(#bande' + n + ')' });
      cp.appendChild(sv('rect', { x: -10, y: bd.y - 6, width: r.L + 20, height: bd.h + 12 })); defs.appendChild(cp); s.append(defs, g);
      dessineUni(g, uniTxt); p.append(s, cartouche('Schéma unifilaire', n + 2, total)); P.appendChild(p);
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
      $('bAnnuler').disabled = hi <= 0; $('bRetablir').disabled = hi >= hist.length - 1;
      $('planBox').style.cursor = outil ? 'crosshair' : '';
      clearTimeout(msgT); ligneNormale();
      planEcran(true);
    } else if (vue === 'uni') {
      uniEcran(true);
      // La vue ne repart du début que si le dessin a changé de taille : sinon on garde l'endroit où l'on était.
      if (uniVu !== uniL + 'x' + uniH) { uniVu = uniL + 'x' + uniH; uniDepart(); uniEcran(false); }
      const n = doc.points.length, c = doc.circuits.length;
      $('uniTxt').textContent = 'Dessiné tout seul à partir du plan : ' + n + (n > 1 ? ' points, ' : ' point, ') + c + (c > 1 ? ' circuits.' : ' circuit.');
    } else {
      $('fTitre').value = doc.info.titre; $('fAdresse').value = doc.info.adresse; $('fResp').value = doc.info.responsable; $('fDate').value = doc.info.date;
      const nb = Math.max(1, Math.ceil(doc.circuits.length / 8));
      $('impTxt').textContent = 'À imprimer : le schéma de position (1 page) et le schéma unifilaire (' + nb + (nb > 1 ? ' pages' : ' page') + '), en A4 couché.';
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
  // Le schéma enregistré est revérifié par le cœur comme n'importe quel fichier. S'il fait tomber le cœur, il est
  // mis de côté et la page relancée une seule fois, pour ne jamais rester bloqué au démarrage.
  const garde0 = store.get(K_DOC);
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
})();
