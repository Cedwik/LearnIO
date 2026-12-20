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
      const offer = (w) => {
        if (!w || !navigator.serviceWorker.controller) return; // première visite : rien à proposer
        $('upBar').hidden = false;
        $('upGo').onclick = () => { wantReload = true; w.postMessage('activer'); };
      };
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
      setInterval(() => { reg.update().catch(() => {}); }, 30 * 60 * 1000);
    }).catch(() => { /* navigateur sans service worker : le site marche comme avant */ });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (wantReload) { wantReload = false; location.reload(); } });
    $('upLater').addEventListener('click', () => { $('upBar').hidden = true; });
  }
  // Installer le site comme une application (Chrome, Edge, Android) : le bouton n'apparaît que si le navigateur le propose.
  let installEv = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; if (!DET) $('bInstall').hidden = false; });
  $('bInstall').addEventListener('click', () => { if (!installEv) return; installEv.prompt(); installEv = null; $('bInstall').hidden = true; });
  window.addEventListener('appinstalled', () => { $('bInstall').hidden = true; });

