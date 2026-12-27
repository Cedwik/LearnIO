  // ---------- Sélection, déplacement, rotation, copier-coller (placement libre) ----------
  let multi = [];       // sélection de plusieurs pièces (indices) ; sinon `sel` seule
  let moveDrag = null;  // déplacement en cours : { list, dx, dy, plan }
  let rectSel = null;   // cadre de sélection en cours : { a, b } en mètres
  let clip = null;      // presse-papiers : pièces en coordonnées relatives
  let ghost = null;     // aperçu de la pose : { specs, ok }
  let convFrom = null;  // début du tracé d'un convoyeur
  const selection = () => (multi.length ? multi.filter((i) => POSED(scene.parts[i])) : sel >= 0 && POSED(scene.parts[sel]) ? [sel] : []);
  function setSelection(list) { multi = list.length > 1 ? list.slice() : []; sel = list.length === 1 ? list[0] : -1; refreshInspector(); }
  // Accrochage : pas de position (0 = libre) et pas d'angle, gardés dans ce navigateur.
  const SNAPS = [['0', 'Libre'], ['0.1', '10 cm'], ['0.25', '25 cm'], ['0.5', '50 cm'], ['1', '1 m']], ASNAPS = [['5', '5°'], ['15', '15°'], ['45', '45°'], ['90', '90°']];
  const okSnap = (v, list, d) => (list.some((o) => o[0] === v) ? v : d);
  let snapLen = parseFloat(okSnap(store.get('learnio.accroche'), SNAPS, '0.5')), snapAng = parseFloat(okSnap(store.get('learnio.accroche.angle'), ASNAPS, '90'));
  const snapV = (v) => (snapLen > 0 ? Math.round(v / snapLen) * snapLen : Math.round(v * 100) / 100);
  const snapA = (a) => wrapDeg(Math.round(a / snapAng) * snapAng);
  // Une pièce au sol emmène ce qui est posé dessus (capteurs, butées, variateurs, aiguillages).
  function ridersOf(i) {
    const h = scene.parts[i];
    if (!h || !(BELTS.has(h.t) || h.t === 'lift' || h.t === 'turn')) return [];
    const out = [];
    scene.parts.forEach((p, j) => { if (OVER.has(p.t) && POSED(p) && Math.abs((p.z || 0) - (h.z || 0)) < 0.3 && covers(h, p.x, p.y)) out.push(j); });
    return out;
  }
  function withRiders(list) {
    const out = new Set(list);
    for (const i of list) ridersOf(i).forEach((j) => out.add(j));
    return [...out].filter((i) => POSED(scene.parts[i]));
  }
  // Vérifie auprès du cœur une scène candidate, sans rien charger. Renvoie le message d'erreur, ou '' si elle est permise.
  function checkParts(parts) { const [ok, msg] = send(X.scene_v2, toText({ w: scene.w, h: scene.h, parts })); return ok ? '' : msg; }
  // Pièces déplacées de (dx, dy) et tournées de da degrés autour de (cx, cy).
  function placed(p, dx, dy, da, cx, cy) {
    const q = Object.assign({}, p);
    if (da) { const c = Math.cos(da * D2R), s = Math.sin(da * D2R), x = p.x - cx, y = p.y - cy; q.x = cx + x * c - y * s; q.y = cy + x * s + y * c; q.a = wrapDeg((p.a || 0) + da); }
    q.x = Math.round((q.x + dx) * 1000) / 1000; q.y = Math.round((q.y + dy) * 1000) / 1000;
    return q;
  }
  // Entrée et sortie d'une bande : point et direction de marche (degrés).
  function beltIO(p) {
    if (p.t === 'conv') { const L = (p.len || 1) / 2; return [{ pt: worldOf(p, -L, 0), a: p.a || 0, inn: true }, { pt: worldOf(p, L, 0), a: p.a || 0, inn: false }]; }
    if (p.t === 'courbe') return [{ pt: [p.x, p.y], a: p.a || 0, inn: true }, { pt: curvePt2(curveGeo(p), 1, 0), a: wrapDeg((p.a || 0) + (p.sw || 90)), inn: false }];
    return [];
  }
  // Aimant des bouts de bande (avec la grille) : une entrée déplacée tout près d'une sortie fixe (ou l'inverse), dans à peu près
  // la même direction, vient s'y raccorder exactement (position et angle). Renvoie les pièces corrigées, ou null.
  function beltMagnet(list, specs) {
    if (!(snapLen > 0)) return null;
    const set = new Set(list), fixed = [];
    scene.parts.forEach((p, i) => { if (!set.has(i)) beltIO(p).forEach((e) => fixed.push(Object.assign({ z: p.z || 0 }, e))); });
    let best = null;
    specs.forEach((sp) => beltIO(sp).forEach((m) => fixed.forEach((f) => {
      if (f.inn === m.inn || Math.abs(f.z - (sp.z || 0)) > 0.05) return;
      const d = Math.hypot(f.pt[0] - m.pt[0], f.pt[1] - m.pt[1]), da = wrapDeg(f.a - m.a);
      if (d < 0.3 && Math.abs(da) <= 30 && (d > 0.001 || Math.abs(da) > 0.05) && (!best || d < best.d)) best = { d, da, m, f };
    })));
    if (!best) return null;
    return specs.map((sp) => { const q = placed(sp, 0, 0, best.da, best.m.pt[0], best.m.pt[1]); q.x = Math.round((q.x + best.f.pt[0] - best.m.pt[0]) * 1000) / 1000; q.y = Math.round((q.y + best.f.pt[1] - best.m.pt[1]) * 1000) / 1000; return q; });
  }
  function planOf(list, dx, dy, da, cx, cy) {
    const set = new Set(list);
    let specs = list.map((i) => placed(scene.parts[i], dx, dy, da, cx, cy));
    const make = (sp) => scene.parts.map((p, i) => (set.has(i) ? sp[list.indexOf(i)] : p));
    const mag = beltMagnet(list, specs);
    if (mag && !checkParts(make(mag))) specs = mag;
    const parts = make(specs), err = checkParts(parts);
    return { specs, ok: !err, err, parts };
  }
  const movePlan = (list, dx, dy) => planOf(list, dx, dy, 0, 0, 0);
  const why = (e) => String(e || '').replace(/^Scène, ligne \d+ : /, '');
  // Applique un déplacement ; la sélection reste celle d'avant (sans les pièces emmenées).
  function applyPlan(list, plan, keep) {
    if (!plan.ok) { edMsg('Impossible : ' + why(plan.err) + '.', true); return false; }
    const after = (keep || selection()).slice();
    const done = edit(() => { list.forEach((i, k) => { scene.parts[i] = plan.specs[k]; }); });
    if (done) { setSelection(after); edMsg(''); }
    return done;
  }
  const doMove = (list, dx, dy, keep) => applyPlan(list, movePlan(list, dx, dy), keep);
  // Centre d'un groupe : le centre des pièces au sol (le milieu du virage pour une courbe).
  function centerOf(list) {
    const fl = list.filter((i) => !OVER.has(scene.parts[i].t)), use = fl.length ? fl : list;
    const c = use.map((i) => { const p = scene.parts[i]; return p.t === 'courbe' ? curvePt2(curveGeo(p), 0.5, 0) : [p.x, p.y]; });
    return [c.reduce((s, q) => s + q[0], 0) / c.length, c.reduce((s, q) => s + q[1], 0) / c.length];
  }
  function rotateSel(dir) {
    const base = selection();
    if (!base.length) return false;
    const list = withRiders(base), [cx, cy] = centerOf(base);
    applyPlan(list, planOf(list, 0, 0, (dir || 1) * snapAng, cx, cy));
    refreshInspector();
    return true;
  }
  function copySel() {
    const list = withRiders(selection());
    if (!list.length) { edMsg('Sélectionnez d\'abord une pièce ou une zone.', true); return false; }
    const [cx, cy] = centerOf(list);
    clip = list.map((i) => { const p = Object.assign({}, scene.parts[i]); p.x -= snapV(cx); p.y -= snapV(cy); return p; });
    refreshInspector();
    edMsg(clip.length + (clip.length > 1 ? ' pièces copiées.' : ' pièce copiée.') + ' « Coller » puis touchez où les poser.', false);
    return true;
  }
  const PREFIX = (p) => (p.t === 'door' ? (p.kind === 'immat' ? 'BI' : 'PORTE') : p.t === 'div' ? 'AIG' : p.t === 'sens' && p.kind === 'col' ? 'COUL' : p.t === 'light' ? 'COL' : p.t === 'lift' ? 'ASC' : p.t === 'turn' ? 'TT' : p.t === 'pal' ? 'PAL' : p.t === 'sens' && p.kind === 'bal' ? 'POIDS' : p.t === 'sens' && p.kind === 'code' ? 'CODE' : p.t === 'src' && p.name ? 'ARR' : p.t === 'tank' ? 'CUVE' : p.t === 'push' ? 'V' : p.t === 'stop' ? 'B' : p.t === 'vfd' ? 'VF' : p.t === 'sens' ? (p.kind === 'las' ? 'LASER' : SENS_TYPES[p.kind] ? SENS_TYPES[p.kind].pref : 'S') : '');
  // Pièces collées : chacune a un nouveau nom ; les bandes d'un même moteur gardent un moteur commun (nouveau).
  function pasteSpecs(c) {
    if (!clip) return null;
    const taken = new Set(), motors = {};
    const fresh = (prefix) => { let n = freeName(prefix), k = 1; while (taken.has(n)) n = prefix + (parseInt(n.slice(prefix.length), 10) + k++); taken.add(n); return n; };
    return clip.map((p) => {
      const q = Object.assign({}, p, { x: Math.round((p.x + c.x) * 1000) / 1000, y: Math.round((p.y + c.y) * 1000) / 1000 });
      if (BELTS.has(q.t)) q.name = motors[p.name] || (motors[p.name] = fresh('M'));
      else if (PREFIX(q)) q.name = fresh(PREFIX(q));
      return q;
    });
  }
  function pastePlan(c) {
    const specs = pasteSpecs(c);
    if (!specs) return null;
    const err = checkParts(scene.parts.concat(specs));
    return { specs, ok: !err, err };
  }
  function doPaste(c) {
    const plan = pastePlan(c);
    if (!plan) return;
    if (!plan.ok) { edMsg('Impossible de coller ici : ' + why(plan.err) + '.', true); return; }
    const start = scene.parts.length;
    const done = edit(() => { plan.specs.forEach((sp) => scene.parts.push(sp)); });
    if (done) { setTool('sel'); const n = scene.parts.length - start; setSelection(Array.from({ length: n }, (_, k) => start + k)); edMsg(n + (n > 1 ? ' pièces collées' : ' pièce collée') + ', avec de nouveaux noms.', false); }
  }
  function deleteSel() {
    const list = withRiders(selection());
    if (!list.length) return;
    edit(() => { list.sort((a, b) => b - a).forEach((i) => scene.parts.splice(i, 1)); sel = -1; multi = []; });
    refreshInspector();
  }
  function selectRect(a, b) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const list = []; scene.parts.forEach((p, i) => { if (POSED(p) && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) list.push(i); });
    setSelection(list);
    edMsg(list.length > 1 ? list.length + ' pièces sélectionnées : glissez-les pour les déplacer, ou utilisez les boutons.' : '', false);
  }
  function setTool(id) {
    tool = id; ghost = null; convFrom = null;
    document.querySelectorAll('#tools button').forEach((o) => o.setAttribute('aria-pressed', o.dataset.tool === id));
    edMsg(id === 'paste' ? 'Touchez où coller. Échap ou « Sélection » pour annuler.' : ''); toolHint();
  }
  const places = () => mode === 'edit' && tool !== 'move' && tool !== 'sel';
