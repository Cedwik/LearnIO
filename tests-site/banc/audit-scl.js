// Banc d'essai : conversion SCL → réseaux (LAD/FBD) → texte, comparée à l'exécution du SCL d'origine.
(function () {
  'use strict';
  const A = window.__A;
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const BI = Array.from({ length: A.NB }, (_, i) => 'B' + i), LO = Array.from({ length: A.NL }, (_, i) => 'L' + i);
  const MEM = ['M0', 'M1', 'M2', 'M3', 'M4', 'M5'], INT = ['N0', 'N1', 'N2'];
  const DECL = 'VAR\n' + MEM.map((m) => '  ' + m + ' : BOOL;').join('\n') + '\n' + INT.map((m) => '  ' + m + ' : INT;').join('\n')
    + '\n  T1 : TON;\n  T2 : TON;\n  T3 : TOF;\n  T4 : TP;\n  C1 : CTU;\n  C2 : CTD;\n  E1 : R_TRIG;\n  E2 : F_TRIG;\nEND_VAR\n\n';
  A.SCL_DECL = DECL;
  const NAMES = BI.concat(LO, MEM, INT, ['D0', 'P0', 'T1.Q', 'T1.ET', 'T2.Q', 'T2.ET', 'T3.Q', 'T3.ET', 'T4.Q', 'T4.ET', 'C1.Q', 'C1.CV', 'C2.Q', 'C2.CV', 'E1.Q', 'E2.Q']);
  A.SCL_NAMES = NAMES;

  function genBool(r, d, opt) {
    const x = r();
    if (d > 2 || x < 0.38) {
      const y = r();
      if (y < 0.62) return pick(r, opt.bools);
      if (y < 0.78) return 'NOT ' + pick(r, opt.bools);
      if (y < 0.93) return pick(r, ['P0', 'N0', 'N1', 'N2', 'C1.CV']) + ' ' + pick(r, ['=', '<>', '<', '<=', '>', '>=']) + ' ' + (r() < 0.6 ? String(Math.floor(r() * 4)) : pick(r, ['N0', 'N1', 'P0']));
      return opt.allowTrue && r() < 0.5 ? 'TRUE' : pick(r, opt.bools);
    }
    if (x < 0.60) return genBool(r, d + 1, opt) + ' AND ' + genBool(r, d + 1, opt);
    if (opt.xor && x < 0.70) return genBool(r, d + 1, opt) + ' XOR ' + genBool(r, d + 1, opt); // seulement pour la conversion en logigramme
    if (x < 0.78) return genBool(r, d + 1, opt) + ' OR ' + genBool(r, d + 1, opt);
    if (x < 0.90) return '(' + genBool(r, d + 1, opt) + ')';
    return 'NOT (' + genBool(r, d + 1, opt) + ')';
  }
  function genInt(r) {
    const x = r(), a = pick(r, ['N0', 'N1', 'N2', 'P0', '1', '2']), b = pick(r, ['1', '2', '3', 'N1', 'P0']);
    if (x < 0.3) return a;
    if (x < 0.75) return a + ' ' + pick(r, ['+', '-', '*']) + ' ' + b;
    if (x < 0.85) return a + ' MOD ' + pick(r, ['2', '3']);
    return '(' + a + ' + ' + b + ') * ' + pick(r, ['2', '3']);
  }
  function genStmts(r, depth, opt, used, n) {
    const L = [], pad = '  '.repeat(depth);
    for (let i = 0; i < n; i++) {
      const x = r();
      if (x < 0.30 && depth < 2) {
        L.push(pad + 'IF ' + genBool(r, 0, opt) + ' THEN');
        L.push(...genStmts(r, depth + 1, opt, used, 1 + Math.floor(r() * 2)));
        if (r() < 0.3) { L.push(pad + 'ELSIF ' + genBool(r, 0, opt) + ' THEN'); L.push(...genStmts(r, depth + 1, opt, used, 1)); }
        if (r() < 0.35) { L.push(pad + 'ELSE'); L.push(...genStmts(r, depth + 1, opt, used, 1 + Math.floor(r() * 2))); }
        L.push(pad + 'END_IF;');
      } else if (x < 0.55) L.push(pad + pick(r, opt.outs) + ' := ' + genBool(r, 0, Object.assign({}, opt, { allowTrue: false })) + ';');
      else if (x < 0.70) L.push(pad + pick(r, opt.outs) + ' := ' + (r() < 0.5 ? 'TRUE' : 'FALSE') + ';');
      else if (x < 0.82) L.push(pad + pick(r, ['N0', 'N1', 'N2', 'D0']) + ' := ' + genInt(r) + ';');
      else if (depth === 0 && used.length) {
        const inst = used.pop();
        if (inst === 'T1' || inst === 'T2' || inst === 'T3' || inst === 'T4') L.push(inst + '(IN := ' + genBool(r, 1, opt) + ', PT := T#' + pick(r, ['30', '50', '80']) + 'MS);');
        else if (inst === 'C1') L.push('C1(CU := ' + genBool(r, 1, opt) + ', R := ' + pick(r, ['B7', 'M5']) + ', PV := ' + pick(r, ['2', '3']) + ');');
        else if (inst === 'C2') L.push('C2(CD := ' + genBool(r, 1, opt) + ', LD := ' + pick(r, ['B6', 'M4']) + ', PV := 3);');
        else L.push(inst + '(CLK := ' + genBool(r, 1, opt) + ');');
      } else L.push(pad + pick(r, opt.outs) + ' := ' + genBool(r, 0, opt) + ';');
    }
    return L;
  }
  A.genScl = (seed, xor) => {
    const r = A.rng(seed);
    const opt = { bools: BI.concat(MEM, LO, ['T1.Q', 'T2.Q', 'T3.Q', 'T4.Q', 'C1.Q', 'C2.Q', 'E1.Q', 'E2.Q']), outs: LO.concat(MEM), allowTrue: true, xor: !!xor };
    const used = ['T1', 'T2', 'T3', 'T4', 'C1', 'C2', 'E1', 'E2'].sort(() => r() - 0.5);
    return DECL + genStmts(r, 0, opt, used, 3 + Math.floor(r() * 6)).join('\n') + '\n';
  };
  // Joue un programme chargé sur une suite d'entrées ; rend la trace (une ligne par cycle)
  function trace(seed, cycles, names) {
    const r = A.rng(seed * 7919 + 13), bt = Array(A.NB).fill(0), T = [];
    A.start();
    ['N0', 'N1', 'N2'].forEach((nm) => A.write(nm, Math.floor(r() * 4)));
    for (let c = 0; c < cycles; c++) {
      for (let i = 0; i < A.NB; i++) if (r() < 0.25) { bt[i] = bt[i] ? 0 : 1; A.btn(i, bt[i]); }
      if (r() < 0.15) A.pot(Math.floor(r() * 4));
      A.step(1);
      if (A.runErr()) { T.push('ERREUR ' + A.err().replace(/Ligne \d+/, 'Ligne n')); break; }
      const v = A.vals(); T.push(names.map((n) => v[n] || 0).join(','));
    }
    return T;
  }
  A.trace = trace;
  // Convertit le corps SCL du bloc Main en réseaux. Rend { bad } ou { text } (le programme réécrit en LAD, ou en FBD si lang le dit)
  A.convert = (text, lang) => {
    const L = window.__L, proj = L.atParse(text), b = proj.blocks.find((x) => x.kind === 'OB');
    if (!b) return { bad: [{ line: 0, why: 'pas de bloc Main' }] };
    if (b.lang !== 'SCL') return { bad: [{ line: 0, why: 'déjà en ' + b.lang }] };
    const types = {};
    L.io().forEach((d) => { types[d.name] = d.int ? 'INT' : 'BOOL'; });
    proj.tags.forEach((d) => { types[d.n] = d.t; });
    b.iface.forEach((d) => { types[d.n] = d.t; });
    L.proj(proj);
    const r = L.atSclToNets(b.body, types, proj, { lad: lang !== 'FBD' });
    if (r.bad) return { bad: r.bad };
    if (lang !== 'FBD' && r.nets.some((nt) => L.atHasX(nt.s))) return { bad: [{ line: 0, why: 'DÉFAUT : un OU exclusif est passé dans un schéma à contacts' }] };
    b.lang = lang === 'FBD' ? 'FBD' : 'LAD'; b.nets = r.nets; b.body = '';
    return { text: L.atBuild(proj).text, nets: r.nets };
  };
  A.caseScl = (seed, cycles, given, lang) => {
    const out = { seed, findings: [] };
    const p1 = given || A.genScl(seed, lang === 'FBD'); out.p1 = p1;
    const l1 = A.load(p1);
    if (!l1.ok) { out.skip = 'origine refusée : ' + l1.msg; return out; }
    const t1 = trace(seed, cycles, NAMES);
    const cv = A.convert(p1, lang);
    if (cv.bad) { out.bad = cv.bad.map((x) => x.why); return out; }
    out.xors = (JSON.stringify(cv.nets).match(/"x":1/g) || []).length;
    out.p2 = cv.text;
    const l2 = A.load(cv.text);
    if (!l2.ok) { out.findings.push({ t: 'texte converti refusé', d: l2.msg }); return out; }
    const t2 = trace(seed, cycles, NAMES);
    for (let c = 0; c < Math.max(t1.length, t2.length); c++) {
      if (t1[c] !== t2[c]) {
        const a = (t1[c] || '').split(','), b = (t2[c] || '').split(','), diff = NAMES.filter((n, i) => a[i] !== b[i]).map((n) => n + ' ' + a[NAMES.indexOf(n)] + '→' + b[NAMES.indexOf(n)]);
        out.findings.push({ t: 'conversion change le comportement', cycle: c, diff: diff.slice(0, 6), raw: t1[c] && t1[c].indexOf('ERREUR') === 0 ? t1[c] : (t2[c] && t2[c].indexOf('ERREUR') === 0 ? t2[c] : '') });
        break;
      }
    }
    return out;
  };
})();
// Modèles livrés : le programme d'origine contre sa conversion en LAD, sur sa propre usine.
(function () {
  'use strict';
  const A = window.__A;
  A.modelCase = async (scene, ex, cycles) => {
    const L = window.__L, out = { scene, ex, findings: [] };
    const sc = await (await fetch('modeles/' + scene + '.scene.txt')).text(), p1 = await (await fetch('exemples/' + ex + '.txt')).text();
    L.pause(true);
    const e = L.setScene(sc); if (e) { out.skip = 'scène : ' + e; return out; }
    const io = L.io(), nbtn = io.filter((d) => d.kind === 'btn' || d.kind === 'bp' || /^BP|^AU|^ARU|^SEL/.test(d.name)).length;
    const run = (text) => {
      const l = A.load(text); if (!l.ok) return { err: l.msg };
      const X = L.X; X.reset(); for (let i = 0; i < 12; i++) X.set_button(i, 0); X.set_run(1);
      const T = []; let names = null;
      for (let c = 0; c < cycles; c++) {
        // chaque bouton est appuyé à son tour, 0,3 s, toutes les 4 s ; le premier (marche) dès le début
        for (let b = 0; b < 12; b++) { const t0 = 20 + b * 400; X.set_button(b, c >= t0 && c < t0 + 30 ? 1 : 0); }
        X.step(10);
        if (c % 5 === 0) { const v = A.vals(); if (!names) names = Object.keys(v).filter((n) => n[0] !== '_' && n.indexOf('_RLO') < 0).sort(); T.push(names.map((n) => v[n] || 0).join(',')); }
        if (L.state()[1] > 0.5) { T.push('ERREUR ' + A.err().replace(/Ligne \d+/, 'Ligne n')); break; }
      }
      return { T, names };
    };
    const a = run(p1); if (a.err) { out.skip = 'origine refusée : ' + a.err; return out; }
    const a2 = run(p1);
    out.deterministe = JSON.stringify(a.T) === JSON.stringify(a2.T);
    const cv = A.convert(p1);
    if (cv.bad) { out.bad = cv.bad.map((x) => 'ligne ' + x.line + ' : ' + x.why); return out; }
    out.nets = cv.nets.length;
    const b = run(cv.text); if (b.err) { out.findings.push({ t: 'texte converti refusé', d: b.err }); return out; }
    for (let c = 0; c < Math.max(a.T.length, b.T.length); c++) if (a.T[c] !== b.T[c]) {
      const x = (a.T[c] || '').split(','), y = (b.T[c] || '').split(',');
      out.findings.push({ t: 'conversion change le comportement', at: c * 5, diff: a.names.filter((n, i) => x[i] !== y[i]).slice(0, 8).map((n) => n + ' ' + x[a.names.indexOf(n)] + '→' + y[a.names.indexOf(n)]) });
      break;
    }
    out.last = a.T[a.T.length - 1].slice(0, 80);
    return out;
  };
})();
