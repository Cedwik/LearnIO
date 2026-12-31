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
  // Largeur d'un élément : une case, ou plus si son nom (DB_LIGNE.M.MARCHE) n'y tient pas ; une comparaison garde la place de ses valeurs
  const atNw = (v, more) => Math.round(String(v || '').length * 7.3 + more);
  const atLw = (e) => Math.max(LCW, e.k === 'not' ? 0 : e.k === 'cmp' ? atNw(String(e.a || '').length > String(e.b || '').length ? e.a : e.b, 58) : atNw(e.v, 16));
  // Place ajoutée devant une sortie : nom de bobine large, ou longs paramètres à gauche d'une boîte
  // Largeur d'une boîte : celle de son titre, ou de ses deux colonnes de broches (les noms d'un bloc appelé vont jusqu'à 24 lettres)
  const atBoxW = (o) => {
    if (o.f !== 'CALL') return 120;
    const ps = atCallParams(o), ins = ['EN'].concat(ps.filter((d) => d.s !== 'OUT').map((d) => d.n)), outs = ps.filter((d) => d.s === 'OUT').map((d) => d.n);
    // l'entrée k est une ligne plus bas que la sortie k : seules celles d'une même ligne se gênent
    const pair = ins.reduce((m, n, k) => Math.max(m, (n.length + (outs[k] || '').length) * 6.8 + (outs[k] ? 26 : 14)), 0);
    return Math.ceil(Math.max(120, String(o.b || '').length * 8.2 + 16, String(o.i || '').length * 7.4, pair));
  };
  const atOutPad = (o) => (o.k !== 'box' ? Math.max(0, atNw(o.v, 16) - LCW) : Math.max(0, ...Object.keys(o.p || {}).map((n) => (atIsOutPin(o, n) ? 0 : Math.round(String(o.p[n] || '').length * 6.8) - 52))));
  const atIsOutPin = (o, n) => (o.f === 'CALL' ? atCallParams(o).some((d) => d.n === n && d.s === 'OUT') : (AT_BOX[o.f] ? AT_BOX[o.f].outs : []).indexOf(n) >= 0);
  // { net } | { net, path } | { net, out } | { net, gate: { l, e } } : porte & du logigramme, faite des éléments 0 à e de la
  // liste de chemin l (gate.pin : porte qui reçoit aussi le courant d'avant un groupe, non modifiable directement)
  // | { net, at: { l, i } } : point d'insertion posé sur un fil, avant l'élément de rang i de la liste de chemin l
  let atSel = null;
  // Zone touchable d'un fil : la toucher y pose le point d'insertion (la prochaine instruction s'y place)
  function atInsZone(g, x, y, w, h, l, i, onPick) {
    const r = atSv('rect', { x, y, width: w, height: h, class: 'ins-hit', 'data-at': l.join(',') + '|' + i }, g);
    atSv('title', null, r, 'Touchez ce fil, puis une instruction : elle se place ici');
    r.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ at: { l, i } }); });
  }
  // Repère du point d'insertion choisi
  const atInsIs = (l, i) => !!(atSel && atSel.net === atNetCur && atSel.at && atSel.at.i === i && atSamePath(atSel.at.l, l));
  function atInsMark(g, x, y) {
    const m = atSv('g', { class: 'ins-mark', 'pointer-events': 'none' }, g);
    atSv('circle', { cx: x, cy: y, r: 8 }, m); atSv('text', { x, y: y + 4.5, class: 'mid' }, m, '+');
  }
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
    list.forEach((e) => { if (e.k === 'par') { const s2 = e.br.map(atLsize); w += Math.max(...s2.map((x) => x.w)); h = Math.max(h, s2.reduce((a, x) => a + x.h, 0)); } else { w += atLw(e) / LCW; } });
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
          if (bw < w - 0.005) atSv('line', { x1: cx + bw * LCW, y1: by + LWY, x2: cx + w * LCW, y2: by + LWY, class: 'w' + (bend ? ' on' : '') }, g);
          if (bi > 0) atSv('line', { x1: cx + w * LCW, y1: y + LWY, x2: cx + w * LCW, y2: by + LWY, class: 'w' + (bend ? ' on' : '') }, g);
          by += sizes[bi].h * LRH;
        });
        // Poignée de la branche : toucher le nœud de gauche sélectionne tout le groupe parallèle
        const hd = atSv('circle', { cx, cy: y + LWY, r: 7, class: 'lad-node' }, gp);
        hd.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: me }); });
        cx += w * LCW; return;
      }
      const x0 = cx, ew = atLw(e); cx += (ew - LCW) / 2; // le symbole reste au milieu de sa case ; les fils vont d'un bord à l'autre
      const ge = atSv('g', { class: 'lad-el' + (sel ? ' sel' : '') + (live && s0.pout ? ' on' : ''), 'data-p': key }, g);
      atSv('rect', { x: x0 + 2, y: y + 2, width: ew - 4, height: LRH - 4, rx: 6, class: 'hit' }, ge);
      const win = live && s0.pin, wout = live && s0.pout, wy = y + LWY;
      atSv('line', { x1: x0, y1: wy, x2: cx + 36, y2: wy, class: 'w' + (win ? ' on' : '') }, ge);
      atSv('line', { x1: cx + 68, y1: wy, x2: x0 + ew, y2: wy, class: 'w' + (wout ? ' on' : '') }, ge);
      if (e.k === 'cmp') {
        atSv('rect', { x: cx + 30, y: wy - 16, width: 44, height: 32, rx: 3, class: 'sym' }, ge);
        atSv('text', { x: cx + 52, y: wy + 5, class: 'op mid' }, ge, e.op === '==' ? '=' : e.op);
        atSv('text', { x: cx + LCW / 2, y: y + 13, class: 'opnd mid' + (e.a ? '' : ' miss') }, ge, e.a || '<??.?>');
        atSv('text', { x: cx + LCW / 2, y: wy + 31, class: 'opnd mid' + (e.b ? '' : ' miss') }, ge, e.b || '<??.?>');
        if (live) { const a = live.val(e.a), b = live.val(e.b); atSv('text', { x: x0 + ew - 4, y: y + 13, class: 'lv end' }, ge, a == null ? '' : String(a)); atSv('text', { x: x0 + ew - 4, y: wy + 31, class: 'lv end' }, ge, b == null ? '' : String(b)); }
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
      cx = x0 + ew;
    });
    if (cx < x + W * LCW - 0.5) atSv('line', { x1: cx, y1: y + LWY, x2: x + W * LCW, y2: y + LWY, class: 'w' + (live && atLflowEndList(st, path, list) ? ' on' : '') }, g);
    // Points d'insertion (au-dessus des éléments, mais à l'écart de leur symbole et de la poignée d'un groupe parallèle) :
    // au début de la liste, entre deux éléments, et au bout du réseau. Dans l'atelier seulement (pas dans l'onglet Ladder).
    if (atOpen && onPick && list.length) {
      const wy = y + LWY, root = !path.length;
      let bx = x;
      list.forEach((e, i) => {
        const prevPar = i > 0 && list[i - 1].k === 'par';
        if (i === 0) { if (e.k !== 'par') { const zx = root ? 0 : x + 8, zw = root ? 30 : 26; atInsZone(g, zx, wy - 22, zw, 44, path, 0, onPick); if (atInsIs(path, 0)) atInsMark(g, zx + zw / 2 + (root ? 6 : 0), wy); } }
        else {
          const zx = e.k === 'par' ? bx - 36 : prevPar ? bx - 6 : bx - 22, zw = e.k === 'par' ? 28 : prevPar ? 28 : 44;
          atInsZone(g, zx, wy - 22, zw, 44, path, i, onPick); if (atInsIs(path, i)) atInsMark(g, zx + zw / 2, wy);
        }
        bx += e.k === 'par' ? Math.max(...e.br.map((b2) => atLsize(b2).w)) * LCW : atLw(e);
      });
      if (root) { const prevPar = list[list.length - 1].k === 'par', zx = prevPar ? bx - 6 : bx - 22, zw = prevPar ? 28 : 44; atInsZone(g, zx, wy - 22, zw, 44, path, list.length, onPick); if (atInsIs(path, list.length)) atInsMark(g, zx + zw / 2, wy); }
    }
  }
  // Courant à la sortie d'une liste (fin de branche)
  function atLflowEndList(st, path, list) { if (!list.length) { const k = path.join(','); return k ? false : false; } const r = st.get(path.concat([list.length - 1]).join(',')); return r ? r.pout : false; }
  function atLflowEnd(st, path, list, pin) { if (!list.length) return pin; const r = st.get(path.concat([list.length - 1]).join(',')); return r ? r.pout : false; }

  let atBoxH = 0; // hauteur de la dernière boîte dessinée (le LOG range la sortie suivante juste dessous)
  function atLout(g, o, x, y, rlo, live, onPick, k) {
    const sel = atSel && atSel.net === atNetCur && atSel.out === k, ge = atSv('g', { class: 'lad-out' + (sel ? ' sel' : '') + (live && rlo ? ' on' : ''), 'data-o': k }, g), wy = y + LWY;
    ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ out: k }); });
    const pad = atOutPad(o), xl = x; // xl : bord gauche, où le fil arrive
    if (o.k !== 'box') {
      x += pad / 2;
      atSv('rect', { x: xl + 2, y: y + 2, width: LCW + pad - 4, height: LRH - 4, rx: 6, class: 'hit' }, ge);
      atSv('line', { x1: xl, y1: wy, x2: x + 36, y2: wy, class: 'w' + (live && rlo ? ' on' : '') }, ge);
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
    const rows = Math.max(ins.length + 1, outs.length + 1), bh = 26 + rows * 22, bx = x + 70 + pad, bw = atBoxW(o);
    atBoxH = bh;
    atSv('rect', { x: x + 2, y: y + 2, width: 2 * LCW + 60 + pad + bw - 120, height: Math.max(LRH, bh + 26) - 4, rx: 6, class: 'hit' }, ge);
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

  // ---------- Logigramme (FBD) : le même réseau dessiné en boîtes & / >=1, à la façon de STEP 7 et de TIA Portal ----------
  // Tous les fils sont droits : la sortie d'une boîte est à la hauteur de sa dernière entrée, et une boîte qui en
  // alimente une autre se range à la hauteur de la broche où elle arrive. Seul le départ vers plusieurs sorties descend.
  // Nœud : { t: 'leaf', v, neg, path } | { t: 'and'|'or'|'xor', ch, neg, path } | { t: 'box', label, ch, labels, path }
  // Une porte & n'est pas un élément du modèle : c'est une suite d'éléments en série. Elle porte gl (chemin de sa liste),
  // ge (rang de son dernier élément), gr (étendue [de, à] de chacune de ses entrées dans la liste) et gpin (elle contient
  // le courant d'avant le groupe : on ne peut pas la changer seule).
  // neg : signal inversé à l'arrivée (rond sur la broche qui le reçoit) ; np : le NOT d'où vient ce rond, s'il y en a un
  // pin : le courant qui arrive (nœud déjà construit) ; ec : rang des fronts dans le réseau, dans l'ordre du modèle.
  // Comme dans le texte produit, un NOT inverse le courant qui lui arrive : les branches d'un groupe parallèle qui
  // contient un NOT partent donc du courant d'avant le groupe, redessiné devant chacune d'elles.
  function atFnode(list, path, pin, ec) {
    let acc = pin || null;
    const pinned = !!pin;
    if (pin) pin.gpin = true;
    list.forEach((e, i) => {
      const me = path.concat([i]);
      if (e.k === 'not') { if (acc) acc = Object.assign({}, acc, { neg: !acc.neg, np: me, path: acc.path || me }); else acc = { t: 'leaf', v: 'TRUE', neg: true, path: me }; return; }
      let n;
      if (e.k === 'no' || e.k === 'nc') n = { t: 'leaf', v: e.v, neg: e.k === 'nc', path: me };
      else if (e.k === 'p' || e.k === 'n') n = { t: 'box', label: e.k.toUpperCase(), ch: [{ t: 'leaf', v: e.v, path: me }], labels: [''], path: me, ei: ++ec.n };
      else if (e.k === 'cmp') n = { t: 'box', label: e.op === '==' ? 'CMP ==' : 'CMP ' + e.op, ch: [{ t: 'leaf', v: e.a, path: me }, { t: 'leaf', v: e.b, path: me }], labels: ['IN1', 'IN2'], path: me };
      else if (e.k === 'par') {
        const t = e.x ? 'xor' : 'or';
        if (acc && e.br.some(atHasNot)) { const p0 = JSON.stringify(acc); acc = { t, ch: e.br.map((b, bi) => atFnode(b, me.concat([bi]), JSON.parse(p0), ec)), path: me }; return; }
        n = { t, ch: e.br.map((b, bi) => atFnode(b, me.concat([bi]), null, ec)), path: me };
      }
      if (!acc) acc = n;
      else if (acc.t === 'and' && !acc.neg) { acc.ch.push(n); if (!acc.gpin) { acc.ge = i; acc.gr.push([i, i]); } }
      else acc = { t: 'and', ch: [acc, n], gl: path, ge: i, gr: [[0, i - 1], [i, i]], gpin: pinned };
    });
    return acc || { t: 'leaf', v: 'TRUE', neg: false, path: null };
  }
  // Point d'insertion juste après ce que couvre un nœud (porte, boîte) : { l, i }, ou null (copie du courant d'avant un groupe)
  const atFafter = (n) => (n.gpin ? null : n.t === 'and' ? (n.gl ? { l: n.gl, i: n.ge + 1 } : null) : n.path && n.t !== 'leaf' ? { l: n.path.slice(0, -1), i: n.path[n.path.length - 1] + 1 } : null);
  // F_ROW : une entrée (44 px, pour le doigt) ; F_BOX : une boîte et son fil de sortie ; F_GAP : fil entre deux boîtes ;
  // F_STUB : fil d'une entrée ; F_CH : largeur d'un caractère ; F_HEAD, F_FOOT : boîte au-dessus de la première broche
  // et sous la dernière ; F_OW : boîte d'une affectation
  const F_ROW = 44, F_BW = 54, F_BOX = 64, F_GAP = 24, F_STUB = 14, F_CH = 7.4, F_HEAD = 30, F_FOOT = 16, F_OW = 56;
  const atFname = (v) => v || '<??.?>';
  // Mesure un nœud : w (largeur), h (hauteur de sa bande), o (hauteur de sa sortie dans la bande), hd (place du titre)
  function atFsize(n) {
    if (n.t === 'leaf') { n.w = F_STUB + 10 + Math.max(3, atFname(n.v).length) * F_CH; n.h = F_ROW; n.o = F_ROW / 2; return n; }
    n.ch.forEach(atFsize);
    const last = n.ch[n.ch.length - 1];
    n.hd = Math.max(0, F_HEAD + 6 - n.ch[0].o); // 6 px d'air au-dessus de la boîte
    n.h = n.hd + n.ch.reduce((a, c) => a + c.h, 0);
    n.o = n.h - last.h + last.o;
    n.w = F_BOX + Math.max(...n.ch.map((c) => c.w + (c.t === 'leaf' ? 0 : F_GAP)));
    return n;
  }
  // Valeur d'un nœud en visualisation (null : inconnue). rv : sur son fil ; lv : après le rond d'inversion.
  function atFval(n, live, st) {
    let v;
    if (n.t === 'leaf') { v = n.v === 'TRUE' ? 1 : live.val(n.v); v = v == null ? null : !!v; }
    else if (n.t === 'box') {
      if (n.label === 'P' || n.label === 'N') { atFval(n.ch[0], live, st); v = !!live.edge(st.base + n.ei); }
      else { const a = live.val(n.ch[0].v), b = live.val(n.ch[1].v), op = n.label.slice(4); v = a == null || b == null ? null : { '==': a === b, '<>': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[op]; }
    } else { const vs = n.ch.map((c) => atFval(c, live, st)); v = n.t === 'and' ? vs.every((x) => x) : n.t === 'xor' ? vs.filter((x) => x).length % 2 === 1 : vs.some((x) => x); }
    n.rv = v;
    if (v != null && n.neg) v = !v;
    n.lv = v; return v;
  }
  // Rond d'inversion sur la broche en (x, y). S'il vient d'un NOT, le toucher choisit ce NOT (pour le supprimer).
  function atFneg(g, x, y, n, onPick) {
    const own = !!n.np, sel = own && atSel && atSel.net === atNetCur && atSel.path && atSamePath(atSel.path, n.np);
    const ge = atSv('g', { class: 'fbd-not' + (sel ? ' sel' : '') }, g);
    if (own) atSv('circle', { cx: x - 5, cy: y, r: n.t === 'leaf' ? 14 : 22, class: 'hit' }, ge); // plus petit sur une entrée, pour lui laisser sa place
    atSv('circle', { cx: x - 5, cy: y, r: 5, class: 'neg' }, ge);
    if (own) ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.np }); });
    else ge.setAttribute('pointer-events', 'none');
  }
  // Dessine un nœud mesuré ; xr = bord droit (sa sortie), yt = haut de sa bande. Rend l'ordonnée de la sortie.
  function atFdraw(g, n, xr, yt, live, onPick) {
    const cls = (v) => 'w' + (live && v ? ' on' : ''), cur = (p) => !!(atSel && atSel.net === atNetCur && atSel.path && p && atSamePath(atSel.path, p));
    if (n.t === 'leaf') {
      const y = yt + n.o, ge = atSv('g', { class: 'fbd-leaf' + (cur(n.path) ? ' sel' : '') }, g);
      atSv('rect', { x: xr - n.w, y: yt, width: n.w - 2, height: F_ROW, rx: 4, class: 'hit' }, ge);
      atSv('text', { x: xr - F_STUB - 4, y: y + 4, class: 'opnd end' + (n.v ? '' : ' miss') }, ge, atFname(n.v));
      atSv('line', { x1: xr - F_STUB, y1: y, x2: xr, y2: y, class: cls(n.rv) }, ge);
      if (live && n.v && n.v !== 'TRUE') { const v = live.val(n.v); if (v != null && !(v === 0 || v === 1) && String(v) !== n.v) atSv('text', { x: xr - F_STUB - 4, y: y + 17, class: 'lv end' }, ge, String(v)); }
      atTip(ge, [n.v]);
      if (n.path) ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.path }); });
      return y;
    }
    const bx = xr - F_BOX, pins = [];
    let cy = yt + n.hd;
    n.ch.forEach((c) => {
      const leaf = c.t === 'leaf', yo = atFdraw(g, c, leaf ? bx : bx - F_GAP, cy, live, onPick);
      if (!leaf) {
        atSv('line', { x1: bx - F_GAP, y1: yo, x2: bx, y2: yo, class: cls(c.rv) }, g);
        const at = atOpen && atFafter(c);
        if (at) { atInsZone(g, bx - F_GAP - 6, yo - 18, F_GAP + 2, 36, at.l, at.i, onPick); if (atInsIs(at.l, at.i)) atInsMark(g, bx - F_GAP / 2 - 5, yo); }
      }
      pins.push(yo); cy += c.h;
    });
    const top = pins[0] - F_HEAD, oy = pins[pins.length - 1], title = n.t === 'and' ? '&' : n.t === 'or' ? '>=1' : n.t === 'xor' ? 'X' : n.label;
    const gsel = n.t === 'and' && !n.gpin && !!(atSel && atSel.net === atNetCur && atSel.gate && !atSel.gate.pin && atSamePath(atSel.gate.l, n.gl) && atSel.gate.e === n.ge);
    const ge = atSv('g', { class: 'fbd-box' + (n.t === 'and' ? ' fbd-gate' : '') + (gsel || (n.t !== 'and' && cur(n.path)) ? ' sel' : '') }, g);
    atSv('rect', { x: bx, y: top, width: F_BW, height: oy + F_FOOT - top, rx: 3, class: 'box' }, ge);
    atSv('text', { x: bx + F_BW / 2, y: top + 17, class: 'op mid' + (title.length > 3 ? ' sm' : '') }, ge, title);
    if (n.labels) n.labels.forEach((t, j) => { if (t) atSv('text', { x: bx + 5, y: pins[j] + 4, class: 'pin sm' }, ge, t); });
    atSv('line', { x1: bx + F_BW, y1: oy, x2: xr, y2: oy, class: cls(n.rv) }, ge);
    if (n.t === 'and') ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ gate: n.gpin ? { pin: 1 } : { l: n.gl, e: n.ge } }); });
    else if (n.path) ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.path }); });
    if (n.t === 'and' || n.t === 'or' || n.t === 'xor') atSv('title', null, ge, { and: 'Porte & (ET)', or: 'Porte >=1 (OU)', xor: 'Porte X (OU exclusif)' }[n.t] + ' : touchez-la pour la changer');
    n.ch.forEach((c, j) => { if (c.neg) atFneg(g, bx, pins[j], c, onPick); });
    return oy;
  }
  // Dessine une sortie dont la broche d'entrée est en (x, py) ; neg : nœud inversé qui l'alimente (rond sur la broche).
  // Rend la hauteur occupée sous la broche.
  function atFout(g, o, x, py, live, rlo, neg, onPick, k) {
    const sel = atSel && atSel.net === atNetCur && atSel.out === k, ge = atSv('g', { class: 'fbd-out' + (sel ? ' sel' : '') }, g);
    ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ out: k }); });
    if (o.k !== 'box') {
      const name = atFname(o.v), tw = name.length * F_CH, wide = tw > F_OW + 24;
      atSv('rect', { x: x - 10, y: py - 36, width: Math.max(F_OW + 36, tw + 8), height: 56, rx: 4, class: 'hit' }, ge);
      atSv('text', { x: wide ? x - 6 : x + F_OW / 2, y: py - 22, class: 'opnd' + (wide ? '' : ' mid') + (o.v ? '' : ' miss') }, ge, name);
      atSv('rect', { x, y: py - 16, width: F_OW, height: 32, rx: 3, class: 'box' }, ge);
      atSv('text', { x: x + F_OW / 2, y: py + 5, class: 'op mid' }, ge, { coil: '=', ncoil: '/=', set: 'S', reset: 'R' }[o.k]);
      if (live) { const v = live.val(o.v); atSv('circle', { cx: x + F_OW + 13, cy: py, r: 4, class: 'lamp' + (v ? ' on' : '') }, ge); }
      atTip(ge, [o.v]);
      if (neg) atFneg(g, x, py, neg, onPick);
      return 24;
    }
    // Les boîtes (temporisations, compteurs, calculs, appels) ont le même dessin qu'en LAD
    atLout(g, o, x, py - LWY, rlo, live, onPick, k);
    if (neg) atFneg(g, x + 70, py, neg, onPick);
    return atBoxH - 12;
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
      const outW = (o) => (o.k === 'box' ? 86 + atBoxW(o) + Math.max(0, ...[o.q].concat(Object.keys(o.p || {}).filter((n) => atIsOutPin(o, n)).map((n) => o.p[n])).map((v) => String(v || '').length * 6.8)) : LCW) + atOutPad(o);
      W = Math.ceil(xs + Math.max(2 * LCW + 180, ...nt.o.map(outW)) + (nt.o.some(atOutPad) ? 12 : 0)); H = rows * LRH + 8;
    } else {
      const root = atFsize(atFnode(nt.s, [], null, { n: 0 }));
      let rlo = false;
      if (live) { st.base = st.edge; rlo = atFval(root, live, st); st.edge = st.base + atEdges(nt.s); }
      // Place au-dessus de la broche de la première sortie (son nom, ou celui de son instance)
      const top = Math.max(4, (nt.o.length && nt.o[0].k === 'box' ? 46 : 40) - root.o), xr = 12 + root.w, xs = xr + 22, xo = xs + 16;
      let low = top + root.h, right = nt.o.length ? xo : xs + 270;
      if (!nt.s.length && !nt.o.length) atSv('text', { x: 14, y: top + root.o + 4, class: 'hintsvg' }, g, 'Réseau vide : choisissez une instruction');
      else {
        const gw = atSv('g', null, g), wc = 'w' + (live && root.rv ? ' on' : ''), pins = []; // les fils, sous les ronds d'inversion
        const oy = atFdraw(g, root, xr, top, live, pick);
        let py = oy, yb = 0;
        nt.o.forEach((o, j) => {
          if (j > 0) py = yb + (o.k === 'box' ? 46 : 40);
          pins.push(py);
          yb = py + atFout(g, o, xo, py, live, rlo, root.neg ? root : null, pick, j);
          const names = o.k === 'box' ? [o.q].concat(Object.keys(o.p).map((n2) => o.p[n2])) : [o.v];
          const len = Math.max(...names.map((v) => String(v || '').length));
          right = Math.max(right, o.k === 'box' ? xo + 86 + atBoxW(o) + atOutPad(o) + Math.max(64, len * 6.8) : xo + Math.max(F_OW + 30, len * F_CH + 6));
        });
        atSv('line', { x1: xr, y1: oy, x2: nt.o.length ? xo : xs, y2: oy, class: wc }, gw);
        if (atOpen && nt.s.length) { atInsZone(g, xr + 1, oy - 18, xs - xr + 4, 36, [], nt.s.length, pick); if (atInsIs([], nt.s.length)) atInsMark(g, xr + 12, oy); }
        if (pins.length > 1) atSv('line', { x1: xs, y1: oy, x2: xs, y2: pins[pins.length - 1], class: wc }, gw);
        pins.forEach((p, j) => {
          if (j > 0) atSv('line', { x1: xs, y1: p, x2: xo, y2: p, class: wc }, gw);
          if (j < pins.length - 1) atSv('circle', { cx: xs, cy: p, r: 3.5, class: 'dot' + (live && root.rv ? ' on' : '') }, gw);
        });
        if (!nt.o.length) atSv('text', { x: xs + 8, y: oy + 4, class: 'hintsvg' }, g, '→ ajoutez une affectation ou une boîte');
        low = Math.max(low, yb);
      }
      W = right + 10; H = low + 8;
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
      const tg = ev.target.closest ? ev.target.closest('[data-at],[data-p],[data-o]') : null;
      atSel = { net: k };
      if (tg && tg.dataset.at != null) { const q = tg.dataset.at.split('|'); atSel.at = { l: q[0] ? q[0].split(',').map(Number) : [], i: Number(q[1]) }; atInsert(atDragInstr); atDragInstr = null; return; }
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
    ['coil', '( ) Bobine', '[=] Affectation', 'Logique sur bits'], ['ncoil', '(/) Bobine inversée', '[/=] Affectation inversée', 'Logique sur bits'],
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
    const used = new Set(IO.map((d) => d.name).concat(atProj.tags.map((d) => d.n), atProj.blocks.map((b) => b.name), atProj.dbs.map((d) => d.name), atProj.types.map((d) => d.name)));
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
    // Porte & choisie : l'instruction se place après sa dernière entrée
    if (atSel.gate) atSel = !atSel.gate.pin && atGateFind(nt, atSel) ? { net: atSel.net, path: atSel.gate.l.concat([atSel.gate.e]) } : { net: atSel.net };
    // Point d'insertion : s'il n'existe plus (après une annulation...), l'instruction va à la fin
    if (atSel.at) { const L0 = atListAt(nt.s, atSel.at.l); if (!L0 || !(atSel.at.i >= 0 && atSel.at.i <= L0.length)) atSel = { net: atSel.net }; }
    const contact = ['no', 'nc', 'p', 'n', 'not', 'cmp'].indexOf(id) >= 0;
    // Une branche parallèle se pose sur l'élément qui précède le point d'insertion (ou le premier de la liste)
    if (atSel.at && id === 'par') { const L0 = atListAt(nt.s, atSel.at.l); atSel = L0.length ? { net: atSel.net, path: atSel.at.l.concat([Math.max(0, atSel.at.i - 1)]) } : { net: atSel.net }; }
    // Limites d'un réseau : on le dit au lieu de laisser faire (le surplus serait perdu à la relecture)
    const full = (() => {
      if (contact) { const r = atSel.at ? { list: atListAt(nt.s, atSel.at.l) } : atSel.path ? atListOf(nt, atSel.path) : { list: nt.s }; return r && r.list.length >= AT_MAX.elems ? AT_MAX.elems + ' éléments en série au plus dans un réseau' : ''; }
      if (id === 'par') {
        if (!atSel.path) return '';
        const e = atElemAt(nt, atSel.path);
        if (e && e.k === 'par') return e.br.length >= AT_MAX.br ? AT_MAX.br + ' branches en parallèle au plus' : '';
        return (atSel.path.length - 1) / 2 + 1 > AT_MAX.depth ? 'branches imbriquées sur ' + (AT_MAX.depth + 1) + ' niveaux au plus' : '';
      }
      return nt.o.length >= AT_MAX.outs ? AT_MAX.outs + ' sorties au plus dans un réseau' : '';
    })();
    if (full) { atInfo('Rien n\'a été ajouté : ' + full + '. Continuez dans un nouveau réseau.', 'err'); return; }
    atSnap();
    if (contact) {
      const e = id === 'cmp' ? { k: 'cmp', op: '==', a: '', b: '' } : id === 'not' ? { k: 'not' } : { k: id, v: '' };
      if (atSel.at) { atListAt(nt.s, atSel.at.l).splice(atSel.at.i, 0, e); atSel = { net: atSel.net, path: atSel.at.l.concat([atSel.at.i]) }; }
      else if (atSel.path) { const r = atListOf(nt, atSel.path); r.list.splice(r.idx + 1, 0, e); atSel = { net: atSel.net, path: atSel.path.slice(0, -1).concat([r.idx + 1]) }; }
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
    if (atSel.at || (atSel.gate && (atSel.gate.pin || !atGateFind(nt, atSel)))) { atSel = { net: atSel.net }; atRender(); return; } // rien à supprimer
    atSnap();
    if (atSel.gate) { atListAt(nt.s, atSel.gate.l).splice(0, atSel.gate.e + 1); nt.s = atCleanElems(nt.s, 0); atSel = { net: atSel.net }; } // la porte & et ses entrées
    else if (atSel.path) { const r = atListOf(nt, atSel.path); if (r) r.list.splice(r.idx, 1); nt.s = atCleanElems(nt.s, 0); atSel = { net: atSel.net }; }
    else if (atSel.out != null) { nt.o.splice(atSel.out, 1); atSel = { net: atSel.net }; }
    else { b.nets.splice(atSel.net, 1); atSel = null; }
    atCommit(); atRender(true);
  }

  // ---------- Changer une porte du logigramme : & (ET), >=1 (OU), X (OU exclusif) ----------
  // La porte change, ses entrées restent à leur place. Avant d'être gardé, le réseau obtenu est comparé au réseau voulu
  // (celui d'origine où seule cette porte a changé) sur toutes les combinaisons de ses entrées : s'ils diffèrent, rien
  // n'est modifié et la raison est dite.
  const AT_GATES = [['and', '&', 'ET'], ['or', '>=1', 'OU'], ['xor', 'X', 'OU exclusif']];
  const AT_GATE_PIN = 'cette porte reçoit aussi le courant qui arrive avant le groupe (à cause d\'un NOT dans une branche) : elle ne se change pas directement';
  const atListAt = (s, l) => { const r = atListOf({ s }, l.concat([0])); return r ? r.list : null; };
  // Le nœud n est-il la porte désignée par la sélection ? (les copies d'une même porte, redessinées devant des branches, aussi)
  const atGateIs = (n, sel) => (sel.gate
    ? n.t === 'and' && !n.gpin && !sel.gate.pin && !!n.gl && atSamePath(n.gl, sel.gate.l) && n.ge === sel.gate.e
    : !!sel.path && (n.t === 'or' || n.t === 'xor') && !!n.path && atSamePath(n.path, sel.path));
  function atGateFind(nt, sel) {
    let hit = null;
    const walk = (n) => { if (!hit && atGateIs(n, sel)) hit = n; if (n.ch) n.ch.forEach(walk); };
    walk(atFnode(nt.s, [], null, { n: 0 }));
    return hit;
  }
  // Valeur d'un nœud pour des entrées données ; env(clé) → booléen. Un front ou une comparaison est une entrée comme une
  // autre (une comparaison et son contraire partagent la même clé) ; st.u numérote les opérandes encore vides.
  const AT_CMP_INV = { '<>': '==', '>=': '<', '>': '<=' };
  function atFtruth(n, env, st) {
    let v;
    if (n.t === 'leaf') v = n.v === 'TRUE' ? true : env(n.v ? 'v:' + n.v : 'u:' + (st.u++));
    else if (n.t === 'box') {
      if (n.label === 'P' || n.label === 'N') v = env('e:' + n.label + ':' + (n.ch[0].v || '?' + (st.u++)));
      else { const op = n.label.slice(4), base = AT_CMP_INV[op]; v = env('c:' + (base || op) + ':' + n.ch[0].v + ':' + n.ch[1].v); if (base) v = !v; }
    } else { const vs = n.ch.map((c) => atFtruth(c, env, st)); v = n.t === 'and' ? vs.every(Boolean) : n.t === 'xor' ? vs.filter(Boolean).length % 2 === 1 : vs.some(Boolean); }
    return n.neg ? !v : v;
  }
  // Même table de vérité ? Toutes les combinaisons jusqu'à 12 entrées, 4096 tirages au-delà.
  function atFsame(a, b) {
    const keys = [], rec = (k) => { if (keys.indexOf(k) < 0) keys.push(k); return false; };
    atFtruth(a, rec, { u: 0 }); atFtruth(b, rec, { u: 0 });
    const n = keys.length, total = n <= 12 ? (1 << n) : 4096;
    let seed = 20261225;
    for (let m = 0; m < total; m++) {
      const val = {};
      keys.forEach((k, i) => { if (n <= 12) val[k] = !!((m >> i) & 1); else { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; val[k] = !!(seed & 0x10000); } });
      const env = (k) => !!val[k];
      if (atFtruth(a, env, { u: 0 }) !== atFtruth(b, env, { u: 0 })) return false;
    }
    return true;
  }
  // Essaie de changer la porte choisie (sel) du réseau nt en kind ('and' | 'or' | 'xor'), sans rien modifier.
  // Rend { same } (déjà cette porte), { why } (refus et raison) ou { s, sel, from } (nouvelle série et sélection).
  function atGateTry(nt, sel, kind) {
    if (sel.gate && sel.gate.pin) return { why: AT_GATE_PIN };
    if (!sel.gate && !sel.path) return { why: 'aucune porte n\'est choisie' };
    const want = atFnode(nt.s, [], null, { n: 0 });
    let from = '', gr = null;
    const mark = (n) => { if (atGateIs(n, sel)) { from = n.t; gr = gr || n.gr; n.t = kind; } if (n.ch) n.ch.forEach(mark); };
    mark(want);
    if (!from) return { why: 'cette porte n\'existe plus' };
    if (from === kind) return { same: true };
    const cands = [], copy = () => JSON.parse(JSON.stringify(nt.s));
    if (sel.gate) {
      // & → >=1 ou X : chaque entrée de la porte devient une branche du groupe, dans le même ordre
      const s = copy(), L = atListAt(s, sel.gate.l), br = gr.map(([a, z]) => L.slice(a, z + 1));
      L.splice(0, sel.gate.e + 1, kind === 'xor' ? { k: 'par', x: 1, br } : { k: 'par', br });
      cands.push({ s, sel: { path: sel.gate.l.concat([0]) } });
    } else if (kind !== 'and') {
      // >=1 ↔ X : le groupe reste, seul son type change
      const s = copy(), e = atElemAt({ s }, sel.path);
      if (kind === 'xor') e.x = 1; else delete e.x;
      cands.push({ s, sel: { path: sel.path } });
    } else {
      // >=1 ou X → & : les branches se mettent en série, dans le même ordre ; si une seule branche porte un NOT et que rien
      // ne précède le groupe, elle peut aussi passer en tête (son NOT n'inverse alors qu'elle)
      const idx = sel.path[sel.path.length - 1], l = sel.path.slice(0, -1);
      const put = (order) => { const s = copy(), r = atListOf({ s }, sel.path), e = r.list[r.idx]; r.list.splice(r.idx, 1, ...order(e.br).reduce((a, x) => a.concat(x), [])); cands.push({ s, gate: { l, idx } }); };
      put((br) => br);
      const e0 = atElemAt(nt, sel.path), withNot = e0.br.filter((x) => x.some((y) => y.k === 'not'));
      if (idx === 0 && withNot.length === 1 && e0.br[0] !== withNot[0]) put((br) => { const w = br.filter((x) => x.some((y) => y.k === 'not')); return w.concat(br.filter((x) => w.indexOf(x) < 0)); });
    }
    let why = '';
    for (const c of cands) {
      const over = atOver([{ s: c.s, o: [] }]);
      if (over) { why = why || over.why; continue; }
      const s2 = atCleanElems(c.s, 0), got = atFnode(s2, [], null, { n: 0 });
      if (!atFsame(want, got)) continue;
      let ns = c.sel;
      if (c.gate) {
        // la porte & où les entrées sont arrivées : la plus petite qui contient leur place
        let best = null;
        const walk = (n) => { if (n.t === 'and' && !n.gpin && n.gl && atSamePath(n.gl, c.gate.l) && n.ge >= c.gate.idx && (!best || n.ge < best.ge)) best = n; if (n.ch) n.ch.forEach(walk); };
        walk(got);
        ns = best ? { gate: { l: best.gl, e: best.ge } } : {};
      }
      return { s: s2, sel: ns, from };
    }
    return { why: why || 'une de ses entrées passe par un NOT que ce changement déplacerait : remplacez d\'abord ce NOT par des entrées inversées' };
  }
  function atGateSet(kind) {
    const b = atProj.blocks[atCur];
    if (!b || b.lang !== 'FBD' || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    const nt = b.nets[atSel.net], r = atGateTry(nt, atSel, kind);
    if (r.same) return;
    if (r.why) { atInfo('La porte n\'a pas été changée : ' + r.why + '.', 'err'); atRender(); return; }
    atSnap(); nt.s = r.s; atSel = Object.assign({ net: atSel.net }, r.sel);
    atCommit(); atRender(true);
  }
  // ---------- Changer directement ce qui est choisi : un toucher, sans supprimer ni refaire ----------
  // Boutons de choix : celui en cours est enfoncé, toucher un autre change tout de suite. items : [clé, texte, nom complet]
  function atSegBar(bar, label, items, cur, on) {
    const w = mk('div', 'atf'), seg = mk('div', 'seg at-seg');
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
    items.forEach(([k, text, name]) => {
      const bt = mk('button', null, text); bt.type = 'button'; bt.dataset.k = k;
      bt.setAttribute('aria-pressed', String(k === cur)); bt.setAttribute('aria-label', name || text);
      bt.title = (k === cur ? 'Choix actuel : ' : 'Changer en : ') + (name || text);
      bt.addEventListener('click', () => { if (k !== cur) on(k); }); seg.appendChild(bt);
    });
    w.appendChild(mk('span', 'sub', label)); w.appendChild(seg); bar.appendChild(w);
  }
  const atGateBar = (bar, cur) => atSegBar(bar, 'Porte', AT_GATES.map(([k, sym, name]) => [k, sym + ' ' + name, 'porte ' + sym + ' (' + name + ')']), cur, atGateSet);
  // Types d'un contact (ou d'une entrée du logigramme), d'une sortie, d'une comparaison : [clé, texte du bouton, nom complet]
  const atElemKinds = (lang) => (lang === 'LAD'
    ? [['no', '┤ ├', 'contact (NO)'], ['nc', '┤/├', 'contact inversé (NF)'], ['p', '┤P├', 'front montant'], ['n', '┤N├', 'front descendant'], ['cmp', 'CMP', 'comparaison'], ['not', 'NOT', 'NOT (inverse ce qui précède)']]
    : [['no', 'Entrée', 'entrée'], ['nc', 'Inversée', 'entrée inversée'], ['p', 'P', 'front montant'], ['n', 'N', 'front descendant'], ['cmp', 'CMP', 'comparaison'], ['not', 'NOT', 'NOT (inverse ce qui précède)']]);
  const atOutKinds = (lang) => (lang === 'LAD'
    ? [['coil', '( )', 'bobine'], ['ncoil', '(/)', 'bobine inversée'], ['set', '(S)', 'mise à 1'], ['reset', '(R)', 'mise à 0']]
    : [['coil', '=', 'affectation'], ['ncoil', '/=', 'affectation inversée'], ['set', 'S', 'mise à 1'], ['reset', 'R', 'mise à 0']]);
  const AT_CMP_TXT = { '==': 'égal', '<>': 'différent', '<': 'plus petit', '<=': 'plus petit ou égal', '>': 'plus grand', '>=': 'plus grand ou égal' };
  // Familles de boîtes qui se changent l'une en l'autre en gardant leurs réglages
  const AT_FAMS = [['TON', 'TOF', 'TP'], ['CTU', 'CTD'], ['R_TRIG', 'F_TRIG'], ['ADD', 'SUB', 'MUL', 'DIV', 'MOD']];
  const AT_BOX_TXT = { TON: 'retard à la montée', TOF: 'retard à la retombée', TP: 'impulsion', CTU: 'compteur', CTD: 'décompteur', R_TRIG: 'front montant', F_TRIG: 'front descendant',
    ADD: 'addition', SUB: 'soustraction', MUL: 'multiplication', DIV: 'division', MOD: 'reste de la division' };
  const AT_BOX_SYM = { ADD: 'ADD +', SUB: 'SUB -', MUL: 'MUL ×', DIV: 'DIV ÷' };
  const atFamOf = (f) => AT_FAMS.find((fam) => fam.indexOf(f) >= 0) || null;
  // Applique un changement à ce qui est choisi dans le bloc ouvert (avec Annuler)
  function atChange(fn) {
    const b = atProj.blocks[atCur];
    if (!b || b.lang === 'SCL' || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    atSnap(); fn(b, b.nets[atSel.net]); atCommit(); atRender(true);
  }
  function atElemKind(v) {
    atChange((b, nt) => {
      const r = atSel.path && atListOf(nt, atSel.path), e = r && r.list[r.idx];
      if (!e || e.k === 'par' || e.k === v) return;
      r.list[r.idx] = v === 'cmp' ? { k: 'cmp', op: '==', a: e.v || '', b: '' } : v === 'not' ? { k: 'not' } : { k: v, v: e.v || e.a || '' };
    });
  }
  function atOutKind(v) { atChange((b, nt) => { const o = nt.o[atSel.out]; if (o && o.k !== 'box' && ['coil', 'ncoil', 'set', 'reset'].indexOf(v) >= 0) o.k = v; }); }
  // L'instance d'une boîte est-elle appelée ailleurs (autre boîte d'un schéma, ou appel écrit en SCL) ?
  function atInstElsewhere(o, name) {
    const bare = (x) => String(x || '').replace(/[#"]/g, '').toUpperCase(), N = bare(name);
    const call = new RegExp('(^|[^A-Z0-9_.])[#"]?' + N.replace(/[^A-Z0-9_]/g, '') + '"?\\s*\\(', 'i');
    return atProj.blocks.some((x) => (x.lang === 'SCL'
      ? call.test((x.body || '').replace(/\/\/.*$/gm, ''))
      : x.nets.some((nt) => nt.o.some((o2) => o2 !== o && o2.k === 'box' && bare(o2.i) === N))));
  }
  // Change une boîte en une autre de sa famille. Les réglages restent ; l'instance change de type avec la boîte si elle
  // n'est appelée nulle part ailleurs, sinon la boîte reçoit une nouvelle instance (l'ancienne reste pour les autres).
  function atBoxSet(b, o, f) {
    const fam = o && o.k === 'box' ? atFamOf(o.f) : null;
    if (!fam || fam.indexOf(f) < 0 || o.f === f) return;
    const to = AT_BOX[f], name = String(o.i || '').replace(/[#"]/g, '');
    if (to.inst && name) {
      const d = (b.kind === 'FB' && b.iface.find((x) => x.s === 'STAT' && x.n.toUpperCase() === name.toUpperCase())) || atProj.tags.find((x) => x.n.toUpperCase() === name.toUpperCase());
      if (d && d.t !== to.inst) {
        if (d.t === AT_BOX[o.f].inst && !atInstElsewhere(o, name)) { atInfo('Instance ' + d.n + ' : ' + d.t + ' changée en ' + to.inst + ', comme sa boîte.', 'ok'); d.t = to.inst; }
        else o.i = atNewInstance(b, to.inst === 'CTU' || to.inst === 'CTD' ? 'C' : to.inst === 'R_TRIG' || to.inst === 'F_TRIG' ? 'FR' : 'T', to.inst);
      }
    }
    // Compteur : l'opérande de remise à zéro (R) et celui de chargement (LD) se remplacent l'un l'autre
    if (o.f === 'CTU' && f === 'CTD') { if (o.p.R) o.p.LD = o.p.R; delete o.p.R; }
    else if (o.f === 'CTD' && f === 'CTU') { if (o.p.LD) o.p.R = o.p.LD; delete o.p.LD; }
    o.f = f;
  }
  function atBoxKind(f) { atChange((b, nt) => atBoxSet(b, nt.o[atSel.out], f)); }

  // ---------- Choisir une variable dans une liste, sous les champs de la barre ----------
  let atFields = [];      // champs de texte de la barre : { label, wrap, inp, value, on, kind, need }
  let atPick = null;      // { key, idx, auto } : champ dont la liste de choix est ouverte (key : la sélection)
  let atPickHold = false; // un choix de la liste est en cours : la saisie du champ ne doit pas s'enregistrer à sa place
  const atFine = () => { try { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return false; } };
  // Ce qui convient à un champ. kind : 'br' / 'bw' (BOOL à lire / à écrire), 'nr' / 'nw' (nombre), 'time', 'count', 'inst:TYPE'
  // Rend [[groupe, [valeurs]], ...]
  function atPickItems(b, kind) {
    const G = [], seen = new Set();
    const add = (g, vals) => { const v = vals.filter((x) => x && !seen.has(x)); v.forEach((x) => seen.add(x)); if (v.length) G.push([g, v.slice(0, 60)]); };
    const isB = (t) => t === 'BOOL', isN = (t) => t === 'INT' || t === 'DINT' || t === 'TIME';
    const io = (input, int) => IO.filter((d) => d.input === input && !!d.int === int).map((d) => d.name);
    const tags = (ok) => atProj.tags.filter((d) => ok(d.t)).map((d) => d.n);
    const loc = (ok, write) => b.iface.filter((d) => ok(d.t) && !(write && d.s === 'IN')).map((d) => '#' + d.n);
    const insts = atProj.tags.concat(b.iface);
    const paths = atPaths(atProj), data = (ok) => paths.filter((d) => ok(d[1])).map((d) => d[0]), locP = atLocalPaths(atProj, b), locD = (ok, write) => locP.filter((d) => ok(d[1]) && !(write && d[2].s === 'IN')).map((d) => '#' + d[0]);
    const inDb = paths.filter((d) => AT_BASE.indexOf(d[1]) >= 4).map((d) => ({ n: d[0], t: d[1] })); // temporisations et compteurs rangés dans un DB
    if (kind === 'br') {
      add('Entrées', io(true, false)); add('Variables', tags(isB)); add('Blocs de données', data(isB)); add('Bloc', loc(isB, false).concat(locD(isB, false))); add('Sorties', io(false, false));
      add('Temporisations, compteurs', insts.concat(inDb).filter((d) => AT_BASE.indexOf(d.t) >= 4).map((d) => d.n + '.Q'));
    } else if (kind === 'bw') { add('Sorties', io(false, false)); add('Variables', tags(isB)); add('Blocs de données', data(isB)); add('Bloc', loc(isB, true).concat(locD(isB, true))); }
    else if (kind === 'nr' || kind === 'count') {
      if (kind === 'count') add('Valeurs', ['1', '2', '3', '5', '10']);
      add('Entrées', io(true, true)); add('Variables', tags(isN)); add('Blocs de données', data(isN)); add('Bloc', loc(isN, false).concat(locD(isN, false))); add('Sorties', io(false, true));
      add('Temporisations, compteurs', insts.concat(inDb).filter((d) => ['TON', 'TOF', 'TP'].indexOf(d.t) >= 0).map((d) => d.n + '.ET').concat(insts.concat(inDb).filter((d) => d.t === 'CTU' || d.t === 'CTD').map((d) => d.n + '.CV')));
    } else if (kind === 'nw') { add('Variables', tags(isN)); add('Blocs de données', data(isN)); add('Bloc', loc(isN, true).concat(locD(isN, true))); add('Sorties', io(false, true)); }
    else if (kind === 'time') { add('Durées', ['T#500MS', 'T#1S', 'T#2S', 'T#5S', 'T#10S', 'T#30S', 'T#1M']); add('Variables', tags((t) => t === 'TIME').concat(data((t) => t === 'TIME'))); }
    else if (kind && kind.indexOf('inst:') === 0) {
      const t = kind.slice(5);
      add('Instances ' + t, (b.kind === 'FB' ? b.iface.filter((d) => d.s === 'STAT' && d.t === t).map((d) => d.n) : []).concat(atProj.tags.filter((d) => d.t === t).map((d) => d.n), inDb.filter((d) => d.t === t).map((d) => d.n), atProj.dbs.filter((d) => d.of === t).map((d) => d.name)));
    }
    return G;
  }
  // Dessine la liste du champ ouvert (filtrée par ce qui est tapé dans le champ)
  function atPickDraw(b) {
    const bar = $('atProps'), old = bar.querySelector('.at-pick'); if (old) old.remove();
    atFields.forEach((f, k) => f.wrap.classList.toggle('pick', !!atPick && atPick.idx === k));
    const f = atPick && atFields[atPick.idx]; if (!f || !f.kind) return;
    const typed = f.inp.value.trim().toUpperCase(), flt = typed && typed !== String(f.value || '').toUpperCase() ? typed : '';
    const box = mk('div', 'at-pick'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Choisir pour ' + f.label);
    let n = 0;
    atPickItems(b, f.kind).forEach(([g, vals]) => {
      const vs = vals.filter((v) => !flt || v.toUpperCase().indexOf(flt) >= 0); if (!vs.length) return;
      box.appendChild(mk('span', 'sub at-pg', g));
      vs.forEach((v) => {
        const bt = mk('button', 'mono' + (v.toUpperCase() === String(f.value || '').toUpperCase() ? ' cur' : ''), v); bt.type = 'button'; bt.dataset.v = v; n++;
        // le doigt ou la souris posés sur un choix : le champ ne doit pas enregistrer sa saisie à la place du choix
        bt.addEventListener('pointerdown', () => { atPickHold = true; setTimeout(() => { atPickHold = false; }, 700); });
        bt.addEventListener('mousedown', (ev) => ev.preventDefault()); // le champ garde le curseur
        bt.addEventListener('click', () => { atPickHold = false; const c = atOpnd(v.toUpperCase()); if (!c) return; atPick = null; f.on(c); });
        box.appendChild(bt);
      });
    });
    if (n) bar.appendChild(box);
  }
  // Après le dessin de la barre : garde la liste ouverte sur le même champ, ou l'ouvre toute seule sur le premier champ
  // obligatoire encore vide (élément qui vient d'être posé, ou pas encore nommé). À la souris, le curseur y va aussi.
  function atPickSync(b) {
    const key = JSON.stringify(atSel);
    if (atPick && (atPick.key !== key || !atFields[atPick.idx])) atPick = null;
    if (!atPick) { const k = atFields.findIndex((f) => f.need && !f.value); if (k >= 0) atPick = { key, idx: k, auto: true }; }
    atPickDraw(b);
    if (atPick && atPick.auto && atFine()) { atPick.auto = false; try { atFields[atPick.idx].inp.focus({ preventScroll: true }); } catch (e) { /* champ retiré */ } }
  }

  // ---------- Barre de propriétés de l'élément choisi ----------
  // opts : ph (exemple), expr (calcul libre), pick (ce que la liste propose, voir atPickItems), need (champ obligatoire)
  function atField(label, value, on, opts) {
    const wrap = mk('label', 'atf'); wrap.appendChild(mk('span', 'sub', label));
    let inp;
    if (opts && opts.choices) { inp = mk('select'); opts.choices.forEach(([v, t]) => { const o2 = mk('option', null, t); o2.value = v; inp.appendChild(o2); }); inp.value = value; inp.addEventListener('change', () => on(inp.value)); }
    else {
      inp = mk('input', 'mono'); inp.type = 'text'; inp.value = value || ''; inp.maxLength = 100; inp.spellcheck = false; inp.autocapitalize = 'characters';
      if (!(opts && opts.pick)) inp.setAttribute('list', 'atNames'); // les champs qui ont leur liste de choix n'ont pas besoin de celle du navigateur
      if (opts && opts.ph) inp.placeholder = opts.ph;
      const go = () => { if (atPickHold) return; const v = inp.value.trim().toUpperCase(); if (v === (value || '')) return; atPick = null; const c = opts && opts.expr ? atExpr(v) : atOpnd(v); if (v && !c) { atInfo('« ' + v + ' » n\'est pas un opérande valide : un nom (S1, MARCHE, T1.Q, #local, "GLOBAL") ou une valeur (5, TRUE, T#2S).', 'err'); inp.value = value || ''; return; } on(c); };
      inp.addEventListener('change', go); inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } });
      // La liste de choix s'ouvre sur le champ où l'on entre, et se filtre à la frappe
      const idx = atFields.length, b0 = atProj.blocks[atCur];
      atFields.push({ label, wrap, inp, value: value || '', on, kind: opts && opts.pick, need: !!(opts && opts.need) });
      inp.addEventListener('focus', () => { if (!atPick || atPick.idx !== idx) { atPick = { key: JSON.stringify(atSel), idx }; atPickDraw(b0); } });
      inp.addEventListener('input', () => { if (atPick && atPick.idx === idx) atPickDraw(b0); });
    }
    wrap.appendChild(inp); return wrap;
  }
  function atProps(b) { atFields = []; atPropsIn(b); atPickSync(b); }
  function atPropsIn(b) {
    const bar = $('atProps'); bar.textContent = '';
    if (!atSel || atSel.net == null || !b.nets[atSel.net]) { bar.appendChild(mk('span', 'sub', 'Touchez un élément d\'un réseau pour le régler, puis choisissez une instruction : elle se place juste après.')); return; }
    const nt = b.nets[atSel.net], set = (fn) => (v) => { atSnap(); fn(v); atCommit(); atRender(true); };
    const del = mk('button', 'danger', 'Supprimer'); del.addEventListener('click', atDelete);
    if (atSel.at) {
      if (atListAt(nt.s, atSel.at.l)) { bar.appendChild(mk('span', null, 'Point d\'insertion posé sur le fil : l\'instruction que vous choisissez se place là.')); return; }
      atSel = { net: atSel.net };
    }
    if (atSel.gate) {
      // Porte & du logigramme
      if (atSel.gate.pin) { bar.appendChild(mk('span', null, 'Porte & : ' + AT_GATE_PIN + '.')); return; }
      const gn = atGateFind(nt, atSel);
      if (gn) { atGateBar(bar, 'and'); bar.appendChild(mk('span', 'sub', gn.ch.length + ' entrées · une instruction choisie s\'ajoute comme entrée de cette porte')); bar.appendChild(del); return; }
      atSel = { net: atSel.net };
    }
    if (atSel.path) {
      const e = atElemAt(nt, atSel.path); if (!e) return;
      if (e.k === 'par') {
        if (b.lang === 'FBD') { atGateBar(bar, e.x ? 'xor' : 'or'); bar.appendChild(mk('span', 'sub', e.br.length + ' entrées · « Entrée en OU » en ajoute une à cette porte')); }
        else bar.appendChild(mk('span', null, 'Branche parallèle (' + e.br.length + ' branches) · « Branche parallèle » en ajoute une'));
        bar.appendChild(del); return;
      }
      if (e.k !== 'not') atSegBar(bar, 'Type', atElemKinds(b.lang), e.k, atElemKind);
      if (e.k === 'cmp') {
        bar.appendChild(atField('IN1', e.a, set((v) => { e.a = v; }), { ph: 'MOT1 ou 5', pick: 'nr', need: true }));
        atSegBar(bar, 'Comparaison', AT_CMP.map((c) => [c, c === '==' ? '=' : c, AT_CMP_TXT[c]]), e.op, set((v) => { e.op = v; }));
        bar.appendChild(atField('IN2', e.b, set((v) => { e.b = v; }), { ph: 'MOT2 ou 5', pick: 'count', need: true }));
      } else if (e.k !== 'not') bar.appendChild(atField('Opérande', e.v, set((v) => { e.v = v; }), { ph: 'S1, MARCHE...', pick: 'br', need: true }));
      else bar.appendChild(mk('span', null, 'NOT : inverse le résultat logique de ce qui est à sa gauche.'));
    } else if (atSel.out != null) {
      const o = nt.o[atSel.out]; if (!o) return;
      if (o.k !== 'box') {
        atSegBar(bar, 'Type', atOutKinds(b.lang), o.k, atOutKind);
        bar.appendChild(atField('Opérande', o.v, set((v) => { o.v = v; }), { ph: 'M1, MARCHE...', pick: 'bw', need: true }));
      } else {
        const spec = AT_BOX[o.f];
        const fam = atFamOf(o.f);
        if (fam) atSegBar(bar, 'Boîte', fam.map((f) => [f, AT_BOX_SYM[f] || f, f + ' (' + AT_BOX_TXT[f] + ')']), o.f, atBoxKind);
        else bar.appendChild(mk('strong', null, o.f === 'CALL' ? 'Appel de ' + (o.b || '?') : o.f));
        if (spec.inst || (o.f === 'CALL' && atBlockKind(o.b) === 'FB')) bar.appendChild(atField('Instance', o.i, set((v) => { o.i = v; }), { ph: 'T1', pick: 'inst:' + (spec.inst || o.b) }));
        const call = o.f === 'CALL' ? atCallParams(o) : null, params = call ? call.map((d) => d.n) : spec.ins.concat(spec.outs);
        // Ce que la liste propose pour chaque réglage, et s'il est obligatoire
        const kindOf = (n2) => {
          if (call) { const d = call.find((q) => q.n === n2), w = d && d.s !== 'IN'; return d && d.t === 'BOOL' ? (w ? 'bw' : 'br') : d && AT_SIMPLE.indexOf(d.t) >= 0 ? (w ? 'nw' : 'nr') : null; }
          return { PT: 'time', PV: 'count', R: 'br', LD: 'br', ET: 'nw', CV: 'nw', IN: 'nr', IN1: 'nr', IN2: 'count', OUT: 'nw' }[n2] || null;
        };
        const needs = !call && !spec.inst;
        params.forEach((n2) => bar.appendChild(atField(n2 === 'EXPR' ? 'Calcul' : n2, o.p[n2], set((v) => { if (v) o.p[n2] = v; else delete o.p[n2]; }), { ph: n2 === 'PT' ? 'T#2S' : n2 === 'EXPR' ? '(A + B) * 100 / C' : '', expr: n2 === 'EXPR', pick: kindOf(n2), need: needs })));
        if (spec.q) bar.appendChild(atField('Q →', o.q, set((v) => { o.q = v; }), { ph: 'bobine sur Q', pick: 'bw' }));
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
