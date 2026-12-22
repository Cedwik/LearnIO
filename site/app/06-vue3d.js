  // ---------- Vue 3D ----------
  // Chargée seulement quand on la demande (three.js est copié dans docs/vendor/three). Elle lit l'état du cœur, sans rien modifier.
  const api3d = { get scene() { return scene; }, get IO() { return IO; }, state, ST, ver: VERSION, sceneKey: () => toText(scene),
    // Avancée de la bande d'une case, en cases (0 à 1), la même que la vue 2D : elle suit le moteur ou le variateur.
    beltPhase: (x, y) => { const r = runOf[y * scene.w + x]; return r >= 0 ? (phase[r] || 0) : 0; },
    // Virage : +1 ou -1 (côté d'où arrivent les caisses), 0 pour une case droite. Même règle que le cœur.
    curve: (x, y) => curveAt[y * scene.w + x] || 0,
    grid: () => showGrid,
    // Modifier en 3D : la vue 3D vise une case, le site applique l'outil avec les mêmes règles qu'en 2D.
    editing: () => mode === 'edit', tool: () => tool, paints: () => paints(), preview: (c) => preview(c), selected: () => selection(),
    tap: (c, dragging, from) => { applyTool(c, dragging, from); return true; },
    // Glisser avec « Sélection » : la sélection si la case en fait partie, sinon la pièce de la case (elle devient la sélection).
    grabAt: (c) => {
      const cur = selection();
      if (cur.some((i) => scene.parts[i].x === c.x && scene.parts[i].y === c.y)) return withRiders(cur);
      const g = c.y * scene.w + c.x, i = grid[g] >= 0 ? grid[g] : [stopAt[g], vfdAt[g], markAt[g]].concat(sensAt[g]).find((k) => k >= 0);
      if (i == null || i < 0) return null;
      setSelection([i]); return withRiders([i]);
    },
    movePlan: (list, dx, dy) => { const pl = movePlan(list, dx, dy); return { ok: pl.ok, cells: pl.specs.map((sp) => [sp.x, sp.y]) }; },
    move: (list, dx, dy) => doMove(list, dx, dy),
    // Fiche d'une pièce touchée en 3D : ses signaux et leur valeur en ce moment.
    describe: (i) => {
      const p = scene.parts[i];
      if (!p || p.x == null) return null;
      const st = state(), rows = [];
      IO.forEach((d, k) => {
        if (d.part !== i) return;
        const v = st[ST.IO + k];
        rows.push({ name: d.name, dir: d.input ? 'entrée' : 'sortie', val: d.int ? String(Math.round(v)) : (v > 0.5 ? '1' : '0'), on: !d.int && v > 0.5, txt: KIND_TXT[d.kind] || '' });
      });
      const nm = p.name || (rows[0] && p.t !== 'conv' ? rows[0].name.replace(/_.*$/, '') : '');
      return { title: (TYPE_TXT[p.t] || 'Pièce') + (nm ? ' ' + nm : ''), where: 'Case ' + (p.x + 1) + ', ' + (p.y + 1) + (lvlOf(p) ? ', étage ' + lvlOf(p) : ''), rows,
        none: p.t === 'conv' ? 'Pas de signal : cette case est entraînée par le moteur du début du tronçon.' : 'Pas de signal pour l\'automate.' };
    } };
  function size3d() { if (v3dOn) $('scene3d').style.height = Math.max(300, Math.round(view.cssH || 0)) + 'px'; }
  async function set3d(on) {
    if (v3dBusy || on === v3dOn) return;
    const b = $('v3d');
    if (!on) {
      v3dOn = false; if (v3d) v3d.stop();
      $('scene3d').hidden = true; cv.hidden = false;
      for (const id of ['zOut', 'zIn', 'rotL', 'rotR']) $(id).hidden = false;
      $('viewHint').textContent = HINT_2D; b.setAttribute('aria-pressed', 'false'); b.textContent = 'Vue 3D';
      layout(); return;
    }
    v3dBusy = true; b.textContent = 'Chargement…'; b.disabled = true;
    try {
      if (!v3d) v3d = await import('./vue3d.js?v=' + encodeURIComponent(VERSION));
      v3dOn = true; cv.hidden = true; $('scene3d').hidden = false; size3d();
      await v3d.start(api3d, $('scene3d'));
      for (const id of ['zOut', 'zIn', 'rotL', 'rotR']) $(id).hidden = true;
      $('viewHint').textContent = mode === 'edit' ? HINT_3D_EDIT : HINT_3D;
      b.setAttribute('aria-pressed', 'true'); b.textContent = 'Vue 2D';
    } catch (e) {
      v3dOn = false; $('scene3d').hidden = true; cv.hidden = false;
      $('viewInfo').textContent = 'La vue 3D n\'a pas pu s\'ouvrir : ' + (e && e.message ? String(e.message).slice(0, 160) : 'erreur inconnue');
      b.textContent = 'Vue 3D';
    } finally { v3dBusy = false; b.disabled = false; }
  }
  const HINT_2D = $('viewHint').textContent;
  // Grille des cases : affichée ou non, en 2D comme en 3D (réglage gardé)
  let showGrid = store.get('learnio.grille') !== '0';
  const gridBtn = () => { $('vGrid').setAttribute('aria-pressed', String(showGrid)); $('vGrid').textContent = showGrid ? 'Grille : oui' : 'Grille : non'; };
  gridBtn();
  $('vGrid').addEventListener('click', () => { showGrid = !showGrid; store.set('learnio.grille', showGrid ? '1' : '0'); gridBtn(); });
  const HINT_3D = 'Vue 3D : un doigt pour tourner autour, deux doigts pour zoomer et déplacer. Touchez une pièce pour voir ses signaux.';
  const HINT_3D_EDIT = 'Édition en 3D : clic gauche ou un doigt pour l\'outil choisi ; avec « Sélection », glissez une pièce pour la déplacer. Clic droit ou deux doigts : tourner la vue ; molette ou pincer : zoomer.';
  $('v3d').addEventListener('click', () => set3d(!v3dOn));
  cv.addEventListener('wheel', (ev) => { ev.preventDefault(); const l = local(ev); zoomAt(l[0], l[1], cam.zoom * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });

  const pts = new Map();
  let g = null; // geste en cours
  const one = (p, moved) => ({ kind: 'one', x0: p[0], y0: p[1], px0: cam.px, py0: cam.py, moved, fresh: !moved, painting: false, cell: null, last: null });
  function two() {
    const [a, b] = [...pts.values()];
    return { kind: 'two', d0: Math.max(10, Math.hypot(b[0] - a[0], b[1] - a[1])), a0: Math.atan2(b[1] - a[1], b[0] - a[0]),
      mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, zoom0: cam.zoom, px0: cam.px, py0: cam.py, ang0: cam.ang };
  }
  const paints = () => mode === 'edit' && (tool === 'conv' || tool === 'erase');
  cv.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    try { cv.setPointerCapture(ev.pointerId); } catch (x) { /* sans capture */ }
    pts.set(ev.pointerId, local(ev));
    if (pts.size === 1) {
      g = one(local(ev), false);
      // Clic droit ou molette enfoncée : déplacer la vue, quel que soit l'outil.
      if (ev.pointerType === 'mouse' && ev.button !== 0) { g.pan = true; return; }
      if (mode === 'edit') {
        g.cell = cellAt(ev);
        if (tool === 'sel') { // Sélection : glisser une pièce la déplace, glisser sur le sol trace un cadre
          const c = g.cell, cur = selection();
          if (!c) g.pan = true;
          else if (cur.some((i) => scene.parts[i].x === c.x && scene.parts[i].y === c.y)) g.grab = { from: c, list: withRiders(cur) };
          else if (scene.parts.some((p) => p.x === c.x && p.y === c.y)) g.grab = { from: c, list: null };
          else rectSel = { a: c, b: null };
        }
        if (places() && ev.pointerType !== 'mouse') setGhost(g.cell); // au doigt : l'aperçu apparaît sous le doigt
        // À la souris, l'outil agit tout de suite. Au doigt, on attend de savoir si c'est un toucher ou un geste à deux doigts.
        if (ev.pointerType === 'mouse' && tool !== 'sel' && tool !== 'move' && g.cell) { applyTool(g.cell, false, null); g.painting = true; g.last = g.cell; }
      }
    } else if (pts.size === 2) { g = two(); moveDrag = null; rectSel = null; if (ev.pointerType !== 'mouse') setGhost(null); }
  });
  // À la souris : l'aperçu suit le pointeur, sans cliquer.
  cv.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' && !pts.size) setGhost(places() ? cellAt(ev) : null); });
  cv.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') setGhost(null); });
  cv.addEventListener('pointermove', (ev) => {
    if (!pts.has(ev.pointerId) || !g) return;
    const p = local(ev); pts.set(ev.pointerId, p);
    if (g.kind === 'two' && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const nz = Math.min(5, Math.max(1, g.zoom0 * d / g.d0)), k = nz / g.zoom0;
      cam.zoom = nz; cam.px = mx - (g.mx - g.px0) * k; cam.py = my - (g.my - g.py0) * k; clampCam();
      let da = ang - g.a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      if (cam.flat) { if (Math.abs(da) > 0.55) { rotateView(da > 0 ? 1 : -1); g = two(); } } // à plat : un quart de tour par torsion des doigts
      else { cam.ang = g.ang0 + da; fitView(); viewInfo(); } // penchée : on tourne en continu
    } else if (g.kind === 'one') {
      const dx = p[0] - g.x0, dy = p[1] - g.y0;
      if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
      if (g.pan) { if (g.moved) { cam.px = g.px0 + dx; cam.py = g.py0 + dy; clampCam(); } return; }
      if (mode === 'edit' && tool === 'sel' && g.fresh && g.moved) {
        const c = cellAt(ev);
        if (g.grab) {
          if (!g.grab.list) { // on attrape une pièce non sélectionnée : la pièce au sol de préférence
            const here = scene.parts.map((q, i) => i).filter((i) => scene.parts[i].x === g.grab.from.x && scene.parts[i].y === g.grab.from.y);
            const f = here.find((i) => !OVER.has(scene.parts[i].t));
            setSelection([f != null ? f : here[0]]); g.grab.list = withRiders(selection());
          }
          if (c) { const ddx = c.x - g.grab.from.x, ddy = c.y - g.grab.from.y; moveDrag = { list: g.grab.list, dx: ddx, dy: ddy, plan: movePlan(g.grab.list, ddx, ddy) }; }
        } else if (rectSel && c) rectSel.b = c;
        return;
      }
      if (places() && !paints() && g.fresh && pts.size === 1) { // au doigt : glisser déplace l'aperçu, lâcher pose la pièce
        const c = cellAt(ev); if (c) { g.cell = c; setGhost(c); }
      } else if (paints()) {
        if (!g.painting && g.moved && g.cell) { applyTool(g.cell, false, null); g.painting = true; g.last = g.cell; }
        if (g.painting) { const c = cellAt(ev); if (c && !(g.last && c.x === g.last.x && c.y === g.last.y)) { applyTool(c, true, g.last); g.last = c; } }
      } else if (g.moved && mode === 'sim' && !cam.flat && g.fresh) { orbit(p[0] - (g.lx == null ? g.x0 : g.lx), p[1] - (g.ly == null ? g.y0 : g.ly)); g.lx = p[0]; g.ly = p[1]; } // un doigt : tourner autour
      else if (g.moved && (mode === 'sim' || tool === 'move' || (tool === 'sel' && !g.fresh))) { cam.px = g.px0 + dx; cam.py = g.py0 + dy; clampCam(); }
    }
  });
  function release(ev) {
    if (!pts.has(ev.pointerId)) return;
    pts.delete(ev.pointerId);
    if (!g) return;
    if (g.kind === 'one' && mode === 'edit' && tool === 'sel' && g.fresh && !g.pan) {
      if (ev.type === 'pointerup') {
        if (moveDrag && (moveDrag.dx || moveDrag.dy)) doMove(moveDrag.list, moveDrag.dx, moveDrag.dy);
        else if (g.grab && !g.moved) applyTool(g.cell, false, null); // toucher : choisir la pièce (plusieurs sur la case : chacune son tour)
        else if (rectSel && rectSel.b && g.moved) selectRect(rectSel.a, rectSel.b);
        else if (rectSel && !g.moved) { setSelection([]); edMsg(''); }
      }
      moveDrag = null; rectSel = null;
      if (pts.size === 0) g = null; else if (pts.size === 1) g = one([...pts.values()][0], true);
      return;
    }
    // Un simple toucher (sans glisser) : l'outil agit sur la case.
    const dragPlace = places() && !paints() && g.fresh && ev.pointerType !== 'mouse';
    if (g.kind === 'one' && !g.pan && ev.type === 'pointerup' && mode === 'edit' && (!g.moved || dragPlace) && !g.painting && g.cell) applyTool(g.cell, false, null);
    if (ev.pointerType !== 'mouse') setGhost(null); else if (places() && ev.type === 'pointerup') setGhost(cellAt(ev));
    if (pts.size === 0) g = null;
    else if (pts.size === 1) g = one([...pts.values()][0], true);
  }
  cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release);
  cv.addEventListener('contextmenu', (ev) => ev.preventDefault()); // le clic droit sert à déplacer la vue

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
    row('Cadence', EVERY, String(p.every || 1000), 'every');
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
    $('inspRot').hidden = !list.some((i) => scene.parts[i].d);
    for (const id of ['inspNameRow', 'inspKindRow', 'inspLvlRow', 'inspNfRow']) $(id).hidden = true;
    $('inspNote').textContent = ''; $('inspExtra').textContent = '';
    if (!list.length) { $('inspType').textContent = 'Presse-papiers : ' + clip.length + (clip.length > 1 ? ' pièces' : ' pièce'); return; }
    if (!p) { $('inspType').textContent = list.length + ' pièces sélectionnées'; $('inspNote').textContent = 'Glissez-les pour les déplacer ensemble. Suppr efface, Ctrl+C copie, Ctrl+D duplique.'; return; }
    const g = p.y * scene.w + p.x;
    let type = TYPE_TXT[p.t] || '';
    const meas = p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code' || p.kind === 'col');
    if (p.t === 'sens') type = p.kind === 'bal' ? 'Balance' : p.kind === 'col' ? 'Capteur de couleur' : p.kind === 'code' ? 'Lecteur de code' : type + (p.kind === 'ind' ? ' inductif' : p.kind === 'las' ? ' laser' : ' optique');
    $('inspType').textContent = type + (p.name ? ' ' + p.name : '') + (p.d ? ' · ' + DLBL[p.d] : '');
    const named = (p.t === 'conv' && !!(scene.parts[headOf[g]] || {}).name) || p.t === 'push' || p.t === 'sens' || p.t === 'stop' || p.t === 'vfd' || p.t === 'tank' || p.t === 'lift' || p.t === 'turn' || p.t === 'pal' || p.t === 'light' || p.t === 'door' || p.t === 'div' || (p.t === 'src' && !!p.name);
    $('inspNameRow').hidden = !named;
    if (named) {
      $('inspName').value = p.t === 'conv' ? (scene.parts[headOf[g]] || {}).name || '' : p.name;
      $('inspNameRow').firstChild.textContent = p.t === 'conv' ? 'Nom du moteur (tout le tronçon)' : 'Nom dans le programme';
    }
    const opts = p.t === 'src' ? [['carton', 'Carton'], ['metal', 'Métal'], ['mix', 'Mélange']]
      : p.t === 'sens' && !meas ? [['opt', 'Optique'], ['ind', 'Inductif (métal)'], ['las', 'Laser (distance)']]
      : p.t === 'vfd' ? [['500', 'Rampe 0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['5000', '5 s']]
      : p.t === 'tank' ? [['tor', 'Tout ou rien'], ['prop', 'Proportionnelles']]
      : p.t === 'deco' ? [['barriere', 'Barrière'], ['rayonnage', 'Rayonnage'], ['armoire', 'Armoire'], ['cone', 'Cône'], ['marquage', 'Marquage au sol']] : [];
    $('inspKindRow').hidden = !opts.length;
    $('inspKindLbl').textContent = p.t === 'vfd' ? 'Rampe' : p.t === 'src' ? 'Caisses' : p.t === 'tank' ? 'Vannes' : 'Type';
    if (opts.length) chips($('inspKind'), opts, p.t === 'vfd' ? String(p.ramp || 2000) : p.t === 'tank' ? (p.prop ? 'prop' : 'tor') : p.kind, (v) => edit(() => {
      if (p.t === 'vfd') p.ramp = parseInt(v, 10) || 2000; else if (p.t === 'tank') p.prop = v === 'prop';
      else if (p.t === 'deco') { p.kind = v; decoKind = v; } // le cœur refuse si la case est déjà prise
      else { p.kind = v; if (p.t === 'sens' && v === 'las') { p.lvl = 'bas'; p.nf = false; } }
    }) && refreshInspector());
    const lo = p.t === 'src' ? [['petit', 'Petites'], ['moyen', 'Moyennes'], ['grand', 'Grandes'], ['varie', 'Variées']]
      : p.t === 'sens' && p.kind !== 'las' && !meas ? [['bas', 'Basse'], ['milieu', 'Moyenne'], ['haut', 'Haute']]
      : p.t === 'tank' ? [['grav', 'Par gravité'], ['pompe', 'Avec pompe']] : [];
    $('inspLvlRow').hidden = !lo.length;
    $('inspLvlLbl').textContent = p.t === 'src' ? 'Taille' : p.t === 'tank' ? 'Vidange' : 'Hauteur';
    if (lo.length) chips($('inspLvl'), lo, p.t === 'src' ? (p.size || 'moyen') : p.t === 'tank' ? (p.pump ? 'pompe' : 'grav') : (p.lvl || 'bas'), (v) => edit(() => { if (p.t === 'src') p.size = v; else if (p.t === 'tank') p.pump = v === 'pompe'; else p.lvl = v; }) && refreshInspector());
    $('inspNfRow').hidden = !((p.t === 'sens' && p.kind !== 'las' && !meas) || p.t === 'tank');
    $('inspNfRow').querySelector('label').lastChild.textContent = p.t === 'tank' ? 'Consommation variable : le débit de sortie change tout seul' : 'Contact inversé (NF) : à 1 quand il ne voit rien';
    $('inspNf').checked = p.t === 'tank' ? !!p.conso : !!p.nf;
    // Réglages propres à certaines pièces
    const ex = $('inspExtra');
    const chipRow2 = (label, opts2, cur, pick) => { const r = mk('div', 'row'), c = mk('div', 'chips'); r.append(mk('span', 'lbl', label), c); chips(c, opts2, cur, pick); ex.appendChild(r); return r; };
    if (p.t === 'conv') {
      chipRow2('Bande', [['bande', 'Bande'], ['rouleaux', 'Rouleaux']], p.rol ? 'rouleaux' : 'bande', (v) => edit(() => { p.rol = v === 'rouleaux'; }) && refreshInspector());
      chipRow2('Hauteur', [['0', 'Au sol'], ['1', 'Étage 1'], ['2', 'Étage 2'], ['3', 'Étage 3']], String(lvlOf(p)), (v) => edit(() => { p.up = parseInt(v, 10) || 0; }) && refreshInspector());
    } else if (p.t === 'lift') {
      chipRow2('Étages', [['2', '2 (sol et étage 1)'], ['3', '3'], ['4', '4']], String(p.floors || 2), (v) => edit(() => { p.floors = parseInt(v, 10) || 2; }) && refreshInspector());
    } else if (p.t === 'div') {
      chipRow2('Sortie', [['gauche', 'À gauche'], ['droite', 'À droite']], p.side === 'gauche' ? 'gauche' : 'droite', (v) => edit(() => { p.side = v; }) && refreshInspector());
    } else if (p.t === 'src') {
      srcControls(ex, p, scene.parts.filter((q) => q.t === 'src').indexOf(p), true);
      chipRow2('Couleurs', [['non', 'Sans'], ['oui', 'Rouge, vert, bleu au hasard']], p.colors ? 'oui' : 'non', (v) => edit(() => { p.colors = v === 'oui'; }) && refreshInspector());
    }
    $('inspNote').textContent = meas && p.kind === 'col' ? 'Donne la couleur de la caisse sous lui : 1 rouge, 2 vert, 3 bleu, 4 sans couleur, 0 sans caisse. Pour des caisses peintes, réglez « Couleurs » sur l\'arrivée.'
      : p.t === 'div' ? 'Sortie ' + p.name + ' : à 1, le bras pivote et la caisse qui arrive part sur le côté (convoyeur ou bac à côté). Pas dans un virage.'
      : p.t === 'door' ? 'Entrée ' + p.name + ' : 1 porte fermée, 0 ouverte (contact à ouverture). Ouverte, elle coupe la puissance comme l\'arrêt d\'urgence. On l\'ouvre et la referme sur le pupitre.'
      : meas ? (p.kind === 'bal' ? 'Donne le poids de la caisse posée sur la case, en grammes (0 sans caisse) : carton 1,5 / 3 / 6 kg, métal 4 / 9 / 16 kg selon la taille.' : 'Lit le code de la caisse sous lui : 1, 2 ou 3 (0 sans caisse). Le code est écrit sur chaque caisse.')
      : p.t === 'lift' && (p.floors || 2) > 2 ? 'Sorties : ' + p.name + '_MONTE et ' + p.name + '_DESCEND (aucune ou les deux : frein serré, il reste sur place), ' + p.name + '_M (bande). Entrées : ' + Array.from({ length: p.floors }, (_, k) => p.name + '_E' + k).join(', ') + ' (à 1 quand il est arrêté à cet étage). 2 s par étage.'
      : p.t === 'lift' ? 'Sorties : ' + p.name + '_MONTE (1 monter, 0 descendre) et ' + p.name + '_M (bande). Entrées : ' + p.name + '_BAS et ' + p.name + '_HAUT. Relie un convoyeur au sol à un convoyeur à l\'étage 1 ; 2 s de course. Choisissez 3 ou 4 étages pour aller plus haut.'
      : p.t === 'light' ? 'Sorties : ' + p.name + '_R (rouge), ' + p.name + '_O (orange), ' + p.name + '_V (vert) et ' + p.name + '_S (sonnerie). Elle reste alimentée pendant un arrêt d\'urgence.'
      : p.t === 'deco' ? (p.kind === 'marquage' ? 'Marquage au sol : il peut passer sous les machines. Ne fait rien dans la simulation.' : 'Décor : ne fait rien dans la simulation, mais occupe la case (une caisse qui y arrive tombe).')
      : p.t === 'turn' ? 'Sorties : ' + p.name + '_TOURNE (1 vers la position B, un quart de tour) et ' + p.name + '_M (bande). Entrées : ' + p.name + '_A et ' + p.name + '_B. 1 s pour tourner.'
      : p.t === 'pal' ? 'Reçoit 4 caisses. Entrées : ' + p.name + '_PLEINE et ' + p.name + '_N (nombre de caisses). Sortie : ' + p.name + '_EVAC (évacue la palette, 2 s). Palette pleine : les caisses attendent sur le convoyeur.'
      : p.t === 'tank' ? 'Entrées : ' + p.name + '_NB (au-dessus de 10 %), ' + p.name + '_NH (au-dessus de 90 %), ' + p.name + '_NIV (0 à 27648). Sorties : ' + p.name + '_VE et ' + p.name + '_VS' + (p.prop ? ' (0 à 27648 = fermée à grande ouverte)' : '') + (p.pump ? ', ' + p.name + '_P (pompe)' : '') + '. 1000 litres ; entrée 50 l/s, sortie 35 l/s.'
      : p.t === 'vfd' ? 'Piloté par ' + p.name + '_CMD et ' + p.name + '_CONS ; renvoie ' + p.name + '_ETAT et ' + p.name + '_VIT.'
      : p.t === 'conv' && !named ? 'Ce tronçon est piloté par un variateur.'
      : p.t === 'sens' && p.kind !== 'las' ? 'Basse : voit toutes les caisses. Moyenne : moyennes et grandes. Haute : grandes seulement.' : '';
  }
  $('inspName').addEventListener('change', () => {
    const p = scene.parts[sel]; if (!p) return;
    const v = $('inspName').value.trim().toUpperCase();
    const target = p.t === 'conv' ? scene.parts[headOf[p.y * scene.w + p.x]] : p;
    if (!target || v === target.name) return;
    renamePart(scene.parts.indexOf(target), v, edMsg);
  });
  $('inspNf').addEventListener('change', () => { const p = scene.parts[sel]; if (p && p.t === 'sens') edit(() => { p.nf = $('inspNf').checked; }); else if (p && p.t === 'tank') edit(() => { p.conso = $('inspNf').checked; }); });
  $('inspRot').addEventListener('click', () => rotateSel());
  $('inspDel').addEventListener('click', () => deleteSel());
  $('selCopy').addEventListener('click', () => copySel());
  $('selDup').addEventListener('click', () => { if (copySel()) setTool('paste'); });
  $('selPaste').addEventListener('click', () => { if (clip) setTool('paste'); });
  // Taille de l'usine : de 4 × 4 à 24 × 16 cases (limites vérifiées aussi par le cœur).
  for (let n = 4; n <= 24; n++) { const o = mk('option', null, String(n)); o.value = String(n); $('gridW').appendChild(o); }
  for (let n = 4; n <= 16; n++) { const o = mk('option', null, String(n)); o.value = String(n); $('gridH').appendChild(o); }
  function setGridSize() {
    const w = parseInt($('gridW').value, 10), h = parseInt($('gridH').value, 10);
    if (!(w >= 4 && w <= 24 && h >= 4 && h <= 16)) return;
    const out = scene.parts.filter((p) => p.x != null && (p.x >= w || p.y >= h)).length;
    if (out) { edMsg(out + (out > 1 ? ' pièces dépasseraient' : ' pièce dépasserait') + ' de cette taille : déplacez-les ou effacez-les d\'abord.', true); $('gridW').value = String(scene.w); $('gridH').value = String(scene.h); return; }
    if (edit(() => { scene.w = w; scene.h = h; sel = -1; multi = []; })) { edMsg('Usine de ' + w + ' × ' + h + ' cases.', false); cam.zoom = 1; cam.px = 0; cam.py = 0; layout(); }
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
    const [ok, msg] = send(X.load_scene, text);
    if (!ok) { sync(); return msg; }
    scene = fromText(text); sel = -1; multi = []; phase = [];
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
    if (t.p != null) { src.value = t.p; try { lad = cleanLad(JSON.parse(t.l)); graf = cleanGraf(JSON.parse(t.g)); } catch (x) { /* schémas laissés tels quels */ } saveLad(); saveGraf(); }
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
    edit(() => { scene.parts = scene.parts.filter((p) => p.x == null); sel = -1; });
  });
  $('applyText').addEventListener('click', () => {
    const e = replaceScene($('sceneText').value);
    edMsg(e || 'Scène chargée depuis le texte.', !!e);
  });
  const mSel = $('model');
  MODELS.forEach(([id, label]) => { const o = mk('option', null, label); o.value = id; mSel.appendChild(o); });
  const disarmModel = twoStep($('loadModel'), 'Charger', 'Confirmer le remplacement', () => {
    const m = MODELS.find((x) => x[0] === mSel.value) || MODELS[0];
    if (exo) quitExo('Un modèle a été chargé : exercice arrêté.');
    src.value = progFile(m[3]);
    const e = replaceScene(sceneFile(m[2]));
    if (mode === 'sim') { X.reset(); if (progOk && wantRun) X.set_run(1); }
    $('modelMsg').textContent = e || 'Modèle chargé : ' + m[1] + '.';
  });
  mSel.addEventListener('change', disarmModel);

