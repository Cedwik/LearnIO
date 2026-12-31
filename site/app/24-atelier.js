  // ---------- Atelier de programmation : la fenêtre plein écran ----------
  // À gauche l'arbre du projet, au centre le bloc ouvert (interface + code), à droite les instructions,
  // en bas les informations (erreurs cliquables). « Compiler » vérifie sans toucher à l'automate ;
  // « Charger » envoie le programme ; « Visualiser » montre les états en direct dans le bloc ouvert.
  const K_DRAFT = 'learnio.atelier.brouillon.v1';
  let atOpen = false, atCur = 0, atView = 'block', atMon = false, atMap = null, atText = '', atSeen = null, atChk = 0, atMonInst = '';
  const atUndoS = [], atRedoS = [];
  let atLastSnap = 0, atLoadedKey = null, atLoadedBuilt = '';
  let atShown = ''; // vue et bloc affichés au dernier rendu complet (pour garder la position de défilement)

  // Noms connus (complétion, couleurs) : E/S, table des variables, blocs, interface du bloc ouvert
  function atKnownNames() {
    const b = atProj && atProj.blocks[atCur];
    return {
      io: new Set(IO.map((d) => d.name)),
      glob: new Set(IO.map((d) => d.name).concat(atProj ? atProj.tags.map((d) => d.n).concat(atProj.dbs.map((d) => d.name)) : [])),
      data: atProj ? atPaths(atProj).map((d) => d[0]).concat(atLocalPaths(atProj, b).map((d) => d[0])) : [], // champs : DB_LIGNE.CONSIGNE, M.VITESSE
      loc: new Set(b ? b.iface.map((d) => d.n) : []),
      blk: new Set(atProj ? atProj.blocks.filter((x) => x.kind !== 'OB').map((x) => x.name) : []),
    };
  }
  function atFillNames() {
    const n = atKnownNames(), all = [...n.loc].map((x) => '#' + x).concat([...n.glob], n.data);
    // Membres utiles : sorties des temporisations, compteurs et instances
    const insts = (atProj.tags.concat(atProj.blocks[atCur] ? atProj.blocks[atCur].iface : [])).filter((d) => AT_BASE.indexOf(d.t) >= 4 || atBlockKind(d.t) === 'FB');
    insts.forEach((d) => { if (['TON', 'TOF', 'TP'].indexOf(d.t) >= 0) all.push(d.n + '.Q', d.n + '.ET'); else if (d.t === 'CTU' || d.t === 'CTD') all.push(d.n + '.Q', d.n + '.CV'); else if (d.t === 'R_TRIG' || d.t === 'F_TRIG') all.push(d.n + '.Q'); else { const fb = atProj.blocks.find((x) => x.name === d.t); if (fb) fb.iface.filter((v) => v.s === 'OUT').forEach((v) => all.push(d.n + '.' + v.n)); } });
    fillList('atNames', all.slice(0, 400));
  }

  // ---------- Historique des modifications de l'atelier ----------
  function atSnap(coalesce) {
    const now = Date.now();
    if (coalesce && now - atLastSnap < 1500) return;
    atLastSnap = now;
    atUndoS.push(JSON.stringify(atProj)); if (atUndoS.length > 80) atUndoS.shift();
    atRedoS.length = 0; atUndoBtns();
  }
  function atRestore(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(atProj));
    try { atProj = JSON.parse(from.pop()); } catch (e) { return; }
    if (atCur >= atProj.blocks.length) atCur = 0;
    atSel = null; atCommit(); atRender(true); atUndoBtns();
  }
  const atUndoBtns = () => { $('atUndo').disabled = !atUndoS.length; $('atRedo').disabled = !atRedoS.length; };

  // ---------- Texte du programme ----------
  // Le texte suit le projet ; le texte chargé dans l'automate ne change qu'avec « Charger ».
  function atCommit() {
    const r = atBuild(atProj);
    atText = r.text; atMap = r.map; src.value = atText; atSeen = atText;
    store.set(K_DRAFT, atText.length <= PROG_MAX ? atText : '');
    atStatus(); clearTimeout(atChk); atChk = setTimeout(atCheck, 350);
  }
  // Relit le texte s'il a changé ailleurs (modèle, exercice, historique, renommage, page Programme)
  function atSync(force) {
    if (!force && atProj && src.value === atSeen) return false;
    if (atSeen !== null && src.value !== atSeen) store.set(K_DRAFT, ''); // changé ailleurs : le brouillon n'a plus cours
    atProj = atParse(src.value); atSeen = src.value;
    atProj.blocks.forEach((b) => {
      if (!b.edited) return;
      delete b.edited;
      atInfo('Le texte du bloc ' + b.name + ' ne correspond plus à son schéma (il a été modifié en dehors de l\'atelier). Il s\'ouvre donc en SCL, tel que l\'automate l\'exécute. Pour le revoir en schéma : Langage, puis LAD ou FBD.', 'err');
    });
    if (atProj.stale) { delete atProj.stale; atInfo('Ce programme vient d\'une version précédente de Learn I/O : le texte produit par un de ses schémas a été corrigé depuis. « Charger » applique la correction.', 'sub'); }
    const r = atBuild(atProj); atText = r.text; atMap = r.map;
    if (atCur >= atProj.blocks.length || force) atCur = atProj.blocks.findIndex((b) => b.kind === 'OB');
    if (atCur < 0) atCur = 0;
    atSel = null; atUndoS.length = 0; atRedoS.length = 0;
    return true;
  }
  // Le programme de l'automate est-il celui de l'atelier ?
  let atLoadedStale = false; // le texte chargé vient d'une version précédente et ne serait plus produit tel quel
  function atLoadedText() {
    if (atLoadedKey !== loadedSrc) { atLoadedKey = loadedSrc; const p = loadedSrc ? atParse(loadedSrc) : null; atLoadedStale = !!(p && p.stale); atLoadedBuilt = p ? atBuild(p).text : ''; }
    return atLoadedBuilt;
  }
  const atSame = () => progOk && atText === atLoadedText() && !atLoadedStale;
  // Même code pour l'automate ? Un commentaire, un titre de réseau ou le passage de LAD à FBD ne changent rien à ce qui
  // s'exécute : la visualisation reste alors juste, même si le texte est « à charger ».
  const atCodeA = [null, ''], atCodeB = [null, ''];
  const atCodeOf = (cache, text) => { if (cache[0] !== text) { cache[0] = text; cache[1] = atCode(text.split('\n')); } return cache[1]; };
  // atEquiv : le bloc SCL chargé vient d'être converti en schéma, sans autre modification. La conversion garde le sens du
  // programme : le schéma montre donc bien ce que l'automate exécute, jusqu'à la première retouche.
  let atEquiv = null;
  const atSameCode = () => { const lt = atLoadedText(); return progOk && !atLoadedStale && (atCodeOf(atCodeA, atText) === atCodeOf(atCodeB, lt) || !!(atEquiv && atEquiv.text === atText && atEquiv.loaded === loadedSrc)); };
  // Barre d'erreur : l'erreur de vérification d'abord, sinon l'arrêt de l'automate pendant la marche
  let atRunErr = '';
  function atErrPaint() {
    const e = $('atErrBar'); if (!e) return;
    e.textContent = atErr ? '✕ ' + atErrText(atErr.msg, atErr.where) : atRunErr ? '✕ Arrêt pendant la marche : ' + atRunErr : '✓ Aucune erreur';
    e.className = 'at-errbar ' + (atErr || atRunErr ? 'bad' : 'ok');
  }
  function atStatus() {
    const s = $('atState'); if (!s) return;
    // L'état vient de l'automate lui-même : après une erreur pendant la marche (division par zéro...), il est en STOP
    const st = state(), error = st[1] > 0.5;
    let em = ''; if (error) { X.error_dump(); em = out(); }
    if (em !== atRunErr) { atRunErr = em; atErrPaint(); if (em) atInfo('L\'automate s\'est arrêté pendant la marche : ' + em, 'err', atErrWhere(em)); }
    const same = atSame();
    s.textContent = error ? '● Arrêté sur une erreur' : same ? '● Chargé dans l\'automate' : '● Modifié : à charger';
    s.className = 'at-state ' + (error ? 'bad' : same ? 'ok' : 'todo');
    const run = mode === 'sim' && st[0] > 0.5;
    $('atRun').setAttribute('aria-pressed', String(run)); $('atStop').setAttribute('aria-pressed', String(!run));
  }

  // ---------- Informations (en bas) ----------
  let atMsgs = [];
  function atInfo(text, kind, where) {
    atMsgs.unshift({ text, kind: kind || 'sub', where, at: new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) });
    atMsgs = atMsgs.slice(0, 30); atInfoRender();
  }
  function atInfoRender() {
    const L = $('atInfoList'); if (!L) return; L.textContent = '';
    atMsgs.forEach((m, j) => {
      const row = mk(m.where ? 'button' : 'div', 'at-msg ' + m.kind + (j % 2 ? ' alt' : ''));
      row.appendChild(mk('span', 'sub mono', m.at)); row.appendChild(mk('span', null, m.text));
      if (m.where) { row.appendChild(mk('span', 'sub', 'aller à l\'erreur →')); row.addEventListener('click', () => atGo(m.where)); }
      L.appendChild(row);
    });
  }
  // Erreur du cœur « Ligne N : ... » → où est-ce dans le projet ?
  function atErrWhere(msg) {
    const m = /^Ligne (\d+)/.exec(msg || ''); if (!m || !atMap) return null;
    return atWhere(atMap, parseInt(m[1], 10));
  }
  function atErrText(msg, w) {
    const rest = String(msg).replace(/^Ligne \d+ : /, '');
    if (!w) return msg;
    if (w.tags) return 'Table des variables API : ' + rest;
    if (w.data) { const d = atProj[w.data][w.i]; return (w.data === 'dbs' ? 'Bloc de données ' : 'Type ') + (d ? d.name : '') + ' : ' + rest; }
    const b = atProj.blocks[w.block]; if (!b) return msg;
    const nm = atBlockLabel(b, w.block);
    if (w.iface) return nm + ', interface : ' + rest;
    if (w.net != null) return nm + ', réseau ' + (w.net + 1) + ' : ' + rest;
    return nm + ', ligne ' + w.line + ' : ' + rest;
  }
  function atGo(w) {
    if (w.tags) { atView = 'tags'; atRender(true); return; }
    if (w.data) { atView = w.data; atData = w.i; atRender(true); return; }
    if (w.block == null || !atProj.blocks[w.block]) return;
    atView = 'block'; atCur = w.block; atSel = w.net != null ? { net: w.net } : null; atRender(true);
    const b = atProj.blocks[atCur];
    setTimeout(() => {
      if (b.lang === 'SCL' && w.line && atScl) atScl.goLine(w.line);
      else if (w.net != null) { const c = document.querySelectorAll('#atBody .net')[w.net]; if (c) c.scrollIntoView({ block: 'center' }); }
      else if (w.iface) { const d = $('atIfaceBox'); if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } }
    }, 30);
  }
  // Une FC n'a pas de mémoire : le front (P ou N) d'un de ses réseaux garde son état dans une variable cachée, commune à
  // tous ses appels. Exécutée plusieurs fois par cycle, elle verrait de faux fronts (un bouton tenu compterait à chaque
  // cycle). On le refuse, en le disant : un FB, lui, a une mémoire par instance. Rend null, ou { block, net, msg }.
  function atFcEdges(proj) {
    const fcs = proj.blocks.filter((b) => b.kind === 'FC' && b.lang !== 'SCL' && b.nets.some((nt) => atEdges(nt.s)));
    if (!fcs.length) return null;
    const isBlock = (n) => proj.blocks.some((x) => x.name === n);
    const typeOf = (b, inst) => { const d = b.iface.find((x) => x.n === inst) || proj.tags.find((x) => x.n === inst); return d ? d.t : ''; };
    // appels écrits dans chaque bloc : nom du bloc appelé → nombre
    const calls = new Map();
    proj.blocks.forEach((b) => {
      const c = new Map(), add = (n) => { if (isBlock(n)) c.set(n, (c.get(n) || 0) + 1); };
      if (b.lang === 'SCL') {
        const code = String(b.body || '').replace(/\/\/.*$/gm, '').replace(/\(\*[\s\S]*?\*\)/g, ' ').toUpperCase(), re = /(^|[^A-Z0-9_.])[#"]?([A-Z_][A-Z0-9_]*)"?\s*\(/g;
        let m; while ((m = re.exec(code))) add(isBlock(m[2]) ? m[2] : typeOf(b, m[2]));
      } else b.nets.forEach((nt) => nt.o.forEach((o) => { if (o.k === 'box' && o.f === 'CALL' && o.b) add(o.b); }));
      calls.set(b.name, c);
    });
    const memo = new Map();
    const runs = (name, depth) => { // nombre d'exécutions du bloc par cycle
      if (memo.has(name)) return memo.get(name);
      const b = proj.blocks.find((x) => x.name === name); if (!b || depth > 12) return 0;
      let n = b.kind === 'OB' ? 1 : 0;
      if (b.kind !== 'OB') proj.blocks.forEach((c) => { const k = calls.get(c.name).get(name) || 0; if (k && c.name !== name) n += k * runs(c.name, depth + 1); });
      memo.set(name, n); return n;
    };
    for (const f of fcs) {
      const n = runs(f.name, 0);
      if (n > 1) return { block: proj.blocks.indexOf(f), net: f.nets.findIndex((nt) => atEdges(nt.s)), msg: 'ce réseau détecte un front (P ou N), et la fonction ' + f.name + ' peut s\'exécuter ' + n + ' fois par cycle : la mémoire du front serait commune à tous ses appels, et un signal tenu compterait à chaque cycle. Faites-en un FB : chaque instance a sa propre mémoire' };
    }
    return null;
  }
  let atErr = null; // { where, msg } de la dernière vérification
  function atCheck() {
    let [ok, msg] = send(X.export_scl, atText);
    atErr = ok ? null : { msg, where: atErrWhere(msg) };
    if (ok) { const fe = atFcEdges(atProj); if (fe) { ok = false; atErr = { msg: fe.msg, where: { block: fe.block, net: fe.net } }; } }
    sclErrLine = atErr && atErr.where && atErr.where.block === atCur && atErr.where.line && atProj.blocks[atCur].lang === 'SCL' ? atErr.where.line : 0;
    atErrPaint();
    if (atScl) atScl.paint(null);
    document.querySelectorAll('#atBody .net').forEach((c, k) => c.classList.toggle('bad', !!(atErr && atErr.where && atErr.where.block === atCur && atErr.where.net === k)));
    document.querySelectorAll('#atTree .tb').forEach((t) => t.classList.toggle('bad', !!(atErr && atErr.where && (atErr.where.data ? atErr.where.data + ':' + atErr.where.i === t.dataset.d : String(atErr.where.block) === t.dataset.b))));
    return ok;
  }
  function atCompile() {
    const ok = atCheck();
    if (ok) atInfo('Compilation terminée : aucune erreur (' + atProj.blocks.length + ' bloc' + (atProj.blocks.length > 1 ? 's' : '') + ').', 'ok');
    else atInfo(atErrText(atErr.msg, atErr.where), 'err', atErr.where);
    return ok;
  }
  function atLoad() {
    src.value = atText; atSeen = atText;
    if (!atCompile()) { atInfo('Rien n\'a été chargé : corrigez d\'abord l\'erreur. L\'automate garde l\'ancien programme.', 'err'); return; }
    const [ok, msg] = compile(true);
    atInfo(ok ? 'Chargé dans l\'automate. ' + msg : msg, ok ? 'ok' : 'err', ok ? null : atErrWhere(msg));
    if (ok) store.set(K_DRAFT, '');
    atStatus();
    if (ok && lecon) profCheck(true); // en leçon : le prof essaie le programme qui vient d'être chargé
  }

  // ---------- Renommages ----------
  function atRenameNets(proj, pairs) {
    const map = new Map(pairs);
    const rn = (v) => {
      if (!v) return v;
      const m = /^([#"]?)([A-Z_][A-Z0-9_]*)("?)(.*)$/.exec(v); if (!m || !map.has(m[2])) return v;
      return m[1] + map.get(m[2]) + m[3] + m[4];
    };
    // Un calcul (boîte CALCULATE) : chaque nom du texte, sauf un membre (T1.ET), une durée (T#2S) ou un nombre en base (16#FF)
    const rnExpr = (v) => String(v).replace(/([#"]?)([A-Z_][A-Z0-9_]*)("?)/g, (m, a, n, c, at, all) => {
      const prev = at > 0 ? all[at - 1] : '', next = all[at + m.length] || '';
      if (prev === '.' || /[A-Z0-9_#"]/.test(prev) || next === '#' || !map.has(n)) return m;
      return a + map.get(n) + c;
    });
    const walk = (list) => list.forEach((e) => { if (e.k === 'par') e.br.forEach(walk); else { if (e.v) e.v = rn(e.v); if (e.a) e.a = rn(e.a); if (e.b) e.b = rn(e.b); } });
    proj.blocks.forEach((b) => b.nets.forEach((nt) => { walk(nt.s); nt.o.forEach((o) => { if (o.v) o.v = rn(o.v); if (o.i) o.i = rn(o.i); if (o.q) o.q = rn(o.q); if (o.b) o.b = rn(o.b); Object.keys(o.p || {}).forEach((k) => { o.p[k] = k === 'EXPR' ? rnExpr(o.p[k]) : rn(o.p[k]); }); }); }));
  }
  // Après un renommage fait par la scène (le texte est déjà renommé) : les réseaux suivent.
  function atOnRename(pairs) {
    const p = atParse(src.value, { trust: true }); // le texte vient d'être renommé, les réseaux pas encore
    if (!p.blocks.some((b) => b.nets.length)) return;
    atRenameNets(p, pairs);
    src.value = atBuild(p).text;
  }
  // Renomme partout (texte, réseaux, appels) depuis l'atelier
  function atRenameAll(pairs) {
    const [ok, out2] = renameInProgram(pairs, atText);
    if (!ok) { atInfo(out2, 'err'); return false; }
    atSnap();
    const keep = atProj.blocks[atCur] ? atProj.blocks[atCur].name : '';
    const p = atParse(out2, { trust: true }); atRenameNets(p, pairs);
    atProj = p; const k = p.blocks.findIndex((b) => b.name === (new Map(pairs).get(keep) || keep)); atCur = k >= 0 ? k : 0;
    hmiNote(pairs);
    pairs.forEach(([a, b2]) => { if (comments[a]) { comments[b2] = comments[a]; delete comments[a]; } }); store.set(K_CMT, JSON.stringify(comments));
    atCommit(); atRender(true); return true;
  }

  // ---------- Dessin de l'atelier ----------
  const atBlockNum = (b, k) => { const same = atProj.blocks.slice(0, k + 1).filter((x) => x.kind === b.kind); return b.kind === 'OB' ? (same.length === 1 ? 1 : 123 + same.length - 1) : same.length; };
  const atBlockLabel = (b, k) => (b.kind === 'OB' && b.name === 'MAIN' ? 'Main' : b.name) + ' [' + b.kind + atBlockNum(b, k) + ']';
  let atScl = null;
  function atRender(full) {
    if (!atOpen) return;
    const b = atProj.blocks[atCur];
    // Arbre du projet
    const T = $('atTree'); T.textContent = '';
    T.appendChild(mk('div', 'at-th', 'Blocs de programme'));
    atProj.blocks.forEach((x, k) => {
      const it = mk('button', 'tb' + (k % 2 ? ' alt' : '') + (atView === 'block' && k === atCur ? ' cur' : ''));
      it.dataset.b = String(k);
      it.appendChild(mk('span', 'ico ' + x.kind.toLowerCase(), x.kind));
      it.appendChild(mk('span', 'nm', atBlockLabel(x, k)));
      it.appendChild(mk('span', 'sub', x.lang));
      it.addEventListener('click', () => { atView = 'block'; atCur = k; atSel = null; atMonInst = ''; atRender(true); });
      T.appendChild(it);
    });
    const add = mk('button', 'tb add', '＋ Ajouter un nouveau bloc'); add.addEventListener('click', () => { atView = 'new'; atRender(true); }); T.appendChild(add);
    if (!DET) { const ti = mk('button', 'tb add', '📂 Ouvrir un programme TIA'); ti.addEventListener('click', tiaShow); T.appendChild(ti); }
    T.appendChild(mk('div', 'at-th', 'Données'));
    const tg = mk('button', 'tb' + (atView === 'tags' ? ' cur' : ''), 'Variables API'); tg.prepend(mk('span', 'ico tag', '▦')); tg.addEventListener('click', () => { atView = 'tags'; atRender(true); }); T.appendChild(tg);
    const fw2 = mk('button', 'tb alt', 'Table de forçage ↗'); fw2.prepend(mk('span', 'ico tag', '◉')); fw2.addEventListener('click', () => { atClose(); const tb = document.querySelector('.tabs [data-tab=watch]'); if (tb) { tb.click(); $('tab-watch').scrollIntoView({ block: 'nearest' }); } }); T.appendChild(fw2);
    atDataTree(T);
    if (atErr) atCheck();
    if ((atView === 'dbs' || atView === 'types') && !atProj[atView][atData]) atView = 'block'; // supprimé, ou annulé
    // Centre
    const H = $('atHead'), I = $('atIface'), P = $('atProps'), B = $('atBody'), R = $('atInstr');
    if (!full && atView === 'block' && b && b.lang !== 'SCL') { atBodyRender(b); atProps(b); return; }
    // Le rendu complet vide puis refait le centre : on reste où l'on était (même vue, même bloc), au lieu de remonter en haut
    const ed = H.parentNode, same = atShown === atView + '|' + atCur + '|' + atData, keepY = ed ? ed.scrollTop : 0;
    atShown = atView + '|' + atCur + '|' + atData;
    try {
      H.textContent = ''; I.textContent = ''; P.textContent = ''; B.textContent = ''; R.textContent = ''; atScl = null;
      P.hidden = true;
      if (atView === 'tags') { atTagsRender(H, B); R.hidden = true; return; }
      if (atView === 'new') { atNewBlockRender(H, B); R.hidden = true; return; }
      if (atView === 'dbs' || atView === 'types') { atDataRender(H, B); R.hidden = true; atCheck(); return; }
      if (!b) return;
      atHeadRender(H, b);
      atIfaceRender(I, b);
      R.hidden = false; atInstrRender(R, b);
      if (b.lang === 'SCL') { atScl = sclEditor(b); B.appendChild(atScl); }
      else { P.hidden = false; atProps(b); atBodyRender(b); }
      atFillNames(); atCheck();
    } finally { if (ed && same) ed.scrollTop = keepY; }
  }
  function atHeadRender(H, b) {
    const k = atCur, row = mk('div', 'at-bhead');
    row.appendChild(mk('h2', null, atBlockLabel(b, k)));
    const kindTxt = { OB: 'Bloc d\'organisation : programme cyclique, exécuté à chaque cycle', FC: 'Fonction : sans mémoire, appelée avec des paramètres', FB: 'Bloc fonctionnel : avec mémoire (instance)' }[b.kind];
    row.appendChild(mk('span', 'sub', kindTxt));
    const tools = mk('div', 'row');
    const lang = mk('select'); [['LAD', 'LAD (CONT)'], ['FBD', 'FBD (LOG)'], ['SCL', 'SCL']].forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; lang.appendChild(o); });
    lang.value = b.lang; lang.setAttribute('aria-label', 'Langage du bloc');
    lang.addEventListener('change', () => atSetLang(b, lang.value, lang));
    const ll = mk('label', 'atf'); ll.appendChild(mk('span', 'sub', 'Langage')); ll.appendChild(lang); tools.appendChild(ll);
    if (!(b.kind === 'OB' && b.name === 'MAIN')) {
      const nm = mk('input', 'mono'); nm.value = b.name; nm.maxLength = 24; nm.setAttribute('aria-label', 'Nom du bloc');
      nm.addEventListener('change', () => { const v = nm.value.trim().toUpperCase(); if (v === b.name) return; if (!atOkName(v) || atDataTaken(v)) { atInfo('« ' + v + ' » : nom de bloc invalide ou déjà pris.', 'err'); nm.value = b.name; return; } atRenameAll([[b.name, v]]); });
      const ln = mk('label', 'atf'); ln.appendChild(mk('span', 'sub', 'Nom')); ln.appendChild(nm); tools.appendChild(ln);
      const del = mk('button', 'danger', 'Supprimer le bloc');
      twoStep(del, 'Supprimer le bloc', 'Confirmer la suppression', () => { atSnap(); atProj.blocks.splice(k, 1); atCur = atProj.blocks.findIndex((x) => x.kind === 'OB'); atCommit(); atInfo('Bloc ' + b.name + ' supprimé (les appels restants sont signalés en erreur).', 'sub'); atRender(true); });
      tools.appendChild(del);
    }
    if (b.kind === 'FB') {
      const insts = atProj.tags.filter((d) => d.t === b.name).map((d) => d.n);
      atProj.blocks.forEach((x) => x.iface.forEach((d) => { if (d.s === 'STAT' && d.t === b.name) insts.push(x.name + ' › ' + d.n); }));
      const sel = mk('select'); sel.setAttribute('aria-label', 'Instance observée');
      if (!insts.length) { const o = mk('option', null, 'aucune instance'); o.value = ''; sel.appendChild(o); }
      insts.forEach((n) => { const o = mk('option', null, n); o.value = n; sel.appendChild(o); });
      if (!atMonInst || insts.indexOf(atMonInst) < 0) atMonInst = insts[0] || '';
      sel.value = atMonInst; sel.addEventListener('change', () => { atMonInst = sel.value; });
      const li = mk('label', 'atf'); li.appendChild(mk('span', 'sub', 'Instance visualisée')); li.appendChild(sel); tools.appendChild(li);
    }
    row.appendChild(tools);
    const eb = mk('div', 'at-errbar'); eb.id = 'atErrBar'; eb.setAttribute('role', 'status');
    eb.addEventListener('click', () => { if (atErr && atErr.where) atGo(atErr.where); });
    row.appendChild(eb);
    H.appendChild(row);
  }
  function atSetLang(b, v, sel) {
    if (v === b.lang) return;
    if (b.lang !== 'SCL' && v !== 'SCL') {
      // Le schéma à contacts n'a pas de OU exclusif : on ne le dessine pas autrement qu'il ne s'exécute
      if (v === 'LAD' && b.nets.some((nt) => atHasX(nt.s))) {
        if (sel) sel.value = b.lang;
        atInfo('Le bloc ' + b.name + ' reste en FBD (LOG) : il contient une porte X (OU exclusif), que le schéma à contacts ne sait pas dessiner. Changez-la en & ou en >=1, puis passez en LAD.', 'err');
        return;
      }
      atSnap(); b.lang = v; if (atSel && atSel.gate) atSel = { net: atSel.net }; atCommit(); atRender(true); return;
    }
    if (b.lang === 'SCL') {
      if (!(b.body || '').replace(/\/\/.*$/gm, '').replace(/\(\*[\s\S]*?\*\)/g, '').trim()) { atSnap(); b.lang = v; b.nets = [atNewNet()]; b.body = ''; atCommit(); atRender(true); return; }
      // Conversion : une instruction devient un réseau ; refusée (sans rien changer) si une ligne n'a pas d'équivalent en schéma
      const types = atTypesFor(atProj, b);
      const r = atSclToNets(b.body, types, atProj, { lad: v === 'LAD' });
      if (r.bad) {
        if (sel) sel.value = b.lang;
        atInfo('Conversion en ' + v + ' impossible : ' + r.bad.length + ' instruction' + (r.bad.length > 1 ? 's' : '') + ' sans équivalent en schéma. Le bloc reste en SCL, rien n\'a changé.', 'err');
        r.bad.slice(0, 6).reverse().forEach((x) => atInfo(atBlockLabel(b, atCur) + ', ligne ' + x.line + ' : ' + x.why, 'err', { block: atCur, line: x.line }));
        return;
      }
      const was = atSameCode();
      atSnap(); b.lang = v; b.nets = r.nets.length ? r.nets : [atNewNet()]; b.body = ''; atSel = null;
      atCommit(); atEquiv = was ? { text: atText, loaded: loadedSrc } : null;
      atInfo('Bloc ' + b.name + ' converti en ' + v + ' : ' + r.nets.length + ' réseau' + (r.nets.length > 1 ? 'x' : '') + ' (Annuler pour revenir au SCL).', 'ok'); atRender(true); return;
    }
    // LAD/FBD → SCL : le code produit devient le texte du bloc (sans retour possible, sauf « Annuler »)
    atSnap();
    const ctx = { edge: 0, edgeName: (k, kind) => { const n = b.kind === 'FB' ? '_F' + k : ('_' + b.name).slice(0, 18) + '_F' + k; const d = { n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG', c: 'front (réseau converti)' }; if (b.kind === 'FB') b.iface.push(Object.assign({ s: 'STAT' }, d)); else atProj.tags.push(d); return n; } };
    b.body = b.nets.map((nt, k) => atNetScl(nt, k, ctx).join('\n')).join('\n\n');
    // Les résultats intermédiaires du texte produit (_RLO, _P1...) deviennent des variables temporaires du bloc
    const tmp = (ctx.rlo ? ['_RLO'] : []).concat(Array.from({ length: ctx.tmpMax || 0 }, (_, j) => '_P' + (j + 1)));
    tmp.forEach((n) => { if (!b.iface.some((d) => d.n === n)) b.iface.push({ s: 'TEMP', n, t: 'BOOL', c: 'résultat d\'un réseau converti' }); });
    b.lang = 'SCL'; b.nets = []; atCommit(); atInfo('Bloc ' + b.name + ' converti en SCL (Annuler pour revenir aux réseaux).', 'ok'); atRender(true);
  }
  // Interface du bloc : sections Input, Output, InOut, Static, Temp
  function atIfaceRender(I, b) {
    const allowed = { OB: ['TEMP'], FC: ['IN', 'OUT', 'INOUT', 'TEMP'], FB: ['IN', 'OUT', 'INOUT', 'STAT', 'TEMP'] }[b.kind];
    const det = mk('details', 'at-iface'); det.id = 'atIfaceBox';
    const ip = store.get('learnio.atelier.iface'); det.open = ip ? ip !== '0' : !window.matchMedia('(max-width: 760px)').matches;
    det.addEventListener('toggle', () => store.set('learnio.atelier.iface', det.open ? '1' : '0'));
    det.appendChild(mk('summary', null, 'Interface du bloc (' + b.iface.length + ' variable' + (b.iface.length > 1 ? 's' : '') + ')'));
    const tbl = mk('div', 'at-table');
    if (b.kind === 'FB') { const cols = mk('div', 'at-row tag at-cols'); ['Nom', 'Type', 'Valeur de départ', 'Commentaire', ''].forEach((t) => cols.appendChild(mk('span', 'sub', t))); tbl.appendChild(cols); }
    const fbs = atProj.blocks.filter((x) => x.kind === 'FB' && x !== b).map((x) => x.name);
    allowed.forEach((s) => {
      const sec = AT_SECS.find((x) => x[0] === s);
      const hd = mk('div', 'at-sec'); hd.appendChild(mk('strong', null, sec[2])); hd.appendChild(mk('span', 'sub', sec[1]));
      const addb = mk('button', 'mini', '＋'); addb.title = 'Ajouter une variable ' + sec[2];
      addb.addEventListener('click', () => { atSnap(); b.iface.push({ s, n: atFreeName(s === 'IN' ? 'IN' : s === 'OUT' ? 'OUT' : s === 'TEMP' ? 'TMP' : s === 'INOUT' ? 'IO' : 'STAT'), t: 'BOOL', c: '' }); atCommit(); atRender(true); });
      hd.appendChild(addb); tbl.appendChild(hd);
      b.iface.filter((d) => d.s === s).forEach((d, j) => {
        const r = mk('div', 'at-row' + (j % 2 ? ' alt' : ''));
        const nm = mk('input', 'mono'); nm.value = d.n; nm.maxLength = 24; nm.setAttribute('aria-label', 'Nom');
        nm.addEventListener('change', () => {
          const v = nm.value.trim().toUpperCase(); if (v === d.n) return;
          if (!atOkName(v) || b.iface.some((x) => x.n === v) || IO.some((x) => x.name === v)) { atInfo(atLooksAddr(v) ? '« ' + v + ' » est une adresse : les variables d\'un bloc n\'ont pas d\'adresse, donnez-leur un nom (exemple : MARCHE).' : '« ' + v + ' » : nom invalide ou déjà pris dans ce bloc.', 'err'); nm.value = d.n; return; }
          atSnap(); const old = d.n; d.n = v;
          if (b.lang === 'SCL') { const [ok, t] = renameInProgram([[old, v]], b.body || ''); if (ok) b.body = t; } else atRenameNets({ blocks: [b] }, [[old, v]]);
          // Les boîtes d'appel de ce bloc suivent le nouveau nom de paramètre
          atProj.blocks.forEach((x) => x.nets.forEach((nt) => nt.o.forEach((o) => { if (o.f === 'CALL' && o.b === b.name && o.p[old] != null) { o.p[v] = o.p[old]; delete o.p[old]; } })));
          atCommit(); atRender(true);
          if (s !== 'TEMP' && s !== 'STAT') atInfo('Paramètre renommé : vérifiez les appels de ' + b.name + ' écrits en SCL.', 'sub');
        });
        const ty = mk('select'); ty.setAttribute('aria-label', 'Type');
        (s === 'STAT' ? AT_BASE.concat(fbs) : AT_SIMPLE).concat(atProj.types.map((x) => x.name)).forEach((t) => { const o = mk('option', null, t); o.value = t; ty.appendChild(o); });
        if (![...ty.options].some((o) => o.value === d.t)) { const o = mk('option', null, d.t); o.value = d.t; ty.appendChild(o); }
        ty.value = d.t; ty.addEventListener('change', () => { atSnap(); d.t = ty.value; if (!atLit(d.t, d.v)) d.v = ''; atCommit(); atRender(true); });
        const cm = mk('input'); cm.value = d.c || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire');
        cm.addEventListener('change', () => { atSnap(); d.c = atTxt(cm.value, 80).replace(/@/g, ''); atCommit(); });
        const x = mk('button', 'mini danger', '✕'); x.title = 'Supprimer ' + d.n; x.addEventListener('click', () => { atSnap(); b.iface.splice(b.iface.indexOf(d), 1); atCommit(); atRender(true); });
        // Entrées, sorties et variables statiques d'un FB : une valeur de départ, reprise dans chacune de ses instances
        if ((b.kind === 'FB' && s !== 'INOUT' && s !== 'TEMP') || d.v) { r.classList.add('tag'); r.append(nm, ty, atStartEd(d), cm, x); } else r.append(nm, ty, cm, x);
        tbl.appendChild(r);
      });
    });
    det.appendChild(tbl); I.appendChild(det);
  }
  // Un bloc en schéma compte un nombre limité de réseaux : on le dit, au lieu de perdre les derniers à la relecture
  function atNetsFull(b) {
    if (b.nets.length < AT_MAX.nets) return false;
    atInfo('Rien n\'a été ajouté : un bloc compte ' + AT_MAX.nets + ' réseaux au plus. Continuez dans un nouveau bloc (FC), appelé depuis celui-ci.', 'err');
    return true;
  }
  // Copie le réseau k juste après lui. Ses temporisations, compteurs, fronts et appels de FB reçoivent leur propre
  // instance : deux réseaux qui appelleraient la même instance se marcheraient dessus.
  function atNetDup(b, k) {
    if (!b.nets[k] || atNetsFull(b)) return;
    atSnap();
    const nt = JSON.parse(JSON.stringify(b.nets[k]));
    nt.o.forEach((o) => {
      if (o.k !== 'box' || !o.i) return;
      const type = o.f === 'CALL' ? (atBlockKind(o.b) === 'FB' ? o.b : '') : (AT_BOX[o.f] || {}).inst;
      if (type) o.i = atNewInstance(b, o.f === 'CALL' ? o.b.slice(0, 16) + '_I' : type === 'CTU' || type === 'CTD' ? 'C' : type === 'R_TRIG' || type === 'F_TRIG' ? 'FR' : 'T', type);
    });
    b.nets.splice(k + 1, 0, nt); atSel = { net: k + 1 };
    atInfo('Réseau ' + (k + 1) + ' copié : la copie est le réseau ' + (k + 2) + '.', 'ok');
    atCommit(); atRender(true);
  }
  // Réseaux du bloc (LAD/FBD)
  function atBodyRender(b, live) {
    const B = $('atBody');
    if (live && B.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const keepY = B.scrollTop;
    B.textContent = '';
    const st = new Map(); st.edge = 0;
    b.nets.forEach((nt, k) => {
      const card = mk('div', 'net' + (atSel && atSel.net === k ? ' cur' : '') + (atErr && atErr.where && atErr.where.block === atCur && atErr.where.net === k ? ' bad' : ''));
      const hd = mk('div', 'net-h');
      hd.appendChild(mk('strong', null, 'Réseau ' + (k + 1) + ' :'));
      const ti = mk('input'); ti.value = nt.t; ti.maxLength = 80; ti.placeholder = 'Titre du réseau'; ti.setAttribute('aria-label', 'Titre du réseau ' + (k + 1));
      ti.addEventListener('change', () => { atSnap(); nt.t = atTxt(ti.value, 80); atCommit(); });
      hd.appendChild(ti);
      const mv = (d) => { const j = k + d; if (j < 0 || j >= b.nets.length) return; atSnap(); b.nets.splice(j, 0, b.nets.splice(k, 1)[0]); atSel = { net: j }; atCommit(); atRender(true); };
      const up = mk('button', 'mini', '↑'); up.title = 'Monter'; up.disabled = k === 0; up.addEventListener('click', () => mv(-1));
      const dn = mk('button', 'mini', '↓'); dn.title = 'Descendre'; dn.disabled = k === b.nets.length - 1; dn.addEventListener('click', () => mv(1));
      const cp = mk('button', 'mini', '⧉'); cp.title = 'Dupliquer le réseau'; cp.setAttribute('aria-label', 'Dupliquer le réseau ' + (k + 1)); cp.dataset.dup = String(k);
      cp.addEventListener('click', () => atNetDup(b, k));
      const x = mk('button', 'mini danger', '✕'); x.title = 'Supprimer le réseau';
      x.addEventListener('click', () => { atSnap(); b.nets.splice(k, 1); atSel = null; atCommit(); atRender(true); });
      hd.append(up, dn, cp, x);
      card.appendChild(hd);
      const cm = mk('input', 'net-c'); cm.value = nt.c; cm.maxLength = 300; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire du réseau ' + (k + 1));
      cm.addEventListener('change', () => { atSnap(); nt.c = atTxt(cm.value, 300); atCommit(); });
      card.appendChild(cm);
      const wrap = mk('div', 'net-w'), svg0 = atNetSvg(b, nt, k, live || null, st); wrap.atSig = atSvgSig(svg0); wrap.appendChild(svg0); card.appendChild(wrap);
      card.addEventListener('click', (ev) => { if (ev.target === card || ev.target === hd) { atSel = { net: k }; atRender(); } });
      B.appendChild(card);
    });
    const add = mk('button', 'net-add', '＋ Ajouter un réseau');
    add.addEventListener('click', () => { if (atNetsFull(b)) return; atSnap(); const j = atSel && atSel.net != null ? atSel.net + 1 : b.nets.length; b.nets.splice(j, 0, atNewNet()); atSel = { net: j }; atCommit(); atRender(true); });
    B.appendChild(add);
    B.scrollTop = keepY;
  }
  // Visualisation : ce que montre le dessin d'un réseau (classes et textes). Sert à ne redessiner que ce qui change.
  function atSvgSig(svg) {
    let s = '';
    svg.querySelectorAll('*').forEach((e) => { s += (e.getAttribute('class') || '') + '|' + (e.childElementCount ? '' : e.textContent) + ';'; });
    return s;
  }
  // Visualisation en direct : les réseaux restent en place, seul le dessin d'un réseau dont une valeur a changé est remplacé
  // (avant, tout était reconstruit quatre fois par seconde : un clic pouvait tomber sur un élément déjà remplacé).
  let atPress = false;
  $('atBody').addEventListener('pointerdown', () => { atPress = true; }, true);
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => { atPress = false; }, true);
  function atBodyLive(b, live) {
    const B = $('atBody'), wraps = B.querySelectorAll('.net > .net-w');
    if (wraps.length !== b.nets.length) { atBodyRender(b, live); return; }
    if (atPress || (B.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) return; // un geste est en cours
    const st = new Map(); st.edge = 0;
    b.nets.forEach((nt, k) => {
      const svg = atNetSvg(b, nt, k, live, st), sig = atSvgSig(svg), w = wraps[k];
      if (w.atSig === sig) return;
      w.atSig = sig; w.replaceChildren(svg);
    });
  }
  // Instructions (à droite) : LAD/FBD → instructions ; SCL → modèles de code à insérer
  function atInstrRender(R, b) {
    R.textContent = '';
    R.appendChild(mk('div', 'at-th', b.lang === 'SCL' ? 'Modèles SCL' : 'Instructions'));
    const others = atProj.blocks.filter((x) => x.kind !== 'OB' && x !== b);
    if (b.lang === 'SCL') {
      const snips = [['IF … THEN … END_IF', 'IF  THEN\n  \nEND_IF;'], ['IF … ELSE …', 'IF  THEN\n  \nELSE\n  \nEND_IF;'], ['Temporisation TON', 'T1(IN := , PT := T#1S);'], ['Impulsion TP', 'T1(IN := , PT := T#1S);'],
        ['Compteur CTU', 'C1(CU := , R := , PV := 5);'], ['Front montant R_TRIG', 'F1(CLK := );'], ['Mise à 1 (S)', 'IF  THEN\n  X := TRUE;\nEND_IF;'], ['Mise à 0 (R)', 'IF  THEN\n  X := FALSE;\nEND_IF;']];
      others.forEach((x) => { const args = x.iface.filter((d) => d.s !== 'STAT' && d.s !== 'TEMP').map((d) => d.n + (d.s === 'OUT' ? ' => ' : ' := ')).join(', '); snips.push(['Appel de ' + x.name + ' [' + x.kind + ']', (x.kind === 'FB' ? 'INSTANCE' : x.name) + '(' + args + ');']); });
      snips.forEach(([t, code], j) => {
        const bt = mk('button', 'ins' + (j % 2 ? ' alt' : ''), t);
        bt.addEventListener('mousedown', (ev) => ev.preventDefault());
        bt.addEventListener('click', () => { if (!atScl) return; const ta = atScl.ta; const s = ta.selectionStart; ta.setRangeText(code, s, ta.selectionEnd, 'end'); ta.focus(); ta.dispatchEvent(new Event('input')); });
        R.appendChild(bt);
      });
      R.appendChild(mk('p', 'sub', 'Ctrl+Espace : liste des noms. Les noms locaux peuvent s\'écrire #nom et les globaux "nom", comme dans TIA Portal.'));
      return;
    }
    let fam = '', j = 0;
    AT_INSTR.forEach(([id, l1, l2, f]) => {
      if (f !== fam) { fam = f; R.appendChild(mk('div', 'at-fam', f)); j = 0; }
      R.appendChild(atInstrBtn(id, b.lang === 'LAD' ? l1 : l2, j++));
    });
    if (others.length) { R.appendChild(mk('div', 'at-fam', 'Blocs du programme')); others.forEach((x, k) => R.appendChild(atInstrBtn('call:' + x.name, x.name + ' [' + x.kind + ']', k))); }
  }
  function atInstrBtn(id, label, j) {
    const bt = mk('button', 'ins' + (j % 2 ? ' alt' : ''), label);
    bt.draggable = true;
    bt.addEventListener('dragstart', (ev) => { atDragInstr = id; try { ev.dataTransfer.setData('text/plain', id); ev.dataTransfer.effectAllowed = 'copy'; } catch (e) { /* glisser non pris en charge */ } });
    bt.addEventListener('dragend', () => { atDragInstr = null; });
    bt.addEventListener('click', () => atInsert(id));
    return bt;
  }
  // Table des variables API : entrées/sorties de la scène (lecture) et mémentos, instances...
  function atTagsRender(H, B) {
    H.appendChild(mk('h2', null, 'Variables API'));
    H.appendChild(mk('p', 'sub', 'Les entrées et sorties viennent de l\'usine (renommez les pièces en mode Édition). Les autres variables sont globales : tous les blocs peuvent les lire et les écrire. Dans le code, on écrit le nom ou l\'adresse (%I0.0, %M2.1, %MW10). Différence avec un vrai automate : une adresse ne désigne qu\'une variable (%MW2 et %M2.0 ne partagent pas la même mémoire).'));
    const tbl = mk('div', 'at-table');
    const hd = mk('div', 'at-sec'); hd.appendChild(mk('strong', null, 'Entrées et sorties de l\'usine')); tbl.appendChild(hd);
    let bi = 0, bq = 0, wi = 0, wq = 0;
    IO.forEach((d, j) => {
      const r = mk('div', 'at-row io' + (j % 2 ? ' alt' : ''));
      let a; if (d.int) { a = '%' + (d.input ? 'I' : 'Q') + 'W' + (64 + 2 * (d.input ? wi++ : wq++)); } else { const nn = d.input ? bi++ : bq++; a = '%' + (d.input ? 'I' : 'Q') + Math.floor(nn / 8) + '.' + (nn % 8); }
      r.append(mk('span', 'mono', d.name), mk('span', 'sub', d.int ? 'INT' : 'BOOL'), mk('span', 'mono sub', a));
      const cm = mk('input'); cm.value = comments[d.name] || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire de ' + d.name);
      cm.addEventListener('change', () => { const v = okCmt(cm.value); if (v) comments[d.name] = v; else delete comments[d.name]; store.set(K_CMT, JSON.stringify(comments)); });
      r.appendChild(cm); tbl.appendChild(r);
    });
    const hd2 = mk('div', 'at-sec'); hd2.appendChild(mk('strong', null, 'Variables globales (mémentos, temporisations, instances)'));
    const auto = mk('button', 'mini', 'Adresses automatiques'); auto.title = 'Donne une adresse %M ou %MW à chaque variable BOOL ou INT qui n\'en a pas';
    auto.addEventListener('click', () => { atSnap(); let n2 = 0; atProj.tags.forEach((d) => { if (!d.a && ['BOOL', 'INT', 'DINT', 'TIME'].indexOf(d.t) >= 0) { d.a = atFreeAddr(atProj, d.t); n2++; } }); atCommit(); atInfo(n2 + ' adresse' + (n2 > 1 ? 's' : '') + ' donnée' + (n2 > 1 ? 's' : '') + '.', 'ok'); atRender(true); });
    const add = mk('button', 'mini', '＋'); add.title = 'Ajouter une variable';
    add.addEventListener('click', () => { atSnap(); atProj.tags.push({ n: atFreeName('VAR_'), t: 'BOOL', c: '', a: atFreeAddr(atProj, 'BOOL') }); atCommit(); atRender(true); });
    hd2.append(add, auto); tbl.appendChild(hd2);
    const cols = mk('div', 'at-row tag at-cols'); ['Nom', 'Type', 'Adresse', 'Commentaire', ''].forEach((t) => cols.appendChild(mk('span', 'sub', t))); tbl.appendChild(cols);
    const fbs = atProj.blocks.filter((x) => x.kind === 'FB').map((x) => x.name);
    atProj.tags.forEach((d, j) => {
      const r = mk('div', 'at-row' + (j % 2 ? ' alt' : ''));
      const nm = mk('input', 'mono'); nm.value = d.n; nm.maxLength = 24; nm.setAttribute('aria-label', 'Nom');
      nm.addEventListener('change', () => { const v = nm.value.trim().toUpperCase(); if (v === d.n) return; if (!atOkName(v)) { atInfo(atBadName(v), 'err'); nm.value = d.n; return; } if (!atRenameAll([[d.n, v]])) nm.value = d.n; });
      const ty = mk('select'); ty.setAttribute('aria-label', 'Type');
      AT_BASE.concat(fbs, atProj.types.map((x) => x.name)).forEach((t) => { const o = mk('option', null, t); o.value = t; ty.appendChild(o); });
      if (![...ty.options].some((o) => o.value === d.t)) { const o = mk('option', null, d.t); o.value = d.t; ty.appendChild(o); }
      ty.value = d.t; ty.addEventListener('change', () => {
        atSnap(); const was = d.t; d.t = ty.value;
        // L'adresse suit le type : bit pour un BOOL, mot pour un INT, rien pour une temporisation ou une instance
        const okBit = d.t === 'BOOL', okWord = ['INT', 'DINT', 'TIME'].indexOf(d.t) >= 0;
        if (!(okBit && /\./.test(d.a || '')) && !(okWord && /^%MW/.test(d.a || ''))) d.a = (okBit || okWord) && (d.a || was) ? atFreeAddr(atProj, d.t, d) : '';
        // Un INT devenu DINT ou durée prend quatre octets au lieu de deux : s'il déborde sur la variable suivante, il change d'adresse
        const ov = d.a ? atOverlap(atProj, d.a, d.t, d) : null, old = d.a;
        if (ov) d.a = atFreeAddr(atProj, d.t, d);
        atCommit(); atRender(true);
        if (ov) atInfo(d.n + ' passe de ' + old + ' à ' + (d.a || 'aucune adresse') + ' : en ' + d.t + ', ' + old + ' occuperait les mêmes octets que ' + ov.a + ' (' + ov.n + ').', 'ok');
      });
      const ad = mk('input', 'mono'); ad.value = d.a || ''; ad.maxLength = 10; ad.placeholder = ['BOOL', 'INT', 'DINT', 'TIME'].indexOf(d.t) >= 0 ? 'aucune' : '—'; ad.setAttribute('aria-label', 'Adresse de ' + d.n);
      ad.disabled = ['BOOL', 'INT', 'DINT', 'TIME'].indexOf(d.t) < 0;
      ad.addEventListener('change', () => {
        let v = ad.value.trim().toUpperCase(); if (v && v[0] !== '%') v = '%' + v;
        if (v && !AT_ADDR.test(v)) { atInfo('« ' + v + ' » : adresse invalide. Un BOOL prend un bit (%M2.1), un INT un mot (%MW10).', 'err'); ad.value = d.a || ''; return; }
        if (v && /^%[IQ]/.test(v)) { atInfo(v + ' est une adresse d\'entrée ou de sortie de l\'usine : utilisez une adresse %M (mémento).', 'err'); ad.value = d.a || ''; return; }
        if (v && atProj.tags.some((x) => x !== d && x.a === v)) { atInfo('L\'adresse ' + v + ' est déjà utilisée par ' + atProj.tags.find((x) => x !== d && x.a === v).n + '.', 'err'); ad.value = d.a || ''; return; }
        const ov = v ? atOverlap(atProj, v, d.t, d) : null;
        if (ov) { atInfo(v + ' occupe les mêmes octets que ' + ov.a + ' (' + ov.n + ') : sur un vrai automate, les deux variables partageraient la même mémoire. Prenez une adresse libre' + (atFreeAddr(atProj, d.t, d) ? ', par exemple ' + atFreeAddr(atProj, d.t, d) : '') + '.', 'err'); ad.value = d.a || ''; return; }
        atSnap(); d.a = v; atCommit(); atRender(true);
      });
      const cm = mk('input'); cm.value = d.c || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire de ' + d.n);
      cm.addEventListener('change', () => { atSnap(); d.c = atTxt(cm.value, 80).replace(/@/g, ''); if (d.c) comments[d.n] = d.c; else delete comments[d.n]; store.set(K_CMT, JSON.stringify(comments)); atCommit(); });
      const x = mk('button', 'mini danger', '✕'); x.title = 'Supprimer ' + d.n; x.addEventListener('click', () => { atSnap(); atProj.tags.splice(j, 1); atCommit(); atRender(true); });
      r.classList.add('tag'); r.append(nm, ty, ad, cm, x); tbl.appendChild(r);
      // Une variable de la table démarre à 0 : la valeur écrite dans le texte est refusée par l'automate, on propose de la retirer
      if (d.v) { const rv = mk('button', 'mini', 'Retirer la valeur de départ ' + d.v + ' de ' + d.n); rv.addEventListener('click', () => { atSnap(); d.v = ''; atCommit(); atRender(true); atInfo('Pour une valeur de départ, rangez la donnée dans un bloc de données.', 'sub'); }); tbl.appendChild(rv); }
    });
    B.appendChild(tbl);
  }
  // « Ajouter un nouveau bloc » (comme dans TIA Portal)
  function atNewBlockRender(H, B) {
    H.appendChild(mk('h2', null, 'Ajouter un nouveau bloc'));
    const f = mk('div', 'at-new');
    const kinds = [['FC', 'Fonction (FC)', 'Sans mémoire : les mêmes entrées donnent les mêmes sorties. Pour un calcul ou une commande simple.'], ['FB', 'Bloc fonctionnel (FB)', 'Avec mémoire (instance) : temporisations, compteurs, états d\'une machine. Chaque instance a ses propres données.']];
    let kind = 'FC', lang = 'LAD';
    const kk = mk('div', 'seg'); const kb = kinds.map(([v, t]) => { const bt = mk('button', null, t); bt.setAttribute('aria-pressed', String(v === kind)); bt.addEventListener('click', () => { kind = v; kb.forEach((x, j) => x.setAttribute('aria-pressed', String(kinds[j][0] === kind))); help.textContent = kinds.find((x) => x[0] === kind)[2]; }); kk.appendChild(bt); return bt; });
    const help = mk('p', 'sub', kinds[0][2]);
    const lsel = mk('select'); [['LAD', 'LAD (CONT)'], ['FBD', 'FBD (LOG)'], ['SCL', 'SCL']].forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; lsel.appendChild(o); }); lsel.addEventListener('change', () => { lang = lsel.value; });
    const nm = mk('input', 'mono'); nm.maxLength = 24; nm.placeholder = 'CONVOYEUR'; nm.setAttribute('aria-label', 'Nom du bloc');
    const go = mk('button', 'primary', 'Créer le bloc');
    go.addEventListener('click', () => {
      const v = nm.value.trim().toUpperCase();
      if (!atOkName(v) || atDataTaken(v)) { atInfo('« ' + (v || '?') + ' » : nom invalide ou déjà pris (lettres, chiffres et _, 24 caractères au plus).', 'err'); return; }
      atSnap();
      const blk = { kind, name: v, lang, iface: [], body: lang === 'SCL' ? '// ' + (kind === 'FC' ? 'Fonction' : 'Bloc fonctionnel') + ' ' + v + '\n' : '', nets: lang === 'SCL' ? [] : [atNewNet()], cmt: '' };
      const ob = atProj.blocks.findIndex((x) => x.kind === 'OB');
      atProj.blocks.splice(ob < 0 ? atProj.blocks.length : ob, 0, blk);
      atCur = atProj.blocks.indexOf(blk); atView = 'block'; atSel = null;
      atCommit(); atInfo('Bloc ' + v + ' [' + kind + '] créé. Ajoutez son interface (entrées, sorties) puis appelez-le depuis Main.', 'ok'); atRender(true);
    });
    const l1 = mk('label', 'atf'); l1.append(mk('span', 'sub', 'Nom'), nm);
    const l2 = mk('label', 'atf'); l2.append(mk('span', 'sub', 'Langage'), lsel);
    f.append(kk, help, l1, l2, go); B.appendChild(f);
  }

  // ---------- Visualisation en ligne ----------
  function atLive(b) {
    const V = watchValues(state());
    const fbInst = b.kind === 'FB' ? (atMonInst.indexOf(' › ') > 0 ? atMonInst.split(' › ')[1] : atMonInst) : '';
    // Une instance multi-instance (FB dans un FB) : l'instance mère est celle visualisée de ce bloc mère, si elle existe
    const fbPrefix = (() => {
      if (!fbInst) return '';
      if (atMonInst.indexOf(' › ') < 0) return fbInst;
      const mother = atMonInst.split(' › ')[0], mi = atProj.tags.find((d) => d.t === mother);
      return mi ? mi.n + '.' + fbInst : '';
    })();
    const AD = atAddrs(atProj);
    const key = (op) => {
      if (AD.byAddr[String(op || '').toUpperCase()]) return AD.byAddr[String(op).toUpperCase()];
      const m = /^([#"]?)([A-Z_][A-Z0-9_]*)"?(.*)$/.exec(String(op || '').toUpperCase()); if (!m) return null;
      const loc = b.iface.find((d) => d.n === m[2]), base = m[2], rest = m[3];
      if (!loc || m[1] === '"') return base + rest;
      if (b.kind === 'OB') return b.name + '#.' + base + rest;
      if (b.kind === 'FC' || loc.s === 'TEMP') return b.name + '#1.' + base + rest;
      return fbPrefix ? fbPrefix + '.' + base + rest : null;
    };
    const val = (op) => {
      const u = String(op || '').toUpperCase(); if (!u) return null;
      if (u === 'TRUE') return 1; if (u === 'FALSE') return 0;
      if (/^-?\d+$/.test(u)) return parseInt(u, 10);
      const tm = atDurMs(u); if (tm != null) return tm;
      if (/^16#/.test(u)) return parseInt(u.slice(3), 16);
      const k = key(u), x = k && V[k]; return x ? x.v : null;
    };
    const isBool = (op) => { const k = key(op), x = k && V[k]; return !!(x && x.b); };
    const edge = (k) => { const n = b.kind === 'FB' ? (fbPrefix ? fbPrefix + '._F' + k : null) : ('_' + b.name).slice(0, 18) + '_F' + k; const x = n && V[n + '.Q']; return x ? x.v : null; };
    const cond = (expr) => { const m = /^\s*(NOT\s+)?([#"]?[A-Z_][A-Z0-9_]*"?(?:\.[A-Z_][A-Z0-9_]*)*)\s*$/i.exec(expr); if (!m) return null; const v = val(m[2]); return v == null ? null : (m[1] ? !v : !!v); };
    return { val, edge, isBool, cond };
  }
  let atMonT = 0, atMonHold = false;
  function atMonTick() {
    if (!atOpen) return;
    // Programme changé ailleurs (fenêtre détachée, page Programme...) : l'atelier le relit
    const ae = document.activeElement;
    if (src.value !== atSeen && !(ae && $('atelier').contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) {
      atSync(false); atRender(true); atInfo('Le programme a changé en dehors de l\'atelier : il a été relu.', 'sub');
    }
    if (exo && exo.ok && !exo.told) { exo.told = true; atInfo('Exercice réussi : tous les objectifs sont atteints.', 'ok'); }
    atDataLive(); // valeurs actuelles du bloc de données ouvert
    if (!atMon) { atMonHold = false; atStatus(); return; }
    const b = atProj.blocks[atCur];
    // Le schéma affiché n'est pas celui que l'automate exécute (modifié et pas rechargé) : ses couleurs mentiraient
    if (!atSameCode()) {
      if (!atMonHold) { atMonHold = true; atInfo('Visualisation en pause : ce bloc est modifié et pas encore chargé, l\'automate exécute toujours l\'ancien programme. « Charger » relance la visualisation.', 'sub');
        // En SCL, seules les couleurs s'effacent : redessiner le bloc retirerait le champ sous les doigts, en pleine frappe
        if (atView === 'block' && b && b.lang === 'SCL' && atScl) atScl.paint(null); else atRender(true); }
      atStatus(); return;
    }
    if (atMonHold) { atMonHold = false; atInfo('Visualisation reprise : le programme affiché est celui de l\'automate.', 'sub'); }
    if (atView === 'block' && b) {
      const live = atLive(b);
      if (b.lang === 'SCL') { if (atScl) atScl.paint(live); } else atBodyLive(b, live);
    }
    atStatus();
  }

  // ---------- Ouvrir / fermer ----------
  function atOpenUI() {
    atSync(false);
    if (!atProj) atSync(true);
    atOpen = true; $('atelier').hidden = false; document.body.classList.add('at-open');
    atUndoBtns(); atStatus(); atRender(true);
    if (!atMsgs.length) atInfo('Bienvenue dans l\'atelier. Choisissez un bloc à gauche. « Compiler » vérifie, « Charger » envoie le programme dans l\'automate.', 'sub');
    clearInterval(atMonT); atMonT = setInterval(atMonTick, 250);
  }
  function atClose() {
    atOpen = false; $('atelier').hidden = true; document.body.classList.remove('at-open'); clearInterval(atMonT);
    if (atText && src.value !== atText) src.value = atText;
  }
  $('atOpen').addEventListener('click', atOpenUI);
  $('atOpen2').addEventListener('click', atOpenUI);
  // Depuis l'onglet Ladder : Main s'ouvre toujours en LAD (converti s'il est en SCL, basculé s'il est en FBD)
  $('atOpen3').addEventListener('click', () => {
    atOpenUI();
    const k = atProj.blocks.findIndex((x) => x.kind === 'OB');
    if (k < 0) return;
    atView = 'block'; atCur = k; atSel = null;
    if (atProj.blocks[k].lang !== 'LAD') atSetLang(atProj.blocks[k], 'LAD', null);
    atRender(true);
  });
  $('atClose').addEventListener('click', atClose);
  $('atCompile').addEventListener('click', atCompile);
  $('atLoad').addEventListener('click', atLoad);
  $('atRun').addEventListener('click', () => { if (mode !== 'sim') $('mSim').click(); $('bRun').click(); atStatus(); });
  $('atStop').addEventListener('click', () => { $('bStop').click(); atStatus(); });
  $('atMon').addEventListener('click', () => { atMon = !atMon; $('atMon').setAttribute('aria-pressed', String(atMon)); if (!atMon) atRender(true); else atInfo('Visualisation : les contacts et fils passants sont en vert. Elle montre le programme chargé dans l\'automate.', 'sub'); });
  $('atUndo').addEventListener('click', () => atRestore(atUndoS, atRedoS));
  $('atRedo').addEventListener('click', () => atRestore(atRedoS, atUndoS));
  // Clavier : dans l'atelier, les raccourcis de l'usine ne s'appliquent pas
  document.addEventListener('keydown', (e) => {
    if (!atOpen || !$('tiaWin').hidden) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
    const mod = e.ctrlKey || e.metaKey;
    // Le curseur va tout seul dans le champ d'un élément qu'on vient de poser : tant que ce champ est vide, les raccourcis
    // de l'atelier restent valables (Annuler, Rétablir, Suppr), et Échap quitte le champ.
    const inProps = typing && $('atProps').contains(document.activeElement), free = !typing || (inProps && !document.activeElement.value);
    if (mod && e.key === 'Enter') { e.preventDefault(); atLoad(); }
    else if (mod && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); atCompile(); }
    else if (free && mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); atRestore(e.shiftKey ? atRedoS : atUndoS, e.shiftKey ? atUndoS : atRedoS); }
    else if (free && mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); atRestore(atRedoS, atUndoS); }
    else if ((!typing && (e.key === 'Delete' || e.key === 'Backspace')) || (free && typing && e.key === 'Delete')) { e.preventDefault(); atDelete(); }
    else if (inProps && e.key === 'Escape') { e.preventDefault(); atPick = null; document.activeElement.blur(); atPickDraw(atProj.blocks[atCur]); }
    else if (!typing && e.key === 'Escape') { atSel = null; atRender(); }
    else if (typing) return; // la frappe va au champ (complétion, retrait...)
    // Les autres touches restent dans l'atelier (pas de déplacement de pièce de l'usine pendant qu'on programme)
    e.stopImmediatePropagation();
  }, true);
  // Un brouillon non chargé (page rechargée) revient dans l'atelier
  (() => {
    const d = store.get(K_DRAFT);
    if (DET || typeof d !== 'string' || !d || d.length > PROG_MAX || d === src.value) return;
    src.value = d;
  })();

  // Message clair quand le nom tapé n'en est pas un (souvent une adresse façon Siemens)
  function atBadName(v) {
    if (atLooksAddr(v)) return '« ' + v + ' » est une adresse, pas un nom : donnez un nom à la variable (exemple : MARCHE) et mettez ' + (v[0] === '%' ? v : '%' + v) + ' dans la colonne Adresse.';
    return '« ' + v + ' » : nom invalide (lettres, chiffres et _, 24 caractères au plus, sans commencer par un chiffre).';
  }

  // ---------- Onglet Ladder : les réseaux du programme chargé, tels qu'écrits dans l'atelier ----------
  // Un gros programme (ouvert depuis TIA, par exemple) se regarde un bloc à la fois ; et le dessin, refait en continu pour
  // montrer les états, se repose d'autant plus longtemps qu'il a coûté cher : la page reste vive.
  let ladProjKey = null, ladProj = null, ladT = 0, ladBlk = '';
  const LAD_ALL = 40;
  const ladPick = mk('select'); ladPick.id = 'ladBlk'; ladPick.setAttribute('aria-label', 'Bloc affiché'); ladPick.hidden = true;
  $('ladNets').before(ladPick);
  ladPick.addEventListener('change', () => { ladBlk = ladPick.value; ladT = 0; atLadderView(); });
  function atLadderView() {
    const box = $('ladNets');
    if (ladProjKey !== loadedSrc) {
      ladProjKey = loadedSrc; ladProj = loadedSrc ? atParse(loadedSrc) : null; ladT = 0;
      const bl = ladProj ? ladProj.blocks : [], big = bl.length > 1 && bl.reduce((n, b) => n + b.nets.length, 0) > LAD_ALL;
      ladPick.hidden = !big; ladPick.textContent = '';
      if (big) {
        if (!bl.some((b) => b.name === ladBlk)) ladBlk = (bl.find((b) => b.kind === 'OB') || bl[0]).name;
        bl.forEach((b) => { const o = mk('option', null, (b.name === 'MAIN' ? 'Main' : b.name) + ' (' + b.kind + ', ' + (b.lang === 'SCL' ? 'SCL' : b.nets.length + ' réseau' + (b.nets.length > 1 ? 'x' : '')) + ')'); o.value = b.name; o.selected = b.name === ladBlk; ladPick.appendChild(o); });
      } else ladBlk = '';
    }
    const useIt = !!(ladProj && ladProj.blocks.some((b) => b.lang !== 'SCL'));
    box.hidden = !useIt; if (!useIt) ladPick.hidden = true;
    if (!useIt) return false;
    const now = performance.now(); if (now < ladT) return true;
    // Le dessin des réseaux lit le projet « courant » : on prête le programme chargé le temps du dessin
    const keep = [atProj, atSel, atMonInst, atCur];
    try {
      atProj = ladProj; atSel = null;
      const frag = document.createDocumentFragment();
      ladProj.blocks.forEach((b, k) => {
        if (ladBlk && b.name !== ladBlk) return;
        atCur = k;
        frag.appendChild(mk('h4', null, atBlockLabel(b, k) + ' · ' + b.lang));
        if (b.lang === 'SCL') { frag.appendChild(mk('p', 'sub', 'Bloc écrit en SCL : ouvrez l\'atelier pour le voir.')); return; }
        atMonInst = b.kind === 'FB' ? ((ladProj.tags.find((d) => d.t === b.name) || {}).n || '') : '';
        const live = progOk ? atLive(b) : null, st = new Map(); st.edge = 0;
        b.nets.forEach((nt, j) => {
          const card = mk('div', 'net');
          card.appendChild(mk('div', 'net-h', 'Réseau ' + (j + 1) + (nt.t ? ' : ' + nt.t : '')));
          if (nt.c) card.appendChild(mk('p', 'sub', nt.c));
          const w = mk('div', 'net-w'); w.appendChild(atNetSvg(b, nt, j, live, st)); card.appendChild(w);
          frag.appendChild(card);
        });
      });
      box.textContent = ''; box.appendChild(frag);
      const t1 = performance.now(); ladT = t1 + Math.min(2000, Math.max(200, 5 * (t1 - now)));
    } finally { [atProj, atSel, atMonInst, atCur] = keep; }
    return true;
  }
