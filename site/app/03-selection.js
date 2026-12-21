  // ---------- Sélection, déplacement, copier-coller ----------
  const OVER = new Set(['sens', 'stop', 'vfd', 'div']); // pièces posées sur un convoyeur
  const isMark = (p) => !!p && p.t === 'deco' && p.kind === 'marquage'; // marquage au sol : peut passer sous une pièce
  let multi = [];       // sélection de plusieurs pièces (indices) ; sinon `sel` seule
  let moveDrag = null;  // déplacement en cours : { list, dx, dy, plan }
  let rectSel = null;   // cadre de sélection en cours : { a, b }
  let clip = null;      // presse-papiers : pièces en coordonnées relatives
  const selection = () => (multi.length ? multi.filter((i) => scene.parts[i] && scene.parts[i].x != null) : sel >= 0 && scene.parts[sel] && scene.parts[sel].x != null ? [sel] : []);
  function setSelection(list) { multi = list.length > 1 ? list.slice() : []; sel = list.length === 1 ? list[0] : -1; refreshInspector(); }
  // Une pièce au sol emmène ce qui est posé dessus.
  function withRiders(list) {
    const out = new Set(list);
    for (const i of list) { const p = scene.parts[i]; if (!p || OVER.has(p.t)) continue; const g = p.y * scene.w + p.x; sensAt[g].concat([stopAt[g], vfdAt[g]]).forEach((j) => { if (j >= 0) out.add(j); }); }
    return [...out].filter((i) => scene.parts[i] && scene.parts[i].x != null);
  }
  // Vérifie qu'un groupe peut aller là : dans la grille, pas sur une autre pièce, et les capteurs sur un convoyeur.
  function planFor(specs, ignore) {
    const { w, h, parts } = scene, floor = new Map();
    let ok = true;
    for (const sp of specs) {
      if (sp.x < 0 || sp.y < 0 || sp.x >= w || sp.y >= h) { ok = false; continue; }
      if (OVER.has(sp.t)) continue;
      const k = sp.y * w + sp.x;
      if (isMark(sp)) { if (floor.has('m' + k) || (markAt[k] >= 0 && !ignore.has(markAt[k]))) ok = false; floor.set('m' + k, sp); continue; }
      if (floor.has(k) || (grid[k] >= 0 && !ignore.has(grid[k]))) ok = false;
      floor.set(k, sp);
    }
    const hostAt = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      const k = y * w + x, f = floor.get(k);
      if (f) return f.t === 'conv' ? f.d : null;
      const g = grid[k];
      return g >= 0 && !ignore.has(g) && parts[g].t === 'conv' ? parts[g].d : null;
    };
    for (const sp of specs) if (OVER.has(sp.t) && !hostAt(sp.x, sp.y)) ok = false;
    return { specs, ok, hostAt };
  }
  function movePlan(list, dx, dy) {
    return planFor(list.map((i) => Object.assign({}, scene.parts[i], { x: scene.parts[i].x + dx, y: scene.parts[i].y + dy })), new Set(list));
  }
  function doMove(list, dx, dy) {
    const plan = movePlan(list, dx, dy);
    if (!plan.ok) { edMsg('Impossible de poser ici : la place est prise, ou un capteur ne serait plus sur un convoyeur.', true); return false; }
    const keep = list.slice();
    const done = edit(() => { list.forEach((i) => { scene.parts[i].x += dx; scene.parts[i].y += dy; }); });
    if (done) { setSelection(keep.length > 1 ? keep : [keep[0]]); edMsg(''); }
    return done;
  }
  function copySel() {
    const list = withRiders(selection());
    if (!list.length) { edMsg('Sélectionnez d\'abord une pièce ou une zone.', true); return false; }
    const x0 = Math.min(...list.map((i) => scene.parts[i].x)), y0 = Math.min(...list.map((i) => scene.parts[i].y));
    clip = list.map((i) => { const p = Object.assign({}, scene.parts[i]); p.x -= x0; p.y -= y0; if (p.t === 'conv') delete p.name; return p; });
    refreshInspector();
    edMsg(clip.length + (clip.length > 1 ? ' pièces copiées.' : ' pièce copiée.') + ' « Coller » puis touchez où les poser.', false);
    return true;
  }
  function pastePlan(c) { return clip ? planFor(clip.map((p) => Object.assign({}, p, { x: p.x + c.x, y: p.y + c.y })), new Set()) : null; }
  const PREFIX = (p) => (p.t === 'door' ? 'PORTE' : p.t === 'div' ? 'AIG' : p.t === 'sens' && p.kind === 'col' ? 'COUL' : p.t === 'light' ? 'COL' : p.t === 'lift' ? 'ASC' : p.t === 'turn' ? 'TT' : p.t === 'pal' ? 'PAL' : p.t === 'sens' && p.kind === 'bal' ? 'POIDS' : p.t === 'sens' && p.kind === 'code' ? 'CODE' : p.t === 'src' && p.name ? 'ARR' : p.t === 'tank' ? 'CUVE' : p.t === 'push' ? 'V' : p.t === 'stop' ? 'B' : p.t === 'vfd' ? 'VF' : p.t === 'sens' ? (p.kind === 'las' ? 'LASER' : 'S') : '');
  function doPaste(c) {
    const plan = pastePlan(c);
    if (!plan) return;
    if (!plan.ok) { edMsg('Impossible de coller ici : la place est prise, ou ça dépasse de la grille.', true); return; }
    const start = scene.parts.length;
    const done = edit(() => {
      plan.specs.filter((sp) => !OVER.has(sp.t)).concat(plan.specs.filter((sp) => OVER.has(sp.t))).forEach((sp) => {
        const p = Object.assign({}, sp); if (PREFIX(p)) p.name = freeName(PREFIX(p)); scene.parts.push(p);
      });
    });
    if (done) { setTool('sel'); const n = scene.parts.length - start; setSelection(Array.from({ length: n }, (_, k) => start + k)); edMsg(n + (n > 1 ? ' pièces collées' : ' pièce collée') + ', avec de nouveaux noms.', false); }
  }
  function deleteSel() {
    const list = withRiders(selection());
    if (!list.length) return;
    edit(() => { list.sort((a, b) => b - a).forEach((i) => scene.parts.splice(i, 1)); sel = -1; multi = []; });
    refreshInspector();
  }
  function rotateSel() {
    const list = selection().filter((i) => scene.parts[i].d);
    if (!list.length) return false;
    edit(() => list.forEach((i) => { const p = scene.parts[i]; p.d = DIRS[(DIRS.indexOf(p.d) + 1) % 4]; }));
    refreshInspector();
    return true;
  }
  function selectRect(a, b) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const list = []; scene.parts.forEach((p, i) => { if (p.x != null && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) list.push(i); });
    // Une seule case : la pièce au sol plutôt qu'un capteur posé dessus
    if (list.length > 1 && x0 === x1 && y0 === y1) { const f = list.find((i) => !OVER.has(scene.parts[i].t)); setSelection([f != null ? f : list[0]]); return; }
    setSelection(list);
    edMsg(list.length > 1 ? list.length + ' pièces sélectionnées : glissez-les pour les déplacer, ou utilisez les boutons.' : '', false);
  }
  function setTool(id) {
    tool = id; ghost = null;
    document.querySelectorAll('#tools button').forEach((o) => o.setAttribute('aria-pressed', o.dataset.tool === id));
    edMsg(id === 'paste' ? 'Touchez où coller. Échap ou « Sélection » pour annuler.' : ''); toolHint();
  }
  const places = () => mode === 'edit' && tool !== 'move' && tool !== 'sel';
  const sameCell = (a, b) => (!a && !b) || (a && b && a.x === b.x && a.y === b.y);
  function setGhost(c) { if (!sameCell(c, ghost)) ghost = c; }

