  // ---------- Atelier de programmation (façon TIA Portal) : le projet ----------
  // Le programme reste UN texte source (comme une « source externe » TIA) : table des variables API (VAR globales),
  // blocs FUNCTION (FC), FUNCTION_BLOCK (FB) et ORGANIZATION_BLOCK (OB, le programme cyclique « Main »).
  // L'atelier découpe ce texte en blocs pour l'afficher, puis le réécrit à chaque modification.
  // Un bloc LAD ou FBD garde ses réseaux dans une ligne « // @reseaux {...} » au début de son corps ; le SCL qui suit
  // est produit à partir des réseaux. Tout ce qui est relu (texte, réseaux) est revérifié et borné.
  const AT_SECS = [['IN', 'VAR_INPUT', 'Input'], ['OUT', 'VAR_OUTPUT', 'Output'], ['INOUT', 'VAR_IN_OUT', 'InOut'], ['STAT', 'VAR', 'Static'], ['TEMP', 'VAR_TEMP', 'Temp']];
  const AT_BASE = ['BOOL', 'INT', 'DINT', 'TIME', 'TON', 'TOF', 'TP', 'R_TRIG', 'F_TRIG', 'CTU', 'CTD'];
  const AT_SIMPLE = ['BOOL', 'INT', 'DINT', 'TIME'];
  const AT_KW = new Set(['IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'VAR', 'END_VAR', 'TRUE', 'FALSE', 'AND', 'OR', 'XOR', 'NOT', 'MOD', 'BOOL', 'INT', 'TON', 'R_TRIG', 'TOF', 'F_TRIG', 'CTU', 'CTD', 'TP', 'DINT', 'TIME',
    'FUNCTION', 'FUNCTION_BLOCK', 'ORGANIZATION_BLOCK', 'END_FUNCTION', 'END_FUNCTION_BLOCK', 'END_ORGANIZATION_BLOCK', 'VAR_INPUT', 'VAR_OUTPUT', 'VAR_IN_OUT', 'VAR_TEMP', 'BEGIN', 'VOID']);
  const AT_NAME = /^[A-Z_][A-Z0-9_]{0,23}$/;
  const atOkName = (n) => AT_NAME.test(n) && !AT_KW.has(n);
  const atTxt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const AT_END = { FUNCTION: 'END_FUNCTION', FUNCTION_BLOCK: 'END_FUNCTION_BLOCK', ORGANIZATION_BLOCK: 'END_ORGANIZATION_BLOCK' };
  const AT_KIND = { FUNCTION: 'FC', FUNCTION_BLOCK: 'FB', ORGANIZATION_BLOCK: 'OB' };

  // Mots du texte (hors commentaires), avec leur position : de quoi repérer les blocs et les sections.
  function atWords(text) {
    const out2 = []; let i = 0, line = 1; const n = text.length;
    while (i < n) {
      const ch = text[i];
      if (ch === '\n') { line++; i++; continue; }
      if (ch === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      if (ch === '(' && text[i + 1] === '*') { i += 2; while (i < n && !(text[i] === '*' && text[i + 1] === ')')) { if (text[i] === '\n') line++; i++; } i += 2; continue; }
      if (/[A-Za-z_]/.test(ch) && !(i > 0 && /[A-Za-z0-9_#]/.test(text[i - 1]))) {
        const s = i; while (i < n && /[A-Za-z0-9_]/.test(text[i])) i++;
        out2.push({ w: text.slice(s, i).toUpperCase(), s, e: i, line });
        continue;
      }
      i++;
    }
    return out2;
  }
  // Déclarations d'une section : « a, b : TYPE; // commentaire » (plusieurs par ligne possibles).
  function atDecls(text) {
    const res = [];
    text.split('\n').forEach((ln) => {
      const k = ln.indexOf('//'), cmt = k >= 0 ? atTxt(ln.slice(k + 2), 80) : '', code = (k >= 0 ? ln.slice(0, k) : ln).replace(/\(\*[\s\S]*?\*\)/g, ' ');
      code.split(';').forEach((part) => {
        const m = /^\s*([A-Za-z_#"][A-Za-z0-9_",\s#]*?)\s*:\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s*$/.exec(part.replace(/\b(VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|VAR|END_VAR)\b/gi, ' '));
        if (!m) return;
        m[1].split(',').map((x) => x.replace(/["#\s]/g, '').toUpperCase()).filter(Boolean).forEach((nm) => res.push({ n: nm, t: m[2].toUpperCase(), c: cmt }));
      });
    });
    return res;
  }
  const atAuto = (c) => c === '@auto';
  // Texte → projet. Ne lance jamais d'erreur : un texte que l'atelier ne sait pas découper reste un bloc SCL.
  function atParse(text) {
    const W = atWords(text), proj = { head: '', tags: [], autoTags: [], blocks: [] };
    const top = []; let cursor = 0, i = 0, ob = null;
    const pushTop = (a, b) => { if (b > a) top.push(text.slice(a, b)); };
    while (i < W.length) {
      const t = W[i];
      if (t.w === 'VAR') {
        let j = i + 1; while (j < W.length && W[j].w !== 'END_VAR' && !AT_END[W[j].w]) j++;
        if (j >= W.length || W[j].w !== 'END_VAR') break;
        pushTop(cursor, t.s);
        atDecls(text.slice(t.e, W[j].s)).forEach((d) => { if (atAuto(d.c)) proj.autoTags.push(d); else proj.tags.push(d); });
        cursor = W[j].e; if (text[cursor] === ';') cursor++;
        i = j + 1; continue;
      }
      if (AT_END[t.w]) {
        const endW = AT_END[t.w];
        let b = i + 1; while (b < W.length && W[b].w !== 'BEGIN' && W[b].w !== endW) b++;
        let e = b + 1; while (e < W.length && W[e].w !== endW) e++;
        if (b >= W.length || W[b].w !== 'BEGIN' || e >= W.length) break;
        pushTop(cursor, t.s);
        const head = text.slice(W[i + 1] ? W[i + 1].s : t.e, W[b].s), name = W[i + 1] ? W[i + 1].w : 'BLOC';
        const blk = { kind: AT_KIND[t.w], name, lang: 'SCL', iface: [], body: '', nets: [], cmt: '' };
        const lm = /\/\/\s*@learnio\s+(LAD|FBD)\b/.exec(head); if (lm) blk.lang = lm[1];
        const cm = /\/\/\s*@titre\s+(.*)/.exec(head); if (cm) blk.cmt = atTxt(cm[1], 120);
        // Sections de l'interface, dans l'ordre du texte
        const hw = atWords(head);
        hw.forEach((h, k) => {
          const sec = AT_SECS.find((x) => x[1] === h.w); if (!sec) return;
          const endk = hw.slice(k + 1).find((x) => x.w === 'END_VAR'); if (!endk) return;
          atDecls(head.slice(h.e, endk.s)).forEach((d) => { blk.iface.push({ s: sec[0], n: d.n, t: d.t, c: atAuto(d.c) ? '' : d.c, auto: atAuto(d.c) }); });
        });
        blk.iface = blk.iface.filter((v) => !v.auto);
        let body = text.slice(W[b].e, W[e].s).replace(/^[ \t]*\n/, '').replace(/\s+$/, '');
        if (blk.lang !== 'SCL') {
          const rm = /^[ \t]*\/\/\s*@reseaux\s+(.*)$/m.exec(body);
          let nets = null; try { nets = rm ? atCleanNets(JSON.parse(rm[1])) : null; } catch (x) { nets = null; }
          if (nets) blk.nets = nets; else blk.lang = 'SCL';
        }
        if (blk.lang === 'SCL') blk.body = body;
        proj.blocks.push(blk); if (blk.kind === 'OB' && !ob) ob = blk;
        cursor = W[e].e; if (text[cursor] === ';') cursor++;
        i = e + 1; continue;
      }
      i++;
    }
    if (i < W.length) {
      // Texte mal formé (bloc non terminé...) : on le garde tel quel comme corps de Main, le cœur dira où est l'erreur.
      return { head: '', tags: [], autoTags: [], blocks: [{ kind: 'OB', name: 'MAIN', lang: 'SCL', iface: [], body: text.replace(/\s+$/, ''), nets: [], cmt: '', raw: true }] };
    }
    pushTop(cursor, text.length);
    // Début du texte fait seulement de commentaires : l'en-tête du programme
    if (top.length && top[0] === text.slice(0, top[0].length) && !atWords(top[0]).length) proj.head = top.shift().replace(/^\s+|\s+$/g, '');
    const stray = top.map((x) => x.replace(/^\s*\n|\s+$/g, '')).filter((x) => x.trim()).join('\n');
    if (!ob) { ob = { kind: 'OB', name: 'MAIN', lang: 'SCL', iface: [], body: '', nets: [], cmt: '' }; proj.blocks.push(ob); }
    if (stray) { if (ob.lang === 'SCL') ob.body = stray + (ob.body ? '\n' + ob.body : ''); else proj.blocks.push({ kind: 'OB', name: 'MAIN_SUITE', lang: 'SCL', iface: [], body: stray, nets: [], cmt: '' }); }
    // Commentaires de la table des variables : ceux du texte, sinon ceux de la page Variables
    proj.tags.forEach((g) => { if (!g.c && comments[g.n]) g.c = comments[g.n]; });
    return proj;
  }

  // ---------- Réseaux (LAD et FBD partagent le même modèle) ----------
  // Réseau : { t: titre, c: commentaire, s: [éléments en série], o: [sorties] }
  // Élément : { k: 'no'|'nc'|'p'|'n'|'not', v } | { k: 'cmp', op, a, b } | { k: 'par', br: [[...], [...]] }
  // Sortie : { k: 'coil'|'ncoil'|'set'|'reset', v } | { k: 'box', f, i (instance), p: { paramètre: valeur }, q (bobine sur Q) }
  const AT_OPND = /^[#"]?[A-Z_][A-Z0-9_]{0,31}"?(\.(%X([0-9]|[12][0-9]|3[01])|[A-Z_][A-Z0-9_]{0,31}))*$/;
  const AT_VAL = /^(TRUE|FALSE|-?[0-9]{1,6}|T#[0-9]{1,7}(MS|S)|16#[0-9A-F]{1,4}|2#[01_]{1,19})$/;
  const atOpnd = (v) => { const u = atTxt(v, 60).toUpperCase().replace(/\s+/g, ''); return AT_OPND.test(u) || AT_VAL.test(u) ? u : ''; };
  const AT_CMP = ['==', '<>', '<', '<=', '>', '>='];
  const AT_BOX = {
    TON: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TON' }, TOF: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TOF' }, TP: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TP' },
    CTU: { ins: ['R', 'PV'], outs: ['CV'], q: true, inst: 'CTU' }, CTD: { ins: ['LD', 'PV'], outs: ['CV'], q: true, inst: 'CTD' },
    MOVE: { ins: ['IN'], outs: ['OUT'] }, ADD: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, SUB: { ins: ['IN1', 'IN2'], outs: ['OUT'] },
    MUL: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, DIV: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, MOD: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, CALL: { ins: [], outs: [] },
  };
  function atCleanElems(a, depth) {
    if (!Array.isArray(a) || depth > 6) return [];
    return a.slice(0, 16).map((e) => {
      if (!e || typeof e !== 'object') return null;
      if (e.k === 'par') { const br = (Array.isArray(e.br) ? e.br : []).slice(0, 8).map((b) => atCleanElems(b, depth + 1)).filter((b) => b.length); return br.length > 1 ? { k: 'par', br } : br.length === 1 ? { k: 'grp', s: br[0] } : null; }
      if (e.k === 'cmp') return { k: 'cmp', op: AT_CMP.indexOf(e.op) >= 0 ? e.op : '==', a: atOpnd(e.a), b: atOpnd(e.b) };
      if (['no', 'nc', 'p', 'n'].indexOf(e.k) >= 0) return { k: e.k, v: atOpnd(e.v) };
      if (e.k === 'not') return { k: 'not' };
      return null;
    }).flatMap((e) => (e && e.k === 'grp' ? e.s : e ? [e] : []));
  }
  function atCleanNets(a) {
    if (!Array.isArray(a)) return null;
    return a.slice(0, 60).map((nt) => {
      const o = nt && typeof nt === 'object' ? nt : {};
      const outs = (Array.isArray(o.o) ? o.o : []).slice(0, 8).map((x) => {
        if (!x || typeof x !== 'object') return null;
        if (['coil', 'ncoil', 'set', 'reset'].indexOf(x.k) >= 0) return { k: x.k, v: atOpnd(x.v) };
        if (x.k === 'box' && AT_BOX[x.f]) {
          const p = {}; if (x.p && typeof x.p === 'object') Object.keys(x.p).slice(0, 16).forEach((k2) => { const kk = String(k2).toUpperCase(); if (AT_NAME.test(kk)) { const v = atOpnd(x.p[k2]); if (v) p[kk] = v; } });
          const r = { k: 'box', f: x.f, i: atOpnd(x.i), p, q: atOpnd(x.q) };
          if (x.f === 'CALL') r.b = AT_NAME.test(String(x.b || '').toUpperCase()) ? String(x.b).toUpperCase() : '';
          return r;
        }
        return null;
      }).filter(Boolean);
      return { t: atTxt(o.t, 80), c: atTxt(o.c, 300), s: atCleanElems(o.s, 0), o: outs };
    });
  }
  const atNewNet = () => ({ t: '', c: '', s: [], o: [] });

  // Réseaux → SCL. ctx : { block, edge (compteur de mémoires de fronts), auto: [noms des mémoires créées] }
  function atExprOf(list, ctx, pre) {
    let acc = '';
    for (const e of list) {
      if (e.k === 'not') { acc = 'NOT (' + (acc || 'TRUE') + ')'; continue; }
      let x;
      if (e.k === 'no') x = e.v || '???';
      else if (e.k === 'nc') x = 'NOT ' + (e.v || '???');
      else if (e.k === 'p' || e.k === 'n') {
        ctx.edge++; const m = ctx.edgeName(ctx.edge, e.k);
        pre.push(m + '(CLK := ' + (e.v || '???') + ');'); x = m + '.Q';
      } else if (e.k === 'cmp') x = '(' + (e.a || '???') + ' ' + (e.op === '==' ? '=' : e.op) + ' ' + (e.b || '???') + ')';
      else if (e.k === 'par') { const parts = e.br.map((b) => atExprOf(b, ctx, pre)); x = '(' + parts.map((p) => (/ AND /.test(p) ? '(' + p + ')' : p)).join(' OR ') + ')'; }
      acc = acc ? acc + ' AND ' + x : x;
    }
    return acc || 'TRUE';
  }
  function atNetScl(nt, k, ctx) {
    const lines = ['// Réseau ' + (k + 1) + (nt.t ? ' : ' + nt.t : '')], pre = [];
    const rlo = atExprOf(nt.s, ctx, pre), cond = (body) => (rlo === 'TRUE' ? body : 'IF ' + rlo + ' THEN ' + body + ' END_IF;');
    pre.forEach((l) => lines.push(l));
    nt.o.forEach((o) => {
      const v = o.v || '???';
      if (o.k === 'coil') lines.push(v + ' := ' + rlo + ';');
      else if (o.k === 'ncoil') lines.push(v + ' := NOT (' + rlo + ');');
      else if (o.k === 'set') lines.push(cond(v + ' := TRUE;'));
      else if (o.k === 'reset') lines.push(cond(v + ' := FALSE;'));
      else if (o.k === 'box') {
        const P = (n2, d) => o.p[n2] || d, inst = o.i || '???';
        if (['TON', 'TOF', 'TP'].indexOf(o.f) >= 0) {
          lines.push(inst + '(IN := ' + rlo + ', PT := ' + P('PT', 'T#1s') + ');');
          if (o.q) lines.push(o.q + ' := ' + inst + '.Q;'); if (o.p.ET) lines.push(o.p.ET + ' := ' + inst + '.ET;');
        } else if (o.f === 'CTU' || o.f === 'CTD') {
          const r = o.f === 'CTU' ? 'R' : 'LD';
          lines.push(inst + '(' + (o.f === 'CTU' ? 'CU' : 'CD') + ' := ' + rlo + (o.p[r] ? ', ' + r + ' := ' + o.p[r] : '') + ', PV := ' + P('PV', '1') + ');');
          if (o.q) lines.push(o.q + ' := ' + inst + '.Q;'); if (o.p.CV) lines.push(o.p.CV + ' := ' + inst + '.CV;');
        } else if (o.f === 'MOVE') lines.push(cond(P('OUT', '???') + ' := ' + P('IN', '0') + ';'));
        else if (o.f === 'CALL') {
          const pj = atBuildProj || atProj, blk = pj && pj.blocks.find((b) => b.name === o.b), args = [];
          if (blk) blk.iface.forEach((d) => { const v2 = o.p[d.n]; if (!v2) return; if (d.s === 'OUT') args.push(d.n + ' => ' + v2); else if (d.s === 'IN' || d.s === 'INOUT') args.push(d.n + ' := ' + v2); });
          const who = blk && blk.kind === 'FB' ? inst : (o.b || '???');
          lines.push(cond(who + '(' + args.join(', ') + ');'));
        } else { const sym = { ADD: '+', SUB: '-', MUL: '*', DIV: '/', MOD: 'MOD' }[o.f]; lines.push(cond(P('OUT', '???') + ' := ' + P('IN1', '0') + ' ' + sym + ' ' + P('IN2', '0') + ';')); }
      }
    });
    if (!nt.o.length) lines.push('// (réseau sans sortie)');
    return lines;
  }

  // Projet → texte. Rend aussi où se trouve chaque bloc (et chaque réseau) dans le texte, pour situer les erreurs.
  let atBuildProj = null; // projet en cours d'écriture (les appels de blocs y cherchent leur interface)
  function atBuild(proj) {
    atBuildProj = proj;
    try { return atBuildIn(proj); } finally { atBuildProj = null; }
  }
  function atBuildIn(proj) {
    const L = [], map = { tags: null, blocks: [] };
    const decl = (d) => '  ' + d.n + ' : ' + d.t + ';' + (d.c ? ' // ' + d.c : '');
    // Mémoires de fronts des réseaux : statiques dans un FB, globales ailleurs (créées automatiquement)
    const autoG = [], bodies = new Map();
    proj.blocks.forEach((b) => {
      if (b.lang === 'SCL') { bodies.set(b, null); return; }
      const autoS = [], ctx = { edge: 0, edgeName: (k, kind) => {
        if (b.kind === 'FB') { const n = '_F' + k; autoS.push({ n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG' }); return n; }
        const n = ('_' + b.name).slice(0, 18) + '_F' + k; autoG.push({ n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG' }); return n;
      } };
      const nets = b.nets.map((nt, k) => atNetScl(nt, k, ctx));
      bodies.set(b, { nets, autoS });
    });
    if (proj.head) proj.head.split('\n').forEach((l) => L.push(l));
    if (proj.tags.length || autoG.length) {
      if (L.length) L.push('');
      const l0 = L.length + 1; L.push('VAR');
      proj.tags.forEach((d) => L.push(decl(d)));
      autoG.forEach((d) => L.push('  ' + d.n + ' : ' + d.t + '; // @auto'));
      L.push('END_VAR'); map.tags = { l0, l1: L.length };
    }
    const main = proj.blocks.filter((b) => b.kind === 'OB'), others = proj.blocks.filter((b) => b.kind !== 'OB');
    const flat = !others.length && main.length === 1 && main[0].lang === 'SCL' && !main[0].iface.length && !main[0].cmt && main[0].name === 'MAIN';
    others.concat(main).forEach((b) => {
      if (L.length) L.push('');
      const info = { name: b.name, kind: b.kind, l0: L.length + 1, nets: [] };
      if (flat && b.kind === 'OB') {
        info.body0 = L.length + 1; (b.body || '').split('\n').forEach((l) => L.push(l)); info.body1 = L.length; info.l1 = L.length;
        map.blocks.push(info); return;
      }
      const kw = b.kind === 'FC' ? 'FUNCTION' : b.kind === 'FB' ? 'FUNCTION_BLOCK' : 'ORGANIZATION_BLOCK';
      L.push(kw + ' ' + b.name + (b.kind === 'FC' ? ' : Void' : ''));
      if (b.lang !== 'SCL') L.push('// @learnio ' + b.lang);
      if (b.cmt) L.push('// @titre ' + b.cmt);
      const gen = bodies.get(b), autoS = gen ? gen.autoS : [];
      info.decl0 = L.length + 1;
      AT_SECS.forEach(([s, kwd]) => {
        const list = b.iface.filter((d) => d.s === s), extra = s === 'STAT' ? autoS : [];
        if (!list.length && !extra.length) return;
        L.push(kwd); list.forEach((d) => L.push(decl(d))); extra.forEach((d) => L.push('  ' + d.n + ' : ' + d.t + '; // @auto')); L.push('END_VAR');
      });
      info.decl1 = L.length;
      L.push('BEGIN');
      info.body0 = L.length + 1;
      if (gen) {
        L.push('// @reseaux ' + JSON.stringify(b.nets));
        gen.nets.forEach((lines) => { const n0 = L.length + 1; lines.forEach((l) => L.push(l)); info.nets.push({ l0: n0, l1: L.length }); });
      } else (b.body || '').split('\n').forEach((l) => L.push(l));
      info.body1 = L.length;
      L.push('END_' + kw); info.l1 = L.length;
      map.blocks.push(info);
    });
    return { text: L.join('\n') + '\n', map };
  }
  // Où est la ligne n du texte ? → { block (index dans proj.blocks), line (dans le corps), net } ou { tags: true }
  function atWhere(map, n) {
    if (map.tags && n >= map.tags.l0 && n <= map.tags.l1) return { tags: true };
    for (const info of map.blocks) {
      if (n < info.l0 || n > info.l1) continue;
      const bi = atProj.blocks.findIndex((b) => b.name === info.name);
      if (info.body0 && n >= info.body0 && n <= info.body1) {
        const net = info.nets.findIndex((r) => n >= r.l0 && n <= r.l1);
        return { block: bi, line: n - info.body0 + 1, net: net >= 0 ? net : null };
      }
      return { block: bi, iface: true };
    }
    return null;
  }
  let atProj = null;
