  // ---------- Atelier : éditeur de réseaux, en schéma à contacts (LAD) ou en logigramme (FBD) ----------
  // Le même modèle sert aux deux langages : un réseau est une suite d'éléments en série (avec des branches
  // parallèles) qui commande une ou plusieurs sorties. On sélectionne un élément, puis on choisit une instruction :
  // elle se place après la sélection. Les réglages de l'élément choisi sont dans la barre de propriétés.
  const AT_SVGNS = 'http://www.w3.org/2000/svg';
  function atSv(tag, attrs, parent, text) {
    const e = document.createElementNS(AT_SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, String(attrs[k])));
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const LCW = 104, LRH = 76, LWY = 40; // largeur d'un élément, hauteur d'une ligne, hauteur du fil dans la ligne
  let atSel = null; // { net } | { net, path } | { net, out }
  const atSamePath = (a, b) => a && b && a.length === b.length && a.every((x, k) => x === b[k]);

  // Liste qui contient l'élément au chemin p, et sa place : [i] = s[i] ; [i, b, j] = s[i].br[b][j]...
  function atListOf(nt, p) {
    let list = nt.s;
    for (let k = 0; k < p.length - 1; k += 2) { const e = list[p[k]]; if (!e || e.k !== 'par') return null; list = e.br[p[k + 1]]; if (!list) return null; }
    return { list, idx: p[p.length - 1] };
  }
  const atElemAt = (nt, p) => { const r = atListOf(nt, p); return r ? r.list[r.idx] : null; };

  // ---------- Taille et dessin LAD ----------
  function atLsize(list) {
    let w = 0, h = 1;
    list.forEach((e) => { if (e.k === 'par') { const s2 = e.br.map(atLsize); w += Math.max(...s2.map((x) => x.w)); h = Math.max(h, s2.reduce((a, x) => a + x.h, 0)); } else { w += 1; } });
    return { w, h };
  }
  const AT_BOX_ROWS = (o) => (o.k !== 'box' ? 1 : o.f === 'CALL' ? Math.max(2, Math.ceil((atCallParams(o).length + 2) * 22 / LRH)) : 2);
  function atCallParams(o) { const b = atProj.blocks.find((x) => x.name === o.b); return b ? b.iface.filter((d) => d.s !== 'STAT' && d.s !== 'TEMP') : []; }

  // live : { val(opnd) → nombre|null, edge(k) → bool|null } ou null hors visualisation
  function atLflow(list, pin, live, path, st) {
    let p = pin;
    list.forEach((e, i) => {
      const me = path.concat([i]);
      if (e.k === 'par') {
        let any = false;
        e.br.forEach((b, bi) => { if (atLflow(b, p, live, me.concat([bi]), st)) any = true; });
        st.set(me.join(','), { pin: p, pout: any }); p = any; return;
      }
      let out2 = p;
      if (live) {
        if (e.k === 'not') out2 = !p;
        else if (e.k === 'p' || e.k === 'n') { st.edge++; const q = live.edge(st.edge); out2 = p && !!q; }
        else if (e.k === 'cmp') {
          const a = live.val(e.a), b = live.val(e.b);
          const r = a == null || b == null ? false : { '==': a === b, '<>': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[e.op];
          out2 = p && r;
        } else { const v = live.val(e.v); out2 = p && (v == null ? false : e.k === 'nc' ? !v : !!v); }
      }
      st.set(me.join(','), { pin: p, pout: out2 }); p = out2;
    });
    return p;
  }
  function atLdraw(g, list, x, y, W, path, st, live, onPick) {
    let cx = x;
    const on = (k) => (live ? (st.get(k) || {}) : {});
    list.forEach((e, i) => {
      const me = path.concat([i]), key = me.join(','), s0 = on(key);
      const sel = atSel && atSel.net === atNetCur && atSel.path && atSamePath(atSel.path, me);
      if (e.k === 'par') {
        const sizes = e.br.map(atLsize), w = Math.max(...sizes.map((z) => z.w));
        let by = y;
        const gp = atSv('g', { class: 'lad-par' + (sel ? ' sel' : ''), 'data-p': key }, g);
        e.br.forEach((b, bi) => {
          const bon = live && s0.pin;
          if (bi > 0) atSv('line', { x1: cx, y1: y + LWY, x2: cx, y2: by + LWY, class: 'w' + (bon ? ' on' : '') }, g);
          const bw = sizes[bi].w;
          atLdraw(g, b, cx, by, bw, me.concat([bi]), st, live, onPick);
          const bend = live && (atLflowEnd(st, me.concat([bi]), b, s0.pin));
          if (bw < w) atSv('line', { x1: cx + bw * LCW, y1: by + LWY, x2: cx + w * LCW, y2: by + LWY, class: 'w' + (bend ? ' on' : '') }, g);
          if (bi > 0) atSv('line', { x1: cx + w * LCW, y1: y + LWY, x2: cx + w * LCW, y2: by + LWY, class: 'w' + (bend ? ' on' : '') }, g);
          by += sizes[bi].h * LRH;
        });
        // Poignée de la branche : toucher le nœud de gauche sélectionne tout le groupe parallèle
        const hd = atSv('circle', { cx, cy: y + LWY, r: 7, class: 'lad-node' }, gp);
        hd.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: me }); });
        cx += w * LCW; return;
      }
      const ge = atSv('g', { class: 'lad-el' + (sel ? ' sel' : '') + (live && s0.pout ? ' on' : ''), 'data-p': key }, g);
      atSv('rect', { x: cx + 2, y: y + 2, width: LCW - 4, height: LRH - 4, rx: 6, class: 'hit' }, ge);
      const win = live && s0.pin, wout = live && s0.pout, wy = y + LWY;
      atSv('line', { x1: cx, y1: wy, x2: cx + 36, y2: wy, class: 'w' + (win ? ' on' : '') }, ge);
      atSv('line', { x1: cx + 68, y1: wy, x2: cx + LCW, y2: wy, class: 'w' + (wout ? ' on' : '') }, ge);
      if (e.k === 'cmp') {
        atSv('rect', { x: cx + 30, y: wy - 16, width: 44, height: 32, rx: 3, class: 'sym' }, ge);
        atSv('text', { x: cx + 52, y: wy + 5, class: 'op mid' }, ge, e.op === '==' ? '=' : e.op);
        atSv('text', { x: cx + LCW / 2, y: y + 13, class: 'opnd mid' + (e.a ? '' : ' miss') }, ge, e.a || '<??.?>');
        atSv('text', { x: cx + LCW / 2, y: wy + 31, class: 'opnd mid' + (e.b ? '' : ' miss') }, ge, e.b || '<??.?>');
        if (live) { const a = live.val(e.a), b = live.val(e.b); atSv('text', { x: cx + LCW - 4, y: y + 13, class: 'lv end' }, ge, a == null ? '' : String(a)); atSv('text', { x: cx + LCW - 4, y: wy + 31, class: 'lv end' }, ge, b == null ? '' : String(b)); }
        atSv('line', { x1: cx + 36, y1: wy, x2: cx + 30, y2: wy, class: 'w' }, ge); atSv('line', { x1: cx + 74, y1: wy, x2: cx + 68, y2: wy, class: 'w' }, ge);
      } else {
        atSv('line', { x1: cx + 38, y1: wy - 14, x2: cx + 38, y2: wy + 14, class: 'sym' }, ge);
        atSv('line', { x1: cx + 66, y1: wy - 14, x2: cx + 66, y2: wy + 14, class: 'sym' }, ge);
        if (e.k === 'nc') atSv('line', { x1: cx + 43, y1: wy + 12, x2: cx + 61, y2: wy - 12, class: 'sym' }, ge);
        if (e.k === 'p' || e.k === 'n') atSv('text', { x: cx + 52, y: wy + 5, class: 'op mid' }, ge, e.k.toUpperCase());
        if (e.k === 'not') atSv('text', { x: cx + 52, y: wy + 4, class: 'op mid sm' }, ge, 'NOT');
        if (e.k !== 'not') atSv('text', { x: cx + LCW / 2, y: y + 15, class: 'opnd mid' + (e.v ? '' : ' miss') }, ge, e.v || '<??.?>');
        if (live && e.k !== 'not') { const v = live.val(e.v); if (v != null && !(v === 0 || v === 1)) atSv('text', { x: cx + LCW / 2, y: wy + 30, class: 'lv mid' }, ge, String(v)); }
      }
      atTip(ge, e.k === 'cmp' ? [e.a, e.b] : [e.v]);
      ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: me }); });
      cx += LCW;
    });
    if (cx < x + W * LCW) atSv('line', { x1: cx, y1: y + LWY, x2: x + W * LCW, y2: y + LWY, class: 'w' + (live && atLflowEndList(st, path, list) ? ' on' : '') }, g);
  }
  // Courant à la sortie d'une liste (fin de branche)
  function atLflowEndList(st, path, list) { if (!list.length) { const k = path.join(','); return k ? false : false; } const r = st.get(path.concat([list.length - 1]).join(',')); return r ? r.pout : false; }
  function atLflowEnd(st, path, list, pin) { if (!list.length) return pin; const r = st.get(path.concat([list.length - 1]).join(',')); return r ? r.pout : false; }

  function atLout(g, o, x, y, rlo, live, onPick, k) {
    const sel = atSel && atSel.net === atNetCur && atSel.out === k, ge = atSv('g', { class: 'lad-out' + (sel ? ' sel' : '') + (live && rlo ? ' on' : ''), 'data-o': k }, g), wy = y + LWY;
    ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ out: k }); });
    if (o.k !== 'box') {
      atSv('rect', { x: x + 2, y: y + 2, width: LCW - 4, height: LRH - 4, rx: 6, class: 'hit' }, ge);
      atSv('line', { x1: x, y1: wy, x2: x + 36, y2: wy, class: 'w' + (live && rlo ? ' on' : '') }, ge);
      atSv('path', { d: 'M' + (x + 44) + ' ' + (wy - 13) + ' Q' + (x + 34) + ' ' + wy + ' ' + (x + 44) + ' ' + (wy + 13), class: 'sym' }, ge);
      atSv('path', { d: 'M' + (x + 60) + ' ' + (wy - 13) + ' Q' + (x + 70) + ' ' + wy + ' ' + (x + 60) + ' ' + (wy + 13), class: 'sym' }, ge);
      const t = { coil: '', ncoil: '/', set: 'S', reset: 'R' }[o.k];
      if (t) atSv('text', { x: x + 52, y: wy + 5, class: 'op mid' }, ge, t);
      atSv('text', { x: x + 52, y: y + 15, class: 'opnd mid' + (o.v ? '' : ' miss') }, ge, o.v || '<??.?>');
      atTip(ge, [o.v]);
      if (live) { const v = live.val(o.v); atSv('circle', { cx: x + 90, cy: wy, r: 4, class: 'lamp' + (v ? ' on' : '') }, ge); }
      return 1;
    }
    const spec = AT_BOX[o.f], ins = o.f === 'CALL' ? atCallParams(o).filter((d) => d.s !== 'OUT').map((d) => d.n) : spec.ins;
    const outs = o.f === 'CALL' ? atCallParams(o).filter((d) => d.s === 'OUT').map((d) => d.n) : (spec.q ? ['Q'] : []).concat(spec.outs);
    const rows = Math.max(ins.length + 1, outs.length + 1), bh = 26 + rows * 22, bx = x + 70, bw = 120;
    atSv('rect', { x: x + 2, y: y + 2, width: 2 * LCW + 60, height: Math.max(LRH, bh + 26) - 4, rx: 6, class: 'hit' }, ge);
    atSv('line', { x1: x, y1: wy, x2: bx, y2: wy, class: 'w' + (live && rlo ? ' on' : '') }, ge);
    atSv('rect', { x: bx, y: wy - 18, width: bw, height: bh, rx: 3, class: 'box' }, ge);
    const title = o.f === 'CALL' ? (o.b || '???') : o.f === 'CALC' ? 'CALCULATE' : o.f;
    atSv('text', { x: bx + bw / 2, y: wy - 24, class: 'opnd mid' + ((o.f === 'CALL' && !o.b) || (spec.inst && !o.i) ? ' miss' : '') }, ge, spec.inst || (o.f === 'CALL' && atBlockKind(o.b) === 'FB') ? (o.i || '<instance>') : '');
    atSv('text', { x: bx + bw / 2, y: wy - 3, class: 'op mid' }, ge, title);
    atSv('text', { x: bx + 6, y: wy + 19, class: 'pin' }, ge, spec.inst ? (o.f === 'CTU' ? 'CU' : o.f === 'CTD' ? 'CD' : 'IN') : 'EN');
    ins.forEach((n2, j) => {
      const py = wy + 19 + (j + 1) * 22;
      atSv('text', { x: bx + 6, y: py, class: 'pin' }, ge, n2);
      atSv('line', { x1: bx - 10, y1: py - 4, x2: bx, y2: py - 4, class: 'w' }, ge);
      atSv('text', { x: bx - 12, y: py, class: 'pv end' + (o.p[n2] ? '' : ' miss') }, ge, o.p[n2] || '…');
    });
    outs.forEach((n2, j) => {
      const py = wy + 19 + j * 22, v = n2 === 'Q' ? o.q : o.p[n2];
      atSv('text', { x: bx + bw - 6, y: py, class: 'pin end' }, ge, n2);
      atSv('line', { x1: bx + bw, y1: py - 4, x2: bx + bw + 10, y2: py - 4, class: 'w' }, ge);
      atSv('text', { x: bx + bw + 12, y: py, class: 'pv' }, ge, v || '');
      if (live && v) { const lv = live.val(v); if (lv != null) atSv('text', { x: bx + bw + 12, y: py + 12, class: 'lv' }, ge, String(lv)); }
    });
    if (live && spec.inst && o.i) { const q = live.val(o.i + '.Q'); atSv('circle', { cx: bx + bw - 30, cy: wy + 15, r: 4, class: 'lamp' + (q ? ' on' : '') }, ge); }
    return Math.ceil((bh + 26) / LRH);
  }
  const atBlockKind = (n) => { const b = atProj && atProj.blocks.find((x) => x.name === n); return b ? b.kind : ''; };

  // ---------- Logigramme (FBD) : le même réseau dessiné en boîtes & / >=1 ----------
  // Nœud : { t: 'leaf', v, neg, path } | { t: 'and'|'or', ch, neg, path } | { t: 'box', label, ch, labels, path }
  function atFnode(list, path) {
    let acc = null;
    list.forEach((e, i) => {
      const me = path.concat([i]);
      if (e.k === 'not') { if (acc) acc = Object.assign({}, acc, { neg: !acc.neg, path: acc.path || me }); else acc = { t: 'leaf', v: 'TRUE', neg: true, path: me }; return; }
      let n;
      if (e.k === 'no' || e.k === 'nc') n = { t: 'leaf', v: e.v, neg: e.k === 'nc', path: me };
      else if (e.k === 'p' || e.k === 'n') n = { t: 'box', label: e.k.toUpperCase(), ch: [{ t: 'leaf', v: e.v, path: me }], labels: [''], path: me };
      else if (e.k === 'cmp') n = { t: 'box', label: e.op === '==' ? 'CMP ==' : 'CMP ' + e.op, ch: [{ t: 'leaf', v: e.a, path: me }, { t: 'leaf', v: e.b, path: me }], labels: ['IN1', 'IN2'], path: me };
      else if (e.k === 'par') n = { t: 'or', ch: e.br.map((b, bi) => atFnode(b, me.concat([bi]))), path: me };
      if (!acc) acc = n;
      else if (acc.t === 'and' && !acc.neg) acc.ch.push(n);
      else acc = { t: 'and', ch: [acc, n] };
    });
    return acc || { t: 'leaf', v: 'TRUE', neg: false, path: null };
  }
  const F_ROW = 30, F_LEAF = 118, F_BOX = 56, F_GAP = 26;
  const atFh = (n) => (n.t === 'leaf' ? 1 : Math.max(2, n.ch.reduce((a, c) => a + atFh(c), 0)));
  const atFw = (n) => (n.t === 'leaf' ? F_LEAF : F_BOX + F_GAP + Math.max(...n.ch.map(atFw)));
  // Valeur d'un nœud en visualisation (null : inconnue)
  function atFval(n, live, st) {
    let v;
    if (n.t === 'leaf') { v = n.v === 'TRUE' ? 1 : live.val(n.v); v = v == null ? null : !!v; }
    else if (n.t === 'box') {
      if (n.label === 'P' || n.label === 'N') { st.edge++; v = !!live.edge(st.edge); }
      else { const a = live.val(n.ch[0].v), b = live.val(n.ch[1].v), op = n.label.slice(4); v = a == null || b == null ? null : { '==': a === b, '<>': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[op]; }
    } else { const vs = n.ch.map((c) => atFval(c, live, st)); v = n.t === 'and' ? vs.every((x) => x) : vs.some((x) => x); }
    if (v != null && n.neg) v = !v;
    n.lv = v; return v;
  }
  // Dessine le nœud ; xr = bord droit (sortie), yt = haut. Rend l'ordonnée de la sortie.
  function atFdraw(g, n, xr, yt, live, onPick) {
    const h = atFh(n) * F_ROW, cls = (v) => 'w' + (live && v ? ' on' : '');
    if (n.t === 'leaf') {
      const y = yt + F_ROW / 2 + 4, sel = atSel && atSel.net === atNetCur && atSel.path && n.path && atSamePath(atSel.path, n.path);
      const ge = atSv('g', { class: 'fbd-leaf' + (sel ? ' sel' : '') }, g);
      atSv('rect', { x: xr - F_LEAF, y: yt + 2, width: F_LEAF, height: F_ROW - 4, rx: 4, class: 'hit' }, ge);
      atSv('text', { x: xr - 14, y: y - 3, class: 'opnd end' + (n.v ? '' : ' miss') }, ge, n.v || '<??.?>');
      atSv('line', { x1: xr - 12, y1: y, x2: xr, y2: y, class: cls(n.lv) }, ge);
      if (n.path) ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.path }); });
      return y;
    }
    const bx = xr - F_BOX, sel = atSel && atSel.net === atNetCur && atSel.path && n.path && n.t !== 'and' && atSamePath(atSel.path, n.path);
    const ge = atSv('g', { class: 'fbd-box' + (sel ? ' sel' : '') }, g);
    atSv('rect', { x: bx, y: yt + 4, width: F_BOX - 8, height: h - 8, rx: 3, class: 'box' }, ge);
    atSv('text', { x: bx + (F_BOX - 8) / 2, y: yt + 20, class: 'op mid' + (n.label && n.label.length > 2 ? ' sm' : '') }, ge, n.t === 'and' ? '&' : n.t === 'or' ? '>=1' : n.label);
    let cy = yt;
    n.ch.forEach((c, j) => {
      const ch = atFh(c) * F_ROW, yo = atFdraw(g, c, bx - F_GAP, cy, live, onPick);
      const pinY = c.t === 'leaf' ? yo : yt + 30 + j * 18;
      atSv('polyline', { points: (bx - F_GAP) + ',' + yo + ' ' + (bx - 10) + ',' + yo + ' ' + (bx - 10) + ',' + pinY + ' ' + bx + ',' + pinY, class: cls(c.lv), fill: 'none' }, g);
      if (c.neg) atSv('circle', { cx: bx - 4, cy: pinY, r: 4, class: 'neg' }, g);
      if (n.labels) atSv('text', { x: bx + 3, y: pinY + 4, class: 'pin sm' }, ge, n.labels[j]);
      cy += ch;
    });
    const oy = yt + Math.min(h / 2, 40);
    atSv('line', { x1: xr - 8, y1: oy, x2: xr, y2: oy, class: cls(n.lv) }, ge);
    if (n.path && n.t !== 'and') ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.path }); });
    return oy;
  }
  function atFout(g, o, x, y, live, rlo, onPick, k) {
    const sel = atSel && atSel.net === atNetCur && atSel.out === k, ge = atSv('g', { class: 'fbd-out' + (sel ? ' sel' : '') }, g);
    ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ out: k }); });
    if (o.k !== 'box') {
      atSv('rect', { x, y: y + 4, width: 120, height: F_ROW * 2 - 8, rx: 4, class: 'hit' }, ge);
      atSv('text', { x: x + 34, y: y + 16, class: 'opnd mid' + (o.v ? '' : ' miss') }, ge, o.v || '<??.?>');
      atSv('rect', { x: x + 12, y: y + 22, width: 44, height: 30, rx: 3, class: 'box' }, ge);
      atSv('text', { x: x + 34, y: y + 42, class: 'op mid' }, ge, { coil: '=', ncoil: '=', set: 'S', reset: 'R' }[o.k]);
      if (o.k === 'ncoil') atSv('circle', { cx: x + 8, cy: y + 37, r: 4, class: 'neg' }, ge);
      if (live) { const v = live.val(o.v); atSv('circle', { cx: x + 68, cy: y + 37, r: 4, class: 'lamp' + (v ? ' on' : '') }, ge); }
      return 2;
    }
    // Les boîtes (temporisations, compteurs, calculs, appels) ont le même dessin qu'en LAD
    const r = atLout(g, o, x, y - 6, rlo, live, onPick, k);
    return Math.ceil(r * LRH / F_ROW);
  }

  // ---------- Un réseau dans la page ----------
  // Réseau en cours de dessin : l'élément choisi n'est mis en avant que dans son propre réseau
  let atNetCur = -1;
  function atNetSvg(b, nt, k, live, st) {
    atNetCur = k;
    const lad = b.lang === 'LAD', svg = atSv('svg', { class: 'net-svg', role: 'img', 'aria-label': 'Réseau ' + (k + 1) });
    const g = atSv('g', null, svg);
    const pick = (what) => { atSel = Object.assign({ net: k }, what); atRender(); };
    svg.addEventListener('click', () => { atSel = { net: k }; atRender(); });
    atDropTarget(svg, k);
    let W, H;
    if (lad) {
      const sz = atLsize(nt.s), sw = Math.max(sz.w, nt.s.length ? 0 : 1);
      atSv('line', { x1: 8, y1: 4, x2: 8, y2: Math.max(sz.h, 1) * LRH, class: 'rail' }, g);
      const rlo = live ? atLflow(nt.s, true, live, [], st) : false;
      atLdraw(g, nt.s, 8, 0, sw, [], st, live, pick);
      if (!nt.s.length) { const hint = atSv('text', { x: 20, y: LWY - 8, class: 'hintsvg' }, g, nt.o.length ? '' : 'Réseau vide : choisissez une instruction'); hint.addEventListener('click', () => pick({})); }
      let ox = 8 + sw * LCW, oy = 0, rows = Math.max(sz.h, 1);
      const xs = ox + 24;
      atSv('line', { x1: ox, y1: LWY, x2: xs, y2: LWY, class: 'w' + (live && rlo ? ' on' : '') }, g);
      nt.o.forEach((o, j) => {
        if (j > 0) atSv('line', { x1: xs, y1: LWY, x2: xs, y2: oy + LWY, class: 'w' + (live && rlo ? ' on' : '') }, g);
        oy += atLout(g, o, xs, oy, rlo, live, pick, j) * LRH;
      });
      if (!nt.o.length) atSv('text', { x: xs + 8, y: LWY + 5, class: 'hintsvg' }, g, '→ ajoutez une bobine ou une boîte');
      rows = Math.max(rows, Math.ceil(oy / LRH));
      W = xs + 2 * LCW + 180; H = rows * LRH + 8;
    } else {
      const root = atFnode(nt.s, []);
      let rlo = false;
      if (live) { rlo = atFval(root, live, st); }
      const wr = atFw(root), xr = 12 + wr, hh = atFh(root) * F_ROW;
      const oy = nt.s.length ? atFdraw(g, root, xr, 0, live, pick) : F_ROW / 2;
      if (!nt.s.length) atSv('text', { x: 14, y: F_ROW / 2 + 4, class: 'hintsvg' }, g, 'Entrées : choisissez une instruction');
      const xs = xr + 30;
      let y = 0;
      atSv('line', { x1: xr, y1: oy, x2: xs, y2: oy, class: 'w' + (live && rlo ? ' on' : '') }, g);
      nt.o.forEach((o, j) => {
        const yy = y + (o.k === 'box' ? 24 : 0), pin = o.k === 'box' ? yy - 6 + LWY : yy + 37;
        atSv('polyline', { points: xs + ',' + oy + ' ' + xs + ',' + pin + ' ' + (xs + 12) + ',' + pin, fill: 'none', class: 'w' + (live && rlo ? ' on' : '') }, g);
        y = yy + atFout(g, o, xs + 12, yy, live, rlo, pick, j) * F_ROW;
      });
      if (!nt.o.length) atSv('text', { x: xs + 8, y: oy + 5, class: 'hintsvg' }, g, '→ ajoutez une affectation ou une boîte');
      W = xs + 2 * LCW + 200; H = Math.max(hh, y) + 12;
    }
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    return svg;
  }

  // ---------- Glisser une instruction de la liste vers un réseau (souris) ----------
  let atDragInstr = null;
  function atDropTarget(svg, k) {
    svg.addEventListener('dragover', (ev) => { if (atDragInstr) { ev.preventDefault(); svg.classList.add('drop'); } });
    svg.addEventListener('dragleave', () => svg.classList.remove('drop'));
    svg.addEventListener('drop', (ev) => {
      ev.preventDefault(); svg.classList.remove('drop');
      if (!atDragInstr) return;
      const tg = ev.target.closest ? ev.target.closest('[data-p],[data-o]') : null;
      atSel = { net: k };
      if (tg && tg.dataset.p != null) atSel.path = tg.dataset.p.split(',').map(Number);
      else if (tg && tg.dataset.o != null) atSel.out = Number(tg.dataset.o);
      atInsert(atDragInstr); atDragInstr = null;
    });
  }

  // ---------- Instructions ----------
  // [id, libellé LAD, libellé FBD, famille]
  const AT_INSTR = [
    ['no', '┤ ├ Contact', '─ Entrée', 'Logique sur bits'], ['nc', '┤/├ Contact inversé', '─○ Entrée inversée', 'Logique sur bits'],
    ['p', '┤P├ Front montant', 'P Front montant', 'Logique sur bits'], ['n', '┤N├ Front descendant', 'N Front descendant', 'Logique sur bits'],
    ['not', '┤NOT├ Inverser', 'NOT Inverser', 'Logique sur bits'], ['par', '┬ Branche parallèle', '>=1 Entrée en OU', 'Logique sur bits'],
    ['coil', '( ) Bobine', '[=] Affectation', 'Logique sur bits'], ['ncoil', '(/) Bobine inversée', '[=]○ Affectation inversée', 'Logique sur bits'],
    ['set', '(S) Mise à 1', '[S] Mise à 1', 'Logique sur bits'], ['reset', '(R) Mise à 0', '[R] Mise à 0', 'Logique sur bits'],
    ['TON', 'TON Retard à la montée', 'TON Retard à la montée', 'Temporisations'], ['TOF', 'TOF Retard à la retombée', 'TOF Retard à la retombée', 'Temporisations'], ['TP', 'TP Impulsion', 'TP Impulsion', 'Temporisations'],
    ['CTU', 'CTU Compteur', 'CTU Compteur', 'Compteurs'], ['CTD', 'CTD Décompteur', 'CTD Décompteur', 'Compteurs'],
    ['cmp', 'CMP Comparaison', 'CMP Comparaison', 'Comparaison'], ['MOVE', 'MOVE Copier', 'MOVE Copier', 'Transfert'],
    ['ADD', 'ADD Addition', 'ADD Addition', 'Calcul'], ['SUB', 'SUB Soustraction', 'SUB Soustraction', 'Calcul'], ['MUL', 'MUL Multiplication', 'MUL Multiplication', 'Calcul'],
    ['DIV', 'DIV Division', 'DIV Division', 'Calcul'], ['MOD', 'MOD Reste', 'MOD Reste', 'Calcul'], ['CALC', 'CALCULATE Calcul libre', 'CALCULATE Calcul libre', 'Calcul'],
    ['R_TRIG', 'R_TRIG Front montant', 'R_TRIG Front montant', 'Fronts (boîtes)'], ['F_TRIG', 'F_TRIG Front descendant', 'F_TRIG Front descendant', 'Fronts (boîtes)'],
  ];
  // Nom libre : préfixe + numéro, absent des E/S, de la table des variables, des interfaces et des blocs
  function atFreeName(prefix) {
    const used = new Set(IO.map((d) => d.name).concat(atProj.tags.map((d) => d.n), atProj.blocks.map((b) => b.name)));
    atProj.blocks.forEach((b) => b.iface.forEach((d) => used.add(d.n)));
    for (let k = 1; k < 999; k++) { const n = prefix + k; if (!used.has(n)) return n; }
    return prefix + 'X';
  }
  // Instance d'une temporisation, d'un compteur ou d'un FB : en multi-instance dans un FB, sinon dans la table des variables API
  function atNewInstance(b, prefix, type) {
    const n = atFreeName(prefix);
    if (b.kind === 'FB') { b.iface.push({ s: 'STAT', n, t: type, c: '' }); atInfo('Instance ' + n + ' (' + type + ') créée dans les variables statiques du bloc ' + b.name + '.', 'ok'); }
    else { atProj.tags.push({ n, t: type, c: '' }); atInfo('Instance ' + n + ' (' + type + ') créée dans la table des variables API.', 'ok'); }
    return n;
  }
  // Place une instruction à l'endroit choisi. id : instruction (AT_INSTR) ou 'call:NOM' (bloc du programme).
  function atInsert(id) {
    const b = atProj.blocks[atCur];
    if (!b || b.lang === 'SCL') return;
    if (!b.nets.length) b.nets.push(atNewNet());
    if (!atSel || atSel.net == null || !b.nets[atSel.net]) atSel = { net: b.nets.length - 1 };
    const nt = b.nets[atSel.net];
    atSnap();
    const contact = ['no', 'nc', 'p', 'n', 'not', 'cmp'].indexOf(id) >= 0;
    if (contact) {
      const e = id === 'cmp' ? { k: 'cmp', op: '==', a: '', b: '' } : id === 'not' ? { k: 'not' } : { k: id, v: '' };
      if (atSel.path) { const r = atListOf(nt, atSel.path); r.list.splice(r.idx + 1, 0, e); atSel = { net: atSel.net, path: atSel.path.slice(0, -1).concat([r.idx + 1]) }; }
      else { nt.s.push(e); atSel = { net: atSel.net, path: [nt.s.length - 1] }; }
    } else if (id === 'par') {
      if (!atSel.path) { if (!nt.s.length) { nt.s.push({ k: 'no', v: '' }); } atSel = { net: atSel.net, path: [nt.s.length - 1] }; }
      const r = atListOf(nt, atSel.path), e = r.list[r.idx];
      if (e.k === 'par') { e.br.push([{ k: 'no', v: '' }]); atSel = { net: atSel.net, path: atSel.path.concat([e.br.length - 1, 0]) }; }
      else { r.list[r.idx] = { k: 'par', br: [[e], [{ k: 'no', v: '' }]] }; atSel = { net: atSel.net, path: atSel.path.concat([1, 0]) }; }
    } else {
      let o;
      if (['coil', 'ncoil', 'set', 'reset'].indexOf(id) >= 0) o = { k: id, v: '' };
      else if (id.indexOf('call:') === 0) {
        const nm = id.slice(5), tb = atProj.blocks.find((x) => x.name === nm);
        if (!tb) return;
        o = { k: 'box', f: 'CALL', b: nm, i: tb.kind === 'FB' ? atNewInstance(b, nm.slice(0, 16) + '_I', nm) : '', p: {}, q: '' };
      } else {
        const spec = AT_BOX[id];
        o = { k: 'box', f: id, i: spec.inst ? atNewInstance(b, spec.inst === 'CTU' || spec.inst === 'CTD' ? 'C' : spec.inst === 'R_TRIG' || spec.inst === 'F_TRIG' ? 'FR' : 'T', spec.inst) : '', p: {}, q: '' };
        if (spec.inst && ['TON', 'TOF', 'TP'].indexOf(id) >= 0) o.p.PT = 'T#1S';
        if (spec.inst && (id === 'CTU' || id === 'CTD')) o.p.PV = '5';
      }
      if (atSel.out != null) { nt.o.splice(atSel.out + 1, 0, o); atSel = { net: atSel.net, out: atSel.out + 1 }; }
      else { nt.o.push(o); atSel = { net: atSel.net, out: nt.o.length - 1 }; }
    }
    atCommit(); atRender(true);
  }
  // Supprime l'élément ou la sortie choisis (ou le réseau entier si seul le réseau est choisi)
  function atDelete() {
    const b = atProj.blocks[atCur];
    if (!b || b.lang === 'SCL' || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    const nt = b.nets[atSel.net];
    atSnap();
    if (atSel.path) { const r = atListOf(nt, atSel.path); if (r) r.list.splice(r.idx, 1); nt.s = atCleanElems(nt.s, 0); atSel = { net: atSel.net }; }
    else if (atSel.out != null) { nt.o.splice(atSel.out, 1); atSel = { net: atSel.net }; }
    else { b.nets.splice(atSel.net, 1); atSel = null; }
    atCommit(); atRender(true);
  }

  // ---------- Barre de propriétés de l'élément choisi ----------
  function atField(label, value, on, opts) {
    const wrap = mk('label', 'atf'); wrap.appendChild(mk('span', 'sub', label));
    let inp;
    if (opts && opts.choices) { inp = mk('select'); opts.choices.forEach(([v, t]) => { const o2 = mk('option', null, t); o2.value = v; inp.appendChild(o2); }); inp.value = value; inp.addEventListener('change', () => on(inp.value)); }
    else {
      inp = mk('input', 'mono'); inp.type = 'text'; inp.value = value || ''; inp.maxLength = 60; inp.setAttribute('list', 'atNames'); inp.spellcheck = false; inp.autocapitalize = 'characters';
      if (opts && opts.ph) inp.placeholder = opts.ph;
      const go = () => { const v = inp.value.trim().toUpperCase(); if (v === (value || '')) return; const c = opts && opts.expr ? atExpr(v) : atOpnd(v); if (v && !c) { atInfo('« ' + v + ' » n\'est pas un opérande valide : un nom (S1, MARCHE, T1.Q, #local, "GLOBAL") ou une valeur (5, TRUE, T#2S).', 'err'); inp.value = value || ''; return; } on(c); };
      inp.addEventListener('change', go); inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } });
    }
    wrap.appendChild(inp); return wrap;
  }
  function atProps(b) {
    const bar = $('atProps'); bar.textContent = '';
    if (!atSel || atSel.net == null || !b.nets[atSel.net]) { bar.appendChild(mk('span', 'sub', 'Touchez un élément d\'un réseau pour le régler, puis choisissez une instruction : elle se place juste après.')); return; }
    const nt = b.nets[atSel.net], set = (fn) => (v) => { atSnap(); fn(v); atCommit(); atRender(true); };
    const del = mk('button', 'danger', 'Supprimer'); del.addEventListener('click', atDelete);
    if (atSel.path) {
      const e = atElemAt(nt, atSel.path); if (!e) return;
      if (e.k === 'par') { bar.appendChild(mk('span', null, 'Branche parallèle (' + e.br.length + ' branches) · « Branche parallèle » en ajoute une')); bar.appendChild(del); return; }
      if (e.k !== 'not') bar.appendChild(atField('Type', e.k, set((v) => { const r = atListOf(nt, atSel.path); r.list[r.idx] = v === 'cmp' ? { k: 'cmp', op: '==', a: e.v || '', b: '' } : v === 'not' ? { k: 'not' } : { k: v, v: e.v || e.a || '' }; }),
        { choices: [['no', 'Contact (NO)'], ['nc', 'Contact inversé (NF)'], ['p', 'Front montant P'], ['n', 'Front descendant N'], ['cmp', 'Comparaison'], ['not', 'NOT']] }));
      if (e.k === 'cmp') {
        bar.appendChild(atField('IN1', e.a, set((v) => { e.a = v; }), { ph: 'MOT1 ou 5' }));
        bar.appendChild(atField('Comparaison', e.op, set((v) => { e.op = v; }), { choices: AT_CMP.map((c) => [c, c === '==' ? '= (égal)' : c]) }));
        bar.appendChild(atField('IN2', e.b, set((v) => { e.b = v; }), { ph: 'MOT2 ou 5' }));
      } else if (e.k !== 'not') bar.appendChild(atField('Opérande', e.v, set((v) => { e.v = v; }), { ph: 'S1, MARCHE...' }));
      else bar.appendChild(mk('span', null, 'NOT : inverse le résultat logique de ce qui est à sa gauche.'));
    } else if (atSel.out != null) {
      const o = nt.o[atSel.out]; if (!o) return;
      if (o.k !== 'box') {
        bar.appendChild(atField('Type', o.k, set((v) => { o.k = v; }), { choices: [['coil', b.lang === 'LAD' ? 'Bobine ( )' : 'Affectation ='], ['ncoil', b.lang === 'LAD' ? 'Bobine inversée (/)' : 'Affectation inversée'], ['set', 'Mise à 1 (S)'], ['reset', 'Mise à 0 (R)']] }));
        bar.appendChild(atField('Opérande', o.v, set((v) => { o.v = v; }), { ph: 'M1, MARCHE...' }));
      } else {
        const spec = AT_BOX[o.f];
        bar.appendChild(mk('strong', null, o.f === 'CALL' ? 'Appel de ' + (o.b || '?') : o.f));
        if (spec.inst || (o.f === 'CALL' && atBlockKind(o.b) === 'FB')) bar.appendChild(atField('Instance', o.i, set((v) => { o.i = v; }), { ph: 'T1' }));
        const params = o.f === 'CALL' ? atCallParams(o).map((d) => d.n) : spec.ins.concat(spec.outs);
        params.forEach((n2) => bar.appendChild(atField(n2 === 'EXPR' ? 'Calcul' : n2, o.p[n2], set((v) => { if (v) o.p[n2] = v; else delete o.p[n2]; }), { ph: n2 === 'PT' ? 'T#2S' : n2 === 'EXPR' ? '(A + B) * 100 / C' : '', expr: n2 === 'EXPR' })));
        if (spec.q) bar.appendChild(atField('Q →', o.q, set((v) => { o.q = v; }), { ph: 'bobine sur Q' }));
      }
    } else {
      bar.appendChild(mk('span', null, 'Réseau ' + (atSel.net + 1) + ' choisi : une instruction s\'ajoute à la fin.'));
      bar.appendChild(del); return;
    }
    bar.appendChild(del);
  }

  // Bulle au survol : le nom et l'adresse de chaque opérande (comme l'affichage symbole + adresse de TIA)
  function atTip(g, ops) {
    const A = atAddrs(atProj), parts = [];
    ops.filter(Boolean).forEach((v) => { const u = String(v).replace(/[#"]/g, ''); if (A.byAddr[v]) parts.push(v + ' = ' + A.byAddr[v]); else if (A.byName[u]) parts.push(u + ' = ' + A.byName[u]); });
    if (parts.length) atSv('title', null, g, parts.join('\n'));
  }
