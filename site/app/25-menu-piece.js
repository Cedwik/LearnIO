  // ---------- Menu d'une pièce (clic droit, ou appui long au doigt), en 2D comme en 3D ----------
  // Fiche, signaux en direct (avec forçage), renommer, régler, voir dans le programme, pivoter, supprimer.
  let pmOpen = -1, pmT = 0;
  function pmClose() { pmOpen = -1; clearInterval(pmT); const m = $('pmenu'); if (m) m.hidden = true; }
  function pmPlace(m, x, y) {
    m.hidden = false;
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(6, Math.min(x, window.innerWidth - w - 6)) + 'px';
    m.style.top = Math.max(6, Math.min(y, window.innerHeight - h - 6)) + 'px';
  }
  function partMenu(i, x, y) {
    const p = scene.parts[i];
    if (!p || !POSED(p)) return;
    const d = api3d.describe(i);
    if (!d) return;
    pmOpen = i;
    const m = $('pmenu'); m.textContent = '';
    const head = mk('div', 'pm-h'); head.appendChild(mk('strong', null, d.title));
    const x0 = mk('button', 'mini', '✕'); x0.setAttribute('aria-label', 'Fermer'); x0.addEventListener('click', pmClose); head.appendChild(x0);
    m.appendChild(head); m.appendChild(mk('p', 'sub pm-w', d.where));
    // Signaux en direct, avec forçage (comme la table de forçage)
    const tbl = mk('div', 'pm-sig');
    const ios = IO.map((dd, k) => ({ dd, k })).filter((o) => (BELTS.has(p.t) ? o.dd.name === p.name : o.dd.part === i));
    if (!ios.length) tbl.appendChild(mk('p', 'sub', d.none || 'Pas de signal.'));
    ios.forEach((o, j) => {
      const r = mk('div', 'pm-row' + (j % 2 ? ' alt' : ''));
      r.appendChild(mk('span', 'mono', o.dd.name));
      r.appendChild(mk('span', 'sub', (o.dd.input ? 'entrée' : 'sortie') + (KIND_TXT[o.dd.kind] ? ' · ' + KIND_TXT[o.dd.kind] : '')));
      const v = mk('span', 'mono pm-v'); v.dataset.k = String(o.k); r.appendChild(v);
      const fz = mk('span', 'pm-f');
      if (!o.dd.int) {
        [['1', 2], ['0', 1], ['×', 0]].forEach(([t, mo]) => { const b = mk('button', 'mini', t); b.title = mo ? 'Forcer à ' + t : 'Arrêter le forçage'; b.addEventListener('click', () => { X.set_force(o.k, mo); pmTick(); }); fz.appendChild(b); });
      } else {
        const inp = mk('input', 'mono'); inp.type = 'number'; inp.style.width = '80px'; inp.setAttribute('aria-label', 'Valeur forcée de ' + o.dd.name);
        const b = mk('button', 'mini', 'Forcer'); b.addEventListener('click', () => { const n = parseInt(inp.value, 10); if (Number.isFinite(n) && n >= -32768 && n <= 32767) { X.set_force_int(o.k, 1, n); pmTick(); } });
        const s0 = mk('button', 'mini', '×'); s0.title = 'Arrêter le forçage'; s0.addEventListener('click', () => { X.set_force_int(o.k, 0, 0); pmTick(); });
        fz.append(inp, b, s0);
      }
      r.appendChild(fz); tbl.appendChild(r);
    });
    m.appendChild(tbl);
    // Actions
    const acts = mk('div', 'pm-acts');
    const act = (t, fn) => { const b = mk('button', null, t); b.addEventListener('click', () => { fn(); }); acts.appendChild(b); return b; };
    act('⚙ Régler', () => { pmClose(); if (mode !== 'edit') $('mEdit').click(); setTool('sel'); setSelection([i]); edMsg('', false); });
    const rn = act('✎ Renommer', () => {
      rn.hidden = true;
      const f = mk('span', 'pm-rn'), inp = mk('input', 'mono'); inp.value = p.name || ''; inp.maxLength = 24; inp.setAttribute('aria-label', 'Nouveau nom');
      const ok = mk('button', 'primary', 'OK');
      const go = () => { const v = inp.value.trim().toUpperCase(); if (!v || v === p.name) { pmClose(); return; } if (renamePart(i, v, (t, bad) => { if (bad) $('pmMsg').textContent = t; })) pmClose(); };
      ok.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') pmClose(); });
      f.append(inp, ok); acts.insertBefore(f, rn); inp.focus(); inp.select();
    });
    if (ios.length) act('⌨ Dans le programme', () => { pmClose(); atShowRefs(ios.map((o) => o.dd.name)); });
    if (mode === 'edit') {
      act('↻ Pivoter de 90°', () => { setSelection([i]); rotateSel(1); pmClose(); });
      const del = act('🗑 Supprimer', () => {});
      twoStep(del, '🗑 Supprimer', 'Confirmer la suppression', () => { setSelection([i]); deleteSel(); pmClose(); });
    }
    m.appendChild(acts);
    const msg = mk('p', 'err'); msg.id = 'pmMsg'; m.appendChild(msg);
    pmPlace(m, x, y);
    pmTick(); clearInterval(pmT); pmT = setInterval(pmTick, 200);
  }
  // Valeurs en direct (et forcées : marquées)
  function pmTick() {
    if (pmOpen < 0) return;
    if (!scene.parts[pmOpen]) { pmClose(); return; }
    const st = state();
    document.querySelectorAll('#pmenu .pm-v').forEach((el) => {
      const k = +el.dataset.k, dd = IO[k]; if (!dd) return;
      const v = st[ST.IO + k], forced = !!st[ST.FORCE + k];
      el.textContent = (dd.int ? String(Math.round(v)) : (v > 0.5 ? '1' : '0')) + (forced ? ' F' : '');
      el.classList.toggle('on', !dd.int && v > 0.5); el.classList.toggle('forced', forced);
    });
  }
  document.addEventListener('pointerdown', (e) => { const m = $('pmenu'); if (pmOpen >= 0 && m && !m.contains(e.target)) pmClose(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pmOpen >= 0) pmClose(); });
  window.addEventListener('scroll', () => { if (pmOpen >= 0) pmClose(); }, { passive: true });
  // Clic droit sur l'usine en 2D (sans glisser : un glisser au clic droit déplace la vue)
  let pmDown = null;
  cv.addEventListener('pointerdown', (e) => { pmDown = { x: e.clientX, y: e.clientY }; }, true);
  cv.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (pmDown && Math.hypot(e.clientX - pmDown.x, e.clientY - pmDown.y) > 6) return;
    const pt = worldAt(e), hs = pt ? hitsAt(pt.x, pt.y) : [];
    if (hs.length) partMenu(hs[0], e.clientX, e.clientY);
  });

  // Atelier : où un signal est-il utilisé ? (blocs SCL : lignes ; blocs LAD/FBD : réseaux)
  function atShowRefs(names) {
    atOpenUI();
    const set = new Set(names.map((n) => n.toUpperCase())), A = atAddrs(atProj);
    names.forEach((n) => { if (A.byName[n]) set.add(A.byName[n]); });
    const hits = [];
    const has = (v) => { if (!v) return false; const u = String(v).toUpperCase().replace(/[#"]/g, ''); return set.has(u) || set.has(u.split('.')[0]); };
    atProj.blocks.forEach((b, k) => {
      if (b.lang === 'SCL') (b.body || '').split('\n').forEach((ln, j) => { const code = ln.replace(/\/\/.*$/, ''); if ([...set].some((n) => new RegExp('(^|[^A-Za-z0-9_])' + n.replace(/[.%]/g, (c) => '\\' + c) + '($|[^A-Za-z0-9_])', 'i').test(code))) hits.push({ k, line: j + 1, txt: ln.trim() }); });
      else b.nets.forEach((nt, j) => {
        let found = false;
        const walk = (l) => l.forEach((e) => { if (e.k === 'par') e.br.forEach(walk); else if (has(e.v) || has(e.a) || has(e.b)) found = true; });
        walk(nt.s); nt.o.forEach((o) => { if (has(o.v) || has(o.q) || Object.keys(o.p || {}).some((pk2) => has(o.p[pk2]))) found = true; });
        if (found) hits.push({ k, net: j, txt: nt.t || '' });
      });
    });
    if (!hits.length) { atInfo([...names].join(', ') + ' : utilisé nulle part dans le programme.', 'sub'); return; }
    hits.slice(0, 20).reverse().forEach((h) => atInfo(names.join(', ') + ' → ' + atBlockLabel(atProj.blocks[h.k], h.k) + (h.net != null ? ', réseau ' + (h.net + 1) : ', ligne ' + h.line) + (h.txt ? ' : ' + h.txt.slice(0, 70) : ''), 'sub', h.net != null ? { block: h.k, net: h.net } : { block: h.k, line: h.line }));
    atInfo('Références croisées de ' + names.join(', ') + ' : ' + hits.length + ' endroit' + (hits.length > 1 ? 's' : '') + ' (touchez une ligne pour y aller).', 'ok');
  }
