  // ---------- Exercices guidés ----------
  // Chaque exercice est un fichier texte : énoncé, indices, scène, programme de départ, objectifs, solution.
  // Les objectifs sont vérifiés par le cœur, pas ici.
  function parseExo(text) {
    if (typeof text !== 'string' || text.indexOf('titre: ') !== 0) return null;
    const x = { title: text.split('\n')[0].slice(7).trim(), hints: [], enonce: '', scene: '', depart: '', solution: '', labels: [], conds: '' };
    text.split(/\n--- /).slice(1).forEach((part) => {
      const nl = part.indexOf('\n'), key = part.slice(0, nl).trim(), body = part.slice(nl + 1);
      if (key === 'indice') x.hints.push(body.trim());
      else if (key === 'enonce') x.enonce = body.trim();
      else if (key === 'scene' || key === 'depart' || key === 'solution') x[key] = body;
      else if (key === 'objectifs') body.split('\n').forEach((l) => { const k = l.indexOf('|'); if (k > 0) { x.conds += l.slice(0, k).trim() + '\n'; x.labels.push(l.slice(k + 1).trim()); } });
    });
    return x.scene && x.labels.length ? x : null;
  }
  const EXOS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => parseExo(files['exercices/' + n + '.txt'])).filter(Boolean);
  const exoSel = $('exoSel');
  EXOS.forEach((x, k) => { const o = mk('option', null, x.title); o.value = String(k); exoSel.appendChild(o); });
  let exoKey = '';
  function renderExo() {
    const x = exo ? exo.x : EXOS[parseInt(exoSel.value, 10) || 0];
    $('exoNone').hidden = EXOS.length > 0; $('exoPick').hidden = !EXOS.length;
    if (!x) return;
    $('exoText').textContent = x.enonce;
    $('exoPlay').hidden = !exo; exoSel.disabled = !!exo; $('exoStart').hidden = !!exo;
    const hb = $('exoHints'); hb.textContent = '';
    if (exo) x.hints.slice(0, exo.hints).forEach((h, k) => hb.appendChild(mk('p', 'hint', 'Indice ' + (k + 1) + ' : ' + h)));
    $('exoHint').disabled = !exo || exo.hints >= x.hints.length;
    $('exoHint').textContent = exo && exo.hints >= x.hints.length ? "Plus d'indice" : 'Un indice';
    const gl = $('exoGoals'); gl.textContent = '';
    if (exo) x.labels.forEach((l) => { const li = mk('li', null, l); gl.appendChild(li); });
    exoKey = '';
  }
  function quitExo(msg) {
    exo = null; send(X.load_goals, '');
    $('exoMsg').textContent = msg || ''; $('exoMsg').className = msg ? 'sub' : '';
    renderExo();
  }
  function exoLive() {
    if (!exo) return;
    X.goals_dump();
    const d = out();
    if (d === exoKey) return;
    exoKey = d;
    const items = $('exoGoals').children; let all = d.length > 1;
    for (let k = 0; k < items.length; k++) { const ok = d[k + 1] === '1'; all = all && ok; items[k].className = ok ? 'done' : ''; }
    exo.ok = all && d[0] !== 'F'; // lu par la ligne d'état et par l'atelier : la réussite s'annonce même onglet fermé
    const m = $('exoMsg');
    if (all) exo.won = true;
    if (d[0] === 'F') { m.textContent = "Un forçage a été utilisé : touchez « Remise à zéro » pour que l'exercice compte."; m.className = 'err'; }
    else if (all) { m.textContent = 'Exercice réussi : tous les objectifs sont atteints.'; m.className = 'okmsg win'; }
    else if (exo.won) { m.textContent = 'Déjà réussi une fois. Les objectifs sont de nouveau en cours.'; m.className = 'okmsg'; }
    else { m.textContent = "Objectifs en cours. Ils ne comptent que si l'automate est en RUN, sans forçage."; m.className = 'sub'; }
  }
  exoSel.addEventListener('change', renderExo);
  twoStep($('exoStart'), 'Commencer cet exercice', 'Confirmer : remplacer la scène et le programme', () => {
    const x = EXOS[parseInt(exoSel.value, 10) || 0];
    if (!x) return;
    if (lecon) quitLecon('');
    exo = null;
    const e = replaceScene(x.scene);
    if (e) { $('exoMsg').textContent = e; $('exoMsg').className = 'err'; return; }
    src.value = x.depart; compile(false);
    exo = { x, hints: 0, won: false };
    const [ok, msg] = send(X.load_goals, x.conds);
    if (!ok) { quitExo(msg); return; }
    X.reset(); wantRun = true; if (mode === 'sim' && progOk) X.set_run(1);
    $('exoMsg').textContent = ''; renderExo();
  });
  $('exoHint').addEventListener('click', () => { if (exo && exo.hints < exo.x.hints.length) { exo.hints++; renderExo(); } });
  twoStep($('exoSol'), 'Voir la solution', 'Confirmer : remplacer mon programme', () => {
    if (!exo) return;
    src.value = exo.x.solution; compile(true); X.reset(); if (mode === 'sim' && progOk && wantRun) X.set_run(1);
    $('exoMsg').textContent = "Solution chargée dans l'onglet Programme : lisez-la, puis faites tourner l'usine."; $('exoMsg').className = 'sub'; exoKey = '';
  });
  $('exoQuit').addEventListener('click', () => quitExo('Exercice quitté. La scène et le programme restent en place.'));

  // ---------- Schéma de câblage ----------
  // Schéma de principe, dessiné à partir des entrées/sorties de la scène. Les fils sous tension passent au vert.
  let wireKey = '', wireEls = [];
  const WSYM = { btn: 'bouton', sens: 'capteur', las: 'laser', rentre: 'fin de course', sorti: 'fin de course', pot: 'potentiomètre', motor: 'moteur', push: 'électrovanne', stop: 'électrovanne', lamp: 'voyant', disp: 'afficheur', aru: "arrêt d'urgence NF", lflr: 'capteur d\'étage', kr: 'colonne', ko: 'colonne', kv: 'colonne', ks: 'sonnerie', door: 'porte NF', immat: 'barrière immatérielle', dlock: 'verrou de porte', div: 'électrovanne', col: 'capteur couleur' };
  function drawWire() {
    const key = IO.map((d) => d.name + d.kind).join('|');
    if (key === wireKey) return;
    wireKey = key; wireEls = [];
    const g = $('wireSvg'); g.textContent = '';
    const W = 344, RH = 58, MONO = 'ui-monospace,Menlo,Consolas,monospace';
    const txt = (x, y, t, o) => g.appendChild(svg('text', Object.assign({ x, y, fill: TXT, 'font-size': 11, 'font-family': MONO }, o || {}), t));
    const line = (x1, y1, x2, y2, o) => g.appendChild(svg('line', Object.assign({ x1, y1, x2, y2, stroke: OFF, 'stroke-width': 1.6 }, o || {})));
    let y = 18, ki = 0, kq = 0, wi = 0, wq = 0;
    const addrOf = (d) => (d.int ? (d.input ? '%IW' + (64 + 2 * wi++) : '%QW' + (64 + 2 * wq++)) : (d.input ? '%I' + (ki >> 3) + '.' + (ki++ & 7) : '%Q' + (kq >> 3) + '.' + (kq++ & 7)));
    const block = (title, input, railLabel) => {
      const list = IO.map((d, i) => [d, i]).filter((p) => p[0].input === input);
      txt(4, y, title, { 'font-size': 12, 'font-weight': 700, fill: '#9aa4b2' }); y += 12;
      const top = y, h = Math.max(1, list.length) * RH + 8;
      // Automate à gauche pour les sorties, à droite pour les entrées ; rail d'alimentation de l'autre côté.
      const px = input ? W - 96 : 4, rail = input ? 12 : W - 12;
      g.appendChild(svg('rect', { x: px, y: top, width: 92, height: h, fill: '#1c2128', stroke: TXT, 'stroke-width': 1.5, rx: 4 }));
      txt(px + 46, top + h - 6, 'AUTOMATE', { 'text-anchor': 'middle', 'font-size': 9, fill: '#9aa4b2' });
      line(rail, top, rail, top + h, { stroke: input ? '#ff6b5e' : '#5aa9ff', 'stroke-width': 2.2 });
      txt(rail, top - 3, railLabel, { 'text-anchor': input ? 'start' : 'end', 'font-size': 10, fill: input ? '#ff6b5e' : '#5aa9ff' });
      list.forEach(([d, i], k) => {
        const cy = top + 4 + k * RH + RH / 2, a = addrOf(d);
        const tx = input ? px : px + 92, sx = input ? 120 : W - 120; // borne de l'automate, centre du symbole
        txt(input ? px + 6 : px + 86, cy + 4, a, { 'text-anchor': input ? 'start' : 'end' });
        const bus = d.kind === 'detat' || d.kind === 'dvit' || d.kind === 'dcmd' || d.kind === 'dcons';
        const w1 = line(rail, cy, sx - (input ? 16 : -16), cy, bus ? { 'stroke-dasharray': '2 4', stroke: '#2c333d' } : {});
        const w2 = line(sx + (input ? 16 : -16), cy, tx, cy, bus ? { 'stroke-dasharray': '5 3' } : {});
        const round = d.kind === 'motor' || d.kind === 'lamp' || d.kind === 'kr' || d.kind === 'ko' || d.kind === 'kv';
        const box = g.appendChild(svg(round ? 'circle' : 'rect', round
          ? { cx: sx, cy, r: 13, fill: '#0f1216', stroke: TXT, 'stroke-width': 1.5 } : { x: sx - 16, y: cy - 11, width: 32, height: 22, fill: '#0f1216', stroke: TXT, 'stroke-width': 1.5, rx: 3 }));
        const glyph = { btn: '┤ ├', sens: '◇', las: '◇→', rentre: '┤ ├', sorti: '┤ ├', pot: '⌇', motor: 'M', push: 'EV', stop: 'EV', lamp: '✕', disp: '888', detat: 'VAR', dvit: 'VAR', dcmd: 'VAR', dcons: 'VAR', tnb: '◇', tnh: '◇', tniv: '4-20', tve: 'EV', tvs: 'EV', tp: 'M', aru: '┤/├', lflr: '◇', lm: 'M', lup: 'M', ldn: 'M', kr: '✕', ko: '✕', kv: '✕', ks: '♪', door: '┤/├', immat: 'OSSD', dlock: 'EV', div: 'EV', col: 'RVB' }[d.kind] || '?';
        txt(sx, cy + 4, glyph, { 'text-anchor': 'middle', 'font-size': 10 });
        const nm = d.name.length > 16 ? d.name.slice(0, 15) + '…' : d.name;
        txt(sx, cy - 17, nm, { 'text-anchor': 'middle', 'font-weight': 700 });
        txt(sx, cy + 24, bus ? 'par le réseau' : (WSYM[d.kind] || ''), { 'text-anchor': 'middle', 'font-size': 9, fill: '#9aa4b2' });
        if (!bus) wireEls.push({ i, int: d.int, input, w1, w2, box });
      });
      if (!list.length) txt(W / 2, top + RH / 2 + 8, input ? 'aucune entrée' : 'aucune sortie', { 'text-anchor': 'middle', fill: '#9aa4b2' });
      y = top + h + 26;
    };
    block('ENTRÉES', true, '+24 V');
    block('SORTIES', false, '0 V');
    g.setAttribute('viewBox', '0 0 ' + W + ' ' + y); g.setAttribute('width', W); g.setAttribute('height', y);
  }
  function wireLive(st) {
    drawWire();
    for (const e of wireEls) {
      const on = e.int ? st[ST.IO + e.i] !== 0 : st[ST.IO + e.i] > 0.5;
      // Entrée : le courant passe du +24 V à l'automate quand le contact est fermé. Sortie : de l'automate à la charge.
      e.w2.setAttribute('stroke', on ? ON : OFF);
      if (!e.input) e.w1.setAttribute('stroke', on ? ON : OFF); // sortie à 1 : le courant traverse la charge jusqu'au 0 V
      e.box.setAttribute('stroke', on ? ON : TXT);
    }
  }
  renderExo();

  $('bRun').addEventListener('click', () => { wantRun = true; if (mode === 'sim' && progOk) X.set_run(1); });
  $('bStop').addEventListener('click', () => { wantRun = false; X.set_run(0); });
  $('bReset').addEventListener('click', () => { X.reset(); });
  $('bLoad').addEventListener('click', () => { const [ok] = compile(true); if (!ok) $('loadMsg').textContent += " L'automate est arrêté en attendant la correction."; else if (lecon) profCheck(true); });
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((o) => o.setAttribute('aria-pressed', o === b));
    curTab = b.dataset.tab;
    TABS.forEach((t) => { $('tab-' + t).hidden = t !== b.dataset.tab; });
    placeCards();
    if (b.dataset.tab === 'graf') renderGraf();
    if (b.dataset.tab === 'watch') { fillList('dlWatch', watchNames()); renderWatch(); }
    if (b.dataset.tab === 'wire') drawWire();
    if (b.dataset.tab === 'lad' && !$('ladEdit').hidden) renderLadEd();
  }));
  // Panneaux déplaçables : sous l'usine (deux au plus, au choix) et table de forçage sous le ladder.
  // Un panneau n'est qu'à un endroit : son onglet à droite propose alors de le ramener.
  let curTab = 'prog';
  const K_LADWATCH = 'learnio.ladder.table', K_UNDER = 'learnio.sous.usine';
  const UNDER_T = { lad: 'Ladder', watch: 'Table de forçage', graf: 'GRAFCET', chrono: 'Chronogramme', vars: 'Variables' };
  let under = (() => { try { const a2 = JSON.parse(store.get(K_UNDER) || '[]'); return Array.isArray(a2) ? [0, 1].map((k) => (Object.prototype.hasOwnProperty.call(UNDER_T, a2[k]) ? a2[k] : '')) : ['', '']; } catch (e) { return ['', '']; } })();
  if (under[1] === under[0]) under[1] = '';
  const anchors = {};
  Object.keys(UNDER_T).forEach((id) => { const c = $('tab-' + id), a3 = document.createComment(id); c.parentNode.insertBefore(a3, c); anchors[id] = a3; });
  const goHome = (c, id) => { const a3 = anchors[id]; if (c.previousSibling !== a3) a3.parentNode.insertBefore(c, a3.nextSibling); };
  function fillUnder() {
    ['under1', 'under2'].forEach((sid, k) => {
      const sl = $(sid); sl.textContent = '';
      [['', k ? '— rien —' : '— rien —']].concat(Object.keys(UNDER_T).map((id) => [id, UNDER_T[id]])).forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; sl.appendChild(o); });
      sl.value = under[k];
    });
  }
  function placeCards() {
    const b = document.body, act = DET || b.classList.contains('fs-panel') ? ['', ''] : under;
    const ladShown = curTab === 'lad' || act.indexOf('lad') >= 0;
    const watchInLad = store.get(K_LADWATCH) === '1' && act.indexOf('watch') < 0 && ladShown;
    Object.keys(UNDER_T).forEach((id) => {
      const c = $('tab-' + id), k = act.indexOf(id);
      if (k >= 0) { const slot = $('underSlot' + (k + 1)); if (c.parentNode !== slot) slot.appendChild(c); c.dataset.titre = UNDER_T[id]; c.hidden = false; return; }
      delete c.dataset.titre;
      if (id === 'watch' && watchInLad) { const slot = $('ladWatchSlot'); if (c.parentNode !== slot) slot.appendChild(c); c.hidden = false; return; }
      goHome(c, id); c.hidden = curTab !== id;
    });
    const away = act.indexOf(curTab) >= 0;
    $('tab-away').hidden = !away;
    if (away) $('awayTxt').textContent = 'Le panneau « ' + UNDER_T[curTab] + ' » est affiché sous l\'usine.';
    $('ladWatchBtn').setAttribute('aria-pressed', String(store.get(K_LADWATCH) === '1'));
    if (act.indexOf('graf') >= 0 || curTab === 'graf') renderGraf();
    if (act.indexOf('watch') >= 0 || watchInLad || curTab === 'watch') { fillList('dlWatch', watchNames()); renderWatch(); }
    if (ladShown && !$('ladEdit').hidden) renderLadEd();
  }
  const saveUnder = () => store.set(K_UNDER, JSON.stringify(under));
  ['under1', 'under2'].forEach((sid, k) => $(sid).addEventListener('change', () => {
    under[k] = Object.prototype.hasOwnProperty.call(UNDER_T, $(sid).value) ? $(sid).value : '';
    if (under[0] && under[0] === under[1]) under[1 - k] = '';
    saveUnder(); fillUnder(); placeCards();
  }));
  $('awayBack').addEventListener('click', () => { const k = under.indexOf(curTab); if (k >= 0) { under[k] = ''; saveUnder(); fillUnder(); placeCards(); } });
  $('ladWatchBtn').addEventListener('click', () => { store.set(K_LADWATCH, store.get(K_LADWATCH) === '1' ? '0' : '1'); placeCards(); });
  function setMode(m) {
    ghost = null;
    mode = m;
    if (!v3dOn) setFlat(flatPref(m)); // la vue 3D reste ouverte : on peut aussi modifier l'usine en 3D
    if (v3dOn) $('viewHint').textContent = m === 'edit' ? HINT_3D_EDIT : HINT_3D;
    $('mSim').setAttribute('aria-pressed', m === 'sim'); $('mEdit').setAttribute('aria-pressed', m === 'edit');
    $('desk').hidden = m !== 'sim'; $('editor').hidden = m !== 'edit'; $('tools').hidden = m !== 'edit';
    if (started) layout();
    cv.classList.toggle('edit', m === 'edit'); document.body.classList.toggle('mode-edit', m === 'edit');
    X.set_run(0); X.reset();
    if (m === 'sim') { sel = -1; multi = []; moveDrag = null; rectSel = null; if (progOk && wantRun) X.set_run(1); }
    else edMsg(progOk ? '' : 'Le programme ne correspond pas à la scène : voir l\'onglet Programme.', !progOk);
    refreshInspector(); layout();
  }
  $('mSim').addEventListener('click', () => setMode('sim'));
  $('mEdit').addEventListener('click', () => setMode('edit'));
  window.addEventListener('resize', layout);
  if (window.ResizeObserver) { let lastW = 0; new ResizeObserver(() => { const w = $('stageIn').clientWidth; if (w !== lastW) { lastW = w; layout(); } }).observe($('stageIn')); }

