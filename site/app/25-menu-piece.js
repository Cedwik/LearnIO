  // ---------- Menu d'une pièce (clic droit, ou appui long au doigt), en 2D comme en 3D ----------
  // Fiche, signaux en direct (avec forçage), renommer, régler, voir dans le programme, pivoter, supprimer.
  // pmOpen : n° de la pièce, -2 pour le menu de l'atelier, -1 fermé. pmEval : valeur en direct d'un opérande de l'atelier.
  let pmOpen = -1, pmT = 0, pmEval = null;
  function pmClose() { pmOpen = -1; pmEval = null; clearInterval(pmT); const m = $('pmenu'); if (m) m.hidden = true; }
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
        [['1', 2], ['0', 1], ['×', 0]].forEach(([t, mo]) => { const b = mk('button', 'mini', t); b.title = mo ? 'Forcer à ' + t : 'Arrêter le forçage'; if (!mo) b.dataset.unf = String(o.k); b.addEventListener('click', () => { X.set_force(o.k, mo); pmTick(); }); fz.appendChild(b); });
      } else {
        const inp = mk('input', 'mono'); inp.type = 'number'; inp.style.width = '80px'; inp.setAttribute('aria-label', 'Valeur forcée de ' + o.dd.name);
        const b = mk('button', 'mini', 'Forcer'); b.addEventListener('click', () => { const n = parseInt(inp.value, 10); if (Number.isFinite(n) && n >= -32768 && n <= 32767) { X.set_force_int(o.k, 1, n); pmTick(); } });
        const s0 = mk('button', 'mini', '×'); s0.title = 'Arrêter le forçage'; s0.dataset.unf = String(o.k); s0.addEventListener('click', () => { X.set_force_int(o.k, 0, 0); pmTick(); });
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
    if (pmOpen === -1) return;
    if (pmOpen >= 0 && !scene.parts[pmOpen]) { pmClose(); return; }
    if (pmOpen === -2 && !atOpen) { pmClose(); return; }
    const st = state();
    document.querySelectorAll('#pmenu .pm-v').forEach((el) => {
      const k = +el.dataset.k, dd = IO[k]; if (!dd) return;
      const v = st[ST.IO + k], forced = !!st[ST.FORCE + k];
      el.textContent = (dd.int ? String(Math.round(v)) : (v > 0.5 ? '1' : '0')) + (forced ? ' F' : '');
      el.classList.toggle('on', !dd.int && v > 0.5); el.classList.toggle('forced', forced);
    });
    // « × » (arrêter le forçage) ne sert que si le signal est forcé
    document.querySelectorAll('#pmenu button[data-unf]').forEach((b) => { const off = !st[ST.FORCE + (+b.dataset.unf)]; if (b.disabled !== off) b.disabled = off; });
    if (pmEval) document.querySelectorAll('#pmenu .pm-x').forEach((el) => { const v = pmEval(el.dataset.op); el.textContent = v == null ? '—' : String(v); });
  }
  document.addEventListener('pointerdown', (e) => { const m = $('pmenu'); if (pmOpen !== -1 && m && !m.contains(e.target)) pmClose(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pmOpen !== -1) pmClose(); });
  window.addEventListener('scroll', () => { if (pmOpen !== -1) pmClose(); }, { passive: true });
  // Appui long au doigt = clic droit. Les navigateurs n'envoient pas tous « contextmenu » pour un doigt (jamais sur
  // iPhone) : on compte donc nous-mêmes (0,55 s sans bouger), et on écarte le doublon quand le navigateur l'envoie aussi.
  // skip(cible) : les endroits où l'appui long reste celui du navigateur (un champ de texte : sélection, copier, coller).
  function longPress(el, open, skip) {
    let timer = 0, p0 = null;
    const stop = () => { clearTimeout(timer); timer = 0; };
    el.addEventListener('pointerdown', (e) => {
      stop(); p0 = null;
      if (e.pointerType === 'mouse' || !e.isPrimary || (skip && skip(e.target))) return;
      p0 = { x: e.clientX, y: e.clientY, id: e.pointerId, tg: e.target };
      timer = setTimeout(() => { timer = 0; if (p0) open(p0.x, p0.y, p0.tg); }, 550);
    }, true);
    el.addEventListener('pointermove', (e) => { if (timer && p0 && e.pointerId === p0.id && Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 8) stop(); }, true);
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, stop, true);
    el.addEventListener('contextmenu', (e) => {
      if (!e.isTrusted || !p0) return; // un clic droit de souris, ou notre propre envoi : le chemin habituel
      e.preventDefault(); e.stopImmediatePropagation();
      if (timer) { stop(); open(p0.x, p0.y, p0.tg); } // le navigateur a été le plus rapide : le même menu, une seule fois
    }, true);
  }
  // Clic droit sur l'usine en 2D (sans glisser : un glisser au clic droit déplace la vue)
  let pmDown = null;
  function cvMenu(x, y, finger) {
    const pt = worldAt({ clientX: x, clientY: y }), hs = pt ? hitsAt(pt.x, pt.y) : [];
    if (!hs.length) return;
    if (finger) cancelGesture(); // au doigt, le geste en cours (déplacer une pièce, tracer un cadre) s'arrête là : le doigt qui se lève ne fait rien de plus
    partMenu(hs[0], x, y);
  }
  cv.addEventListener('pointerdown', (e) => { pmDown = { x: e.clientX, y: e.clientY }; }, true);
  // Au doigt : pas pendant qu'on pose une pièce (le doigt immobile vise, il ne demande pas un menu)
  longPress(cv, (x, y) => { if (!(mode === 'edit' && tool !== 'sel' && tool !== 'move')) cvMenu(x, y, true); });
  cv.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (pmDown && Math.hypot(e.clientX - pmDown.x, e.clientY - pmDown.y) > 6) return;
    cvMenu(e.clientX, e.clientY);
  });
  // Dans l'atelier : le même menu que le clic droit, sur l'élément sous le doigt
  longPress($('atBody'), (x, y, tg) => { if (tg && tg.isConnected) tg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y })); },
    (tg) => !tg || !tg.tagName || /^(TEXTAREA|INPUT|SELECT|BUTTON|SUMMARY)$/.test(tg.tagName));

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

  // ---------- Menu de l'atelier (clic droit, ou appui long au doigt, sur un élément d'un réseau ou un mot du SCL) ----------
  // Infos de chaque opérande (adresse, valeur en direct, forçage d'une entrée ou sortie), modifier, références croisées,
  // copier, supprimer ; sur un réseau vide : ajouter un réseau après, supprimer le réseau.
  const AT_KIND_TXT = { no: 'Contact (NO)', nc: 'Contact inversé (NF)', p: 'Front montant P', n: 'Front descendant N', cmp: 'Comparaison', not: 'NOT', par: 'Branche parallèle',
    coil: 'Bobine', ncoil: 'Bobine inversée', set: 'Mise à 1 (S)', reset: 'Mise à 0 (R)' };
  // Noms de variables d'un opérande ou d'une expression (pas les valeurs : 5, TRUE, T#2S)
  function atOpNames(v) {
    const out = [];
    String(v || '').toUpperCase().replace(/(^|[^A-Z0-9_"#])(?:(?:T|TIME)#[0-9][0-9A-Z._]*|(?:16|2)#[0-9A-F_]+)/g, '$1 ').replace(/%[IQM]W?\d+(\.\d)?|[#"]?[A-Z_][A-Z0-9_]*"?(\.[A-Z_][A-Z0-9_]*)*/g, (w) => { if (!/^(TRUE|FALSE|MOD|AND|OR|XOR|NOT|IF|THEN|ELSIF|ELSE|END_IF|CASE|OF|END_CASE|VAR|VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|END_VAR|BOOL|INT|DINT|TIME|FUNCTION|FUNCTION_BLOCK|ORGANIZATION_BLOCK|END_FUNCTION|END_FUNCTION_BLOCK|END_ORGANIZATION_BLOCK|BEGIN|AT|T#.*)$/.test(w) && out.indexOf(w) < 0) out.push(w); return w; });
    return out;
  }
  function atCtxMenu(x, y, title, ops, b, extra) {
    pmClose(); pmOpen = -2;
    const L = atLive(b), A = atAddrs(atProj);
    pmEval = (op) => { const v = L.val(op); return v == null ? null : L.isBool(op) ? (v ? 1 : 0) : v; };
    const m = $('pmenu'); m.textContent = '';
    const head = mk('div', 'pm-h'); head.appendChild(mk('strong', null, title));
    const x0 = mk('button', 'mini', '✕'); x0.setAttribute('aria-label', 'Fermer'); x0.addEventListener('click', pmClose); head.appendChild(x0);
    m.appendChild(head);
    const tbl = mk('div', 'pm-sig');
    const paths = ops.some((o) => o.indexOf('.') > 0) ? atPaths(atProj) : []; // champs de blocs de données et de structures
    if (ops.length) m.appendChild(mk('p', 'sub pm-w', 'Valeurs en direct (automate en marche)'));
    ops.forEach((op, j) => {
      const u = op.replace(/[#"]/g, ''), base = u.split('.')[0], io = IO.findIndex((d) => d.name === (A.byAddr[op] || base));
      const tag = atProj.tags.find((d) => d.n === base), loc = b.iface.find((d) => d.n === base);
      const r = mk('div', 'pm-row' + (j % 2 ? ' alt' : ''));
      r.appendChild(mk('span', 'mono', op));
      const info = io >= 0 ? (IO[io].input ? 'entrée ' : 'sortie ') + (A.byName[IO[io].name] || '') + (KIND_TXT[IO[io].kind] ? ' · ' + KIND_TXT[IO[io].kind] : '')
        : paths.some((q) => q[0] === u) ? ((q) => (atProj.dbs.some((d) => d.name === base) ? 'bloc de données ' : 'champ de structure ') + q[1] + (q[2].c ? ' · ' + q[2].c : ''))(paths.find((q) => q[0] === u)) : loc ? 'variable du bloc (' + loc.s + ', ' + loc.t + ')' : tag ? 'variable API ' + tag.t + (tag.a ? ' ' + tag.a : '') + (tag.c ? ' · ' + tag.c : '') : A.byAddr[op] ? A.byAddr[op] : 'variable';
      r.appendChild(mk('span', 'sub', info));
      const v = mk('span', 'mono ' + (io >= 0 ? 'pm-v' : 'pm-x'));
      if (io >= 0) v.dataset.k = String(io); else v.dataset.op = op;
      r.appendChild(v);
      const fz = mk('span', 'pm-f');
      if (io >= 0 && !IO[io].int) [['1', 2], ['0', 1], ['×', 0]].forEach(([t, mo]) => { const bt = mk('button', 'mini', t); bt.title = mo ? 'Forcer à ' + t : 'Arrêter le forçage'; if (!mo) bt.dataset.unf = String(io); bt.addEventListener('click', () => { X.set_force(io, mo); pmTick(); }); fz.appendChild(bt); });
      r.appendChild(fz); tbl.appendChild(r);
    });
    if (ops.length) m.appendChild(tbl);
    const acts = mk('div', 'pm-acts');
    const act = (t, fn) => { const bt = mk('button', null, t); bt.addEventListener('click', fn); acts.appendChild(bt); return bt; };
    extra.forEach(([t, fn, confirm]) => { const bt = act(t, confirm ? () => {} : () => { pmClose(); fn(); }); if (confirm) twoStep(bt, t, confirm, () => { pmClose(); fn(); }); });
    if (ops.length) {
      act('⌕ Références croisées', () => { pmClose(); atShowRefs(ops.map((o) => { const u = o.replace(/[#"]/g, ''); return paths.some((q) => q[0] === u) ? u : u.split('.')[0]; })); });
      act('⧉ Copier le nom', () => { pmClose(); try { navigator.clipboard.writeText(ops[0]).catch(() => {}); } catch (e) { /* presse-papiers refusé */ } atInfo('« ' + ops[0] + ' » copié.', 'sub'); });
    }
    m.appendChild(acts);
    pmPlace(m, x, y);
    pmTick(); clearInterval(pmT); pmT = setInterval(pmTick, 200);
  }
  // Ouvre le menu de l'élément choisi d'un réseau (après l'avoir sélectionné comme d'un clic gauche)
  function atNetMenu(x, y) {
    const b = atProj.blocks[atCur];
    if (!b || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    const nt = b.nets[atSel.net], k = atSel.net;
    const focusProps = () => { const f = $('atProps').querySelector('input, select'); if (f) { f.focus(); if (f.select) f.select(); } };
    const del = ['🗑 Supprimer', () => atDelete(), 'Confirmer la suppression'];
    // Porte du logigramme : la changer directement en une autre
    const gates = (cur) => AT_GATES.filter((g) => g[0] !== cur).map((g) => ['⇄ Changer en ' + g[1] + ' (' + g[2] + ')', () => atGateSet(g[0])]);
    if (atSel.gate) {
      if (atSel.gate.pin || !atGateFind(nt, atSel)) { atInfo('Porte & : ' + AT_GATE_PIN + '.', 'sub'); return; }
      atCtxMenu(x, y, 'Porte & (ET) — réseau ' + (k + 1), [], b, gates('and').concat([del]));
    } else if (atSel.path) {
      const e = atElemAt(nt, atSel.path); if (!e) return;
      if (e.k === 'par' && b.lang === 'FBD') { atCtxMenu(x, y, 'Porte ' + (e.x ? 'X (OU exclusif)' : '>=1 (OU)') + ' — réseau ' + (k + 1), [], b, gates(e.x ? 'xor' : 'or').concat([del])); return; }
      const ops = e.k === 'cmp' ? atOpNames(e.a).concat(atOpNames(e.b)) : atOpNames(e.v);
      // Changer directement : un contact en son inverse, un front en l'autre front
      const other = { no: 'nc', nc: 'no', p: 'n', n: 'p' }[e.k], kn = other ? atElemKinds(b.lang).find((q) => q[0] === other) : null;
      const chg = kn ? [['⇄ Changer en ' + kn[2], () => atElemKind(other)]] : [];
      atCtxMenu(x, y, (AT_KIND_TXT[e.k] || 'Élément') + (e.v ? ' · ' + e.v : '') + ' — réseau ' + (k + 1), ops, b, e.k === 'not' || e.k === 'par' ? [del] : chg.concat([['✎ Modifier', focusProps], del]));
    } else if (atSel.out != null) {
      const o = nt.o[atSel.out]; if (!o) return;
      let ops = [];
      if (o.k === 'box') { if (o.i) ops.push(o.i); Object.keys(o.p || {}).forEach((pk) => atOpNames(o.p[pk]).forEach((n) => { if (ops.indexOf(n) < 0) ops.push(n); })); if (o.q) atOpNames(o.q).forEach((n) => ops.push(n)); }
      else ops = atOpNames(o.v);
      const title = o.k === 'box' ? (o.f === 'CALL' ? 'Appel de ' + (o.b || '?') : 'Boîte ' + o.f) + (o.i ? ' · ' + o.i : '') : (AT_KIND_TXT[o.k] || 'Sortie') + (o.v ? ' · ' + o.v : '');
      // Changer directement : une sortie en une autre, une boîte en une autre de sa famille (ses réglages restent)
      const fam = o.k === 'box' ? atFamOf(o.f) : null;
      const chg = o.k === 'box'
        ? (fam || []).filter((f) => f !== o.f).map((f) => ['⇄ Changer en ' + f + ' (' + AT_BOX_TXT[f] + ')', () => atBoxKind(f)])
        : atOutKinds(b.lang).filter((q) => q[0] !== o.k).map((q) => ['⇄ Changer en ' + q[2], () => atOutKind(q[0])]);
      atCtxMenu(x, y, title + ' — réseau ' + (k + 1), ops.slice(0, 12), b, chg.concat([['✎ Modifier', focusProps], del]));
    } else {
      atCtxMenu(x, y, 'Réseau ' + (k + 1) + (nt.t ? ' : ' + nt.t : ''), [], b, [
        ['⧉ Dupliquer le réseau', () => atNetDup(b, k)],
        ['＋ Ajouter un réseau après', () => { if (atNetsFull(b)) return; atSnap(); b.nets.splice(k + 1, 0, atNewNet()); atSel = { net: k + 1 }; atCommit(); atRender(true); }],
        ['🗑 Supprimer le réseau', () => atDelete(), 'Confirmer la suppression du réseau']]);
    }
  }
  // Clic droit dans les réseaux : on choisit l'élément touché (même chemin qu'un clic gauche), puis son menu
  $('atBody').addEventListener('contextmenu', (e) => {
    const b = atProj && atProj.blocks[atCur];
    if (!b) return;
    if (b.lang === 'SCL') {
      // SCL : le menu porte sur le mot sous le curseur ; Maj + clic droit garde le menu du navigateur (copier, coller)
      const ta = e.target && e.target.tagName === 'TEXTAREA' ? e.target : null;
      if (!ta || e.shiftKey) return;
      e.preventDefault();
      const cx = e.clientX, cy = e.clientY;
      setTimeout(() => { // le navigateur place d'abord le curseur au point du clic
        const t = ta.value, s = ta.selectionStart, s2 = ta.selectionEnd;
        let a = s, z = s2 > s ? s2 : s;
        if (s2 === s) { while (a > 0 && /[A-Za-z0-9_#".%]/.test(t[a - 1])) a--; while (z < t.length && /[A-Za-z0-9_#".%]/.test(t[z])) z++; }
        const lineStart = t.lastIndexOf('\n', a - 1) + 1, cmt = t.slice(lineStart, a).indexOf('//') >= 0; // dans un commentaire : rien
        const ops = cmt ? [] : atOpNames(t.slice(a, z).slice(0, 80)).slice(0, 6);
        const ln = t.slice(0, s).split('\n').length;
        atCtxMenu(cx, cy, 'SCL, ligne ' + ln + (ops.length ? ' · ' + ops[0] : ''), ops, b, []);
      }, 0);
      return;
    }
    const el = e.target && e.target.closest ? e.target.closest('.lad-el, .lad-out, .lad-par, .fbd-not, .fbd-leaf, .fbd-box, .fbd-out, .net-svg') : null;
    if (!el) return;
    e.preventDefault();
    const tgt = el.classList.contains('lad-par') ? el.querySelector('.lad-node') : el;
    if (tgt) tgt.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    atNetMenu(e.clientX, e.clientY);
  });
