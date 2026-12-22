  // ---------- Dessin ----------
  const cv = $('scene'), ctx = cv.getContext('2d');
  // Vue penchée : projection orthographique. On tourne autour de l'usine (cam.ang) et on l'incline (cam.tilt, angle au-dessus du sol).
  const SX = 34.6, TILT0 = Math.asin(20 / 34.6);
  let SY = 20, SZ = 40;
  const applyTilt = () => { SY = SX * Math.sin(cam.tilt); SZ = SX * Math.SQRT2 * Math.cos(cam.tilt); };
  // Les convoyeurs sont dessinés bas (demi-hauteur) pour ne pas cacher la case de derrière.
  const BH = 0.5;
  const zz = (z) => (z <= 1 ? z * BH : BH + (z - 1));
  // Caméra : zoom, déplacement (en pixels d'écran) et rotation de la vue par quarts de tour.
  const cam = { zoom: 1, px: 0, py: 0, ang: 0, tilt: TILT0, flat: false }; // flat : vue de dessus, à plat
  const U = 44; // taille d'une case en vue de dessus
  // Coordonnées de la grille -> coordonnées de la vue (tournée de cam.ang autour du centre de l'usine), et l'inverse.
  const RAD = () => Math.hypot(scene.w, scene.h) / 2;
  function V(x, y) {
    const c = Math.cos(cam.ang), s = Math.sin(cam.ang), dx = x - scene.w / 2, dy = y - scene.h / 2, r = RAD();
    return [dx * c - dy * s + r, dx * s + dy * c + r];
  }
  function invV(a, b) {
    const c = Math.cos(cam.ang), s = Math.sin(cam.ang), r = RAD(), u = a - r, v = b - r;
    return [u * c + v * s + scene.w / 2, -u * s + v * c + scene.h / 2];
  }
  const PV = (a, b, z) => (cam.flat ? [a * U, b * U] : [(a - b) * SX, (a + b) * SY - zz(z) * SZ]);
  let ZOFF = 0; // décalage de hauteur (pièces posées sur un convoyeur en hauteur)
  const P = (x, y, z) => { const v = V(x, y); return PV(v[0], v[1], z + ZOFF); };
  const UPZ = 1.2; // un étage
  const dk = (x, y) => { const v = V(x, y); return v[0] + v[1]; }; // profondeur : plus c'est grand, plus c'est devant
  let view = { scale: 1, minX: 0, minY: 0, dpr: 1 };
  // Cadre de l'usine dans le dessin, pour la rotation et l'inclinaison actuelles.
  function bounds() {
    if (cam.flat) { // vue de dessus : le rectangle tourné, au plus juste
      const c = [[0, 0], [scene.w, 0], [0, scene.h], [scene.w, scene.h]].map((q) => P(q[0], q[1], 0));
      const xs = c.map((q) => q[0]), ys = c.map((q) => q[1]);
      return [Math.min(...xs) - 8, Math.max(...xs) + 8, Math.min(...ys) - 30, Math.max(...ys) + 8];
    }
    // Vue penchée : le cercle qui entoure l'usine, pour que le cadre ne change pas en tournant.
    const r = RAD(), e = r * Math.SQRT2;
    return [-e * SX - 8, e * SX + 8, (2 * r - e) * SY - zz(2.4) * SZ - 26, (2 * r + e) * SY + 14];
  }
  // Ajuste le dessin au cadre du canevas (sans changer sa taille) : appelé quand on tourne ou qu'on incline.
  function fitView() {
    const [x0, x1, y0, y1] = bounds(), cw = view.cssW || 1, ch = view.cssH || 1;
    const sc = Math.min(cw / (x1 - x0), ch / (y1 - y0));
    view.scale = sc; view.minX = x0 - (cw / sc - (x1 - x0)) / 2; view.minY = y0 - (ch / sc - (y1 - y0)) / 2;
  }
  function layout() {
    const t0 = cam.tilt; if (!cam.flat) { cam.tilt = TILT0; applyTilt(); } // taille du canevas : celle de l'inclinaison par défaut
    const [minX, maxX, minY, maxY] = bounds();
    if (!cam.flat) { cam.tilt = t0; applyTilt(); }
    const avail = Math.max(240, $('stage').clientWidth);
    let scale = avail / (maxX - minX);
    // En plein écran (mode Simulation), l'usine prend toute la hauteur laissée par les barres et le pupitre.
    const full = document.body.classList.contains('fs-scene') && !$('desk').hidden;
    const used = full ? document.querySelector('header').offsetHeight + document.querySelector('.story').offsetHeight + document.querySelector('.viewbar').offsetHeight + $('desk').offsetHeight + 8 : 0;
    const maxH = Math.max(260, full ? window.innerHeight - used : window.innerHeight * 0.62);
    if ((maxY - minY) * scale > maxH) scale = maxH / (maxY - minY);
    const cssW = Math.floor((maxX - minX) * scale), cssH = Math.floor((maxY - minY) * scale);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = cssW + 'px'; cv.style.height = 'auto';
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    view = { scale, minX, minY, dpr, cssW, cssH };
    fitView();
    clampCam();
    size3d();
  }
  function path(a, proj, fill, stroke) {
    ctx.beginPath();
    for (let i = 0; i < a.length; i++) { const q = proj(a[i][0], a[i][1], a[i][2]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }
  const quad = (a, fill, stroke) => path(a, P, fill, stroke);    // points donnés dans la grille
  // Côtés d'un rectangle de la grille : [coin, coin, normale] ; un côté se voit si sa normale va vers nous.
  function sides(x0, y0, x1, y1) {
    return [[[x0, y1], [x1, y1], [0, 1]], [[x1, y0], [x1, y1], [1, 0]], [[x0, y0], [x1, y0], [0, -1]], [[x0, y0], [x0, y1], [-1, 0]]].map((sd) => {
      const c = Math.cos(cam.ang), s = Math.sin(cam.ang), na = sd[2][0] * c - sd[2][1] * s, nb = sd[2][0] * s + sd[2][1] * c;
      return { a: sd[0], b: sd[1], vis: na + nb > 1e-6, left: na - nb < 0 };
    });
  }
  // Pavé aligné sur la grille. c = [dessus, face de gauche, face de droite, contour du dessus]
  function box3(x0, y0, x1, y1, z0, z1, c) {
    if (!cam.flat) for (const sd of sides(x0, y0, x1, y1)) if (sd.vis) quad([[sd.a[0], sd.a[1], z0], [sd.b[0], sd.b[1], z0], [sd.b[0], sd.b[1], z1], [sd.a[0], sd.a[1], z1]], sd.left ? c[1] : c[2]);
    quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c[0], c[3]);
  }
  function seg(a, b, color, width) {
    const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke();
  }
  function chevron(cx, cy, z, d, color) {
    const q = [-d[1], d[0]];
    const tip = [cx + d[0] * 0.3, cy + d[1] * 0.3, z];
    seg([cx - d[0] * 0.3, cy - d[1] * 0.3, z], tip, color, 2.2);
    seg([cx + d[0] * 0.05 + q[0] * 0.18, cy + d[1] * 0.05 + q[1] * 0.18, z], tip, color, 2.2);
    seg([cx + d[0] * 0.05 - q[0] * 0.18, cy + d[1] * 0.05 - q[1] * 0.18, z], tip, color, 2.2);
  }
  // Citerne : cylindre (16 facettes) avec son liquide. v = { vin, vout, pump, alarm, hasPump } ou null pour l'aperçu.
  function drawTank(x, y, lvl, v, bad) {
    const cx = x + 0.5, cy = y + 0.5, r = 0.4, N = 16, zt = 2.2;
    const pt = (k, z, rr) => [cx + Math.cos(k / N * 2 * Math.PI) * (rr || r), cy + Math.sin(k / N * 2 * Math.PI) * (rr || r), z];
    const c = Math.cos(cam.ang), sn = Math.sin(cam.ang);
    const facing = (k) => { const a = (k + 0.5) / N * 2 * Math.PI, na = Math.cos(a) * c - Math.sin(a) * sn, nb = Math.cos(a) * sn + Math.sin(a) * c; return na + nb; };
    const ring = (z, rr) => Array.from({ length: N }, (_, k) => pt(k, z, rr));
    const shell = bad ? '#ff6b5e' : (v && v.alarm) ? '#ff6b5e' : '#9aa4b2';
    if (cam.flat) {
      quad(ring(zt), '#141a21', shell);
      ctx.globalAlpha = 0.25 + 0.65 * Math.max(0, Math.min(1, lvl)); quad(ring(zt, r * 0.85), '#3f8fe0'); ctx.globalAlpha = 1;
    } else {
      quad(ring(0), '#10161d');
      for (let k = 0; k < N; k++) if (facing(k) <= 0) quad([pt(k, 0), pt(k + 1, 0), pt(k + 1, zt), pt(k, zt)], '#1c2530'); // paroi du fond, vue de l'intérieur
      const zl = 0.05 + Math.max(0, Math.min(1, lvl)) * (zt - 0.1);
      if (lvl > 0.005) {
        for (let k = 0; k < N; k++) { const f = facing(k); if (f > 0) quad([pt(k, 0.05, r * 0.96), pt(k + 1, 0.05, r * 0.96), pt(k + 1, zl, r * 0.96), pt(k, zl, r * 0.96)], f > 0.7 ? '#2f7fd0' : '#2a6db3'); }
        quad(ring(zl, r * 0.96), '#5aa9ff');
      }
      ctx.globalAlpha = 0.28;
      for (let k = 0; k < N; k++) if (facing(k) > 0) quad([pt(k, 0), pt(k + 1, 0), pt(k + 1, zt), pt(k, zt)], '#9aa4b2');
      ctx.globalAlpha = 1;
      path(ring(zt), P, null, shell); path(ring(0), P, null, shell);
      // Graduations 10 % et 90 % (les deux sondes)
      for (const f of [0.1, 0.9]) { const z = 0.05 + f * (zt - 0.1); seg(pt(N * 0.125, z, r * 1.02), pt(N * 0.125, z, r * 1.15), '#f2b53a', 2); }
    }
    if (!v) return;
    // Vanne d'entrée (en haut, côté ouest) et vanne de sortie (en bas, côté est) : vertes quand elles laissent passer.
    const valve = (px, py, z, open) => box3(px - 0.09, py - 0.09, px + 0.09, py + 0.09, z - 0.09, z + 0.09, open > 0.01 ? ['#4ccb7f', '#2f9c5e', '#237a48'] : ['#7d8793', '#5f6873', '#4c545e']);
    seg([cx - 0.75, cy, zt + 0.15], [cx - 0.2, cy, zt + 0.15], '#c3cad4', 4);
    valve(cx - 0.55, cy, zt + 0.15, v.vin);
    if (v.vin > 0.01 && !cam.flat) { ctx.globalAlpha = 0.6; seg([cx - 0.2, cy, zt + 0.1], [cx - 0.2, cy, 0.1 + lvl * 2], '#5aa9ff', 2 + 3 * v.vin); ctx.globalAlpha = 1; }
    seg([cx + r, cy, 0.25], [cx + 0.85, cy, 0.25], '#c3cad4', 4);
    valve(cx + 0.62, cy, 0.25, v.vout);
    if (v.hasPump) box3(cx + 0.66, cy - 0.32, cx + 0.92, cy - 0.12, 0, 0.36, v.pump ? ['#4ccb7f', '#2f9c5e', '#237a48'] : ['#66727f', '#4a5564', '#3d4754']);
  }
  // Colonne lumineuse : v = { r, o, g, s } (allumés) ou null pour l'aperçu.
  function drawLight(x, y, v, bad) {
    const cx = x + 0.5, cy = y + 0.5, e = 0.09;
    box3(cx - 0.18, cy - 0.18, cx + 0.18, cy + 0.18, 0, 0.12, bad ? ['#ff6b5e', '#c0443a', '#99352d'] : ['#3d4754', '#2f3742', '#262d36']);
    seg([cx, cy, 0.1], [cx, cy, 1.5], bad ? '#ff6b5e' : '#9aa4b2', 3);
    const segs = [['g', 1.5, ['#4ccb7f', '#2f9c5e', '#237a48'], ['#24412f', '#1c3324', '#16281d']], ['o', 1.8, ['#f2a23a', '#c27e22', '#9c651a'], ['#4a3a20', '#3a2e19', '#2e2414']], ['r', 2.1, ['#ff6b5e', '#c0443a', '#99352d'], ['#4a2522', '#3a1d1a', '#2e1715']]];
    for (const [k, z, on, off] of segs) box3(cx - e, cy - e, cx + e, cy + e, z, z + 0.28, (v ? v[k] : true) ? on : off);
    box3(cx - e, cy - e, cx + e, cy + e, 2.4, 2.55, v && v.s ? ['#e6e9ed', '#aab4c0', '#8f9aa7'] : ['#2b3138', '#22272d', '#1b1f24']); // sonnerie
  }
  // Décor : barrière, rayonnage, armoire, cône. Le marquage au sol est dessiné avec le sol (drawMark).
  function drawDeco(p, bad) {
    const x = p.x, y = p.y, cx = x + 0.5, cy = y + 0.5, d = DV[p.d] || DV.E, q = [-d[1], d[0]];
    const tint = (c) => (bad ? ['#ff6b5e', '#c0443a', '#99352d', '#ff8b80'] : c);
    const k = p.kind;
    if (k === 'barriere') { // le long du bord de la case, du côté de la direction
      const ex = cx + d[0] * 0.45, ey = cy + d[1] * 0.45, A = [ex - q[0] * 0.5, ey - q[1] * 0.5], B = [ex + q[0] * 0.5, ey + q[1] * 0.5];
      for (const t of [0, 0.5, 1]) { const px = A[0] + (B[0] - A[0]) * t, py = A[1] + (B[1] - A[1]) * t; seg([px, py, 0], [px, py, 1.15], bad ? '#ff6b5e' : '#3d4754', 3); }
      for (const z of [0.55, 1.1]) seg([A[0], A[1], z], [B[0], B[1], z], bad ? '#ff6b5e' : '#f2c200', 3);
    } else if (k === 'rayonnage') { // étagères le long du côté opposé à la direction
      const bx = cx - d[0] * 0.2, by = cy - d[1] * 0.2, hx = Math.abs(q[0]) * 0.46 + Math.abs(d[0]) * 0.25, hy = Math.abs(q[1]) * 0.46 + Math.abs(d[1]) * 0.25;
      for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) seg([bx + sa * hx, by + sb * hy, 0], [bx + sa * hx, by + sb * hy, 2.6], bad ? '#ff6b5e' : '#3f7fc4', 3);
      for (const z of [0.25, 1.2, 1.9, 2.55]) {
        quad([[bx - hx, by - hy, z], [bx + hx, by - hy, z], [bx + hx, by + hy, z], [bx - hx, by + hy, z]], bad ? 'rgba(255,107,94,.3)' : '#8a6634', bad ? '#ff6b5e' : '#f2a23a');
        if (z < 2.5) box3(bx - hx * 0.5, by - hy * 0.5, bx + hx * 0.2, by + hy * 0.2, z, z + 0.4, tint(C_BOX[0]));
      }
    } else if (k === 'armoire') {
      const bx = cx - d[0] * 0.25, by = cy - d[1] * 0.25, hx = Math.abs(q[0]) * 0.35 + Math.abs(d[0]) * 0.18, hy = Math.abs(q[1]) * 0.35 + Math.abs(d[1]) * 0.18;
      box3(bx - hx, by - hy, bx + hx, by + hy, 0, 2.0, tint(['#b9c2cc', '#8f9aa7', '#7d8793', '#5f6873']));
      const fx = bx + d[0] * (Math.abs(d[0]) * 0.18 + Math.abs(d[1]) * 0.18) + d[0] * 0.01, fy = by + d[1] * 0.19;
      seg([fx + q[0] * 0.2, fy + q[1] * 0.2, 1.0], [fx + q[0] * 0.2, fy + q[1] * 0.2, 1.3], '#2b3138', 3); // poignée
    } else { // cône de signalisation
      box3(cx - 0.16, cy - 0.16, cx + 0.16, cy + 0.16, 0, 0.05, tint(['#2b3138', '#22272d', '#1b1f24']));
      seg([cx, cy, 0.05], [cx, cy, 0.85], bad ? '#ff6b5e' : '#ff7a1a', 9);
      seg([cx, cy, 0.45], [cx, cy, 0.58], '#e6e9ed', 9);
    }
  }
  // Marquage au sol : bandes jaunes en biais, dans le sens de la direction.
  function drawMark(p) {
    const x = p.x, y = p.y, flip = p.d === 'S' || p.d === 'N';
    quad([[x + 0.03, y + 0.03, 0], [x + 0.97, y + 0.03, 0], [x + 0.97, y + 0.97, 0], [x + 0.03, y + 0.97, 0]], '#2a2716', '#f2c200');
    for (let t = 0.3; t < 2; t += 0.35) {
      const a0 = Math.max(0, t - 1), a1 = Math.min(1, t);
      const A = [a0, t - a0], B = [a1, t - a1];
      const m = (u) => [x + 0.06 + 0.88 * (flip ? 1 - u[0] : u[0]), y + 0.06 + 0.88 * u[1], 0]; // à l'intérieur du cadre
      seg(m(A), m(B), '#f2c200', 3);
    }
  }
  // Convoyeur en virage : bord intérieur et extérieur en quart de cercle, lattes qui suivent le virage.
  function curvePt(p, cvs, r, th, z) {
    const d = DV[p.d], a = 0.5 - r * Math.cos(th), l = cvs * (0.5 - r * Math.sin(th));
    return [p.x + 0.5 + a * d[0] - l * d[1], p.y + 0.5 + a * d[1] + l * d[0], z];
  }
  // Couleurs lues par le capteur : 1 rouge, 2 vert, 3 bleu, 4 sans couleur
  const COLS = [null, '#d64541', '#3fae5a', '#3f7fd6', '#c9a46a'], COL_TXT = ['', 'rouge', 'vert', 'bleu', 'sans couleur'];
  const C_PAINT = [['#d64541', '#a8322f', '#8a2826', '#8a2826'], ['#3fae5a', '#2f8545', '#246a37', '#246a37'], ['#3f7fd6', '#2f62a8', '#254f88', '#254f88']];
  // Aiguillage : bras le long du bord opposé (repos) ou en biais vers le côté de sortie (pivoté).
  function drawDiv(x, y, hd, side, on, bad) {
    const d = DV[hd] || DV.E, s = side === 'gauche' ? -1 : 1, q = [-d[1] * s, d[0] * s];
    const px = x + 0.5 - d[0] * 0.42 - q[0] * 0.42, py = y + 0.5 - d[1] * 0.42 - q[1] * 0.42;
    const tip = on ? [px + (d[0] + q[0]) * 0.55, py + (d[1] + q[1]) * 0.55] : [px + d[0] * 0.8, py + d[1] * 0.8];
    box3(px - 0.08, py - 0.08, px + 0.08, py + 0.08, 1, 1.3, bad ? ['#ff6b5e', '#c0443a', '#99352d'] : ['#5f6873', '#4c545e', '#3d4754']);
    seg([px, py, 1.15], [tip[0], tip[1], 1.15], bad ? '#ff6b5e' : on ? '#4ccb7f' : '#f2b53a', 6);
  }
  // Porte de sécurité, sur le bord de la case du côté de sa direction : fermée dans l'alignement, ouverte d'un quart de tour.
  function drawDoor(p, open, bad) {
    const d = DV[p.d] || DV.E, q = [-d[1], d[0]], ex = p.x + 0.5 + d[0] * 0.45, ey = p.y + 0.5 + d[1] * 0.45;
    const A = [ex - q[0] * 0.5, ey - q[1] * 0.5], B = [ex + q[0] * 0.5, ey + q[1] * 0.5];
    const hinge = A, far = open ? [A[0] - d[0] * 0.85, A[1] - d[1] * 0.85] : [A[0] + q[0] * 0.92, A[1] + q[1] * 0.92];
    const post = bad ? '#ff6b5e' : '#3d4754', frame = bad ? '#ff6b5e' : open ? '#ff6b5e' : '#f2c200';
    for (const pt of [A, B]) seg([pt[0], pt[1], 0], [pt[0], pt[1], 1.5], post, 4);
    seg([hinge[0], hinge[1], 1.5], [B[0], B[1], 1.5], post, 3);
    quad([[hinge[0], hinge[1], 0.1], [far[0], far[1], 0.1], [far[0], far[1], 1.35], [hinge[0], hinge[1], 1.35]], 'rgba(154,164,178,.35)', frame);
  }
  const C_CONV = ['#2f3742', '#232a33', '#1a1f26', '#465160'];
  const C_SRC = ['#3a4c63', '#2b3a4d', '#223040', '#52698a'];
  const C_BODY = ['#66727f', '#4a5564', '#3d4754'];
  const C_PLATE = ['#c3cad4', '#aab4c0', '#8f9aa7'];
  const C_BOX = [['#d99a2e', '#a8731d', '#8a5d15', '#8a5d15'], ['#c3ced9', '#8d9aa8', '#6d7986', '#6d7986']];

  function render(st) {
    const { w, h, parts } = scene, edit = mode === 'edit';
    const ioOn = (i) => i >= 0 && st[ST.IO + i] > 0.5;
    const ioVal = (i) => (i >= 0 ? st[ST.IO + i] : 0);
    const runSpeed = (r) => { const d = runIo[r]; return !d ? 0 : d.drive ? Math.max(0, Math.min(1, st[ST.IO + d.i] / 16384)) : (st[ST.IO + d.i] > 0.5 ? 1 : 0); };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const k = view.scale * view.dpr * cam.zoom;
    ctx.setTransform(k, 0, 0, k, -view.minX * k + cam.px * view.dpr, -view.minY * k + cam.py * view.dpr);
    // Sol et quadrillage
    quad([[0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0]], '#1b2027', '#2c333d');
    if (showGrid) { // quadrillage des cases (bouton « Grille »)
      const gl = edit ? '#313a46' : '#222932';
      for (let x = 1; x < w; x++) seg([x, 0, 0], [x, h, 0], gl, 1);
      for (let y = 1; y < h; y++) seg([0, y, 0], [w, y, 0], gl, 1);
    }

    const labels = [], B = [];
    // Marquages au sol, sous tout le reste
    parts.forEach((p) => { if (isMark(p)) drawMark(p); });
    // Couche du sol : dans l'ordre de profondeur
    const floorParts = parts.map((p, i) => i).filter((i) => parts[i].x != null && parts[i].t !== 'sens' && parts[i].t !== 'stop' && parts[i].t !== 'vfd' && !isMark(parts[i]));
    floorParts.sort((a, b) => dk(parts[a].x + 0.5, parts[a].y + 0.5) - dk(parts[b].x + 0.5, parts[b].y + 0.5));
    let kPush = 0, kBin = 0, kTank = 0, kLift = 0, kTurn = 0, kPal = 0;
    const pushIdx = {}, binIdx = {}, tankIdx = {}, liftIdx = {}, turnIdx = {}, palIdx = {};
    parts.forEach((p, i) => { if (p.t === 'push') pushIdx[i] = kPush++; if (p.t === 'bin') binIdx[i] = kBin++; if (p.t === 'tank') tankIdx[i] = kTank++; if (p.t === 'lift') liftIdx[i] = kLift++; if (p.t === 'turn') turnIdx[i] = kTurn++; if (p.t === 'pal') palIdx[i] = kPal++; });
    for (const i of floorParts) {
      const p = parts[i], x = p.x, y = p.y, cx = x + 0.5, cy = y + 0.5;
      if (p.t === 'conv') {
        const d = DV[p.d], q = [-d[1], d[0]], run = runOf[y * w + x];
        const mi = ioIndex(parts[headOf[y * w + x]] ? parts[headOf[y * w + x]].name : '');
        const lv = lvlOf(p), cvs = curveAt[y * w + x];
        if (lv) { // en hauteur : quatre pieds, puis la bande un, deux ou trois étages plus haut
          for (const [a2, b2] of [[0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]]) seg([x + a2, y + b2, 0], [x + a2, y + b2, 1 + lv * UPZ - 0.3], '#5f6873', 3);
          ZOFF = lv * UPZ;
        }
        box3(x, y, x + 1, y + 1, lv ? 0.7 : 0, 1, C_CONV);
        const col = runSpeed(run) > 0.01 ? '#b98a2c' : '#465160';
        if (cvs) { // virage : quart de cercle autour du coin intérieur
          const N = 8, arc = (r) => { for (let k = 0; k < N; k++) seg(curvePt(p, cvs, r, k / N * Math.PI / 2, 1), curvePt(p, cvs, r, (k + 1) / N * Math.PI / 2, 1), '#8f9aa7', 1.5); };
          arc(0.2); arc(0.8);
          for (let s = 0; s < 2; s++) { const th = (((phase[run] || 0) + s * 0.5) % 1) * Math.PI / 2; seg(curvePt(p, cvs, 0.24, th, 1), curvePt(p, cvs, 0.76, th, 1), col, 2.5); }
          if (edit) { const m = curvePt(p, cvs, 0.5, Math.PI / 4, 1), t = [Math.SQRT1_2 * d[0] - (-cvs * Math.SQRT1_2) * d[1], Math.SQRT1_2 * d[1] + (-cvs * Math.SQRT1_2) * d[0]]; chevron(m[0], m[1], 1, t, '#e6e9ed'); }
        } else if (p.rol) { // rouleaux : 4 rouleaux fixes qui s'allument quand le tronçon tourne
          for (let s = 0; s < 4; s++) { const a = -0.375 + s * 0.25, px = cx + d[0] * a, py = cy + d[1] * a; seg([px - q[0] * 0.44, py - q[1] * 0.44, 1], [px + q[0] * 0.44, py + q[1] * 0.44, 1], col === '#465160' ? '#8f9aa7' : col, 4); }
        } else for (let s = 0; s < 2; s++) {
          const a = (((phase[run] || 0) + s * 0.5) % 1) - 0.5;
          const px = cx + d[0] * a, py = cy + d[1] * a;
          seg([px - q[0] * 0.4, py - q[1] * 0.4, 1], [px + q[0] * 0.4, py + q[1] * 0.4, 1], col, 2.5);
        }
        if (edit && !cvs) chevron(cx, cy, 1, d, '#e6e9ed');
        if (headOf[y * w + x] === i && p.name) { const lp = P(cx, cy, 1); labels.push({ t: p.name || '', p: [lp[0], lp[1] + 17], on: ioOn(mi), flat: true }); }
        ZOFF = 0;
      } else if (p.t === 'lift') {
        const k = liftIdx[i], pos = st[ST.LIFTS + k] || 0, d = DV[p.d], deck = 1 + pos * UPZ, top = (p.floors || 2) - 1;
        for (const [a2, b2] of [[0.06, 0.06], [0.94, 0.06], [0.06, 0.94], [0.94, 0.94]]) seg([x + a2, y + b2, 0], [x + a2, y + b2, 1 + top * UPZ + 0.25], '#7d8793', 3);
        const on = ioOn(ioIndex(p.name + '_M'));
        B.push({ k: dk(cx, cy) - 0.3, f: () => { box3(x + 0.1, y + 0.1, x + 0.9, y + 0.9, deck - 0.12, deck, on ? ['#b98a2c', '#8a6a24', '#6d541d', '#e6e9ed'] : C_CONV); chevron(cx, cy, deck, d, '#e6e9ed'); } });
        const atLvl = Math.abs(pos - Math.round(pos)) <= 0.02;
        labels.push({ t: p.name + (!atLvl ? ' …' : top === 1 ? (pos < 0.5 ? ' bas' : ' haut') : ' étage ' + Math.round(pos)), p: P(cx, cy, 1 + top * UPZ + 0.5), on: !atLvl });
      } else if (p.t === 'light') {
        const on = (s2) => ioOn(ioIndex(p.name + s2));
        const v = { r: on('_R'), o: on('_O'), g: on('_V'), s: on('_S') };
        B.push({ k: dk(cx, cy) + 0.1, f: () => drawLight(x, y, v, false) });
        labels.push({ t: p.name + (v.s ? ' ♪' : ''), p: P(cx, cy, 2.95), on: v.r || v.o || v.g || v.s, bad: v.r });
      } else if (p.t === 'door') {
        const op = !ioOn(ioIndex(p.name));
        B.push({ k: dk(cx, cy) + 0.1, f: () => drawDoor(p, op, false) });
        labels.push({ t: p.name + (op ? ' ouverte' : ' fermée'), p: P(cx, cy, 1.9), on: !op, bad: op });
      } else if (p.t === 'deco') {
        B.push({ k: dk(cx, cy) + 0.1, f: () => drawDeco(p, false) });
      } else if (p.t === 'turn') {
        const k = turnIdx[i], a = st[ST.TURNS + k] || 0, ang = a * Math.PI / 2, d0 = DV[p.d];
        const d = [d0[0] * Math.cos(ang) - d0[1] * Math.sin(ang), d0[0] * Math.sin(ang) + d0[1] * Math.cos(ang)];
        box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 0.7, ['#3d4754', '#2f3742', '#262d36']);
        const corner = (sa, sb) => [cx + (d[0] * sa - d[1] * sb) * 0.47, cy + (d[1] * sa + d[0] * sb) * 0.47, 1];
        const on = ioOn(ioIndex(p.name + '_M'));
        quad([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], on ? '#6d541d' : '#2f3742', '#8f9aa7');
        chevron(cx, cy, 1, d, a <= 0.001 || a >= 0.999 ? '#e6e9ed' : '#f2b53a');
        labels.push({ t: p.name + (a <= 0.001 ? ' A' : a >= 0.999 ? ' B' : ' …'), p: P(cx, cy, 1.6), on: a > 0.001 && a < 0.999 });
      } else if (p.t === 'pal') {
        const k = palIdx[i], n = Math.round(st[ST.PALS + k * 2] || 0), ev = st[ST.PALS + k * 2 + 1] || 0;
        ctx.globalAlpha = 1 - ev;
        box3(x + 0.06, y + 0.06, x + 0.94, y + 0.94, 0, 0.22, ['#b88a4a', '#8a6634', '#6e5129', '#5c4422']);
        ctx.globalAlpha = 1;
        labels.push({ t: p.name + ' ' + n + '/4', p: P(cx, cy, 1.4), on: n >= 4, bad: false });
      } else if (p.t === 'src') {
        box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 1.5, C_SRC);
        chevron(cx, cy, 1.5, DV[p.d], '#e6e9ed');
        const cc = p.kind === 'metal' ? [C_BOX[1][0]] : p.kind === 'mix' ? [C_BOX[0][0], C_BOX[1][0]] : [C_BOX[0][0]];
        cc.forEach((c, n) => { const o = P(cx, cy, 1.5); ctx.fillStyle = c; ctx.fillRect(o[0] - 8 + n * 9, o[1] + 11, 7, 7); });
      } else if (p.t === 'bin') {
        const x0 = x + 0.04, y0 = y + 0.04, x1 = x + 0.96, y1 = y + 0.96, sd = sides(x0, y0, x1, y1);
        const wall = (q, fill, stroke) => quad([[q.a[0], q.a[1], 0], [q.b[0], q.b[1], 0], [q.b[0], q.b[1], 0.6], [q.a[0], q.a[1], 0.6]], fill, stroke);
        quad([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], '#10161d');
        if (!cam.flat) sd.filter((q) => !q.vis).forEach((q) => wall(q, q.left ? '#18222d' : '#1c2835')); // parois du fond, vues de l'intérieur
        const kb = binIdx[i];
        B.push({ k: dk(cx, cy) + 0.95, f: () => {
          if (!cam.flat) sd.filter((q) => q.vis).forEach((q) => wall(q, q.left ? '#2b3a48' : '#223040', '#3b4d60'));
          else quad([[x0, y0, 0.6], [x1, y0, 0.6], [x1, y1, 0.6], [x0, y1, 0.6]], null, '#3b4d60');
          const n = Math.round(st[ST.BINS + kb * 2] + st[ST.BINS + kb * 2 + 1]);
          const o = P(cx, cy, 0.3);
          ctx.fillStyle = '#e6e9ed'; ctx.font = 'bold 12px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(n), o[0], o[1]);
        } });
      } else if (p.t === 'tank') {
        const o = ST.TANKS + tankIdx[i] * ST.TF, lvl = st[o] || 0;
        const v = { vin: st[o + 1] || 0, vout: st[o + 2] || 0, pump: st[o + 3] > 0.5, alarm: Math.round(st[o + 4] || 0), hasPump: !!p.pump };
        B.push({ k: dk(cx, cy) + 0.5, f: () => drawTank(x, y, lvl, v, false) });
        labels.push({ t: p.name + ' ' + Math.round(lvl * 100) + ' %' + (v.alarm === 1 ? ' DÉBORDE' : v.alarm === 2 ? ' À SEC' : ''), p: P(cx, cy, 2.75), on: v.vin > 0.01 || v.vout > 0.01, bad: v.alarm > 0 });
      } else if (p.t === 'push') {
        const d = DV[p.d], q = [-d[1], d[0]];
        seg([cx + q[0] * 0.2, cy + q[1] * 0.2, 0], [cx + q[0] * 0.2, cy + q[1] * 0.2, 1], '#3a4350', 4);
        seg([cx - q[0] * 0.2, cy - q[1] * 0.2, 0], [cx - q[0] * 0.2, cy - q[1] * 0.2, 1], '#3a4350', 4);
        const rod = st[ST.RODS + pushIdx[i]] || 0;
        const a0 = [cx - d[0] * 0.45, cy - d[1] * 0.45], a1 = [cx + d[0] * 0.35, cy + d[1] * 0.35];
        const bx0 = Math.min(a0[0], a1[0]) - Math.abs(q[0]) * 0.3, bx1 = Math.max(a0[0], a1[0]) + Math.abs(q[0]) * 0.3;
        const by0 = Math.min(a0[1], a1[1]) - Math.abs(q[1]) * 0.3, by1 = Math.max(a0[1], a1[1]) + Math.abs(q[1]) * 0.3;
        const e = [cx + d[0] * (0.5 + rod * 1.15), cy + d[1] * (0.5 + rod * 1.15)];
        const drawBody = () => box3(bx0, by0, bx1, by1, 1, 1.5, C_BODY);
        const drawRod = () => {
          seg([a1[0], a1[1], 1.28], [e[0], e[1], 1.28], '#c3cad4', 4);
          box3(e[0] - Math.abs(d[0]) * 0.05 - Math.abs(q[0]) * 0.4, e[1] - Math.abs(d[1]) * 0.05 - Math.abs(q[1]) * 0.4,
            e[0] + Math.abs(d[0]) * 0.05 + Math.abs(q[0]) * 0.4, e[1] + Math.abs(d[1]) * 0.05 + Math.abs(q[1]) * 0.4, 1.05, 1.55, C_PLATE);
        };
        B.push({ k: dk(cx, cy), f: drawBody });
        B.push({ k: dk(e[0], e[1]) - 0.45, f: drawRod });
        labels.push({ t: p.name, p: P(cx, cy, 1.95), on: ioOn(ioIndex(p.name)) });
      }
    }
    // Capteurs et butées
    parts.forEach((p) => {
      if (p.t !== 'sens' && p.t !== 'stop' && p.t !== 'vfd' && p.t !== 'div') return;
      const hi = grid[p.y * w + p.x], host = parts[hi];
      const mach = !!host && p.t === 'sens' && (host.t === 'lift' || host.t === 'turn');
      if (!host || (host.t !== 'conv' && !mach)) return;
      const dz = host.t === 'lift' ? (st[ST.LIFTS + liftIdx[hi]] || 0) * UPZ : lvlOf(host) * UPZ, B0 = B.length, L0 = labels.length;
      ZOFF = dz;
      overlay(p, host);
      ZOFF = 0;
      if (dz) for (let j = B0; j < B.length; j++) { const f0 = B[j].f; B[j].f = () => { ZOFF = dz; f0(); ZOFF = 0; }; }
      void L0;
    });
    function overlay(p, host) {
      const d = DV[host.d] || DV.E, q = [-d[1], d[0]];
      // Sur un convoyeur : en bout de case. Sur un ascenseur ou une table : au milieu de la plate-forme.
      const edge = host.t === 'conv' ? 0.5 : 0;
      const ex = p.x + 0.5 + d[0] * edge, ey = p.y + 0.5 + d[1] * edge;
      const on = ioOn(ioIndex(p.name));
      if (p.t === 'vfd') { // armoire du variateur, posée au bord du convoyeur
        const bx = p.x + 0.5 - q[0] * 0.5, by = p.y + 0.5 - q[1] * 0.5;
        const etat = ioVal(ioIndex(p.name + '_ETAT')), vit = ioVal(ioIndex(p.name + '_VIT')) / 16384;
        const faultOn = (etat & 8) !== 0, running = (etat & 4) !== 0;
        B.push({ k: dk(bx, by) + 0.2, f: () => {
          box3(bx - 0.17, by - 0.17, bx + 0.17, by + 0.17, 1, 1.75, faultOn ? ['#ff6b5e', '#c0443a', '#99352d', '#0c0f12'] : ['#d9a43a', '#a87c22', '#8a6519', '#0c0f12']);
        } });
        labels.push({ t: p.name + ' ' + (faultOn ? 'DÉFAUT' : Math.round(vit * 100) + ' %'), p: P(bx, by, 2.15), on: running && !faultOn, bad: faultOn });
        return;
      }
      if (p.t === 'div') { // aiguillage : bras qui pivote au coin d'entrée
        const on2 = ioOn(ioIndex(p.name));
        B.push({ k: dk(p.x + 0.5, p.y + 0.5) + 0.3, f: () => drawDiv(p.x, p.y, host.d, p.side, on2, false) });
        labels.push({ t: p.name, p: P(p.x + 0.5, p.y + 0.5, 1.7), on: on2 });
        return;
      }
      if (p.t === 'sens' && p.kind === 'col') { // capteur de couleur au-dessus de la bande
        const v = ioVal(ioIndex(p.name)), cxx = p.x + 0.5, cyy = p.y + 0.5, c2 = COLS[v] || '#9aa4b2';
        B.push({ k: dk(ex, ey) + 0.3, f: () => {
          seg([ex + q[0] * 0.55, ey + q[1] * 0.55, 1], [ex + q[0] * 0.55, ey + q[1] * 0.55, 1.9], '#9aa4b2', 3);
          seg([ex + q[0] * 0.55, ey + q[1] * 0.55, 1.9], [cxx, cyy, 1.9], '#9aa4b2', 3);
          box3(cxx - 0.1, cyy - 0.1, cxx + 0.1, cyy + 0.1, 1.75, 1.95, ['#2b3138', '#22272d', '#1b1f24']);
          ctx.globalAlpha = 0.8; seg([cxx, cyy, 1.75], [cxx, cyy, 1.15], v > 0 ? c2 : '#e6e9ed', 2.5); ctx.globalAlpha = 1;
        } });
        labels.push({ t: p.name + ' ' + v + (v ? ' ' + COL_TXT[v] : ''), p: P(cxx, cyy, 2.35), on: v > 0 });
        return;
      }
      if (p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code')) {
        const v = ioVal(ioIndex(p.name)), cxx = p.x + 0.5, cyy = p.y + 0.5;
        if (p.kind === 'bal') { // plateau de pesée sous la bande, et son afficheur
          B.push({ k: dk(cxx, cyy) - 0.6, f: () => quad([[cxx - 0.46, cyy - 0.46, 1.02], [cxx + 0.46, cyy - 0.46, 1.02], [cxx + 0.46, cyy + 0.46, 1.02], [cxx - 0.46, cyy + 0.46, 1.02]], null, v > 0 ? '#4ccb7f' : '#c3cad4') });
          labels.push({ t: p.name + ' ' + (v / 1000).toFixed(1).replace('.', ',') + ' kg', p: P(ex - q[0] * 0.55, ey - q[1] * 0.55, 1.6), on: v > 0 });
        } else { // lecteur au-dessus de la bande, avec sa ligne de lecture
          B.push({ k: dk(ex, ey) + 0.3, f: () => {
            seg([ex + q[0] * 0.55, ey + q[1] * 0.55, 1], [ex + q[0] * 0.55, ey + q[1] * 0.55, 2.1], '#9aa4b2', 3);
            seg([ex + q[0] * 0.55, ey + q[1] * 0.55, 2.1], [cxx, cyy, 2.1], '#9aa4b2', 3);
            box3(cxx - 0.12, cyy - 0.12, cxx + 0.12, cyy + 0.12, 1.95, 2.15, ['#2b3a48', '#223040', '#1c2835']);
            ctx.globalAlpha = 0.7; seg([cxx, cyy, 1.95], [cxx, cyy, 1.15], v > 0 ? '#4ccb7f' : '#ff6b5e', 1.5); ctx.globalAlpha = 1;
          } });
          labels.push({ t: p.name + ' ' + v, p: P(cxx, cyy, 2.55), on: v > 0 });
        }
        return;
      }
      if (p.t === 'sens' && p.kind === 'las') { // laser de distance : faisceau vers l'amont
        const v = ioVal(ioIndex(p.name)), len = v / 27648 * 5;
        B.push({ k: dk(ex, ey) + 0.3, f: () => {
          seg([ex + q[0] * 0.5, ey + q[1] * 0.5, 1], [ex + q[0] * 0.5, ey + q[1] * 0.5, 1.5], '#9aa4b2', 3);
          seg([ex + q[0] * 0.5, ey + q[1] * 0.5, 1.5], [ex, ey, 1.5], '#9aa4b2', 3);
          ctx.globalAlpha = 0.8; seg([ex, ey, 1.4], [ex - d[0] * len, ey - d[1] * len, 1.4], '#ff6b5e', 1.5); ctx.globalAlpha = 1;
        } });
        labels.push({ t: p.name + ' ' + Math.round(v), p: P(ex + q[0] * 0.5, ey + q[1] * 0.5, 2.0), on: v < 27648 });
        return;
      }
      if (p.t === 'sens') {
        // Chaque poteau est dessiné à sa propre profondeur : celui du fond passe derrière la caisse, celui de devant passe devant.
        const lv = Math.max(0, LEVELS.indexOf(p.lvl || 'bas')), zb = 1.2 + 0.35 * lv; // hauteur du faisceau
        const post = (sd, h) => { const x2 = ex + q[0] * sd, y2 = ey + q[1] * sd; return { k: dk(x2, y2), x2, y2, h }; };
        if (p.kind === 'opt') {
          const a2 = post(-0.5, zb + 0.15), b2 = post(0.5, zb + 0.15), far = a2.k <= b2.k ? a2 : b2, near = far === a2 ? b2 : a2;
          B.push({ k: far.k - 0.02, f: () => {
            seg([far.x2, far.y2, 1], [far.x2, far.y2, zb + 0.15], '#9aa4b2', 3);
            ctx.globalAlpha = on ? 1 : 0.55;
            seg([far.x2, far.y2, zb], [near.x2, near.y2, zb], on ? '#4ccb7f' : '#e0584c', 2);
            ctx.globalAlpha = 1;
          } });
          B.push({ k: near.k + 0.02, f: () => seg([near.x2, near.y2, 1], [near.x2, near.y2, zb + 0.15], '#9aa4b2', 3) });
        } else {
          const c2 = post(0.5, zb);
          B.push({ k: c2.k + (c2.k > dk(ex, ey) ? 0.02 : -0.02), f: () => {
            seg([c2.x2, c2.y2, 1], [c2.x2, c2.y2, zb], '#9aa4b2', 3);
            seg([c2.x2, c2.y2, zb], [ex + q[0] * 0.05, ey + q[1] * 0.05, zb], on ? '#4ccb7f' : '#5aa9ff', 6);
          } });
        }
        labels.push({ t: p.name, p: P(ex + q[0] * 0.5, ey + q[1] * 0.5, 2.25), on, up: lv });
      } else {
        B.push({ k: dk(ex, ey) + 0.28, f: () => {
          const zt = on ? 1.4 : 1.06;
          box3(ex - Math.abs(d[0]) * 0.04 - Math.abs(q[0]) * 0.4, ey - Math.abs(d[1]) * 0.04 - Math.abs(q[1]) * 0.4,
            ex + Math.abs(d[0]) * 0.04 + Math.abs(q[0]) * 0.4, ey + Math.abs(d[1]) * 0.04 + Math.abs(q[1]) * 0.4, 1, zt,
            on ? ['#f2b53a', '#c98f1f', '#a87616'] : ['#7d8793', '#5f6873', '#4c545e']);
        } });
        labels.push({ t: p.name, p: P(ex - q[0] * 0.5, ey - q[1] * 0.5, 1.75), on });
      }
    }
    // Caisses
    const hasCode = parts.some((p) => p.t === 'sens' && p.kind === 'code');
    const nb = Math.min(24, Math.round(st[5]));
    for (let b = 0; b < nb; b++) {
      const o = ST.BOXES + b * ST.BF, x = st[o], y = st[o + 1], z = st[o + 2], al = st[o + 3], code = Math.round(st[o + 4]), m = code & 1, bh = [0.4, 0.75, 1.1][(code >> 1) & 3] || 0.75, pc = (code >> 3) & 3;
      const ex2 = Math.round(st[o + 5] || 0), stacked = ex2 >= 16, num = ex2 & 15, hw = stacked ? 0.2 : 0.42, hh = stacked ? bh * 0.6 : bh;
      B.push({ k: dk(x, y), f: () => {
        ctx.globalAlpha = Math.max(0, Math.min(1, al)); box3(x - hw, y - hw, x + hw, y + hw, z, z + hh, pc ? C_PAINT[pc - 1] : C_BOX[m]);
        if (hasCode && num && !stacked) { const t = P(x, y, z + hh); ctx.fillStyle = '#0c0f12'; ctx.font = 'bold ' + (12 / (view.scale * cam.zoom)).toFixed(2) + 'px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(num), t[0], t[1]); }
        ctx.globalAlpha = 1;
      } });
    }
    B.sort((a, b) => a.k - b.k);
    for (const it of B) it.f();
    // Aperçu en transparence de la pièce qui va être posée (vert : possible, rouge : impossible)
    if (edit && ghost) drawGhost(ghost);
    // Sélection
    if (edit) {
      const done = new Set();
      ctx.lineWidth = 2.5 / view.scale;
      for (const i of selection()) {
        const p = parts[i], k = p.x + ',' + p.y; if (done.has(k)) continue; done.add(k);
        const z = grid[p.y * w + p.x] >= 0 ? 1 : 0;
        quad([[p.x, p.y, z], [p.x + 1, p.y, z], [p.x + 1, p.y + 1, z], [p.x, p.y + 1, z]], multi.length ? 'rgba(242,181,58,.12)' : null, '#f2b53a');
      }
      ctx.lineWidth = 1;
      if (moveDrag && (moveDrag.dx || moveDrag.dy)) drawGroup(moveDrag.plan);
      if (rectSel && rectSel.b) {
        const x0 = Math.min(rectSel.a.x, rectSel.b.x), x1 = Math.max(rectSel.a.x, rectSel.b.x) + 1, y0 = Math.min(rectSel.a.y, rectSel.b.y), y1 = Math.max(rectSel.a.y, rectSel.b.y) + 1;
        ctx.setLineDash([6 / view.scale, 4 / view.scale]); ctx.lineWidth = 2 / view.scale;
        quad([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], 'rgba(242,181,58,.10)', '#f2b53a');
        ctx.setLineDash([]); ctx.lineWidth = 1;
      }
    }
    // Étiquettes
    const px = 1 / (view.scale * cam.zoom), fs = 11 * px; // taille constante à l'écran, quel que soit le zoom
    ctx.font = 'bold ' + fs + 'px ui-monospace,Menlo,Consolas,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of labels) {
      if (!l.t) continue;
      const tw = ctx.measureText(l.t).width + fs * 0.9, th = fs * 1.5;
      ctx.fillStyle = l.bad ? '#ff6b5e' : l.on ? '#4ccb7f' : '#232a33'; ctx.strokeStyle = '#0c0f12'; ctx.lineWidth = 1;
      // Posée au-dessus de son point d'attache, reliée par un trait : elle ne cache plus la pièce.
      const cy = l.flat ? l.p[1] : l.p[1] - th / 2 - (9 + 19 * (l.up || 0)) * px; // les cellules superposées ont leurs étiquettes l'une au-dessus de l'autre
      if (!l.flat) { ctx.beginPath(); ctx.moveTo(l.p[0], l.p[1]); ctx.lineTo(l.p[0], cy); ctx.lineWidth = px; ctx.strokeStyle = '#9aa4b2'; ctx.stroke(); }
      ctx.strokeStyle = '#0c0f12'; ctx.lineWidth = px; ctx.globalAlpha = l.on || l.bad ? 1 : 0.85;
      ctx.beginPath(); ctx.rect(l.p[0] - tw / 2, cy - th / 2, tw, th); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = l.on || l.bad ? '#0c0f12' : '#e6e9ed'; ctx.fillText(l.t, l.p[0], cy + 0.5 * px);
    }
  }

  // ---------- Aperçu de la pose ----------
  // Ce que ferait l'outil sur cette case, sans rien modifier : même règles que applyTool.
  let ghost = null; // case survolée : { x, y }
  function preview(c) {
    const { w, parts } = scene, g = c.y * w + c.x, fp = grid[g], host = fp >= 0 ? parts[fp] : null, belt = !!host && host.t === 'conv';
    const r = { ok: false, t: tool, x: c.x, y: c.y, d: toolDir, host: belt ? host : null, lvl: 'bas' };
    if (tool === 'conv') r.ok = !host || belt;
    else if (tool === 'src' || tool === 'bin' || tool === 'push' || tool === 'tank' || tool === 'lift' || tool === 'turn' || tool === 'pal' || tool === 'light') r.ok = !host;
    else if (tool === 'deco') { r.kind = decoKind; r.ok = decoKind === 'marquage' ? markAt[g] < 0 : !host; }
    else if (tool === 'bal' || tool === 'code' || tool === 'col') r.ok = belt && !sensAt[g].length;
    else if (tool === 'div') r.ok = belt && stopAt[g] < 0 && !curveAt[g];
    else if (tool === 'door') r.ok = !host;
    else if (tool === 'vfd') r.ok = belt && vfdAt[g] < 0;
    else if (tool === 'stop') r.ok = belt && stopAt[g] < 0;
    else if (tool === 'opt' || tool === 'ind' || tool === 'las') {
      const mach = !!host && (host.t === 'lift' || host.t === 'turn');
      if (mach && tool !== 'las') { r.ok = !sensAt[g].length; r.host = host; return r; }
      if (!belt) return r;
      const cells = sensAt[g];
      if (cells.length === 1 && parts[cells[0]].kind !== tool) { r.ok = true; r.lvl = tool === 'las' ? 'bas' : parts[cells[0]].lvl || 'bas'; return r; }
      const lvl = LEVELS.find((l) => !cells.some((i) => (parts[i].lvl || 'bas') === l));
      r.ok = !!lvl && !(cells.length && (tool === 'las' || parts[cells[0]].kind === 'las'));
      r.lvl = lvl || 'haut';
    } else if (tool === 'erase') { r.ok = fp >= 0 || sensAt[g].length > 0 || stopAt[g] >= 0 || vfdAt[g] >= 0 || markAt[g] >= 0; }
    return r;
  }
  // Dessine une pièce en transparence. spec : { t, x, y, d, lvl } ; hostD : direction du convoyeur porteur (capteurs, butées, variateurs).
  function drawShape(sp, bad, hostD) {
    const x = sp.x, y = sp.y, cx = x + 0.5, cy = y + 0.5, red = ['#ff6b5e', '#c0443a', '#99352d', '#ff8b80'];
    const col = (good) => (bad ? red : good), t = sp.t === 'sens' ? sp.kind : sp.t;
    if (t === 'light') drawLight(x, y, null, bad);
    else if (t === 'deco') { if (sp.kind === 'marquage') { drawMark(sp); if (bad) cellFrame(x, y, true, true); } else drawDeco(sp, bad); }
    else if (t === 'conv') { box3(x, y, x + 1, y + 1, 0, 1, col(C_CONV)); chevron(cx, cy, 1, DV[sp.d], '#e6e9ed'); }
    else if (t === 'src') { box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 1.5, col(C_SRC)); chevron(cx, cy, 1.5, DV[sp.d], '#e6e9ed'); }
    else if (t === 'bin') box3(x + 0.04, y + 0.04, x + 0.96, y + 0.96, 0, 0.6, col(['#2b3a48', '#223040', '#1c2835', '#3b4d60']));
    else if (t === 'tank') drawTank(x, y, 0.5, null, bad);
    else if (t === 'lift') { for (const [a2, b2] of [[0.06, 0.06], [0.94, 0.06], [0.06, 0.94], [0.94, 0.94]]) seg([x + a2, y + b2, 0], [x + a2, y + b2, 2.45], bad ? '#ff6b5e' : '#7d8793', 3); box3(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 0.88, 1, col(C_CONV)); chevron(cx, cy, 1, DV[sp.d], '#e6e9ed'); }
    else if (t === 'turn') { box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 1, col(['#3d4754', '#2f3742', '#262d36', '#8f9aa7'])); chevron(cx, cy, 1, DV[sp.d], '#e6e9ed'); }
    else if (t === 'pal') box3(x + 0.06, y + 0.06, x + 0.94, y + 0.94, 0, 0.22, col(['#b88a4a', '#8a6634', '#6e5129', '#5c4422']));
    else if (t === 'door') drawDoor(sp, false, bad);
    else if (t === 'div' && hostD) drawDiv(x, y, hostD, 'droite', false, bad);
    else if ((t === 'bal' || t === 'code' || t === 'col') && hostD) { if (t === 'bal') quad([[x + 0.04, y + 0.04, 1.02], [x + 0.96, y + 0.04, 1.02], [x + 0.96, y + 0.96, 1.02], [x + 0.04, y + 0.96, 1.02]], null, bad ? '#ff6b5e' : '#4ccb7f'); else box3(cx - 0.12, cy - 0.12, cx + 0.12, cy + 0.12, 1.95, 2.15, col(['#2b3a48', '#223040', '#1c2835'])); }
    else if (t === 'push') {
      const d = DV[sp.d], q = [-d[1], d[0]];
      const a0 = [cx - d[0] * 0.45, cy - d[1] * 0.45], a1 = [cx + d[0] * 0.35, cy + d[1] * 0.35];
      box3(Math.min(a0[0], a1[0]) - Math.abs(q[0]) * 0.3, Math.min(a0[1], a1[1]) - Math.abs(q[1]) * 0.3, Math.max(a0[0], a1[0]) + Math.abs(q[0]) * 0.3, Math.max(a0[1], a1[1]) + Math.abs(q[1]) * 0.3, 1, 1.5, col(C_BODY));
      seg([a1[0], a1[1], 1.28], [cx + d[0] * 0.75, cy + d[1] * 0.75, 1.28], bad ? '#ff6b5e' : '#c3cad4', 4); // sens de sortie de la tige
      chevron(cx + d[0] * 0.75, cy + d[1] * 0.75, 1.28, d, bad ? '#ff6b5e' : '#e6e9ed');
    } else if (hostD) {
      const d = DV[hostD], q = [-d[1], d[0]], ex = cx + d[0] * 0.5, ey = cy + d[1] * 0.5;
      const zb = 1.2 + 0.35 * Math.max(0, LEVELS.indexOf(sp.lvl || 'bas'));
      if (t === 'opt') { for (const s2 of [-0.5, 0.5]) seg([ex + q[0] * s2, ey + q[1] * s2, 1], [ex + q[0] * s2, ey + q[1] * s2, zb + 0.15], bad ? '#ff6b5e' : '#9aa4b2', 3); seg([ex - q[0] * 0.5, ey - q[1] * 0.5, zb], [ex + q[0] * 0.5, ey + q[1] * 0.5, zb], bad ? '#ff6b5e' : '#4ccb7f', 2); }
      else if (t === 'ind') { seg([ex + q[0] * 0.5, ey + q[1] * 0.5, 1], [ex + q[0] * 0.5, ey + q[1] * 0.5, zb], bad ? '#ff6b5e' : '#9aa4b2', 3); seg([ex + q[0] * 0.5, ey + q[1] * 0.5, zb], [ex + q[0] * 0.05, ey + q[1] * 0.05, zb], bad ? '#ff6b5e' : '#5aa9ff', 6); }
      else if (t === 'las') { seg([ex + q[0] * 0.5, ey + q[1] * 0.5, 1], [ex + q[0] * 0.5, ey + q[1] * 0.5, 1.5], bad ? '#ff6b5e' : '#9aa4b2', 3); seg([ex, ey, 1.4], [ex - d[0] * 2, ey - d[1] * 2, 1.4], '#ff6b5e', 1.5); }
      else if (t === 'stop') box3(ex - Math.abs(d[0]) * 0.04 - Math.abs(q[0]) * 0.4, ey - Math.abs(d[1]) * 0.04 - Math.abs(q[1]) * 0.4, ex + Math.abs(d[0]) * 0.04 + Math.abs(q[0]) * 0.4, ey + Math.abs(d[1]) * 0.04 + Math.abs(q[1]) * 0.4, 1, 1.4, col(['#f2b53a', '#c98f1f', '#a87616']));
      else if (t === 'vfd') { const bx = cx - q[0] * 0.5, by = cy - q[1] * 0.5; box3(bx - 0.17, by - 0.17, bx + 0.17, by + 0.17, 1, 1.75, col(['#d9a43a', '#a87c22', '#8a6519', '#0c0f12'])); }
    } else box3(x + 0.3, y + 0.3, x + 0.7, y + 0.7, 0, 0.6, red); // capteur, butée ou variateur hors d'un convoyeur
  }
  function cellFrame(x, y, bad, strong) {
    if (x < 0 || y < 0 || x >= scene.w || y >= scene.h) return;
    const g = grid[y * scene.w + x], zf = g >= 0 && scene.parts[g].t !== 'bin' ? 1 : 0;
    ctx.lineWidth = (strong ? 2.5 : 1.5) / view.scale;
    quad([[x, y, zf], [x + 1, y, zf], [x + 1, y + 1, zf], [x, y + 1, zf]], bad ? 'rgba(255,107,94,.18)' : 'rgba(76,203,127,.18)', bad ? '#ff6b5e' : '#4ccb7f');
    ctx.lineWidth = 1;
  }
  function drawGhost(c) {
    if (c.x >= scene.w || c.y >= scene.h) return;
    if (tool === 'paste') { drawGroup(pastePlan(c), 0, 0); return; }
    const p = preview(c);
    cellFrame(c.x, c.y, !p.ok, true);
    if (p.t === 'erase') return;
    ctx.globalAlpha = 0.65;
    drawShape({ t: p.t === 'opt' || p.t === 'ind' || p.t === 'las' || p.t === 'bal' || p.t === 'code' || p.t === 'col' ? 'sens' : p.t, kind: p.t === 'deco' ? p.kind : p.t, x: c.x, y: c.y, d: p.d, lvl: p.lvl }, !p.ok, p.host ? p.host.d : null);
    ctx.globalAlpha = 1;
  }
  // Un groupe de pièces (déplacement ou collage) : plan = { specs, ok } ; chaque spec a sa case d'arrivée.
  function drawGroup(plan) {
    if (!plan) return;
    const seen = new Set();
    for (const sp of plan.specs) { const k = sp.x + ',' + sp.y; if (!seen.has(k)) { seen.add(k); cellFrame(sp.x, sp.y, !plan.ok, false); } }
    ctx.globalAlpha = 0.65;
    for (const sp of plan.specs) if (!OVER.has(sp.t)) drawShape(sp, !plan.ok, null);
    for (const sp of plan.specs) if (OVER.has(sp.t)) drawShape(sp, !plan.ok, plan.hostAt(sp.x, sp.y));
    ctx.globalAlpha = 1;
  }

