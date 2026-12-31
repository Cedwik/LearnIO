  // ---------- Commandes de l'automate et onglets ----------
  const TABS = ['prog', 'lad', 'graf', 'exo', 'vars', 'watch', 'wire', 'chrono', 'fault', 'help'];
  // Pas à pas : pause, vitesse réduite, un cycle à la fois.
  function setPaused(v) { paused = v; $('bPause').setAttribute('aria-pressed', v); $('bPause').textContent = v ? 'Reprendre' : 'Pause'; }
  $('bPause').addEventListener('click', () => setPaused(!paused));
  $('bStep').addEventListener('click', () => { if (mode !== 'sim') return; setPaused(true); X.step(10); });
  $('speed').addEventListener('change', () => { const v = parseFloat($('speed').value); speed = v > 0 && v <= 1 ? v : 1; });

  // ---------- Mode dépannage ----------
  const FTXT = {
    sens: ['Le capteur {n} reste à 0 : il ne voit plus les caisses (capteur hors service ou fil coupé).', 'Le capteur {n} reste à 1 même sans caisse (capteur encrassé ou court-circuit).'],
    rentre: ['Le capteur de position {n} reste à 0 : l\'automate ne sait plus que le vérin est rentré.', 'Le capteur de position {n} reste à 1, même vérin sorti.'],
    sorti: ['Le capteur de position {n} reste à 0 : l\'automate ne voit jamais le vérin arriver au bout.', 'Le capteur de position {n} reste à 1, même vérin rentré.'],
    btn: ['Le bouton {n} ne transmet plus rien (contact ou fil coupé).', 'Le bouton {n} est resté collé à 1.'],
    aru: ["Le contact de l'arrêt d'urgence {n} reste ouvert : l'automate croit qu'il est enfoncé (fil coupé). C'est le bon côté : une coupure arrête l'usine.", "Le contact de l'arrêt d'urgence {n} reste fermé (contact soudé) : l'automate ne voit plus l'appui. Seule la coupure de puissance arrête encore les machines."],
    immat: ['La barrière immatérielle {n} reste à 0 : l\'automate la croit franchie (colonne déréglée ou fil coupé).', 'La barrière immatérielle {n} reste à 1 : l\'automate ne voit plus qu\'on la franchit. Seule la coupure de puissance protège encore.'],
    dlock: ['Le verrou {n} ne se libère pas alors que sa sortie est à 1 (bobine ou fil coupé) : la porte reste fermée.', 'Le verrou {n} reste libéré, même sortie à 0 : la porte peut s\'ouvrir machine en marche.'],
    door: ['Le contact de la porte {n} reste ouvert : l\'automate croit la porte ouverte (fil coupé).', 'Le contact de la porte {n} reste fermé : l\'automate ne voit plus la porte s\'ouvrir. Seule la coupure de puissance protège encore.'],
    lflr: ["Le capteur d'étage {n} reste à 0 : l'automate ne voit plus l'ascenseur arriver à cet étage.", "Le capteur d'étage {n} reste à 1, même quand l'ascenseur est ailleurs."],
    motor: ['Le moteur {n} ne tourne pas alors que sa sortie est à 1 (moteur, contacteur ou fil).', 'Le moteur {n} tourne en permanence, même sortie à 0 (contacteur collé).'],
    push: ['Le vérin {n} ne sort pas alors que sa sortie est à 1 (distributeur ou air comprimé).', 'Le vérin {n} reste sorti, même sortie à 0 (distributeur bloqué).'],
    dcmd: ['Le variateur {n} est en défaut permanent : il ne démarre plus et refuse l\'acquittement (variateur ou moteur à contrôler).', ''],
    stop: ['La butée {n} ne se lève pas alors que sa sortie est à 1.', 'La butée {n} reste levée, même sortie à 0.'],
    tnb: ['La sonde basse {n} reste à 0, même cuve pleine (sonde hors service ou fil coupé).', 'La sonde basse {n} reste à 1, même cuve vide (sonde encrassée).'],
    tnh: ['La sonde haute {n} reste à 0 : elle ne voit plus la cuve pleine. Attention au débordement !', 'La sonde haute {n} reste à 1, même cuve vide.'],
    tve: ["La vanne d'entrée {n} reste fermée alors qu'elle est commandée (vanne bloquée ou bobine coupée).", "La vanne d'entrée {n} reste ouverte, même commande à 0 (vanne bloquée ouverte)."],
    tvs: ['La vanne de sortie {n} reste fermée alors qu\'elle est commandée.', 'La vanne de sortie {n} reste ouverte, même commande à 0.'],
    tp: ['La pompe {n} ne démarre pas alors que sa sortie est à 1 (moteur, contacteur ou fil).', 'La pompe {n} tourne en permanence (contacteur collé).'],
    lbas: ["Le capteur {n} reste à 0 : l'automate ne voit plus l'ascenseur en bas.", "Le capteur {n} reste à 1, même ascenseur en haut."],
    lhaut: ["Le capteur {n} reste à 0 : l'automate ne voit plus l'ascenseur en haut.", "Le capteur {n} reste à 1, même ascenseur en bas."],
    lup: ["L'ascenseur {n} ne monte pas alors que sa sortie est à 1 (moteur ou frein).", "L'ascenseur {n} reste en haut, même sortie à 0."],
    trot: ['La table {n} ne tourne pas alors que sa sortie est à 1.', 'La table {n} reste tournée, même sortie à 0.'],
    pevac: ["La palette {n} n'est pas évacuée alors que la sortie est à 1.", ''],
  };
  const fExplain = () => (FTXT[IO[fault.i].kind] || ['', ''])[fault.kind - 1].replace('{n}', IO[fault.i].name.replace(/_CMD$/, ''));
  function fScore() { $('fScore').textContent = fTotal ? 'Pannes trouvées : ' + fFound + ' sur ' + fTotal + '.' : ''; }
  function endFault(msg) {
    X.clear_faults(); fault = null;
    $('fPlay').hidden = true; $('fNew').textContent = 'Créer une panne cachée';
    $('fMsg').textContent = msg; $('fMsg').className = '';
    fScore();
  }
  $('fNew').addEventListener('click', () => {
    const cand = IO.map((d, i) => i).filter((i) => FTXT[IO[i].kind]);
    if (!cand.length) { $('fMsg').textContent = "Cette scène n'a rien qui puisse tomber en panne."; return; }
    if (fault) fTotal--; // une panne remplacée sans réponse ne compte pas
    X.clear_faults();
    const i = cand[Math.floor(Math.random() * cand.length)];
    const k = IO[i].kind;
    // Le plus souvent « ne répond plus » ; parfois « resté collé ».
    const kind = (k === 'btn' || k === 'dcmd' || k === 'pevac' || Math.random() < 0.7) ? 1 : 2;
    fault = { i, kind }; fTries = 0; fTotal++;
    X.set_fault(i, kind);
    $('fPlay').hidden = false; $('fNew').textContent = 'Changer de panne';
    $('fMsg').textContent = "Une panne est en place. Faites tourner l'usine et observez."; $('fMsg').className = '';
    fScore();
  });
  $('fCheck').addEventListener('click', () => {
    if (!fault) return;
    const gi = parseInt($('fGuess').value, 10);
    if (gi === fault.i) { fFound++; const e = fExplain(); endFault('Bien vu. ' + e + ' La panne est réparée.'); $('fMsg').className = 'okmsg'; return; }
    fTries++;
    const hint = fTries === 1 ? "Indice : comparez ce que montre la scène avec les valeurs de l'onglet Variables."
      : 'Indice : la panne touche ' + (IO[fault.i].input ? "une entrée (ce que l'automate lit)." : "une sortie (ce que l'automate commande).");
    $('fMsg').textContent = "Ce n'est pas " + (IO[gi] ? IO[gi].name : 'cet élément') + '. ' + hint; $('fMsg').className = 'err';
  });
  $('fGive').addEventListener('click', () => { if (fault) endFault('Réponse : ' + fExplain() + ' La panne est réparée.'); });

  // ---------- Vue ladder ----------
  const NS = 'http://www.w3.org/2000/svg';
  const CW = 86, CH = 50, RX = 34, ON = '#4ccb7f', OFF = '#5b6573', TXT = '#e6e9ed';
  let ladLast = null;
  function renderLadder() {
    // Programme écrit en LAD/FBD dans l'atelier : on montre ses réseaux tels quels (et non le SCL produit)
    if (atLadderView()) { $('lad').parentNode.hidden = true; ladLast = null; return; }
    $('lad').parentNode.hidden = false;
    X.ladder_dump();
    const raw = out();
    if (raw === ladLast) return;
    ladLast = raw;
    let rungs;
    try { rungs = JSON.parse(raw); } catch (e) { return; }
    if (!Array.isArray(rungs)) return;
    const svg = $('lad');
    svg.textContent = '';
    const add = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; svg.appendChild(e); return e; };
    const wire = (x1, y1, x2, y2, on) => add('line', { x1, y1, x2, y2, stroke: on ? ON : OFF, 'stroke-width': on ? 2.5 : 1.5 });
    const label = (x, y, t, color, size, max) => { const s = String(t); const e = add('text', { x, y, 'text-anchor': 'middle', fill: color || TXT, 'font-size': size || 11, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, s.length > (max || 12) ? s.slice(0, (max || 12) - 1) + '…' : s); if (s.length > (max || 12)) { const tt = document.createElementNS(NS, 'title'); tt.textContent = s; e.appendChild(tt); } return e; };
    const size = (n) => {
      if (n.t === 'c') return { w: Math.max(1, Math.ceil((n.s.length * 6.8 + 6) / CW)), h: 1 }; // un nom long (DB_LIGNE.M.MARCHE) prend plusieurs cases
      if (n.t === 'x') return { w: Math.max(1, Math.ceil((n.s.length * 6.8 + 30) / CW)), h: 1 };
      if (n.t === 'w') return { w: 0, h: 1 };
      const k = (n.k || []).map(size);
      return n.t === 's' ? { w: k.reduce((a, b) => a + b.w, 0), h: k.reduce((a, b) => Math.max(a, b.h), 1) }
        : { w: k.reduce((a, b) => Math.max(a, b.w), 0), h: k.reduce((a, b) => a + b.h, 0) };
    };
    // Dessine un réseau dans la largeur donnée ; renvoie vrai si le courant en sort.
    const draw = (n, x, y, w, pin) => {
      const wy = y + 30;
      if (n.t === 'c') {
        const x0 = x; x += (size(n).w - 1) * CW / 2;
        wire(x0, wy, x + 30, wy, pin);
        const col = n.v ? ON : OFF;
        add('line', { x1: x + 30, y1: wy - 11, x2: x + 30, y2: wy + 11, stroke: col, 'stroke-width': 3 });
        add('line', { x1: x + 56, y1: wy - 11, x2: x + 56, y2: wy + 11, stroke: col, 'stroke-width': 3 });
        if (n.n) add('line', { x1: x + 34, y1: wy + 10, x2: x + 52, y2: wy - 10, stroke: col, 'stroke-width': 2 });
        label(x + 43, y + 13, n.s, null, 0, 110);
        const o = pin && !!n.v;
        wire(x + 56, wy, x0 + w, wy, o);
        return o;
      }
      if (n.t === 'x') {
        const bw = size(n).w * CW;
        wire(x, wy, x + 6, wy, pin);
        add('rect', { x: x + 6, y: wy - 13, width: bw - 12, height: 26, rx: 4, fill: '#1c2128', stroke: n.v ? ON : OFF, 'stroke-width': n.v ? 2 : 1 });
        add('text', { x: x + bw / 2, y: wy + 4, 'text-anchor': 'middle', fill: TXT, 'font-size': 11, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, n.s);
        const o = pin && !!n.v;
        wire(x + bw - 6, wy, x + w, wy, o);
        return o;
      }
      if (n.t === 'w') { wire(x, wy, x + w, wy, pin); return pin; }
      if (n.t === 's') {
        let cx = x, p = pin;
        for (const c of n.k) { const cw = size(c).w * CW; p = draw(c, cx, y, cw, p); cx += cw; }
        if (cx < x + w) wire(cx, wy, x + w, wy, p);
        return p;
      }
      let cy = y, any = false, lastY = wy;
      for (const c of n.k) { const o = draw(c, x, cy, w, pin); any = any || o; lastY = cy + 30; cy += size(c).h * CH; }
      wire(x, wy, x, lastY, pin); wire(x + w, wy, x + w, lastY, any);
      return any;
    };
    const cols = Math.max(2, rungs.reduce((m, r) => (r.n ? Math.max(m, size(r.n).w) : m), 0));
    // Zone des sorties : deux cases, ou plus pour un nom long
    const isBox = (o) => ['TON', 'TOF', 'R_TRIG', 'F_TRIG', 'CTU', 'CTD'].indexOf(o.t) >= 0;
    const OW = rungs.reduce((m, r) => (r.o || []).reduce((q, o) => Math.max(q, Math.ceil((isBox(o) ? o.t.length + 1 + o.s.length : o.s.length) * 6.8) + (isBox(o) ? 56 : 48)), m), 2 * CW);
    const ox = RX + cols * CW, right = ox + OW + 8;
    const lines = loadedSrc.split('\n');
    let y = 8;
    rungs.forEach((r, k) => {
      label(15, y + 26, k + 1, '#9aa4b2', 12);
      label(15, y + 39, 'l.' + r.l, '#5b6573', 9);
      if (r.z) {
        const txt = lines.slice(r.l - 1, r.e).map((l) => l.trim()).filter(Boolean);
        const shown = txt.slice(0, 6); if (txt.length > 6) shown.push('…');
        const h = shown.length * 15 + 14;
        wire(RX, y + 20, RX + 10, y + 20, true);
        add('rect', { x: RX + 10, y: y + 4, width: right - RX - 20, height: h, rx: 4, fill: '#161a20', stroke: r.v === 1 ? ON : OFF, 'stroke-dasharray': '4 3' });
        shown.forEach((t, i) => add('text', { x: RX + 18, y: y + 20 + i * 15, fill: TXT, 'font-size': 11, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, t.length > 62 ? t.slice(0, 61) + '…' : t));
        y += Math.max(CH, h + 10);
        return;
      }
      const sz = size(r.n), outs = r.o || [];
      const p = draw(r.n, RX, y, cols * CW, true);
      outs.forEach((o, i) => {
        const oy = y + i * CH, wy = oy + 30;
        if (i > 0) wire(ox, y + 30, ox, wy, p);
        if (isBox(o)) {
          wire(ox, wy, ox + 6, wy, p);
          add('rect', { x: ox + 6, y: oy + 6, width: OW - 12, height: 40, rx: 4, fill: '#1c2128', stroke: o.q ? ON : OFF, 'stroke-width': o.q ? 2 : 1 });
          label(ox + OW / 2, oy + 22, o.t + ' ' + o.s, null, 0, 110);
          label(ox + OW / 2, oy + 38, o.t === 'TON' || o.t === 'TOF' ? o.et + ' / ' + o.pt + ' ms' : o.t === 'CTU' || o.t === 'CTD' ? 'CV ' + o.cv + ' / PV ' + o.pv + (o.r ? (o.t === 'CTU' ? ' · R ' : ' · LD ') + o.r : '') : o.t === 'F_TRIG' ? 'front descendant' : 'front montant', '#9aa4b2', 10);
          add('circle', { cx: ox + OW - 16, cy: oy + 16, r: 5, fill: o.q ? ON : '#333b46' });
        } else {
          const cx = ox + Math.max(0, o.s.length * 3.4 + 4 - 51); // le symbole reste sous son nom
          wire(ox, wy, cx + 34, wy, p);
          const col = p ? ON : OFF;
          add('path', { d: 'M' + (cx + 40) + ' ' + (wy - 12) + ' q-9 12 0 24 M' + (cx + 62) + ' ' + (wy - 12) + ' q9 12 0 24', fill: 'none', stroke: col, 'stroke-width': 3 });
          if (o.t !== '=') label(cx + 51, wy + 4, o.t, col, 12);
          label(cx + 51, oy + 13, o.s, null, 0, 110);
          wire(cx + 68, wy, ox + OW - 34, wy, p);
          add('rect', { x: ox + OW - 32, y: wy - 10, width: 20, height: 20, rx: 4, fill: o.v ? ON : '#232a33' });
          label(ox + OW - 22, wy + 4, o.v ? '1' : '0', o.v ? '#0c0f12' : TXT, 12);
        }
      });
      y += Math.max(sz.h, outs.length, 1) * CH + 6;
    });
    if (!rungs.length) { add('text', { x: RX + 10, y: 30, fill: '#9aa4b2', 'font-size': 13 }, 'Aucune instruction dans le programme chargé.'); y = 50; }
    add('line', { x1: RX, y1: 4, x2: RX, y2: y, stroke: ON, 'stroke-width': 3 });
    add('line', { x1: right, y1: 4, x2: right, y2: y, stroke: OFF, 'stroke-width': 3 });
    svg.setAttribute('width', right + 12); svg.setAttribute('height', y + 6);
    svg.setAttribute('viewBox', '0 0 ' + (right + 12) + ' ' + (y + 6));
  }

  // ---------- Chronogramme ----------
  function renderChrono() {
    const c = $('chrono'), g2 = c.getContext('2d');
    const n = parseInt($('chWin').value, 10) || 1000;
    // Les deux historiques d'abord, puis les vues (un appel peut agrandir la mémoire).
    const count = X.hist_dump(n);
    const wInt = X.hist_int_width(), cInt = wInt ? X.hist_int_dump(n) : 0;
    const data = new Uint32Array(X.memory.buffer, X.hist_ptr(), count * 2);
    const dInt = new Int16Array(X.memory.buffer, X.hist_int_ptr(), cInt * wInt);
    let kInt = 0;
    const LBL = 98, RH = 22, W = Math.max(300, c.parentNode.clientWidth - 2), H = Math.max(1, IO.length) * RH + 22;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.width = W + 'px'; c.style.height = H + 'px'; }
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, W, H);
    const pw = (W - LBL - 6) / n;
    g2.font = '11px ui-monospace,Menlo,Consolas,monospace'; g2.textBaseline = 'middle';
    // Repères de temps : une ligne par seconde
    g2.strokeStyle = '#222932'; g2.lineWidth = 1; g2.fillStyle = '#5b6573'; g2.textAlign = 'center';
    for (let t = 0; t <= n; t += 100) {
      const x = LBL + (n - t) * pw;
      g2.beginPath(); g2.moveTo(x, 0); g2.lineTo(x, H - 18); g2.stroke();
      if (t % (n > 1000 ? 500 : 100) === 0) g2.fillText(t === 0 ? '0 s' : '-' + t / 100, x, H - 9);
    }
    IO.forEach((d, i) => {
      const y0 = i * RH, hi = y0 + 5, lo = y0 + RH - 5;
      g2.textAlign = 'left'; g2.fillStyle = TXT;
      const cut = d.int ? 9 : 13;
      g2.fillText(d.name.length > cut ? d.name.slice(0, cut - 1) + '…' : d.name, 4, y0 + RH / 2);
      g2.strokeStyle = d.input ? '#5aa9ff' : '#f2b53a'; g2.lineWidth = 1.6;
      g2.beginPath();
      if (d.int) { // un mot : courbe, mise à l'échelle de sa plus grande valeur sur la période
        const col = kInt++;
        let max = d.kind === 'las' || d.kind === 'pot' || d.kind === 'tniv' || d.kind === 'tve' || d.kind === 'tvs' ? 27648 : d.kind === 'dvit' || d.kind === 'dcons' ? 16384 : 1;
        for (let k = 0; k < cInt; k++) max = Math.max(max, Math.abs(dInt[k * wInt + col]));
        for (let k = 0; k < cInt; k++) {
          const x = LBL + (n - cInt + k) * pw, y = lo - (lo - hi) * Math.max(0, dInt[k * wInt + col]) / max;
          if (k) g2.lineTo(x, y); else g2.moveTo(x, y);
        }
        g2.stroke();
        if (cInt) { g2.fillStyle = '#9aa4b2'; g2.textAlign = 'right'; g2.fillText(String(dInt[(cInt - 1) * wInt + col]), LBL - 4, y0 + RH / 2); }
        return;
      }
      let prev = -1;
      for (let k = 0; k < count; k++) {
        const bit = i < 32 ? (data[k * 2] >>> i) & 1 : (data[k * 2 + 1] >>> (i - 32)) & 1;
        const x = LBL + (n - count + k) * pw, y = bit ? hi : lo;
        if (prev < 0) g2.moveTo(x, y); else if (bit !== prev) { g2.lineTo(x, prev ? hi : lo); g2.lineTo(x, y); }
        prev = bit;
      }
      if (prev >= 0) g2.lineTo(LBL + n * pw, prev ? hi : lo);
      g2.stroke();
    });
    if (!IO.length) { g2.fillStyle = '#9aa4b2'; g2.textAlign = 'left'; g2.fillText("Cette scène n'a encore aucune entrée ni sortie.", 8, 12); }
    // Curseurs de mesure A et B (numéros de cycle : ils défilent avec les courbes)
    const now = Math.round(state()[2]);
    chGeo = { LBL, pw, n, now, W };
    [['A', chCur.a, '#5aa9ff'], ['B', chCur.b, '#f2b53a']].forEach(([lb, cyc, col]) => {
      if (cyc == null) return;
      const x = LBL + (n - (now - cyc)) * pw;
      if (x < LBL || x > W) return;
      g2.strokeStyle = col; g2.lineWidth = 1.5; g2.setLineDash([4, 3]);
      g2.beginPath(); g2.moveTo(x, 0); g2.lineTo(x, H - 18); g2.stroke(); g2.setLineDash([]);
      g2.fillStyle = col; g2.textAlign = 'center'; g2.fillText(lb, x, H - 9);
    });
    const t = chCur.a != null && chCur.b != null ? 'A → B : ' + Math.abs(chCur.b - chCur.a) * 10 + ' ms (' + Math.abs(chCur.b - chCur.a) + ' cycles)' : chCur.a != null ? 'Touchez le chronogramme pour placer le curseur B.' : 'Touchez le chronogramme pour placer le curseur A, puis le curseur B : l\'écart s\'affiche ici.';
    if ($('chCurTxt').textContent !== t) $('chCurTxt').textContent = t;
    $('chClear').disabled = chCur.a == null; // rien à effacer : le bouton attend
  }
  // Curseurs : un toucher place A, le suivant B, le suivant recommence avec A.
  let chCur = { a: null, b: null }, chGeo = null;
  $('chrono').addEventListener('click', (e) => {
    if (!chGeo) return;
    const r = $('chrono').getBoundingClientRect(), x = (e.clientX - r.left) * (chGeo.W / (r.width || 1));
    if (x < chGeo.LBL) return;
    const cyc = Math.round(chGeo.now - (chGeo.n - (x - chGeo.LBL) / chGeo.pw));
    if (chCur.a == null || chCur.b != null) chCur = { a: cyc, b: null }; else chCur.b = cyc;
    renderChrono();
  });
  $('chClear').addEventListener('click', () => { chCur = { a: null, b: null }; renderChrono(); });


