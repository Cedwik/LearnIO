  // ---------- Modèles ----------
  const files = {};
  async function grab(path) {
    try { const r = await fetch(path + Q); if (r.ok) files[path] = (await r.text()).slice(0, 16000); } catch (e) { /* indisponible */ }
  }
  await Promise.all([].concat(
    ['tri', 'metal', 'variateur', 'hauteur', 'citerne', 'machines', 'securite', 'vide'].map((n) => grab('modeles/' + n + '.scene.txt')),
    ['tri', 'simple', 'compteur', 'metal', 'variateur', 'hauteur', 'citerne', 'machines', 'securite', 'vide'].map((n) => grab('exemples/' + n + '.txt')),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => grab('exercices/' + n + '.txt'))));
  const sceneFile = (n) => files['modeles/' + n + '.scene.txt'] || 'learnio-scene 1\ngrid 12 8\n';
  const progFile = (n) => files['exemples/' + n + '.txt'] || '// Écrivez votre programme ici.\n';

  // ---------- Modèle de la scène ----------
  const DIRS = ['E', 'S', 'O', 'N'];
  const DV = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] };
  const DLBL = { E: '→ est', S: '↓ sud', O: '← ouest', N: '↑ nord' };
  let scene = { w: 12, h: 8, parts: [] };
  let IO = [];           // entrées/sorties données par le cœur
  let grid = [], sensAt = [], stopAt = [], vfdAt = [], runOf = [], headOf = [], markAt = [], curveAt = [];
  const DECOS = ['barriere', 'rayonnage', 'armoire', 'cone', 'marquage'];
  // Étage d'un convoyeur (anciennes données : vrai = étage 1).
  const lvlOf = (p) => (p.up === true ? 1 : Math.max(0, Math.min(3, p.up | 0)));
  let runIo = []; // par tronçon : { i : entrée/sortie qui donne sa vitesse, drive : vrai si c'est un variateur }
  let nRuns = 0, phase = [];

  function toText(sc) {
    const L = ['learnio-scene 1', 'grid ' + sc.w + ' ' + sc.h];
    for (const p of sc.parts) {
      if (p.t === 'conv') L.push('conv ' + p.x + ' ' + p.y + ' ' + p.d + (p.name ? ' ' + p.name : '') + (p.rol ? ' rouleaux' : '') + (lvlOf(p) === 1 ? ' haut' : lvlOf(p) > 1 ? ' etage' + lvlOf(p) : ''));
      else if (p.t === 'src') L.push('src ' + p.x + ' ' + p.y + ' ' + p.d + ' ' + p.kind + (p.size && p.size !== 'moyen' ? ' ' + p.size : '') + (p.every && p.every !== 1000 ? ' cadence ' + p.every : '') + (p.rand ? ' hasard ' + p.rand : '') + (p.max ? ' max ' + p.max : '') + (p.name ? ' nom ' + p.name : '') + (p.colors ? ' couleurs' : ''));
      else if (p.t === 'lift' || p.t === 'turn') L.push(p.t + ' ' + p.x + ' ' + p.y + ' ' + p.d + ' ' + p.name + (p.t === 'lift' && p.floors > 2 ? ' etages ' + p.floors : ''));
      else if (p.t === 'light') L.push('light ' + p.x + ' ' + p.y + ' ' + p.name);
      else if (p.t === 'deco') L.push('deco ' + p.x + ' ' + p.y + ' ' + p.kind + ' ' + p.d);
      else if (p.t === 'aru') L.push('aru ' + p.name);
      else if (p.t === 'door') L.push('door ' + p.x + ' ' + p.y + ' ' + p.d + ' ' + p.name);
      else if (p.t === 'div') L.push('div ' + p.x + ' ' + p.y + ' ' + p.name + ' ' + (p.side === 'gauche' ? 'gauche' : 'droite'));
      else if (p.t === 'pal') L.push('pal ' + p.x + ' ' + p.y + ' ' + p.name);
      else if (p.t === 'bin') L.push('bin ' + p.x + ' ' + p.y);
      else if (p.t === 'push') L.push('push ' + p.x + ' ' + p.y + ' ' + p.d + ' ' + p.name);
      else if (p.t === 'sens') L.push('sens ' + p.x + ' ' + p.y + ' ' + p.kind + ' ' + p.name + (p.nf && p.kind !== 'las' ? ' nf' : '') + (p.lvl && p.lvl !== 'bas' && p.kind !== 'las' ? ' ' + p.lvl : ''));
      else if (p.t === 'vfd') L.push('vfd ' + p.x + ' ' + p.y + ' ' + p.name + ' ' + (p.ramp || 2000));
      else if (p.t === 'pot' || p.t === 'disp') L.push(p.t + ' ' + p.name);
      else if (p.t === 'stop') L.push('stop ' + p.x + ' ' + p.y + ' ' + p.name);
      else if (p.t === 'tank') L.push('tank ' + p.x + ' ' + p.y + ' ' + p.name + (p.prop ? ' prop' : '') + (p.pump ? ' pompe' : '') + (p.conso ? ' conso' : ''));
      else L.push(p.t + ' ' + p.color + ' ' + p.name);
    }
    return L.join('\n') + '\n';
  }
  // Lit un texte déjà vérifié par le cœur.
  function fromText(text) {
    const sc = { w: 12, h: 8, parts: [] };
    const n = (s) => parseInt(s, 10) || 0;
    const D = (s) => (s === 'W' ? 'O' : s);
    const U = (s) => String(s).toUpperCase();
    for (const line of text.split('\n')) {
      const t = line.trim().split(/\s+/);
      if (!t[0] || t[0][0] === '#') continue;
      if (t[0] === 'grid') { sc.w = n(t[1]); sc.h = n(t[2]); }
      else if (t[0] === 'conv') {
        // Dans l'ordre, comme le cœur : un mot-clé déjà lu redevient un nom (« rouleaux rouleaux »).
        // up : étage (0 au sol, 1 à 3)
        const p = { t: 'conv', x: n(t[1]), y: n(t[2]), d: D(t[3]), rol: false, up: 0 };
        const LV = { haut: 1, etage1: 1, etage2: 2, etage3: 3 };
        for (const v of t.slice(4)) { if (v === 'rouleaux' && !p.rol) p.rol = true; else if (LV[v] && !p.up) p.up = LV[v]; else if (!p.name) p.name = U(v); }
        sc.parts.push(p);
      }
      else if (t[0] === 'src') {
        const p = { t: 'src', x: n(t[1]), y: n(t[2]), d: D(t[3]), kind: t[4], size: 'moyen', every: 1000, rand: 0, max: 0 };
        let i = 5;
        if (['petit', 'moyen', 'grand', 'varie'].indexOf(t[5]) >= 0) { p.size = t[5]; i = 6; }
        for (; i < t.length; i += 2) {
          const k = t[i], v = t[i + 1];
          if (k === 'couleurs') { p.colors = true; i--; continue; }
          if (k === 'cadence') p.every = n(v) || 1000; else if (k === 'hasard') p.rand = n(v); else if (k === 'max') p.max = n(v); else if (k === 'nom' && v && !p.name) p.name = U(v);
        }
        sc.parts.push(p);
      }
      else if (t[0] === 'lift' || t[0] === 'turn') sc.parts.push(Object.assign({ t: t[0], x: n(t[1]), y: n(t[2]), d: D(t[3]), name: U(t[4]) }, t[0] === 'lift' ? { floors: t[5] === 'etages' ? Math.max(2, Math.min(4, n(t[6]))) : 2 } : {}));
      else if (t[0] === 'light') sc.parts.push({ t: 'light', x: n(t[1]), y: n(t[2]), name: U(t[3]) });
      else if (t[0] === 'deco') sc.parts.push({ t: 'deco', x: n(t[1]), y: n(t[2]), kind: DECOS.indexOf(t[3]) >= 0 ? t[3] : 'cone', d: D(t[4]) });
      else if (t[0] === 'aru') sc.parts.push({ t: 'aru', name: U(t[1]) });
      else if (t[0] === 'door') sc.parts.push({ t: 'door', x: n(t[1]), y: n(t[2]), d: D(t[3]), name: U(t[4]) });
      else if (t[0] === 'div') sc.parts.push({ t: 'div', x: n(t[1]), y: n(t[2]), name: U(t[3]), side: t[4] === 'gauche' ? 'gauche' : 'droite' });
      else if (t[0] === 'pal') sc.parts.push({ t: 'pal', x: n(t[1]), y: n(t[2]), name: U(t[3]) });
      else if (t[0] === 'bin') sc.parts.push({ t: 'bin', x: n(t[1]), y: n(t[2]) });
      else if (t[0] === 'push') sc.parts.push({ t: 'push', x: n(t[1]), y: n(t[2]), d: D(t[3]), name: U(t[4]) });
      else if (t[0] === 'sens') sc.parts.push({ t: 'sens', x: n(t[1]), y: n(t[2]), kind: t[3], name: U(t[4]), nf: t.slice(5).indexOf('nf') >= 0, lvl: t.slice(5).indexOf('haut') >= 0 ? 'haut' : t.slice(5).indexOf('milieu') >= 0 ? 'milieu' : 'bas' });
      else if (t[0] === 'vfd') sc.parts.push({ t: 'vfd', x: n(t[1]), y: n(t[2]), name: U(t[3]), ramp: n(t[4]) || 2000 });
      else if (t[0] === 'pot' || t[0] === 'disp') sc.parts.push({ t: t[0], name: U(t[1]) });
      else if (t[0] === 'stop') sc.parts.push({ t: 'stop', x: n(t[1]), y: n(t[2]), name: U(t[3]) });
      else if (t[0] === 'tank') { const o = t.slice(4); sc.parts.push({ t: 'tank', x: n(t[1]), y: n(t[2]), name: U(t[3]), prop: o.indexOf('prop') >= 0, pump: o.indexOf('pompe') >= 0, conso: o.indexOf('conso') >= 0 }); }
      else if (t[0] === 'btn' || t[0] === 'lamp') sc.parts.push({ t: t[0], color: t[1], name: U(t[2]) });
    }
    return sc;
  }
  function indexScene() {
    const { w, h, parts } = scene, N = w * h;
    grid = new Array(N).fill(-1); sensAt = Array.from({ length: N }, () => []); stopAt = new Array(N).fill(-1); vfdAt = new Array(N).fill(-1);
    runOf = new Array(N).fill(-1); headOf = new Array(N).fill(-1); markAt = new Array(N).fill(-1); curveAt = new Array(N).fill(0);
    parts.forEach((p, i) => {
      if (p.x == null) return;
      const g = p.y * w + p.x;
      if (p.t === 'sens') sensAt[g].push(i); else if (p.t === 'stop' || p.t === 'div') stopAt[g] = i; /* butée ou aiguillage : un seul par case */ else if (p.t === 'vfd') vfdAt[g] = i;
      else if (p.t === 'deco' && p.kind === 'marquage') markAt[g] = i; else grid[g] = i;
    });
    const beltAt = (x, y, d, up) => x >= 0 && y >= 0 && x < w && y < h && grid[y * w + x] >= 0 && parts[grid[y * w + x]].t === 'conv' && parts[grid[y * w + x]].d === d && lvlOf(parts[grid[y * w + x]]) === lvlOf({ up });
    const partAt = (x, y) => (x >= 0 && y >= 0 && x < w && y < h && grid[y * w + x] >= 0 ? parts[grid[y * w + x]] : null);
    // Virages, comme le cœur : rien derrière qui pousse tout droit, et un seul convoyeur sur le côté qui pointe vers la case.
    // curveAt : +1 ou -1, côté d'où arrivent les caisses (repère de la case : l = -ox·dy + oy·dx).
    parts.forEach((p) => {
      if (p.t !== 'conv') return;
      const v = DV[p.d], b = partAt(p.x - v[0], p.y - v[1]);
      if (b && ((b.t === 'conv' && b.d === p.d && lvlOf(b) === lvlOf(p)) || b.t === 'lift' || b.t === 'turn' || b.t === 'src')) return;
      let side = 0, feeds = 0;
      for (const s of [1, -1]) {
        const nx = p.x - v[1] * s, ny = p.y + v[0] * s, q = partAt(nx, ny);
        if (q && q.t === 'conv' && lvlOf(q) === lvlOf(p) && nx + DV[q.d][0] === p.x && ny + DV[q.d][1] === p.y) { feeds++; side = s; }
      }
      if (feeds === 1) curveAt[p.y * w + p.x] = side;
    });
    nRuns = 0;
    parts.forEach((p, i) => {
      if (p.t !== 'conv') return;
      const v = DV[p.d];
      if (beltAt(p.x - v[0], p.y - v[1], p.d, p.up)) return;
      let x = p.x, y = p.y;
      while (beltAt(x, y, p.d, p.up)) { runOf[y * w + x] = nRuns; headOf[y * w + x] = i; x += v[0]; y += v[1]; }
      nRuns++;
    });
    if (phase.length !== nRuns) phase = new Array(nRuns).fill(0);
    runIo = new Array(nRuns).fill(null);
    IO.forEach((d, i) => {
      const pt = parts[d.part];
      if ((d.kind === 'motor' || d.kind === 'dvit') && pt && pt.x != null) { const r = runOf[pt.y * w + pt.x]; if (r >= 0) runIo[r] = { i, drive: d.kind === 'dvit' }; }
    });
  }
  const ioIndex = (name) => IO.findIndex((d) => d.name === name);

  // ---------- Synchronisation avec le cœur ----------
  let mode = 'sim', wantRun = true, progOk = false, sel = -1;
  let exo = null; // exercice en cours : { x, hints, won }
  let loadedSrc = '', paused = false, speed = 1, fault = null, fFound = 0, fTotal = 0, fTries = 0;
  const src = $('src');
  function compile(announce) {
    const [ok, msg] = send(X.load, src.value);
    progOk = ok;
    const m = $('loadMsg');
    m.textContent = ok ? (announce ? msg : '') : msg;
    m.className = ok ? 'okmsg' : 'err';
    if (ok) { store.set(K_PROG, src.value); loadedSrc = src.value; if (DET) detPost({ t: 'prog', text: src.value }); else histPush(src.value); }
    if (!ok) X.set_run(0);
    else if (mode === 'sim' && wantRun) X.set_run(1);
    return [ok, msg];
  }
  // Envoie la scène au cœur. Renvoie null si tout va bien, sinon le message d'erreur.
  function sync() {
    const [ok, msg] = send(X.load_scene, toText(scene));
    if (!ok) return msg;
    X.io_dump();
    IO = out().trim().split('\n').filter(Boolean).map((l) => { const f = l.split('\t'); return { name: f[0], input: f[1] === 'I', kind: f[2], part: parseInt(f[3], 10), int: f[4] === 'W' }; });
    scene.parts.forEach((p) => { if (p.t === 'conv') delete p.name; });
    IO.forEach((d) => { if (d.kind === 'motor' && scene.parts[d.part]) scene.parts[d.part].name = d.name; });
    indexScene(); layout(); buildTables(); buildDesk(); buildSrcPanel(); buildDeskList(); refreshInspector(); endFault('');
    // Le cœur oublie les objectifs à chaque changement de scène : on les lui redonne, ou l'exercice s'arrête.
    if (exo && !send(X.load_goals, exo.x.conds)[0]) quitExo("La scène a changé et ne correspond plus à l'exercice : il est arrêté.");
    wireKey = '';
    const text = toText(scene);
    $('sceneText').value = text; store.set(K_SCENE, text);
    $('gridW').value = String(scene.w); $('gridH').value = String(scene.h);
    const [pok, pmsg] = compile(false);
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
    if (e) { scene = JSON.parse(snap); sel = selSnap; sync(); edMsg(e, true); return false; }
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
    saveLad(); saveGraf();
  }
  const ioOfPart = (i) => IO.filter((d) => d.part === i).map((d) => d.name);
  // Renomme la pièce n° i (et ses entrées/sorties dérivées : V1_RENTRE, VF1_CMD...) partout.
  function renamePart(i, raw, say) {
    const target = scene.parts[i], v = String(raw || '').trim().toUpperCase();
    if (!target || !v || v === target.name) return false;
    const before = ioOfPart(i), prog0 = src.value, snap = snapAll(toText(scene));
    const progWasOk = progOk;
    if (!edit(() => { target.name = v; })) { say(lastEditErr, true); return false; }
    undo.pop(); // remplacé par une entrée qui garde aussi le programme
    const after = ioOfPart(i), pairs = before.map((a, k) => [a, after[k]]).filter((pr) => pr[1] && pr[0] !== pr[1]);
    if (pairs.length) {
      const [ok, out2] = renameInProgram(pairs, prog0);
      if (!ok) { setScene(snap.s); src.value = prog0; compile(false); say(out2, true); undoBtns(); return false; }
      src.value = out2; renameSchemas(pairs);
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
    renameSchemas([[old, v]]); pushUndo(snap);
    if (mode === 'sim' && wantRun) X.set_run(1);
    say(old + ' renommée en ' + v + ' dans le programme.', false);
  }
  function freeName(prefix) {
    const used = new Set(IO.map((d) => d.name).concat(scene.parts.map((p) => p.name).filter(Boolean)));
    for (let n = 1; n < 500; n++) if (!used.has(prefix + n) && !used.has(prefix + n + '_RENTRE') && !used.has(prefix + n + '_CMD') && !used.has(prefix + n + '_VE') && !used.has(prefix + n + '_M') && !used.has(prefix + n + '_EVAC')) return prefix + n;
    return prefix + '999';
  }

