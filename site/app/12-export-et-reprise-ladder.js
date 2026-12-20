  // --- Export du programme en source SCL pour TIA Portal (le texte est produit par le cœur)
  $('bTia').addEventListener('click', () => {
    const [ok, text] = send(X.export_scl, src.value), m = $('tiaMsg');
    $('tiaBox').hidden = !ok;
    if (!ok) { m.textContent = "Export impossible : le programme contient une erreur. " + text; m.className = 'err'; return; }
    // Les commentaires de la table des variables accompagnent chaque nom dans la liste des adresses
    $('tiaOut').value = text.split('\n').map((l) => { const m2 = /^\/\/\s+([A-Z_][A-Z0-9_]*)\s/.exec(l); return m2 && comments[m2[1]] ? l + '  // ' + comments[m2[1]] : l; }).join('\n');
    m.textContent = 'Fichier source prêt. Non testé dans TIA Portal : lisez les remarques en tête du fichier.'; m.className = 'sub';
  });
  $('tiaSave').addEventListener('click', () => {
    const a = mk('a'); const url = URL.createObjectURL(new Blob([$('tiaOut').value], { type: 'text/plain' }));
    a.href = url; a.download = 'LearnIO_Programme.scl'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });


  // --- Reprendre le programme chargé dans l'éditeur ladder (à partir du schéma calculé par le cœur)
  function netToBranches(nt) { // -> liste de branches (OU) de contacts (ET), ou null si ce n'est pas dessinable ici
    if (!nt) return null;
    if (nt.t === 'w') return [[]];
    if (nt.t === 'c') return typeof nt.s === 'string' && REF_RE.test(nt.s) ? [[{ n: nt.s, neg: !!nt.n }]] : null;
    if (nt.t === 'p' || nt.t === 's') {
      let acc = nt.t === 'p' ? [] : [[]];
      for (const k of Array.isArray(nt.k) ? nt.k : []) {
        const b = netToBranches(k);
        if (!b) return null;
        if (nt.t === 'p') acc = acc.concat(b);
        else { const nx = []; for (const x of acc) for (const y of b) nx.push(x.concat(y)); acc = nx; }
        if (acc.length > 6) return null;
      }
      return acc.every((b) => b.length <= 8) && acc.length ? acc : null;
    }
    return null;
  }
  // Forme avec groupes : lignes (OU) de contacts et de groupes { par } ; null si trop imbriqué pour l'éditeur.
  let importEdges = {};
  function netToRows(nt) {
    const ct = (n) => {
      if (n && n.t === 'c' && typeof n.s === 'string' && !n.n && /\.Q$/.test(n.s) && importEdges[n.s.slice(0, -2)]) { const e = importEdges[n.s.slice(0, -2)]; return { n: e.n, neg: false, e: e.e }; }
      if (n && n.t === 'c' && typeof n.s === 'string' && REF_RE.test(n.s)) return { n: n.s, neg: !!n.n };
      // Comparaison simple « A op B » : un contact de comparaison
      const m = n && n.t === 'x' && typeof n.s === 'string' ? /^\(?\s*([A-Z_][A-Z0-9_]*(?:\.(?:ET|CV))?|-?[0-9]{1,5})\s*(<=|>=|<>|=|<|>)\s*([A-Z_][A-Z0-9_]*(?:\.(?:ET|CV))?|-?[0-9]{1,5})\s*\)?$/.exec(n.s) : null;
      return m ? { n: '', neg: false, cmp: { a: m[1], op: m[2], b: m[3] } } : null;
    };
    const series = (n) => { // une branche de groupe : contacts seulement
      if (!n) return null;
      if (n.t === 'w') return [];
      if (n.t === 'c' || n.t === 'x') { const c = ct(n); return c ? [c] : null; }
      if (n.t === 's') { const out = []; for (const k of n.k || []) { const r = series(k); if (!r) return null; out.push(...r); } return out.length <= 8 ? out : null; }
      return null;
    };
    const row = (n) => { // une ligne : contacts et groupes
      if (!n) return null;
      if (n.t === 'w') return [];
      if (n.t === 'c' || n.t === 'x') { const c = ct(n); return c ? [c] : null; }
      if (n.t === 'p') { const par = (n.k || []).map(series); return par.length <= 4 && par.every((b) => b && b.length) ? [{ par }] : null; }
      if (n.t === 's') { const out = []; for (const k of n.k || []) { const r = row(k); if (!r) return null; out.push(...r); } return out.length <= 8 ? out : null; }
      return null;
    };
    if (!nt) return null;
    const rows = nt.t === 'p' ? (nt.k || []).map(row) : [row(nt)];
    return rows.length <= 6 && rows.every(Boolean) ? rows : null;
  }
  twoStep($('ladImport'), 'Reprendre le programme chargé', 'Confirmer : remplacer ce schéma', () => ladImportNow());
  function ladImportNow() {
    const m = $('ladMsg');
    let rungs0;
    (X.ladder_dump_local || X.ladder_dump)();
    try { rungs0 = JSON.parse(out()); } catch (e) { rungs0 = null; }
    if (!progOk || !Array.isArray(rungs0)) { m.textContent = "Aucun programme valide n'est chargé."; m.className = 'err'; return; }
    const res = [], skipped = [];
    // Un R_TRIG ou F_TRIG sur un seul contact redevient un contact « front » (┤P├ ou ┤N├) là où son .Q est utilisé.
    importEdges = {};
    rungs0.forEach((r) => {
      const o = r && Array.isArray(r.o) && r.o.length === 1 ? r.o[0] : null;
      if (o && (o.t === 'R_TRIG' || o.t === 'F_TRIG') && r.n && r.n.t === 'c' && !r.n.n && REF_RE.test(r.n.s) && NAME_RE.test(o.s)) { importEdges[o.s] = { n: r.n.s, e: o.t === 'R_TRIG' ? 'P' : 'N' }; r.edge = true; }
    });
    rungs0.forEach((r) => {
      if (r && r.edge) return;
      const br = r && !r.z ? netToRows(r.n) || netToBranches(r.n) : null, coils = r && Array.isArray(r.o) ? r.o : [];
      const okPv = (v) => Number.isInteger(v) && v >= -32768 && v <= 32767;
      const ok = br && coils.length && coils.every((c) => c && typeof c.s === 'string' && NAME_RE.test(c.s) && (['=', 'S', 'R'].indexOf(c.t) >= 0
        || ((c.t === 'TON' || c.t === 'TOF') && okMs(c.pt)) || ((c.t === 'CTU' || c.t === 'CTD') && okPv(c.pv) && typeof c.r === 'string' && /^([A-Z_][A-Z0-9_]{0,23})?$/.test(c.r))));
      if (!ok) { skipped.push(r && r.l); return; }
      coils.forEach((c) => res.push({ br: JSON.parse(JSON.stringify(br)), coil: { t: c.t, n: c.s, ms: c.t === 'TON' || c.t === 'TOF' ? c.pt : 1000, pv: okPv(c.pv) ? c.pv : 5, r: c.r || '' } }));
    });
    lad = cleanLad({ rungs: res }); ladSel = null; saveLad(); renderLadEd();
    m.textContent = lad.rungs.length + ' réseau(x) repris.' + (skipped.length ? ' Attention : ' + skipped.length + " instruction(s) ne se dessinent pas en ladder ici (ligne" + (skipped.length > 1 ? 's ' : ' ') + skipped.slice(0, 8).join(', ') + ') : elles seraient perdues en appliquant ce schéma.' : '');
    m.className = skipped.length ? 'err' : 'okmsg';
    ladGen = src.value;
  }

