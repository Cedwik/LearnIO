// Banc d'essai : réseaux LAD / FBD de l'atelier.
// Trois lectures indépendantes d'un même réseau sont comparées :
//  - le modèle, évalué par un évaluateur de référence (deux règles : « courant » façon TIA, « expression » façon texte) ;
//  - le dessin, relu sur le SVG (fils, symboles, ronds) sans regarder le modèle ;
//  - l'exécution réelle du texte produit, par le cœur.
(function () {
  'use strict';
  const A = window.__A;
  const BOOLS_IN = Array.from({ length: A.NB }, (_, i) => 'B' + i);
  const MEMS = ['M0', 'M1', 'M2', 'M3', 'M4', 'M5'];
  const LAMPS = Array.from({ length: A.NL }, (_, i) => 'L' + i);
  const INTS = ['N0', 'N1', 'N2'];
  const CMPS = ['==', '<>', '<', '<=', '>', '>='];
  const pick = (r, a) => a[Math.floor(r() * a.length)];

  // ---------- Réseaux au hasard ----------
  // opt : { readable: noms lisibles (BOOL), writable: noms BOOL que ce réseau peut écrire, not: autoriser NOT, edges, cmp, boxes }
  function genList(r, opt, depth, len) {
    const n = len || 1 + Math.floor(r() * 3), out = [];
    for (let i = 0; i < n; i++) {
      const x = r();
      if (depth < 3 && x < 0.22) { const nb = 2 + (r() < 0.25 ? 1 : 0), br = Array.from({ length: nb }, () => genList(r, opt, depth + 1, 1 + Math.floor(r() * 2))); out.push(opt.xor && r() < 0.45 ? { k: 'par', x: 1, br } : { k: 'par', br }); }
      else if (opt.not && (depth === 0 || !opt.nonb) && x < 0.30) { if (out.length || depth > 0 || r() < 0.3) out.push({ k: 'not' }); else out.push({ k: 'no', v: pick(r, opt.readable) }); }
      else if (opt.edges && x < 0.38) out.push({ k: r() < 0.5 ? 'p' : 'n', v: pick(r, opt.readable) });
      else if (opt.cmp && x < 0.46) out.push({ k: 'cmp', op: pick(r, CMPS), a: pick(r, ['P0', 'N0', 'N1', 'N2']), b: r() < 0.6 ? String(Math.floor(r() * 4)) : pick(r, ['N0', 'N1', 'P0']) });
      else out.push({ k: r() < 0.3 ? 'nc' : 'no', v: pick(r, opt.readable) });
    }
    return out;
  }
  function genNets(r, mode) {
    const nn = 2 + Math.floor(r() * 5), nets = [];
    const freeOut = LAMPS.concat(MEMS).sort(() => r() - 0.5);
    let written = [];
    for (let k = 0; k < nn; k++) {
      // mode « affichage » : chaque variable n'est écrite que par un réseau, et on ne lit que les entrées et ce qui est écrit plus haut
      const readable = /^disp/.test(mode) ? BOOLS_IN.concat(written) : BOOLS_IN.concat(MEMS, LAMPS);
      const opt = { readable, not: true, edges: true, cmp: true, nonb: /nonb/.test(mode), xor: /x$/.test(mode) }; // mode « ...x » : avec des portes X (logigramme)
      const s = r() < 0.06 ? [] : genList(r, opt, 0);
      const no = 1 + (r() < 0.35 ? 1 : 0) + (r() < 0.1 ? 1 : 0), o = [];
      for (let j = 0; j < no; j++) {
        const x = r();
        if (x < 0.12) { const f = pick(r, ['MOVE', 'ADD', 'SUB']); o.push(f === 'MOVE' ? { k: 'box', f, i: '', p: { IN: pick(r, ['P0', '3', 'N1']), OUT: pick(r, ['N0', 'N2', 'D0']) }, q: '' } : { k: 'box', f, i: '', p: { IN1: pick(r, ['N0', 'N1', 'P0']), IN2: pick(r, ['1', '2', 'N2']), OUT: pick(r, ['N0', 'N1', 'D0']) }, q: '' }); continue; }
        const v = /^disp/.test(mode) ? freeOut.pop() : pick(r, LAMPS.concat(MEMS));
        if (!v) break;
        const kind = x < 0.55 ? 'coil' : x < 0.68 ? 'ncoil' : x < 0.85 ? 'set' : 'reset';
        o.push({ k: kind, v });
        if (/^disp/.test(mode)) written.push(v);
      }
      if (!o.length) o.push({ k: 'coil', v: 'L0' });
      nets.push({ t: '', c: '', s, o });
    }
    return nets;
  }
  A.genNets = genNets; A.genList = genList;

  // ---------- Évaluateur de référence ----------
  // atoms : { bool(nom) → 0/1, num(opérande) → nombre, edge(kind, nom, rang) → 0/1 }
  const cmpOf = (op, a, b) => ({ '==': a === b, '<>': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[op]);
  // Règle « courant » (LAD de TIA : le NOT inverse le courant qui lui arrive)
  function flowPF(list, pin, at, ec) {
    let p = pin;
    for (const e of list) {
      if (e.k === 'par') { const rs = e.br.map((b) => flowPF(b, p, at, ec)); p = e.x ? rs.filter(Boolean).length % 2 === 1 : rs.some(Boolean); }
      else if (e.k === 'not') p = !p;
      else if (e.k === 'no') p = p && !!at.bool(e.v);
      else if (e.k === 'nc') p = p && !at.bool(e.v);
      else if (e.k === 'p' || e.k === 'n') { const q = at.edge(e.k, e.v, ec.n++); p = p && !!q; }
      else if (e.k === 'cmp') p = p && !!at.cmp(e);
    }
    return p;
  }
  // Règle « expression » (le NOT inverse seulement ce qui le précède dans sa propre branche)
  function exprST(list, at, ec) {
    let acc = null;
    for (const e of list) {
      if (e.k === 'not') { acc = !(acc === null ? true : acc); continue; }
      let x;
      if (e.k === 'par') { const rs = e.br.map((b) => exprST(b, at, ec)); x = e.x ? rs.filter(Boolean).length % 2 === 1 : rs.some(Boolean); }
      else if (e.k === 'no') x = !!at.bool(e.v);
      else if (e.k === 'nc') x = !at.bool(e.v);
      else if (e.k === 'p' || e.k === 'n') x = !!at.edge(e.k, e.v, ec.n++);
      else if (e.k === 'cmp') x = !!at.cmp(e);
      acc = acc === null ? x : (acc && x);
    }
    return acc === null ? true : acc;
  }
  A.flowPF = flowPF; A.exprST = exprST;
  const hasNotInBranch = (list, inBr) => list.some((e) => (e.k === 'not' && inBr) || (e.k === 'par' && e.br.some((b) => hasNotInBranch(b, true))));
  A.hasNotInBranch = (nt) => hasNotInBranch(nt.s, false);
  const hasX = (list) => list.some((e) => e.k === 'par' && (!!e.x || e.br.some(hasX)));
  A.hasX = hasX;

  // Un cycle du programme de référence. S : { env, edges (mémoires de fronts), rule }
  function refCycle(nets, S) {
    const env = S.env, rlos = [];
    const num = (v) => (/^-?\d+$/.test(v) ? parseInt(v, 10) : (env[v] || 0));
    let gk = 0; // rang global des fronts (comme les mémoires _MAIN_Fk du texte produit)
    nets.forEach((nt) => {
      // Les mémoires de fronts sont mises à jour une fois par cycle, avant le réseau
      const vals = [];
      const walk = (list) => list.forEach((e) => { if (e.k === 'par') e.br.forEach(walk); else if (e.k === 'p' || e.k === 'n') { const cur = !!env[e.v], key = gk++, prev = !!S.edges[key]; vals.push(e.k === 'p' ? (cur && !prev) : (!cur && prev)); S.edges[key] = cur; } });
      walk(nt.s);
      const at = { bool: (v) => env[v] || 0, edge: (k, v, i) => vals[i], cmp: (e) => cmpOf(e.op, num(e.a), num(e.b)) };
      const rlo = S.rule === 'PF' ? flowPF(nt.s, true, at, { n: 0 }) : exprST(nt.s, at, { n: 0 });
      rlos.push(rlo);
      nt.o.forEach((o) => {
        if (o.k === 'coil') env[o.v] = rlo ? 1 : 0;
        else if (o.k === 'ncoil') env[o.v] = rlo ? 0 : 1;
        else if (o.k === 'set') { if (rlo) env[o.v] = 1; }
        else if (o.k === 'reset') { if (rlo) env[o.v] = 0; }
        else if (o.k === 'box' && rlo) {
          if (o.f === 'MOVE') env[o.p.OUT] = num(o.p.IN);
          else if (o.f === 'ADD') env[o.p.OUT] = num(o.p.IN1) + num(o.p.IN2);
          else if (o.f === 'SUB') env[o.p.OUT] = num(o.p.IN1) - num(o.p.IN2);
        }
      });
    });
    S.lastEdgesByNet = null;
    return rlos;
  }

  // ---------- Relecture du dessin ----------
  const num = (e, a) => parseFloat(e.getAttribute(a));
  const cls = (e) => e.getAttribute('class') || '';
  const has = (e, c) => (' ' + cls(e) + ' ').indexOf(' ' + c + ' ') >= 0;
  const K = (x, y) => Math.round(x * 20) + ',' + Math.round(y * 20);
  function UF() { const p = new Map(); const f = (a) => { if (!p.has(a)) p.set(a, a); let r = a; while (p.get(r) !== r) r = p.get(r); p.set(a, r); return r; }; return { f, u: (a, b) => { p.set(f(a), f(b)); }, keys: () => [...p.keys()] }; }
  const onSeg = (s, x, y) => { const e = 0.26; if (Math.abs(s[1] - s[3]) < e) return Math.abs(y - s[1]) < e && x >= Math.min(s[0], s[2]) - e && x <= Math.max(s[0], s[2]) + e; if (Math.abs(s[0] - s[2]) < e) return Math.abs(x - s[0]) < e && y >= Math.min(s[1], s[3]) - e && y <= Math.max(s[1], s[3]) + e; return false; };
  const segOf = (l) => [num(l, 'x1'), num(l, 'y1'), num(l, 'x2'), num(l, 'y2')];
  function connect(segs, pts) {
    const uf = UF();
    pts.forEach((p) => uf.f(K(p[0], p[1])));
    segs.forEach((s) => { const a = K(s[0], s[1]); uf.u(a, K(s[2], s[3])); pts.forEach((p) => { if (onSeg(s, p[0], p[1])) uf.u(a, K(p[0], p[1])); }); });
    // un bout de fil posé sur un autre fil
    segs.forEach((s) => { segs.forEach((t) => { if (s === t) return; if (onSeg(t, s[0], s[1])) uf.u(K(s[0], s[1]), K(t[0], t[1])); if (onSeg(t, s[2], s[3])) uf.u(K(s[2], s[3]), K(t[0], t[1])); }); });
    return uf;
  }

  // LAD : rend { els: [{kind, v|a,op,b, L, R, cx}], outs: [{kind, name, T, on}], eval(at) → [courant à chaque sortie], notes }
  function ladRead(svg) {
    const g = svg.firstElementChild, wires = [], els = [], outs = [], notes = [];
    let rail = null;
    [...g.children].forEach((k) => {
      if (k.tagName === 'line') { if (has(k, 'rail')) rail = segOf(k); else if (has(k, 'w')) wires.push(segOf(k)); return; }
      if (k.tagName !== 'g') return;
      const hit = k.querySelector('rect.hit');
      if (has(k, 'lad-el')) {
        const cx = num(hit, 'x') - 2, y = num(hit, 'y') - 2, wy = y + 40;
        const texts = [...k.querySelectorAll('text')], rs = k.querySelector('rect.sym');
        const opT = texts.find((t) => has(t, 'op')), opn = texts.filter((t) => has(t, 'opnd')).sort((a, b) => num(a, 'y') - num(b, 'y'));
        const e = { cx, L: [cx, wy], R: [cx + num(hit, 'width') + 4, wy], on: has(k, 'on') };
        if (rs) { e.kind = 'cmp'; e.op = opT ? (opT.textContent === '=' ? '==' : opT.textContent) : '?'; e.a = opn[0] ? opn[0].textContent : ''; e.b = opn[1] ? opn[1].textContent : ''; }
        else {
          const t = opT ? opT.textContent : '';
          const diag = [...k.querySelectorAll('line.sym')].some((l) => Math.abs(num(l, 'x1') - num(l, 'x2')) > 0.5);
          e.kind = t === 'NOT' ? 'not' : t === 'P' ? 'p' : t === 'N' ? 'n' : diag ? 'nc' : 'no';
          if (t && ['NOT', 'P', 'N'].indexOf(t) < 0) notes.push('symbole inconnu « ' + t + ' »');
          e.v = opn[0] ? opn[0].textContent : '';
          if ((t === 'P' || t === 'N') && diag) notes.push('front dessiné avec une barre de contact inversé');
        }
        els.push(e);
      } else if (has(k, 'lad-out')) {
        const x = num(hit, 'x') - 2, y = num(hit, 'y') - 2, wy = y + 40, box = k.querySelector('rect.box');
        const texts = [...k.querySelectorAll('text')], opT = texts.find((t) => has(t, 'op')), opn = texts.filter((t) => has(t, 'opnd'));
        if (box) outs.push({ kind: 'box', title: opT ? opT.textContent : '', T: [x, wy], on: has(k, 'on'), texts: texts.map((t) => t.textContent) });
        else { const t = opT ? opT.textContent : ''; outs.push({ kind: { '': 'coil', '/': 'ncoil', S: 'set', R: 'reset' }[t] || ('?' + t), name: opn[0] ? opn[0].textContent : '', T: [x, wy], on: has(k, 'on'), lamp: (() => { const l = k.querySelector('circle.lamp'); return l ? has(l, 'on') : null; })() }); }
      }
    });
    const pts = [];
    els.forEach((e) => { pts.push(e.L, e.R); }); outs.forEach((o) => pts.push(o.T));
    const segs = wires.slice(); if (rail) segs.push(rail);
    const uf = connect(segs, pts);
    const railKey = rail ? uf.f(K(rail[0], rail[1])) : null;
    els.sort((a, b) => a.cx - b.cx);
    const evalAt = (at) => {
      const pow = new Set(); if (railKey) pow.add(railKey);
      const edgeSeen = { n: 0 };
      els.forEach((e) => {
        const pin = pow.has(uf.f(K(e.L[0], e.L[1])));
        let o;
        if (e.kind === 'not') o = !pin;
        else if (e.kind === 'no') o = pin && !!at.bool(e.v);
        else if (e.kind === 'nc') o = pin && !at.bool(e.v);
        else if (e.kind === 'p' || e.kind === 'n') o = pin && !!at.edgeName(e.kind, e.v);
        else if (e.kind === 'cmp') o = pin && !!at.cmp(e);
        if (o) pow.add(uf.f(K(e.R[0], e.R[1])));
      });
      return outs.map((o) => pow.has(uf.f(K(o.T[0], o.T[1]))));
    };
    return { els, outs, evalAt, notes };
  }

  // FBD : rend { outs: [{kind, name, expr}], eval(at) → [valeur à chaque sortie], notes }
  function fbdRead(svg) {
    const g = svg.firstElementChild, notes = [];
    const leaves = [], boxes = [], negs = [], outs = [], segs = [];
    const walk = (node) => {
      [...node.children].forEach((k) => {
        if (k.tagName === 'line' && has(k, 'w')) { segs.push(segOf(k)); return; }
        if (k.tagName !== 'g') return;
        if (has(k, 'fbd-leaf')) { const t = k.querySelector('text.opnd') || [...k.querySelectorAll('text')].find((x) => has(x, 'opnd')); const l = k.querySelector('line'); const s = segOf(l); segs.push(s); leaves.push({ name: t ? t.textContent : '', P: [s[2], s[3]], on: has(l, 'on') }); return; }
        if (has(k, 'fbd-box')) {
          const r = k.querySelector('rect.box'), texts = [...k.querySelectorAll('text')], title = texts.find((x) => has(x, 'op'));
          const l = k.querySelector('line'), s = segOf(l); segs.push(s);
          boxes.push({ x: num(r, 'x'), y: num(r, 'y'), w: num(r, 'width'), h: num(r, 'height'), title: title ? title.textContent : '', labels: texts.filter((x) => has(x, 'pin')).map((x) => [x.textContent, num(x, 'y') - 4]), O: [s[0], s[1]], pins: [], on: has(l, 'on'), sel: has(k, 'sel') });
          return;
        }
        if (has(k, 'fbd-not')) { const c = k.querySelector('circle.neg'); negs.push([num(c, 'cx'), num(c, 'cy'), false]); return; }
        if (has(k, 'fbd-out')) {
          const r = k.querySelector('rect.box'); if (!r) return; // sortie en boîte : dessinée par le groupe lad-out voisin
          const texts = [...k.querySelectorAll('text')], t = texts.find((x) => has(x, 'op')), nm = texts.find((x) => has(x, 'opnd'));
          const tt = t ? t.textContent : '';
          outs.push({ kind: { '=': 'coil', '/=': 'ncoil', S: 'set', R: 'reset' }[tt] || ('?' + tt), name: nm ? nm.textContent : '', T: [num(r, 'x'), num(r, 'y') + num(r, 'height') / 2], lamp: (() => { const l = k.querySelector('circle.lamp'); return l ? has(l, 'on') : null; })() });
          return;
        }
        if (has(k, 'lad-out')) {
          const hit = k.querySelector('rect.hit'), x = num(hit, 'x') - 2, wy = num(hit, 'y') - 2 + 40, texts = [...k.querySelectorAll('text')], opT = texts.find((t) => has(t, 'op'));
          // le fil d'entrée de la boîte : de (x, wy) au bord de la boîte
          const l = [...k.querySelectorAll('line')].find((q) => Math.abs(num(q, 'x1') - x) < 0.3 && Math.abs(num(q, 'y1') - wy) < 0.3);
          if (l) segs.push(segOf(l));
          const bx = l ? num(l, 'x2') : x + 70;
          outs.push({ kind: 'box', title: opT ? opT.textContent : '', T: [bx, wy], on: has(k, 'on') });
          return;
        }
        if (!cls(k)) walk(k); // groupe des fils
      });
    };
    walk(g);
    const pts = [];
    leaves.forEach((l) => pts.push(l.P)); boxes.forEach((b) => pts.push(b.O)); outs.forEach((o) => pts.push(o.T));
    // broches des boîtes : tout bout de fil posé sur le bord gauche d'une boîte
    segs.forEach((s) => { [[s[0], s[1]], [s[2], s[3]]].forEach((p) => { boxes.forEach((b) => { if (Math.abs(p[0] - b.x) < 0.3 && p[1] > b.y - 0.3 && p[1] < b.y + b.h + 0.3 && !b.pins.some((q) => Math.abs(q.y - p[1]) < 0.3)) b.pins.push({ y: p[1], P: p }); }); }); });
    boxes.forEach((b) => { b.pins.sort((a, c) => a.y - c.y); b.pins.forEach((p) => pts.push(p.P)); });
    const uf = connect(segs, pts);
    // source de chaque fil
    const src = new Map();
    const setSrc = (P, s) => { const k = uf.f(K(P[0], P[1])); if (src.has(k)) notes.push('deux sources sur le même fil'); src.set(k, s); };
    leaves.forEach((l) => setSrc(l.P, { leaf: l })); boxes.forEach((b) => setSrc(b.O, { box: b }));
    const negAt = (P) => { const n = negs.find((q) => Math.abs(q[0] + 5 - P[0]) < 0.6 && Math.abs(q[1] - P[1]) < 0.6); if (n) n[2] = true; return !!n; };
    boxes.forEach((b) => b.pins.forEach((p) => { p.neg = negAt(p.P); p.src = src.get(uf.f(K(p.P[0], p.P[1]))); if (!p.src) notes.push('broche sans source'); }));
    outs.forEach((o) => { o.neg = negAt(o.T); o.src = src.get(uf.f(K(o.T[0], o.T[1]))); if (!o.src) notes.push('sortie sans source'); });
    negs.forEach((n) => { if (!n[2]) notes.push('rond d\'inversion posé sur aucune broche'); });
    const ev = (s, at) => {
      if (!s) return false;
      if (s.leaf) { const nm = s.leaf.name; if (nm === 'TRUE') return true; if (nm === 'FALSE') return false; return !!at.bool(nm); }
      const b = s.box, t = b.title, pv = (p) => { const v = ev(p.src, at); return p.neg ? !v : v; };
      if (t === '&') return b.pins.every(pv);
      if (t === '>=1') return b.pins.some(pv);
      if (t === 'X') return b.pins.map(pv).filter(Boolean).length % 2 === 1;
      if (t === 'P' || t === 'N') { const p = b.pins[0]; if (!p || !p.src || !p.src.leaf) { return false; } return !!at.edgeName(t.toLowerCase(), p.src.leaf.name); }
      if (/^CMP /.test(t)) { const op = t.slice(4), a = b.pins[0], c = b.pins[1]; if (!a || !c || !a.src.leaf || !c.src.leaf) return false; return !!at.cmp({ op, a: a.src.leaf.name, b: c.src.leaf.name }); }
      notes.push('boîte inconnue « ' + t + ' »'); return false;
    };
    boxes.forEach((b) => { if (/^CMP /.test(b.title)) { const l1 = b.labels.find((l) => l[0] === 'IN1'), l2 = b.labels.find((l) => l[0] === 'IN2'); if (!l1 || !l2 || b.pins.length !== 2 || Math.abs(l1[1] - b.pins[0].y) > 0.6 || Math.abs(l2[1] - b.pins[1].y) > 0.6) notes.push('IN1 / IN2 mal placés'); } });
    return { outs, leaves, boxes, notes, evalAt: (at) => outs.map((o) => { const v = ev(o.src, at); return o.neg ? !v : v; }) };
  }
  A.ladRead = ladRead; A.fbdRead = fbdRead;

  // ---------- Comparaison statique : dessin contre modèle, sur toutes les combinaisons ----------
  function atomsOf(nt) {
    const b = new Set(), e = new Set(), c = new Set();
    const walk = (list) => list.forEach((x) => { if (x.k === 'par') x.br.forEach(walk); else if (x.k === 'no' || x.k === 'nc') b.add(x.v); else if (x.k === 'p' || x.k === 'n') e.add(x.k + ':' + x.v); else if (x.k === 'cmp') c.add(x.a + ' ' + x.op + ' ' + x.b); });
    walk(nt.s);
    return [...b].map((v) => 'b:' + v).concat([...e].map((v) => 'e:' + v), [...c].map((v) => 'c:' + v));
  }
  function staticCheck(nt, k, r) {
    const L = window.__L, res = { lad: null, fbd: null, notes: [] };
    const bL = { lang: 'LAD', kind: 'OB', name: 'MAIN', iface: [], nets: [] }, bF = { lang: 'FBD', kind: 'OB', name: 'MAIN', iface: [], nets: [] };
    L.sel(null);
    const noLad = hasX(nt.s); // le schéma à contacts n'a pas de OU exclusif : seul le logigramme est relu
    const sF = L.atNetSvg(bF, nt, k, null, new Map()), RF = fbdRead(sF);
    const RL = noLad ? { notes: [], outs: [], evalAt: () => [] } : ladRead(L.atNetSvg(bL, nt, k, null, new Map()));
    RL.notes.forEach((n) => res.notes.push('LAD : ' + n)); RF.notes.forEach((n) => res.notes.push('FBD : ' + n));
    const atoms = atomsOf(nt), n = atoms.length, total = n <= 11 ? (1 << n) : 1500;
    const simple = nt.o.filter((o) => o.k !== 'box');
    // les sorties dessinées correspondent-elles à celles du modèle ?
    const want = nt.o.map((o) => (o.k === 'box' ? 'box' : o.k + ' ' + o.v));
    const gotL = RL.outs.map((o) => (o.kind === 'box' ? 'box' : o.kind + ' ' + o.name)), gotF = RF.outs.map((o) => (o.kind === 'box' ? 'box' : o.kind + ' ' + o.name));
    if (!noLad && want.join('|') !== gotL.join('|')) res.notes.push('LAD : sorties dessinées ' + gotL.join(', ') + ' au lieu de ' + want.join(', '));
    if (want.join('|') !== gotF.slice().sort().join('|') && want.slice().sort().join('|') !== gotF.slice().sort().join('|')) res.notes.push('FBD : sorties dessinées ' + gotF.join(', ') + ' au lieu de ' + want.join(', '));
    let dLpf = 0, dLst = 0, dFpf = 0, dFst = 0, ex = null;
    for (let m = 0; m < total; m++) {
      const bits = {}; atoms.forEach((a, i) => { bits[a] = n <= 11 ? (m >> i) & 1 : (r() < 0.5 ? 1 : 0); });
      const at = { bool: (v) => bits['b:' + v] || 0, edge: null, edgeName: (kd, v) => bits['e:' + kd + ':' + v] || 0, cmp: (e) => bits['c:' + e.a + ' ' + e.op + ' ' + e.b] || 0 };
      // dans le modèle, les fronts sont repérés par leur rang ; ici par leur nom (même valeur pour un même opérande)
      const names = []; const wk = (list) => list.forEach((x) => { if (x.k === 'par') x.br.forEach(wk); else if (x.k === 'p' || x.k === 'n') names.push(x.k + ':' + x.v); }); wk(nt.s);
      at.edge = (kd, v, i) => bits['e:' + names[i]] || 0;
      const pf = flowPF(nt.s, true, at, { n: 0 }), st = exprST(nt.s, at, { n: 0 });
      const l = RL.evalAt(at), f = RF.evalAt(at);
      const lv = l.length ? l[0] : null, fv = f.length ? f[0] : null;
      if (l.some((x) => x !== l[0]) || f.some((x) => x !== f[0])) { if (!res.notes.includes('sorties d\'un même réseau alimentées différemment')) res.notes.push('sorties d\'un même réseau alimentées différemment'); }
      if (lv !== null && lv !== pf) { dLpf++; } if (lv !== null && lv !== st) { dLst++; }
      if (fv !== null && fv !== pf) { dFpf++; } if (fv !== null && fv !== st) { dFst++; if (!ex) ex = { bits, st, fv }; }
    }
    res.lad = { vsPF: dLpf, vsST: dLst, total }; res.fbd = { vsPF: dFpf, vsST: dFst, total, ex };
    return res;
  }
  A.staticCheck = staticCheck;

  // ---------- Un cas complet : texte produit, exécution, affichage en direct ----------
  const HEAD = 'VAR\n' + MEMS.map((m) => '  ' + m + ' : BOOL;').join('\n') + '\n' + INTS.map((m) => '  ' + m + ' : INT;').join('\n') + '\nEND_VAR\n\n';
  A.netsText = (nets, lang) => HEAD + 'ORGANIZATION_BLOCK MAIN\n// @learnio ' + (lang || 'LAD') + '\nBEGIN\n// @reseaux ' + JSON.stringify(nets) + '\nEND_ORGANIZATION_BLOCK\n';
  A.caseNets = (seed, mode, cycles) => {
    const L = window.__L, r = A.rng(seed), nets0 = genNets(r, mode);
    const out = { seed, mode, findings: [] };
    const proj = L.atParse(A.netsText(nets0, /x$/.test(mode) ? 'FBD' : 'LAD'));
    const b = proj.blocks.find((x) => x.kind === 'OB');
    const nets = b.nets;
    if (JSON.stringify(nets) !== JSON.stringify(L.atCleanNets(nets0))) out.findings.push({ t: 'relecture', d: 'les réseaux relus diffèrent de ceux écrits' });
    L.proj(proj); L.cur(proj.blocks.indexOf(b));
    const text = L.atBuild(proj).text;
    out.text = text; out.nets = nets;
    const ld = A.load(text);
    if (!ld.ok) { out.findings.push({ t: 'refus', d: ld.msg }); return out; }
    // statique : dessin contre modèle
    nets.forEach((nt, k) => {
      const s = staticCheck(nt, k, r), nb = A.hasNotInBranch(nt);
      s.notes.forEach((n) => out.findings.push({ t: 'dessin', net: k, d: n }));
      if (s.lad.vsPF) out.findings.push({ t: 'dessin LAD ≠ règle du courant', net: k, d: s.lad.vsPF + '/' + s.lad.total, nb });
      if (s.fbd.vsPF) out.findings.push({ t: 'dessin LOG ≠ règle du courant', net: k, d: s.fbd.vsPF + '/' + s.fbd.total, nb });
      if (nb) out.notInBranch = (out.notInBranch || 0) + 1;
    });
    // dynamique
    A.start();
    const init = {}; INTS.forEach((nm) => { const v = Math.floor(r() * 4); init[nm] = v; A.write(nm, v); });
    const S1 = { env: Object.assign({}, init), edges: {}, rule: 'ST' }, S2 = { env: Object.assign({}, init), edges: {}, rule: 'PF' };
    const bt = Array(A.NB).fill(0); let pot = 0, badST = null, badPF = null;
    const names = BOOLS_IN.concat(LAMPS, MEMS, INTS, ['D0', 'P0']);
    for (let c = 0; c < cycles; c++) {
      for (let i = 0; i < A.NB; i++) if (r() < 0.3) { bt[i] = bt[i] ? 0 : 1; A.btn(i, bt[i]); }
      if (r() < 0.2) { pot = Math.floor(r() * 4); A.pot(pot); }
      [S1, S2].forEach((S) => { BOOLS_IN.forEach((nm, i) => { S.env[nm] = bt[i]; }); S.env.P0 = pot; });
      A.step(1);
      if (A.runErr()) { out.findings.push({ t: 'erreur en marche', d: A.err(), cycle: c }); break; }
      const core = A.vals();
      const r1 = refCycle(nets, S1), r2 = refCycle(nets, S2);
      for (const nm of names) {
        const cv = core[nm] || 0;
        if (!badST && cv !== (S1.env[nm] || 0)) badST = { cycle: c, name: nm, core: cv, ref: S1.env[nm] || 0 };
        if (!badPF && cv !== (S2.env[nm] || 0)) badPF = { cycle: c, name: nm, core: cv, ref: S2.env[nm] || 0 };
      }
      // affichage en direct : ce que montre le dessin à l'entrée de chaque sortie, avec les valeurs de fin de cycle
      if (!badPF && (c % 5 === 4 || c < 3)) {
        const live = L.atLive(b);
        const stL = new Map(); stL.edge = 0; const stF = new Map(); stF.edge = 0;
        let gk = 0;
        nets.forEach((nt, k) => {
          const bL = Object.assign({}, b, { lang: 'LAD' }), bF = Object.assign({}, b, { lang: 'FBD' });
          const noLad = hasX(nt.s);
          const sL = L.atNetSvg(bL, nt, k, live, stL), sF = L.atNetSvg(bF, nt, k, live, stF);
          const RL = noLad ? { outs: [] } : ladRead(sL);
          // valeurs de fin de cycle, fronts de ce cycle (lus dans le cœur, comme l'affichage)
          const edgeVals = []; const wk = (list) => list.forEach((x) => { if (x.k === 'par') x.br.forEach(wk); else if (x.k === 'p' || x.k === 'n') { gk++; edgeVals.push(core['_MAIN_F' + gk + '.Q'] || 0); } }); wk(nt.s);
          const numv = (v) => (/^-?\d+$/.test(v) ? parseInt(v, 10) : (core[v] || 0));
          const at = { bool: (v) => core[v] || 0, edge: (kd, v, i) => edgeVals[i], cmp: (e) => cmpOf(e.op, numv(e.a), numv(e.b)) };
          const st = exprST(nt.s, at, { n: 0 }), pf = flowPF(nt.s, true, at, { n: 0 });
          const shownL = RL.outs.length ? RL.outs[0].on : null;
          // FBD : fil d'arrivée allumé, corrigé du rond d'inversion posé sur la broche de sortie
          const gw = [...sF.firstElementChild.children].find((x) => x.tagName === 'g' && !cls(x));
          const first = gw ? gw.querySelector('line') : null;
          const RF = fbdRead(sF);
          const shownF = first && RF.outs.length ? (has(first, 'on') !== RF.outs[0].neg) : null;
          if (shownL !== null && shownL !== pf) out.findings.push({ t: 'direct LAD ≠ exécuté', net: k, cycle: c, shown: shownL, st, pf, nb: A.hasNotInBranch(nt) });
          if (shownF !== null && shownF !== pf) out.findings.push({ t: 'direct LOG ≠ exécuté', net: k, cycle: c, shown: shownF, st, pf });
          // voyant d'une bobine : la valeur de la variable
          RL.outs.forEach((o) => { if (o.kind !== 'box' && o.lamp !== null && o.lamp !== !!(core[o.name])) out.findings.push({ t: 'voyant LAD faux', net: k, cycle: c, name: o.name }); });
        });
      }
    }
    if (badPF) out.findings.push({ t: 'exécution ≠ règle du courant', d: badPF, alsoST: !!badST });
    out.badPF = badPF;
    return out;
  };

  // ---------- Changement de porte (& / >=1 / X) dans le logigramme ----------
  // Trois lectures : (1) le dessin d'avant, où la boîte choisie est renommée à la main ; (2) le dessin d'après ;
  // (3) le modèle d'après, par l'évaluateur de référence. Elles doivent donner la même table de vérité.
  const SYM = { and: '&', or: '>=1', xor: 'X' };
  A.caseGate = (seed) => {
    const L = window.__L, r = A.rng(seed), out = { seed, findings: [] };
    const withNot = r() < 0.45;
    const opt = { readable: BOOLS_IN.concat(MEMS), not: withNot, edges: r() < 0.5, cmp: r() < 0.5, xor: true };
    const s0 = genList(r, opt, 0, 2 + Math.floor(r() * 3));
    const proj = L.atParse(A.netsText([{ t: '', c: '', s: s0, o: [{ k: 'coil', v: 'L0' }] }], 'FBD'));
    const b = proj.blocks.find((x) => x.kind === 'OB'), nt = b.nets[0];
    L.proj(proj); L.cur(proj.blocks.indexOf(b));
    const bF = { lang: 'FBD', kind: 'OB', name: 'MAIN', iface: [], nets: [] };
    // les portes du réseau, lues sur l'arbre du dessin
    const gates = [], seen = new Set();
    const walk = (n) => {
      if (n.t === 'and' || n.t === 'or' || n.t === 'xor') {
        const sel = n.t === 'and' ? (n.gpin ? null : { gate: { l: n.gl, e: n.ge } }) : { path: n.path };
        const key = JSON.stringify(sel);
        if (sel && !seen.has(key)) { seen.add(key); gates.push({ sel, t: n.t }); }
      }
      if (n.ch) n.ch.forEach(walk);
    };
    walk(L.atFnode(nt.s, [], null, { n: 0 }));
    if (!gates.length) { out.skip = 'aucune porte'; return out; }
    const groups = gates.filter((x) => x.t !== 'and');
    const g = groups.length && r() < 0.6 ? pick(r, groups) : pick(r, gates), kind = pick(r, ['and', 'or', 'xor'].filter((x) => x !== g.t));
    out.from = g.t; out.to = kind; out.net = nt.s; out.hasNot = JSON.stringify(nt.s).indexOf('"not"') >= 0;
    // (1) dessin d'avant, porte choisie renommée
    L.sel(Object.assign({ net: 0 }, g.sel));
    const R0 = fbdRead(L.atNetSvg(bF, nt, 0, null, new Map()));
    L.sel(null);
    const chosen = R0.boxes.filter((x) => x.sel);
    if (!chosen.length || chosen.some((x) => x.title !== SYM[g.t])) { out.findings.push({ t: 'porte choisie mal montrée', d: chosen.map((x) => x.title).join(',') + ' pour ' + SYM[g.t] }); return out; }
    chosen.forEach((x) => { x.title = SYM[kind]; });
    const res = L.atGateTry(nt, Object.assign({ net: 0 }, g.sel), kind);
    if (res.why) {
      out.refused = res.why;
      // un refus n'est légitime que si un NOT est en jeu ou si une limite du réseau est dépassée
      if (!out.hasNot && !/au plus|niveaux/.test(res.why)) out.findings.push({ t: 'refus sans raison', d: res.why });
      return out;
    }
    if (res.same || !res.s) { out.findings.push({ t: 'changement sans effet', d: JSON.stringify(res).slice(0, 200) }); return out; }
    const nt2 = { t: '', c: '', s: res.s, o: nt.o };
    if (JSON.stringify(L.atCleanNets([nt2])[0].s) !== JSON.stringify(res.s)) out.findings.push({ t: 'relecture', d: 'le réseau changé ne se relit pas tel quel' });
    // (2) dessin d'après, avec la nouvelle sélection : elle doit montrer une porte du type demandé
    L.sel(Object.assign({ net: 0 }, res.sel));
    const R1 = fbdRead(L.atNetSvg(bF, nt2, 0, null, new Map()));
    L.sel(null);
    R1.notes.forEach((n) => out.findings.push({ t: 'dessin', d: n }));
    const now = R1.boxes.filter((x) => x.sel);
    if (res.sel && (res.sel.gate || res.sel.path) && (!now.length || now.some((x) => x.title !== SYM[kind]))) out.findings.push({ t: 'sélection après changement', d: now.map((x) => x.title).join(',') + ' au lieu de ' + SYM[kind] });
    // (3) tables de vérité
    const atoms = [...new Set(atomsOf(nt).concat(atomsOf(nt2)))], n = atoms.length, total = n <= 11 ? (1 << n) : 2000;
    const names = (list) => { const o = []; const wk = (l) => l.forEach((x) => { if (x.k === 'par') x.br.forEach(wk); else if (x.k === 'p' || x.k === 'n') o.push(x.k + ':' + x.v); }); wk(list); return o; };
    const nm2 = names(nt2.s);
    let dDraw = 0, dModel = 0, dWrong = 0;
    // essai de sensibilité : la troisième porte, à la place de celle demandée, doit se voir
    const third = ['and', 'or', 'xor'].find((x) => x !== g.t && x !== kind);
    for (let m = 0; m < total; m++) {
      const bits = {}; atoms.forEach((a, i) => { bits[a] = n <= 11 ? (m >> i) & 1 : (r() < 0.5 ? 1 : 0); });
      const at = { bool: (v) => bits['b:' + v] || 0, edgeName: (kd, v) => bits['e:' + kd + ':' + v] || 0, cmp: (e) => bits['c:' + e.a + ' ' + e.op + ' ' + e.b] || 0, edge: (kd, v, i) => bits['e:' + nm2[i]] || 0 };
      const want = R0.evalAt(at)[0], got = R1.evalAt(at)[0], model = flowPF(nt2.s, true, at, { n: 0 });
      if (want !== got) dDraw++;
      if (want !== model) dModel++;
      chosen.forEach((x) => { x.title = SYM[third]; }); if (R0.evalAt(at)[0] !== got) dWrong++; chosen.forEach((x) => { x.title = SYM[kind]; });
    }
    if (dDraw) out.findings.push({ t: 'porte changée : dessin d\'après ≠ dessin voulu', d: dDraw + '/' + total });
    if (dModel) out.findings.push({ t: 'porte changée : modèle d\'après ≠ dessin voulu', d: dModel + '/' + total });
    out.wrongSeen = dWrong > 0;
    return out;
  };
})();
