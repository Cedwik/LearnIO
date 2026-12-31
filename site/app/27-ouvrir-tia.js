  // ---------- Ouvrir un programme TIA Portal ----------
  // Les fichiers sont lus par le cœur (core/src/tia), qui rend le texte d'un programme et un compte rendu en JSON.
  // Ici : le choix des fichiers, le compte rendu, ce que devient chaque entrée et chaque sortie, puis l'ouverture.
  // Tout ce qui revient du cœur est revérifié avant d'être affiché ou utilisé (les noms viennent des fichiers).
  const TIA_MAX = { file: 8e6, all: 24e6, n: 400 };
  const TIA_EXT = /\.(xml|s7dcl|s7dcf|s7dcs|s7dbd|s7res|scl|db|udt|awl|xlsx|sdf|zip)$/i, TIA_PROJ = /\.(z?ap\d+|zal\d+|al\d+)$/i;
  let tiaR = null, tiaHere = false, tiaPlan = {}, tiaBusy = false;
  const tiaSay = (t, bad) => { const m = $('tiaSay'); m.textContent = t; m.className = bad ? 'err' : 'sub'; };
  const tiaTxt = (v, n) => atTxt(v, n || 120);

  function tiaShow() {
    $('tiaWin').hidden = false; document.body.classList.add('at-open');
    tiaStep(false); tiaSay('');
    $('tiaFiles').focus();
  }
  function tiaHide() {
    $('tiaWin').hidden = true; tiaR = null; X.tia_begin();
    if (!atOpen) document.body.classList.remove('at-open');
  }
  function tiaStep(res) { $('tiaPick').hidden = res; $('tiaRes').hidden = !res; $('tiaFoot').hidden = !res; }
  // Octets → cœur, par morceaux de la taille de son tampon d'entrée
  function tiaPut(name, bytes) {
    const [ok] = send(X.tia_name, String(name).slice(0, 200)); if (!ok) return false;
    const cap = X.in_cap();
    for (let i = 0; i < bytes.length; i += cap) {
      const part = bytes.subarray(i, i + cap), p = X.in_ptr();
      new Uint8Array(X.memory.buffer, p, part.length).set(part);
      if (X.tia_data(part.length) !== 0) return false;
    }
    return true;
  }
  async function tiaRead(list) {
    if (tiaBusy) return;
    const all = [...list], keep = all.filter((f) => TIA_EXT.test(f.name)), proj = all.find((f) => TIA_PROJ.test(f.name));
    if (!keep.length) {
      tiaSay(proj ? '« ' + proj.name + ' » est un projet TIA complet, dans un format fermé : exportez ses blocs depuis TIA, comme expliqué ci-dessous.'
        : all.length ? 'Aucun export de TIA dans ce choix (.xml, .s7dcl, .scl, .db, .udt, .xlsx, .zip).' : '', true);
      return;
    }
    if (keep.length > TIA_MAX.n || keep.some((f) => f.size > (/\.zip$/i.test(f.name) ? TIA_MAX.all : TIA_MAX.file)) || keep.reduce((n, f) => n + f.size, 0) > TIA_MAX.all) {
      tiaSay('Trop gros : 400 fichiers et 24 Mo au plus à la fois. Ouvrez une partie des blocs.', true); return;
    }
    tiaBusy = true; tiaSay('Lecture de ' + keep.length + ' fichier' + (keep.length > 1 ? 's' : '') + '…');
    try {
      X.tia_begin();
      for (const f of keep) if (!tiaPut(f.webkitRelativePath || f.name, new Uint8Array(await f.arrayBuffer()))) { tiaSay('« ' + f.name + ' » n\'a pas pu être lu.', true); return; }
      // Dans l'usine en cours si le programme y retrouve la moitié de ses entrées et sorties ; sinon dans une usine vide, avec un pupitre à son nom
      if (!tiaAsk(true)) return;
      if (tiaR.io.filter((d) => d.lie).length * 2 < Math.max(1, tiaR.io.length) && !tiaAsk(false)) return;
      tiaRender(); tiaStep(true); $('tiaGo').focus();
    } catch (e) { tiaSay('Ces fichiers n\'ont pas pu être lus.', true); } finally { tiaBusy = false; }
  }
  function tiaAsk(here) {
    const ok = X.tia_open(here ? 1 : 0) === 0, t = out();
    if (!ok) { tiaSay(t, true); tiaStep(false); return false; }
    tiaR = tiaClean(t); tiaHere = here;
    if (!tiaR) { tiaSay('Le résultat est illisible.', true); return false; }
    tiaPlan = {}; tiaProposal();
    return true;
  }
  // Compte rendu du cœur, reconstruit champ par champ
  function tiaClean(t) {
    let o = null; try { o = JSON.parse(t); } catch (e) { return null; }
    const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []), nm = (v) => (typeof v === 'string' && AT_NAME.test(v) ? v : ''), int = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
    if (!o || typeof o.text !== 'string') return null;
    return {
      text: o.text,
      io: arr(o.io, 1000).map((d) => ({ n: nm(d.n), o: tiaTxt(d.o), t: d.t === 'BOOL' ? 'BOOL' : 'INT', a: /^%[IQ][BWD]?\d{1,5}(\.\d)?$/.test(d.a) ? d.a : '', in: d.in === true, c: d.c === d.o ? '' : tiaTxt(d.c, 80), lie: d.lie === true, dev: d.dev === true, ecr: d.ecr === true })).filter((d) => d.n),
      names: arr(o.names, 2000).filter(Array.isArray).map((p) => [tiaTxt(p[0]), tiaTxt(p[1], 60)]),
      blocks: arr(o.blocks, 400).map((b) => ({ n: nm(b.n), o: tiaTxt(b.o), k: tiaTxt(b.k, 2), l: tiaTxt(b.l, 3), total: int(b.total), stub: b.stub === true, bad: arr(b.bad, 1000).map((x) => ({ i: int(x.i), at: int(x.at), t: tiaTxt(x.t, 80), w: tiaTxt(x.w, 300) })), scl: arr(b.scl, 400).map((x) => ({ at: int(x.at), c: String(x.c == null ? '' : x.c).slice(0, 60000) })) })).filter((b) => b.n),
      lost: arr(o.lost, 2000).filter(Array.isArray).map((p) => [tiaTxt(p[0]), tiaTxt(p[1])]),
      notes: arr(o.notes, 60).map((n) => tiaTxt(n, 600)),
      files: arr(o.files, 500).map((f) => ({ n: tiaTxt(f.n), e: f.e ? tiaTxt(f.e, 200) : '' })),
    };
  }

  // ---- Que devient chaque entrée, chaque sortie ? '' : seulement dans la table ; '+btn', '+aru', '+lamp' : pièce à créer ; sinon le nom d'une pièce ----
  const TIA_CAP = { btn: 12, lamp: 12, aru: 4 };
  const tiaLinkable = (d) => d.n.length <= 20 && !(d.in && d.ecr); // un programme ne peut pas écrire dans une entrée de l'usine
  function tiaProposal() {
    const left = Object.assign({}, TIA_CAP);
    if (tiaHere) scene.parts.forEach((p) => { if (left[p.t] != null) left[p.t]--; });
    // Les boutons d'abord : ce sont eux qui font démarrer la machine
    const btnish = (d) => /BP|BOUTON|BTN|PB|START|STOP|MARCHE|DEPART|ARRET|RESET|RAZ|ACQ|REARM|CYCLE/.test(d.n);
    tiaR.io.filter((d) => !d.lie && d.t === 'BOOL' && tiaLinkable(d)).sort((a, b) => (btnish(b) ? 1 : 0) - (btnish(a) ? 1 : 0)).forEach((d) => {
      const k = !d.in ? 'lamp' : /(^|_)(AU|ARU|ATU)(_|\d|$)|URGENCE|EMERG|E_?STOP/.test(d.n) ? 'aru' : 'btn';
      if (left[k] > 0) { left[k]--; tiaPlan[d.n] = '+' + k; }
    });
  }
  const TIA_NEW = { '+btn': 'Nouveau bouton', '+aru': 'Nouvel arrêt d\'urgence (1 au repos)', '+lamp': 'Nouveau voyant' };
  const tiaColor = (n, lamp) => (/STOP|ARRET|DEFAUT|ALARM|FAULT|URGENCE/.test(n) ? 'rouge' : /START|MARCHE|DEPART|RUN|_OK|PRET/.test(n) ? 'vert' : /RESET|RAZ|ACQ|REARM/.test(n) ? 'bleu' : lamp ? 'jaune' : 'blanc');

  // ---- Compte rendu ----
  function tiaRender() {
    const R = $('tiaRes'), r = tiaR; R.textContent = '';
    const real = r.blocks.filter((b) => !b.stub && b.total), part = real.filter((b) => b.bad.length), bad = part.reduce((n, b) => n + Math.min(b.total, b.bad.length), 0);
    const pl = (n, w) => n + ' ' + w + (n > 1 ? 's' : ''), nets = (n) => n + ' réseau' + (n > 1 ? 'x' : '');
    const sum = mk('p', 'tia-sum', part.length ? pl(real.length, 'bloc') + ' : ' + (real.length - part.length) + ' repris en entier, ' + part.length + ' à compléter.' : pl(real.length, 'bloc') + (real.length > 1 ? ', tous repris en entier.' : ', repris en entier.'));
    R.appendChild(sum);
    r.files.filter((f) => f.e).forEach((f) => R.appendChild(mk('p', 'err', f.n + ' : ' + f.e)));
    const ul = mk('ul', 'tia-l'); R.appendChild(ul);
    r.blocks.forEach((b) => {
      if (!b.total && !b.stub) return;
      const li = mk('li'), h = mk('div', 'h'); li.appendChild(h);
      h.append(mk('span', 'ico ' + b.k.toLowerCase(), b.k), mk('span', 'nm', b.o), mk('span', 'sub', b.stub ? '' : b.l));
      const n = Math.min(b.total, b.bad.length);
      h.appendChild(mk('span', b.stub || n ? 'todo' : 'ok', b.stub ? 'fichier non fourni : bloc vide' : b.l === 'SCL' ? (n ? 'à refaire' : '✓ repris') : n ? (b.total - n) + ' sur ' + nets(b.total) : '✓ ' + nets(b.total)));
      const shown = b.bad.slice(0, 6);
      shown.forEach((x) => li.appendChild(mk('div', 'why', (b.l === 'SCL' ? '' : 'Réseau ' + x.i + (x.t ? ' « ' + x.t + ' »' : '') + ' : ') + x.w)));
      if (b.bad.length > shown.length) li.appendChild(mk('div', 'why', '… et ' + (b.bad.length - shown.length) + ' autres.'));
      ul.appendChild(li);
    });
    if (bad) R.appendChild(mk('p', 'sub', 'Un réseau non repris reste à sa place, vide, avec son contenu d\'origine en commentaire : rien n\'est perdu.'));
    // Où l'ouvrir
    if (r.io.length) {
      R.appendChild(mk('h3', null, 'Entrées et sorties'));
      const seg = mk('div', 'seg at-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Usine');
      [[false, 'Usine vide, avec un pupitre'], [true, 'Mon usine actuelle']].forEach(([v, t]) => {
        const b = mk('button', null, t); b.setAttribute('aria-pressed', String(tiaHere === v));
        b.addEventListener('click', () => { if (tiaHere !== v && tiaAsk(v)) { const y = $('tiaWin').querySelector('.tia-body').scrollTop; tiaRender(); $('tiaWin').querySelector('.tia-body').scrollTop = y; } });
        seg.appendChild(b);
      });
      R.appendChild(seg);
      R.appendChild(tiaIoList());
      R.appendChild(mk('p', 'sub', 'Toutes sont aussi dans une table de forçage « TIA », pour les mettre à 1 ou à 0 à la main.'));
    }
    const fold = (title, lines) => {
      if (!lines.length) return;
      const d = mk('details', 'at-iface'); d.appendChild(mk('summary', null, title + ' (' + lines.length + ')'));
      const u = mk('ul', 'tia-l'); lines.slice(0, 200).forEach((l) => u.appendChild(mk('li', null, l)));
      if (lines.length > 200) u.appendChild(mk('li', 'sub', '… et ' + (lines.length - 200) + ' autres.'));
      d.appendChild(u); R.appendChild(d);
    };
    fold('À savoir', r.notes);
    fold('Données pas encore reprises', r.lost.map((l) => l[0] + ' : ' + l[1]));
    fold('Noms adaptés', r.names.map((l) => l[0] + ' → ' + l[1]));
  }
  function tiaIoList() {
    const ul = mk('ul', 'tia-l');
    const used = () => new Set(Object.values(tiaPlan).filter((v) => v && v[0] !== '+').concat(tiaR.io.filter((x) => x.lie).map((x) => x.n)));
    const sels = [];
    const fill = () => sels.forEach(([d, s]) => {
      const u = used(), cur = tiaPlan[d.n] || ''; s.textContent = '';
      const opt = (v, t) => { const o = mk('option', null, t); o.value = v; if (v === cur) o.selected = true; s.appendChild(o); };
      opt('', 'Dans la table seulement');
      if (d.t === 'BOOL' && tiaLinkable(d)) (d.in ? ['+btn', '+aru'] : ['+lamp']).forEach((k) => opt(k, TIA_NEW[k]));
      if (tiaHere && !(d.in && d.ecr)) IO.filter((x) => x.input === d.in && x.int === (d.t !== 'BOOL') && (x.name === cur || !u.has(x.name))).forEach((x) => opt(x.name, x.name + (comments[x.name] ? ' · ' + comments[x.name] : '')));
    });
    tiaR.io.forEach((d) => {
      const li = mk('li'), g = mk('div', 'tio'), nm = mk('b', null, d.o), about = [d.a, d.c || (d.dev ? 'absente des fichiers, ' + (d.in ? 'lue' : 'écrite') + ' par le programme' : '')].filter(Boolean).join(' · ');
      if (about) nm.appendChild(mk('small', null, about));
      g.appendChild(nm);
      if (d.lie) g.appendChild(mk('span', 'ok', '✓ ' + d.n));
      else {
        const s = mk('select'); s.setAttribute('aria-label', 'Relier ' + d.o); sels.push([d, s]);
        s.addEventListener('change', () => { tiaPlan[d.n] = s.value; fill(); });
        g.appendChild(s);
      }
      li.appendChild(g); ul.appendChild(li);
    });
    fill(); return ul;
  }

  // ---- Ouverture ----
  // Un réseau que l'atelier ou le cœur refuse encore : vidé, sa raison en commentaire. Rend faux si l'erreur n'est pas dans un bloc.
  function tiaBlank(proj, w, msg, todo) {
    const b = w && w.block != null ? proj.blocks[w.block] : null; if (!b) return false;
    const why = tiaTxt(msg, 200);
    if (b.lang === 'SCL') {
      if (!b.body.trim() || /^\/\/ Non repris/.test(b.body)) return false;
      b.body = '// Non repris : ' + why + '\n' + b.body.split('\n').map((l) => '// ' + l).join('\n');
      todo.push({ b: b.name, net: null, w: why }); return true;
    }
    const nt = w.net != null ? b.nets[w.net] : null; if (!nt || !nt.o.length) return false;
    nt.c = tiaTxt('Non repris : ' + why + (nt.c ? ' — ' + nt.c : ''), 300); nt.t = tiaTxt('À refaire : ' + (nt.t || 'réseau ' + (w.net + 1)), 80); nt.s = []; nt.o = [];
    todo.push({ b: b.name, net: w.net, w: why }); return true;
  }
  function tiaBuild(todo) {
    const proj = atParse(tiaR.text); delete proj.stale;
    // Réseaux SCL d'un bloc en schéma : convertis par l'atelier, en partant de la fin pour garder les rangs
    tiaR.blocks.forEach((r) => {
      const b = proj.blocks.find((x) => x.name === r.n); if (!b) return;
      r.bad.forEach((x) => todo.push({ b: b.name, net: b.lang === 'SCL' ? null : x.at, w: x.w }));
      [...r.scl].sort((p, q) => q.at - p.at).forEach((x) => {
        const nt = b.nets[x.at]; if (!nt) return;
        const c = atSclToNets(x.c, atTypesFor(proj, b), proj, { lad: b.lang === 'LAD' });
        if (c.nets && c.nets.length && b.nets.length + c.nets.length <= AT_MAX.nets) {
          c.nets[0].t = nt.t || c.nets[0].t; c.nets[0].c = nt.c;
          b.nets.splice(x.at, 1, ...c.nets);
          todo.forEach((t) => { if (t.b === b.name && t.net > x.at) t.net += c.nets.length - 1; });
        } else {
          const why = c.bad ? c.bad[0].why : 'bloc trop long';
          nt.c = tiaTxt('Non repris : ' + why + '. ' + x.c, 300); nt.t = tiaTxt('À refaire : ' + (nt.t || 'réseau SCL'), 80);
          todo.push({ b: b.name, net: x.at, w: 'réseau SCL : ' + why });
        }
      });
    });
    return proj;
  }
  function tiaGo() {
    if (!tiaR || tiaBusy) return;
    const todo = [], proj = tiaBuild(todo), before = snapAll(toText(scene)), depth = undo.length;
    if (exo) quitExo('Un programme TIA a été ouvert : exercice arrêté.');
    if (lecon) quitLecon('Un programme TIA a été ouvert : la leçon est arrêtée.');
    // 1. Les pièces à créer, et les noms à relier
    const add = [], pairs = [], gone = new Set(), say = {};
    tiaR.io.forEach((d) => {
      const v = tiaPlan[d.n] || '', about = tiaTxt((d.o.toUpperCase() !== d.n || d.lie ? d.o + ' ' : '') + d.a + (d.c ? ' ' + d.c : ''), 80);
      if (d.lie) { if (!comments[d.n]) say[d.n] = about; return; }
      if (!v) return;
      gone.add(d.n);
      if (v[0] !== '+') { pairs.push([d.n, v]); if (!comments[v]) say[v] = about; return; }
      say[d.n] = d.c ? tiaTxt(d.a + ' ' + d.c, 80) : d.a;
      add.push(v === '+aru' ? 'aru ' + d.n : v.slice(1) + ' ' + tiaColor(d.n, v === '+lamp') + ' ' + d.n);
    });
    proj.tags = proj.tags.filter((t) => !gone.has(t.n));
    if (pairs.length) { atRenameNets(proj, pairs); proj.blocks.forEach((b) => { if (b.lang === 'SCL' && b.body) { const [ok, t] = renameInProgram(pairs, b.body); if (ok) b.body = t; } }); }
    // 2. L'usine
    const back = (msg) => { src.value = before.p; setScene(before.s); undo.length = depth; undoBtns(); tiaSay(msg, true); tiaStep(false); };
    src.value = '';
    const e = setScene((tiaHere ? toText(scene) : 'learnio-scene 1\ngrid 12 8\n').replace(/\n*$/, '\n') + add.join('\n') + '\n');
    if (e) { back('L\'usine n\'a pas pu recevoir ces pièces : ' + e); return; }
    // 3. Le programme, vérifié par le cœur ; ce qui est encore refusé est mis de côté, réseau par réseau
    let text = '', last = '';
    for (let k = 0; ; k++) {
      const r = atBuild(proj); text = r.text;
      const [ok, msg] = send(X.export_scl, text), fe = ok ? atFcEdges(proj) : null;
      if (ok && !fe) break;
      const m = /^Ligne (\d+)/.exec(msg), keep = [atProj, atMap]; atProj = proj; atMap = r.map;
      const w = ok ? { block: fe.block, net: fe.net } : m ? atWhere(r.map, parseInt(m[1], 10)) : null; [atProj, atMap] = keep;
      last = ok ? fe.msg : String(msg).replace(/^Ligne \d+ : /, '');
      if (k > 150 || !tiaBlank(proj, w, last, todo)) { back('Ce programme n\'a pas pu être ouvert : ' + last.replace(/\.$/, '') + (/^(trop de|programme trop|texte trop|structure trop)/i.test(last) ? '. Ouvrez seulement une partie des blocs.' : '')); return; }
    }
    if (text.length > PROG_MAX) { back('Ce programme est trop long (' + Math.round(text.length / 1000) + ' 000 caractères, ' + PROG_MAX / 1000 + ' 000 au plus) : ouvrez une partie des blocs.'); return; }
    src.value = text;
    Object.keys(say).forEach((n) => { if (okCmt(say[n])) comments[n] = okCmt(say[n]); }); store.set(K_CMT, JSON.stringify(comments));
    // 4. Table de forçage de toutes ses entrées et sorties (40 lignes au plus par table)
    const map = new Map(pairs), names = tiaR.io.map((d) => map.get(d.n) || d.n);
    if (names.length) {
      const old = watch.tables.filter((t) => !/^TIA( \d)?$/.test(t.n) && (t.rows.length || watch.tables.length === 1 && t.n !== 'Table 1')), fresh = [];
      for (let k = 0; k * 40 < names.length && k < 4; k++) fresh.push({ n: k ? 'TIA ' + (k + 1) : 'TIA', rows: names.slice(k * 40, k * 40 + 40).map((v) => ({ v, f: 'auto' })) });
      watch = cleanWatch({ cur: 0, tables: fresh.concat(old).slice(0, 10) }); saveWatch(); renderWatch();
    }
    const [ok, msg] = compile(true);
    if (!ok) { back('Ce programme n\'a pas pu être chargé : ' + msg); return; }
    undo.length = depth; pushUndo(before); undoBtns();
    if (mode === 'sim') { X.reset(); if (wantRun) X.set_run(1); }
    // 5. L'atelier, sur Main, avec ce qui reste à refaire
    const n = tiaR.blocks.filter((b) => !b.stub && b.total).length;
    tiaHide(); atSync(true); atView = 'block'; if (!atOpen) atOpenUI(); else atRender(true);
    todo.slice(0, 24).reverse().forEach((t) => { const k = atProj.blocks.findIndex((b) => b.name === t.b); atInfo((k >= 0 ? atBlockLabel(atProj.blocks[k], k) : t.b) + (t.net != null ? ', réseau ' + (t.net + 1) : '') + ' à refaire : ' + t.w, 'err', k >= 0 ? { block: k, net: t.net, line: t.net == null ? 1 : undefined } : null); });
    if (todo.length > 24) atInfo((todo.length - 24) + ' autres réseaux à refaire : ils portent « À refaire » dans leur titre.', 'err');
    atInfo('Programme TIA ouvert et chargé : ' + n + ' bloc' + (n > 1 ? 's' : '') + (todo.length ? ', ' + todo.length + (todo.length > 1 ? ' endroits' : ' endroit') + ' à compléter (liste ci-dessous)' : ', tout est repris') + '. « Annuler », en mode Édition de l\'usine, revient au programme précédent.', todo.length ? 'sub' : 'ok');
  }

  $('tiaIn').addEventListener('click', tiaShow);
  $('tiaClose').addEventListener('click', tiaHide);
  $('tiaBack').addEventListener('click', () => { tiaStep(false); tiaSay(''); });
  $('tiaGo').addEventListener('click', tiaGo);
  $('tiaFiles').addEventListener('click', () => $('tiaInp').click());
  $('tiaDir').addEventListener('click', () => $('tiaInpDir').click());
  // Un téléphone ne sait pas toujours choisir un dossier : le bouton n'est montré que s'il sert
  $('tiaDir').hidden = !('webkitdirectory' in $('tiaInpDir')) || matchMedia('(pointer:coarse)').matches;
  ['tiaInp', 'tiaInpDir'].forEach((id) => $(id).addEventListener('change', () => { const f = [...$(id).files]; $(id).value = ''; if (f.length) tiaRead(f); }));
  $('tiaVer').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    $('tiaVer').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    document.querySelectorAll('#tiaPick [data-how]').forEach((d) => { d.hidden = d.dataset.how !== b.dataset.v; });
  }));
  // Fichiers déposés sur la fenêtre
  $('tiaWin').addEventListener('dragover', (e) => e.preventDefault());
  $('tiaWin').addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files.length) tiaRead(e.dataTransfer.files); });
  document.addEventListener('keydown', (e) => { if (!$('tiaWin').hidden) { if (e.key === 'Escape') tiaHide(); e.stopImmediatePropagation(); } }, true);
  if (DET) $('tiaIn').hidden = true; // l'usine est dans la fenêtre principale
