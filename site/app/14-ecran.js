  // ---------- Largeur réglable du panneau de droite (grand écran) ----------
  const K_SPLIT = 'learnio.panneau.v1', split = $('split');
  function setPanel(w, save) {
    const max = Math.max(320, window.innerWidth - 380), v = Math.round(Math.max(320, Math.min(max, w)));
    document.documentElement.style.setProperty('--rw', v + 'px');
    split.setAttribute('aria-valuenow', v); split.setAttribute('aria-valuemin', 320); split.setAttribute('aria-valuemax', max);
    if (save) store.set(K_SPLIT, String(v));
    return v;
  }
  let panelW = setPanel(parseInt(store.get(K_SPLIT), 10) || 420, false), splitDrag = false;
  split.addEventListener('pointerdown', (e) => { splitDrag = true; split.classList.add('drag'); split.setPointerCapture(e.pointerId); e.preventDefault(); });
  split.addEventListener('pointermove', (e) => { if (splitDrag) panelW = setPanel(window.innerWidth - e.clientX - 5, false); });
  const splitEnd = () => { if (splitDrag) { splitDrag = false; split.classList.remove('drag'); setPanel(panelW, true); } };
  split.addEventListener('pointerup', splitEnd); split.addEventListener('pointercancel', splitEnd);
  split.addEventListener('dblclick', () => { panelW = setPanel(420, true); });
  split.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') panelW = setPanel(panelW + 32, true); else if (e.key === 'ArrowRight') panelW = setPanel(panelW - 32, true); else return;
    e.preventDefault();
  });
  window.addEventListener('resize', () => { panelW = setPanel(panelW, false); });

  // ---------- Plein écran : l'usine seule, ou les panneaux seuls ----------
  // La page se réorganise elle-même ; le vrai plein écran du navigateur est demandé en plus quand il est permis.
  let fsReal = false;
  function setFull(which) {
    const b = document.body, cur = b.classList.contains('fs-scene') ? 'scene' : b.classList.contains('fs-panel') ? 'panel' : '';
    const next = cur === which ? '' : which;
    b.classList.toggle('fs-scene', next === 'scene'); b.classList.toggle('fs-panel', next === 'panel');
    $('fsScene').setAttribute('aria-pressed', next === 'scene'); $('fsScene').textContent = next === 'scene' ? '✕ Quitter le plein écran' : '⛶ Plein écran';
    $('fsPanel').setAttribute('aria-pressed', next === 'panel'); $('fsPanel').textContent = next === 'panel' ? '✕ Quitter le plein écran' : '⛶ Agrandir le programme';
    const el = document.documentElement;
    try {
      if (next && !document.fullscreenElement && el.requestFullscreen) { const pr = el.requestFullscreen(); fsReal = true; if (pr && pr.catch) pr.catch(() => { fsReal = false; }); }
      else if (!next && document.fullscreenElement && document.exitFullscreen) { const pr = document.exitFullscreen(); if (pr && pr.catch) pr.catch(() => {}); }
    } catch (e) { fsReal = false; }
    // Programme en plein écran : le pupitre vient avec, pour piloter l'usine sans quitter le programme.
    const desk = $('desk'), slot = $('fsDeskSlot');
    if (!deskHome) deskHome = { parent: desk.parentNode, next: desk.nextSibling };
    if (next === 'panel' && desk.parentNode !== slot) slot.appendChild(desk);
    else if (next !== 'panel' && desk.parentNode === slot) deskHome.parent.insertBefore(desk, deskHome.next);
    slot.hidden = next !== 'panel';
    placeCards(); layout(); wireKey = ''; window.scrollTo(0, 0);
  }
  let deskHome = null;
  $('fsScene').addEventListener('click', () => setFull('scene'));
  $('fsPanel').addEventListener('click', () => setFull('panel'));
  document.addEventListener('fullscreenchange', () => {
    // Sortie par la touche Échap ou le geste du système : on revient à la vue normale.
    if (!document.fullscreenElement && fsReal) { fsReal = false; const b = document.body; if (b.classList.contains('fs-scene')) setFull('scene'); else if (b.classList.contains('fs-panel')) setFull('panel'); }
    layout();
  });
  document.addEventListener('keydown', (e) => { if (DET) return; if (e.key === 'Escape') { const b = document.body; if (b.classList.contains('fs-scene')) setFull('scene'); else if (b.classList.contains('fs-panel')) setFull('panel'); } });

