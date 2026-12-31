  // ---------- Références croisées : où une variable est lue et écrite ----------
  // Dans le programme texte (ligne par ligne), dans le schéma ladder et dans le GRAFCET.
  const XR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,31}(\.[A-Za-z_][A-Za-z0-9_]{0,31}){0,8}$/;
  // « DB_LIGNE.CONSIGNE » se cherche en entier ; « T1.Q » ou « CONVOYEUR.MARCHE » (membre d'un bloc) par le nom du bloc.
  function xrBase(n) {
    const u = n.toUpperCase(), f = u.split('.'); if (f.length < 2) return u;
    if (!atPaths(atParse(src.value)).some(([p]) => p === u || p.indexOf(u + '.') === 0 || u.indexOf(p + '.') === 0)) return f[0];
    return /^(Q|ET|CV)$/.test(f[f.length - 1]) && f.length > 2 ? f.slice(0, -1).join('.') : u;
  }
  function crossRefs(name) {
    const V = name.toUpperCase(), N = V.replace(/\./g, '\\.'), res = []; // N : le nom écrit pour une expression régulière
    const word = new RegExp('(^|[^A-Za-z0-9_.])' + N + '(?![A-Za-z0-9_])', 'i');
    // Programme texte : sans les commentaires ni les chaînes
    let inCmt = false;
    src.value.split('\n').forEach((raw, k) => {
      let l = raw, out2 = '';
      for (let i = 0; i < l.length; i++) {
        if (inCmt) { if (l[i] === '*' && l[i + 1] === ')') { inCmt = false; i++; } continue; }
        if (l[i] === '(' && l[i + 1] === '*') { inCmt = true; i++; continue; }
        if (l[i] === '/' && l[i + 1] === '/') break;
        out2 += l[i];
      }
      l = out2;
      if (!word.test(l)) return;
      const t = l.trim(), up = t.toUpperCase();
      let how = 'lu';
      if (new RegExp('^' + N + '\\s*:=').test(up) || new RegExp('(THEN|ELSE|DO|;)\\s*' + N + '\\s*:=').test(up)) how = 'écrit';
      else if (new RegExp('(^|[^A-Z0-9_.])' + N + '\\s*\\(').test(up)) how = 'bloc appelé';
      else if (new RegExp('^\\s*' + N + '\\s*:').test(up)) how = 'déclaré';
      res.push({ where: 'Programme, ligne ' + (k + 1), how, txt: t.slice(0, 90) });
    });
    // Ladder
    lad.rungs.forEach((g, k) => {
      const reads = [];
      const scan = (c) => { if (c.cmp) { if (c.cmp.a === V || c.cmp.b === V) reads.push('comparaison'); } else if (c.n === V || (c.n || '').split('.')[0] === V) reads.push(c.neg ? 'contact inversé' : c.e ? 'front' : 'contact'); };
      g.br.forEach((row) => row.forEach((x) => { if (isGrp(x)) x.par.forEach((pb) => pb.forEach(scan)); else scan(x); }));
      reads.forEach((r) => res.push({ where: 'Ladder, réseau ' + (k + 1), how: 'lu', txt: r }));
      if (g.coil && g.coil.n === V) res.push({ where: 'Ladder, réseau ' + (k + 1), how: 'écrit', txt: 'bobine ' + (g.coil.t || '( )') });
      if (g.coil && (g.coil.pv === V || g.coil.r === V)) res.push({ where: 'Ladder, réseau ' + (k + 1), how: 'lu', txt: 'paramètre du bloc ' + g.coil.n });
    });
    // GRAFCET
    graf.steps.forEach((s2, i) => {
      if (s2.acts.indexOf(V) >= 0) res.push({ where: 'GRAFCET, étape ' + i, how: 'écrit', txt: 'action de l\'étape' + (s2.nm ? ' « ' + s2.nm + ' »' : '') });
      s2.tr.forEach((t, j) => { if (word.test(t.c || '')) res.push({ where: 'GRAFCET, étape ' + i + ', transition ' + (j + 1), how: 'lu', txt: t.c }); });
    });
    // Écran opérateur et alarmes
    const h = scene.hmi || hmiEmpty(), at = (v) => v === V || v.indexOf(V + '.') === 0;
    h.i.forEach((x) => { if (at(x.v)) res.push({ where: 'Écran opérateur', how: x.k === 'voyant' || x.k === 'valeur' ? 'lu' : 'écrit', txt: HMI_KINDS[x.k].toLowerCase() + ' « ' + x.l + ' »' }); });
    h.a.forEach((x) => { if (at(x.v)) res.push({ where: 'Liste d\'alarmes', how: 'lu', txt: x.l }); });
    return res;
  }
  function showRefs(name) {
    const box = $('xrBody'); box.textContent = '';
    const raw = String(name || '').trim().replace(/[#"]/g, '');
    if (!XR_NAME.test(raw)) { $('xrMsg').textContent = 'Nom attendu : lettres, chiffres et _ (et un point pour un champ : DB_LIGNE.CONSIGNE).'; $('xrMsg').className = 'err'; return; }
    const n = xrBase(raw);
    const r = crossRefs(n);
    $('xrMsg').className = 'sub';
    const io = IO.find((d) => d.name === n.toUpperCase());
    $('xrMsg').textContent = (io ? n.toUpperCase() + ' : ' + (io.input ? 'entrée' : 'sortie') + ' de la scène. ' : '') + (r.length ? r.length + ' référence' + (r.length > 1 ? 's' : '') + '.' : 'Aucune référence dans le programme, le ladder ni le GRAFCET.');
    r.forEach((x) => {
      const tr = mk('tr');
      tr.append(mk('td', null, x.where), mk('td', 'xrhow' + (x.how === 'écrit' ? ' w' : ''), x.how), mk('td', 'mono', x.txt));
      box.appendChild(tr);
    });
  }
  $('xrGo').addEventListener('click', () => showRefs($('xrName').value));
  $('xrName').addEventListener('keydown', (e) => { if (e.key === 'Enter') showRefs($('xrName').value); });
  // Depuis la table de forçage : le nom d'une ligne ouvre ses références
  function openRefs(name) {
    if (DET) { showRefs(name); return; }
    const b = document.querySelector('.tabs button[data-tab=vars]'); if (b) b.click();
    $('xrName').value = name; showRefs(name); $('xrName').scrollIntoView({ block: 'center' });
  }

