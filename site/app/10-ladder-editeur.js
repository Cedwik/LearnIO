  // --- Éditeur ladder visuel : une palette, un schéma, et deux gestes équivalents :
  // glisser un élément de la palette sur le fil, ou toucher l'élément puis toucher l'endroit voulu.
  const LTOOLS = [['no', '┤ ├', 'Contact'], ['nc', '┤/├', 'Contact inversé'], ['P', '┤P├', 'Front montant'], ['N', '┤N├', 'Front descendant'], ['cmp', '┤>├', 'Comparaison'],
    ['=', '( )', 'Bobine'], ['S', '(S)', 'Mise à 1'], ['R', '(R)', 'Mise à 0'], ['TON', 'TON', 'Temporisation'], ['TOF', 'TOF', 'Retombée'], ['CTU', 'CTU', 'Compteur'], ['CTD', 'CTD', 'Décompteur']];
  const isCT = (t) => t === 'no' || t === 'nc' || t === 'P' || t === 'N' || t === 'cmp';
  const newCt = (t) => (t === 'cmp' ? { n: '', neg: false, cmp: { a: '', op: '>', b: '0' } } : t === 'P' || t === 'N' ? { n: '', neg: false, e: t } : { n: '', neg: t === 'nc' });
  const ctType = (c) => (c.cmp ? 'cmp' : c.e ? c.e : c.neg ? 'nc' : 'no');
  let ladTool = null, ladSel = null, ladDrag = null, ladSkip = false, ladMulti = false;
  function ladHint(t, bad) { const m = $('ladMsg'); m.textContent = t || ''; m.className = t ? (bad ? 'err' : 'sub') : ''; }
  function ladArm(kind, move) { const e = $('ladEdit'); e.dataset.ltool = kind || ''; e.dataset.lmove = move ? '1' : ''; }
  function ladSetTool(t) {
    ladTool = ladTool === t ? null : t;
    document.querySelectorAll('#ladPal button').forEach((b2) => b2.setAttribute('aria-pressed', b2.dataset.tool === ladTool));
    ladArm(ladTool ? (isCT(ladTool) ? 'contact' : 'coil') : '', false);
    ladHint(!ladTool ? '' : isCT(ladTool) ? 'Touchez maintenant un endroit du fil (en pointillés) pour y poser le contact.' : 'Touchez maintenant la bobine à remplacer, ou la zone « nouveau réseau ».');
  }
  // Où est un contact : { k, b, c } dans une ligne, ou { k, b, c, gb, gc } dans la branche gb du groupe posé en c.
  const ladList = (L) => (L.gb == null ? lad.rungs[L.k].br[L.b] : lad.rungs[L.k].br[L.b][L.c].par[L.gb]);
  const ladIdx = (L) => (L.gb == null ? L.c : L.gc);
  const sameLoc = (a, b) => a && b && a.k === b.k && a.b === b.b && a.c === b.c && a.gb === b.gb && a.gc === b.gc;
  // Pose un élément de la palette (type) ou déplace un contact existant (from) vers une cible.
  // Cibles : slot (ligne), gslot (branche d'un groupe), gnew (nouvelle branche d'un groupe), newbr (nouvelle ligne), new (nouveau réseau).
  function ladPut(type, tg, from) {
    const R = lad.rungs, fail = (t) => { ladHint(t, true); return false; };
    if (from || isCT(type)) {
      const item = from ? ladList(from)[ladIdx(from)] : newCt(type);
      if (!item || isGrp(item)) return false;
      let list, k = tg.k, i = tg.i, sel;
      if (tg.d === 'slot') { list = R[k].br[tg.b]; sel = { k, b: tg.b }; }
      else if (tg.d === 'gslot') { list = R[k].br[tg.b][tg.c].par[tg.gb]; sel = { k, b: tg.b, c: tg.c, gb: tg.gb }; }
      else if (tg.d === 'gnew') {
        const gp = R[k].br[tg.b][tg.c];
        if (gp.par.length >= 4) return fail('Quatre branches au maximum dans un groupe en parallèle.');
        list = []; gp.par.push(list); i = 0; sel = { k, b: tg.b, c: tg.c, gb: gp.par.length - 1 };
      } else if (tg.d === 'newbr') {
        if (R[k].br.length === 1 && !R[k].br[0].length) list = R[k].br[0];
        else { if (R[k].br.length >= 6) return fail('Six branches au maximum par réseau.'); list = []; R[k].br.push(list); }
        i = 0; sel = { k, b: R[k].br.indexOf(list) };
      } else if (tg.d === 'new') {
        if (R.length >= 40) return fail('Quarante réseaux au maximum.');
        list = []; R.push({ br: [list], coil: { t: '=', n: '', ms: 1000 } }); k = R.length - 1; i = 0; sel = { k, b: 0 };
      } else return false;
      const src = from ? ladList(from) : null;
      if (src !== list && list.length >= 8) return fail('Huit éléments au maximum sur une ligne.');
      // On marque l'ancienne place (null) avant d'insérer : les positions restent justes, le rangement retire la marque.
      if (from) src[ladIdx(from)] = null;
      list.splice(i, 0, item);
      ladNorm(R[k]); if (from && from.k !== k) ladNorm(R[from.k]);
      ladSel = ladFind(item);
    } else if (tg.d === 'coil') { R[tg.k].coil.t = type; ladSel = { k: tg.k, coil: true }; }
    else if (tg.d === 'new') {
      if (R.length >= 40) return fail('Quarante réseaux au maximum.');
      R.push({ br: [[]], coil: { t: type, n: '', ms: 1000 } }); ladSel = { k: R.length - 1, coil: true };
    } else return false;
    ladHint('');
    saveLad(); renderLadEd(); return true;
  }
  // Retrouve la place d'un contact après un changement.
  function ladFind(item) {
    for (let k = 0; k < lad.rungs.length; k++) for (let b = 0; b < lad.rungs[k].br.length; b++) {
      const row = lad.rungs[k].br[b];
      for (let c = 0; c < row.length; c++) {
        if (row[c] === item) return { k, b, c };
        if (isGrp(row[c])) for (let gb = 0; gb < row[c].par.length; gb++) { const gc = row[c].par[gb].indexOf(item); if (gc >= 0) return { k, b, c, gb, gc }; }
      }
    }
    return null;
  }
  function ladDelContact(L) {
    const list = ladList(L);
    if (L.c2 != null && L.gb == null) list.splice(Math.min(L.c, L.c2), Math.abs(L.c2 - L.c) + 1); else list.splice(ladIdx(L), 1);
    ladNorm(lad.rungs[L.k]);
    ladSel = null; saveLad(); renderLadEd();
  }
  // « En parallèle (OU) » : sur une plage de contacts d'une ligne, ou sur un contact déjà dans un groupe (nouvelle branche).
  function ladParallel(L) {
    const g = lad.rungs[L.k], row = g.br[L.b], nc = { n: '', neg: false };
    if (L.gb != null) {
      const gp = row[L.c];
      if (gp.par.length >= 4) { ladHint('Quatre branches au maximum dans un groupe en parallèle.', true); return; }
      gp.par.push([nc]);
    } else {
      const c0 = Math.min(L.c, L.c2 == null ? L.c : L.c2), c1 = Math.max(L.c, L.c2 == null ? L.c : L.c2), part = row.slice(c0, c1 + 1);
      if (part.length === 1 && isGrp(part[0])) { if (part[0].par.length >= 4) { ladHint('Quatre branches au maximum dans un groupe en parallèle.', true); return; } part[0].par.push([nc]); }
      else if (part.some(isGrp)) { ladHint('La sélection contient déjà un groupe en parallèle : choisissez seulement des contacts simples.', true); return; }
      else row.splice(c0, c1 - c0 + 1, { par: [part, [nc]] });
    }
    ladNorm(g); ladSel = ladFind(nc); ladMulti = false;
    ladHint('Contact ajouté en parallèle : donnez-lui un nom.', false);
    saveLad(); renderLadEd();
  }
  const SW = '#e6e9ed', LMONO = 'ui-monospace,Menlo,Consolas,monospace';
  function symContact(neg, mark) {
    const g = svg('svg', { width: 84, height: 26, viewBox: '0 0 84 26', 'aria-hidden': 'true' });
    [[0, 13, 32, 13, 2], [52, 13, 84, 13, 2], [32, 3, 32, 23, 3], [52, 3, 52, 23, 3]].forEach((l, j) => g.appendChild(svg('line', { x1: l[0], y1: l[1], x2: l[2], y2: l[3], stroke: SW, 'stroke-width': l[4], class: j ? '' : 'in' })));
    if (neg) g.appendChild(svg('line', { x1: 36, y1: 22, x2: 48, y2: 4, stroke: SW, 'stroke-width': 2 }));
    // Front (P, N) ou comparaison (>, = ...) : la marque au milieu du contact
    if (mark) g.appendChild(svg('text', { x: 42, y: 18, 'text-anchor': 'middle', fill: '#f2b53a', 'font-size': mark.length > 1 ? 11 : 13, 'font-weight': 700, 'font-family': LMONO }, mark));
    return g;
  }
  function symCoil(t) {
    const g = svg('svg', { width: 110, height: 26, viewBox: '0 0 110 26', 'aria-hidden': 'true' });
    if (BLOCKS.indexOf(t) >= 0) {
      g.appendChild(svg('line', { x1: 0, y1: 13, x2: 28, y2: 13, stroke: SW, 'stroke-width': 2, class: 'in' })); g.appendChild(svg('line', { x1: 82, y1: 13, x2: 110, y2: 13, stroke: SW, 'stroke-width': 2 }));
      g.appendChild(svg('rect', { x: 28, y: 1.5, width: 54, height: 23, fill: 'none', stroke: SW, 'stroke-width': 2, rx: 3 }));
      g.appendChild(svg('text', { x: 55, y: 18, 'text-anchor': 'middle', fill: SW, 'font-size': 12, 'font-weight': 700, 'font-family': LMONO }, t));
    } else {
      g.appendChild(svg('line', { x1: 0, y1: 13, x2: 39, y2: 13, stroke: SW, 'stroke-width': 2, class: 'in' })); g.appendChild(svg('line', { x1: 71, y1: 13, x2: 110, y2: 13, stroke: SW, 'stroke-width': 2 }));
      g.appendChild(svg('path', { d: 'M46 3 Q34 13 46 23', fill: 'none', stroke: SW, 'stroke-width': 2.5 })); g.appendChild(svg('path', { d: 'M64 3 Q76 13 64 23', fill: 'none', stroke: SW, 'stroke-width': 2.5 }));
      if (t !== '=') g.appendChild(svg('text', { x: 55, y: 18, 'text-anchor': 'middle', fill: SW, 'font-size': 13, 'font-weight': 700, 'font-family': LMONO }, t));
    }
    return g;
  }
  function ladInspector(k, names) {
    const g = lad.rungs[k], box = mk('div', 'linsp'), redo2 = () => { saveLad(); renderLadEd(); };
    const chipRow = (list, cur, pick) => {
      const r = mk('div', 'acts');
      list.forEach((n) => { const b2 = mk('button', 'chip mono', n); b2.setAttribute('aria-pressed', n === cur); b2.addEventListener('click', () => pick(n)); r.appendChild(b2); });
      return r;
    };
    const act = (text, id, fn, cls) => { const b2 = mk('button', cls || null, text); b2.dataset.act = id; b2.addEventListener('click', fn); return b2; };
    if (ladSel.coil) {
      const c = g.coil;
      box.appendChild(mk('b', null, ({ TON: 'Temporisation', TOF: 'Temporisation à la retombée', CTU: 'Compteur', CTD: 'Décompteur' }[c.t] || 'Bobine') + ' du réseau ' + (k + 1)));
      const ts = mk('select'); ts.setAttribute('aria-label', 'Type de bobine');
      COILS.forEach(([v, l]) => { const o = mk('option', null, l); o.value = v; ts.appendChild(o); });
      ts.value = c.t; ts.addEventListener('change', () => { c.t = ts.value; redo2(); });
      const blk = BLOCKS.indexOf(c.t) >= 0, cnt = c.t === 'CTU' || c.t === 'CTD';
      const row = mk('div', 'row'); row.append(ts, nameField(c.n, 'dlCoils', blk ? 'Nom du bloc' : 'Nom de la bobine', NAME_RE, (v) => { c.n = v; redo2(); }));
      if (c.t === 'TON' || c.t === 'TOF') row.append(msField(c.ms, 'Durée en millisecondes', (v) => { c.ms = v; redo2(); }), mk('span', 'sub', 'ms'));
      if (cnt) {
        const pv = mk('input', 'mono'); pv.type = 'number'; pv.min = '-32768'; pv.max = '32767'; pv.step = '1'; pv.value = String(c.pv == null ? 5 : c.pv); pv.dataset.f = 'pv';
        pv.setAttribute('aria-label', c.t === 'CTU' ? 'Valeur à atteindre (PV)' : 'Valeur de départ (PV)'); pv.style.width = '7em';
        pv.addEventListener('change', () => { const v = parseInt(pv.value, 10); if (Number.isInteger(v) && v >= -32768 && v <= 32767) { c.pv = v; redo2(); } else pv.value = String(c.pv); });
        row.append(mk('span', 'sub', 'PV'), pv);
      }
      box.appendChild(row);
      if (cnt) {
        const r2 = mk('div', 'row'); const rf = nameField(c.r || '', 'dlContacts', c.t === 'CTU' ? 'Remise à zéro (R), facultatif' : 'Chargement de PV (LD), facultatif', /^([A-Z_][A-Z0-9_]{0,23})?$/, (v) => { c.r = v; redo2(); });
        rf.dataset.f = 'r'; r2.append(mk('span', 'sub', c.t === 'CTU' ? 'Remise à zéro' : 'Chargement'), rf); box.appendChild(r2);
      }
      if (!blk) box.appendChild(chipRow(names.coils, c.n, (n) => { c.n = n; redo2(); }));
      else box.appendChild(mk('p', 'sub', !c.n ? 'Donnez-lui un nom, par exemple ' + ({ TON: 'T1', TOF: 'T1', CTU: 'C1', CTD: 'C1' }[c.t]) + '.'
        : c.t === 'TON' ? 'Le contact ' + c.n + '.Q passe à 1 quand le réseau est à 1 depuis ' + c.ms + ' ms.'
        : c.t === 'TOF' ? 'Le contact ' + c.n + '.Q reste à 1 encore ' + c.ms + ' ms après que le réseau est retombé à 0.'
        : c.t === 'CTU' ? 'Compte les fronts montants du réseau. ' + c.n + '.Q passe à 1 quand ' + c.n + '.CV atteint ' + c.pv + '.'
        : 'Décompte les fronts montants du réseau à partir de ' + c.pv + ' (après un chargement). ' + c.n + '.Q passe à 1 à 0.'));
    } else if (ladSel.c2 != null && ladSel.c2 !== ladSel.c) {
      // Plusieurs éléments d'une même ligne
      const row0 = g.br[ladSel.b], c0 = Math.min(ladSel.c, ladSel.c2), c1 = Math.max(ladSel.c, ladSel.c2);
      const nm = row0.slice(c0, c1 + 1).map((x) => (isGrp(x) ? '(…)' : x.n || '?'));
      box.appendChild(mk('b', null, nm.length + ' éléments sélectionnés : ' + nm.join(', ')));
      const row = mk('div', 'row');
      row.append(act('+ en parallèle de ces contacts (OU)', 'par', () => ladParallel(ladSel)),
        act('Supprimer', 'del', () => ladDelContact(ladSel), 'danger'),
        act('Annuler la sélection', 'unsel', () => { ladSel = { k, b: ladSel.b, c: ladSel.c }; ladMulti = false; renderLadEd(); }));
      box.appendChild(row);
    } else {
      const list = ladList(ladSel), c = list && list[ladIdx(ladSel)];
      if (!c || isGrp(c)) return null;
      const inGrp = ladSel.gb != null;
      box.appendChild(mk('b', null, (c.cmp ? 'Comparaison' : 'Contact') + ' du réseau ' + (k + 1) + (inGrp ? ', dans un groupe en parallèle' : '')));
      // Sorte de contact : normal, inversé, front montant, front descendant, comparaison
      const kinds = mk('div', 'acts');
      [['no', '┤ ├ Normal'], ['nc', '┤/├ Inversé'], ['P', '┤P├ Front montant'], ['N', '┤N├ Front descendant'], ['cmp', '┤>├ Comparaison']].forEach(([v, l]) => {
        const b2 = mk('button', 'chip', l); b2.dataset.kind = v; b2.setAttribute('aria-pressed', String(ctType(c) === v));
        b2.addEventListener('click', () => { const n0 = c.n; const nc = newCt(v); Object.keys(c).forEach((key) => delete c[key]); Object.assign(c, nc); if (v !== 'cmp') c.n = n0 || ''; redo2(); });
        kinds.appendChild(b2);
      });
      box.appendChild(kinds);
      const row = mk('div', 'row'), i0 = ladIdx(ladSel);
      if (c.cmp) {
        const ops = mk('div', 'acts');
        CMP_OPS.forEach((op) => { const b2 = mk('button', 'chip mono', op); b2.dataset.op = op; b2.setAttribute('aria-pressed', String(c.cmp.op === op)); b2.addEventListener('click', () => { c.cmp.op = op; redo2(); }); ops.appendChild(b2); });
        const fa = nameField(c.cmp.a, 'dlInts', 'Valeur de gauche (variable ou nombre)', OPD_RE, (v) => { c.cmp.a = v; redo2(); });
        const fb = nameField(c.cmp.b, 'dlInts', 'Valeur de droite (variable ou nombre)', OPD_RE, (v) => { c.cmp.b = v; redo2(); });
        fa.dataset.cmp = 'a'; fb.dataset.cmp = 'b';
        const rc = mk('div', 'row'); rc.append(fa, ops, fb); box.appendChild(rc);
        box.appendChild(mk('p', 'sub', 'Passant quand la comparaison est vraie. Exemples : CUVE_NIV > 20000, C1.CV >= 5, T1.ET < 300.'));
      } else {
        box.appendChild(chipRow(names.contacts, c.n, (n) => { c.n = n; redo2(); }));
        row.append(nameField(c.n, 'dlContacts', 'Nom du contact', REF_RE, (v) => { c.n = v; redo2(); }));
        if (c.e) box.appendChild(mk('p', 'sub', c.e === 'P' ? 'Passant un seul cycle, quand la variable passe de 0 à 1.' : 'Passant un seul cycle, quand la variable passe de 1 à 0.'));
      }
      row.append(
        act('←', 'left', () => { if (i0 > 0) { list.splice(i0 - 1, 0, list.splice(i0, 1)[0]); ladSel = ladFind(c); redo2(); } }, 'ic'),
        act('→', 'right', () => { if (i0 < list.length - 1) { list.splice(i0 + 1, 0, list.splice(i0, 1)[0]); ladSel = ladFind(c); redo2(); } }, 'ic'),
        act('Supprimer', 'del', () => ladDelContact(ladSel), 'danger'));
      box.appendChild(row);
      const row2 = mk('div', 'row');
      row2.append(act('+ en parallèle (OU)', 'par', () => ladParallel(ladSel)),
        act('+ en série (ET)', 'ser', () => { if (list.length >= 8) { ladHint('Huit éléments au maximum sur une ligne.', true); return; } const nc = { n: '', neg: false }; list.splice(i0 + 1, 0, nc); ladSel = ladFind(nc); redo2(); }));
      if (!inGrp) {
        const mb = act(ladMulti ? 'Touchez le dernier contact…' : 'Choisir plusieurs contacts', 'multi', () => { ladMulti = !ladMulti; renderLadEd(); });
        mb.setAttribute('aria-pressed', String(ladMulti)); row2.appendChild(mb);
      }
      box.appendChild(row2);
      if (ladMulti) box.appendChild(mk('p', 'sub', 'Touchez un autre contact de la même ligne : tous ceux entre les deux seront sélectionnés. Ensuite, « + en parallèle (OU) » met un contact en parallèle de ce morceau seulement. À la souris : Maj + clic.'));
    }
    return box;
  }
  function renderLadEd() {
    const box = $('ladEd'); box.textContent = '';
    const mems = new Set(), tons = [];
    const ints = IO.filter((d) => d.int).map((d) => d.name);
    lad.rungs.forEach((g) => { if (g.coil.n) { if (BLOCKS.indexOf(g.coil.t) >= 0) { tons.push(g.coil.n + '.Q'); ints.push(g.coil.n + (g.coil.t === 'CTU' || g.coil.t === 'CTD' ? '.CV' : '.ET')); } else if (!IO.some((d) => d.name === g.coil.n)) mems.add(g.coil.n); } });
    const names = { contacts: boolIO(true).concat(boolIO(false), Array.from(mems), tons), coils: boolIO(false).concat(Array.from(mems)) };
    fillList('dlContacts', names.contacts); fillList('dlCoils', names.coils); fillList('dlInts', ints);
    if (ladSel && !lad.rungs[ladSel.k]) ladSel = null;
    if (ladSel && !ladSel.coil) { let ok2 = false; try { const l = ladList(ladSel); ok2 = !!l && l[ladIdx(ladSel)] != null && (ladSel.c2 == null || ladSel.c2 < l.length); } catch (e) { ok2 = false; } if (!ok2) ladSel = null; }
    const redo2 = () => { saveLad(); renderLadEd(); };
    const target = (el, d, k, b2, i, label) => { el.dataset.d = d; if (k != null) el.dataset.k = k; if (b2 != null) el.dataset.b = b2; if (i != null) el.dataset.i = i; el.setAttribute('aria-label', label); return el; };
    lad.rungs.forEach((g, k) => {
      const card = mk('div', 'rung lrung');
      const head = mk('div', 'row'), ti = mk('input', 'ltitle');
      ti.type = 'text'; ti.maxLength = 60; ti.value = okTitle(g.t); ti.placeholder = 'nom du réseau (facultatif)'; ti.setAttribute('aria-label', 'Nom du réseau ' + (k + 1)); ti.autocomplete = 'off';
      ti.addEventListener('change', () => { g.t = okTitle(ti.value); ti.value = g.t; saveLad(); });
      head.append(mk('b', null, 'Réseau ' + (k + 1)), ti);
      if (k > 0) head.appendChild(iconBtn('↑', 'Monter le réseau ' + (k + 1), () => { lad.rungs.splice(k - 1, 0, lad.rungs.splice(k, 1)[0]); ladSel = null; redo2(); }));
      if (k < lad.rungs.length - 1) head.appendChild(iconBtn('↓', 'Descendre le réseau ' + (k + 1), () => { lad.rungs.splice(k + 1, 0, lad.rungs.splice(k, 1)[0]); ladSel = null; redo2(); }));
      head.appendChild(iconBtn('✕', 'Supprimer le réseau ' + (k + 1), () => { lad.rungs.splice(k, 1); ladSel = null; redo2(); }));
      card.appendChild(head);
      const lr = mk('div', 'lr'), lbr = mk('div', 'lbr');
      // Un contact du schéma (L : sa place)
      const ctEl = (c, L) => {
        const inRange = ladSel && !ladSel.coil && ladSel.k === L.k && ladSel.b === L.b && L.gb == null && ladSel.gb == null && ladSel.c2 != null && L.c >= Math.min(ladSel.c, ladSel.c2) && L.c <= Math.max(ladSel.c, ladSel.c2);
        const el = mk('button', 'lc' + (sameLoc(ladSel, L) || inRange ? ' sel' : '') + (c.n ? '' : ' bad'));
        el.dataset.k = L.k; el.dataset.b = L.b; el.dataset.c = L.c; if (L.gb != null) { el.dataset.gb = L.gb; el.dataset.gc = L.gc; }
        const txt = c.cmp ? (c.cmp.a || '?') + ' ' + c.cmp.op + ' ' + (c.cmp.b || '?') : c.n || '?';
        if (c.cmp ? c.cmp.a && c.cmp.b : c.n) el.classList.remove('bad'); else el.classList.add('bad');
        el.setAttribute('aria-label', (c.cmp ? 'Comparaison ' : c.e === 'P' ? 'Front montant ' : c.e === 'N' ? 'Front descendant ' : c.neg ? 'Contact inversé ' : 'Contact ') + txt + ', réseau ' + (L.k + 1));
        el.append(mk('span', 'mono lnm', txt), symContact(c.neg, c.cmp ? c.cmp.op : c.e || ''));
        el.addEventListener('pointerdown', (e) => ladGrab(e, ctType(c), L, txt));
        el.addEventListener('click', (e) => {
          if (ladSkip) return;
          // Plusieurs contacts : Maj + clic, ou le bouton « Choisir plusieurs contacts » puis un toucher
          if ((ladMulti || e.shiftKey) && ladSel && !ladSel.coil && ladSel.gb == null && L.gb == null && ladSel.k === L.k && ladSel.b === L.b) { ladSel = { k: L.k, b: L.b, c: ladSel.c, c2: L.c }; ladMulti = false; }
          else { ladSel = L; ladMulti = false; }
          renderLadEd();
        });
        return el;
      };
      const slotEl = (L, i, last, label) => {
        const sl = target(mk('button', 'lslot' + (last ? ' last' : '')), L.gb == null ? 'slot' : 'gslot', L.k, L.b, i, label);
        if (L.gb != null) { sl.dataset.c = L.c; sl.dataset.gb = L.gb; }
        const tg = L.gb == null ? { d: 'slot', k: L.k, b: L.b, i } : { d: 'gslot', k: L.k, b: L.b, c: L.c, gb: L.gb, i };
        sl.addEventListener('click', () => { if (ladSkip) return; if (ladTool && isCT(ladTool)) ladPut(ladTool, tg); else ladHint("Choisissez d'abord un contact dans la palette, puis touchez le fil.", false); });
        return sl;
      };
      g.br.forEach((row, bi) => {
        const r = mk('div', 'lrow');
        row.forEach((x, ci) => {
          r.appendChild(slotEl({ k, b: bi }, ci, false, 'Poser ici : réseau ' + (k + 1) + ', ligne ' + (bi + 1) + ', position ' + (ci + 1)));
          if (!isGrp(x)) { r.appendChild(ctEl(x, { k, b: bi, c: ci })); return; }
          // Groupe de contacts en parallèle au milieu de la ligne
          const gp = mk('div', 'lgrp'); gp.dataset.k = k; gp.dataset.b = bi; gp.dataset.c = ci;
          x.par.forEach((pb, gb) => {
            const gr = mk('div', 'lrow lgrow');
            pb.forEach((c, gc) => { gr.appendChild(slotEl({ k, b: bi, c: ci, gb }, gc, false, 'Poser ici, dans le groupe en parallèle')); gr.appendChild(ctEl(c, { k, b: bi, c: ci, gb, gc })); });
            gr.appendChild(slotEl({ k, b: bi, c: ci, gb }, pb.length, true, 'Poser ici, au bout de la branche ' + (gb + 1) + ' du groupe'));
            gp.appendChild(gr);
          });
          if (x.par.length < 4) {
            const ad = target(mk('button', 'lgadd', '+ OU'), 'gnew', k, bi, null, 'Ajouter une branche à ce groupe en parallèle');
            ad.dataset.c = ci;
            ad.addEventListener('click', () => { if (ladSkip) return; ladPut(ladTool && isCT(ladTool) ? ladTool : 'no', { d: 'gnew', k, b: bi, c: ci }); });
            gp.appendChild(ad);
          }
          gp.append(mk('i', 'lvj l'), mk('i', 'lvj r'));
          r.appendChild(gp);
        });
        r.appendChild(slotEl({ k, b: bi }, row.length, true, 'Poser ici : réseau ' + (k + 1) + ', ligne ' + (bi + 1) + ', au bout'));
        lbr.appendChild(r);
      });
      if (g.br.length < 6) {
        const nb = target(mk('button', 'lnewbr', '+ OU sur toute la ligne'), 'newbr', k, null, null, 'Nouvelle branche en parallèle dans le réseau ' + (k + 1));
        nb.addEventListener('click', () => { if (ladSkip) return; ladPut(ladTool && isCT(ladTool) ? ladTool : 'no', { d: 'newbr', k }); });
        lbr.appendChild(nb);
      }
      if (g.br.length > 1) lbr.appendChild(mk('i', 'ljoin'));
      const coil = target(mk('button', 'lcoil' + (ladSel && ladSel.coil && ladSel.k === k ? ' sel' : '') + (g.coil.n ? '' : ' bad')), 'coil', k, null, null, 'Bobine ' + (g.coil.n || 'sans nom') + ', réseau ' + (k + 1));
      coil.dataset.lk = k;
      coil.append(mk('span', 'mono lnm', (g.coil.n || '?') + (g.coil.t === 'TON' ? ' ' + g.coil.ms + ' ms' : '')), symCoil(g.coil.t));
      coil.addEventListener('click', () => { if (ladSkip) return; if (ladTool && !isCT(ladTool)) ladPut(ladTool, { d: 'coil', k }); else { ladSel = { k, coil: true }; renderLadEd(); } });
      const lw = mk('i', 'lwire'); lw.dataset.lk = k;
      lr.append(lbr, lw, coil);
      const sc = mk('div', 'lscroll'); sc.appendChild(lr); card.appendChild(sc);
      if (ladSel && ladSel.k === k) { const ins = ladInspector(k, names); if (ins) card.appendChild(ins); }
      box.appendChild(card);
      ladJoins(card);
    });
    const nw = target(mk('button', 'lnew', lad.rungs.length ? '+ nouveau réseau : déposez ou touchez ici' : 'Glissez ici un contact ou une bobine de la palette pour créer le premier réseau'), 'new', null, null, null, 'Nouveau réseau');
    nw.addEventListener('click', () => { if (ladSkip) return; ladPut(ladTool || 'no', { d: 'new' }); });
    box.appendChild(nw);
    $('ladAdd').disabled = lad.rungs.length >= 40;
  }
  // En direct dans l'éditeur : si le schéma est celui qui tourne, contacts passants et bobines à 1 s'allument en vert.
  let ladLiveKey = '', ladLiveOk = false;
  function ladLive(st) {
    const box = $('ladEd');
    const key = JSON.stringify(lad) + '|' + loadedSrc.length + '|' + loadedSrc.slice(0, 200);
    if (key !== ladLiveKey) { ladLiveKey = key; const r = ladToScl(); ladLiveOk = mode === 'sim' && !!r.text && r.text === loadedSrc; }
    const live = ladLiveOk && mode === 'sim';
    $('ladLiveNote').hidden = !live;
    if (!live) { box.querySelectorAll('.on,.pw,.pin').forEach((e) => e.classList.remove('on', 'pw', 'pin')); return; }
    // Valeurs : entrées/sorties de la scène, puis variables internes du programme
    const B2 = {}, N2 = {};
    IO.forEach((d, i) => { if (d.int) N2[d.name] = st[ST.IO + i]; else B2[d.name] = st[ST.IO + i] > 0.5; });
    X.vars_dump();
    out().split('\n').forEach((l) => {
      const f = l.split('\t'); if (f.length < 3) return;
      if (f[1] === 'BOOL') B2[f[0]] = f[2] === '1';
      else if (f[1] === 'INT' || f[1] === 'DINT') N2[f[0]] = parseInt(f[2], 10) || 0;
      else { const q = /Q=(\d)/.exec(f[2]), et = /(?:ET|CV)=(-?\d+)/.exec(f[2]); B2[f[0] + '.Q'] = !!(q && q[1] === '1'); if (et) N2[f[0] + (/CV=/.test(f[2]) ? '.CV' : '.ET')] = parseInt(et[1], 10); }
    });
    const num = (v) => (/^-?[0-9]+$/.test(v) ? parseInt(v, 10) : N2[v] || 0);
    const cmpOk = (c) => { const a = num(c.a), b = num(c.b); return c.op === '=' ? a === b : c.op === '<>' ? a !== b : c.op === '<' ? a < b : c.op === '>' ? a > b : c.op === '<=' ? a <= b : a >= b; };
    // Le courant part du rail de gauche : un fil est vert jusqu'où il arrive (comme en ligne dans TIA Portal).
    // Nom du contact en vert : sa variable le laisse passer. Symbole en vert : le courant le traverse.
    const M = new Map(), lkey = (t, d) => [t, d.k, d.b, d.c, d.gb, d.gc, d.i].join('|');
    box.querySelectorAll('.lslot,.lc,.lgrp').forEach((el) => M.set(lkey(el.classList.contains('lslot') ? 's' : el.classList.contains('lc') ? 'c' : 'g', el.dataset), el));
    const at = (t, k, b, c, gb, gc, i) => M.get(lkey(t, { k, b, c, gb, gc, i }));
    const put = (el, cls, v) => { if (el) el.classList.toggle(cls, !!v); };
    const passOf = (c) => (c.cmp ? cmpOk(c.cmp) : c.e ? false : (!!B2[c.n]) !== !!c.neg);
    const contact = (el, c, p) => { const ok = passOf(c); put(el, 'on', ok); put(el, 'pin', p); put(el, 'pw', p && ok); return p && ok; };
    lad.rungs.forEach((g, k) => {
      let rp = false;
      g.br.forEach((row, bi) => {
        let p = true;
        row.forEach((x, ci) => {
          put(at('s', k, bi, undefined, undefined, undefined, ci), 'pw', p);
          if (!isGrp(x)) { p = contact(at('c', k, bi, ci), x, p); return; }
          const gp = at('g', k, bi, ci); let o = false;
          x.par.forEach((pb, gb) => {
            let q = p;
            pb.forEach((c, gc) => { put(at('s', k, bi, ci, gb, undefined, gc), 'pw', q); q = contact(at('c', k, bi, ci, gb, gc), c, q); });
            put(at('s', k, bi, ci, gb, undefined, pb.length), 'pw', q); o = o || q;
          });
          if (gp) { put(gp.querySelector(':scope > .lvj.l'), 'pw', p); put(gp.querySelector(':scope > .lvj.r'), 'pw', o); }
          p = o;
        });
        put(at('s', k, bi, undefined, undefined, undefined, row.length), 'pw', p);
        rp = rp || p;
      });
      const lw = box.querySelector('.lwire[data-lk="' + k + '"]');
      if (lw) { put(lw, 'pw', rp); put(lw.parentNode.querySelector('.lbr > .ljoin'), 'pw', rp); }
      const coil = box.querySelector('.lcoil[data-lk="' + k + '"]');
      if (coil) { put(coil, 'pin', rp); put(coil, 'on', BLOCKS.indexOf(g.coil.t) >= 0 ? !!B2[g.coil.n + '.Q'] : !!B2[g.coil.n]); }
    });
  }
  // Les traits verticaux relient le fil de la première ligne à celui de la dernière (fil de 50 à 52 px du haut d'une ligne).
  function ladJoins(card) {
    const span = (el, rows) => { if (rows.length < 2) { el.style.display = 'none'; return; } const t = rows[0].offsetTop + 50; el.style.top = t + 'px'; el.style.height = (rows[rows.length - 1].offsetTop + 52 - t) + 'px'; el.style.bottom = 'auto'; };
    card.querySelectorAll('.lbr').forEach((lb) => { const j = lb.querySelector(':scope > .ljoin'); if (j) span(j, [...lb.querySelectorAll(':scope > .lrow')]); });
    card.querySelectorAll('.lgrp').forEach((gp) => { const rows = [...gp.querySelectorAll(':scope > .lgrow')]; gp.querySelectorAll(':scope > .lvj').forEach((v) => span(v, rows)); });
  }
  // Palette
  LTOOLS.forEach(([id, sym, label]) => {
    const b2 = mk('button'); b2.dataset.tool = id; b2.setAttribute('aria-pressed', 'false');
    b2.append(mk('b', 'mono', sym), mk('span', null, label));
    b2.addEventListener('pointerdown', (e) => ladGrab(e, id, null, sym));
    b2.addEventListener('click', () => { if (!ladSkip) ladSetTool(id); });
    $('ladPal').appendChild(b2);
  });
  // Glisser-déposer. À la souris, tout se glisse. Au doigt, seule la palette se glisse :
  // sur le schéma, le doigt doit pouvoir faire défiler la page, on y touche donc pour sélectionner.
  function ladGrab(e, type, from, label) {
    if (e.button > 0 || (from && e.pointerType !== 'mouse')) return;
    ladDrag = { type, from, label, x: e.clientX, y: e.clientY, on: false, ghost: null, over: null };
  }
  const ladAccept = (d, t) => { const k = t.dataset.d; return d.from || isCT(d.type) ? k === 'slot' || k === 'gslot' || k === 'gnew' || k === 'newbr' || k === 'new' || (k === 'trash' && !!d.from) : k === 'coil' || k === 'new'; };
  document.addEventListener('pointermove', (e) => {
    const d = ladDrag;
    if (!d) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
      d.on = true; d.ghost = mk('div', 'lghost mono', d.label); document.body.appendChild(d.ghost);
      ladArm(d.from || isCT(d.type) ? 'contact' : 'coil', !!d.from);
    }
    d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px';
    d.cx = e.clientX; d.cy = e.clientY;
    ladOver(d);
    // Près du haut ou du bas de l'écran : la page défile toute seule, pour atteindre un réseau plus bas.
    if (!d.raf) d.raf = requestAnimationFrame(function tick() {
      if (ladDrag !== d) return;
      const box = scrollBox($('ladEd')), r = box === document.scrollingElement ? { top: 0, bottom: innerHeight } : box.getBoundingClientRect();
      const v = d.cy < r.top + 70 ? -Math.ceil((r.top + 70 - d.cy) / 6) : d.cy > r.bottom - 70 ? Math.ceil((d.cy - r.bottom + 70) / 6) : 0;
      if (v) { box.scrollTop += v; ladOver(d); }
      d.raf = requestAnimationFrame(tick);
    });
  });
  // L'endroit visé est sous le doigt (pas sous l'étiquette, qui flotte au-dessus).
  function ladOver(d) {
    const el = document.elementFromPoint(d.cx, d.cy), t = el && el.closest ? el.closest('[data-d]') : null, ok = t && ladAccept(d, t) ? t : null;
    // Près du bord d'un réseau plus large que le panneau : on le fait défiler pour atteindre la suite.
    const sc = el && el.closest ? el.closest('.lscroll') : null;
    if (sc) { const r = sc.getBoundingClientRect(); if (d.cx > r.right - 40) sc.scrollLeft += 16; else if (d.cx < r.left + 40) sc.scrollLeft -= 16; }
    if (d.over && d.over !== ok) d.over.classList.remove('over');
    d.over = ok; if (ok) ok.classList.add('over');
    if (d.ghost) d.ghost.classList.toggle('ok', !!ok);
  }
  function scrollBox(el) {
    for (let n = el && el.parentElement; n && n !== document.body; n = n.parentElement) {
      const o = getComputedStyle(n).overflowY;
      if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 2) return n;
    }
    return document.scrollingElement;
  }
  function ladDrop(cancel) {
    const d = ladDrag;
    if (!d) return;
    ladDrag = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    if (!d.on) return;
    d.ghost.remove(); ladSkip = true; setTimeout(() => { ladSkip = false; }, 60);
    const t = d.over;
    if (t) t.classList.remove('over');
    ladTool = null; document.querySelectorAll('#ladPal button').forEach((b2) => b2.setAttribute('aria-pressed', 'false')); ladArm('', false);
    if (cancel || !t) { ladHint(d.from ? '' : 'Lâchez l\'élément sur un endroit en pointillés du schéma.', false); return; }
    const num = (v) => (v == null ? undefined : parseInt(v, 10));
    if (t.dataset.d === 'trash') { if (d.from) ladDelContact(d.from); return; }
    ladPut(d.type, { d: t.dataset.d, k: num(t.dataset.k), b: num(t.dataset.b), c: num(t.dataset.c), gb: num(t.dataset.gb), i: num(t.dataset.i) }, d.from);
  }
  document.addEventListener('pointerup', () => ladDrop(false));
  document.addEventListener('pointercancel', () => ladDrop(true));
  $('ladAdd').addEventListener('click', () => { lad.rungs.push({ br: [[]], coil: { t: '=', n: '', ms: 1000 } }); ladSel = { k: lad.rungs.length - 1, coil: true }; saveLad(); renderLadEd(); });
  twoStep($('ladClear'), 'Tout vider', 'Confirmer : tout vider', () => { lad = { rungs: [] }; ladSel = null; saveLad(); renderLadEd(); $('ladMsg').textContent = ''; $('ladMsg').className = ''; });
  twoStep($('ladApply'), 'Appliquer au programme', 'Confirmer : remplacer le programme', () => {
    const r = ladToScl(), m = $('ladMsg');
    if (r.err) { m.textContent = r.err; m.className = 'err'; return; }
    if (applyGenerated(r.text, m, 'Ladder')) { ladGen = r.text; setLadMode(false); }
  });
  function setLadMode(ed) {
    $('ladView').hidden = ed; $('ladEdit').hidden = !ed;
    $('ladSee').setAttribute('aria-pressed', !ed); $('ladMod').setAttribute('aria-pressed', ed);
    if (ed) {
      // Schéma vide alors qu'un programme tourne : on le reprend tout de suite (rien à perdre).
      if (!lad.rungs.length && progOk && src.value.trim()) ladImportNow();
      // Le programme a changé depuis le dernier « Appliquer » : on le signale.
      else if (lad.rungs.length && progOk && ladGen !== null && ladGen !== src.value) ladHint('Le programme a changé depuis ce schéma : « Reprendre le programme chargé » pour repartir du programme actuel.', false);
      renderLadEd();
    }
  }
  $('ladSee').addEventListener('click', () => setLadMode(false));
  $('ladMod').addEventListener('click', () => setLadMode(true));

