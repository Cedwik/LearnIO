  // ---------- Table de visualisation et de forçage (façon TIA Portal) ----------
  const K_WATCH = 'learnio.tables.v1';
  const W_FMT = [['auto', 'auto'], ['bool', 'booléen'], ['dec', 'décimal'], ['hex', 'hexa 16#'], ['bin', 'binaire 2#'], ['time', 'temps T#']];
  // Une variable, la sortie d'un bloc (T1.Q, C1.CV) ou une donnée d'instance de FB, instances imbriquées comprises (LIGNE.CONV.COMPTE)
  const W_NAME = /^(?=.{1,100}$)[A-Z_][A-Z0-9_]{0,31}(\.[A-Z_][A-Z0-9_]{0,31}){0,9}$/;
  const W_SPECIAL = ['triées', 'perdues', 'palettes'];
  const okWName = (v) => { const t = String(v == null ? '' : v).trim(); if (W_SPECIAL.indexOf(t.toLowerCase()) >= 0) return t.toLowerCase(); const u = t.toUpperCase(); return W_NAME.test(u) ? u : ''; };
  // Toute table relue (stockage, fichier) est reconstruite et bornée : 10 tables, 40 lignes.
  function cleanWatch(o) {
    const out2 = { cur: 0, tables: [] };
    const tabs = o && Array.isArray(o.tables) ? o.tables.slice(0, 10) : [];
    tabs.forEach((t, k) => {
      if (!t || typeof t !== 'object') return;
      const n = okName(t.n).slice(0, 30) || 'Table ' + (k + 1);
      const rows = (Array.isArray(t.rows) ? t.rows : []).slice(0, 40).map((r) => ({ v: okWName(r && r.v), f: W_FMT.some((f) => f[0] === (r && r.f)) ? r.f : 'auto' })).filter((r) => r.v);
      out2.tables.push({ n, rows });
    });
    if (!out2.tables.length) out2.tables.push({ n: 'Table 1', rows: [] });
    out2.cur = o && Number.isInteger(o.cur) && o.cur >= 0 && o.cur < out2.tables.length ? o.cur : 0;
    return out2;
  }
  let watch = (() => { try { return cleanWatch(JSON.parse(store.get(K_WATCH) || 'null')); } catch (e) { return cleanWatch(null); } })();
  let watchHolds = new Set();
  const saveWatch = () => store.set(K_WATCH, JSON.stringify(watch));
  const wMsg = (t, bad) => { const m = $('wMsg'); m.textContent = t; m.className = bad ? 'err' : 'sub'; };
  // Valeurs : entrées/sorties de la scène, variables internes, compteurs de l'usine
  function watchValues(st) {
    const V = {};
    IO.forEach((d, i) => { V[d.name] = { v: d.int ? Math.round(st[ST.IO + i]) : (st[ST.IO + i] > 0.5 ? 1 : 0), b: !d.int, io: i, forced: !!st[ST.FORCE + i], rw: 'force' }; });
    X.vars_dump();
    out().split('\n').forEach((l) => {
      const f = l.split('\t'); if (f.length < 3) return;
      if (f[1] === 'BOOL') V[f[0]] = { v: f[2] === '1' ? 1 : 0, b: true, io: -1, rw: 'var' };
      else if (f[1] === 'INT' || f[1] === 'DINT') V[f[0]] = { v: parseInt(f[2], 10) || 0, b: false, w: f[1] === 'DINT', io: -1, rw: 'var' };
      else {
        const q = /Q=(\d)/.exec(f[2]), et = /ET=(-?\d+)/.exec(f[2]), cv = /CV=(-?\d+)/.exec(f[2]);
        V[f[0] + '.Q'] = { v: q && q[1] === '1' ? 1 : 0, b: true, io: -1, rw: 'ro' };
        if (et) V[f[0] + '.ET'] = { v: parseInt(et[1], 10), b: false, t: true, io: -1, rw: 'ro' };
        if (cv) V[f[0] + '.CV'] = { v: parseInt(cv[1], 10), b: false, io: -1, rw: 'var' };
      }
    });
    V['triées'] = { v: Math.round(st[3]), b: false, io: -1, rw: 'ro' };
    V['perdues'] = { v: Math.round(st[4]), b: false, io: -1, rw: 'ro' };
    V['palettes'] = { v: Math.round(st[12] || 0), b: false, io: -1, rw: 'ro' };
    return V;
  }
  function fmtW(x, f) {
    const v = x.v | 0, k = f === 'auto' ? (x.b ? 'bool' : x.t ? 'time' : 'dec') : f;
    if (k === 'bool') return v ? 'TRUE' : 'FALSE';
    if (k === 'hex') return x.w ? '16#' + ('00000000' + (v >>> 0).toString(16).toUpperCase()).slice(-8) : '16#' + ('0000' + (v & 0xFFFF).toString(16).toUpperCase()).slice(-4);
    if (k === 'bin') { const n = x.w ? 32 : 16; return '2#' + ('0'.repeat(n) + (x.w ? v >>> 0 : v & 0xFFFF).toString(2)).slice(-n).replace(/(\d{4})(?=\d)/g, '$1_'); }
    if (k === 'time') { const ms = Math.max(0, v), sec = Math.floor(ms / 1000), r = ms % 1000; return 'T#' + (sec ? sec + 's' : '') + (r || !sec ? r + 'ms' : ''); }
    return String(v);
  }
  // Valeur tapée : TRUE/FALSE, 1/0, décimal, 16#…, 2#…
  // wide : la variable est un DINT ou un TIME (32 bits), sinon un INT (16 bits)
  function parseW(t, wide) {
    const u = String(t || '').trim().toUpperCase().replace(/_/g, '');
    if (u === 'TRUE') return 1; if (u === 'FALSE') return 0;
    let v = NaN;
    if (wide && atDurMs(u) != null) v = atDurMs(u);
    else if ((wide ? /^16#[0-9A-F]{1,8}$/ : /^16#[0-9A-F]{1,4}$/).test(u)) v = parseInt(u.slice(3), 16);
    else if ((wide ? /^2#[01]{1,32}$/ : /^2#[01]{1,16}$/).test(u)) v = parseInt(u.slice(2), 2);
    else if ((wide ? /^-?\d{1,10}$/ : /^-?\d{1,6}$/).test(u)) v = parseInt(u, 10);
    if (!Number.isFinite(v)) return null;
    return wide ? (v >= -2147483648 && v <= 4294967295 ? v : null) : (v >= -32768 && v <= 65535 ? v : null);
  }
  function wWrite(name, v, hold, wide) {
    if (wide) { if (v > 2147483647) v -= 4294967296; } // 16#FFFFFFFF = -1 pour un DINT
    else if (v > 32767) v -= 65536; // 16#FFFF = -1 pour un INT
    if (DET) { detPost({ t: 'var', n: name, v: String(v), h: hold ? 1 : 0 }); wMsg(name + ' : demande envoyée à l\'usine.', false); return; }
    const [ok, msg] = send((n) => X.var_write(n, hold ? 1 : 0), name + '=' + v);
    wMsg(msg, !ok);
  }
  function wRelease(name) {
    if (DET) { detPost({ t: 'release', n: name }); return; }
    send(X.var_release, name);
  }
  function wTable() { return watch.tables[watch.cur] || watch.tables[0]; }
  let wRows = [], wDrag = -1;
  function renderWatch() {
    const sel = $('wTable'); sel.textContent = '';
    watch.tables.forEach((t, k) => { const o = mk('option', null, t.n); o.value = String(k); sel.appendChild(o); });
    sel.value = String(watch.cur);
    sel.disabled = watch.tables.length < 2; // une seule table : rien à choisir
    $('wDel').disabled = watch.tables.length < 2;
    const body = $('wBody'); body.textContent = ''; wRows = [];
    const tb = wTable();
    if (!tb.rows.length) { const tr = mk('tr'), td = mk('td', 'sub', 'Table vide : ajoutez des variables ci-dessous.'); td.colSpan = 6; tr.appendChild(td); body.appendChild(tr); }
    tb.rows.forEach((r, k) => {
      const tr = mk('tr'), nm = mk('td', 'wnm mono'), fm = mk('td'), val = mk('td', 'wval mono', '…'), inp = mk('td'), act = mk('td'), del = mk('td');
      const lab = mk('button', 'xrlink', r.v), badge = mk('span', 'wf', 'F'); badge.hidden = true; badge.title = 'Forcé ou maintenu';
      lab.title = 'Où ' + r.v + ' est lu et écrit'; lab.addEventListener('click', () => openRefs(r.v));
      nm.append(lab, badge); const cm = comments[r.v.split('.')[0]]; if (cm) nm.appendChild(mk('small', null, cm));
      const fs = mk('select'); fs.setAttribute('aria-label', 'Format de ' + r.v);
      W_FMT.forEach(([id, t]) => { const o = mk('option', null, t); o.value = id; fs.appendChild(o); });
      fs.value = r.f; fs.addEventListener('change', () => { r.f = fs.value; saveWatch(); });
      fm.appendChild(fs);
      const iv = mk('input'); iv.type = 'text'; iv.className = 'mono'; iv.maxLength = 22; iv.placeholder = 'valeur'; iv.setAttribute('aria-label', 'Valeur à écrire dans ' + r.v); iv.autocomplete = 'off';
      inp.appendChild(iv);
      const acts = mk('div', 'wacts'); act.appendChild(acts);
      const x = mk('button', null, '✕'); x.setAttribute('aria-label', 'Retirer ' + r.v + ' de la table');
      x.addEventListener('click', () => { tb.rows.splice(k, 1); saveWatch(); renderWatch(); });
      const move = (to) => { if (to < 0 || to >= tb.rows.length) return; tb.rows.splice(to, 0, tb.rows.splice(k, 1)[0]); saveWatch(); renderWatch(); };
      const up = mk('button', null, '↑'), dn = mk('button', null, '↓');
      up.setAttribute('aria-label', 'Monter ' + r.v); dn.setAttribute('aria-label', 'Descendre ' + r.v);
      up.disabled = k === 0; dn.disabled = k === tb.rows.length - 1;
      up.addEventListener('click', () => move(k - 1)); dn.addEventListener('click', () => move(k + 1));
      const mv = mk('div', 'wmove'); mv.append(up, dn, x); del.appendChild(mv);
      // À la souris : glisser la ligne par sa poignée ⋮⋮
      const grip = mk('span', 'wgrip', '⋮⋮'); grip.title = 'Glisser pour déplacer'; grip.setAttribute('aria-hidden', 'true');
      nm.insertBefore(grip, nm.firstChild);
      grip.addEventListener('mousedown', () => { tr.draggable = true; });
      tr.addEventListener('dragstart', (e) => { wDrag = k; tr.classList.add('drag'); try { e.dataTransfer.setData('text/plain', String(k)); e.dataTransfer.effectAllowed = 'move'; } catch (e2) { /* rien */ } });
      tr.addEventListener('dragend', () => { tr.draggable = false; tr.classList.remove('drag'); wDrag = -1; });
      tr.addEventListener('dragover', (e) => { if (wDrag < 0) return; e.preventDefault(); tr.classList.add('over'); });
      tr.addEventListener('dragleave', () => tr.classList.remove('over'));
      tr.addEventListener('drop', (e) => { e.preventDefault(); tr.classList.remove('over'); const from = wDrag; wDrag = -1; if (from >= 0 && from !== k && from < tb.rows.length) { tb.rows.splice(k, 0, tb.rows.splice(from, 1)[0]); saveWatch(); renderWatch(); } });
      tr.append(nm, fm, val, inp, act, del); body.appendChild(tr);
      wRows.push({ r, val, iv, acts, badge, kind: '' });
    });
    const st = state(); updateWatch(st);
  }
  // Boutons d'action selon ce qu'est la variable (connue seulement une fois le programme et la scène lus)
  function wActions(w, x) {
    const kind = !x ? 'none' : x.rw;
    w.wide = !!(x && x.w);
    if (w.kind === kind) return;
    w.kind = kind; w.acts.textContent = '';
    const val = () => { const v = parseW(w.iv.value, w.wide); if (v == null) { wMsg(w.wide ? 'Valeur attendue : un nombre entier (DINT), une durée (T#2s), 16#… ou 2#…' : 'Valeur attendue : TRUE, FALSE, un nombre de -32768 à 32767, 16#… ou 2#…', true); w.iv.focus(); } return v; };
    const btn = (t, f, cls) => { const b = mk('button', cls || null, t); b.addEventListener('click', f); w.acts.appendChild(b); };
    if (kind === 'force') {
      btn('Forcer', () => {
        const v = val(); if (v == null) return;
        const cur = watchValues(state())[w.r.v]; if (!cur) return;
        if (cur.b) X.set_force(cur.io, v ? 2 : 1); else X.set_force_int(cur.io, 1, v);
        wMsg(w.r.v + ' forcé à ' + v + '.', false);
      });
      btn('Arrêter', () => { const cur = watchValues(state())[w.r.v]; if (!cur) return; if (cur.b) X.set_force(cur.io, 0); else X.set_force_int(cur.io, 0, 0); wMsg('Forçage de ' + w.r.v + ' arrêté.', false); });
    } else if (kind === 'var') {
      btn('Modifier', () => { const v = val(); if (v != null) wWrite(w.r.v, v, false, w.wide); });
      btn('Maintenir', () => { const v = val(); if (v != null) wWrite(w.r.v, v, true, w.wide); });
      btn('Arrêter', () => { wRelease(w.r.v); wMsg(w.r.v + ' n\'est plus maintenu.', false); });
    } else w.acts.appendChild(mk('span', 'sub', kind === 'ro' ? 'lecture seule' : 'inconnu'));
    w.iv.disabled = kind !== 'force' && kind !== 'var';
  }
  function updateWatch(st) {
    if (!wRows.length) return;
    const V = watchValues(st);
    for (const w of wRows) {
      const x = V[w.r.v];
      wActions(w, x);
      const t = x ? fmtW(x, w.r.f) : '—';
      if (w.val.textContent !== t) w.val.textContent = t;
      w.val.classList.toggle('on', !!x && x.b && x.v === 1);
      const f = !!x && (x.forced || watchHolds.has(w.r.v));
      if (w.badge.hidden === f) w.badge.hidden = !f;
    }
  }
  function wAdd(names) {
    const tb = wTable(); let n = 0, bad = '';
    for (const raw of names) {
      const v = okWName(raw);
      if (!v) { bad = String(raw).slice(0, 40); continue; }
      if (tb.rows.some((r) => r.v === v)) continue;
      if (tb.rows.length >= 40) { wMsg('Quarante lignes au plus par table.', true); break; }
      tb.rows.push({ v, f: 'auto' }); n++;
    }
    saveWatch(); renderWatch();
    if (bad) wMsg('« ' + bad + ' » n\'est pas un nom valable (lettres, chiffres, _ ; un point pour un bloc ou une instance : T1.Q, C1.CV, CONV1.COMPTE).', true);
    else if (n) wMsg(n + (n > 1 ? ' lignes ajoutées.' : ' ligne ajoutée.'), false);
  }
  $('wAddBtn').addEventListener('click', () => {
    if (!$('wAdd').value.trim()) { wMsg('Écrivez d\'abord le nom d\'une variable (par exemple M1), ou touchez « Ajouter toutes les E/S ».', true); try { $('wAdd').focus(); } catch (e) { /* champ absent */ } return; }
    wAdd([$('wAdd').value]); $('wAdd').value = '';
  });
  $('wAdd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { wAdd([$('wAdd').value]); $('wAdd').value = ''; } });
  $('wAll').addEventListener('click', () => wAdd(IO.map((d) => d.name)));
  $('wTable').addEventListener('change', () => { const k = parseInt($('wTable').value, 10); if (k >= 0 && k < watch.tables.length) { watch.cur = k; saveWatch(); renderWatch(); } });
  $('wNew').addEventListener('click', () => {
    if (watch.tables.length >= 10) { wMsg('Dix tables au plus.', true); return; }
    watch.tables.push({ n: 'Table ' + (watch.tables.length + 1), rows: [] }); watch.cur = watch.tables.length - 1; saveWatch(); renderWatch();
  });
  $('wRen').addEventListener('click', () => { $('wRenRow').hidden = false; $('wRenName').value = wTable().n; $('wRenName').focus(); });
  const wRenDo = () => { const n = okName($('wRenName').value).slice(0, 30); if (n) { wTable().n = n; saveWatch(); renderWatch(); } $('wRenRow').hidden = true; };
  $('wRenOk').addEventListener('click', wRenDo);
  $('wRenName').addEventListener('keydown', (e) => { if (e.key === 'Enter') wRenDo(); });
  twoStep($('wDel'), 'Supprimer', 'Sûr ? Toucher encore', () => { if (watch.tables.length < 2) return; watch.tables.splice(watch.cur, 1); watch.cur = 0; saveWatch(); renderWatch(); });
  $('wStopAll').addEventListener('click', () => {
    IO.forEach((d, i) => { if (d.int) X.set_force_int(i, 0, 0); else X.set_force(i, 0); });
    wRelease('');
    wMsg('Tous les forçages et les valeurs maintenues sont arrêtés.', false);
  });
  function watchNames() {
    const names = IO.map((d) => d.name);
    X.vars_dump();
    out().split('\n').forEach((l) => { const f = l.split('\t'); if (f.length < 3 || f[0].indexOf('#') >= 0) return; /* # : variable temporaire d'un bloc, remise à zéro à chaque cycle */ if (f[1] === 'BOOL' || f[1] === 'INT' || f[1] === 'DINT') names.push(f[0]); else { names.push(f[0] + '.Q'); if (/ET=/.test(f[2])) names.push(f[0] + '.ET'); if (/CV=/.test(f[2])) names.push(f[0] + '.CV'); } });
    return names.concat(W_SPECIAL);
  }

