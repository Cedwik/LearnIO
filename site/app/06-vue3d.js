  // ---------- Vue 3D ----------
  // Chargée seulement quand on la demande (three.js est copié dans docs/vendor/three). Elle lit l'état du cœur, sans rien modifier.
  const api3d = { get scene() { return scene; }, get IO() { return IO; }, state, ST, ver: VERSION, sceneKey: () => toText(scene) + '|' + theme, theme: () => theme,
    // Avancée de la bande d'un moteur, en mètres (modulo 1), la même que la vue 2D : elle suit le moteur ou le variateur.
    beltPhase: (name) => phase[name] || 0,
    grid: () => showGrid, style: () => convStyle, curveGeo, worldOf, beltAt,
    // Modifier en 3D : la vue 3D donne un point du sol (en mètres), le site applique l'outil avec les mêmes règles qu'en 2D.
    editing: () => mode === 'edit', tool: () => tool, selected: () => selection(), snap: () => ({ len: snapLen, ang: snapAng }),
    hover: (pt) => { setGhost(pt); return ghost; },
    tap: (pt) => { applyTool(pt); return true; },
    // Glisser pour tracer un convoyeur : début, puis fin.
    convStart: (pt) => { const e = nearEnd(pt, true); convFrom = { p: e ? { x: e.x, y: e.y } : { x: snapV(pt.x), y: snapV(pt.y) }, end: e }; },
    convTo: (pt) => { if (convFrom) setGhost(convFrom.p, pt); return ghost; },
    convEnd: (pt) => { if (convFrom) applyTool(convFrom.p, pt); convFrom = null; ghost = null; },
    rotate: (dir) => rotateSel(dir),
    partMenu: (i, x, y) => partMenu(i, x, y), longPress: (el, open) => longPress(el, open),
    sensLook: (p) => sensLook(p),
    pickPart: (i, add) => { if (i < 0) { setSelection([]); return; } const cur = selection(); setSelection(add ? (cur.indexOf(i) >= 0 ? cur.filter((k) => k !== i) : cur.concat([i])) : [i]); },
    // Pose donnée par la poignée 3D : déplacement (dx, dy, dz) et rotation da (degrés) de la sélection, autour de son centre.
    centerOf: () => { const l = selection(); return l.length ? centerOf(l) : null; },
    // Ce que donnerait le déplacement (sans rien changer) : pièces d'arrivée, et si le cœur l'accepte.
    plan3d: (dx, dy, dz, da) => {
      const base = selection(); if (!base.length) return null;
      const list = withRiders(base), [cx, cy] = centerOf(base), plan = planOf(list, dx, dy, da, cx, cy);
      if (dz) plan.specs.forEach((sp) => { sp.z = Math.max(0, Math.min(4, Math.round(((sp.z || 0) + dz) * 1000) / 1000)); });
      if (dz) { const set = new Set(list), err = checkParts(scene.parts.map((p, i) => (set.has(i) ? plan.specs[list.indexOf(i)] : p))); plan.ok = !err; plan.err = err; }
      plan.list = list; plan.base = base;
      return plan;
    },
    transform: (dx, dy, dz, da) => { const plan = api3d.plan3d(dx, dy, dz, da); return plan ? applyPlan(plan.list, plan, plan.base) : false; },
    // Fiche d'une pièce touchée en 3D : ses signaux et leur valeur en ce moment.
    describe: (i) => {
      const p = scene.parts[i];
      if (!POSED(p)) return null;
      const st = state(), rows = [];
      IO.forEach((d, k) => {
        if (BELTS.has(p.t) ? d.name !== p.name : d.part !== i) return;
        const v = st[ST.IO + k];
        rows.push({ name: d.name, dir: d.input ? 'entrée' : 'sortie', val: d.int ? String(Math.round(v)) : (v > 0.5 ? '1' : '0'), on: !d.int && v > 0.5, txt: KIND_TXT[d.kind] || '' });
      });
      const nm = p.name || (rows[0] && !BELTS.has(p.t) ? rows[0].name.replace(/_.*$/, '') : '');
      return { title: (TYPE_TXT[p.t] || 'Pièce') + (nm ? ' ' + nm : ''), where: 'x ' + fnum(p.x).replace('.', ',') + ' m, y ' + fnum(p.y).replace('.', ',') + ' m' + (p.z ? ', hauteur ' + fnum(p.z).replace('.', ',') + ' m' : '') + ', ' + fnum(p.a || 0) + '°', rows,
        none: BELTS.has(p.t) ? 'Pas de signal : cette bande est entraînée par un variateur.' : 'Pas de signal pour l\'automate.' };
    } };
  function size3d() { if (v3dOn) $('scene3d').style.height = Math.max(300, Math.round(view.cssH || 0)) + 'px'; }
  // Interrupteur « 2D | 3D » : la vue affichée est la case colorée.
  function viewSwitch(is3d) { $('v2d').setAttribute('aria-pressed', String(!is3d)); $('v3d').setAttribute('aria-pressed', String(is3d)); }
  // La vue 3D (three.js) a besoin de WebGL 2. Un vieux navigateur ou une vieille carte graphique ne l'ont pas : on le
  // vérifie avant de charger la 3D, et on le dit en clair au lieu de laisser passer l'erreur de la bibliothèque.
  function webgl2() {
    try {
      const g = document.createElement('canvas').getContext('webgl2'); if (!g) return false;
      const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); // contexte d'essai rendu tout de suite
      return true;
    } catch (e) { return false; }
  }
  const NO_3D = 'La vue 3D ne peut pas s\'ouvrir ici : ce navigateur, ou la carte graphique de cet appareil, n\'offre pas ce qu\'elle demande (WebGL 2). Le plan 2D fait tout le reste. À essayer : un navigateur à jour (Chrome, Firefox, ou Safari 15 et plus) et l\'accélération matérielle activée dans ses réglages.';
  const NO_3D_AUTO = 'Vue 3D indisponible sur cet appareil (WebGL 2 absent) : voici le plan 2D. Touchez « 3D » pour en savoir plus.';
  function no3d(text) { v3dOn = false; $('scene3d').hidden = true; $('cvWrap').hidden = true; cv.hidden = false; viewSwitch(false); $('viewInfo').hidden = false; viewBtns(); $('viewHint').textContent = text; }
  // auto : ouverture d'office au chargement (un mot suffit) ; sinon c'est l'utilisateur qui demande la 3D (on explique)
  async function set3d(on, auto) {
    if (!on && !v3dOn && !v3dBusy) { $('viewHint').textContent = HINT_2D; return; } // déjà en 2D : on retire un éventuel message sur la 3D
    if (v3dBusy || on === v3dOn) return;
    const b = $('v3d');
    if (on && !webgl2()) { no3d(auto ? NO_3D_AUTO : NO_3D); return; }
    if (!on) {
      v3dOn = false; if (v3d) v3d.stop();
      $('scene3d').hidden = true; cv.hidden = false; $('cvWrap').hidden = true; // le style des convoyeurs ne se voit qu'en 3D
      for (const id of ['zOut', 'zIn', 'rotL', 'rotR', 'viewInfo']) $(id).hidden = false;
      $('viewHint').textContent = HINT_2D; viewSwitch(false);
      layout(); return;
    }
    v3dBusy = true; b.textContent = '3D…'; b.disabled = true;
    try {
      if (!v3d) v3d = await import('./vue3d.js?v=' + encodeURIComponent(VERSION));
      v3dOn = true; cv.hidden = true; $('scene3d').hidden = false; size3d(); viewBtns();
      await v3d.start(api3d, $('scene3d'));
      catalogThumbs();
      for (const id of ['zOut', 'zIn', 'rotL', 'rotR', 'viewInfo']) $(id).hidden = true; // zoom et quarts de tour : seulement en 2D
      $('cvWrap').hidden = false;
      $('viewHint').textContent = mode === 'edit' ? HINT_3D_EDIT : HINT_3D;
      viewSwitch(true);
    } catch (e) {
      const why = e && e.message ? String(e.message).slice(0, 160) : 'erreur inconnue';
      no3d(/webgl/i.test(why) ? NO_3D : 'La vue 3D n\'a pas pu s\'ouvrir (' + why + '). Le plan 2D fait tout le reste.');
    } finally { v3dBusy = false; b.disabled = false; b.textContent = '3D'; }
  }
  // ---------- Catalogue (mode Édition) : images des pièces, et glisser-déposer dans l'usine, en 3D comme en 2D ----------
  let thumbsDone = false;
  // refaire : seulement les images des convoyeurs, quand leur style change
  function catalogThumbs(refaire) {
    if ((thumbsDone && !refaire) || !v3d || !v3d.thumbnails) return;
    thumbsDone = true;
    try {
      const btns = [...document.querySelectorAll('#tools button[data-tool]')].filter((b) => !refaire || b.dataset.tool === 'conv' || b.dataset.tool === 'courbe');
      const imgs = v3d.thumbnails(btns.map((b) => b.dataset.tool), 128, 96);
      btns.forEach((b) => { const c = imgs[b.dataset.tool], old = b.querySelector('i, canvas.thumb'); if (c && old) { c.className = 'thumb'; c.setAttribute('aria-hidden', 'true'); old.replaceWith(c); b.classList.add('pic'); } });
    } catch (e) { /* sans images : les pastilles de couleur restent */ }
  }
  let catDrag = null;
  function catPoint(x, y) {
    if (v3dOn && v3d) return v3d.floorAt(x, y);
    const r = cv.getBoundingClientRect();
    return x < r.left || x > r.right || y < r.top || y > r.bottom ? null : worldAt({ clientX: x, clientY: y });
  }
  function catShow(pt) { setGhost(pt); if (!pt) ghost = null; if (v3dOn && v3d) v3d.showGhost(ghost); }
  function catEnd() { catDrag = null; document.body.classList.remove('catdrag'); }
  $('tools').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button[data-tool]');
    if (!b || mode !== 'edit' || ['sel', 'move', 'erase'].indexOf(b.dataset.tool) >= 0 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    catDrag = { id: b.dataset.tool, x: e.clientX, y: e.clientY, on: false, pid: e.pointerId };
  });
  window.addEventListener('pointermove', (e) => {
    if (!catDrag || e.pointerId !== catDrag.pid) return;
    if (!catDrag.on) {
      const dx = e.clientX - catDrag.x, dy = e.clientY - catDrag.y;
      if (Math.hypot(dx, dy) < 10) return;
      if (e.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx)) { catEnd(); return; } // au doigt, vers le haut ou le bas : la liste défile
      catDrag.on = true; setTool(catDrag.id); document.body.classList.add('catdrag');
    }
    e.preventDefault();
    catShow(catPoint(e.clientX, e.clientY));
  }, { passive: false });
  window.addEventListener('pointerup', (e) => {
    if (!catDrag || e.pointerId !== catDrag.pid) return;
    const d = catDrag; catEnd();
    if (!d.on) return; // simple toucher : le bouton choisit l'outil (on pose ensuite en touchant l'usine)
    const pt = catPoint(e.clientX, e.clientY), n = scene.parts.length;
    catShow(null);
    if (!pt) { edMsg('Lâchez la pièce sur le sol de l\'usine.', true); return; }
    applyTool(pt);
    if (scene.parts.length > n) { setTool('sel'); setSelection([scene.parts.length - 1]); } // posée : sélectionnée, prête à être ajustée
  });
  window.addEventListener('pointercancel', (e) => { if (catDrag && e.pointerId === catDrag.pid) { if (catDrag.on) catShow(null); catEnd(); } });
  const HINT_2D = $('viewHint').textContent;
  // Grille des cases : affichée ou non, en 2D comme en 3D (réglage gardé)
  let showGrid = store.get('learnio.grille') !== '0';
  const gridBtn = () => { $('vGrid').setAttribute('aria-pressed', String(showGrid)); $('vGrid').title = showGrid ? 'Quadrillage affiché : toucher pour le cacher' : 'Quadrillage caché : toucher pour l\'afficher'; };
  gridBtn();
  $('vGrid').addEventListener('click', () => { showGrid = !showGrid; store.set('learnio.grille', showGrid ? '1' : '0'); gridBtn(); });
  // Style des convoyeurs dans la vue 3D : quatre dessins au choix (réglage gardé dans ce navigateur, revérifié à la lecture)
  const CONV_STYLES = [['tole', 'Tôle', 'Tôle fine bleue'], ['tube', 'Tube', 'Tubulaire noir'], ['atelier', 'Atelier', 'Vert atelier'], ['classique', 'Classique', 'Classique d\'usine']];
  const okStyle = (v) => (CONV_STYLES.some((c) => c[0] === v) ? v : 'tole');
  let convStyle = okStyle(store.get('learnio.convoyeur'));
  const styleBtns = () => { $('cvSeg').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.style === convStyle))); };
  CONV_STYLES.forEach(([id, court, long]) => { const b = mk('button', null, court); b.dataset.style = id; b.title = 'Convoyeurs : ' + long; b.setAttribute('aria-label', 'Convoyeurs : ' + long); $('cvSeg').appendChild(b); });
  styleBtns();
  $('cvSeg').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-style]');
    if (!b || b.dataset.style === convStyle || !v3d || !v3dOn) return;
    const id = okStyle(b.dataset.style);
    if (!(await v3d.setStyle(id))) { $('viewHint').textContent = 'Ce style de convoyeur n\'a pas pu être chargé (hors connexion ?) : le style en cours est gardé.'; return; }
    convStyle = id; store.set('learnio.convoyeur', id); styleBtns(); catalogThumbs(true);
    $('viewHint').textContent = mode === 'edit' ? HINT_3D_EDIT : HINT_3D;
  });
  const HINT_3D = 'Vue 3D : un doigt pour déplacer, deux doigts pour tourner (glissez-les ou faites-les pivoter), pincer pour zoomer. À la souris : clic gauche pour tourner, clic droit pour déplacer, molette pour zoomer. Touchez une pièce pour voir ses signaux.';
  const HINT_3D_EDIT = 'Édition en 3D : avec « Sélection » ou « Déplacer la vue », un doigt (ou le clic gauche) glissé déplace la vue ; avec un autre outil, il sert à l\'outil. Avec « Sélection », touchez une pièce : tirez les flèches pour la déplacer, ou choisissez « Rotation » (anneau, ou ↺ ↻ d\'un cran) pour la faire pivoter. Deux doigts ou clic droit : tourner la vue ; pincer ou molette : zoomer.';
  // Vue choisie gardée dans ce navigateur : la 3D à l'ouverture, sauf si l'on a choisi la 2D
  $('v2d').addEventListener('click', () => { store.set('learnio.vue', '2d'); set3d(false); });
  $('v3d').addEventListener('click', () => { store.set('learnio.vue', '3d'); set3d(true); });
  cv.addEventListener('wheel', (ev) => { ev.preventDefault(); const l = local(ev); zoomAt(l[0], l[1], cam.zoom * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });

  const pts = new Map();
  let g = null; // geste en cours
  const one = (p, moved) => ({ kind: 'one', x0: p[0], y0: p[1], px0: cam.px, py0: cam.py, moved, fresh: !moved, pt: null });
  function two() {
    const [a, b] = [...pts.values()];
    return { kind: 'two', d0: Math.max(10, Math.hypot(b[0] - a[0], b[1] - a[1])), a0: Math.atan2(b[1] - a[1], b[0] - a[0]),
      mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, zoom0: cam.zoom, px0: cam.px, py0: cam.py, ang0: cam.ang };
  }
  cv.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    try { cv.setPointerCapture(ev.pointerId); } catch (x) { /* sans capture */ }
    pts.set(ev.pointerId, local(ev));
    if (pts.size === 1) {
      g = one(local(ev), false);
      // Clic droit ou molette enfoncée : déplacer la vue, quel que soit l'outil.
      if (ev.pointerType === 'mouse' && ev.button !== 0) { g.pan = true; return; }
      if (mode !== 'edit') return;
      const pt = g.pt = worldAt(ev);
      if (tool === 'sel') { // Sélection : glisser une pièce la déplace, glisser sur le sol trace un cadre
        const here = pt ? hitsAt(pt.x, pt.y) : [], cur = selection();
        if (!pt) g.pan = true;
        else if (here.some((i) => cur.indexOf(i) >= 0)) g.grab = { from: pt, list: withRiders(cur), keep: cur };
        else if (here.length) g.grab = { from: pt, list: null, hit: here[0] };
        else rectSel = { a: pt, b: null };
      } else if (tool === 'conv' && pt) { api3d.convStart(pt); setGhost(convFrom.p, pt); }
      else if (places() && ev.pointerType !== 'mouse') setGhost(pt); // au doigt : l'aperçu apparaît sous le doigt
    } else if (pts.size === 2) { g = two(); moveDrag = null; rectSel = null; convFrom = null; if (ev.pointerType !== 'mouse') ghost = null; }
  });
  // À la souris : l'aperçu suit le pointeur, sans cliquer.
  cv.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' && !pts.size) setGhost(places() ? worldAt(ev) : null); });
  cv.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && !pts.size) ghost = null; });
  // Un menu vient de s'ouvrir sous le doigt (appui long) : le geste en cours ne fait plus rien, ni en glissant ni en se levant.
  function cancelGesture() { if (g) g.dead = true; moveDrag = null; rectSel = null; convFrom = null; ghost = null; }
  cv.addEventListener('pointermove', (ev) => {
    if (!pts.has(ev.pointerId) || !g) return;
    const p = local(ev); pts.set(ev.pointerId, p);
    if (g.dead) return;
    if (g.kind === 'two' && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const nz = Math.min(5, Math.max(1, g.zoom0 * d / g.d0)), k = nz / g.zoom0;
      cam.zoom = nz; cam.px = mx - (g.mx - g.px0) * k; cam.py = my - (g.my - g.py0) * k; clampCam();
      let da = ang - g.a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      if (Math.abs(da) > 0.55) { rotateView(da > 0 ? 1 : -1); g = two(); } // un quart de tour par torsion des doigts
    } else if (g.kind === 'one') {
      const dx = p[0] - g.x0, dy = p[1] - g.y0;
      if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
      if (g.pan) { if (g.moved) { cam.px = g.px0 + dx; cam.py = g.py0 + dy; clampCam(); } return; }
      if (mode === 'edit' && tool === 'sel' && g.fresh && g.moved) {
        const pt = worldAt(ev);
        if (g.grab) {
          if (!g.grab.list) { setSelection([g.grab.hit]); g.grab.keep = [g.grab.hit]; g.grab.list = withRiders([g.grab.hit]); }
          if (pt) { const mx2 = snapV(pt.x - g.grab.from.x), my2 = snapV(pt.y - g.grab.from.y); if (!moveDrag || moveDrag.dx !== mx2 || moveDrag.dy !== my2) moveDrag = { list: g.grab.list, keep: g.grab.keep, dx: mx2, dy: my2, plan: mx2 || my2 ? movePlan(g.grab.list, mx2, my2) : null }; }
        } else if (rectSel && pt) rectSel.b = pt;
        return;
      }
      if (mode === 'edit' && tool === 'conv' && convFrom && g.fresh) { const pt = worldAt(ev); if (pt) { g.pt = pt; setGhost(convFrom.p, pt); } return; }
      if (places() && g.fresh && pts.size === 1 && ev.pointerType !== 'mouse') { const pt = worldAt(ev); if (pt) { g.pt = pt; setGhost(pt); } } // au doigt : glisser déplace l'aperçu, lâcher pose la pièce
      else if (g.moved && (mode === 'sim' || tool === 'move' || !g.fresh)) { cam.px = g.px0 + dx; cam.py = g.py0 + dy; clampCam(); }
    }
  });
  function release(ev) {
    if (!pts.has(ev.pointerId)) return;
    pts.delete(ev.pointerId);
    if (!g) return;
    if (g.dead) { if (pts.size === 0) g = null; return; }
    const up = ev.type === 'pointerup';
    if (g.kind === 'one' && mode === 'edit' && g.fresh && !g.pan && up) {
      const pt = worldAt(ev) || g.pt;
      if (tool === 'sel') {
        if (moveDrag && (moveDrag.dx || moveDrag.dy)) doMove(moveDrag.list, moveDrag.dx, moveDrag.dy, moveDrag.keep);
        else if (g.grab && !g.moved) applyTool(g.pt); // toucher : choisir la pièce (plusieurs au même endroit : chacune son tour)
        else if (rectSel && rectSel.b && g.moved) selectRect(rectSel.a, rectSel.b);
        else if (rectSel && !g.moved) { setSelection([]); edMsg(''); }
      } else if (tool === 'conv' && convFrom) { api3d.convEnd(g.moved ? pt : null); }
      else if (places() && pt && (!g.moved || ev.pointerType !== 'mouse')) applyTool(pt);
    }
    moveDrag = null; rectSel = null; if (tool === 'conv') convFrom = null;
    if (ev.pointerType !== 'mouse') ghost = null; else if (places() && up) setGhost(worldAt(ev));
    if (pts.size === 0) g = null;
    else if (pts.size === 1) g = one([...pts.values()][0], true);
  }
  cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release);
  // (le clic droit : menu de la pièce, voir 25-menu-piece.js ; un glisser au clic droit déplace la vue)
  for (const evn of ['mousedown', 'auxclick']) cv.addEventListener(evn, (ev) => { if (ev.button === 1) ev.preventDefault(); }); // molette enfoncée : pas de défilement automatique du navigateur

  // Petits boutons de choix (un seul enfoncé) ; pick(v) applique le choix.
  function chips(box, opts, cur, pick) {
    box.textContent = '';
    opts.forEach(([v, t]) => { const b = mk('button', null, t); b.dataset.v = v; b.setAttribute('aria-pressed', String(v === cur)); b.addEventListener('click', () => { if (v !== cur) pick(v); }); box.appendChild(b); });
  }
  // Réglages d'une arrivée de caisses : cadence, part au hasard, maximum, commande par l'automate.
  // En simulation, ils s'appliquent tout de suite au cœur, sans recharger l'usine.
  const EVERY = [['500', '0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['3000', '3 s'], ['5000', '5 s'], ['10000', '10 s']];
  const RAND = [['0', 'Fixe'], ['1000', '+ 0 à 1 s'], ['3000', '+ 0 à 3 s'], ['5000', '+ 0 à 5 s']];
  const MAXS = [['0', 'Sans limite'], ['1', '1'], ['5', '5'], ['10', '10'], ['20', '20']];
  function srcControls(box, p, k, inEdit) {
    const row = (label, opts2, cur, key) => {
      const r = mk('div', 'row'), c = mk('div', 'chips'); c.dataset.src = key; r.append(mk('span', 'lbl', label), c); box.appendChild(r);
      chips(c, opts2, cur, (v) => {
        const n = parseInt(v, 10);
        if (inEdit) { if (edit(() => { p[key] = n; })) refreshInspector(); return; }
        const nv = { every: p.every || 1000, rand: p.rand || 0, max: p.max || 0 }; nv[key] = n;
        const before = toText(scene);
        if (X.set_source(k, nv.every, nv.rand, nv.max)) { pushUndo(before); p[key] = n; const t = toText(scene); store.set(K_SCENE, t); $('sceneText').value = t; buildSrcPanel(); }
      });
    };
    // Une cadence hors de la liste (scène écrite à la main, ancienne scène traduite) a aussi son bouton
    const ev = String(p.every || 1000);
    row('Cadence', EVERY.some((x) => x[0] === ev) ? EVERY : EVERY.concat([[ev, String(Number(ev) / 1000).replace('.', ',') + ' s']]).sort((a, b) => a[0] - b[0]), ev, 'every');
    row('Hasard', RAND, String(p.rand || 0), 'rand');
    row('Maximum', MAXS, String(p.max || 0), 'max');
    if (inEdit) {
      const r = mk('div', 'row'), l = mk('label', 'chk'), c = mk('input'); c.type = 'checkbox'; c.checked = !!p.name; c.dataset.src = 'named';
      l.append(c, document.createTextNode(" Commandée par l'automate (sortie à 1 pour laisser venir les caisses)"));
      c.addEventListener('change', () => { if (edit(() => { p.name = c.checked ? freeName('ARR') : undefined; })) refreshInspector(); });
      r.appendChild(l); box.appendChild(r);
    }
  }
  function refreshInspector() {
    const box = $('insp'), list = selection(), p = list.length === 1 ? scene.parts[list[0]] : null;
    if (mode !== 'edit' || (!list.length && !clip)) { box.hidden = true; return; }
    box.hidden = false;
    $('selPaste').hidden = !clip; $('selCopy').hidden = $('selDup').hidden = $('inspDel').hidden = !list.length;
    $('inspRot').hidden = !list.length;
    for (const id of ['inspNameRow', 'inspKindRow', 'inspLvlRow', 'inspNfRow']) $(id).hidden = true;
    $('inspNote').textContent = ''; $('inspExtra').textContent = '';
    if (!list.length) { $('inspType').textContent = 'Presse-papiers : ' + clip.length + (clip.length > 1 ? ' pièces' : ' pièce'); return; }
    if (!p) { $('inspType').textContent = list.length + ' pièces sélectionnées'; $('inspNote').textContent = 'Glissez-les pour les déplacer ensemble. Suppr efface, Ctrl+C copie, Ctrl+D duplique.'; return; }
    let type = TYPE_TXT[p.t] || '';
    const meas = p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code' || p.kind === 'col');
    if (p.t === 'sens') type = sensName(p);
    if (p.t === 'door' && p.kind === 'immat') type = 'Barrière immatérielle';
    $('inspType').textContent = type + (p.name ? ' ' + p.name : '');
    const named = BELTS.has(p.t) || p.t === 'push' || p.t === 'sens' || p.t === 'stop' || p.t === 'vfd' || p.t === 'tank' || p.t === 'lift' || p.t === 'turn' || p.t === 'pal' || p.t === 'light' || p.t === 'door' || p.t === 'div' || (p.t === 'src' && !!p.name);
    $('inspNameRow').hidden = !named;
    if (named) {
      $('inspName').value = p.name;
      $('inspNameRow').firstChild.textContent = BELTS.has(p.t) ? 'Moteur (toutes les bandes de ce nom)' : 'Nom dans le programme';
    }
    const opts = p.t === 'src' ? [['carton', 'Carton'], ['metal', 'Métal'], ['mix', 'Mélange']]
      : p.t === 'sens' && !meas ? [['opt', 'Optique']].concat(Object.keys(SENS_TYPES).map((k) => [k, SENS_TYPES[k].court]), [['ind', 'Inductif (métal)'], ['las', 'Laser (distance)']])
      : p.t === 'vfd' ? [['500', 'Rampe 0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['5000', '5 s']]
      : p.t === 'tank' ? [['tor', 'Tout ou rien'], ['prop', 'Proportionnelles']]
      : p.t === 'door' ? [['', 'Porte'], ['verrou', 'Porte à verrou'], ['immat', 'Barrière immatérielle']]
      : p.t === 'deco' ? [['barriere', 'Barrière'], ['rayonnage', 'Rayonnage'], ['armoire', 'Armoire'], ['cone', 'Cône'], ['marquage', 'Marquage au sol']] : [];
    $('inspKindRow').hidden = !opts.length;
    $('inspKindLbl').textContent = p.t === 'vfd' ? 'Rampe' : p.t === 'src' ? 'Caisses' : p.t === 'tank' ? 'Vannes' : 'Type';
    if (opts.length) chips($('inspKind'), opts, p.t === 'vfd' ? String(p.ramp || 2000) : p.t === 'tank' ? (p.prop ? 'prop' : 'tor') : p.kind || '', (v) => edit(() => {
      if (p.t === 'vfd') p.ramp = parseInt(v, 10) || 2000; else if (p.t === 'tank') p.prop = v === 'prop';
      else if (p.t === 'deco') { p.kind = v; decoKind = v; } // le cœur refuse si la case est déjà prise
      else if (p.t === 'sens') { p.kind = v; p.reach = SENS_TYPES[v] ? SENS_TYPES[v].portee || 0 : 0; if (sensBase(v) !== 'opt') p.mat = ''; if (v === 'las') { p.lvl = 'bas'; p.nf = false; p.col = ''; } }
      else p.kind = v;
    }) && refreshInspector());
    const lo = p.t === 'src' ? [['petit', 'Petites'], ['moyen', 'Moyennes'], ['grand', 'Grandes'], ['varie', 'Variées'], ['mesure', 'Sur mesure']]
      : p.t === 'sens' && p.kind !== 'las' && !meas ? [['bas', 'Basse'], ['milieu', 'Moyenne'], ['haut', 'Haute']]
      : p.t === 'tank' ? [['grav', 'Par gravité'], ['pompe', 'Avec pompe']] : [];
    $('inspLvlRow').hidden = !lo.length;
    $('inspLvlLbl').textContent = p.t === 'src' ? 'Taille' : p.t === 'tank' ? 'Vidange' : 'Hauteur';
    if (lo.length) chips($('inspLvl'), lo, p.t === 'src' ? (p.size || 'moyen') : p.t === 'tank' ? (p.pump ? 'pompe' : 'grav') : (p.lvl || 'bas'), (v) => edit(() => { if (p.t === 'src') { p.size = v; if (v === 'mesure' && !p.dims) p.dims = DIM_DEF.map((d) => d.slice()); } else if (p.t === 'tank') p.pump = v === 'pompe'; else p.lvl = v; }) && refreshInspector());
    $('inspNfRow').hidden = !((p.t === 'sens' && p.kind !== 'las' && !meas) || p.t === 'tank');
    $('inspNfRow').querySelector('label').lastChild.textContent = p.t === 'tank' ? 'Consommation variable : le débit de sortie change tout seul' : 'Contact inversé (NF) : à 1 quand il ne voit rien';
    $('inspNf').checked = p.t === 'tank' ? !!p.conso : !!p.nf;
    // Réglages propres à certaines pièces
    const ex = $('inspExtra');
    const chipRow2 = (label, opts2, cur, pick) => { const r = mk('div', 'row'), c = mk('div', 'chips'); r.append(mk('span', 'lbl', label), c); chips(c, opts2, cur, pick); ex.appendChild(r); return r; };
    // Position et angle, au clavier (comme en CAO) ; les pièces posées dessus suivent.
    const numRow = (label, fields) => {
      const r = mk('div', 'row poserow'); r.appendChild(mk('span', 'lbl', label));
      fields.forEach(([key, lbl, val, min, max, step, apply]) => {
        const l = mk('label', 'num'), inp = mk('input', 'mono'); inp.type = 'number'; inp.step = String(step); inp.min = String(min); inp.max = String(max); inp.value = fnum(val); inp.dataset.k = key; inp.inputMode = 'decimal';
        l.append(mk('span', null, lbl), inp);
        inp.addEventListener('change', () => {
          if (!inp.isConnected) return; // champ déjà remplacé (fiche refaite)
          const v = parseFloat(String(inp.value).replace(',', '.'));
          if (!Number.isFinite(v) || v < min || v > max) { inp.value = fnum(val); edMsg(lbl + ' : de ' + fnum(min) + ' à ' + fnum(max) + '.', true); return; }
          apply(Math.round(v * 1000) / 1000); refreshInspector();
        });
        r.appendChild(l);
      });
      ex.appendChild(r);
    };
    // Les réglages relisent la pièce au moment du changement (elle a pu être remplacée entre-temps).
    const over = OVER.has(p.t), cur = () => scene.parts[list[0]], move = (dx, dy, dz, da) => (dx || dy || dz || da ? api3d.transform(dx, dy, dz, da) : false);
    numRow(p.t === 'courbe' ? 'Entrée' : 'Position', [['x', 'X (m)', p.x, 0, scene.w, 0.05, (v) => move(v - cur().x, 0, 0, 0)], ['y', 'Y (m)', p.y, 0, scene.h, 0.05, (v) => move(0, v - cur().y, 0, 0)]]
      .concat(over ? [] : [['z', 'Hauteur (m)', p.z || 0, 0, 4, 0.01, (v) => move(0, 0, v - (cur().z || 0), 0)], ['a', 'Angle (°)', p.a || 0, -360, 360, 1, (v) => move(0, 0, 0, wrapDeg(v - (cur().a || 0)))]]));
    if (p.t === 'conv') {
      // La longueur change par le bout : le début reste en place
      numRow('Taille', [['len', 'Longueur (m)', p.len || 1, 0.5, 20, 0.05, (v) => { const q = cur(), s0 = worldOf(q, -(q.len || 1) / 2, 0); edit(() => { q.len = v; q.x = Math.round((s0[0] + Math.cos((q.a || 0) * D2R) * v / 2) * 1000) / 1000; q.y = Math.round((s0[1] + Math.sin((q.a || 0) * D2R) * v / 2) * 1000) / 1000; }); }]]);
      chipRow2('Bande', [['bande', 'Bande'], ['rouleaux', 'Rouleaux']], p.rol ? 'rouleaux' : 'bande', (v) => edit(() => { p.rol = v === 'rouleaux'; }) && refreshInspector());
    } else if (p.t === 'courbe') {
      chipRow2('Sens', [['gauche', 'À gauche'], ['droite', 'À droite']], (p.sw || 90) < 0 ? 'gauche' : 'droite', (v) => { const q = cur(), s2 = v === 'gauche' ? -1 : 1; if (Math.sign(q.sw || 90) === s2) return; edit(() => { q.sw = -(q.sw || 90); }) && refreshInspector(); });
      numRow('Virage', [['r', 'Rayon (m)', p.r || 1, 0.5, 5, 0.05, (v) => edit(() => { cur().r = v; })], ['sw', 'Angle (°, + à droite)', p.sw || 90, -180, 180, 5, (v) => { if (Math.abs(v) < 5) { edMsg('Angle du virage : au moins 5°.', true); return; } edit(() => { cur().sw = v; }); }]]);
    }
    if (BELTS.has(p.t)) {
      const lv = Math.round((p.z || 0) / LEVEL_M * 100) / 100;
      chipRow2('Étage', [['0', 'Au sol'], ['1', 'Étage 1'], ['2', 'Étage 2'], ['3', 'Étage 3']], String(lv), (v) => move(0, 0, (parseInt(v, 10) || 0) * LEVEL_M - (p.z || 0), 0) && refreshInspector());
    }
    if (p.t === 'lift') {
      chipRow2('Étages', [['2', '2 (sol et étage 1)'], ['3', '3'], ['4', '4']], String(p.floors || 2), (v) => edit(() => { p.floors = parseInt(v, 10) || 2; }) && refreshInspector());
    } else if (p.t === 'div') {
      chipRow2('Sortie', [['gauche', 'À gauche'], ['droite', 'À droite']], p.side === 'gauche' ? 'gauche' : 'droite', (v) => edit(() => { p.side = v; }) && refreshInspector());
    } else if (p.t === 'src') {
      if (p.size === 'mesure') {
        // Chaque cote : la même valeur aux deux bouts = fixe ; sinon chaque caisse est tirée au hasard entre les deux
        const setDim = (k, e, v) => edit(() => { const d = (cur().dims || DIM_DEF).map((x) => x.slice()); d[k][e] = Math.round(v); if (d[k][0] > d[k][1]) d[k][1 - e] = d[k][e]; cur().dims = d; });
        ['Longueur', 'Largeur', 'Hauteur'].forEach((nm, k) => numRow(nm, [0, 1].map((e) => ['dim' + k + e, e ? 'Max (cm)' : 'Min (cm)', (p.dims || DIM_DEF)[k][e], DIM_LIM[k][0], DIM_LIM[k][1], 1, (v) => setDim(k, e, v)])));
      }
      srcControls(ex, p, scene.parts.filter((q) => q.t === 'src').indexOf(p), true);
      chipRow2('Couleurs', [['non', 'Sans'], ['oui', 'Rouge, vert, bleu au hasard']], p.colors ? 'oui' : 'non', (v) => edit(() => { p.colors = v === 'oui'; }) && refreshInspector());
    } else if (p.t === 'sens' && sensTor(p.kind)) {
      // Réglages en données des capteurs tout ou rien (le moteur les lit dans la scène)
      if (p.reach) numRow('Portée', [['reach', 'Portée (cm)', p.reach, 10, 500, 5, (v) => edit(() => { cur().reach = Math.round(v); })]]);
      if (sensBase(p.kind) === 'opt') chipRow2('Matière', [['', 'Toutes'], ['metal', 'Métal'], ['carton', 'Carton']], p.mat || '', (v) => edit(() => { p.mat = v; }) && refreshInspector());
      chipRow2('Couleur', [['', 'Toutes'], ['rouge', 'Rouge'], ['vert', 'Vert'], ['bleu', 'Bleu']], p.col || '', (v) => edit(() => { p.col = v; }) && refreshInspector());
    }
    $('inspNote').textContent = meas && p.kind === 'col' ? 'Donne la couleur de la caisse sous lui : 1 rouge, 2 vert, 3 bleu, 4 sans couleur, 0 sans caisse. Pour des caisses peintes, réglez « Couleurs » sur l\'arrivée.'
      : p.t === 'div' ? 'Sortie ' + p.name + ' : à 1, le bras pivote et la caisse qui arrive part sur le côté (convoyeur ou bac à côté). Pas dans un virage.'
      : p.t === 'door' && p.kind === 'immat' ? 'Entrée ' + p.name + ' : 1 barrière libre, 0 franchie. Franchie, elle coupe la puissance comme l\'arrêt d\'urgence, sans rien à ouvrir. On la franchit et on la libère sur le pupitre.'
      : p.t === 'door' && p.kind === 'verrou' ? 'Entrée ' + p.name + ' : 1 porte fermée, 0 ouverte. Sortie ' + p.name + '_DEV : à 1, le verrou libère la porte ; à 0 ou puissance coupée, il la retient fermée. Ouverte, elle coupe la puissance comme l\'arrêt d\'urgence.'
      : p.t === 'door' ? 'Entrée ' + p.name + ' : 1 porte fermée, 0 ouverte (contact à ouverture). Ouverte, elle coupe la puissance comme l\'arrêt d\'urgence. On l\'ouvre et la referme sur le pupitre.'
      : meas ? (p.kind === 'bal' ? 'Donne le poids de la caisse posée sur la case, en grammes (0 sans caisse)  : carton 1,5 / 3 / 6 kg, métal 4 / 9 / 16 kg pour une petite, moyenne ou grande ; sur mesure, selon son volume.' : 'Lit le code de la caisse sous lui : 1, 2 ou 3 (0 sans caisse). Le code est écrit sur chaque caisse.')
      : p.t === 'lift' && (p.floors || 2) > 2 ? 'Sorties : ' + p.name + '_MONTE et ' + p.name + '_DESCEND (aucune ou les deux : frein serré, il reste sur place), ' + p.name + '_M (bande). Entrées : ' + Array.from({ length: p.floors }, (_, k) => p.name + '_E' + k).join(', ') + ' (à 1 quand il est arrêté à cet étage). 2 s par étage.'
      : p.t === 'lift' ? 'Sorties : ' + p.name + '_MONTE (1 monter, 0 descendre) et ' + p.name + '_M (bande). Entrées : ' + p.name + '_BAS et ' + p.name + '_HAUT. Relie un convoyeur au sol à un convoyeur à l\'étage 1 ; 2 s de course. Choisissez 3 ou 4 étages pour aller plus haut.'
      : p.t === 'src' ? (p.size === 'mesure' ? 'Min et max égaux : cote fixe. Sinon chaque caisse est différente. ' : 'Longueur × largeur × hauteur : petite 30 × 25 × 24 cm, moyenne 50 × 40 × 40, grande 70 × 50 × 58. ') + 'Cellule basse : voit tout ; moyenne : les caisses de plus de 32 cm de haut ; haute : plus de 49 cm.'
      : p.t === 'light' ? 'Sorties : ' + p.name + '_R (rouge), ' + p.name + '_O (orange), ' + p.name + '_V (vert) et ' + p.name + '_S (sonnerie). Elle reste alimentée pendant un arrêt d\'urgence.'
      : p.t === 'deco' ? (p.kind === 'marquage' ? 'Marquage au sol : il peut passer sous les machines. Ne fait rien dans la simulation.' : 'Décor : ne fait rien dans la simulation, mais occupe la case (une caisse qui y arrive tombe).')
      : p.t === 'turn' ? 'Sorties : ' + p.name + '_TOURNE (1 vers la position B, un quart de tour) et ' + p.name + '_M (bande). Entrées : ' + p.name + '_A et ' + p.name + '_B. 1 s pour tourner.'
      : p.t === 'pal' ? 'Reçoit 4 caisses. Entrées : ' + p.name + '_PLEINE et ' + p.name + '_N (nombre de caisses). Sortie : ' + p.name + '_EVAC (évacue la palette, 2 s). Palette pleine : les caisses attendent sur le convoyeur.'
      : p.t === 'tank' ? 'Entrées : ' + p.name + '_NB (au-dessus de 10 %), ' + p.name + '_NH (au-dessus de 90 %), ' + p.name + '_NIV (0 à 27648). Sorties : ' + p.name + '_VE et ' + p.name + '_VS' + (p.prop ? ' (0 à 27648 = fermée à grande ouverte)' : '') + (p.pump ? ', ' + p.name + '_P (pompe)' : '') + '. 1000 litres ; entrée 50 l/s, sortie 35 l/s.'
      : p.t === 'vfd' ? 'Piloté par ' + p.name + '_CMD et ' + p.name + '_CONS ; renvoie ' + p.name + '_ETAT et ' + p.name + '_VIT.'
      : BELTS.has(p.t) && runIo[p.name] && runIo[p.name].drive ? 'Ce moteur est piloté par un variateur.'
      : BELTS.has(p.t) ? 'Les bandes qui portent le même nom de moteur tournent ensemble. Changez le nom pour leur donner un moteur à part.'
      : p.t === 'sens' && p.kind !== 'las' ? (SENS_TYPES[p.kind] ? SENS_TYPES[p.kind].aide + ' ' : '') + 'À 1 quand l\'avant de la caisse l\'atteint, à 0 quand l\'arrière le quitte. Devant un vérin : une demi-caisse après son axe (25 cm pour une moyenne), la caisse est centrée. Hauteur basse : voit toutes les caisses. Moyenne : moyennes et grandes. Haute : grandes seulement.' + (p.mat || p.col ? ' Il ne voit que les caisses de la matière et de la couleur choisies.' : '') : '';
  }
  $('inspName').addEventListener('change', () => {
    const p = scene.parts[sel]; if (!p) return;
    const v = $('inspName').value.trim().toUpperCase();
    if (v === p.name) return;
    renamePart(sel, v, edMsg);
  });
  $('inspNf').addEventListener('change', () => { const p = scene.parts[sel]; if (p && p.t === 'sens') edit(() => { p.nf = $('inspNf').checked; }); else if (p && p.t === 'tank') edit(() => { p.conso = $('inspNf').checked; }); });
  $('inspRot').addEventListener('click', () => rotateSel());
  $('inspDel').addEventListener('click', () => deleteSel());
  $('selCopy').addEventListener('click', () => copySel());
  $('selDup').addEventListener('click', () => { if (copySel()) setTool('paste'); });
  $('selPaste').addEventListener('click', () => { if (clip) setTool('paste'); });
  // Taille du sol : de 4 × 4 à 60 × 40 mètres (limites vérifiées aussi par le cœur).
  for (let n = 4; n <= 60; n++) { const o = mk('option', null, String(n)); o.value = String(n); $('gridW').appendChild(o); }
  for (let n = 4; n <= 40; n++) { const o = mk('option', null, String(n)); o.value = String(n); $('gridH').appendChild(o); }
  function setGridSize() {
    const w = parseInt($('gridW').value, 10), h = parseInt($('gridH').value, 10);
    if (!(w >= 4 && w <= 60 && h >= 4 && h <= 40)) return;
    const out = scene.parts.filter((p) => POSED(p) && (p.x > w || p.y > h)).length;
    if (out) { edMsg(out + (out > 1 ? ' pièces dépasseraient' : ' pièce dépasserait') + ' de cette taille : déplacez-les ou effacez-les d\'abord.', true); $('gridW').value = fnum(scene.w); $('gridH').value = fnum(scene.h); return; }
    if (edit(() => { scene.w = w; scene.h = h; sel = -1; multi = []; })) { edMsg('Sol de ' + w + ' × ' + h + ' m.', false); cam.zoom = 1; cam.px = 0; cam.py = 0; layout(); }
  }
  $('gridW').addEventListener('change', setGridSize);
  $('gridH').addEventListener('change', setGridSize);
  $('addBtn').addEventListener('click', () => edit(() => scene.parts.push({ t: 'btn', color: 'vert', name: freeName('BP') })));
  $('addLamp').addEventListener('click', () => edit(() => scene.parts.push({ t: 'lamp', color: 'jaune', name: freeName('H') })));
  $('addPot').addEventListener('click', () => edit(() => scene.parts.push({ t: 'pot', name: freeName('POT') })));
  $('addDisp').addEventListener('click', () => edit(() => scene.parts.push({ t: 'disp', name: freeName('AFF') })));
  $('addAru').addEventListener('click', () => {
    if (scene.parts.filter((q) => q.t === 'aru').length >= 4) { edMsg("Quatre arrêts d'urgence au maximum.", true); return; }
    edit(() => scene.parts.push({ t: 'aru', name: freeName('ARU') }));
  });

  // Boutons à confirmer en deux temps (pas de fenêtre de confirmation).
  function twoStep(btn, label, confirmLabel, action) {
    let armed = false, timer = 0;
    const disarm = () => { armed = false; btn.textContent = label; };
    btn.addEventListener('click', () => {
      if (!armed) { armed = true; btn.textContent = confirmLabel; clearTimeout(timer); timer = setTimeout(disarm, 4000); return; }
      clearTimeout(timer); disarm(); action();
    });
    return disarm;
  }
  function setScene(text) {
    const [uok, up] = upgradeScene(text);
    if (!uok) { sync(); return up; }
    const [ok, msg] = send(X.load_scene, up);
    if (!ok) { sync(); return msg; }
    scene = fromText(up); sel = -1; multi = []; phase = {};
    return sync();
  }
  function replaceScene(text) {
    const before = started ? toText(scene) : null;
    const e = setScene(text);
    if (!e && before != null && toText(scene) !== before) pushUndo({ s: before });
    return e;
  }
  // Annuler / Rétablir : on revient au texte de scène précédent (le programme n'est pas touché).
  function stepHistory(from, to, word) {
    if (!from.length) return;
    const t = from.pop(), cur = t.p != null ? snapAll(toText(scene)) : { s: toText(scene) };
    if (t.p != null) { src.value = t.p; try { lad = cleanLad(JSON.parse(t.l)); graf = cleanGraf(JSON.parse(t.g)); } catch (x) { /* schémas laissés tels quels */ } saveLad(); saveGraf(); grafReset(); }
    if (t.w) { try { watch = cleanWatch(JSON.parse(t.w)); saveWatch(); renderWatch(); } catch (x) { /* tables laissées telles quelles */ } }
    const e = setScene(t.s);
    if (e) { setScene(cur.s); edMsg(e, true); } else { to.push(cur); edMsg(word, false); }
    if (t.p != null && mode === 'sim' && progOk && wantRun) X.set_run(1);
    undoBtns();
  }
  $('bUndo').addEventListener('click', () => stepHistory(undo, redo, 'Modification annulée.'));
  $('bRedo').addEventListener('click', () => stepHistory(redo, undo, 'Modification rétablie.'));
  undoBtns();
  twoStep($('clearAll'), 'Tout effacer', 'Confirmer : tout effacer', () => {
    edit(() => { scene.parts = scene.parts.filter((p) => !POSED(p)); sel = -1; });
  });
  $('applyText').addEventListener('click', () => {
    // Texte refusé : il reste dans le champ pour être corrigé, et le message s'affiche juste dessous
    const typed = $('sceneText').value, e = replaceScene(typed), m = $('textMsg');
    if (e) $('sceneText').value = typed;
    m.textContent = e ? e + (/[.!?]$/.test(e) ? '' : '.') + ' Rien n\'a changé : corrigez le texte, puis appliquez-le de nouveau.' : 'Scène chargée depuis le texte.';
    m.className = 'msg' + (e ? ' err' : '');
    m.scrollIntoView({ block: 'nearest' });
  });
  const mSel = $('model');
  MODELS.forEach(([id, label]) => { const o = mk('option', null, label); o.value = id; mSel.appendChild(o); });
  const disarmModel = twoStep($('loadModel'), 'Charger', 'Confirmer le remplacement', () => {
    const m = MODELS.find((x) => x[0] === mSel.value) || MODELS[0];
    if (exo) quitExo('Un modèle a été chargé : exercice arrêté.');
    if (lecon) quitLecon('Un modèle a été chargé : la leçon est arrêtée.');
    src.value = progFile(m[3]);
    const e = replaceScene(sceneFile(m[2]));
    if (mode === 'sim') { X.reset(); if (progOk && wantRun) X.set_run(1); }
    $('modelMsg').textContent = e || 'Modèle chargé : ' + m[1] + '.';
  });
  mSel.addEventListener('change', disarmModel);

