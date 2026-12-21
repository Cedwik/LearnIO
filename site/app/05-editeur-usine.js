  // ---------- Éditeur ----------
  const TOOLS = [['sel', 'Sélection', '#9aa4b2'], ['move', 'Déplacer la vue', '#e6e9ed'], ['conv', 'Convoyeur', '#465160'], ['src', 'Arrivée de caisses', '#3a4c63'], ['bin', 'Bac', '#2b3a48'],
    ['push', 'Vérin', '#66727f'], ['opt', 'Capteur optique', '#4ccb7f'], ['ind', 'Capteur inductif', '#5aa9ff'], ['las', 'Capteur laser', '#ff6b5e'], ['stop', 'Butée', '#f2b53a'], ['vfd', 'Variateur', '#d9a43a'], ['tank', 'Citerne', '#5aa9ff'],
    ['lift', 'Ascenseur', '#8f9aa7'], ['turn', 'Table tournante', '#7d8793'], ['pal', 'Palettiseur', '#b88a4a'], ['bal', 'Balance', '#c3cad4'], ['code', 'Lecteur de code', '#ff6b5e'], ['col', 'Capteur de couleur', '#d64541'], ['div', 'Aiguillage', '#f2b53a'], ['door', 'Porte de sécurité', '#f2c200'],
    ['light', 'Colonne lumineuse', '#4ccb7f'], ['deco', 'Décor', '#f2c200'], ['erase', 'Gomme', '#ff6b5e']];
  let tool = 'sel', toolDir = 'E', decoKind = 'barriere';
  TOOLS.forEach(([id, label, color]) => {
    const b = mk('button'); const sw = mk('i'); sw.style.background = color;
    b.append(sw, mk('span', null, label)); b.dataset.tool = id; b.setAttribute('aria-pressed', id === tool);
    b.addEventListener('click', () => setTool(id));
    $('tools').appendChild(b);
  });
  const HINTS = { move: 'Un doigt déplace la vue. Deux doigts : zoomer et tourner.', sel: 'Touchez une pièce pour la régler, glissez-la pour la déplacer. Glissez sur le sol pour sélectionner une zone. Deux doigts ou clic droit : déplacer la vue. Clavier : Suppr, Ctrl+C, Ctrl+V, Ctrl+D, R.',
    conv: 'Touchez une case, ou glissez le doigt pour tracer. Tracez un angle : la case du coin devient un virage. Deux doigts : déplacer la vue.',
    deco: 'Barrière, rayonnage, armoire, cône ou marquage au sol : choisissez dans le réglage de la pièce posée. Le marquage peut passer sous les machines.', erase: 'Touchez ou glissez sur les pièces à retirer. Deux doigts : déplacer la vue.' };
  function toolHint() { $('toolHint').textContent = HINTS[tool] || 'Un aperçu montre la pièce avant de la poser : vert, c\'est possible ; rouge, non. Au doigt, glissez puis lâchez pour poser. Touche R ou bouton « Direction » : changer le sens.'; }
  toolHint();
  const setDir = (d) => { toolDir = d; $('rotLbl').textContent = DLBL[d]; };
  setDir('E');
  $('bRot').addEventListener('click', () => setDir(DIRS[(DIRS.indexOf(toolDir) + 1) % 4]));
  // Au clavier : R tourne la pièce (hors des champs de saisie)
  // Raccourcis de l'éditeur (hors des champs de saisie)
  document.addEventListener('keydown', (e) => {
    if (mode !== 'edit' || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (!mod && k === 'r') { if (tool === 'sel' && rotateSel()) return; setDir(DIRS[(DIRS.indexOf(toolDir) + 1) % 4]); }
    else if (!mod && (k === 'delete' || k === 'backspace') && selection().length) { e.preventDefault(); deleteSel(); }
    else if (mod && k === 'c' && selection().length) { e.preventDefault(); copySel(); }
    else if (mod && k === 'v' && clip) { e.preventDefault(); setTool('paste'); }
    else if (mod && k === 'd' && selection().length) { e.preventDefault(); if (copySel()) setTool('paste'); }
    else if (k === 'escape' && (tool !== 'sel' || selection().length)) { e.stopImmediatePropagation(); setTool('sel'); setSelection([]); }
  });

  // Position du pointeur dans le canevas, en pixels « de base » (taille calculée par layout).
  function local(ev) { const r = cv.getBoundingClientRect(), f = view.cssW / (r.width || 1); return [(ev.clientX - r.left) * f, (ev.clientY - r.top) * f]; }
  // Case sous le pointeur. On regarde d'abord le dessus des pièces (ce que l'on voit), puis le sol.
  // Position à l'écran d'un point de la grille (pour les tests automatiques : lecture seule).
  cv.learnioPos = (x, y, z) => {
    const q = P(x, y, z || 0), r = cv.getBoundingClientRect(), f = (r.width || 1) / (view.cssW || 1);
    return [r.left + ((q[0] - view.minX) * view.scale * cam.zoom + cam.px) * f, r.top + ((q[1] - view.minY) * view.scale * cam.zoom + cam.py) * f];
  };
  function cellAt(ev) {
    const l = local(ev);
    const wx = (l[0] - cam.px) / cam.zoom / view.scale + view.minX, wy = (l[1] - cam.py) / cam.zoom / view.scale + view.minY;
    if (cam.flat) {
      const g0 = invV(wx / U, wy / U), x = Math.floor(g0[0]), y = Math.floor(g0[1]);
      return x < 0 || y < 0 || x >= scene.w || y >= scene.h ? null : { x, y };
    }
    for (const z of [1, 0]) {
      const u = wx / SX, v = (wy + zz(z) * SZ) / SY;
      const g0 = invV((u + v) / 2, (v - u) / 2);
      const x = Math.floor(g0[0]), y = Math.floor(g0[1]);
      if (x < 0 || y < 0 || x >= scene.w || y >= scene.h) continue;
      const g = grid[y * scene.w + x];
      if (z === 1 && (g < 0 || scene.parts[g].t === 'bin')) continue;
      return { x, y };
    }
    return null;
  }
  const TYPE_TXT = { door: 'Porte de sécurité', div: 'Aiguillage', light: 'Colonne lumineuse', deco: 'Décor', aru: "Arrêt d'urgence", conv: 'Convoyeur', src: 'Arrivée de caisses', bin: 'Bac', push: 'Vérin', sens: 'Capteur', stop: 'Butée', vfd: 'Variateur de vitesse', tank: 'Citerne', lift: 'Ascenseur', turn: 'Table tournante', pal: 'Palettiseur' };
  const LEVELS = ['bas', 'milieu', 'haut'], LVL_TXT = { bas: 'basse', milieu: 'moyenne', haut: 'haute' };
  function removeAt(g, overlaysOnly) {
    const ov = sensAt[g].concat([stopAt[g], vfdAt[g]]).filter((i) => i >= 0);
    // Le marquage au sol part en dernier : quand il ne reste rien d'autre sur la case.
    const kill = (overlaysOnly && ov.length) ? ov : ov.length || grid[g] >= 0 ? ov.concat(grid[g] >= 0 ? [grid[g]] : []) : markAt[g] >= 0 ? [markAt[g]] : [];
    kill.sort((a, b) => b - a).forEach((i) => scene.parts.splice(i, 1));
    sel = -1;
  }
  function applyTool(c, dragging, from) {
    const { w, parts } = scene, g = c.y * w + c.x, fp = grid[g];
    const occupied = () => { if (!dragging) edMsg("Cette case est déjà occupée : utilisez la gomme d'abord.", true); };
    const needBelt = () => { if (!dragging) edMsg(tool === 'opt' || tool === 'ind' ? 'Ce capteur se pose sur un convoyeur, un ascenseur ou une table tournante.' : 'Cette pièce se pose sur un convoyeur.', true); };
    if (tool === 'move') return;
    multi = [];
    if (tool === 'paste') { if (!dragging) doPaste(c); return; }
    if (tool === 'sel') {
      if (dragging) return;
      const here = sensAt[g].concat([stopAt[g], vfdAt[g], fp, markAt[g]]).filter((i) => i >= 0);
      sel = here.length ? here[(here.indexOf(sel) + 1) % here.length] : -1;
      refreshInspector(); edMsg('');
    } else if (tool === 'conv') {
      let d = toolDir;
      if (dragging && from) { // le glissé donne la direction
        const dx = c.x - from.x, dy = c.y - from.y;
        const k = DIRS.find((n) => DV[n][0] === dx && DV[n][1] === dy);
        if (!k) return;
        d = k; setDir(k);
      }
      if (fp >= 0 && parts[fp].t !== 'conv') return occupied();
      edit(() => {
        if (dragging && from) { const pf = parts[grid[from.y * w + from.x]]; if (pf && pf.t === 'conv') pf.d = d; }
        if (fp >= 0) parts[fp].d = d; else parts.push({ t: 'conv', x: c.x, y: c.y, d });
      });
    } else if (tool === 'div') {
      if (dragging) return;
      if (fp < 0 || parts[fp].t !== 'conv') return needBelt();
      if (stopAt[g] >= 0 || curveAt[g]) { edMsg(curveAt[g] ? "Pas d'aiguillage dans un virage." : 'Il y a déjà une butée ou un aiguillage sur cette case.', true); return; }
      edit(() => { parts.push({ t: 'div', x: c.x, y: c.y, name: freeName('AIG'), side: 'droite' }); sel = parts.length - 1; });
    } else if (tool === 'door') {
      if (dragging) return;
      if (fp >= 0) return occupied();
      if (parts.filter((q) => q.t === 'door').length >= 4) { edMsg('Quatre portes de sécurité au maximum.', true); return; }
      edit(() => { parts.push({ t: 'door', x: c.x, y: c.y, d: toolDir, name: freeName('PORTE') }); sel = parts.length - 1; });
    } else if (tool === 'bal' || tool === 'code' || tool === 'col') {
      if (dragging) return;
      if (fp < 0 || parts[fp].t !== 'conv') return needBelt();
      if (sensAt[g].length) { edMsg('Une balance ou un lecteur de code se pose seul sur sa case.', true); return; }
      edit(() => { parts.push({ t: 'sens', x: c.x, y: c.y, kind: tool, name: freeName(tool === 'bal' ? 'POIDS' : tool === 'col' ? 'COUL' : 'CODE'), lvl: 'bas' }); sel = parts.length - 1; });
    } else if (tool === 'src' || tool === 'bin' || tool === 'push' || tool === 'tank' || tool === 'lift' || tool === 'turn' || tool === 'pal') {
      if (dragging) return;
      if (fp >= 0) return occupied();
      if (tool === 'tank' && parts.filter((q) => q.t === 'tank').length >= 4) { edMsg('Quatre citernes au maximum.', true); return; }
      if ((tool === 'lift' || tool === 'turn' || tool === 'pal') && parts.filter((q) => q.t === tool).length >= 6) { edMsg('Six au maximum de chaque machine.', true); return; }
      edit(() => {
        if (tool === 'src') parts.push({ t: 'src', x: c.x, y: c.y, d: toolDir, kind: 'carton' });
        else if (tool === 'lift' || tool === 'turn') parts.push({ t: tool, x: c.x, y: c.y, d: toolDir, name: freeName(tool === 'lift' ? 'ASC' : 'TT') });
        else if (tool === 'pal') parts.push({ t: 'pal', x: c.x, y: c.y, name: freeName('PAL') });
        else if (tool === 'tank') parts.push({ t: 'tank', x: c.x, y: c.y, name: freeName('CUVE') });
        else if (tool === 'bin') parts.push({ t: 'bin', x: c.x, y: c.y });
        else parts.push({ t: 'push', x: c.x, y: c.y, d: toolDir, name: freeName('V') });
        sel = parts.length - 1;
      });
    } else if (tool === 'light' || tool === 'deco') {
      if (dragging) return;
      if (tool === 'deco' && decoKind === 'marquage') {
        if (markAt[g] >= 0) return occupied();
        edit(() => { parts.push({ t: 'deco', x: c.x, y: c.y, kind: 'marquage', d: toolDir }); sel = parts.length - 1; });
        return;
      }
      if (fp >= 0) return occupied();
      if (tool === 'light' && parts.filter((q) => q.t === 'light').length >= 6) { edMsg('Six colonnes lumineuses au maximum.', true); return; }
      edit(() => { parts.push(tool === 'light' ? { t: 'light', x: c.x, y: c.y, name: freeName('COL') } : { t: 'deco', x: c.x, y: c.y, kind: decoKind, d: toolDir }); sel = parts.length - 1; });
    } else if (tool === 'vfd') {
      if (dragging) return;
      if (fp < 0 || parts[fp].t !== 'conv') return needBelt();
      if (vfdAt[g] >= 0) return;
      edit(() => { parts.push({ t: 'vfd', x: c.x, y: c.y, name: freeName('VF'), ramp: 2000 }); sel = parts.length - 1; });
    } else if (tool === 'opt' || tool === 'ind' || tool === 'las') {
      if (dragging) return;
      if (fp >= 0 && (parts[fp].t === 'lift' || parts[fp].t === 'turn')) {
        // Capteur de présence fixé à la plate-forme : un seul, cellule ou inductif
        if (tool === 'las') { edMsg("Sur un ascenseur ou une table tournante, seulement une cellule ou un capteur inductif.", true); return; }
        if (sensAt[g].length) { edMsg('Cette plate-forme a déjà son capteur.', true); return; }
        edit(() => { parts.push({ t: 'sens', x: c.x, y: c.y, kind: tool, name: freeName('S'), lvl: 'bas' }); sel = parts.length - 1; });
        return;
      }
      if (fp < 0 || parts[fp].t !== 'conv') return needBelt();
      const cells = sensAt[g];
      // Un seul capteur d'un autre type : on change son type. Sinon on en ajoute un, à la première hauteur libre.
      if (cells.length === 1 && parts[cells[0]].kind !== tool) { edit(() => { parts[cells[0]].kind = tool; if (tool === 'las') { parts[cells[0]].lvl = 'bas'; parts[cells[0]].nf = false; } }); return; }
      const lvl = LEVELS.find((l) => !cells.some((i) => (parts[i].lvl || 'bas') === l));
      if (!lvl || (cells.length && (tool === 'las' || parts[cells[0]].kind === 'las'))) { edMsg(tool === 'las' || (cells.length && parts[cells[0]].kind === 'las') ? 'Le laser se pose seul sur sa case.' : 'Cette case a déjà ses trois cellules : basse, moyenne et haute.', true); return; }
      const stacked = cells.length > 0;
      if (edit(() => { parts.push({ t: 'sens', x: c.x, y: c.y, kind: tool, name: freeName(tool === 'las' ? 'LASER' : 'S'), lvl }); sel = parts.length - 1; }) && stacked) edMsg('Cellule ajoutée au-dessus, à la hauteur « ' + LVL_TXT[lvl] + ' ».', false);
    } else if (tool === 'stop') {
      if (dragging) return;
      if (fp < 0 || parts[fp].t !== 'conv') return needBelt();
      if (stopAt[g] >= 0) return;
      edit(() => { parts.push({ t: 'stop', x: c.x, y: c.y, name: freeName('B') }); sel = parts.length - 1; });
    } else if (tool === 'erase') {
      if (fp < 0 && !sensAt[g].length && stopAt[g] < 0 && vfdAt[g] < 0 && markAt[g] < 0) return;
      edit(() => removeAt(g, !dragging && (sensAt[g].length > 0 || stopAt[g] >= 0 || vfdAt[g] >= 0)));
    }
  }
  // ---------- Gestes : déplacer, zoomer, tourner la vue ----------
  function viewInfo() { const deg = Math.round(((cam.ang * 180 / Math.PI) % 360 + 360) % 360); $('viewInfo').textContent = 'Zoom ×' + cam.zoom.toFixed(1).replace('.', ',') + ' · vue ' + deg + '°' + (cam.flat ? '' : ' · inclinaison ' + Math.round(cam.tilt * 180 / Math.PI) + '°'); }
  function clampCam() {
    cam.zoom = Math.min(5, Math.max(1, cam.zoom));
    // On peut pousser la scène jusqu'à 60 % hors du cadre, même sans zoom : elle suit toujours le doigt.
    const mx = (view.cssW || 0) * 0.6, my = (view.cssH || 0) * 0.6;
    cam.px = Math.min(mx, Math.max((view.cssW || 0) * (1 - cam.zoom) - mx, cam.px));
    cam.py = Math.min(my, Math.max((view.cssH || 0) * (1 - cam.zoom) - my, cam.py));
    viewInfo();
  }
  function zoomAt(x, y, z) {
    const nz = Math.min(5, Math.max(1, z)), k = nz / cam.zoom;
    cam.px = x - (x - cam.px) * k; cam.py = y - (y - cam.py) * k; cam.zoom = nz; clampCam();
  }
  function rotateView(dir) {
    cam.ang = Math.round(cam.ang / (Math.PI / 2) + dir) * (Math.PI / 2);
    if (cam.flat) layout(); else fitView();
    cam.px = view.cssW * (1 - cam.zoom) / 2; cam.py = view.cssH * (1 - cam.zoom) / 2; clampCam();
  }
  // Tourner autour de l'usine et l'incliner en glissant, comme en 3D.
  function orbit(dx, dy) {
    cam.ang += dx * 0.008;
    cam.tilt = Math.min(1.45, Math.max(0.3, cam.tilt + dy * 0.005));
    applyTilt(); fitView(); viewInfo();
  }
  $('zIn').addEventListener('click', () => zoomAt(view.cssW / 2, view.cssH / 2, cam.zoom * 1.4));
  $('zOut').addEventListener('click', () => zoomAt(view.cssW / 2, view.cssH / 2, cam.zoom / 1.4));
  $('rotL').addEventListener('click', () => rotateView(-1));
  $('rotR').addEventListener('click', () => rotateView(1));
  // Vue de dessus (à plat) ou penchée : un réglage pour l'édition, un pour la simulation
  const K_FLAT = { edit: 'learnio.vue.dessus.edition', sim: 'learnio.vue.dessus.simulation' };
  const flatPref = (m) => { const v = store.get(K_FLAT[m]); return v == null ? m === 'edit' : v === '1'; };
  function setFlat(on) {
    cam.flat = !!on; cv.classList.toggle('flat', cam.flat);
    if (cam.flat) cam.ang = Math.round(cam.ang / (Math.PI / 2)) * (Math.PI / 2); // à plat : un quart de tour juste
    const b = $('vFlat'); b.setAttribute('aria-pressed', String(cam.flat)); b.textContent = cam.flat ? 'Vue penchée' : 'Vue de dessus';
    cam.zoom = 1; cam.px = 0; cam.py = 0; if (started) layout();
  }
  $('vFlat').addEventListener('click', () => { if (v3dOn) set3d(false); store.set(K_FLAT[mode], cam.flat ? '0' : '1'); setFlat(!cam.flat); });
  $('vReset').addEventListener('click', () => { if (v3dOn && v3d) { v3d.resetCamera(); return; } cam.zoom = 1; cam.px = 0; cam.py = 0; cam.ang = 0; cam.tilt = TILT0; applyTilt(); layout(); });

