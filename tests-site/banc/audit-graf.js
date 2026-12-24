// Banc d'essai : GRAFCET (programme produit contre un simulateur de référence).
(function () {
  'use strict';
  const A = window.__A;
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const CONDS = [['B0', (v) => v.B0], ['NOT B1', (v) => !v.B1], ['B2 AND B3', (v) => v.B2 && v.B3], ['B4 OR B5', (v) => v.B4 || v.B5], ['B6 AND NOT B7', (v) => v.B6 && !v.B7], ['', () => true]];
  A.genGraf = (r) => {
    const n = 2 + Math.floor(r() * 5), steps = [];
    for (let i = 0; i < n; i++) {
      const acts = ['L0', 'L1', 'L2', 'L3', 'L4'].filter(() => r() < 0.3), tr = [], nt = r() < 0.15 ? 0 : 1 + (r() < 0.3 ? 1 : 0);
      for (let k = 0; k < nt; k++) {
        const c = pick(r, CONDS)[0], ms = c === '' ? pick(r, [30, 50]) : (r() < 0.3 ? pick(r, [30, 50]) : 0);
        const to = [Math.floor(r() * n)]; if (r() < 0.2) { const t2 = Math.floor(r() * n); if (to.indexOf(t2) < 0) to.push(t2); }
        const and = []; if (n > 2 && r() < 0.15) { const a = Math.floor(r() * n); if (a !== i) and.push(a); }
        tr.push({ c, ms, to: to.sort((a, b) => a - b), and });
      }
      steps.push({ nm: '', acts, tr });
    }
    return { steps };
  };
  // Simulateur de référence : règles du GRAFCET, échantillonné toutes les 10 ms
  function refGraf(g, S, v) {
    const n = g.steps.length;
    if (!S.init) { S.X = Array(n).fill(false); S.X[0] = true; S.init = true; S.et = {}; }
    const fired = [];
    g.steps.forEach((s, i) => s.tr.forEach((t, k) => {
      const key = i + '_' + k; let tq = true;
      if (t.ms) { if (S.X[i]) { S.et[key] = Math.min((S.et[key] || 0) + 10, t.ms); tq = S.et[key] >= t.ms; } else { S.et[key] = 0; tq = false; } }
      const cf = CONDS.find((c) => c[0] === t.c)[1];
      if (S.X[i] && t.and.every((a) => S.X[a]) && cf(v) && tq) fired.push([i, t]);
    }));
    fired.forEach(([i, t]) => { S.X[i] = false; t.and.forEach((a) => { S.X[a] = false; }); });
    fired.forEach(([i, t]) => { t.to.forEach((a) => { S.X[a] = true; }); if (t.to.indexOf(i) >= 0) g.steps[i].tr.forEach((t2, k2) => { S.et[i + '_' + k2] = 0; }); });
    const outs = {};
    ['L0', 'L1', 'L2', 'L3', 'L4'].forEach((o) => { if (g.steps.some((s) => s.acts.indexOf(o) >= 0)) outs[o] = g.steps.some((s, i) => S.X[i] && s.acts.indexOf(o) >= 0) ? 1 : 0; });
    return outs;
  }
  A.caseGraf = (seed, cycles, given) => {
    const L = window.__L, r = A.rng(seed), out = { seed, findings: [] };
    const g0 = given || A.genGraf(r), g = L.grafSet(g0);
    out.graf = g;
    if (JSON.stringify(g.steps.map((s) => [s.acts, s.tr])) !== JSON.stringify(g0.steps.map((s) => [s.acts, s.tr]))) out.findings.push({ t: 'GRAFCET modifié à la relecture', a: JSON.stringify(g0).slice(0, 300), b: JSON.stringify(g).slice(0, 300) });
    const gen = L.grafToScl();
    if (gen.err) { out.skip = gen.err; return out; }
    out.text = gen.text;
    const l = A.load(gen.text); if (!l.ok) { out.findings.push({ t: 'programme du GRAFCET refusé', d: l.msg }); return out; }
    A.start();
    const S = {}, bt = Array(A.NB).fill(0);
    for (let c = 0; c < cycles; c++) {
      for (let i = 0; i < A.NB; i++) if (r() < 0.2) { bt[i] = bt[i] ? 0 : 1; A.btn(i, bt[i]); }
      const v = {}; bt.forEach((b, i) => { v['B' + i] = !!b; });
      A.step(1);
      if (A.runErr()) { out.findings.push({ t: 'erreur en marche', d: A.err() }); break; }
      const core = A.vals(), ro = refGraf(g, S, v);
      const bad = [];
      S.X.forEach((x, i) => { if ((core[gen.xs[i]] || 0) !== (x ? 1 : 0)) bad.push(gen.xs[i] + ' ' + (core[gen.xs[i]] || 0) + '≠' + (x ? 1 : 0)); });
      Object.keys(ro).forEach((o) => { if ((core[o] || 0) !== ro[o]) bad.push(o + ' ' + (core[o] || 0) + '≠' + ro[o]); });
      if (bad.length) { out.findings.push({ t: 'GRAFCET : exécution ≠ référence', cycle: c, bad: bad.slice(0, 6) }); break; }
    }
    return out;
  };
  // Cas ciblés
  A.grafRun = (g0, script, names) => {
    const L = window.__L, g = L.grafSet(g0), gen = L.grafToScl();
    if (gen.err) return { err: gen.err };
    const l = A.load(gen.text); if (!l.ok) return { refus: l.msg, text: gen.text };
    A.start(); const T = [];
    script.forEach((st) => { Object.keys(st.set || {}).forEach((k) => A.btn(+k.slice(1), st.set[k])); A.step(st.n || 1); const v = A.vals(); T.push(names.map((n) => v[n] === undefined ? '?' : v[n]).join('')); });
    L.drawGraf();
    return { T, text: gen.text, labels: [...document.querySelectorAll('#grafSvg text')].map((t) => t.textContent) };
  };
})();
