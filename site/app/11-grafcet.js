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
    const L = ["// Programme généré par l'éditeur GRAFCET de Learn I/O.", "// Modifiez-le dans l'onglet Grafcet : une nouvelle application remplace ce texte.", 'VAR',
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
    const W = 340, SQ = 44, X1 = 22; let y = 14;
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
      y += SQ;
      const cx = X1 + SQ / 2;
      s2.tr.forEach((t) => {
        g.appendChild(svg('line', { x1: cx, y1: y, x2: cx, y2: y + 30, stroke: OFF, 'stroke-width': 1.5 }));
        const par = t.to.length > 1 || t.and.length > 0;
        g.appendChild(svg('line', { x1: cx - 13, y1: y + 15, x2: cx + 13, y2: y + 15, stroke: TXT, 'stroke-width': 3 }));
        if (par) g.appendChild(svg('line', { x1: cx - 13, y1: y + 20, x2: cx + 13, y2: y + 20, stroke: TXT, 'stroke-width': 3 }));
        let lab = (t.c.trim() || '') + (t.ms ? (t.c.trim() ? ' et ' : '') + (t.ms >= 1000 && t.ms % 100 === 0 ? t.ms / 1000 + ' s' : t.ms + ' ms') + ' écoulées' : '');
        if (!lab) lab = '(à compléter)';
        if (t.and.length) lab = '(avec ' + t.and.map((k) => 'E' + k).join(', ') + ') ' + lab;
        if (t.to.length > 1 || t.to[0] !== i + 1) lab += '  → ' + t.to.map((k) => 'E' + k).join(' + ');
        g.appendChild(svg('text', { x: cx + 22, y: y + 19, fill: TXT, 'font-size': 12, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, lab.length > 38 ? lab.slice(0, 37) + '…' : lab));
        y += 30;
      });
      if (!s2.tr.length) y += 14;
    });
    g.setAttribute('viewBox', '0 0 ' + W + ' ' + (y + 10)); g.setAttribute('width', W); g.setAttribute('height', y + 10);
  }
  // Étapes actives, lues dans les variables internes de l'automate (seulement si le programme chargé est bien celui du GRAFCET).
  function grafLive() {
    // Après un rechargement de la page : on reconnaît le programme du GRAFCET s'il tourne encore.
    if (!grafGen && graf.steps.length && grafTried !== loadedSrc) { grafTried = loadedSrc; const r = grafToScl(); if (r.text && r.text === loadedSrc) grafGen = r; }
    const live = grafGen != null && loadedSrc === grafGen.text;
    $('grafNote').textContent = live ? 'En orange : les étapes actives en ce moment.' : "Touchez « Appliquer au programme » pour faire tourner ce GRAFCET et voir les étapes actives.";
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
  function renderGraf() {
    const box = $('grafEd'); box.textContent = '';
    fillList('dlConds', boolIO(true).concat(boolIO(false)));
    const outs = boolIO(false), n = graf.steps.length;
    const redo2 = () => { saveGraf(); renderGraf(); };
    graf.steps.forEach((s2, i) => {
      const card = mk('div', 'rung');
      const head = mk('div', 'row'), sn = mk('input', 'ltitle');
      sn.type = 'text'; sn.maxLength = 60; sn.value = s2.nm || ''; sn.placeholder = "nom de l'étape (facultatif)"; sn.setAttribute('aria-label', "Nom de l'étape E" + i); sn.autocomplete = 'off';
      sn.addEventListener('change', () => { s2.nm = okTitle(sn.value); sn.value = s2.nm; saveGraf(); drawGraf(); grafKey = ''; });
      head.append(mk('b', null, 'E' + i + (i === 0 ? ' (initiale)' : '')), sn);
      if (n > 1) head.appendChild(iconBtn('✕', "Supprimer l'étape E" + i, () => {
        graf.steps.splice(i, 1);
        const shift = (a) => a.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k));
        graf.steps.forEach((o) => { o.tr.forEach((t) => { t.to = shift(t.to); t.and = shift(t.and); }); o.tr = o.tr.filter((t) => t.to.length); });
        redo2();
      }));
      card.appendChild(head);
      const ar = mk('div', 'acts'); ar.setAttribute('role', 'group'); ar.setAttribute('aria-label', "Actions de l'étape E" + i);
      ar.appendChild(mk('span', 'sub', 'Sorties à 1 :'));
      outs.forEach((o) => {
        const b = mk('button', 'chip mono', o), on = s2.acts.indexOf(o) >= 0; b.setAttribute('aria-pressed', on);
        b.addEventListener('click', () => { if (on) s2.acts = s2.acts.filter((a) => a !== o); else s2.acts.push(o); redo2(); });
        ar.appendChild(b);
      });
      if (!outs.length) ar.appendChild(mk('span', 'sub', "cette scène n'a pas de sortie tout ou rien."));
      card.appendChild(ar);
      s2.tr.forEach((t, k) => {
        const row = mk('div', 'trans');
        const ci = mk('input', 'mono cond'); ci.type = 'text'; ci.value = t.c; ci.maxLength = 120; ci.setAttribute('list', 'dlConds'); ci.placeholder = 'condition, ex. S1 AND NOT S2';
        ci.setAttribute('aria-label', 'Condition de la transition'); ci.autocomplete = 'off'; ci.spellcheck = false; ci.autocapitalize = 'characters';
        ci.addEventListener('change', () => {
          const ok = okCond(ci.value); ci.classList.toggle('bad', !ok);
          if (ok) { t.c = ci.value; saveGraf(); drawGraf(); grafKey = ''; return; }
          // Refusée : on le dit, et le champ revient à la condition gardée (sinon il montrerait autre chose que le programme)
          const m = $('grafMsg'); m.textContent = 'Condition refusée (« ' + ci.value.slice(0, 40) + ' ») : parenthèse mal fermée ou caractère non permis. L\'ancienne condition est gardée.'; m.className = 'err';
          ci.value = t.c; ci.classList.remove('bad');
        });
        row.append(mk('span', 'mono', '━╋━'), ci, mk('span', 'sub', 'après'), msField(t.ms, 'Délai dans l\'étape, en millisecondes', (v) => { t.ms = v; saveGraf(); drawGraf(); grafKey = ''; }), mk('span', 'sub', 'ms'),
          iconBtn('✕', 'Supprimer cette transition', () => { s2.tr.splice(k, 1); redo2(); }));
        card.appendChild(row);
        // Étapes suivantes (plusieurs = elles démarrent ensemble) et étapes à attendre en plus de celle-ci.
        const chips = (cls, label, list, max, min, skip) => {
          const r2 = mk('div', 'acts ' + cls); r2.setAttribute('role', 'group'); r2.setAttribute('aria-label', label);
          r2.appendChild(mk('span', 'sub', label));
          graf.steps.forEach((_, j) => {
            if (j === skip) return;
            const on = list.indexOf(j) >= 0, b = mk('button', 'chip mono', 'E' + j); b.setAttribute('aria-pressed', on);
            b.addEventListener('click', () => {
              if (on) { if (list.length > min) list.splice(list.indexOf(j), 1); } else if (list.length < max) { list.push(j); list.sort((a, c) => a - c); }
              redo2();
            });
            r2.appendChild(b);
          });
          return r2;
        };
        card.appendChild(chips('to', 'vers', t.to, 3, 1, -1));
        if (n > 2) card.appendChild(chips('and', 'attendre aussi', t.and, 2, 0, i));
      });
      if (s2.tr.length < 3) { const add = mk('button', 'add', '+ transition'); add.addEventListener('click', () => { s2.tr.push({ c: '', ms: 0, to: [i + 1 < n ? i + 1 : 0], and: [] }); redo2(); }); card.appendChild(add); }
      box.appendChild(card);
    });
    $('grafAdd').disabled = n >= 12;
    drawGraf(); grafKey = '';
  }
  $('grafAdd').addEventListener('click', () => { graf.steps.push({ acts: [], tr: [] }); saveGraf(); renderGraf(); });
  twoStep($('grafClear'), 'Tout vider', 'Confirmer : tout vider', () => { graf = { steps: [{ acts: [], tr: [] }] }; grafGen = null; saveGraf(); renderGraf(); $('grafMsg').textContent = ''; $('grafMsg').className = ''; });
  twoStep($('grafApply'), 'Appliquer au programme', 'Confirmer : remplacer le programme', () => {
    const r = grafToScl(), m = $('grafMsg');
    if (r.err) { m.textContent = r.err; m.className = 'err'; return; }
    if (applyGenerated(r.text, m, 'GRAFCET')) { grafGen = r; X.reset(); if (mode === 'sim' && wantRun) X.set_run(1); }
    grafKey = '';
  });
  try { lad = cleanLad(JSON.parse(store.get(K_LAD) || 'null')); } catch (e) { lad = { rungs: [] }; }
  try { graf = cleanGraf(JSON.parse(store.get(K_GRAF) || 'null')); } catch (e) { graf = cleanGraf(null); }

