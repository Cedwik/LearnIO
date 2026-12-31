  // ---------- Mes créations : enregistrer, rouvrir, télécharger, ouvrir un fichier ----------
  // Une création = la scène + le programme + le ladder + le GRAFCET.
  // Tout ce qui revient (du navigateur ou d'un fichier) est revérifié : la scène et le programme par le cœur,
  // le ladder et le GRAFCET par cleanLad / cleanGraf, les noms et les tailles ici.
  const K_SAVES = 'learnio.creations.v1', MAX_SAVES = 30, MAX_FILE = 1500000;
  const okName = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40);
  function cleanSave(o) {
    if (!o || typeof o !== 'object') return null;
    const n = okName(o.nom), s = o.scene, p = o.programme;
    if (!n || typeof s !== 'string' || typeof p !== 'string' || s.length > 16000 || p.length > PROG_MAX) return null;
    if (!/^\s*learnio-scene [12345]\b/.test(s)) return null; // format 1 (cases, anciennes créations) ou 2 à 5 (placement libre)
    const d = typeof o.date === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(o.date) ? o.date : '';
    return { nom: n, date: d, scene: s, programme: p, ladder: cleanLad(o.ladder), grafcet: cleanGraf(o.grafcet), tables: o.tables && typeof o.tables === 'object' && Array.isArray(o.tables.tables) ? cleanWatch(o.tables) : null };
  }
  function readSaves() {
    try { const a = JSON.parse(store.get(K_SAVES) || '[]'); return Array.isArray(a) ? a.map(cleanSave).filter(Boolean).slice(0, MAX_SAVES) : []; } catch (e) { return []; }
  }
  const current = (nom) => ({ format: 'learnio-projet', version: 1, nom, date: new Date().toISOString(), scene: toText(scene), programme: src.value, ladder: lad, grafcet: graf, tables: watch });
  function saveMsg(t, bad) { const m = $('saveMsg'); m.textContent = t; m.className = bad ? 'err' : 'sub'; }
  const fmtDate = (d) => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('fr-BE') + ' ' + x.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }); };
  // Ouvre une création déjà vérifiée. En cas de refus du cœur, tout revient comme avant.
  function openCreation(c) {
    const before = snapAll(toText(scene));
    if (exo) quitExo('Une création a été ouverte : exercice arrêté.');
    if (lecon) quitLecon('Une création a été ouverte : la leçon est arrêtée.');
    src.value = c.programme; lad = c.ladder; graf = c.grafcet; grafReset();
    const e = setScene(c.scene);
    if (e) {
      src.value = before.p; lad = cleanLad(JSON.parse(before.l)); graf = cleanGraf(JSON.parse(before.g)); grafReset(); setScene(before.s);
      saveLad(); saveGraf(); return e;
    }
    saveLad(); saveGraf(); pushUndo(before); undoBtns();
    if (c.tables) { watch = c.tables; saveWatch(); renderWatch(); } // seulement une fois la création acceptée
    if (!$('tab-lad').hidden) renderLadEd();
    if (!$('tab-graf').hidden) renderGraf();
    if (mode === 'sim') { X.reset(); if (progOk && wantRun) X.set_run(1); }
    $('saveName').value = c.nom;
    return null;
  }
  function listSaves() {
    const ul = $('saveList'); ul.textContent = '';
    const all = readSaves();
    if (!all.length) { ul.appendChild(mk('li', 'sub', 'Aucune création enregistrée pour l\'instant.')); return; }
    all.forEach((c) => {
      const li = mk('li'), info = mk('span', 'sn');
      info.appendChild(mk('b', null, c.nom)); info.appendChild(mk('small', 'sub', fmtDate(c.date)));
      const bo = mk('button', null, 'Ouvrir'), bd = mk('button', 'danger', 'Supprimer');
      bo.setAttribute('aria-label', 'Ouvrir ' + c.nom); bd.setAttribute('aria-label', 'Supprimer ' + c.nom);
      twoStep(bo, 'Ouvrir', 'Confirmer : remplacer', () => {
        const e = openCreation(c);
        saveMsg(e ? 'Ouverture impossible : ' + e : '« ' + c.nom + ' » ouverte. « Annuler » revient à l\'état précédent.', !!e);
      });
      twoStep(bd, 'Supprimer', 'Confirmer', () => {
        store.set(K_SAVES, JSON.stringify(readSaves().filter((x) => x.nom !== c.nom)));
        listSaves(); saveMsg('« ' + c.nom + ' » supprimée.');
      });
      li.append(info, bo, bd); ul.appendChild(li);
    });
  }
  let saveArmed = '';
  $('saveName').addEventListener('input', () => { saveArmed = ''; $('saveBtn').textContent = 'Enregistrer'; });
  $('saveBtn').addEventListener('click', () => {
    const nom = okName($('saveName').value);
    if (!nom) { saveMsg('Donnez d\'abord un nom à votre création.', true); $('saveName').focus(); return; }
    const all = readSaves(), at = all.findIndex((c) => c.nom === nom);
    if (at >= 0 && saveArmed !== nom) { saveArmed = nom; $('saveBtn').textContent = 'Confirmer : remplacer'; saveMsg('« ' + nom + ' » existe déjà : cliquez encore pour la remplacer.'); return; }
    if (at < 0 && all.length >= MAX_SAVES) { saveMsg('Maximum ' + MAX_SAVES + ' créations : supprimez-en une ou téléchargez-la en fichier.', true); return; }
    saveArmed = ''; $('saveBtn').textContent = 'Enregistrer';
    const c = cleanSave(current(nom));
    if (!c) { saveMsg('Enregistrement impossible : la création est trop grande.', true); return; }
    if (at >= 0) all.splice(at, 1);
    all.unshift(c);
    store.set(K_SAVES, JSON.stringify(all));
    if (readSaves().some((x) => x.nom === nom)) saveMsg('« ' + nom + ' » enregistrée dans ce navigateur.');
    else saveMsg('Ce navigateur refuse d\'enregistrer (navigation privée ou stockage plein). Téléchargez plutôt le fichier.', true);
    listSaves();
  });
  $('fileSave').addEventListener('click', () => {
    const nom = okName($('saveName').value) || 'Ma création';
    const a = mk('a'), url = URL.createObjectURL(new Blob([JSON.stringify(current(nom), null, 1)], { type: 'application/json' }));
    a.href = url; a.download = (nom.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '_').slice(0, 40) || 'Ma_creation') + '.learnio';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    saveMsg('Fichier « ' + a.download + ' » téléchargé.');
  });
  $('fileOpen').addEventListener('click', () => $('fileIn').click());
  $('fileIn').addEventListener('change', async () => {
    const f = $('fileIn').files[0]; $('fileIn').value = '';
    if (!f) return;
    if (f.size > MAX_FILE) { saveMsg('Fichier refusé : trop gros pour une création Learn I/O.', true); return; }
    let o = null;
    try { o = JSON.parse(await f.text()); } catch (e) { o = null; }
    const c = o && o.format === 'learnio-projet' && o.version === 1 ? cleanSave(o) : null;
    if (!c) { saveMsg('Fichier refusé : ce n\'est pas une création Learn I/O valable.', true); return; }
    const e = openCreation(c);
    saveMsg(e ? 'Fichier refusé par le simulateur : ' + e : 'Fichier « ' + f.name + ' » ouvert. « Enregistrer » le garde dans ce navigateur.', !!e);
  });

