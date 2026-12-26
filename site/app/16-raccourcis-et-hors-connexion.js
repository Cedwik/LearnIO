  // ---------- Raccourcis clavier ----------
  // F2 RUN, F3 STOP, Ctrl+Entrée charge le programme, Ctrl+S enregistre la création,
  // Ctrl+Z / Ctrl+Y (ou Ctrl+Maj+Z) annulent et rétablissent en mode Édition (hors des champs de saisie).
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey) return;
    const k = e.key, mod = e.ctrlKey || e.metaKey, tg = e.target;
    const typing = !!tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName || '') || tg.isContentEditable);
    if (k === 'F2') { e.preventDefault(); $(DET ? 'dRun' : 'bRun').click(); return; }
    if (k === 'F3') { e.preventDefault(); $(DET ? 'dStop' : 'bStop').click(); return; }
    if (mod && k === 'Enter') { e.preventDefault(); $('bLoad').click(); return; }
    if (mod && (k === 's' || k === 'S')) {
      e.preventDefault();
      if (DET) return;
      if (!$('saveName').value.trim()) { $('saveName').focus(); $('saveName').scrollIntoView({ block: 'center' }); return; }
      $('saveBtn').click(); return;
    }
    if (!mod || typing || mode !== 'edit') return;
    const z = k === 'z' || k === 'Z', y = k === 'y' || k === 'Y';
    if (z && !e.shiftKey) { e.preventDefault(); if (!$('bUndo').disabled) $('bUndo').click(); }
    else if (y || (z && e.shiftKey)) { e.preventDefault(); if (!$('bRedo').disabled) $('bRedo').click(); }
  });

  // ---------- Hors connexion et nouvelles versions ----------
  // Un « service worker » garde une copie des fichiers du site dans ce navigateur : Learn I/O s'ouvre aussi sans internet.
  // Quand une nouvelle version est en ligne, un bandeau propose de la prendre (rien ne change sans votre accord).
  if ('serviceWorker' in navigator && !DET && /^https?:$/.test(location.protocol)) {
    let wantReload = false;
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // Vers Court-Jus : un gardien d'avant la 0.30.3 garderait sa page à la place de celle de Learn I/O.
      // Si le nouveau gardien attend, on l'active d'abord ; le lien s'ouvre aussitôt après.
      $('lienCourtJus').addEventListener('click', (e) => {
        const w = reg.waiting;
        if (!w || !navigator.serviceWorker.controller) return;
        e.preventDefault();
        const va = () => { location.href = $('lienCourtJus').href; };
        navigator.serviceWorker.addEventListener('controllerchange', va, { once: true });
        setTimeout(va, 1500);
        w.postMessage('activer');
      });
      const offer = (w) => {
        if (!w || !navigator.serviceWorker.controller) return; // première visite : rien à proposer
        $('upBar').hidden = false;
        $('upGo').onclick = () => { wantReload = true; w.postMessage('activer'); };
      };
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
      setInterval(() => { reg.update().catch(() => {}); }, 30 * 60 * 1000);
    }).catch(() => { /* navigateur sans service worker : le site marche comme avant */ });
    // Première visite : le gardien hors connexion arrive quand la page est déjà chargée. On lui redemande les fichiers
    // qu'elle a chargés (ils sont encore dans la mémoire du navigateur) pour qu'il les garde : Learn I/O s'ouvre alors
    // sans internet dès la fois suivante. Une seconde passe prend ce qui était encore en chargement.
    const keepLoaded = () => performance.getEntriesByType('resource').forEach((r) => {
      if (r.name.indexOf(location.origin + '/') === 0) fetch(r.name).catch(() => { /* tant pis pour ce fichier */ });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (wantReload) { wantReload = false; location.reload(); return; }
      keepLoaded(); setTimeout(keepLoaded, 10000);
    });
    $('upLater').addEventListener('click', () => { $('upBar').hidden = true; });
  }
  // Installer le site comme une application (Chrome, Edge, Android) : le bouton n'apparaît que si le navigateur le propose.
  let installEv = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; if (!DET) $('bInstall').hidden = false; });
  $('bInstall').addEventListener('click', () => { if (!installEv) return; installEv.prompt(); installEv = null; $('bInstall').hidden = true; });
  window.addEventListener('appinstalled', () => { $('bInstall').hidden = true; });


  // ---------- Sonnerie des colonnes lumineuses ----------
  // Un bip discontinu tant qu'une sortie de sonnerie est à 1 (son coupé possible, réglage gardé).
  let audio = null, osc = null, gain = null, soundOn = store.get('learnio.son') !== '0';
  function buzzer(on) {
    on = on && soundOn && !document.hidden;
    if (!on) { if (gain) gain.gain.value = 0; return; }
    try {
      if (!audio) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { soundOn = false; return; }
        audio = new AC(); osc = audio.createOscillator(); gain = audio.createGain();
        osc.type = 'square'; osc.frequency.value = 880; gain.gain.value = 0;
        osc.connect(gain); gain.connect(audio.destination); osc.start();
      }
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      gain.gain.value = (performance.now() % 600) < 300 ? 0.05 : 0;
    } catch (e) { soundOn = false; }
  }
  function soundBtn() {
    const b = mk('button', 'ic', soundOn ? 'Son : oui' : 'Son : non');
    b.setAttribute('aria-pressed', String(soundOn)); b.title = 'Sonnerie des colonnes lumineuses';
    b.addEventListener('click', () => { soundOn = !soundOn; store.set('learnio.son', soundOn ? '1' : '0'); b.textContent = soundOn ? 'Son : oui' : 'Son : non'; b.setAttribute('aria-pressed', String(soundOn)); if (!soundOn && gain) gain.gain.value = 0; });
    return b;
  }
