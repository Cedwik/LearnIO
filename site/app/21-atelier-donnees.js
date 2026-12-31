  // ---------- Atelier : blocs de données (DB) et types de données (structures) ----------
  // Dans le texte du programme, comme dans une source TIA :
  //   TYPE MOTEUR / STRUCT ... END_STRUCT; / END_TYPE          DATA_BLOCK DB_LIGNE / VAR ... END_VAR / BEGIN / END_DATA_BLOCK
  // Dans le projet : proj.types et proj.dbs = [{ name, f: [{ n, t, v (valeur de départ), c }], of (FB ou type), raw }].
  // Ce que le tableau ne sait pas montrer (structure écrite sur place, valeurs après BEGIN...) garde son texte (raw), sans perte.
  const AT_DATA_MAX = 120;
  // « TYPE » et « DATA_BLOCK » n'ouvrent une définition que suivis d'un nom : ce ne sont pas des mots réservés (même règle que le cœur).
  function atIsDef(W, i, text) {
    const t = W[i], nx = W[i + 1];
    return (t.w === 'TYPE' || t.w === 'DATA_BLOCK') && !!nx && /^[\s"]*$/.test(text.slice(t.e, nx.s)) && !AT_KW.has(nx.w);
  }
  // Valeur de départ écrite pour ce type : texte normalisé, '' (aucune) ou null (ne convient pas).
  function atLit(t, raw) {
    const v = String(raw == null ? '' : raw).trim().toUpperCase().replace(/\s+/g, '');
    if (!v) return '';
    if (t === 'BOOL') return v === 'TRUE' || v === '1' ? 'TRUE' : v === 'FALSE' || v === '0' ? 'FALSE' : null;
    const num = /^-?[0-9]{1,10}$/.test(v) ? parseInt(v, 10) : /^16#[0-9A-F]{1,8}$/.test(v) ? parseInt(v.slice(3), 16) : /^2#[01]{1,31}$/.test(v) ? parseInt(v.slice(2), 2) : null;
    if (t === 'INT') return num != null && num >= -32768 && num <= 32767 ? v : null;
    if (t === 'DINT') return num != null && Math.abs(num) <= 2147483647 ? v : null;
    if (t === 'TIME') return atDurMs(v) != null || (num != null && num >= 0 && num <= 3600000) ? v : null;
    return null;
  }
  // Champs d'une structure écrite en lignes « a, b : TYPE := valeur; // commentaire ». null : il y a autre chose.
  function atFieldLines(text) {
    const f = [];
    for (const ln of text.replace(/\{[^}]*\}/g, ' ').split('\n')) {
      const k = ln.indexOf('//'), c = k >= 0 ? atTxt(ln.slice(k + 2), 80) : '', code = (k >= 0 ? ln.slice(0, k) : ln).trim();
      if (!code) { if (c) return null; continue; }
      const m = /^([A-Za-z_"][A-Za-z0-9_",\s]*?)\s*:\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s*(?::=\s*([^;]+?)\s*)?;$/.exec(code);
      if (!m) return null;
      const t = m[2].toUpperCase(), v = atLit(t, m[3]);
      if (t === 'STRUCT' || v == null) return null;
      for (const nm of m[1].split(',')) {
        const n = nm.replace(/["\s]/g, '').toUpperCase();
        if (!/^[A-Z_][A-Z0-9_]*$/.test(n) || AT_KW.has(n)) return null;
        f.push({ n, t, v, c });
      }
    }
    return f.length ? f : null;
  }
  // Champs d'une définition gardée en texte : seulement pour connaître leurs noms et leurs types (listes de choix, conversion en schéma).
  // Une structure écrite sur place donne un champ { n, t: 'STRUCT', f }.
  function atRawFields(raw) {
    const T = raw.replace(/\(\*[\s\S]*?\*\)|\/\/[^\n]*|\{[^}]*\}/g, ' ').toUpperCase().match(/[A-Z_][A-Z0-9_]*|[^\sA-Z_]/g) || [];
    let i = T.findIndex((x, k) => k > 1 && (x === 'VAR' || x === 'STRUCT'));
    if (i < 0) return [];
    const list = (deep) => { // après VAR ou STRUCT, jusqu'à END_VAR ou END_STRUCT
      const f = [];
      while (i < T.length && !/^(END_VAR|END_STRUCT|BEGIN|END_TYPE|END_DATA_BLOCK)$/.test(T[i]) && f.length < 4000) {
        const names = [];
        while (i < T.length && T[i] !== ':' && T[i] !== ';' && !/^END_/.test(T[i])) { if (/^[A-Z_]/.test(T[i])) names.push(T[i]); i++; }
        if (T[i] !== ':') { if (T[i] === ';') i++; continue; }
        i++; while (T[i] === '"') i++;
        const t = T[i++] || ''; let sub = null;
        if (t === 'STRUCT') { if (deep > 8) return f; sub = list(deep + 1); if (T[i] === 'END_STRUCT') i++; }
        while (i < T.length && T[i] !== ';' && !/^END_/.test(T[i])) i++;
        if (T[i] === ';') i++;
        names.forEach((n) => f.push(sub ? { n, t, v: '', c: '', f: sub } : { n, t, v: '', c: '' }));
      }
      return f;
    };
    i++; return list(0);
  }
  // Une définition, de son mot-clé à son END_... : { kind: 'types' | 'dbs', d }
  function atDataParse(W, i, e, text) {
    const type = W[i].w === 'TYPE', d = { name: W[i + 1].w, f: [], of: '', raw: '' };
    const all = text.slice(W[i].s, W[e].e), keep = () => { d.raw = all; d.f = atRawFields(all); d.of = ''; return { kind: type ? 'types' : 'dbs', d }; };
    if (/\(\*/.test(all)) return keep();
    const inner = W.slice(i + 2, e), find = (w) => inner.find((x) => x.w === w);
    const beg = find('BEGIN'), tail = beg ? text.slice(beg.e, W[e].s) : '';
    if (tail.trim()) return keep();
    const open = type ? find('STRUCT') : find('VAR') || find('STRUCT');
    const head = text.slice(W[i + 1].e, open ? open.s : beg ? beg.s : W[e].s).replace(/^"/, '').replace(/\{[^}]*\}/g, ' ').replace(/\bVERSION\s*:\s*[0-9.]+/gi, ' ').replace(/\bNON_RETAIN\b/gi, ' ').trim();
    if (!open) {
      const m = /^"?([A-Za-z_][A-Za-z0-9_]*)"?\s*;?$/.exec(head);
      if (type || !m) return keep();
      d.of = m[1].toUpperCase(); return { kind: 'dbs', d };
    }
    const close = [...inner].reverse().find((x) => x.w === (open.w === 'VAR' ? 'END_VAR' : 'END_STRUCT'));
    if (!close || (head && head !== ':') || !/^\s*;?\s*$/.test(text.slice(close.e, beg ? beg.s : W[e].s))) return keep();
    const f = atFieldLines(text.slice(open.e, close.s));
    if (!f) return keep();
    d.f = f; return { kind: type ? 'types' : 'dbs', d };
  }
  // Écrit les types puis les blocs de données ; map : où chacun se trouve dans le texte
  function atDataBuild(proj, L, map) {
    const line = (d) => '  ' + d.n + ' : ' + d.t + (d.v ? ' := ' + d.v : '') + ';' + (d.c ? ' // ' + d.c : '');
    map.data = [];
    [['types', 'TYPE'], ['dbs', 'DATA_BLOCK']].forEach(([kind, kw]) => proj[kind].forEach((d, i) => {
      if (L.length) L.push('');
      const l0 = L.length + 1;
      if (d.raw) d.raw.split('\n').forEach((l) => L.push(l));
      else if (d.of) L.push(kw + ' ' + d.name + ' ' + d.of, 'BEGIN', 'END_DATA_BLOCK');
      else {
        L.push(kw + ' ' + d.name, kind === 'types' ? 'STRUCT' : 'VAR');
        d.f.forEach((x) => L.push(line(x)));
        if (kind === 'types') L.push('END_STRUCT;', 'END_TYPE'); else L.push('END_VAR', 'BEGIN', 'END_DATA_BLOCK');
      }
      map.data.push({ kind, i, l0, l1: L.length });
    }));
  }
  // Champs d'un type, à plat : [[« M.VITESSE », 'INT', champ]] ; deep : profondeur déjà descendue.
  // Des types qui s'emboîtent se multiplient vite (40 champs sur 8 niveaux...) : la visite s'arrête à 4000 champs, comme
  // le cœur à 4000 variables, et à 12000 pas. Le cœur, lui, refuse un tel programme et le dit.
  function atFlat(proj, f, pre, deep) {
    const out3 = []; let steps = 0;
    const go = (list, p, k) => { for (const d of list) {
      if (out3.length >= 4000 || ++steps > 12000) return;
      const n = p + d.n, ty = proj.types.find((x) => x.name === d.t), sub = d.f || (ty && ty.f);
      if (sub && k < 8) go(sub, n + '.', k + 1); else out3.push([n, d.t, d]);
    } };
    go(f, pre, deep); return out3;
  }
  // Toutes les données structurées que le programme peut nommer : blocs de données et variables d'un type structuré
  function atPaths(proj) {
    const of = (t, pre) => { const ty = proj.types.find((x) => x.name === t); if (ty) return atFlat(proj, ty.f, pre, 1); const fb = proj.blocks.find((b) => b.kind === 'FB' && b.name === t); return fb ? atFlat(proj, fb.iface.filter((v) => v.s === 'OUT' || v.s === 'IN'), pre, 1) : []; };
    return proj.dbs.reduce((a, d) => a.concat(d.of ? of(d.of, d.name + '.') : atFlat(proj, d.f, d.name + '.', 0)), [])
      .concat(proj.tags.reduce((a, g) => a.concat(proj.types.some((x) => x.name === g.t) ? of(g.t, g.n + '.') : []), []));
  }
  // Champs des paramètres et variables structurés du bloc ouvert : #M.VITESSE
  const atLocalPaths = (proj, b) => (b ? b.iface : []).reduce((a, v) => { const ty = proj.types.find((x) => x.name === v.t); return ty ? a.concat(atFlat(proj, ty.f, v.n + '.', 1).map((x) => [x[0], x[1], v])) : a; }, []);
  // Types connus d'un bloc, pour convertir son SCL en schéma : nom complet → type
  function atTypesFor(proj, b) {
    const types = {};
    IO.forEach((d) => { types[d.name] = d.int ? 'INT' : 'BOOL'; });
    proj.tags.forEach((d) => { types[d.n] = d.t; });
    proj.dbs.forEach((d) => { if (d.of) types[d.name] = d.of; });
    atPaths(proj).forEach(([n, t]) => { types[n] = t; });
    atLocalPaths(proj, b).forEach(([n, t]) => { types[n] = t; });
    b.iface.forEach((d) => { types[d.n] = d.t; });
    return types;
  }
  // ---------- Renommer un champ : partout où il est écrit ----------
  // Chaque [chemin, nouveau dernier nom], par exemple ['DB_LIGNE.VIT', 'VITESSE'] ; b : seulement dans ce bloc
  function atRenamePaths(proj, pairs, only) {
    const R = pairs.map(([a, nn]) => { const s = a.split('.'), last = s.pop(); return [new RegExp('(^|[^A-Za-z0-9_.])([#"]?' + s[0] + '"?\\.' + s.slice(1).map((x) => x + '\\.').join('') + ')' + last + '(?![A-Za-z0-9_])', 'gi'), nn]; });
    const rn = (t) => R.reduce((x, [re, nn]) => String(x).replace(re, (m, p1, p2) => p1 + p2 + nn), t);
    const walk = (list) => list.forEach((e) => { if (e.k === 'par') e.br.forEach(walk); else ['v', 'a', 'b'].forEach((k) => { if (e[k]) e[k] = rn(e[k]); }); });
    // valeurs de départ écrites après BEGIN dans un bloc de données gardé en texte : chemins depuis le bloc
    if (!only) proj.dbs.forEach((d) => { const p = pairs.filter(([a]) => d.raw && a.indexOf(d.name + '.') === 0), k = d.raw.search(/\bBEGIN\b/i); if (!p.length || k < 0) return; d.raw = d.raw.slice(0, k) + p.reduce((t, [a, nn]) => { const s = a.split('.').slice(1), last = s.pop(); return s.length ? t.replace(new RegExp('(^|[^A-Za-z0-9_.])(' + s.join('\\.') + '\\.)' + last + '(?![A-Za-z0-9_])', 'gi'), (m, p1, p2) => p1 + p2 + nn) : t; }, d.raw.slice(k)); });
    proj.blocks.forEach((b) => {
      if (only && b !== only) return;
      if (b.lang === 'SCL') b.body = rn(b.body || '');
      b.nets.forEach((nt) => { walk(nt.s); nt.o.forEach((o) => { ['v', 'i', 'q'].forEach((k) => { if (o[k]) o[k] = rn(o[k]); }); Object.keys(o.p || {}).forEach((k) => { o.p[k] = rn(o.p[k]); }); }); });
    });
  }
  // Où se trouve une structure de ce type ? Chemins globaux, et variables locales de chaque bloc
  function atWhereType(proj, name) {
    const glob = []; let steps = 0; // même garde que atFlat
    const dig = (f, pre, deep) => f.forEach((d) => { if (++steps > 20000) return; const ty = d.f ? d : proj.types.find((x) => x.name === d.t); if (!ty || deep > 8) return; if (!d.f && d.t === name) glob.push(pre + d.n); dig(ty.f, pre + d.n + '.', deep + 1); });
    proj.dbs.forEach((d) => { if (d.of === name) glob.push(d.name); if (d.of) dig([{ n: d.name, t: d.of }], '', 0); else dig(d.f, d.name + '.', 0); });
    dig(proj.tags, '', 0);
    const loc = proj.blocks.map((b) => { const l = [], keep = glob.length; dig(b.iface, '', 0); l.push(...glob.splice(keep)); return [b, l]; });
    // données d'une instance de FB lues de l'extérieur : INST.X.CHAMP
    proj.tags.concat(proj.dbs.filter((d) => d.of).map((d) => ({ n: d.name, t: d.of }))).forEach((g) => { const k = loc.find(([b]) => b.kind === 'FB' && b.name === g.t); if (k) k[1].forEach((p) => glob.push(g.n + '.' + p)); });
    return { glob: [...new Set(glob)], loc };
  }
  // L'écran opérateur suit les noms changés ici, au moment du chargement (hmiNote, atHmiFollow)
  function atDataRename(kind, d, x, v) {
    const old = x.n; atSnap(); x.n = v;
    if (kind === 'dbs') { const p = d.name + '.' + old; atRenamePaths(atProj, [[p, v]]); hmiNote([[p, d.name + '.' + v]]); }
    else {
      const w = atWhereType(atProj, d.name);
      if (w.glob.length) { atRenamePaths(atProj, w.glob.map((p) => [p + '.' + old, v])); hmiNote(w.glob.map((p) => [p + '.' + old, p + '.' + v])); }
      w.loc.forEach(([b, l]) => { if (l.length) atRenamePaths(atProj, l.map((p) => [p + '.' + old, v]), b); });
    }
    atCommit(); atRender(true);
  }

  // ---------- Les vues « bloc de données » et « type de données » ----------
  let atData = 0; // numéro du DB ou du type ouvert (atView : 'dbs' ou 'types')
  const atDataTaken = (v, self) => IO.some((d) => d.name === v) || atProj.tags.some((d) => d.n === v) || atProj.blocks.some((b) => b.name === v) || atProj.types.concat(atProj.dbs).some((d) => d !== self && d.name === v);
  function atDataTree(T) {
    const list = (kind, title, ico, addTxt) => {
      T.appendChild(mk('div', 'at-th', title));
      atProj[kind].forEach((d, k) => {
        const it = mk('button', 'tb' + (k % 2 ? ' alt' : '') + (atView === kind && k === atData ? ' cur' : '')); it.dataset.d = kind + ':' + k;
        it.appendChild(mk('span', 'ico ' + (kind === 'dbs' ? 'db' : 'udt'), ico)); it.appendChild(mk('span', 'nm', d.name + (kind === 'dbs' ? ' [DB' + (k + 1) + ']' : '')));
        if (d.of || d.raw) it.appendChild(mk('span', 'sub', d.of || 'texte')); else it.title = d.f.map((x) => x.n).join(', ').slice(0, 200);
        it.addEventListener('click', () => { atView = kind; atData = k; atSel = null; atRender(true); }); T.appendChild(it);
      });
      const add = mk('button', 'tb add', addTxt); add.dataset.add = kind;
      add.addEventListener('click', () => {
        if (atProj[kind].length >= AT_DATA_MAX) { atInfo('Pas plus de ' + AT_DATA_MAX + ' dans un programme.', 'err'); return; }
        atSnap(); const pre = kind === 'dbs' ? 'DB_' : 'TYPE_'; let n = 1; while (atDataTaken(pre + n)) n++;
        atProj[kind].push({ name: pre + n, f: [{ n: 'CHAMP1', t: 'BOOL', v: '', c: '' }], of: '', raw: '' });
        atView = kind; atData = atProj[kind].length - 1; atCommit(); atRender(true);
      });
      T.appendChild(add);
    };
    list('dbs', 'Blocs de données', 'DB', '＋ Ajouter un bloc de données');
    list('types', 'Types de données', '{ }', '＋ Ajouter un type de données');
  }
  // Réglage de la valeur de départ d'une donnée x : { t, v } ; un BOOL change d'un toucher, un nombre ou une durée se tape
  function atStartEd(x) {
    const simple = AT_SIMPLE.indexOf(x.t) >= 0; let vi;
    if (x.t === 'BOOL') { const on = atLit('BOOL', x.v) === 'TRUE'; vi = mk('button', 'mono at-bool', on ? 'TRUE' : 'FALSE'); vi.setAttribute('aria-label', 'Valeur de départ de ' + x.n + ' : ' + vi.textContent + ', toucher pour changer'); vi.title = 'Valeur de départ'; vi.addEventListener('click', () => { atSnap(); x.v = on ? '' : 'TRUE'; atCommit(); atRender(true); }); }
    else {
      vi = mk('input', 'mono'); vi.value = x.v || ''; vi.maxLength = 20; vi.disabled = !simple && !x.v; vi.placeholder = simple ? (x.t === 'TIME' ? 'T#0MS' : '0') : '—'; vi.title = 'Valeur de départ'; vi.setAttribute('aria-label', 'Valeur de départ de ' + x.n);
      vi.addEventListener('change', () => { const v = atLit(x.t, vi.value); if (v == null) { atInfo('« ' + vi.value + ' » ne convient pas à un ' + x.t + (x.t === 'TIME' ? ' : écrivez une durée, exemple T#2S.' : x.t === 'INT' ? ' : un nombre de -32768 à 32767 (plus grand : prenez un DINT).' : ' : un nombre entier.'), 'err'); vi.value = x.v || ''; return; } if (v === (x.v || '')) return; atSnap(); x.v = v; atCommit(); atRender(true); });
    }
    const dv = mk('label', 'at-dv'); dv.append(mk('span', 'sub', 'Départ'), vi); return dv; // le mot ne s'affiche que sur téléphone, où il n'y a pas d'en-têtes
  }
  let atDataCells = []; // cellules « valeur actuelle » : [élément, nom complet]
  function atDataRender(H, B) {
    const kind = atView, d = atProj[kind][atData], db = kind === 'dbs'; atDataCells = [];
    const row = mk('div', 'at-bhead');
    row.appendChild(mk('h2', null, d.name + (db ? ' [DB' + (atData + 1) + ']' : '')));
    row.appendChild(mk('span', 'sub', db ? (d.of ? 'Bloc de données de type ' + d.of + '.' : 'Bloc de données : des valeurs rangées ensemble, que tous les blocs lisent et écrivent. On écrit ' + d.name + '.' + (d.f[0] ? d.f[0].n : 'CHAMP') + '.')
      : 'Type de données : un modèle de structure, que l\'on donne comme type à une variable ou à un champ (un moteur, un vérin...).'));
    const tools = mk('div', 'row'), nm = mk('input', 'mono'); nm.value = d.name; nm.maxLength = 24; nm.setAttribute('aria-label', db ? 'Nom du bloc de données' : 'Nom du type');
    nm.disabled = !!d.raw;
    nm.addEventListener('change', () => { const v = nm.value.trim().toUpperCase(), old = d.name; if (v === old) return; if (!atOkName(v) || atDataTaken(v, d)) { atInfo('« ' + v + ' » : nom invalide ou déjà pris (lettres, chiffres et _, 24 caractères au plus).', 'err'); nm.value = old; return; } const k = atData, vw = atView; if (!atRenameAll([[old, v]])) { nm.value = old; return; } atView = vw; atData = k; atRender(true); });
    const ln = mk('label', 'atf'); ln.append(mk('span', 'sub', 'Nom'), nm); tools.appendChild(ln);
    const del = mk('button', 'danger', 'Supprimer');
    twoStep(del, 'Supprimer', 'Confirmer la suppression', () => { atSnap(); atProj[kind].splice(atData, 1); atView = 'block'; atCommit(); atInfo(d.name + ' supprimé : les endroits du programme qui s\'en servent sont signalés en erreur.', 'sub'); atRender(true); });
    tools.appendChild(del); row.appendChild(tools);
    const eb = mk('div', 'at-errbar'); eb.id = 'atErrBar'; eb.setAttribute('role', 'status'); eb.addEventListener('click', () => { if (atErr && atErr.where) atGo(atErr.where); }); row.appendChild(eb);
    H.appendChild(row);
    if (d.raw) {
      B.appendChild(mk('p', 'sub', 'Cette définition contient une écriture que le tableau ne montre pas (structure écrite sur place, valeurs après BEGIN, commentaire seul...). Elle se modifie ici en texte.'));
      const ta = mk('textarea', 'mono at-raw'); ta.value = d.raw; ta.rows = Math.min(24, d.raw.split('\n').length + 1); ta.spellcheck = false; ta.setAttribute('aria-label', 'Texte de ' + d.name);
      ta.addEventListener('change', () => {
        const W = atWords(ta.value), end = kind === 'types' ? 'END_TYPE' : 'END_DATA_BLOCK', e = W.findIndex((x) => x.w === end);
        if (!W.length || !atIsDef(W, 0, ta.value) || (W[0].w === 'TYPE') !== (kind === 'types') || e !== W.length - 1) { atInfo('Le texte doit commencer par ' + (kind === 'types' ? 'TYPE' : 'DATA_BLOCK') + ' et finir par ' + end + '.', 'err'); return; }
        atSnap(); atProj[kind][atData] = atDataParse(W, 0, e, ta.value).d; atCommit(); atRender(true);
      });
      B.appendChild(ta); return;
    }
    const tbl = mk('div', 'at-table'), hd = mk('div', 'at-sec'); hd.appendChild(mk('strong', null, d.of ? 'Contenu' : 'Champs'));
    if (!d.of) {
      const add = mk('button', 'mini', '＋'); add.title = 'Ajouter un champ'; add.setAttribute('aria-label', 'Ajouter un champ');
      add.addEventListener('click', () => { atSnap(); let k = d.f.length + 1; while (d.f.some((x) => x.n === 'CHAMP' + k)) k++; const last = d.f[d.f.length - 1]; d.f.push({ n: 'CHAMP' + k, t: last ? last.t : 'BOOL', v: '', c: '' }); atCommit(); atRender(true); });
      hd.appendChild(add);
    }
    tbl.appendChild(hd);
    const cols = mk('div', 'at-row dat at-cols'); ['Nom', 'Type', 'Valeur de départ', db ? 'Valeur actuelle' : '', 'Commentaire', ''].forEach((t) => cols.appendChild(mk('span', 'sub', t))); tbl.appendChild(cols);
    const now = (path) => { const s = mk('span', 'mono at-now', ''); if (db) atDataCells.push([s, path]); return s; };
    let z = 0; const zebra = () => (z++ % 2 ? ' alt' : '');
    let rows = 0;
    const inner = (list, pre, deep) => list.forEach((x) => { // champs d'une structure : on les lit ici, ils se modifient dans leur type
      if (++rows > 300) { if (rows === 301) tbl.appendChild(mk('p', 'sub', 'La suite n\'est pas affichée (plus de 300 champs).')); return; }
      const r = mk('div', 'at-row dat ro' + zebra()), ty = x.f ? x : atProj.types.find((q) => q.name === x.t), n = mk('span', 'mono', x.n); n.style.paddingLeft = (12 * deep) + 'px';
      r.append(n, mk('span', 'sub', x.t), mk('span', 'mono sub', ty ? '' : x.v || (x.t === 'BOOL' ? 'FALSE' : AT_SIMPLE.indexOf(x.t) >= 0 ? '0' : '')), ty ? mk('span') : now(pre + x.n), mk('span', 'sub', x.c || ''), mk('span')); tbl.appendChild(r);
      if (ty && deep < 6) inner(ty.f, pre + x.n + '.', deep + 1);
    });
    if (d.of) { const ty = atProj.types.find((q) => q.name === d.of), fb = atProj.blocks.find((b) => b.kind === 'FB' && b.name === d.of); inner(ty ? ty.f : fb ? fb.iface.filter((v) => v.s !== 'TEMP' && v.s !== 'INOUT') : [], d.name + '.', 0); }
    const names = atProj.types.map((x) => x.name).filter((n) => db || n !== d.name);
    d.f.forEach((x, j) => {
      const r = mk('div', 'at-row dat' + zebra());
      const ni = mk('input', 'mono'); ni.value = x.n; ni.maxLength = 24; ni.setAttribute('aria-label', 'Nom du champ');
      ni.addEventListener('change', () => { const v = ni.value.trim().toUpperCase(); if (v === x.n) return; if (!atOkName(v) || d.f.some((q) => q.n === v)) { atInfo('« ' + v + ' » : nom invalide ou déjà pris dans ' + d.name + '.', 'err'); ni.value = x.n; return; } atDataRename(kind, d, x, v); });
      const ty = mk('select'); ty.setAttribute('aria-label', 'Type de ' + x.n);
      AT_BASE.concat(names).forEach((t) => { const o = mk('option', null, t); o.value = t; ty.appendChild(o); });
      if (![...ty.options].some((o) => o.value === x.t)) { const o = mk('option', null, x.t); o.value = x.t; ty.appendChild(o); }
      ty.value = x.t; ty.addEventListener('change', () => { atSnap(); x.t = ty.value; if (!atLit(x.t, x.v)) x.v = ''; atCommit(); atRender(true); });
      const vi = atStartEd(x);
      const cm = mk('input'); cm.value = x.c || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire de ' + x.n);
      cm.addEventListener('change', () => { atSnap(); x.c = atTxt(cm.value, 80).replace(/@/g, ''); atCommit(); });
      const rm = mk('button', 'mini danger', '✕'); rm.title = 'Supprimer ' + x.n; rm.setAttribute('aria-label', 'Supprimer ' + x.n); rm.disabled = d.f.length < 2;
      rm.addEventListener('click', () => { atSnap(); d.f.splice(j, 1); atCommit(); atRender(true); });
      const sub = atProj.types.find((q) => q.name === x.t);
      r.append(ni, ty, vi, sub || !db ? mk('span') : now(d.name + '.' + x.n), cm, rm); tbl.appendChild(r);
      if (sub) inner(sub.f, d.name + '.' + x.n + '.', 1);
    });
    B.appendChild(tbl); atDataLive();
  }
  // Valeurs en direct du programme chargé (rien si le DB n'est pas encore chargé)
  function atDataLive() {
    if (!atOpen || atView !== 'dbs' || !atDataCells.length) return;
    const V = watchValues(state());
    atDataCells.forEach(([el, n]) => { const x = V[n], t = !x ? '—' : x.b ? (x.v ? 'TRUE' : 'FALSE') : String(x.v); if (el.textContent !== t) el.textContent = t; el.classList.toggle('on', !!(x && x.b && x.v)); });
  }
