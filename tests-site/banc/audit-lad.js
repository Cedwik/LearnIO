// Banc d'essai : onglet Ladder (schéma calculé par le cœur à partir du texte).
(function () {
  'use strict';
  const A = window.__A;
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const BI = Array.from({ length: A.NB }, (_, i) => 'B' + i);
  function gb(r, d) {
    const x = r();
    if (d > 2 || x < 0.35) { const y = r(); return y < 0.6 ? pick(r, BI) : y < 0.8 ? 'NOT ' + pick(r, BI) : 'P0 ' + pick(r, ['=', '<>', '<', '>=']) + ' ' + Math.floor(r() * 4); }
    if (x < 0.58) return gb(r, d + 1) + ' AND ' + gb(r, d + 1);
    if (x < 0.78) return gb(r, d + 1) + ' OR ' + gb(r, d + 1);
    if (x < 0.86) return gb(r, d + 1) + ' XOR ' + gb(r, d + 1);
    if (x < 0.93) return '(' + gb(r, d + 1) + ')';
    return 'NOT (' + gb(r, d + 1) + ')';
  }
  // Courant à la sortie d'un arbre, calculé comme le fait la page (avec les drapeaux « passant » donnés par le cœur)
  const flow = (n) => (n.t === 'c' || n.t === 'x' ? !!n.v : n.t === 'w' ? true : n.t === 's' ? n.k.every(flow) : n.k.some(flow));
  // Le même arbre, relu par les noms : un contact passe si sa variable vaut 1 (0 s'il est inversé)
  const byName = (n, v) => (n.t === 'c' ? (!!(v[n.s] || 0)) !== !!n.n : n.t === 'x' ? !!n.v : n.t === 'w' ? true : n.t === 's' ? n.k.every((c) => byName(c, v)) : n.k.some((c) => byName(c, v)));
  const count = (n, f) => (f(n) ? 1 : 0) + (n.k ? n.k.reduce((a, c) => a + count(c, f), 0) : 0);
  A.caseLadView = (seed, cycles) => {
    const L = window.__L, r = A.rng(seed), out = { seed, findings: [] };
    const outs = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'M0', 'M1', 'M2', 'M3'].sort(() => r() - 0.5);
    const lines = [], pairs = [];
    const n = 2 + Math.floor(r() * 4);
    for (let i = 0; i < n && outs.length > 2; i++) {
      const e = gb(r, 0), o = outs.pop();
      lines.push(o + ' := ' + e + ';');
      if (r() < 0.4) { const o2 = outs.pop(); pairs.push([lines.length - 1, lines.length]); lines.push('IF ' + e + ' THEN ' + o2 + ' := ' + (r() < 0.5 ? 'TRUE' : 'FALSE') + '; END_IF;'); }
    }
    const text = 'VAR\n  M0 : BOOL;\n  M1 : BOOL;\n  M2 : BOOL;\n  M3 : BOOL;\nEND_VAR\n' + lines.join('\n') + '\n';
    out.text = text;
    const l = A.load(text); if (!l.ok) { out.skip = l.msg; return out; }
    A.start();
    const bt = Array(A.NB).fill(0);
    for (let c = 0; c < cycles; c++) {
      for (let i = 0; i < A.NB; i++) if (r() < 0.3) { bt[i] = bt[i] ? 0 : 1; A.btn(i, bt[i]); }
      if (r() < 0.2) A.pot(Math.floor(r() * 4));
      A.step(1);
      L.X.ladder_dump(); let rungs; try { rungs = JSON.parse(L.out()); } catch (e) { out.findings.push({ t: 'JSON illisible' }); break; }
      if (rungs.length !== lines.length) { out.findings.push({ t: 'nombre de réseaux', d: rungs.length + ' pour ' + lines.length + ' instructions' }); break; }
      const v = A.vals();
      rungs.forEach((g, k) => {
        if (g.z) { out.findings.push({ t: 'instruction simple rendue en texte', k, line: lines[k] }); return; }
        const f = flow(g.n), bn = byName(g.n, v);
        if (f !== bn) out.findings.push({ t: 'contact : état « passant » faux', k, cycle: c, line: lines[k] });
        const o = g.o[0];
        if (o.t === '=' && f !== !!o.v) out.findings.push({ t: 'schéma ≠ exécution', k, cycle: c, line: lines[k], flow: f, val: o.v });
        if (o.t === '=' && (v[o.s] || 0) !== o.v) out.findings.push({ t: 'valeur de bobine fausse', k, cycle: c });
      });
      pairs.forEach(([a, b]) => { if (rungs[a] && rungs[b] && !rungs[a].z && !rungs[b].z && flow(rungs[a].n) !== flow(rungs[b].n)) out.findings.push({ t: 'IF : schéma différent de la même condition en affectation', cycle: c, line: lines[b] }); });
      if (c === cycles - 1) {
        // le dessin de la page : une barre oblique par contact inversé, un cadre par bloc de texte
        L.renderLadder && L.renderLadder();
        const svg = document.getElementById('lad');
        const negs = rungs.reduce((a, g) => a + (g.z ? 0 : count(g.n, (x) => x.t === 'c' && x.n)), 0);
        const diag = [...svg.querySelectorAll('line')].filter((q) => q.getAttribute('x1') !== q.getAttribute('x2') && q.getAttribute('y1') !== q.getAttribute('y2')).length;
        out.draw = { negs, diag };
      }
      if (out.findings.length) break;
    }
    return out;
  };
})();
