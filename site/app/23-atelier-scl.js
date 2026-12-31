  // ---------- Atelier : éditeur SCL (numéros de ligne, couleurs, complétion, erreur sur la ligne fautive) ----------
  // Une zone de texte transparente posée sur un calque coloré : on tape dans un vrai champ de texte
  // (sélection, copier-coller, annuler du navigateur), le calque recopie le texte avec ses couleurs.
  const SCL_KW = new Set(['IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'AND', 'OR', 'XOR', 'NOT', 'MOD', 'TRUE', 'FALSE']);
  const SCL_SNIP = [['IF', 'IF  THEN\n  \nEND_IF;'], ['ELSIF', 'ELSIF  THEN'], ['ELSE', 'ELSE'], ['TON', '(IN := , PT := T#1S);']];
  let sclErrLine = 0, sclLiveTick = 0;
  function sclColor(pre, text, live) {
    pre.textContent = '';
    const names = atKnownNames();
    text.split('\n').forEach((ln, k) => {
      const row = mk('div', 'sl' + (k + 1 === sclErrLine ? ' bad' : ''));
      let i = 0;
      const push = (t, cls) => { if (!t) return; if (cls) row.appendChild(mk('span', cls, t)); else row.appendChild(document.createTextNode(t)); };
      while (i < ln.length) {
        const ch = ln[i];
        if (ch === '/' && ln[i + 1] === '/') { push(ln.slice(i), 'c-cmt'); i = ln.length; break; }
        if (ch === '(' && ln[i + 1] === '*') { const e = ln.indexOf('*)', i + 2); const j = e < 0 ? ln.length : e + 2; push(ln.slice(i, j), 'c-cmt'); i = j; continue; }
        if (ch === '%' && /^%[IQMiqm](?:[Ww][0-9]+|[0-9]+\.[0-7])/.test(ln.slice(i))) { const m2 = /^%[IQMiqm](?:[Ww][0-9]+|[0-9]+\.[0-7])/.exec(ln.slice(i))[0]; push(m2, 'c-glob'); i += m2.length; continue; }
        if (/[0-9]/.test(ch) || (ch === 'T' && ln[i + 1] === '#')) { let j = i + 1; while (j < ln.length && /[A-Za-z0-9_#]/.test(ln[j])) j++; push(ln.slice(i, j), 'c-num'); i = j; continue; }
        if (/[A-Za-z_#"]/.test(ch)) {
          let j = i + 1; while (j < ln.length && /[A-Za-z0-9_"]/.test(ln[j])) j++;
          const w = ln.slice(i, j), u = w.replace(/[#"]/g, '').toUpperCase();
          push(w, SCL_KW.has(u) ? 'c-kw' : ch === '#' ? 'c-loc' : ch === '"' || names.glob.has(u) ? 'c-glob' : names.loc.has(u) ? 'c-loc' : names.blk.has(u) ? 'c-blk' : AT_BASE.indexOf(u) >= 0 ? 'c-kw' : null);
          i = j; continue;
        }
        push(ch, null); i++;
      }
      if (!ln.length) row.appendChild(document.createTextNode(' '));
      // Visualisation : valeurs des variables écrites sur cette ligne
      if (live) {
        const vals = [];
        const re = /([#"]?[A-Za-z_][A-Za-z0-9_]*"?(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*:=/g; let m;
        while ((m = re.exec(ln.replace(/\/\/.*$/, ''))) && vals.length < 3) { const v = live.val(m[1].toUpperCase()); if (v != null) vals.push(m[1].replace(/[#"]/g, '').toUpperCase() + ' = ' + (live.isBool(m[1].toUpperCase()) ? (v ? 'TRUE' : 'FALSE') : v)); }
        const cm = /^\s*(IF|ELSIF)\s+(.*)\s+THEN/i.exec(ln);
        if (cm) { const t = live.cond(cm[2]); if (t != null) vals.unshift(t ? 'vrai' : 'faux'); }
        if (vals.length) row.appendChild(mk('span', 'c-live', '   ⟵ ' + vals.join('   ')));
      }
      pre.appendChild(row);
    });
  }
  function sclGutter(g, n) { g.textContent = ''; for (let k = 1; k <= n; k++) g.appendChild(mk('div', k === sclErrLine ? 'bad' : '', String(k))); }

  // Complétion : noms connus à partir du début de mot tapé
  function sclWordAt(ta) {
    const p = ta.selectionStart, t = ta.value.slice(0, p), m = /([#"]?[A-Za-z_][A-Za-z0-9_]*(?:"?\.[A-Za-z0-9_]*)*)$/.exec(t);
    return m ? { w: m[1], s: p - m[1].length, e: p } : null;
  }
  let sclPop = { list: [], k: 0, at: null };
  function sclComplete(ta, pop, force) {
    const at = sclWordAt(ta);
    if (!at || (!force && at.w.replace(/[#"]/g, '').length < 1)) { pop.hidden = true; return; }
    const pref = at.w.replace(/[#"]/g, '').toUpperCase(), names = atKnownNames(), seen = new Set(), list = [];
    const add = (n, kind) => { if (n.indexOf(pref) === 0 && n !== pref && !seen.has(n)) { seen.add(n); list.push([n, kind]); } };
    names.loc.forEach((n) => add(n, 'local')); names.glob.forEach((n) => add(n, names.io.has(n) ? 'E/S' : 'global')); names.blk.forEach((n) => add(n, 'bloc')); names.data.forEach((n) => add(n, 'donnée'));
    SCL_SNIP.forEach(([n]) => add(n, 'mot-clé')); ['THEN', 'END_IF', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'XOR', 'MOD'].forEach((n) => add(n, 'mot-clé'));
    if (!list.length) { pop.hidden = true; return; }
    sclPop = { list: list.slice(0, 12), k: 0, at };
    pop.textContent = '';
    sclPop.list.forEach(([n, kind], j) => {
      const it = mk('div', 'opt' + (j === 0 ? ' on' : '') + (j % 2 ? ' alt' : ''));
      it.appendChild(mk('span', 'mono', n)); it.appendChild(mk('span', 'sub', kind));
      it.addEventListener('mousedown', (ev) => { ev.preventDefault(); sclPop.k = j; sclAccept(ta, pop); });
      pop.appendChild(it);
    });
    sclPlace(ta, pop); pop.hidden = false; sclPop.t = performance.now();
  }
  // Position de la liste : sous le curseur (police à chasse fixe)
  function sclPlace(ta, pop) {
    const lines = ta.value.slice(0, sclPop.at.e).split('\n'), row = lines.length - 1, col = lines[row].length;
    const cw = sclCharW(ta), lh = 20;
    pop.style.left = Math.min(ta.clientWidth - 220, Math.max(0, 8 + col * cw - ta.scrollLeft)) + 'px';
    pop.style.top = (8 + (row + 1) * lh - ta.scrollTop) + 'px';
  }
  let sclCW = 0;
  function sclCharW(ta) { if (sclCW) return sclCW; const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(ta).font; sclCW = c.measureText('MMMMMMMMMM').width / 10 || 8; return sclCW; }
  function sclAccept(ta, pop) {
    const it = sclPop.list[sclPop.k]; if (!it || !sclPop.at) return;
    const snip = SCL_SNIP.find((s) => s[0] === it[0]);
    let ins = it[0], caret;
    if (snip && it[0] === 'IF') { ins = snip[1]; caret = 3; }
    const v = ta.value, s = sclPop.at.s, pre = v.slice(s, sclPop.at.e).match(/^[#"]*/)[0];
    ta.value = v.slice(0, s) + pre + ins + (pre === '"' ? '"' : '') + v.slice(sclPop.at.e);
    const p = s + pre.length + (caret != null ? caret : ins.length + (pre === '"' ? 1 : 0));
    ta.setSelectionRange(p, p); pop.hidden = true;
    ta.dispatchEvent(new Event('input'));
  }
  // L'éditeur d'un bloc SCL
  function sclEditor(b) {
    const box = mk('div', 'scl');
    const gut = mk('div', 'scl-gut'), layer = mk('div', 'scl-layer'), pre = mk('div', 'scl-pre mono'), ta = mk('textarea', 'scl-ta mono'), pop = mk('div', 'scl-pop');
    pop.hidden = true; ta.spellcheck = false; ta.value = b.body || ''; ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocomplete', 'off'); ta.setAttribute('aria-label', 'Code SCL du bloc ' + b.name);
    ta.wrap = 'off';
    layer.append(pre, ta, pop); box.append(gut, layer);
    const paint = (live) => { sclColor(pre, ta.value, live); sclGutter(gut, ta.value.split('\n').length); };
    paint(null);
    let t0 = 0;
    ta.addEventListener('input', () => {
      paint(null); sclComplete(ta, pop, false);
      clearTimeout(t0);
      t0 = setTimeout(() => { if (b.body !== ta.value) { atSnap(true); b.body = ta.value; atCommit(); } }, 300);
    });
    ta.addEventListener('scroll', () => { pre.style.transform = 'translate(' + (-ta.scrollLeft) + 'px,' + (-ta.scrollTop) + 'px)'; gut.scrollTop = ta.scrollTop;
      // Une ligne longue défile pendant la frappe (téléphone) : la liste suit. Un défilement voulu la ferme.
      if (!pop.hidden) { if (performance.now() - (sclPop.t || 0) < 400) sclPlace(ta, pop); else pop.hidden = true; } });
    ta.addEventListener('blur', () => { setTimeout(() => { pop.hidden = true; }, 150); if (b.body !== ta.value) { atSnap(true); b.body = ta.value; atCommit(); } });
    ta.addEventListener('keydown', (ev) => {
      if (!pop.hidden) {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); sclPop.k = (sclPop.k + (ev.key === 'ArrowDown' ? 1 : -1) + sclPop.list.length) % sclPop.list.length; [...pop.children].forEach((c, j) => c.classList.toggle('on', j === sclPop.k)); return; }
        if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); sclAccept(ta, pop); return; }
        if (ev.key === 'Escape') { ev.preventDefault(); pop.hidden = true; return; }
      }
      if (ev.key === ' ' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); sclComplete(ta, pop, true); return; }
      if (ev.key === 'Tab') { ev.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); return; }
      if (ev.key === 'Enter') {
        // Garde le retrait de la ligne (et l'augmente après THEN / ELSE)
        const s = ta.selectionStart, before = ta.value.slice(0, s), ln = before.slice(before.lastIndexOf('\n') + 1), ind = /^\s*/.exec(ln)[0] + (/\b(THEN|ELSE)\s*$/i.test(ln) ? '  ' : '');
        ev.preventDefault(); ta.setRangeText('\n' + ind, s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input'));
      }
    });
    box.goLine = (n) => { const lines = ta.value.split('\n'); let p = 0; for (let k = 0; k < Math.min(n - 1, lines.length); k++) p += lines[k].length + 1; ta.focus(); ta.setSelectionRange(p, p + (lines[n - 1] || '').length); ta.scrollTop = Math.max(0, (n - 4) * 20); };
    box.paint = paint;
    box.ta = ta;
    return box;
  }
