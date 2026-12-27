  // ---------- Éditeur (placement libre, comme en CAO) ----------
  const TOOLS = [['sel', 'Sélection', '#9aa4b2'], ['move', 'Déplacer la vue', '#e6e9ed'], ['conv', 'Convoyeur', '#465160'], ['courbe', 'Convoyeur courbe', '#5f6873'], ['src', 'Arrivée de caisses', '#3a4c63'], ['bin', 'Bac', '#2b3a48'],
    ['push', 'Vérin', '#66727f'], ['opt', 'Capteur optique', '#4ccb7f'], ['ind', 'Capteur inductif', '#5aa9ff'], ['las', 'Capteur laser', '#ff6b5e'], ['stop', 'Butée', '#f2b53a'], ['vfd', 'Variateur', '#d9a43a'], ['tank', 'Citerne', '#5aa9ff'],
    ['lift', 'Ascenseur', '#8f9aa7'], ['turn', 'Table tournante', '#7d8793'], ['pal', 'Palettiseur', '#b88a4a'], ['bal', 'Balance', '#c3cad4'], ['code', 'Lecteur de code', '#ff6b5e'], ['col', 'Capteur de couleur', '#d64541'], ['div', 'Aiguillage', '#f2b53a'], ['door', 'Porte de sécurité', '#f2c200'], ['immat', 'Barrière immatérielle', '#ff6b5e'],
    ['light', 'Colonne lumineuse', '#4ccb7f'], ['deco', 'Décor', '#f2c200'], ['erase', 'Gomme', '#ff6b5e']]
    .concat(Object.keys(SENS_TYPES).map((k) => [k, SENS_TYPES[k].nom, SENS_TYPES[k].couleur])); // genres de capteurs en données
  let tool = 'sel', toolAng = 0, decoKind = 'barriere';
  // Liste des composants à gauche de l'usine (mode Édition), rangée par familles ; une ligne sur deux un peu plus claire.
  const GROUPS = [['Outils', ['sel', 'move', 'erase']], ['Convoyeurs', ['conv', 'courbe', 'src', 'bin', 'div', 'lift', 'turn', 'pal']],
    ['Capteurs', ['opt'].concat(Object.keys(SENS_TYPES), ['ind', 'las', 'bal', 'code', 'col'])], ['Actionneurs', ['push', 'stop', 'vfd', 'light']], ['Sécurité', ['door', 'immat']], ['Autres', ['tank', 'deco']]];
  const TOOL_BY = {}; TOOLS.forEach((t) => { TOOL_BY[t[0]] = t; });
  GROUPS.forEach(([title, ids]) => {
    $('tools').appendChild(mk('h3', null, title));
    ids.forEach((id, k) => {
      const [, label, color] = TOOL_BY[id], b = mk('button', k % 2 ? 'alt' : null), sw = mk('i'); sw.style.background = color;
      b.append(sw, mk('span', null, label)); b.dataset.tool = id; b.setAttribute('aria-pressed', id === tool);
      b.addEventListener('click', () => setTool(id));
      $('tools').appendChild(b);
    });
  });
  const HINTS = { move: 'Un doigt déplace la vue. Deux doigts : zoomer et tourner.', sel: 'Pour ajouter une pièce, glissez-la depuis le catalogue jusque dans l\'usine (ou touchez-la, puis touchez l\'usine). Touchez une pièce pour la régler, glissez-la pour la déplacer (elle emmène ses capteurs). Glissez sur le sol pour sélectionner une zone. Deux doigts ou clic droit : déplacer la vue. Clavier : flèches, R (tourner), Suppr, Ctrl+C, Ctrl+V, Ctrl+D.',
    conv: 'Glissez du début à la fin du convoyeur : il prend la longueur tracée. Partez du bout d\'un convoyeur pour continuer la ligne (même moteur). Un simple toucher pose un convoyeur de 1 m (dans le prolongement, près du bout d\'un autre).',
    courbe: 'Touchez le bout d\'un convoyeur pour y accrocher une courbe de 90° (rayon 1 m) : touchez un peu à droite ou à gauche du bout pour le sens du virage. Elle peut partir de la sortie ou arriver à l\'entrée. Rayon, angle et sens se règlent dans la fiche.',
    deco: 'Barrière, rayonnage, armoire, cône ou marquage au sol : choisissez dans le réglage de la pièce posée. Le marquage peut passer sous les machines.', erase: 'Touchez les pièces à retirer. Deux doigts : déplacer la vue.' };
  function toolHint() { $('toolHint').textContent = HINTS[tool] || 'Un aperçu montre la pièce avant de la poser : vert, c\'est possible ; rouge, non. Au doigt, glissez puis lâchez pour poser. Touche R ou bouton « Angle » : tourner la pièce.'; }
  toolHint();
  const setAng = (a) => { toolAng = wrapDeg(a); $('rotLbl').textContent = fnum(toolAng) + '°'; };
  setAng(0);
  $('bRot').addEventListener('click', () => { setAng(toolAng + snapAng); if (ghost && lastPt) setGhost(lastPt); });
  // Accrochage : choix gardés dans ce navigateur
  SNAPS.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; $('snapLen').appendChild(o); });
  ASNAPS.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; $('snapAng').appendChild(o); });
  $('snapLen').value = String(snapLen); $('snapAng').value = String(snapAng);
  $('snapLen').addEventListener('change', () => { snapLen = parseFloat(okSnap($('snapLen').value, SNAPS, '0.5')); store.set('learnio.accroche', String(snapLen)); });
  $('snapAng').addEventListener('change', () => { snapAng = parseFloat(okSnap($('snapAng').value, ASNAPS, '90')); store.set('learnio.accroche.angle', String(snapAng)); });
  // Raccourcis de l'éditeur (hors des champs de saisie)
  document.addEventListener('keydown', (e) => {
    if (mode !== 'edit' || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    const step = snapLen > 0 ? snapLen : 0.1, arrows = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
    if (!mod && k === 'r') { if (tool === 'sel' && rotateSel(e.shiftKey ? -1 : 1)) return; setAng(toolAng + (e.shiftKey ? -1 : 1) * snapAng); if (lastPt) setGhost(lastPt); }
    else if (!mod && arrows[k] && tool === 'sel' && selection().length) { e.preventDefault(); const base = selection(); doMove(withRiders(base), arrows[k][0], arrows[k][1], base); }
    else if (!mod && (k === 'delete' || k === 'backspace') && selection().length) { e.preventDefault(); deleteSel(); }
    else if (mod && k === 'c' && selection().length) { e.preventDefault(); copySel(); }
    else if (mod && k === 'v' && clip) { e.preventDefault(); setTool('paste'); }
    else if (mod && k === 'd' && selection().length) { e.preventDefault(); if (copySel()) setTool('paste'); }
    else if (k === 'escape' && (tool !== 'sel' || selection().length)) { e.stopImmediatePropagation(); setTool('sel'); setSelection([]); }
  });

  // Position du pointeur dans le canevas, en pixels « de base » (taille calculée par layout).
  function local(ev) { const r = cv.getBoundingClientRect(), f = view.cssW / (r.width || 1); return [(ev.clientX - r.left) * f, (ev.clientY - r.top) * f]; }
  // Position à l'écran d'un point du sol, en mètres (pour les tests automatiques : lecture seule).
  cv.learnioPos = (x, y, z) => {
    const q = P(x, y, z || 0), r = cv.getBoundingClientRect(), f = (r.width || 1) / (view.cssW || 1);
    return [r.left + ((q[0] - view.minX) * view.scale * cam.zoom + cam.px) * f, r.top + ((q[1] - view.minY) * view.scale * cam.zoom + cam.py) * f];
  };
  // Point du sol sous le pointeur, en mètres (la vue 2D est un plan vu de dessus).
  function worldAt(ev) {
    const l = local(ev);
    const wx = (l[0] - cam.px) / cam.zoom / view.scale + view.minX, wy = (l[1] - cam.py) / cam.zoom / view.scale + view.minY;
    const g0 = invV(wx / U, wy / U);
    return g0[0] < 0 || g0[1] < 0 || g0[0] > scene.w || g0[1] > scene.h ? null : { x: g0[0], y: g0[1] };
  }
  const TYPE_TXT = { door: 'Porte de sécurité', div: 'Aiguillage', light: 'Colonne lumineuse', deco: 'Décor', aru: "Arrêt d'urgence", conv: 'Convoyeur', courbe: 'Convoyeur courbe', src: 'Arrivée de caisses', bin: 'Bac', push: 'Vérin', sens: 'Capteur', stop: 'Butée', vfd: 'Variateur de vitesse', tank: 'Citerne', lift: 'Ascenseur', turn: 'Table tournante', pal: 'Palettiseur' };
  const LEVELS = ['bas', 'milieu', 'haut'], LVL_TXT = { bas: 'basse', milieu: 'moyenne', haut: 'haute' };
  const SENS = new Set(['opt', 'ind', 'las', 'bal', 'code', 'col'].concat(Object.keys(SENS_TYPES)));
  const CELL = (k) => sensTor(k) || k === 'las'; // capteurs qui peuvent changer de genre sur place
  const MAXN = { tank: 4, door: 4, lift: 6, turn: 6, pal: 6, light: 6 };
  // Bout de bande le plus proche (à 0,6 m au plus) : pour continuer une ligne.
  function nearEnd(pt, onlyOut) {
    let best = null, bd = 0.6;
    for (const e of beltEnds()) { if (onlyOut && !e.end) continue; const d = Math.hypot(e.x - pt.x, e.y - pt.y); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  // Point de pose sur une bande : sur la ligne du milieu ; sur une bande droite, le long de la bande au pas d'accrochage.
  function snapAlong(host, pt) {
    if (host.mach || host.curve || !(snapLen > 0)) return [host.x, host.y];
    const p = host.p, L = p.len || 1, [a] = localOf(p, pt.x, pt.y), from = a + L / 2, s2 = Math.max(0, Math.min(L, Math.round(from / snapLen) * snapLen));
    return worldOf(p, s2 - L / 2, 0);
  }
  // Ce que l'outil poserait au point pt (en mètres). `to` : fin du tracé d'un convoyeur. Renvoie { specs, note } ou un message.
  function specFor(pt, to) {
    const P0 = { x: snapV(pt.x), y: snapV(pt.y) };
    if (tool === 'conv') {
      const e = convFrom ? convFrom.end : nearEnd(pt, true);
      // Un simple toucher : 1 m, centré sur le point (ou dans le prolongement d'un bout de bande tout proche).
      const C = convFrom && !convFrom.end ? convFrom.p : P0; // point touché (déjà accroché)
      const S = convFrom && (to || convFrom.end) ? convFrom.p : e ? { x: e.x, y: e.y } : { x: C.x - Math.cos(toolAng * D2R) * 0.5, y: C.y - Math.sin(toolAng * D2R) * 0.5 };
      const z = e ? e.z : 0, name = e ? e.name : freeName('M');
      let a = e ? e.a : toolAng, len = 1;
      if (to) {
        const vx = to.x - S.x, vy = to.y - S.y, d = Math.hypot(vx, vy);
        if (d >= 0.3) { a = snapA(Math.atan2(vy, vx) * R2D); len = Math.max(0.5, Math.min(20, snapLen > 0 ? Math.max(snapLen, Math.round((vx * Math.cos(a * D2R) + vy * Math.sin(a * D2R)) / snapLen) * snapLen) : Math.round((vx * Math.cos(a * D2R) + vy * Math.sin(a * D2R)) * 100) / 100)); }
      }
      const c = { x: S.x + Math.cos(a * D2R) * len / 2, y: S.y + Math.sin(a * D2R) * len / 2 };
      return { specs: [{ t: 'conv', x: Math.round(c.x * 1000) / 1000, y: Math.round(c.y * 1000) / 1000, z, a, name, len, rol: false }], note: 'Convoyeur de ' + fnum(len).replace('.', ',') + ' m à ' + fnum(a) + '°' };
    }
    if (tool === 'courbe') {
      // Près de la sortie d'une bande : la courbe part de là ; près de son entrée : la courbe y arrive.
      // Le côté touché (à gauche ou à droite du bout) choisit le sens du virage.
      const e = nearEnd(pt, false), name = e ? e.name : freeName('M');
      if (!e) return { specs: [{ t: 'courbe', x: P0.x, y: P0.y, z: 0, a: toolAng, name, r: 1, sw: 90 }] };
      const run = e.end ? e.a : wrapDeg(e.a + 180), side = -(pt.x - e.x) * Math.sin(run * D2R) + (pt.y - e.y) * Math.cos(run * D2R);
      const sw = side < -0.08 ? -90 : 90;
      if (e.end) return { specs: [{ t: 'courbe', x: e.x, y: e.y, z: e.z, a: run, name, r: 1, sw }], note: 'Virage à ' + (sw > 0 ? 'droite' : 'gauche') + ' (touchez de l\'autre côté du bout pour l\'autre sens)' };
      const a0 = wrapDeg(run - sw), q = { x: 0, y: 0, a: a0, r: 1, sw }, ex = curvePt2(curveGeo(q), 1, 0);
      return { specs: [{ t: 'courbe', x: Math.round((e.x - ex[0]) * 1000) / 1000, y: Math.round((e.y - ex[1]) * 1000) / 1000, z: e.z, a: a0, name, r: 1, sw }], note: 'Virage à ' + (sw > 0 ? 'droite' : 'gauche') + ' qui arrive sur ce convoyeur' };
    }
    if (tool === 'erase') {
      // Des capteurs, butées… à cet endroit : la gomme les retire tous d'un coup, et laisse la bande. Sinon la pièce et ce qui est posé dessus.
      const h = hitsAt(pt.x, pt.y);
      if (!h.length) return { specs: [] };
      const kill = OVER.has(scene.parts[h[0]].t) ? h.filter((i) => OVER.has(scene.parts[i].t)) : withRiders([h[0]]);
      return { specs: kill.map((i) => scene.parts[i]), kill };
    }
    if (tool === 'paste') { const pl = pastePlan(P0); return pl ? { specs: pl.specs } : { specs: [] }; }
    if (SENS.has(tool) || tool === 'stop' || tool === 'div' || tool === 'vfd') {
      const machOk = sensTor(tool) && !(SENS_TYPES[tool] && SENS_TYPES[tool].portee), host = beltAt(pt.x, pt.y, machOk);
      const t = SENS.has(tool) ? 'sens' : tool;
      if (!machOk && SENS.has(tool)) { const m = beltAt(pt.x, pt.y, true); if (m && m.mach) return { specs: [{ t, kind: tool, x: m.x, y: m.y, z: m.z, a: m.ang }], bad: 'Sur un ascenseur ou une table tournante, seulement une cellule ou un capteur inductif, sans portée.' }; }
      if (!host) return { specs: [{ t, kind: tool, x: pt.x, y: pt.y, z: 0, a: toolAng }], bad: machOk ? 'Ce capteur se pose sur un convoyeur, un ascenseur ou une table tournante.' : 'Cette pièce se pose sur un convoyeur.' };
      const x = snapAlong(host, pt), y = x[1];
      const sp = { t, x: Math.round(x[0] * 1000) / 1000, y: Math.round(y * 1000) / 1000, z: host.z, a: host.ang, mach: !!host.mach };
      if (t === 'sens') {
        sp.kind = tool; sp.nf = false; sp.lvl = 'bas'; sp.reach = SENS_TYPES[tool] ? SENS_TYPES[tool].portee || 0 : 0; sp.mat = ''; sp.col = ''; sp.name = freeName(SENS_TYPES[tool] ? SENS_TYPES[tool].pref : tool === 'las' ? 'LASER' : tool === 'bal' ? 'POIDS' : tool === 'col' ? 'COUL' : tool === 'code' ? 'CODE' : 'S');
        // Cellules superposées : à la première hauteur libre
        const near = scene.parts.filter((q) => q.t === 'sens' && Math.abs(q.x - sp.x) < 0.3 && Math.abs(q.y - sp.y) < 0.3 && Math.abs((q.z || 0) - sp.z) < 0.3);
        const r0 = { specs: [sp] }, oneKind = near.length === 1 && near[0].kind !== tool && CELL(near[0].kind) && CELL(tool);
        if (near.length && !oneKind) {
          if (host.mach) r0.bad = 'Cette plate-forme a déjà son capteur.';
          else if (['bal', 'code', 'col'].indexOf(tool) >= 0 || near.some((q) => ['bal', 'code', 'col'].indexOf(q.kind) >= 0)) r0.bad = 'Une balance, un lecteur de code ou un capteur de couleur se pose seul à son endroit.';
          else if (tool === 'las' || near.some((q) => q.kind === 'las')) r0.bad = 'Le laser se pose seul à son endroit.';
          else { const l = LEVELS.find((v) => !near.some((q) => (q.lvl || 'bas') === v)); if (l) sp.lvl = l; else r0.bad = 'Cet endroit a déjà ses trois cellules : basse, moyenne et haute.'; }
        }
        if (r0.bad) return r0;
      } else if (t === 'div') { sp.name = freeName('AIG'); sp.side = 'droite'; }
      else if (t === 'vfd') { sp.name = freeName('VF'); sp.ramp = 2000; }
      else sp.name = freeName('B');
      return { specs: [sp] };
    }
    const sp = { t: tool, x: P0.x, y: P0.y, z: 0, a: toolAng };
    if (tool === 'src') sp.kind = 'carton';
    else if (tool === 'lift' || tool === 'turn') { sp.name = freeName(tool === 'lift' ? 'ASC' : 'TT'); if (tool === 'lift') sp.floors = 2; }
    else if (tool === 'pal') sp.name = freeName('PAL');
    else if (tool === 'tank') sp.name = freeName('CUVE');
    else if (tool === 'push') sp.name = freeName('V');
    else if (tool === 'light') sp.name = freeName('COL');
    else if (tool === 'door') { sp.name = freeName('PORTE'); sp.kind = ''; }
    else if (tool === 'immat') { sp.t = 'door'; sp.kind = 'immat'; sp.name = freeName('BI'); } // barrière immatérielle : une porte sans battant
    else if (tool === 'deco') sp.kind = decoKind;
    return { specs: [sp] };
  }
  // Aperçu au point pt : le cœur dit si c'est permis.
  let lastPt = null;
  function setGhost(pt, to) {
    lastPt = pt;
    if (!pt || !places()) { ghost = null; return; }
    const r = specFor(pt, to);
    if (tool === 'erase') { ghost = r.specs.length ? { specs: r.specs, ok: false } : null; return; }
    if (!r.specs.length) { ghost = null; return; }
    const err = r.bad || checkParts(scene.parts.concat(r.specs));
    ghost = { specs: r.specs, ok: !err, err, note: r.note, line: convFrom && to ? [convFrom.p.x, convFrom.p.y, to.x, to.y] : null };
  }
  function applyTool(pt, to) {
    if (tool === 'move' || !pt) return;
    multi = [];
    if (tool === 'paste') { doPaste({ x: snapV(pt.x), y: snapV(pt.y) }); return; }
    if (tool === 'sel') { // un toucher : la pièce sous le doigt (plusieurs : chacune son tour)
      const here = hitsAt(pt.x, pt.y);
      sel = here.length ? here[(here.indexOf(sel) + 1) % here.length] : -1;
      refreshInspector(); edMsg(''); return;
    }
    const r = specFor(pt, to);
    if (tool === 'erase') { if (!r.specs.length) return; const kill = r.kill.slice(); edit(() => { kill.sort((a, b) => b - a).forEach((i) => scene.parts.splice(i, 1)); sel = -1; }); return; }
    if (r.bad) { edMsg(r.bad, true); return; }
    const t = r.specs[0].t;
    if (MAXN[t] && scene.parts.filter((q) => q.t === t).length >= MAXN[t]) { edMsg('Pas plus de ' + MAXN[t] + ' pièces de ce genre.', true); return; }
    // Un capteur d'un autre genre au même endroit : on change son genre (comme avant)
    const sp = r.specs[0];
    if (t === 'sens' && sp.kind !== 'bal' && sp.kind !== 'code' && sp.kind !== 'col') {
      const near = scene.parts.map((q, i) => i).filter((i) => scene.parts[i].t === 'sens' && Math.abs(scene.parts[i].x - sp.x) < 0.3 && Math.abs(scene.parts[i].y - sp.y) < 0.3 && Math.abs((scene.parts[i].z || 0) - sp.z) < 0.3);
      if (near.length === 1 && scene.parts[near[0]].kind !== sp.kind && CELL(scene.parts[near[0]].kind)) {
        const q = scene.parts[near[0]];
        edit(() => { q.kind = sp.kind; q.reach = sp.reach || 0; if (sensBase(sp.kind) !== 'opt') q.mat = ''; if (sp.kind === 'las') { q.lvl = 'bas'; q.nf = false; q.col = ''; } }); return;
      }
    }
    delete sp.mach;
    if (edit(() => { scene.parts.push(sp); sel = scene.parts.length - 1; }) && t === 'sens' && sp.lvl !== 'bas') edMsg('Cellule ajoutée au-dessus, à la hauteur « ' + LVL_TXT[sp.lvl] + ' ».', false);
    else if (lastEditErr) edMsg(why(lastEditErr), true);
  }
  // ---------- Gestes : déplacer, zoomer, tourner la vue ----------
  function viewInfo() {
    const deg = Math.round(((cam.ang * 180 / Math.PI) % 360 + 360) % 360); $('viewInfo').textContent = 'Zoom ×' + cam.zoom.toFixed(1).replace('.', ',') + ' · vue ' + deg + '°' + (cam.flat ? '' : ' · inclinaison ' + Math.round(cam.tilt * 180 / Math.PI) + '°');
    viewBtns();
  }
  // Aucun bouton mort : on ne zoome pas au-delà des limites, et « Recentrer » ne sert que si la vue a bougé (en 2D comme en 3D)
  function viewBtns() {
    const off = (id, v) => { const b = $(id); if (b.disabled !== v) b.disabled = v; };
    off('zIn', cam.zoom >= 5 - 1e-6); off('zOut', cam.zoom <= 1 + 1e-6);
    const turned = Math.abs(Math.sin(cam.ang)) > 1e-6 || Math.cos(cam.ang) < 0;
    off('vReset', v3dOn ? !!(v3d && v3d.atHome && v3d.atHome()) : (cam.zoom <= 1 + 1e-6 && !cam.px && !cam.py && !turned));
  }
  function clampCam() {
    cam.zoom = Math.min(5, Math.max(1, cam.zoom));
    // On peut pousser la scène jusqu'à 60 % hors du cadre, même sans zoom : elle suit toujours le doigt.
    const mx = (view.cssW || 0) * 0.6, my = (view.cssH || 0) * 0.6;
    cam.px = Math.min(mx, Math.max((view.cssW || 0) * (1 - cam.zoom) - mx, cam.px));
    cam.py = Math.min(my, Math.max((view.cssH || 0) * (1 - cam.zoom) - my, cam.py));
    viewInfo();
  }
  function zoomAt(x, y, z) {
    const nz = Math.min(5, Math.max(1, z)), k = nz / cam.zoom;
    cam.px = x - (x - cam.px) * k; cam.py = y - (y - cam.py) * k; cam.zoom = nz; clampCam();
  }
  function rotateView(dir) {
    cam.ang = Math.round(cam.ang / (Math.PI / 2) + dir) * (Math.PI / 2);
    if (cam.flat) layout(); else fitView();
    cam.px = view.cssW * (1 - cam.zoom) / 2; cam.py = view.cssH * (1 - cam.zoom) / 2; clampCam();
  }
  // Tourner autour de l'usine et l'incliner en glissant, comme en 3D.
  function orbit(dx, dy) {
    cam.ang += dx * 0.008;
    cam.tilt = Math.min(1.45, Math.max(0.3, cam.tilt + dy * 0.005));
    applyTilt(); fitView(); viewInfo();
  }
  $('zIn').addEventListener('click', () => zoomAt(view.cssW / 2, view.cssH / 2, cam.zoom * 1.4));
  $('zOut').addEventListener('click', () => zoomAt(view.cssW / 2, view.cssH / 2, cam.zoom / 1.4));
  $('rotL').addEventListener('click', () => rotateView(-1));
  $('rotR').addEventListener('click', () => rotateView(1));
  // Vue de dessus (à plat) ou penchée : un réglage pour l'édition, un pour la simulation
  const K_FLAT = { edit: 'learnio.vue.dessus.edition', sim: 'learnio.vue.dessus.simulation' };
  // La vue 2D est un plan vu de dessus ; le relief se regarde dans la vue 3D.
  const flatPref = () => true; void K_FLAT;
  function setFlat(on) {
    cam.flat = !!on; cv.classList.toggle('flat', cam.flat);
    if (cam.flat) cam.ang = Math.round(cam.ang / (Math.PI / 2)) * (Math.PI / 2); // à plat : un quart de tour juste
    const b = $('vFlat'); b.setAttribute('aria-pressed', 'false'); // bouton caché : la vue 2D est toujours un plan
    cam.zoom = 1; cam.px = 0; cam.py = 0; if (started) layout();
  }
  $('vFlat').hidden = true;
  $('vReset').addEventListener('click', () => { if (v3dOn && v3d) { v3d.resetCamera(); viewBtns(); return; } cam.zoom = 1; cam.px = 0; cam.py = 0; cam.ang = 0; cam.tilt = TILT0; applyTilt(); layout(); });

