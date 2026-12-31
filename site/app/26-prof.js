  // ---------- Le prof : un cours pas à pas, sans IA, hors connexion ----------
  // Chaque leçon est un fichier texte (docs/lecons/N.txt) : notion, consigne, scène, programme de départ, essai, indices,
  // solution. L'essai est un scénario du cœur ; chacune de ses vérifications porte un libellé et l'explication donnée à
  // l'élève si elle échoue. Le prof joue l'essai avec le programme chargé dans l'automate, sur une usine à part : c'est
  // le cœur qui juge (scen_run), l'usine à l'écran n'est pas touchée. `core/tests/lecons.rs` prouve que chaque solution
  // réussit et que chaque erreur courante reçoit la bonne explication.
  const K_COURS = 'learnio.cours.v1', P_LANGS = [['LAD', 'LAD'], ['FBD', 'LOG'], ['SCL', 'SCL']];
  function parseLecon(text, n) {
    if (typeof text !== 'string' || text.indexOf('titre: ') !== 0) return null;
    const x = { n, title: text.split('\n')[0].slice(7).trim().slice(0, 80), notion: '', task: '', scene: '', depart: '', solution: '', hints: [], scen: '', checks: [] };
    text.split(/\n--- /).slice(1).forEach((part) => {
      const nl = part.indexOf('\n'), key = (nl < 0 ? part : part.slice(0, nl)).trim(), body = nl < 0 ? '' : part.slice(nl + 1);
      if (key === 'notion') x.notion = body.replace(/\s+$/, '');
      else if (key === 'a-faire') x.task = body.trim();
      else if (key === 'indice') x.hints.push(body.trim());
      else if (key === 'scene' || key === 'depart' || key === 'solution') x[key] = body;
      else if (key === 'essai') body.split('\n').forEach((raw, k) => {
        const f = raw.split(' | '); x.scen += f[0] + '\n'; // le cœur ne reçoit que la règle ; les lignes gardent leur numéro
        if (f.length >= 3) x.checks.push({ line: k + 1, label: f[1].trim(), why: f.slice(2).join(' | ').trim() });
      });
    });
    return x.scene && x.scen.trim() && x.checks.length && x.solution.trim() && x.task ? x : null;
  }
  const LECONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => parseLecon(files['lecons/' + n + '.txt'], n)).filter(Boolean);
  // Avancement du cours, gardé dans ce navigateur (revérifié à la lecture) : langage choisi, leçons réussies
  const cours = { lang: 'LAD', faites: [] };
  try {
    const c = JSON.parse(store.get(K_COURS) || 'null');
    if (c && typeof c === 'object') {
      if (P_LANGS.some((l) => l[0] === c.lang)) cours.lang = c.lang;
      if (Array.isArray(c.faites)) cours.faites = c.faites.filter((v, i, a) => Number.isInteger(v) && v >= 1 && v <= 99 && a.indexOf(v) === i).slice(0, 99);
    }
  } catch (e) { /* avancement illisible : on repart de zéro */ }
  const saveCours = () => store.set(K_COURS, JSON.stringify(cours));
  const lessonDone = (x) => cours.faites.indexOf(x.n) >= 0;
  let profSel = -1; // leçon affichée (-1 : la liste)
  let profArm = { start: 0, sol: 0, redo: 0 }; // boutons à confirmer (ils remplacent le programme)

  // La notion : des paragraphes, et les lignes en retrait gardées telles quelles (petits schémas, exemples de texte)
  function profNotion(box, text) {
    box.textContent = ''; let pre = null;
    text.split('\n').forEach((l) => {
      if (/^ {2,}\S/.test(l)) { if (!pre) { pre = mk('pre', 'mono'); box.appendChild(pre); } pre.textContent += (pre.textContent ? '\n' : '') + l.slice(2); }
      else { pre = null; if (l.trim()) box.appendChild(mk('p', null, l.trim())); }
    });
  }
  function profVerdict(kind, text, detail) { if (lecon) lecon.verdict = { kind, text, detail: detail || '' }; }
  // Bandeau du prof dans l'atelier : la consigne, puis son dernier avis ; « Montrer au prof » charge et fait essayer
  function profBand() {
    const bar = $('atProf'); bar.hidden = !lecon; if (!lecon) return;
    const v = lecon.verdict, t = $('atProfTxt');
    const txt = v ? 'Le prof : ' + v.text : 'Leçon ' + lecon.x.n + '. ' + lecon.x.task;
    if (t.textContent !== txt) t.textContent = txt;
    t.classList.toggle('err', !!v && v.kind === 'err'); t.classList.toggle('win', !!v && (v.kind === 'win' || v.kind === 'ok'));
    $('atProfHint').disabled = lecon.hints >= lecon.x.hints.length;
    const k = LECONS.indexOf(lecon.x);
    $('atProfNext').hidden = !(v && v.kind === 'win' && k >= 0 && k + 1 < LECONS.length);
  }
  function renderProf() {
    $('profNone').hidden = LECONS.length > 0;
    $('profHome').hidden = !LECONS.length || profSel >= 0; $('profLesson').hidden = !LECONS.length || profSel < 0;
    const seg = $('profLang'); seg.textContent = '';
    P_LANGS.forEach(([v, t]) => {
      const b = mk('button', null, t); b.dataset.k = v; b.setAttribute('aria-pressed', String(v === cours.lang));
      b.title = (v === cours.lang ? 'Langage du cours : ' : 'Faire le cours en ') + t;
      b.addEventListener('click', () => { if (v === cours.lang) return; cours.lang = v; saveCours(); renderProf(); });
      seg.appendChild(b);
    });
    const done = LECONS.filter(lessonDone).length, next = LECONS.findIndex((x) => !lessonDone(x));
    $('profProg').textContent = done >= LECONS.length && done ? 'Les ' + done + ' leçons sont réussies. Continuez avec les exercices libres, plus bas.'
      : done ? done + ' leçon' + (done > 1 ? 's' : '') + ' réussie' + (done > 1 ? 's' : '') + ' sur ' + LECONS.length + '.' : 'Commencez par la leçon 1.';
    const ol = $('profList'); ol.textContent = '';
    LECONS.forEach((x, k) => {
      const ok = lessonDone(x), on = !!lecon && lecon.x === x, li = mk('li', ok ? 'done' : k === next ? 'next' : ''), b = mk('button');
      b.append(mk('span', 'pst', ok ? '✓' : '○'), mk('span', null, x.title));
      if (on) b.appendChild(mk('span', 'pnx', 'en cours')); else if (k === next) b.appendChild(mk('span', 'pnx', 'à suivre'));
      b.setAttribute('aria-label', x.title + (ok ? ', réussie' : '') + (on ? ', en cours' : ''));
      b.addEventListener('click', () => { profSel = k; renderProf(); });
      li.appendChild(b); ol.appendChild(li);
    });
    profBand();
    if (profSel < 0 || !LECONS[profSel]) return;
    const x = LECONS[profSel], on = !!lecon && lecon.x === x;
    $('profTitle').textContent = x.title; profNotion($('profNotion'), x.notion);
    $('profTask').textContent = 'À vous : ' + x.task;
    $('profStartRow').hidden = on; $('profPlay').hidden = !on;
    if (!profArm.start) $('profStart').textContent = lecon && !on ? 'Passer à cette leçon' : lessonDone(x) ? 'Refaire la leçon' : 'Commencer la leçon';
    if (!on) return;
    $('profErr').hidden = true;
    const ul = $('profChecks'); ul.textContent = '';
    x.checks.forEach((c) => { const r = lecon.res && lecon.res[c.line]; ul.appendChild(mk('li', r ? (r.ok ? 'done' : 'miss') : '', c.label)); });
    const m = $('profMsg'); m.textContent = '';
    const v = lecon.verdict;
    if (v) {
      const box = mk('div', 'pverdict ' + v.kind); box.appendChild(mk('b', null, v.kind === 'win' ? 'Leçon réussie' : v.kind === 'err' ? 'Le prof : pas encore' : 'Le prof'));
      box.appendChild(mk('span', null, v.text)); if (v.detail) box.appendChild(mk('p', 'sub', v.detail));
      const k = LECONS.indexOf(x);
      if (v.kind === 'win' && k + 1 < LECONS.length) { const nx = mk('button', 'primary', 'Leçon suivante : ' + LECONS[k + 1].title); nx.dataset.next = '1'; nx.addEventListener('click', () => profNext()); box.appendChild(nx); }
      m.appendChild(box);
    } else m.appendChild(mk('p', 'sub', 'Programmez (« ⌨ Programmer », ou l\'onglet Programme), puis chargez : le prof essaie aussitôt. « Montrer au prof » le refait quand vous voulez.'));
    const hb = $('profHints'); hb.textContent = '';
    x.hints.slice(0, lecon.hints).forEach((h, k) => hb.appendChild(mk('p', 'hint', 'Indice ' + (k + 1) + ' : ' + h)));
    $('profHint').disabled = lecon.hints >= x.hints.length; $('profHint').textContent = lecon.hints >= x.hints.length ? 'Plus d\'indice' : 'Un indice';
    if (!profArm.sol) $('profSol').textContent = 'Voir la solution';
    if (!profArm.redo) $('profRedo').textContent = 'Recommencer';
  }
  function quitLecon(msg) {
    lecon = null; profSel = -1; $('profErr').hidden = true;
    renderProf();
    if (msg) $('profProg').textContent = msg + ' ' + $('profProg').textContent; // dit sur la liste des leçons, où l'on revient
  }
  // Met le bloc principal dans le langage du cours : le texte de départ (ou la solution), en SCL, devient des réseaux
  function profToLang() {
    if (cours.lang === 'SCL') return true;
    atSync(true);
    const b = atProj && atProj.blocks.find((q) => q.kind === 'OB');
    if (!b) return false;
    if (b.lang !== cours.lang) atSetLang(b, cours.lang, null);
    if (b.lang !== cours.lang) return false; // conversion refusée : le bloc reste en SCL (l'atelier dit pourquoi)
    if (src.value !== loadedSrc) compile(false);
    return true;
  }
  function profBegin(k) {
    const x = LECONS[k]; if (!x) return;
    if (exo) quitExo('');
    lecon = null;
    const e = replaceScene(x.scene), pe = $('profErr');
    if (e) { pe.textContent = e; pe.className = 'err'; pe.hidden = false; renderProf(); return; }
    src.value = x.depart; compile(false);
    profToLang();
    lecon = { x, hints: 0, res: null, verdict: null, sol: null, scene: toText(scene), miss: { line: 0, n: 0 } }; // sol : le texte de ma solution, si elle a été chargée
    X.reset(); wantRun = true; if (mode === 'sim' && progOk) X.set_run(1);
    profSel = k; renderProf();
  }
  function profNext() {
    const k = lecon ? LECONS.indexOf(lecon.x) : -1; if (k < 0 || k + 1 >= LECONS.length) return;
    if (atOpen) atClose();
    document.querySelector('.tabs button[data-tab=exo]').click();
    profSel = k + 1; renderProf();
    try { $('profBox').scrollIntoView({ block: 'start' }); } catch (e) { /* ancien navigateur */ }
  }
  // Le prof essaie le programme chargé dans l'automate. auto : appelé juste après un chargement réussi.
  function profCheck(auto) {
    if (!lecon) return;
    const x = lecon.x;
    if (!auto) {
      // « Montrer au prof » : ce qu'on voit doit être ce qu'il essaie. On charge d'abord ce qui ne l'est pas encore.
      if (atOpen) { if (!atSame()) { atLoad(); if (!atSame()) { profVerdict('err', 'Je ne peux pas essayer : le programme a une erreur. Corrigez-la (elle est indiquée dans l\'atelier), puis montrez-le-moi de nouveau.'); renderProf(); } return; } }
      else if (src.value !== loadedSrc || !progOk) {
        const [ok, msg] = compile(true);
        if (!ok) { profVerdict('err', 'Je ne peux pas essayer : le programme a une erreur.', msg); renderProf(); return; }
      }
    }
    send((n) => X.scen_set(0, n), lecon.scene); send((n) => X.scen_set(1, n), x.scen);
    let code = 2; const [, rep] = send((n) => { code = X.scen_run(n); return code; }, loadedSrc);
    // Une vérification porte sur une variable que le programme n'a pas encore (un bloc de données à créer) : elle est manquée,
    // avec son explication, au lieu de faire refuser tout l'essai
    const lost = code === 2 ? /^Scénario, ligne (\d+) : /.exec(String(rep)) : null, miss = lost ? x.checks.find((c) => c.line === +lost[1]) : null;
    if (code === 2 && !miss) { lecon.res = null; profVerdict('err', 'Je n\'ai pas pu essayer ce programme dans l\'usine de la leçon.', String(rep).slice(0, 300)); renderProf(); return; }
    const res = {};
    if (miss) res[miss.line] = { ok: false, text: String(rep).slice(lost[0].length, 300).split(' n\'est ni ')[0] + ' n\'existe pas dans votre programme' };
    else String(rep).split('\n').forEach((l) => { const f = l.split('\t'), m = f.length >= 3 && /^ligne (\d+)$/.exec(f[1]); if (m) res[+m[1]] = { ok: f[0] === 'réussi', text: f[2] }; });
    lecon.res = res;
    const total = x.checks.length, nOk = x.checks.filter((c) => res[c.line] && res[c.line].ok).length;
    const bad = miss || x.checks.find((c) => !(res[c.line] && res[c.line].ok));
    const count = nOk + ' vérification' + (nOk > 1 ? 's' : '') + ' sur ' + total + ' réussie' + (nOk > 1 ? 's' : '') + '.';
    if (res[0] && !res[0].ok) profVerdict('err', 'L\'automate s\'est arrêté pendant mon essai.', res[0].text);
    else if (bad) {
      // La première vérification manquée, avec son explication ; au deuxième échec sur la même, le prof propose un indice
      if (lecon.miss.line === bad.line) lecon.miss.n++; else lecon.miss = { line: bad.line, n: 1 };
      const r = res[bad.line], more = lecon.miss.n >= 2 && lecon.hints < x.hints.length ? ' Vous butez ici : touchez « Un indice ».' : '';
      // « M1 = 1 faux à 3,00 s » (mots du cœur) se dit : « à 3,00 s, j'attendais M1 = 1 »
      const seen = r ? r.text.replace(/^(.*) faux à (.*)$/, 'à $2, j\'attendais $1') : 'cette vérification n\'a pas pu être faite';
      profVerdict('err', bad.why, 'Ce que j\'ai vu pendant l\'essai : ' + seen + '. ' + count + more);
    } else if (lecon.sol != null && loadedSrc === lecon.sol) profVerdict('ok', 'C\'est ma solution : elle réussit les ' + total + ' vérifications. Lisez-la, regardez l\'usine tourner, puis refaites-la vous-même (« Recommencer » remet le programme de départ) : la leçon comptera alors.');
    else {
      if (!lessonDone(x)) { cours.faites.push(x.n); saveCours(); }
      const k = LECONS.indexOf(x);
      profVerdict('win', 'Bravo : les ' + total + ' vérifications passent.' + (k + 1 < LECONS.length ? '' : ' C\'était la dernière leçon : le cours est fini. Les exercices libres vous attendent.'));
    }
    if (atOpen && lecon.verdict) atInfo('Le prof : ' + lecon.verdict.text, lecon.verdict.kind === 'err' ? 'err' : 'ok');
    renderProf();
  }
  // Boutons qui remplacent le programme : un second toucher confirme (4 s), sauf quand il n'y a rien à perdre
  function profTwo(key, btn, label, go, free) {
    btn.addEventListener('click', () => {
      if (!(free && free()) && !profArm[key]) { btn.textContent = label; profArm[key] = setTimeout(() => { profArm[key] = 0; renderProf(); }, 4000); return; }
      clearTimeout(profArm[key]); profArm[key] = 0; go();
    });
  }
  // Commencer : la scène et le programme sont remplacés. Pas de confirmation en passant d'une leçon à l'autre.
  profTwo('start', $('profStart'), 'Confirmer : remplacer la scène et le programme', () => profBegin(profSel), () => !!lecon);
  profTwo('sol', $('profSol'), 'Confirmer : remplacer mon programme', () => {
    if (!lecon) return;
    src.value = lecon.x.solution; const [ok, msg] = compile(true);
    lecon.sol = null; lecon.res = null;
    if (!ok) { profVerdict('err', 'Ma solution ne se charge pas dans cette scène : elle a sans doute été modifiée. « Recommencer » remet la scène de la leçon.', msg); renderProf(); return; }
    const conv = profToLang();
    lecon.sol = loadedSrc; // tant que le programme chargé est ce texte-là, c'est ma solution, pas le travail de l'élève
    X.reset(); if (mode === 'sim' && progOk && wantRun) X.set_run(1);
    profCheck(true);
    if (!conv && lecon && lecon.verdict) { lecon.verdict.detail = 'Cette solution reste écrite en SCL : elle n\'a pas d\'équivalent direct en schéma.'; renderProf(); }
  });
  profTwo('redo', $('profRedo'), 'Confirmer : effacer mon programme', () => { if (lecon) profBegin(LECONS.indexOf(lecon.x)); });
  $('profBack').addEventListener('click', () => { profSel = -1; renderProf(); });
  $('profGo').addEventListener('click', () => profCheck(false));
  $('profCode').addEventListener('click', () => atOpenUI());
  $('profHint').addEventListener('click', () => { if (lecon && lecon.hints < lecon.x.hints.length) { lecon.hints++; renderProf(); } });
  $('profQuit').addEventListener('click', () => quitLecon('Leçon quittée. La scène et le programme restent en place.'));
  $('atProfGo').addEventListener('click', () => profCheck(false));
  $('atProfHint').addEventListener('click', () => { if (!lecon || lecon.hints >= lecon.x.hints.length) return; lecon.hints++; atInfo('Indice ' + lecon.hints + ' du prof : ' + lecon.x.hints[lecon.hints - 1], 'sub'); renderProf(); });
  $('atProfNext').addEventListener('click', () => profNext());
  renderProf();
