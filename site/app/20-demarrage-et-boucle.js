  // ---------- Démarrage ----------
  listSaves(); // après la déclaration de cleanLad / cleanGraf et de leurs constantes
  const savedScene = store.get(K_SCENE), savedProg = store.get(K_PROG);
  src.value = (typeof savedProg === 'string' && savedProg.length > 0 && savedProg.length <= PROG_MAX) ? savedProg : progFile('tri');
  let startErr = (typeof savedScene === 'string' && savedScene.length <= 16000) ? replaceScene(savedScene) : 'aucune';
  if (startErr) { startErr = replaceScene(sceneFile('tri')); }
  if (!progOk && !savedScene) { src.value = progFile('tri'); compile(false); }
  started = true;
  setMode('sim');
  // Retour après une chute du cœur (voir coreFell) : dire ce qui a été mis de côté, et où le retrouver.
  // Rien n'est rechargé d'office : c'est à l'utilisateur de reprendre son texte, s'il le veut.
  const fall = DET ? null : readFall();
  if (fall && !fall.vu) {
    let prog = '', usine = '';
    if (fall.prog.trim()) {
      const there = () => !!progHist && progHist.some((h) => h.t === fall.prog);
      if (!there()) histPush(fall.prog); // déjà dans l'historique s'il avait été chargé : pas de double
      prog = there() ? ' Vous le retrouvez dans l\'onglet Programme, bouton « Historique ».' : '';
    }
    if (fall.scene) {
      const nom = 'Usine mise de côté', c = cleanSave({ nom, date: new Date().toISOString(), scene: fall.scene, programme: '', ladder: null, grafcet: null });
      const all = readSaves().filter((x) => x.nom !== nom);
      if (c && all.length < MAX_SAVES) { all.unshift(c); store.set(K_SAVES, JSON.stringify(all)); listSaves(); usine = ' Elle est dans « Mes créations », sous le nom « ' + nom + ' ».'; }
    }
    fallNote = fall.scene
      ? 'Le simulateur est retombé au retour : l\'usine a été mise de côté à son tour.' + usine + (prog ? ' Le programme est dans « Historique » (onglet Programme).' : '')
      : 'Le programme chargé a fait tomber le simulateur : il a été retiré.' + prog;
    $('loadMsg').textContent = fallNote; $('loadMsg').className = 'err';
    store.set(K_FALL, JSON.stringify({ n: fall.n, t: fall.t, prog: fall.prog, scene: fall.scene, vu: 1 }));
  }
  // La vue 3D s'ouvre d'abord (sauf si l'on a choisi la 2D, dans la fenêtre détachée, ou dans un navigateur piloté par les tests)
  if (!DET && store.get('learnio.vue') !== '2d' && !navigator.webdriver) set3d(true, true);
  fillUnder(); placeCards();

  // ---------- Fenêtre détachée : échanges ----------
  let detWMsg = null, detSeen = -1e9, detWantLad = false, detSentSrc = null, detSentScene = null;
  // Fenêtre principale : état envoyé 10 fois par seconde, seulement tant qu'une fenêtre détachée répond.
  function detSend(st) {
    const m = { t: 'st', st: Array.from(st) };
    X.vars_dump(); m.vars = out();
    X.error_dump(); m.err = out();
    X.holds_dump(); m.holds = out();
    if (detWantLad) { X.ladder_dump(); m.lad = out(); }
    if (detWMsg) { m.wmsg = detWMsg.t; m.wbad = detWMsg.bad ? 1 : 0; detWMsg = null; }
    if (loadedSrc !== detSentSrc) { m.src = loadedSrc; detSentSrc = loadedSrc; }
    const sc = toText(scene); if (sc !== detSentScene) { m.scene = sc; detSentScene = sc; }
    detPost(m);
  }
  function detUi() {
    const alive = performance.now() - detSeen < 2500, b = $('detOpen');
    const t = alive ? 'Ramener le programme' : 'Détacher dans une fenêtre';
    if (b.dataset.t !== t) { b.dataset.t = t; b.lastChild.textContent = t; b.setAttribute('aria-pressed', String(alive)); $('detInfo').hidden = !alive; }
  }
  if (!DET) {
    $('detOpen').addEventListener('click', () => {
      if (performance.now() - detSeen < 2500) { detPost({ t: 'close' }); detSeen = -1e9; detUi(); return; }
      if (!detChan) { $('detInfo').hidden = false; $('detInfo').textContent = 'Ce navigateur ne sait pas relier deux fenêtres.'; return; }
      const a = new Uint8Array(12); crypto.getRandomValues(a);
      detLink = Array.from(a, (x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
      window.open(location.pathname + '?fenetre=programme&lien=' + detLink, 'learnio-programme-' + detLink, 'popup,width=1280,height=900');
    });
    if (detChan) detChan.onmessage = (e) => {
      const m = e.data;
      if (!m || typeof m !== 'object' || typeof m.t !== 'string' || !detLink || m.l !== detLink) return;
      const now = performance.now();
      if (m.t === 'hi') { if (now - detSeen > 2500 || m.first === true) { detSentSrc = null; detSentScene = null; } detSeen = now; detWantLad = m.lad === true; return; }
      if (m.t === 'bye') { detSeen = -1e9; return; }
      if (now - detSeen > 2500) return; // seulement d'une fenêtre détachée qui répond
      if (m.t === 'prog' && okStr(m.text, PROG_MAX)) { if (m.text !== loadedSrc || !progOk) { src.value = m.text; compile(true); } }
      else if (m.t === 'noms') { hmiNote(hmiPairsOk(m.p)); atHmiFollow(); } // noms changés dans l'atelier de l'autre fenêtre : l'écran opérateur suit
      else if (m.t === 'reset') { X.reset(); if (mode === 'sim' && progOk && wantRun) X.set_run(1); }
      else if (m.t === 'run' && (m.v === 0 || m.v === 1)) $(m.v ? 'bRun' : 'bStop').click();
      else if (m.t === 'btn' && okInt(m.i, 0, 63) && (m.v === 0 || m.v === 1)) { if (mode === 'sim') X.set_button(m.i, m.v); }
      else if (m.t === 'pot' && okInt(m.k, 0, 15) && okInt(m.v, 0, 27648)) X.set_analog(m.k, m.v);
      else if (m.t === 'force' && okInt(m.i, 0, 63) && okInt(m.m, 0, 2)) X.set_force(m.i, m.m);
      else if (m.t === 'forcei' && okInt(m.i, 0, 63) && (m.on === 0 || m.on === 1) && okInt(m.v, -32768, 65535)) X.set_force_int(m.i, m.on, m.v);
      else if (m.t === 'var' && okStr(m.n, 100) && okStr(m.v, 12) && (m.h === 0 || m.h === 1)) { const [ok2, msg2] = send((n) => X.var_write(n, m.h), m.n + '=' + m.v); detWMsg = { t: msg2.slice(0, 300), bad: !ok2 }; }
      else if (m.t === 'release' && okStr(m.n, 100)) send(X.var_release, m.n);
    };
  } else {
    // Fenêtre détachée : le programme en grand, un pupitre compact replié en bas.
    const b = document.body;
    b.classList.add('detache', 'fs-panel');
    document.title = 'Learn I/O · Programme';
    const slot = $('fsDeskSlot'); slot.appendChild($('desk')); slot.hidden = false;
    $('detSt').appendChild($('dot').parentNode);
    $('detBar').hidden = false;
    $('dRun').addEventListener('click', () => { detPost({ t: 'run', v: 1 }); });
    $('dStop').addEventListener('click', () => { detPost({ t: 'run', v: 0 }); });
    const K_DESK = 'learnio.fenetre.pupitre';
    const deskOpen = (on) => { b.classList.toggle('detdesk', on); $('dDesk').setAttribute('aria-expanded', String(on)); $('dDesk').textContent = on ? 'Pupitre ▾' : 'Pupitre ▴'; store.set(K_DESK, on ? '1' : '0'); };
    deskOpen(store.get(K_DESK) === '1');
    $('dDesk').addEventListener('click', () => deskOpen(!b.classList.contains('detdesk')));
    if (detChan) detChan.onmessage = (e) => {
      const m = e.data;
      if (!m || typeof m !== 'object' || !detLink || m.l !== detLink) return;
      if (m.t === 'close') { window.close(); return; }
      if (m.t !== 'st' || !Array.isArray(m.st) || m.st.length !== STATE_N) return;
      const a = new Float32Array(STATE_N);
      for (let i = 0; i < STATE_N; i++) { const v = m.st[i]; if (typeof v !== 'number' || !Number.isFinite(v)) return; a[i] = v; }
      detRemote.st = a; detRemote.at = performance.now();
      detRemote.vars = okStr(m.vars, 200000) ? m.vars : '';
      detRemote.err = okStr(m.err, 2000) ? m.err : '';
      detRemote.holds = okStr(m.holds, 4000) ? m.holds : '';
      if (okStr(m.lad, 400000)) { let a2 = null; try { a2 = JSON.parse(m.lad); } catch (e) { a2 = null; } if (Array.isArray(a2)) detRemote.lad = m.lad; }
      if (okStr(m.wmsg, 300) && m.wmsg) wMsg(m.wmsg, m.wbad === 1);
      detQuiet = true; // ce qui suit vient de la fenêtre principale : rien n'y est renvoyé
      try {
        if (okStr(m.scene, 16000) && m.scene !== toText(scene)) replaceScene(m.scene);
        if (okStr(m.src, PROG_MAX) && m.src !== loadedSrc) {
          if (src.value === loadedSrc || !src.value) { src.value = m.src; compile(false); }
          else { const lm = $('loadMsg'); lm.textContent = 'Le programme a changé dans la fenêtre principale. Vos modifications ici ne sont pas appliquées : « Charger » les enverra.'; lm.className = 'err'; }
        }
      } finally { detQuiet = false; }
    };
    detReady = true;
    detPost({ t: 'hi', first: true, lad: false });
    setInterval(() => detPost({ t: 'hi', lad: !$('tab-lad').hidden && $('ladEdit').hidden }), 500);
    window.addEventListener('pagehide', () => detPost({ t: 'bye' }));
  }

  // ---------- Boucle d'affichage ----------
  let last = performance.now(), slow = 0, fast = 0, lastErr = null;
  const MAX_BOXES = (ST.TANKS - ST.BOXES) / ST.BF; // le plus de caisses que le cœur garde à la fois
  // Une erreur pendant une image ne doit jamais arrêter l'affichage : l'image suivante est toujours demandée.
  function frame(now) {
    try { frameBody(now); } catch (e) { /* image suivante */ }
    requestAnimationFrame(frame);
  }
  function frameBody(now) {
    const dt = Math.min(100, now - last); last = now;
    if (mode === 'sim' && !paused) X.step(dt * speed);
    const st = state();
    const io = (i) => i >= 0 && st[ST.IO + i] > 0.5;
    const run = st[0] > 0.5, error = st[1] > 0.5;
    // Défilement des bandes
    Object.keys(runIo).forEach((r) => { const d = runIo[r]; const sp = d.drive ? Math.max(0, Math.min(1, st[ST.IO + d.i] / 16384)) : (io(d.i) ? 1 : 0); if (sp > 0 && !(paused && mode === 'sim')) phase[r] = (phase[r] + 1.2 * sp * dt * (mode === 'sim' ? speed : 0) / 1000) % 1; });
    if (!v3dOn && !DET) render(st);
    if (!DET || document.body.classList.contains('detdesk')) for (const l of lamps) l.el.classList.toggle('on', io(l.i));
    for (const d of disps) { const t = d.i >= 0 ? String(Math.round(st[ST.IO + d.i])) : '0'; if (d.el.textContent !== t) d.el.textContent = t; }
    // Arrêt d'urgence : enfoncé quand son contact (à ouverture) est à 0
    for (const a of arus) {
      const dn = a.i >= 0 && !io(a.i);
      if (a.el.classList.contains('down') !== dn) { a.el.classList.toggle('down', dn); a.el.setAttribute('aria-pressed', String(dn)); }
      if (a.door) { // porte ou barrière immatérielle : son libellé suit son état, verrou compris
        const lk = !dn && doorLocked(a.door, st), t = DOOR_TXT(a.door, dn, lk);
        if (a.el.textContent !== t) a.el.textContent = t;
        if (a.el.classList.contains('locked') !== lk) a.el.classList.toggle('locked', lk);
        if (!lk && sayFor === a.el) { $('deskSay').hidden = true; sayFor = null; } // déverrouillée : le message n'a plus lieu d'être
      }
    }
    buzzer(mode === 'sim' && !paused && !DET && IO.some((d, i) => d.kind === 'ks' && io(i)));

    if (now - fast > 100) { // ladder et chronogramme : 10 fois par seconde, seulement s'ils sont affichés
      fast = now;
      if (!$('tab-lad').hidden) { if (!$('ladEdit').hidden) ladLive(st); else renderLadder(); }
      grafLive(); // aussi pour le pupitre, même onglet fermé
      if (mode === 'sim') hmiLive(); // écran opérateur
      if (v3dOn) viewBtns(); // en 3D, la vue bouge sans passer par le site : « Recentrer » suit
      exoLive(); // même onglet fermé : la réussite d'un exercice s'annonce dans la ligne d'état
      if (!$('tab-wire').hidden) wireLive(st);
      if (!$('tab-chrono').hidden) renderChrono();
      if (!DET && detChan && now - detSeen < 2500) detSend(st);
    }
    if (now - slow > 200) { // les panneaux : 5 fois par seconde suffisent
      srcCounts.forEach((el, k) => { const n = Math.round(st[ST.SRCS + k] || 0), t = n + (n > 1 ? ' sorties' : ' sortie'); if (el.textContent !== t) el.textContent = t; });
      slow = now;
      $('cSorted').textContent = Math.round(st[3]);
      $('cLost').textContent = Math.round(st[4]);
      $('scan').textContent = Math.round(st[2]);
      $('ledRun').classList.toggle('on', run);
      $('ledStop').classList.toggle('on', !run);
      $('ledErr').classList.toggle('on', error);
      let fAny = false; for (let i = 0; i < IO.length; i++) if (st[ST.FORCE + i]) { fAny = true; break; }
      X.holds_dump(); watchHolds = new Set(out().split('\n').filter(Boolean));
      $('ledForce').classList.toggle('on', fAny || watchHolds.size > 0);
      if (!$('tab-watch').hidden) updateWatch(st);
      $('bRun').setAttribute('aria-pressed', run);
      $('bStop').setAttribute('aria-pressed', !run);
      let forced = false; const active = [];
      rows.forEach((r, i) => {
        const on = io(i), f = Math.round(st[ST.FORCE + i]);
        if (f) forced = true;
        if (r.int) {
          const v = Math.round(st[ST.IO + i]);
          r.val.textContent = r.hex ? '16#' + ('0000' + (v & 0xFFFF).toString(16).toUpperCase()).slice(-4) : String(v);
          r.bt.setAttribute('aria-pressed', f === 3); r.bt.textContent = f === 3 ? 'Forcé' : 'Forcer';
          if (v !== 0 && IO[i] && !IO[i].input && IO[i].kind !== 'disp') active.push(IO[i].name);
          return;
        }
        if (on && IO[i] && !IO[i].input) active.push(IO[i].name);
        r.val.textContent = on ? '1' : '0'; r.val.classList.toggle('on', on);
        r.fb.forEach((b, m) => b.setAttribute('aria-pressed', m === f));
      });
      X.error_dump(); const em = out();
      if (em !== lastErr) { lastErr = em; $('plcErr').textContent = em; $('plcErr').hidden = !em; }
      if (!$('tab-vars').hidden) {
        X.vars_dump();
        const lines = out().split('\n').filter(Boolean), box = $('mems');
        const memKey = lines.map((l) => l.split('\t')[0]).join(',');
        if (box.dataset.n !== memKey && !box.querySelector('.renbox')) {
          box.dataset.n = memKey; box.textContent = '';
          if (!lines.length) box.appendChild(mk('p', 'sub', 'Ce programme ne déclare aucune variable interne.'));
          lines.forEach((l) => { const nm0 = l.split('\t')[0], row = mk('div', 'io'), nm = mk('div', 'nm'); nm.append(mk('b', 'mono'), mk('small'), cmtField(nm0)); row.appendChild(nm);
            // Le crayon ne va qu'aux variables que l'on renomme ici. Une donnée d'instance (CA.CV) ou une variable
            // temporaire (MAIN#.TMP) appartient à son bloc : elle se renomme dans l'interface du bloc.
            if (/^[A-Z_][A-Z0-9_]*$/.test(nm0)) row.appendChild(renameBtn(nm0, 'Renommer ' + nm0, (nv, say) => renameMem(nm0, nv, say)));
            row.appendChild(mk('span', 'mono')); box.appendChild(row); });
        }
        const rowsM = Array.from(box.children).filter((r) => r.classList.contains('io'));
        lines.forEach((l, k2) => { const f = l.split('\t'), row = rowsM[k2]; if (!row) return; row.querySelector('b').textContent = f[0]; row.querySelector('small').textContent = f[1]; row.lastChild.textContent = f[2]; });
      }
      let s, c = '#9aa4b2';
      if (mode === 'edit') { s = "Mode Édition : l'usine est à l'arrêt. Revenez en Simulation pour la faire tourner."; c = '#f2b53a'; }
      else if (error) { s = "L'automate s'est arrêté sur une erreur. Corrigez le programme, puis touchez RUN."; c = '#ff6b5e'; }
      else if (!progOk) { s = "Le programme contient une erreur : voir l'onglet Programme."; c = '#ff6b5e'; }
      else if (paused && run) { s = 'Simulation en pause. « +1 cycle » avance d\'un seul cycle de 10 ms.'; c = '#f2b53a'; }
      else if (!run) { s = forced ? 'Automate en STOP : vous pilotez à la main avec les forçages.' : 'Automate en STOP : toutes les sorties sont à 0. Touchez RUN.'; c = '#f2b53a'; }
      else if (st[13] >= 2) { s = 'Plateau retenu : une caisse dépasse de l\'ascenseur ou de la table tournante. Il partira quand elle sera dégagée (convoyeur voisin en marche).'; c = '#f2b53a'; }
      else if (exo && exo.ok) { s = 'Exercice réussi : tous les objectifs sont atteints.'; c = '#4ccb7f'; }
      else if (Math.round(st[5]) >= MAX_BOXES) { s = MAX_BOXES + " caisses dans l'usine, c'est le maximum : les arrivées attendent qu'il y ait de la place."; c = '#f2b53a'; }
      else if (active.length) { s = 'Sorties à 1 : ' + active.slice(0, 6).join(', ') + (active.length > 6 ? '…' : '') + '.'; c = '#4ccb7f'; }
      else s = "L'automate tourne et attend : appuyez sur un bouton du pupitre.";
      if (DET && performance.now() - detRemote.at > 2000) { s = "Pas de nouvelles de la fenêtre principale de Learn I/O : est-elle fermée ou réduite ?"; c = '#f2b53a'; }
      if (fallNote) { s = fallNote; c = '#ff6b5e'; } // le cœur est tombé : ce mot passe avant tout, jusqu'au prochain programme chargé à la main
      if (!DET) detUi();
      if ($('story').textContent !== s) $('story').textContent = s;
      $('dot').style.background = c;
    }
  }
  requestAnimationFrame(frame);
