  // ---------- Éditeurs ladder et GRAFCET ----------
  // Les deux éditeurs produisent du texte de programme, que le cœur vérifie comme n'importe quel autre.
  const REF_RE = /^[A-Z_][A-Z0-9_]{0,23}(\.(Q|%X([0-9]|[12][0-9]|3[01])))?$/;
  const NAME_RE = /^[A-Z_][A-Z0-9_]{0,23}$/;
  // Opérande d'une comparaison : un nombre, ou une variable (mot, .ET, .CV)
  const OPD_RE = /^(-?[0-9]{1,5}|[A-Z_][A-Z0-9_]{0,23}(\.(ET|CV))?)$/;
  const CMP_OPS = ['=', '<>', '<', '>', '<=', '>='];
  const BLOCKS = ['TON', 'TOF', 'CTU', 'CTD'];
  const COND_RE = /^[A-Za-z0-9_ .%()<>=+\-*\/#]{0,120}$/;
  // Parenthèses bien fermées : sinon « B1) OR (B2 » sortirait de la parenthèse où le programme range la condition
  const okParens = (c) => { let d = 0; for (const ch of c) { if (ch === '(') d++; else if (ch === ')' && --d < 0) return false; } return d === 0; };
  const okCond = (c) => typeof c === 'string' && COND_RE.test(c) && c.indexOf('//') < 0 && c.indexOf('(*') < 0 && okParens(c);
  const okMs = (v) => Number.isInteger(v) && v >= 0 && v <= 3600000;
  const boolIO = (input) => IO.filter((d) => !d.int && d.input === input).map((d) => d.name);
  function fillList(id, names) { const dl = $(id); dl.textContent = ''; names.forEach((n) => { const o = mk('option'); o.value = n; dl.appendChild(o); }); }
  function nameField(value, listId, label, re, onChange) {
    const inp = mk('input', 'mono nm'); inp.type = 'text'; inp.value = value || ''; inp.maxLength = 30; inp.setAttribute('list', listId);
    inp.setAttribute('aria-label', label); inp.autocapitalize = 'characters'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.placeholder = 'nom';
    const check = () => { inp.value = inp.value.trim().toUpperCase(); const ok = re.test(inp.value); inp.classList.toggle('bad', !ok); if (ok) onChange(inp.value); else onChange(''); };
    inp.addEventListener('change', check); inp.classList.toggle('bad', !re.test(inp.value));
    return inp;
  }
  function msField(value, label, onChange) {
    const inp = mk('input', 'mono ms'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 7; inp.value = String(value || 0); inp.setAttribute('aria-label', label);
    inp.addEventListener('change', () => { const v = parseInt(inp.value, 10); const ok = okMs(v); inp.value = String(ok ? v : 0); onChange(ok ? v : 0); });
    return inp;
  }
  const iconBtn = (text, label, fn) => { const b = mk('button', 'ic', text); b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  // Remplace le programme par un texte généré, puis le charge dans l'automate.
  function applyGenerated(text, msgEl, what) {
    src.value = text;
    const [ok, msg] = compile(true);
    msgEl.textContent = ok ? what + ' appliqué au programme. ' + msg : 'Le programme généré est refusé : ' + msg;
    msgEl.className = ok ? 'okmsg' : 'err';
    return ok;
  }

  // --- Ladder : une liste de réseaux. Chaque réseau = des branches en parallèle (OU) de contacts en série (ET), puis une bobine.
  const COILS = [['=', 'Bobine ( )'], ['S', 'Mise à 1 (S)'], ['R', 'Mise à 0 (R)'], ['TON', 'Temporisation (TON)'], ['TOF', 'Temporisation à la retombée (TOF)'], ['CTU', 'Compteur (CTU)'], ['CTD', 'Décompteur (CTD)']];
  let lad = { rungs: [] }, ladGen = null;
  // Nom libre d'un réseau : une seule ligne, 60 caractères, sans caractère de commande (il finit en commentaire dans le programme).
  const okTitle = (t) => (typeof t === 'string' ? t.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60) : '');
  // Un réseau : des lignes en parallèle (br), chacune une suite d'éléments en série.
  // Un élément est un contact { n, neg } ou un groupe { par: [[contacts], [contacts], ...] } :
  // des contacts en parallèle au milieu d'une ligne, par exemple A ET (B OU C) ET D.
  const isGrp = (x) => !!x && Array.isArray(x.par);
  function ladEach(row, fn) { row.forEach((x) => { if (isGrp(x)) x.par.forEach((b) => b.forEach(fn)); else fn(x); }); }
  const cleanCt = (c) => {
    const o = { n: c && typeof c.n === 'string' && REF_RE.test(c.n) ? c.n : '', neg: !!(c && c.neg) };
    if (c && (c.e === 'P' || c.e === 'N')) { o.e = c.e; o.neg = false; }
    if (c && c.cmp && typeof c.cmp === 'object') {
      const ok = (v) => (typeof v === 'string' && OPD_RE.test(v) ? v : '');
      o.cmp = { a: ok(c.cmp.a), op: CMP_OPS.indexOf(c.cmp.op) >= 0 ? c.cmp.op : '>', b: ok(c.cmp.b) }; o.n = ''; o.neg = false; delete o.e;
    }
    return o;
  };
  // Range un réseau : groupes vides retirés, groupe d'une seule branche remis à plat, lignes vides retirées.
  function ladNorm(g) {
    g.br = g.br.map((row) => {
      const out = [];
      row.forEach((x) => {
        if (!x) return;
        if (!isGrp(x)) { out.push(x); return; }
        x.par = x.par.map((b) => b.filter(Boolean)).filter((b) => b.length);
        if (x.par.length === 1) out.push(...x.par[0]); else if (x.par.length) out.push(x);
      });
      return out;
    });
    const full = g.br.filter((r) => r.length);
    g.br = full.length ? full : [[]];
    return g;
  }
  function cleanLad(o) { // tout ce qui vient du stockage est revérifié
    const r = { rungs: [] };
    if (!o || !Array.isArray(o.rungs)) return r;
    o.rungs.slice(0, 40).forEach((g) => {
      if (!g || !Array.isArray(g.br) || !g.coil) return;
      const br = g.br.slice(0, 6).map((b) => (Array.isArray(b) ? b.slice(0, 8) : []).map((x) => (isGrp(x)
        ? { par: x.par.slice(0, 4).map((pb) => (Array.isArray(pb) ? pb.slice(0, 8) : []).filter((c) => !isGrp(c)).map(cleanCt)) }
        : cleanCt(x))));
      const t = COILS.some((c) => c[0] === g.coil.t) ? g.coil.t : '=';
      const pv = Number.isInteger(g.coil.pv) && g.coil.pv >= -32768 && g.coil.pv <= 32767 ? g.coil.pv : 5;
      const rr = typeof g.coil.r === 'string' && NAME_RE.test(g.coil.r) ? g.coil.r : '';
      r.rungs.push(ladNorm({ t: okTitle(g.t), br: br.length ? br : [[]], coil: { t, n: typeof g.coil.n === 'string' && NAME_RE.test(g.coil.n) ? g.coil.n : '', ms: okMs(g.coil.ms) ? g.coil.ms : 1000, pv, r: rr } }));
    });
    return r;
  }
  const pb_multi = (t) => / AND /.test(t);
  const saveLad = () => store.set(K_LAD, JSON.stringify(lad));
  function ladToScl() {
    const io = new Set(IO.map((d) => d.name)), ioInt = new Set(IO.filter((d) => d.int).map((d) => d.name));
    const blocks = new Map(), mems = new Set(), ints = new Set(), edges = [];
    lad.rungs.forEach((g) => { if (BLOCKS.indexOf(g.coil.t) >= 0 && g.coil.n) blocks.set(g.coil.n, g.coil.t); });
    const isNum = (v) => /^-?[0-9]+$/.test(v);
    const useBool = (n) => { const base = n.split('.')[0]; if (!io.has(base) && !blocks.has(base)) mems.add(base); };
    const useInt = (v) => { if (isNum(v)) return; const base = v.split('.')[0]; if (!io.has(base) && !blocks.has(base)) ints.add(base); };
    const lines = [];
    for (let k = 0; k < lad.rungs.length; k++) {
      const g = lad.rungs[k], where = 'Réseau ' + (k + 1) + ' : ';
      if (!g.coil.n) return { err: where + 'la bobine n\'a pas de nom valide.' };
      const terms = [], pre = [];
      for (const b of g.br) {
        if (!b.length) continue;
        let bad = '';
        ladEach(b, (c) => {
          if (c.cmp) { if (!c.cmp.a || !c.cmp.b) bad = 'une comparaison n\'est pas complète.'; else { useInt(c.cmp.a); useInt(c.cmp.b); } }
          else if (!c.n) bad = 'un contact n\'a pas de nom valide.';
          else useBool(c.n);
        });
        if (bad) return { err: where + bad };
        const ct = (c) => {
          if (c.cmp) return '(' + c.cmp.a + ' ' + c.cmp.op + ' ' + c.cmp.b + ')';
          if (c.e) { // front montant ou descendant : un bloc R_TRIG ou F_TRIG caché, appelé juste avant le réseau
            const id = (c.e === 'P' ? 'FRONT_M' : 'FRONT_D') + (edges.length + 1);
            edges.push([id, c.e === 'P' ? 'R_TRIG' : 'F_TRIG']); pre.push(id + '(CLK := ' + c.n + ');');
            return id + '.Q';
          }
          return (c.neg ? 'NOT ' : '') + c.n;
        };
        terms.push(b.map((x) => (isGrp(x) ? '(' + x.par.map((pb) => pb.map(ct).join(' AND ')).map((t) => (x.par.length > 1 && pb_multi(t) ? '(' + t + ')' : t)).join(' OR ') + ')' : ct(x))).join(' AND '));
      }
      const e = !terms.length ? 'TRUE' : terms.length === 1 ? terms[0] : terms.map((t) => '(' + t + ')').join(' OR ');
      const c = g.coil;
      if (BLOCKS.indexOf(c.t) < 0 && !io.has(c.n)) mems.add(c.n);
      if ((c.t === 'CTU' || c.t === 'CTD') && c.r) useBool(c.r);
      lines.push('// Réseau ' + (k + 1) + (okTitle(g.t) ? ' : ' + okTitle(g.t) : ''));
      lines.push(...pre);
      if (c.t === '=') lines.push(c.n + ' := ' + e + ';');
      else if (c.t === 'S') lines.push('IF ' + e + ' THEN ' + c.n + ' := TRUE; END_IF;');
      else if (c.t === 'R') lines.push('IF ' + e + ' THEN ' + c.n + ' := FALSE; END_IF;');
      else if (c.t === 'CTU') lines.push(c.n + '(CU := ' + e + (c.r ? ', R := ' + c.r : '') + ', PV := ' + c.pv + ');');
      else if (c.t === 'CTD') lines.push(c.n + '(CD := ' + e + (c.r ? ', LD := ' + c.r : '') + ', PV := ' + c.pv + ');');
      else lines.push(c.n + '(IN := ' + e + ', PT := T#' + c.ms + 'ms);');
    }
    const head = ["// Programme généré par l'éditeur ladder de Learn I/O.", "// Modifiez-le dans l'onglet Ladder : une nouvelle application remplace ce texte."];
    const decl = [];
    blocks.forEach((t, n) => { mems.delete(n); ints.delete(n); });
    ints.forEach((n) => { if (ioInt.has(n)) ints.delete(n); mems.delete(n); });
    if (mems.size) decl.push('  ' + Array.from(mems).join(', ') + ' : BOOL;');
    if (ints.size) decl.push('  ' + Array.from(ints).join(', ') + ' : INT;');
    for (const t of BLOCKS) { const l = Array.from(blocks).filter((x) => x[1] === t).map((x) => x[0]); if (l.length) decl.push('  ' + l.join(', ') + ' : ' + t + ';'); }
    for (const t of ['R_TRIG', 'F_TRIG']) { const l = edges.filter((x) => x[1] === t).map((x) => x[0]); if (l.length) decl.push('  ' + l.join(', ') + ' : ' + t + ';'); }
    if (decl.length) head.push('VAR', ...decl, 'END_VAR');
    return { text: head.concat('', lines).join('\n') + '\n' };
  }
