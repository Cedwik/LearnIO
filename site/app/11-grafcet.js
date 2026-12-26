  // --- GRAFCET : des étapes, leurs actions, et des transitions vers d'autres étapes. La première étape est l'étape initiale.
  let graf = { steps: [{ acts: [], tr: [] }] }, grafGen = null, grafKey = '';
  function cleanGraf(o) {
    const r = { steps: [] };
    if (o && Array.isArray(o.steps)) o.steps.slice(0, 12).forEach((st0) => {
      if (!st0) return;
      const acts = (Array.isArray(st0.acts) ? st0.acts : []).filter((a) => typeof a === 'string' && NAME_RE.test(a)).slice(0, 16);
      const ints = (v) => (Array.isArray(v) ? v : Number.isInteger(v) ? [v] : []).filter((k) => Number.isInteger(k));
      const tr = (Array.isArray(st0.tr) ? st0.tr : []).slice(0, 3).map((t) => ({ c: t && okCond(t.c) ? t.c : '', ms: t && okMs(t.ms) ? t.ms : 0, to: ints(t && t.to), and: ints(t && t.and) }));
      r.steps.push({ nm: okTitle(st0.nm), acts, tr });
    });
    if (!r.steps.length) r.steps.push({ acts: [], tr: [] });
    const n = r.steps.length, uniq = (a) => a.filter((k, j) => k >= 0 && k < n && a.indexOf(k) === j);
    r.steps.forEach((s2, i) => s2.tr.forEach((t) => {
      t.to = uniq(t.to).slice(0, 3); if (!t.to.length) t.to = [0];
      t.and = uniq(t.and).filter((k) => k !== i).slice(0, 2);
    }));
    return r;
  }
  const saveGraf = () => store.set(K_GRAF, JSON.stringify(graf));
  const G_HEAD = "// Programme généré par l'éditeur GRAFCET de Learn I/O.";
  const stepVar = () => (IO.some((d) => /^X\d+$/.test(d.name)) ? 'ETAPE' : 'X');
  function grafToScl() {
    const X0 = stepVar(), n = graf.steps.length, outs = new Set(boolIO(false));
    const xs = graf.steps.map((_, i) => X0 + i), fs = [], ts = [], pre = [], fire = [], off = [], on = [];
    for (let i = 0; i < n; i++) {
      const s2 = graf.steps[i];
      for (const a of s2.acts) if (!outs.has(a)) return { err: 'Étape E' + i + ' : « ' + a + ' » n\'est pas une sortie tout ou rien de la scène.' };
      for (let k = 0; k < s2.tr.length; k++) {
        const t = s2.tr[k], f = 'F' + i + '_' + k;
        if (!okCond(t.c)) return { err: 'Étape E' + i + ' : une condition contient un caractère non permis, ou une parenthèse mal fermée.' };
        if (!t.c.trim() && !t.ms) return { err: 'Étape E' + i + ' : une transition n\'a ni condition ni délai.' };
        const why = grafCondWhy(t.c);
        if (why) return { err: 'Étape E' + i + ' : la condition « ' + t.c.trim() + ' » est incomplète, ' + why + '.' };
        let e = [i].concat(t.and).map((k) => xs[k]).join(' AND ') + (t.c.trim() ? ' AND (' + t.c.trim() + ')' : '');
        if (t.ms) { const tn = 'T' + i + '_' + k; ts.push(tn); pre.push(tn + '(IN := ' + xs[i] + ', PT := T#' + t.ms + 'ms);'); e += ' AND ' + tn + '.Q'; }
        fs.push(f); fire.push(f + ' := ' + e + ';');
        off.push('IF ' + f + ' THEN ' + [i].concat(t.and).map((k) => xs[k] + ' := FALSE;').join(' ') + ' END_IF;');
        // Une étape qui revient sur elle-même repart de zéro : ses délais sont relancés (sinon, toujours active, elle serait franchie à chaque cycle)
        const again = t.to.indexOf(i) >= 0 ? s2.tr.map((t2, k2) => (t2.ms ? ' T' + i + '_' + k2 + '(IN := FALSE, PT := T#' + t2.ms + 'ms);' : '')).join('') : '';
        on.push('IF ' + f + ' THEN ' + t.to.map((k) => xs[k] + ' := TRUE;').join(' ') + again + ' END_IF;');
      }
    }
    const acts = [];
    outs.forEach((o) => { const w = xs.filter((_, i) => graf.steps[i].acts.indexOf(o) >= 0); if (w.length) acts.push(o + ' := ' + w.join(' OR ') + ';'); });
    const L = [G_HEAD, "// Modifiez-le dans l'onglet Grafcet : une nouvelle application remplace ce texte.", 'VAR',
      '  ' + xs.join(', ') + ' : BOOL;', '  G_INIT : BOOL;'];
    if (fs.length) L.push('  ' + fs.join(', ') + ' : BOOL;');
    if (ts.length) L.push('  ' + ts.join(', ') + ' : TON;');
    L.push('END_VAR', '', "// Au premier cycle : l'étape initiale est active", 'IF NOT G_INIT THEN ' + xs[0] + ' := TRUE; G_INIT := TRUE; END_IF;');
    if (pre.length) L.push('', "// Temps passé dans l'étape", ...pre);
    if (fire.length) L.push('', "// Transitions franchissables (calculées avant de changer d'étape)", ...fire, '', '// Évolution : on désactive, puis on active', ...off, ...on);
    const named = graf.steps.map((s2, i) => (s2.nm ? '//   ' + xs[i] + ' : ' + s2.nm : '')).filter(Boolean);
    if (named.length) L.splice(2, 0, '// Étapes :', ...named);
    if (acts.length) L.push('', '// Actions', ...acts);
    return { text: L.join('\n') + '\n', xs };
  }
  function svg(tag, attrs, text) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }
  let grafBoxes = [], grafTried = null;
  function drawGraf() {
    const g = $('grafSvg'); g.textContent = ''; grafBoxes = [];
    const W = 340, SQ = 44, X1 = 22, TH = 44; let y = 14; // TH : hauteur d'une transition (44 : elle se touche du doigt)
    const hits = [];
    graf.steps.forEach((s2, i) => {
      const r = svg('rect', { x: X1, y, width: SQ, height: SQ, fill: '#1c2128', stroke: TXT, 'stroke-width': 2 });
      g.appendChild(r);
      if (i === 0) g.appendChild(svg('rect', { x: X1 + 5, y: y + 5, width: SQ - 10, height: SQ - 10, fill: 'none', stroke: TXT, 'stroke-width': 1.5 }));
      const lab0 = svg('text', { x: X1 + SQ / 2, y: y + SQ / 2 + 5, 'text-anchor': 'middle', fill: TXT, 'font-size': 14, 'font-weight': 700, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, 'E' + i);
      g.appendChild(lab0); grafBoxes.push([r, lab0]);
      if (s2.nm) g.appendChild(svg('text', { x: X1 + SQ + (s2.acts.length ? 16 : 10), y: y - 3, fill: '#9aa4b2', 'font-size': 11, 'font-family': 'system-ui,sans-serif' }, s2.nm.length > 40 ? s2.nm.slice(0, 39) + '…' : s2.nm));
      if (s2.acts.length) {
        const txt = s2.acts.join(', '), aw = Math.min(W - X1 - SQ - 30, 16 + txt.length * 7.4);
        g.appendChild(svg('line', { x1: X1 + SQ, y1: y + SQ / 2, x2: X1 + SQ + 16, y2: y + SQ / 2, stroke: TXT, 'stroke-width': 1.5 }));
        g.appendChild(svg('rect', { x: X1 + SQ + 16, y: y + 8, width: aw, height: SQ - 16, fill: '#0f1216', stroke: '#f2b53a', 'stroke-width': 1.5 }));
        g.appendChild(svg('text', { x: X1 + SQ + 24, y: y + SQ / 2 + 4, fill: '#f2b53a', 'font-size': 12, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, txt.length > 34 ? txt.slice(0, 33) + '…' : txt));
      }
      hits.push(svg('rect', { x: 0, y, width: W, height: SQ, fill: 'transparent', class: 'gr-hit', 'data-s': i }));
      y += SQ;
      const cx = X1 + SQ / 2;
      s2.tr.forEach((t, k) => {
        const cur = !!grafPick && grafPick.i === i && grafPick.k === k, bar = cur ? '#f2b53a' : TXT;
        g.appendChild(svg('line', { x1: cx, y1: y, x2: cx, y2: y + TH, stroke: OFF, 'stroke-width': 1.5 }));
        const par = t.to.length > 1 || t.and.length > 0, by = y + TH / 2;
        g.appendChild(svg('line', { x1: cx - 13, y1: by, x2: cx + 13, y2: by, stroke: bar, 'stroke-width': 3 }));
        if (par) g.appendChild(svg('line', { x1: cx - 13, y1: by + 5, x2: cx + 13, y2: by + 5, stroke: bar, 'stroke-width': 3 }));
        let lab = (t.c.trim() || '') + (t.ms ? (t.c.trim() ? ' et ' : '') + (t.ms >= 1000 && t.ms % 100 === 0 ? t.ms / 1000 + ' s' : t.ms + ' ms') + ' écoulées' : '');
        if (!lab) lab = '(à compléter)';
        if (t.and.length) lab = '(avec ' + t.and.map((q) => 'E' + q).join(', ') + ') ' + lab;
        if (t.to.length > 1 || t.to[0] !== i + 1) lab += '  → ' + t.to.map((q) => 'E' + q).join(' + ');
        g.appendChild(svg('text', { x: cx + 22, y: by + 4, fill: cur ? '#f2b53a' : TXT, 'font-size': 12, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, lab.length > 38 ? lab.slice(0, 37) + '…' : lab));
        hits.push(svg('rect', { x: 0, y, width: W, height: TH, fill: 'transparent', class: 'gr-hit', 'data-t': i + ':' + k }));
        y += TH;
      });
      if (!s2.tr.length) y += 14;
    });
    hits.forEach((h) => g.appendChild(h)); // par-dessus le dessin : toucher une étape ou une transition mène à ses réglages
    g.setAttribute('viewBox', '0 0 ' + W + ' ' + (y + 10)); g.setAttribute('width', W); g.setAttribute('height', y + 10);
  }
  // Étapes actives, lues dans les variables internes de l'automate (seulement si le programme chargé est bien celui du GRAFCET).
  function grafLive() {
    // Après un rechargement de la page : on reconnaît le programme du GRAFCET s'il tourne encore.
    if (!grafGen && graf.steps.length && grafTried !== loadedSrc) { grafTried = loadedSrc; const r = grafToScl(); if (r.text && r.text === loadedSrc) grafGen = r; }
    const live = grafGen != null && loadedSrc === grafGen.text;
    if (live) grafApplied = grafGen.text;
    const older = !live && loadedSrc.indexOf(G_HEAD) === 0; // l'automate fait tourner un GRAFCET, mais plus celui-ci
    const note = live ? 'En orange : les étapes actives en ce moment.' : older ? "Ce dessin a changé depuis le dernier « Appliquer » : l'automate fait encore tourner l'ancien GRAFCET."
      : "Touchez « Appliquer au programme » pour faire tourner ce GRAFCET et voir les étapes actives.";
    if ($('grafNote').textContent !== note) $('grafNote').textContent = note;
    let key = live ? 'L' : '-';
    const act = {};
    if (live) { X.vars_dump(); out().split('\n').forEach((l) => { const f = l.split('\t'); if (f.length >= 3) act[f[0]] = f[2] === '1' || f[2] === 'TRUE'; }); grafGen.xs.forEach((x) => { key += act[x] ? '1' : '0'; }); }
    // Sur le pupitre aussi : les étapes actives, pendant la simulation
    const names = live ? grafGen.xs.map((x, i) => (act[x] ? 'E' + i + (graf.steps[i] && graf.steps[i].nm ? ' ' + graf.steps[i].nm : '') : '')).filter(Boolean) : [];
    const gd = $('grafDesk'); gd.hidden = !live; const gt = names.length ? 'GRAFCET : ' + names.join(', ') : 'GRAFCET : aucune étape active';
    if (gd.textContent !== gt) gd.textContent = gt;
    if (key === grafKey) return;
    grafKey = key;
    grafBoxes.forEach((b, i) => { const a = live && act[grafGen.xs[i]]; b[0].setAttribute('fill', a ? '#f2b53a' : '#1c2128'); b[1].setAttribute('fill', a ? '#0c0f12' : TXT); });
  }
  // ---------- Éditeur : le moins de gestes possible ----------
  // Une condition se compose en touchant des choix (pas de clavier au doigt), un mot touché se change directement,
  // un délai se choisit d'un toucher, une étape s'ajoute déjà reliée ou s'insère dans une transition, tout s'annule.
  const grafUndo = [], grafRedo = [];
  let grafPick = null;   // transition dont les choix sont ouverts : { i, k }
  let grafTok = -1;      // mot choisi dans sa condition (-1 : aucun, les choix s'ajoutent à la fin)
  let grafMulti = '';    // « i:k » : transition où « vers » ajoute des étapes au lieu de changer la seule
  let grafHold = false;  // un doigt est posé sur un choix : le champ ne doit pas enregistrer sa saisie à la place
  let grafKb = false;    // au doigt : clavier demandé (sinon toucher une condition n'ouvre que les choix)
  let grafGoTo = null;   // après le dessin : amener à l'écran { i } (étape) ou { i, k } (transition)
  let grafFocus = false; // après le dessin : rendre le curseur au champ de la transition ouverte
  let grafApplied = null; // dernier texte que le GRAFCET a mis dans le programme (le remplacer ne fait rien perdre)
  let grafRows = [];     // lignes de transition à l'écran : { i, k, row, panel, ci }
  let grafRender = 0;    // numéro du dessin des fiches : un champ d'un ancien dessin (retiré de la page) n'enregistre plus rien
  const G_MS = [['0', 'aucun'], ['500', '0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['5000', '5 s'], ['10000', '10 s']];
  // Souris et clavier (bureau) ou doigt : au doigt, toucher une condition ouvre les choix, pas le clavier
  function grafFine() { try { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return false; } }
  // Le GRAFCET vient d'être remplacé ou renommé d'ailleurs (création ouverte, pièce renommée) : l'historique ne vaut plus
  function grafReset() { grafUndo.length = 0; grafRedo.length = 0; grafPick = null; grafTok = -1; grafMulti = ''; grafGen = null; grafTried = null; }
  function grafSay(text, bad) { const m = $('grafMsg'); m.textContent = text || ''; m.className = text ? (bad ? 'err' : 'okmsg') : ''; }
  function grafHistBtns() { $('grafUndo').disabled = !grafUndo.length; $('grafRedo').disabled = !grafRedo.length; }
  // Applique une modification : gardée pour « Annuler », enregistrée, redessinée. light : sans refaire les fiches
  // (une saisie au clavier garde son curseur). Le dessin n'est plus forcément le programme qui tourne : on le revérifie.
  function grafEdit(fn, say, light) {
    const before = JSON.stringify(graf);
    fn();
    graf = cleanGraf(graf);
    if (JSON.stringify(graf) !== before) { grafUndo.push(before); if (grafUndo.length > 60) grafUndo.shift(); grafRedo.length = 0; }
    grafGen = null; grafTried = null; saveGraf();
    if (light) { drawGraf(); grafKey = ''; grafHistBtns(); grafPanelDraw(); } else renderGraf();
    grafSay(say || '');
  }
  function grafStep(from, to, say) {
    if (!from.length) return;
    let g2; try { g2 = cleanGraf(JSON.parse(from.pop())); } catch (e) { return; }
    to.push(JSON.stringify(graf)); graf = g2; grafPick = null; grafTok = -1; grafGen = null; grafTried = null;
    saveGraf(); renderGraf(); grafSay(say);
  }
  // Mots d'une condition simple (noms, AND, OR, XOR, NOT) ; null si elle contient autre chose (parenthèses, comparaison,
  // calcul) : elle se modifie alors au clavier, et un choix s'ajoute à la fin.
  const G_OPS = { AND: 'ET', OR: 'OU', XOR: 'OU exclusif' };
  function grafToks(c) {
    const out = [];
    for (const p of String(c || '').trim().split(/\s+/).filter(Boolean)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)?$/.test(p)) return null;
      const u = p.toUpperCase();
      out.push(u === 'NOT' ? { k: 'not', w: 'NOT' } : G_OPS[u] ? { k: 'op', w: u } : { k: 'v', w: p });
    }
    return out;
  }
  const grafJoin = (ts) => ts.map((t) => t.w).join(' ');
  // Ce qui manque à une condition simple ('' : rien ; une condition libre est vérifiée par le cœur, pas ici)
  function grafCondWhy(c) {
    const ts = grafToks(c); if (!ts || !ts.length) return '';
    let want = 'v';
    for (const t of ts) {
      if (want === 'v') { if (t.k === 'op') return 'il manque un nom avant « ' + t.w + ' »'; if (t.k === 'v') want = 'op'; }
      else { if (t.k !== 'op') return 'il manque AND ou OR avant « ' + t.w + ' »'; want = 'v'; }
    }
    return want === 'v' ? 'il manque un nom après « ' + ts[ts.length - 1].w + ' »' : '';
  }
  // Un nom : à la place du mot choisi, sinon à la fin (relié par AND si la condition ne finit pas par un opérateur)
  function grafAddVar(ts, sel, name) {
    const r = ts.slice();
    if (sel >= 0) { r[sel] = { k: 'v', w: name }; return r; }
    if (r.length && r[r.length - 1].k === 'v') r.push({ k: 'op', w: 'AND' });
    r.push({ k: 'v', w: name }); return r;
  }
  // AND / OR : après un nom ; si la condition finit déjà par un opérateur, il est changé
  function grafAddOp(ts, op) {
    const r = ts.slice(), last = r[r.length - 1];
    if (!last || last.k === 'not') return r;
    if (last.k === 'op') r[r.length - 1] = { k: 'op', w: op }; else r.push({ k: 'op', w: op });
    return r;
  }
  // NOT : devant le mot choisi (ou le dernier nom) ; s'il y est déjà, il s'enlève. Après un opérateur : pour le prochain nom.
  function grafNot(ts, sel) {
    const r = ts.slice(), last = r[r.length - 1]; let j = sel;
    if (j < 0) {
      if (!last || last.k === 'op') { r.push({ k: 'not', w: 'NOT' }); return r; }
      if (last.k === 'not') { r.pop(); return r; }
      j = r.length - 1;
    }
    if (j > 0 && r[j - 1].k === 'not') r.splice(j - 1, 1); else r.splice(j, 0, { k: 'not', w: 'NOT' });
    return r;
  }
  // ⌫ : le mot choisi (avec son NOT et l'opérateur qui le relie), sinon le dernier mot
  function grafDelTok(ts, sel) {
    const r = ts.slice();
    if (sel < 0) { r.pop(); return r; }
    let a = sel, b = sel + 1;
    while (a > 0 && r[a - 1].k === 'not') a--;
    if (a > 0 && r[a - 1].k === 'op') a--; else if (r[b] && r[b].k === 'op') b++;
    r.splice(a, b - a); return r;
  }
  // Change une transition (condition, délai...) : c'est une modification comme les autres
  function grafTr(i, k, fn, say) { grafTok = -1; grafFocus = grafFine() || grafKb; grafEdit(() => { const t = graf.steps[i] && graf.steps[i].tr[k]; if (t) fn(t); }, say); }
  function grafOpen(i, k) {
    if (grafPick && grafPick.i === i && grafPick.k === k) return;
    grafPick = { i, k }; grafTok = -1; grafPanelDraw(); drawGraf(); grafKey = '';
  }
  // Les choix de la transition ouverte : sa condition mot par mot, de quoi l'allonger, les signaux, les délais courants
  function grafPanelDraw() {
    grafRows.forEach((r) => { r.panel.textContent = ''; r.panel.hidden = true; r.row.classList.remove('cur'); });
    const R = grafPick && grafRows.find((r) => r.i === grafPick.i && r.k === grafPick.k);
    const t = R && graf.steps[R.i] && graf.steps[R.i].tr[R.k];
    if (!t) return;
    const { i, k, ci, panel } = R;
    R.row.classList.add('cur'); panel.hidden = false;
    const base = okCond(ci.value) ? ci.value : t.c, ts = grafToks(base); // ce qui est écrit dans le champ compte, même pas encore validé
    const sel = ts && grafTok >= 0 && ts[grafTok] && ts[grafTok].k === 'v' ? grafTok : -1;
    // Rien n'est coupé en silence : une condition trop longue est refusée, et dite
    const put = (toks) => { const c2 = grafJoin(toks); if (!okCond(c2)) { grafSay('Condition trop longue : 120 caractères au plus.', true); return; } grafTr(i, k, (q) => { q.c = c2; }); };
    const btn = (cls, text, label, fn, off) => {
      const b = mk('button', cls, text); b.type = 'button'; b.disabled = !!off;
      if (label) { b.setAttribute('aria-label', label); b.title = label; }
      b.addEventListener('mousedown', (ev) => { if (document.activeElement === ci) ev.preventDefault(); }); // le champ de la condition garde son curseur
      b.addEventListener('click', () => { fn(); grafHold = false; });
      return b;
    };
    if (ts && ts.length) { // la condition, mot par mot : toucher un mot le change
      const line = mk('div', 'gr-line gr-toks'); line.setAttribute('role', 'group'); line.setAttribute('aria-label', 'Condition, mot par mot');
      ts.forEach((tk, j) => {
        if (tk.k === 'v') { const b = btn('chip mono', tk.w, (sel === j ? 'Mot choisi : ' : 'Choisir ') + tk.w + ' (pour le remplacer, le nier ou l\'enlever)', () => { grafTok = sel === j ? -1 : j; grafPanelDraw(); }); b.setAttribute('aria-pressed', String(sel === j)); b.dataset.tok = String(j); line.appendChild(b); }
        else if (tk.k === 'op') { const to = tk.w === 'AND' ? 'OR' : 'AND', b = btn('gr-op mono', tk.w, 'Changer ' + tk.w + ' en ' + to, () => { const r = ts.slice(); r[j] = { k: 'op', w: to }; put(r); }); b.dataset.tok = String(j); line.appendChild(b); }
        else { const b = btn('gr-op mono', 'NOT', 'Enlever ce NOT', () => { const r = ts.slice(); r.splice(j, 1); put(r); }); b.dataset.tok = String(j); line.appendChild(b); }
      });
      panel.appendChild(line);
    }
    const add = mk('div', 'gr-line gr-add'), last = ts && ts[ts.length - 1];
    if (ts) {
      const noOp = !last || last.k === 'not';
      [['AND', 'ET : il faut les deux'], ['OR', 'OU : l\'un des deux suffit']].forEach(([op, txt]) => { const b = btn('gr-op mono', op, (last && last.k === 'op' ? 'Changer ' + last.w + ' en ' + op : txt), () => put(grafAddOp(ts, op)), noOp || (last.k === 'op' && last.w === op)); b.dataset.g = op; add.appendChild(b); });
      const bn = btn('gr-op mono', 'NOT', sel >= 0 ? 'NON : inverser ' + ts[sel].w : 'NON : inverser le signal', () => put(grafNot(ts, sel))); bn.dataset.g = 'NOT'; add.appendChild(bn);
      const bd = btn('ic', '⌫', sel >= 0 ? 'Enlever ' + ts[sel].w : 'Enlever le dernier mot', () => put(grafDelTok(ts, sel)), !ts.length); bd.dataset.g = 'DEL'; add.appendChild(bd);
    } else {
      add.appendChild(mk('span', 'sub', 'Condition écrite au clavier (parenthèses, comparaison) : un choix s\'ajoute à la fin.'));
      const be = btn(null, 'Effacer', 'Effacer la condition', () => grafTr(i, k, (q) => { q.c = ''; })); be.dataset.g = 'CLR'; add.appendChild(be);
    }
    if (!grafFine()) { // au doigt : le clavier ne vient que si on le demande
      const kb = btn('ic', '⌨', grafKb ? 'Refermer le clavier' : 'Écrire la condition au clavier', () => { grafKb = !grafKb; ci.inputMode = grafKb ? 'text' : 'none'; if (grafKb) { try { ci.focus({ preventScroll: true }); } catch (e) { /* champ retiré */ } } else ci.blur(); grafPanelDraw(); });
      kb.setAttribute('aria-pressed', String(grafKb)); kb.dataset.g = 'KB'; add.appendChild(kb);
    }
    panel.appendChild(add);
    const vars = mk('div', 'gr-vars'); vars.setAttribute('role', 'group'); vars.setAttribute('aria-label', 'Signaux');
    const grp = (label, names) => {
      if (!names.length) return;
      const ln = mk('div', 'gr-line'); vars.appendChild(ln); // un groupe par ligne : son nom en tête
      ln.appendChild(mk('span', 'sub at-pg', label));
      names.forEach((nm) => { const b = btn('mono', nm, (sel >= 0 ? 'Remplacer ' + ts[sel].w + ' par ' : 'Ajouter ') + nm, () => {
        if (ts) { put(grafAddVar(ts, sel, nm)); return; }
        const b0 = base.trim(), c2 = b0 + (/(\(|\b(AND|OR|XOR|NOT))$/i.test(b0) ? ' ' : ' AND ') + nm;
        if (okCond(c2)) grafTr(i, k, (q) => { q.c = c2; }); else grafSay('Condition trop longue : 120 caractères au plus.', true);
      }); b.dataset.v = nm; ln.appendChild(b); });
    };
    grp('Entrées', boolIO(true)); grp('Sorties', boolIO(false));
    if (vars.childNodes.length) panel.appendChild(vars);
    atSegBar(panel, 'Délai dans l\'étape', G_MS, String(t.ms), (v) => grafTr(i, k, (q) => { if (okCond(ci.value)) q.c = ci.value; q.ms = +v; }));
  }
  function renderGraf() {
    const gen = ++grafRender; // avant de vider : un champ retiré avec une saisie en cours envoie encore « change »
    const box = $('grafEd'); box.textContent = ''; grafRows = [];
    fillList('dlConds', boolIO(true).concat(boolIO(false)));
    const outs = boolIO(false), n = graf.steps.length, fine = grafFine();
    if (grafPick && !(graf.steps[grafPick.i] && graf.steps[grafPick.i].tr[grafPick.k])) grafPick = null;
    graf.steps.forEach((s2, i) => {
      const card = mk('div', 'rung'); card.id = 'grafStep' + i;
      const head = mk('div', 'row'), sn = mk('input', 'ltitle');
      sn.type = 'text'; sn.maxLength = 60; sn.value = s2.nm || ''; sn.placeholder = "nom de l'étape (facultatif)"; sn.setAttribute('aria-label', "Nom de l'étape E" + i); sn.autocomplete = 'off';
      sn.addEventListener('change', () => { if (gen !== grafRender) return; const v = okTitle(sn.value); sn.value = v; grafEdit(() => { graf.steps[i].nm = v; }, '', true); });
      head.append(mk('b', null, 'E' + i + (i === 0 ? ' (initiale)' : '')), sn);
      if (n > 1) head.appendChild(iconBtn('✕', "Supprimer l'étape E" + i, () => grafDelStep(i)));
      card.appendChild(head);
      const ar = mk('div', 'acts'); ar.setAttribute('role', 'group'); ar.setAttribute('aria-label', "Actions de l'étape E" + i);
      ar.appendChild(mk('span', 'sub', 'Sorties à 1 :'));
      outs.forEach((o) => {
        const b = mk('button', 'chip mono', o), on = s2.acts.indexOf(o) >= 0; b.setAttribute('aria-pressed', on);
        b.addEventListener('click', () => grafEdit(() => { const q = graf.steps[i]; if (on) q.acts = q.acts.filter((a) => a !== o); else q.acts.push(o); }));
        ar.appendChild(b);
      });
      // Une sortie que la scène n'a pas (ou plus) : montrée, barrée, pour pouvoir la retirer (sinon « Appliquer » la refuserait sans qu'on puisse y toucher)
      s2.acts.filter((a) => outs.indexOf(a) < 0).forEach((o) => {
        const b = mk('button', 'chip mono gone', o); b.setAttribute('aria-pressed', 'true'); b.title = o + ' n\'existe pas dans cette scène : toucher pour la retirer'; b.setAttribute('aria-label', o + ', absente de la scène : retirer');
        b.addEventListener('click', () => grafEdit(() => { const q = graf.steps[i]; q.acts = q.acts.filter((a) => a !== o); }, o + ' retirée de E' + i + '.'));
        ar.appendChild(b);
      });
      if (!outs.length) ar.appendChild(mk('span', 'sub', "cette scène n'a pas de sortie tout ou rien."));
      card.appendChild(ar);
      s2.tr.forEach((t, k) => {
        const row = mk('div', 'trans'); row.id = 'grafTr' + i + '_' + k;
        const ci = mk('input', 'mono cond'); ci.type = 'text'; ci.value = t.c; ci.maxLength = 120; ci.placeholder = fine ? 'condition, ex. S1 AND NOT S2' : 'touchez pour choisir la condition';
        if (fine) ci.setAttribute('list', 'dlConds'); else ci.inputMode = grafKb ? 'text' : 'none'; // au doigt : les choix, pas le clavier
        ci.setAttribute('aria-label', 'Condition de la transition'); ci.autocomplete = 'off'; ci.spellcheck = false; ci.autocapitalize = 'characters';
        ci.addEventListener('focus', () => grafOpen(i, k));
        ci.addEventListener('input', () => { if (grafPick && grafPick.i === i && grafPick.k === k) { grafTok = -1; grafPanelDraw(); } });
        ci.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ci.blur(); } });
        ci.addEventListener('change', () => {
          if (grafHold || gen !== grafRender) return; // un choix est en train d'être touché : c'est lui qui reprend ce qui est écrit
          const cur = graf.steps[i] && graf.steps[i].tr[k]; if (!cur || ci.value === cur.c) return;
          if (okCond(ci.value)) { const v = ci.value; grafEdit(() => { graf.steps[i].tr[k].c = v; }, '', true); return; }
          // Refusée : on le dit, et le champ revient à la condition gardée (sinon il montrerait autre chose que le programme)
          grafSay('Condition refusée (« ' + ci.value.slice(0, 40) + ' ») : parenthèse mal fermée ou caractère non permis. L\'ancienne condition est gardée.', true);
          ci.value = cur.c; grafPanelDraw();
        });
        row.append(mk('span', 'mono', '━╋━'), ci, mk('span', 'sub', 'après'), msField(t.ms, 'Délai dans l\'étape, en millisecondes', (v) => { if (gen === grafRender) grafEdit(() => { graf.steps[i].tr[k].ms = v; }, '', true); }), mk('span', 'sub', 'ms'),
          iconBtn('✕', 'Supprimer cette transition', () => grafEdit(() => { graf.steps[i].tr.splice(k, 1); if (grafPick && grafPick.i === i) grafPick = null; })));
        const panel = mk('div', 'gr-pick'); panel.hidden = true;
        // le doigt ou la souris posés sur un choix : le champ ne doit pas enregistrer sa saisie à la place du choix
        panel.addEventListener('pointerdown', (ev) => { if (ev.target.closest && ev.target.closest('button')) { grafHold = true; setTimeout(() => { grafHold = false; }, 700); } }, true);
        row.appendChild(panel);
        card.appendChild(row); grafRows.push({ i, k, row, panel, ci });
        // Étape suivante : un toucher la change. « plusieurs » : elles démarrent ensemble (divergence en ET).
        const key = i + ':' + k, multi = t.to.length > 1 || grafMulti === key;
        const to = mk('div', 'acts to'); to.setAttribute('role', 'group'); to.setAttribute('aria-label', 'vers');
        to.appendChild(mk('span', 'sub', 'vers'));
        graf.steps.forEach((_, j) => {
          const on = t.to.indexOf(j) >= 0, b = mk('button', 'chip mono', 'E' + j); b.setAttribute('aria-pressed', on);
          b.disabled = multi && !on && t.to.length >= 3;
          b.title = on ? (multi && t.to.length > 1 ? 'Ne plus aller vers E' + j : 'Étape suivante actuelle') : (multi ? 'Aller aussi vers E' + j : 'Aller vers E' + j + ' à la place');
          b.addEventListener('click', () => {
            if (!multi) { if (!on) grafEdit(() => { graf.steps[i].tr[k].to = [j]; }); return; }
            if (on && t.to.length < 2) return; // la seule étape suivante : il en faut une
            grafEdit(() => { const q = graf.steps[i].tr[k]; if (on) q.to = q.to.filter((x) => x !== j); else { q.to.push(j); q.to.sort((a, c) => a - c); } });
          });
          to.appendChild(b);
        });
        if (n > 1) {
          const mb = mk('button', 'chip', 'plusieurs'); mb.setAttribute('aria-pressed', multi); mb.dataset.multi = '1';
          mb.title = multi ? 'Revenir à une seule étape suivante' : 'Faire démarrer plusieurs étapes ensemble';
          mb.addEventListener('click', () => {
            if (!multi) { grafMulti = key; renderGraf(); return; }
            grafMulti = '';
            if (t.to.length > 1) grafEdit(() => { const q = graf.steps[i].tr[k]; q.to = [q.to[0]]; }, 'Une seule étape suivante gardée : E' + t.to[0] + '.'); else renderGraf();
          });
          to.appendChild(mb);
        }
        if (n < 12) { const ins = mk('button', 'add', '+ étape ici'); ins.dataset.ins = '1'; ins.title = 'Insérer une étape dans cette transition'; ins.addEventListener('click', () => grafInsert(i, k)); to.appendChild(ins); }
        card.appendChild(to);
        if (n > 2) {
          const r2 = mk('div', 'acts and'); r2.setAttribute('role', 'group'); r2.setAttribute('aria-label', 'attendre aussi');
          r2.appendChild(mk('span', 'sub', 'attendre aussi'));
          graf.steps.forEach((_, j) => {
            if (j === i) return;
            const on = t.and.indexOf(j) >= 0, b = mk('button', 'chip mono', 'E' + j); b.setAttribute('aria-pressed', on);
            b.disabled = !on && t.and.length >= 2; // deux étapes à attendre au plus
            b.addEventListener('click', () => grafEdit(() => { const q = graf.steps[i].tr[k]; if (on) q.and = q.and.filter((x) => x !== j); else { q.and.push(j); q.and.sort((a, c) => a - c); } }));
            r2.appendChild(b);
          });
          card.appendChild(r2);
        }
      });
      if (s2.tr.length < 3) {
        const add = mk('button', 'add', '+ transition');
        add.addEventListener('click', () => { grafPick = { i, k: s2.tr.length }; grafTok = -1; grafFocus = fine; grafGoTo = { i, k: s2.tr.length }; grafEdit(() => { graf.steps[i].tr.push({ c: '', ms: 0, to: [i + 1 < n ? i + 1 : 0], and: [] }); }, 'Transition ajoutée : choisissez sa condition.'); });
        card.appendChild(add);
      }
      box.appendChild(card);
    });
    $('grafAdd').disabled = n >= 12;
    grafHistBtns(); grafPanelDraw(); drawGraf(); grafKey = '';
    // Ce qui vient d'être créé ou touché sur le dessin arrive à l'écran
    const go = grafGoTo; grafGoTo = null;
    const R = grafPick && grafRows.find((r) => r.i === grafPick.i && r.k === grafPick.k);
    if (go) {
      const el = go.k != null ? $('grafTr' + go.i + '_' + go.k) : $('grafStep' + go.i);
      if (el) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ancien navigateur */ } if (go.k == null) el.classList.add('cur'); }
    }
    if (grafFocus && R) { try { R.ci.focus({ preventScroll: true }); } catch (e) { /* champ retiré */ } }
    grafFocus = false;
  }
  // Une étape de plus dans une transition : E(i) → nouvelle étape → là où menait la transition. Les numéros suivants se décalent.
  function grafInsert(i, k) {
    if (graf.steps.length >= 12) { grafSay('Douze étapes au plus.', true); return; }
    const at = i + 1;
    grafPick = { i: at, k: 0 }; grafTok = -1; grafMulti = ''; grafFocus = grafFine(); grafGoTo = { i: at, k: 0 };
    grafEdit(() => {
      const sh = (a) => a.map((x) => (x >= at ? x + 1 : x));
      graf.steps.forEach((s2) => s2.tr.forEach((q) => { q.to = sh(q.to); q.and = sh(q.and); }));
      const t = graf.steps[i].tr[k], next = t.to.slice();
      graf.steps.splice(at, 0, { acts: [], tr: [{ c: '', ms: 0, to: next, and: [] }] });
      t.to = [at];
    }, 'Étape E' + at + ' insérée après E' + i + ' : choisissez ses sorties, et la condition qui la termine.');
  }
  // Supprimer une étape sans casser la chaîne : ce qui y menait mène à sa suite (sa première transition).
  function grafDelStep(i) {
    const s0 = graf.steps[i]; if (!s0 || graf.steps.length < 2) return;
    const next = s0.tr.length ? s0.tr[0].to.filter((x) => x !== i) : [];
    const sh = (x) => (x > i ? x - 1 : x);
    let linked = false;
    grafPick = null; grafTok = -1; grafMulti = '';
    grafEdit(() => {
      graf.steps.forEach((o, j) => {
        if (j === i) return;
        o.tr.forEach((t) => {
          if (t.to.indexOf(i) >= 0) {
            const nt = [];
            t.to.forEach((x) => (x === i ? next : [x]).forEach((y2) => { if (nt.indexOf(y2) < 0 && nt.length < 3) nt.push(y2); }));
            if (next.length) linked = true;
            t.to = nt;
          }
          t.and = t.and.filter((x) => x !== i);
        });
        o.tr = o.tr.filter((t) => t.to.length);
      });
      graf.steps.splice(i, 1);
      graf.steps.forEach((o, j) => o.tr.forEach((t) => { t.to = t.to.map(sh); t.and = t.and.map(sh).filter((x) => x !== j); }));
    });
    grafSay('Étape E' + i + ' supprimée' + (linked ? ', la chaîne est gardée : ce qui y menait mène à sa suite' : '') + '. ↶ pour la retrouver.');
  }
  // Toucher une étape ou une transition du dessin : ses réglages arrivent à l'écran (la transition s'ouvre)
  $('grafSvg').addEventListener('click', (e) => {
    const h = e.target && e.target.closest ? e.target.closest('[data-s],[data-t]') : null; if (!h) return;
    if (h.dataset.t) { const [i, k] = h.dataset.t.split(':').map(Number); grafPick = { i, k }; grafTok = -1; grafGoTo = { i, k }; }
    else grafGoTo = { i: +h.dataset.s };
    renderGraf();
  });
  $('grafAdd').addEventListener('click', () => {
    const n = graf.steps.length, last = n - 1; if (n >= 12) return;
    const link = !graf.steps[last].tr.length; // la dernière étape ne mène nulle part : on la relie à la nouvelle
    if (link) { grafPick = { i: last, k: 0 }; grafTok = -1; grafFocus = grafFine(); grafGoTo = { i: last, k: 0 }; } else grafGoTo = { i: n };
    grafEdit(() => { graf.steps.push({ acts: [], tr: [] }); if (link) graf.steps[last].tr.push({ c: '', ms: 0, to: [n], and: [] }); },
      link ? 'Étape E' + n + ' ajoutée, reliée à E' + last + ' : choisissez la condition du passage.' : 'Étape E' + n + ' ajoutée. Pour y mener : « vers E' + n + ' » dans une transition, ou « + étape ici ».');
  });
  $('grafUndo').addEventListener('click', () => grafStep(grafUndo, grafRedo, 'Modification annulée.'));
  $('grafRedo').addEventListener('click', () => grafStep(grafRedo, grafUndo, 'Modification rétablie.'));
  // Tout vider : d'un toucher, puisque « Annuler » le rend
  $('grafClear').addEventListener('click', () => { grafPick = null; grafTok = -1; grafMulti = ''; grafEdit(() => { graf = { steps: [{ acts: [], tr: [] }] }; }, 'GRAFCET vidé. ↶ pour le retrouver.'); });
  // Appliquer : d'un toucher quand il n'y a rien à perdre (programme vide, ou celui que ce GRAFCET a lui-même écrit) ;
  // sinon une confirmation, puisque le programme écrit à la main est remplacé.
  let grafArm = 0;
  const grafDisarm = () => { clearTimeout(grafArm); grafArm = 0; $('grafApply').textContent = 'Appliquer au programme'; };
  $('grafApply').addEventListener('click', () => {
    const safe = !src.value.trim() || (grafApplied != null && src.value === grafApplied);
    if (!safe && !grafArm) { $('grafApply').textContent = 'Confirmer : remplacer le programme'; grafArm = setTimeout(grafDisarm, 4000); return; }
    grafDisarm();
    const r = grafToScl(), m = $('grafMsg');
    if (r.err) { m.textContent = r.err; m.className = 'err'; return; }
    grafApplied = r.text; // ce texte est le nôtre, accepté ou non par le cœur : le remplacer ensuite ne fait rien perdre
    if (applyGenerated(r.text, m, 'GRAFCET')) { grafGen = r; X.reset(); if (mode === 'sim' && wantRun) X.set_run(1); if (lecon) profCheck(true); }
    grafKey = '';
  });
  try { lad = cleanLad(JSON.parse(store.get(K_LAD) || 'null')); } catch (e) { lad = { rungs: [] }; }
  try { graf = cleanGraf(JSON.parse(store.get(K_GRAF) || 'null')); } catch (e) { graf = cleanGraf(null); }

