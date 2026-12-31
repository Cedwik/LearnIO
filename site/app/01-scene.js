  // ---------- Modèles ----------
  const files = {};
  async function grab(path) {
    try { const r = await fetch(path + Q); if (r.ok) files[path] = (await r.text()).slice(0, 16000); } catch (e) { /* indisponible */ }
  }
  await Promise.all([].concat(
    ['tri', 'metal', 'variateur', 'hauteur', 'citerne', 'machines', 'securite', 'modes', 'vide'].map((n) => grab('modeles/' + n + '.scene.txt')),
    ['tri', 'simple', 'compteur', 'metal', 'variateur', 'hauteur', 'citerne', 'machines', 'securite', 'modes', 'vide'].map((n) => grab('exemples/' + n + '.txt')),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => grab('exercices/' + n + '.txt')),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => grab('lecons/' + n + '.txt'))));
  const sceneFile = (n) => files['modeles/' + n + '.scene.txt'] || 'learnio-scene 1\ngrid 12 8\n';
  const progFile = (n) => files['exemples/' + n + '.txt'] || '// Écrivez votre programme ici.\n';

  // ---------- Modèle de la scène (format 2 : placement libre) ----------
  // Chaque pièce posée : x, y = centre en mètres (y vers le sud), z = hauteur en mètres, a = angle en degrés (0 est, 90 sud).
  // Convoyeur droit : len (longueur) ; courbe : x, y = point d'entrée, a = direction d'entrée, r = rayon, sw = angle (+ à droite).
  // Les anciennes scènes (format 1, en cases) sont traduites par le cœur à l'ouverture.
  const LEVEL_M = 0.72; // un étage
  const DV = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] }; // repère d'une pièce dessinée « vers l'est »
  let scene = { w: 12, h: 8, parts: [] }; // et hmi : l'écran opérateur (voir 04-ecran-operateur.js)
  let IO = [];           // entrées/sorties données par le cœur
  const DECOS = ['barriere', 'rayonnage', 'armoire', 'cone', 'marquage'];
  const BELTS = new Set(['conv', 'courbe']);
  const POSED = (p) => !!p && p.x != null;
  let runIo = {}; // par nom de moteur : { i : entrée/sortie qui donne sa vitesse, drive : vrai si c'est un variateur }
  let phase = {};
  const R2D = 180 / Math.PI, D2R = Math.PI / 180;
  const wrapDeg = (a) => { let v = ((a % 360) + 360) % 360; if (v > 180) v -= 360; return Math.abs(v) < 1e-6 ? 0 : v; };
  // Nombre court pour le texte de la scène : au millimètre, sans zéros inutiles.
  const fnum = (v) => { const r = Math.round((Number(v) || 0) * 1000) / 1000; return String(Object.is(r, -0) ? 0 : r); };
  const pose = (p) => fnum(p.x) + ' ' + fnum(p.y) + ' ' + fnum(p.z || 0) + ' ' + fnum(wrapDeg(p.a || 0));

  // Caisses sur mesure : longueur, largeur, hauteur en cm, chacune [min, max] (égaux : cote fixe). Mêmes limites que le cœur.
  const DIM_LIM = [[20, 80], [20, 55], [15, 60]], DIM_DEF = [[50, 50], [40, 40], [40, 40]];
  const dimsText = (d) => (d || DIM_DEF).map(([a, b]) => (a === b ? String(a) : a + '-' + b)).join('x');
  function dimsRead(t) {
    const q = String(t || '').split('x').map((v) => v.split('-').map((n) => parseInt(n, 10)));
    return DIM_DEF.map((df, k) => { const [a, b = a] = q[k] || [], [lo, hi] = DIM_LIM[k]; return a >= lo && b <= hi && a <= b ? [a, b] : df.slice(); });
  }
  function toText(sc) {
    const L = ['learnio-scene 5', 'sol ' + fnum(sc.w) + ' ' + fnum(sc.h)];
    for (const p of sc.parts) {
      const at = POSED(p) ? p.t + ' ' + pose(p) : '';
      if (p.t === 'conv') L.push(at + ' ' + p.name + ' long ' + fnum(p.len || 1) + (p.rol ? ' rouleaux' : ''));
      else if (p.t === 'courbe') L.push(at + ' ' + p.name + ' rayon ' + fnum(p.r || 1) + ' angle ' + fnum(p.sw || 90));
      else if (p.t === 'src') L.push(at + ' ' + p.kind + (p.size && p.size !== 'moyen' ? ' ' + p.size + (p.size === 'mesure' ? ' ' + dimsText(p.dims) : '') : '') + (p.every && p.every !== 1000 ? ' cadence ' + p.every : '') + (p.rand ? ' hasard ' + p.rand : '') + (p.max ? ' max ' + p.max : '') + (p.name ? ' nom ' + p.name : '') + (p.colors ? ' couleurs' : ''));
      else if (p.t === 'lift' || p.t === 'turn') L.push(at + ' ' + p.name + (p.t === 'lift' && p.floors > 2 ? ' etages ' + p.floors : ''));
      else if (p.t === 'door') L.push(at + ' ' + p.name + (p.kind === 'verrou' || p.kind === 'immat' ? ' ' + p.kind : '')); // verrou : sortie NOM_DEV ; immat : barrière immatérielle
      else if (p.t === 'light' || p.t === 'pal' || p.t === 'push' || p.t === 'stop') L.push(at + ' ' + p.name);
      else if (p.t === 'deco') L.push(at + ' ' + p.kind);
      else if (p.t === 'div') L.push(at + ' ' + p.name + ' ' + (p.side === 'gauche' ? 'gauche' : 'droite'));
      else if (p.t === 'bin') L.push(at);
      else if (p.t === 'sens') L.push(at + ' ' + sensBase(p.kind) + ' ' + p.name + (p.nf && sensTor(p.kind) ? ' nf' : '') + (p.lvl && p.lvl !== 'bas' && sensTor(p.kind) ? ' ' + p.lvl : '') + sensWriteOpts(p));
      else if (p.t === 'vfd') L.push(at + ' ' + p.name + ' ' + (p.ramp || 2000));
      else if (p.t === 'tank') L.push(at + ' ' + p.name + (p.prop ? ' prop' : '') + (p.pump ? ' pompe' : '') + (p.conso ? ' conso' : ''));
      else if (p.t === 'aru' || p.t === 'pot' || p.t === 'disp') L.push(p.t + ' ' + p.name);
      else L.push(p.t + ' ' + p.color + ' ' + p.name);
    }
    L.push(...hmiText(sc.hmi)); // écran opérateur et alarmes
    return L.join('\n') + '\n';
  }
  // Une scène d'un ancien format (1 : cases ; 2 et 3 : caisses toutes de 84 cm ; 4 : cadence comptée une fois la place libre)
  // est traduite au format 5 par le cœur. Renvoie [ok, texte ou message].
  function upgradeScene(text) {
    const first = String(text || '').split('\n').map((l) => l.trim()).find((l) => l && l[0] !== '#') || '';
    if (!/^learnio-scene\s+[1234]$/.test(first)) return [true, text];
    return send(X.scene_v2, text);
  }
  // Lit un texte au format 5 déjà vérifié par le cœur.
  function fromText(text) {
    const sc = { w: 12, h: 8, parts: [], hmi: hmiEmpty() };
    const n = (s) => parseInt(s, 10) || 0, f = (s) => { const v = parseFloat(s); return Number.isFinite(v) ? v : 0; };
    const U = (s) => String(s || '').toUpperCase();
    for (const line of text.split('\n')) {
      const t = line.trim().split(/\s+/);
      if (!t[0] || t[0][0] === '#' || t[0] === 'learnio-scene') continue;
      if (t[0] === 'sol') { sc.w = f(t[1]); sc.h = f(t[2]); continue; }
      if (t[0] === 'ecran' || t[0] === 'alarme') { hmiLine(sc, t); continue; }
      if (t[0] === 'btn' || t[0] === 'lamp') { sc.parts.push({ t: t[0], color: t[1], name: U(t[2]) }); continue; }
      if (t[0] === 'pot' || t[0] === 'disp' || t[0] === 'aru') { sc.parts.push({ t: t[0], name: U(t[1]) }); continue; }
      const p = { t: t[0], x: f(t[1]), y: f(t[2]), z: f(t[3]), a: wrapDeg(f(t[4])) }, o = t.slice(5);
      if (p.t === 'conv') { p.name = U(o[0]); p.len = f(o[2]) || 1; p.rol = o.indexOf('rouleaux') >= 0; }
      else if (p.t === 'courbe') { p.name = U(o[0]); p.r = f(o[2]) || 1; p.sw = f(o[4]) || 90; }
      else if (p.t === 'src') {
        Object.assign(p, { kind: o[0], size: 'moyen', every: 1000, rand: 0, max: 0 });
        let i = 1;
        if (['petit', 'moyen', 'grand', 'varie'].indexOf(o[1]) >= 0) { p.size = o[1]; i = 2; }
        else if (o[1] === 'mesure') { p.size = 'mesure'; p.dims = dimsRead(o[2]); i = 3; }
        for (; i < o.length; i += 2) {
          const k = o[i], v = o[i + 1];
          if (k === 'couleurs') { p.colors = true; i--; continue; }
          if (k === 'cadence') p.every = n(v) || 1000; else if (k === 'hasard') p.rand = n(v); else if (k === 'max') p.max = n(v); else if (k === 'nom' && v && !p.name) p.name = U(v);
        }
      } else if (p.t === 'lift' || p.t === 'turn') { p.name = U(o[0]); if (p.t === 'lift') p.floors = o[1] === 'etages' ? Math.max(2, Math.min(4, n(o[2]))) : 2; }
      else if (p.t === 'door') { p.name = U(o[0]); p.kind = o[1] === 'verrou' || o[1] === 'immat' ? o[1] : ''; }
      else if (p.t === 'light' || p.t === 'pal' || p.t === 'push' || p.t === 'stop') p.name = U(o[0]);
      else if (p.t === 'deco') p.kind = DECOS.indexOf(o[0]) >= 0 ? o[0] : 'cone';
      else if (p.t === 'div') { p.name = U(o[0]); p.side = o[1] === 'gauche' ? 'gauche' : 'droite'; }
      else if (p.t === 'sens') { p.name = U(o[1]); const r = o.slice(2); sensReadOpts(p, o[0], r); p.nf = r.indexOf('nf') >= 0; p.lvl = r.indexOf('haut') >= 0 ? 'haut' : r.indexOf('milieu') >= 0 ? 'milieu' : 'bas'; }
      else if (p.t === 'vfd') { p.name = U(o[0]); p.ramp = n(o[1]) || 2000; }
      else if (p.t === 'tank') { p.name = U(o[0]); p.prop = o.indexOf('prop') >= 0; p.pump = o.indexOf('pompe') >= 0; p.conso = o.indexOf('conso') >= 0; }
      else if (p.t !== 'bin') continue;
      sc.parts.push(p);
    }
    return sc;
  }

  // ---------- Géométrie (pour l'affichage et la main ; le cœur décide de ce qui est permis) ----------
  // Point (x, y) dans le repère d'une pièce : [le long, sur le côté (+ à droite)].
  function localOf(p, x, y) { const c = Math.cos((p.a || 0) * D2R), s = Math.sin((p.a || 0) * D2R), dx = x - p.x, dy = y - p.y; return [dx * c + dy * s, -dx * s + dy * c]; }
  function worldOf(p, a, l) { const c = Math.cos((p.a || 0) * D2R), s = Math.sin((p.a || 0) * D2R); return [p.x + a * c - l * s, p.y + a * s + l * c]; }
  // Courbe : centre, rayon, angle de départ (vu du centre) et balayage, en radians.
  function curveGeo(p) {
    const a = (p.a || 0) * D2R, sw = (p.sw || 90) * D2R, sg = sw >= 0 ? 1 : -1, r = p.r || 1;
    const cx = p.x - sg * r * Math.sin(a), cy = p.y + sg * r * Math.cos(a);
    return { cx, cy, r, sw, sg, phi0: a - sg * Math.PI / 2 };
  }
  // Point de la courbe à la fraction t (0 entrée, 1 sortie), décalé de l vers l'extérieur du virage.
  function curvePt2(g, t, l) { const ph = g.phi0 + t * g.sw, rr = g.r + (l || 0); return [g.cx + rr * Math.cos(ph), g.cy + rr * Math.sin(ph)]; }
  // Fraction t et décalage d'un point sur la courbe, ou null s'il est en dehors.
  function onCurve(p, x, y) {
    const g = curveGeo(p), d = Math.hypot(x - g.cx, y - g.cy);
    if (Math.abs(d - g.r) > 0.5) return null;
    let da = Math.atan2(y - g.cy, x - g.cx) - g.phi0;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    if (g.sg < 0) da = -da;
    if (da < -0.02 && Math.abs(g.sw) < 2 * Math.PI - 0.1) { if (da + 2 * Math.PI <= Math.abs(g.sw)) da += 2 * Math.PI; else return null; }
    const t = da / Math.abs(g.sw);
    return t < -0.01 || t > 1.01 ? null : { t: Math.max(0, Math.min(1, t)), l: d - g.r };
  }
  const OVER = new Set(['sens', 'stop', 'vfd', 'div']); // pièces posées sur un convoyeur
  const isMark = (p) => !!p && p.t === 'deco' && p.kind === 'marquage'; // marquage au sol : peut passer sous une pièce
  // La pièce couvre-t-elle le point (x, y) ?
  function covers(p, x, y) {
    if (!POSED(p)) return false;
    if (p.t === 'courbe') return !!onCurve(p, x, y);
    const [a, l] = localOf(p, x, y);
    if (p.t === 'conv') return Math.abs(a) <= (p.len || 1) / 2 && Math.abs(l) <= 0.5;
    if (OVER.has(p.t)) return Math.abs(a) <= 0.3 && Math.abs(l) <= 0.5;
    return Math.abs(a) <= 0.5 && Math.abs(l) <= 0.5;
  }
  // Pièces sous le point, de la plus visible à la moins visible : capteurs et butées, puis le plus haut, puis le marquage.
  function hitsAt(x, y) {
    const rank = (p) => (OVER.has(p.t) ? 3 : isMark(p) ? 0 : 1);
    return scene.parts.map((p, i) => i).filter((i) => covers(scene.parts[i], x, y))
      .sort((i, j) => rank(scene.parts[j]) - rank(scene.parts[i]) || (scene.parts[j].z || 0) - (scene.parts[i].z || 0));
  }
  // Bande sous le point : la pièce, le point ramené sur la ligne du milieu, la direction de la bande (degrés) et sa hauteur.
  function beltAt(x, y, alsoMach) {
    let best = null;
    scene.parts.forEach((p, i) => {
      if (!POSED(p)) return;
      if (p.t === 'conv' && covers(p, x, y)) { const [a] = localOf(p, x, y), w = worldOf(p, a, 0); if (!best || (p.z || 0) > best.z) best = { i, p, x: w[0], y: w[1], ang: p.a || 0, z: p.z || 0 }; }
      else if (p.t === 'courbe') { const o = onCurve(p, x, y); if (o) { const g = curveGeo(p), w = curvePt2(g, o.t, 0), ph = g.phi0 + o.t * g.sw; if (!best || (p.z || 0) > best.z) best = { i, p, x: w[0], y: w[1], ang: wrapDeg(ph * R2D + g.sg * 90), z: p.z || 0, curve: true }; } }
      else if (alsoMach && (p.t === 'lift' || p.t === 'turn') && covers(p, x, y)) { if (!best || (p.z || 0) >= best.z) best = { i, p, x: p.x, y: p.y, ang: p.a || 0, z: p.z || 0, mach: true }; }
    });
    return best;
  }
  // Bouts de bande (pour continuer une ligne) : position, direction de sortie, hauteur et moteur.
  function beltEnds() {
    const out = [];
    scene.parts.forEach((p) => {
      if (p.t === 'conv') { const L = (p.len || 1) / 2, e = worldOf(p, L, 0), s = worldOf(p, -L, 0); out.push({ x: e[0], y: e[1], a: p.a || 0, z: p.z || 0, name: p.name, end: true }, { x: s[0], y: s[1], a: wrapDeg((p.a || 0) + 180), z: p.z || 0, name: p.name, end: false }); }
      else if (p.t === 'courbe') { const g = curveGeo(p), e = curvePt2(g, 1, 0); out.push({ x: e[0], y: e[1], a: wrapDeg((p.a || 0) + (p.sw || 90)), z: p.z || 0, name: p.name, end: true }, { x: p.x, y: p.y, a: wrapDeg((p.a || 0) + 180), z: p.z || 0, name: p.name, end: false }); }
    });
    return out;
  }
  function indexScene() {
    const parts = scene.parts;
    runIo = {};
    IO.forEach((d, i) => { if (d.kind === 'motor') runIo[d.name] = { i, drive: false }; });
    // Variateur : il entraîne le moteur de la bande sur laquelle il est posé
    IO.forEach((d, i) => {
      const v = parts[d.part];
      if (d.kind !== 'dvit' || !v || !POSED(v)) return;
      const b = beltAt(v.x, v.y);
      if (b && b.p.name) runIo[b.p.name] = { i, drive: true };
    });
    for (const k of Object.keys(phase)) if (!runIo[k]) delete phase[k];
    for (const k of Object.keys(runIo)) if (phase[k] == null) phase[k] = 0;
  }
  const ioIndex = (name) => IO.findIndex((d) => d.name === name);
  // Porte à verrou retenue par son verrou : le cœur donne un bit par porte à verrou, dans l'ordre de la scène (1 : déverrouillée).
  const doorLocked = (p, st) => {
    if (p.kind !== 'verrou') return false;
    const k = scene.parts.filter((q) => q.t === 'door' && q.kind === 'verrou').findIndex((q) => q.name === p.name);
    return k >= 0 && !(((st[14] || 0) >> k) & 1);
  };
  const doorWord = (p, open, st) => (p.kind === 'immat' ? (open ? 'franchie' : 'libre') : open ? 'ouverte' : doorLocked(p, st) ? 'verrouillée' : 'fermée');

  // ---------- Synchronisation avec le cœur ----------
  let mode = 'sim', wantRun = true, progOk = false, sel = -1;
  let exo = null; // exercice en cours : { x, hints, won }
  let lecon = null; // leçon du prof en cours (voir 26-prof.js) : { x, hints, res, verdict, sol, scene, miss }
  let loadedSrc = '', paused = false, speed = 1, fault = null, fFound = 0, fTotal = 0, fTries = 0;
  const src = $('src');
  function compile(announce) {
    const [ok, msg] = send(X.load, src.value);
    progOk = ok;
    const m = $('loadMsg');
    m.textContent = ok ? (announce ? msg : '') : msg;
    m.className = ok ? 'okmsg' : 'err';
    if (ok && started && announce) fallNote = ''; // un programme chargé à la main et accepté : le mot sur la chute du cœur a fait son temps
    if (ok) { store.set(K_PROG, src.value); if (started) store.set('learnio.atelier.brouillon.v1', ''); loadedSrc = src.value; if (DET) detPost({ t: 'prog', text: src.value }); else histPush(src.value); }
    if (!ok) X.set_run(0);
    else if (mode === 'sim' && wantRun) X.set_run(1);
    if (ok && started && announce) atHmiFollow(); // noms changés dans l'atelier : l'écran opérateur suit
    return [ok, msg];
  }
  // Envoie la scène au cœur. Renvoie null si tout va bien, sinon le message d'erreur.
  function sync() {
    const [ok, msg] = send(X.load_scene, toText(scene));
    if (!ok) return msg;
    X.io_dump();
    IO = out().trim().split('\n').filter(Boolean).map((l) => { const f = l.split('\t'); return { name: f[0], input: f[1] === 'I', kind: f[2], part: parseInt(f[3], 10), int: f[4] === 'W' }; });
    indexScene(); layout(); buildTables(); buildDesk(); buildHmi(); buildSrcPanel(); buildDeskList(); refreshInspector(); endFault('');
    // Le cœur oublie les objectifs à chaque changement de scène : on les lui redonne, ou l'exercice s'arrête.
    if (exo && !send(X.load_goals, exo.x.conds)[0]) quitExo("La scène a changé et ne correspond plus à l'exercice : il est arrêté.");
    wireKey = '';
    const text = toText(scene);
    $('sceneText').value = text; store.set(K_SCENE, text); cartouche();
    $('gridW').value = fnum(scene.w); $('gridH').value = fnum(scene.h);
    const [pok, pmsg] = compile(false);
    buildHmiEdit(); // après le programme : la liste des variables vient de lui
    if (mode === 'edit') edMsg(pok ? '' : 'Le programme ne correspond plus à la scène. ' + pmsg, !pok);
    return null;
  }
  function edMsg(text, bad) { const m = $('edMsg'); m.textContent = text || ''; m.className = 'msg' + (bad && text ? ' err' : ''); }
  // Applique une modification ; si le cœur la refuse, on revient en arrière.
  const undo = [], redo = [];
  let started = false;
  function undoBtns() { $('bUndo').disabled = !undo.length; $('bRedo').disabled = !redo.length; }
  // Une entrée d'historique : le texte de la scène, et pour un renommage le programme et les schémas d'avant.
  const snapAll = (sceneText) => ({ s: sceneText, p: src.value, l: JSON.stringify(lad), g: JSON.stringify(graf), w: JSON.stringify(watch) });
  function pushUndo(text) {
    const e = typeof text === 'string' ? { s: text } : text, top = undo[undo.length - 1];
    if (!top || top.s !== e.s || e.p != null) { undo.push(e); if (undo.length > 80) undo.shift(); }
    redo.length = 0; undoBtns();
  }
  let lastEditErr = '';
  function edit(fn) {
    const snap = JSON.stringify(scene), selSnap = sel, before = toText(scene);
    fn();
    const e = sync();
    lastEditErr = e || '';
    if (e) { scene = JSON.parse(snap); sel = selSnap; sync(); edMsg(String(e).replace(/^Scène, ligne \d+ : /, 'Impossible : ') + (/[.!]$/.test(e) ? '' : '.'), true); return false; }
    if (toText(scene) !== before) pushUndo(before);
    return true;
  }
  // ---------- Renommer : la scène, le programme, le ladder et le GRAFCET d'un seul coup ----------
  // Le texte du programme est renommé par le cœur (commentaires, durées et membres .Q laissés intacts).
  function renameInProgram(pairs, text) {
    const head = pairs.map(([a, b]) => a + ' ' + b).join('\n');
    return send(X.rename_vars, head + '\n\n' + text);
  }
  function renameSchemas(pairs) {
    // Les commentaires suivent le nouveau nom
    pairs.forEach(([o, n]) => { if (comments[o]) { comments[n] = comments[o]; delete comments[o]; } }); store.set(K_CMT, JSON.stringify(comments));
    const map = new Map(pairs), rn = (n) => { if (!n) return n; const k = n.indexOf('.'), base = k < 0 ? n : n.slice(0, k); return map.has(base) ? map.get(base) + (k < 0 ? '' : n.slice(k)) : n; };
    lad.rungs.forEach((g) => { g.br.forEach((b) => ladEach(b, (c) => { c.n = rn(c.n); })); g.coil.n = rn(g.coil.n); });
    graf.steps.forEach((st0) => {
      st0.acts = st0.acts.map(rn);
      st0.tr.forEach((t) => { if (t.c) { const [ok, out2] = renameInProgram(pairs, t.c); if (ok) t.c = out2; } });
    });
    saveLad(); saveGraf(); grafReset();
    atOnRename(pairs); // les réseaux LAD/FBD de l'atelier suivent aussi
  }
  // Signaux d'une pièce ; pour une bande, ceux de son moteur (partagé par toutes les bandes du même nom).
  const ioOfPart = (i) => { const p = scene.parts[i]; return p && BELTS.has(p.t) ? IO.filter((d) => d.name === p.name).map((d) => d.name) : IO.filter((d) => d.part === i).map((d) => d.name); };
  // Renomme la pièce n° i (et ses entrées/sorties dérivées : V1_RENTRE, VF1_CMD...) partout.
  function renamePart(i, raw, say) {
    const target = scene.parts[i], v = String(raw || '').trim().toUpperCase();
    if (!target || !v || v === target.name) return false;
    const before = ioOfPart(i), prog0 = src.value, snap = snapAll(toText(scene));
    const progWasOk = progOk;
    const old = target.name;
    // Une bande : toutes les bandes du même moteur changent de nom ensemble.
    if (!edit(() => { if (BELTS.has(target.t)) scene.parts.forEach((q) => { if (BELTS.has(q.t) && q.name === old) q.name = v; }); else target.name = v; })) { say(lastEditErr, true); return false; }
    undo.pop(); // remplacé par une entrée qui garde aussi le programme
    const after = ioOfPart(i), pairs = before.map((a, k) => [a, after[k]]).filter((pr) => pr[1] && pr[0] !== pr[1]);
    if (pairs.length) {
      const [ok, out2] = renameInProgram(pairs, prog0);
      if (!ok) { setScene(snap.s); src.value = prog0; compile(false); say(out2, true); undoBtns(); return false; }
      src.value = out2; renameSchemas(pairs);
      if (hmiRename(pairs)) sync(); // l'écran opérateur aussi
    }
    pushUndo(snap);
    const [pok] = compile(false);
    if (mode === 'sim' && pok && wantRun) X.set_run(1);
    say('Renommé en ' + v + (pairs.length > 1 ? ' (avec ' + pairs.slice(1).map((pr) => pr[1]).join(', ') + ')' : '') + (progWasOk || pok ? ', dans la scène et dans le programme.' : '.') + (pok ? '' : ' Le programme contient encore une erreur, sans lien avec ce renommage.'), !pok);
    wireKey = '';
    return true;
  }
  // Renomme une variable interne du programme (VAR ... END_VAR).
  function renameMem(old, raw, say) {
    const v = String(raw || '').trim().toUpperCase();
    if (!v || v === old) return;
    if (IO.some((d) => d.name === v)) { say('« ' + v + ' » est déjà le nom d\'une entrée ou d\'une sortie de la scène.', true); return; }
    const prog0 = src.value, snap = snapAll(toText(scene));
    const [ok, out2] = renameInProgram([[old, v]], prog0);
    if (!ok) { say(out2, true); return; }
    src.value = out2;
    const [pok, msg] = compile(false);
    if (!pok) { src.value = prog0; compile(false); say(msg, true); return; }
    renameSchemas([[old, v]]); if (hmiRename([[old, v]])) sync(); pushUndo(snap);
    if (mode === 'sim' && wantRun) X.set_run(1);
    say(old + ' renommée en ' + v + ' dans le programme.', false);
  }
  function freeName(prefix) {
    const used = new Set(IO.map((d) => d.name).concat(scene.parts.map((p) => p.name).filter(Boolean)));
    for (let n = 1; n < 500; n++) if (!used.has(prefix + n) && !used.has(prefix + n + '_RENTRE') && !used.has(prefix + n + '_CMD') && !used.has(prefix + n + '_VE') && !used.has(prefix + n + '_M') && !used.has(prefix + n + '_EVAC')) return prefix + n;
    return prefix + '999';
  }

