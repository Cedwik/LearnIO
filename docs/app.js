// Learn I/O : interface web. Toute la logique (automate simulé, physique de la
// Ce fichier docs/app.js est assemblé depuis site/app/ par ./assemble-site.sh : modifier les morceaux, pas ce fichier.
// scène, vérification des textes) est dans le cœur Rust compilé en WebAssembly ;
// ce fichier affiche son état, transmet les actions et gère l'éditeur de scène.
'use strict';
(async function () {
  const VERSION = '0.38.0', BUILD = '31/12/2026 13:00'; // date et heure de cette version (heure de Bruxelles)
  // Le numéro de version suit l'adresse du script : un fichier modifié n'est jamais repris d'un ancien cache.
  const cs = document.currentScript, Q = cs && cs.src.indexOf('?') >= 0 ? cs.src.slice(cs.src.indexOf('?')) : '';
  const $ = (id) => document.getElementById(id);
  $('ver').textContent = 'v' + VERSION + ' · ' + BUILD;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Disposition du tableau d'état (identique à core/src/world.rs, vérifiée par un test).
  const ST = { IO: 16, FORCE: 80, RODS: 144, BINS: 160, BOXES: 192, BF: 10, TANKS: 432, TF: 5, LIFTS: 452, TURNS: 458, PALS: 464, SRCS: 476 };
  let v3d = null, v3dOn = false, v3dBusy = false; // vue 3D (voir plus bas)
  const PROG_MAX = 400000; // longueur maximale d'un programme, en caractères (le cœur accepte 480 000 octets)
  const K_SCENE = 'learnio.scene.v1', K_PROG = 'learnio.programme.v1', K_LAD = 'learnio.ladder.v1', K_GRAF = 'learnio.grafcet.v1';
  const MODELS = [
    ['tri', 'Tri automatique (départ conseillé)', 'tri', 'tri'],
    ['simple', 'Convoyeur simple', 'tri', 'simple'],
    ['compteur', 'Une caisse sur deux, compteur', 'tri', 'compteur'],
    ['metal', 'Tri du métal : capteur inductif, virage, 2 bacs', 'metal', 'metal'],
    ['variateur', 'Variateur : vitesse au potentiomètre, laser de distance', 'variateur', 'variateur'],
    ['hauteur', 'Tri par hauteur : trois tailles de caisses, cellules superposées', 'hauteur', 'hauteur'],
    ['citerne', 'Citernes : remplissage, vidange, pompe et régulation de niveau', 'citerne', 'citerne'],
    ['machines', 'Machines : balance, lecteur de code, table tournante, ascenseur, palettiseur', 'machines', 'machines'],
    ['securite', 'Sécurité et étages : arrêt d\'urgence, colonne lumineuse, virages, ascenseur à 3 étages', 'securite', 'securite'],
    ['modes', 'Modes de marche : auto, manuel, pas à pas, alarmes et écran opérateur', 'modes', 'modes'],
    ['vide', 'Usine vide (à construire)', 'vide', 'vide'],
  ];

  // ---------- Fenêtre de programmation détachée ----------
  // Même page, lancée avec ?fenetre=programme. Les deux fenêtres se parlent par un canal du navigateur
  // (même site seulement, rien ne sort de l'ordinateur). Tout message reçu est revérifié.
  const DET = new URLSearchParams(location.search).get('fenetre') === 'programme';
  // Identifiant du lien : une fenêtre détachée ne parle qu'à la fenêtre qui l'a ouverte (deux onglets ne se mélangent pas).
  const linkRaw = new URLSearchParams(location.search).get('lien') || '';
  let detLink = DET && /^[a-z0-9]{12}$/.test(linkRaw) ? linkRaw : '';
  const STATE_N = 484;
  let detOut = null, detQuiet = false, detReady = false;
  const detRemote = { st: new Float32Array(STATE_N), vars: '', lad: '[]', err: '', holds: '', at: -1e9 };
  let detChan = null;
  try { detChan = new BroadcastChannel('learnio-fenetres'); } catch (e) { detChan = null; }
  function detPost(m) { if (detChan && detLink && (!DET || (detReady && !detQuiet))) { m.l = detLink; try { detChan.postMessage(m); } catch (e) { /* fenêtre fermée */ } } }
  const okStr = (v, max) => typeof v === 'string' && v.length <= max;
  const okInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

  // ---------- Chargement du cœur ----------
  let X;
  try {
    const res = await fetch('learnio_core.wasm' + Q);
    if (!res.ok) throw new Error('fichier introuvable');
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
    X = guard(instance.exports);
    if (DET) {
      // Fenêtre détachée : son cœur sert à vérifier le programme et à lire la scène.
      // L'usine tourne dans la fenêtre principale : les commandes y partent, l'état en revient.
      const E = X;
      X = Object.assign({}, E);
      X.step = () => 0;
      X.set_run = () => 0;
      X.reset = () => { detPost({ t: 'reset' }); return 0; };
      X.set_button = (i, v) => { detPost({ t: 'btn', i, v: v ? 1 : 0 }); return 0; };
      X.set_analog = (k, v) => { detPost({ t: 'pot', k, v }); return 0; };
      X.set_force = (i, m) => { detPost({ t: 'force', i, m }); return 0; };
      X.set_force_int = (i, on, v) => { detPost({ t: 'forcei', i, on: on ? 1 : 0, v }); return 0; };
      X.holds_dump = () => { detOut = detRemote.holds; return 0; };
      X.ladder_dump = () => { detOut = detRemote.lad; return 0; };
      X.ladder_dump_local = E.ladder_dump; // pour reprendre le programme en ladder : le même programme, compilé ici
      X.vars_dump = () => { detOut = detRemote.vars; return 0; };
      X.error_dump = () => { detOut = detRemote.err; return 0; };
    }
  } catch (e) {
    $('story').textContent = "Le simulateur n'a pas pu démarrer dans ce navigateur.";
    return;
  }
  const dec = new TextDecoder(), enc = new TextEncoder();
  // Les adresses sont demandées AVANT de lire memory.buffer : un appel au cœur
  // peut agrandir sa mémoire, ce qui invalide l'ancien tampon.
  const out = () => { if (detOut !== null) { const t = detOut; detOut = null; return t; } const p = X.out_ptr(), n = X.out_len(); return dec.decode(new Uint8Array(X.memory.buffer, p, n)); };
  function send(fn, text) {
    const bytes = enc.encode(text);
    if (bytes.length > X.in_cap()) return [false, 'Texte trop long.'];
    const p = X.in_ptr();
    new Uint8Array(X.memory.buffer, p, bytes.length).set(bytes);
    const ok = fn(bytes.length) === 0;
    return [ok, out()];
  }
  // Copie de l'état : un appel au cœur peut agrandir la mémoire et détacher une vue directe.
  const state = () => { if (DET) return detRemote.st.slice(); const p = X.state_ptr(), n = X.state_len(); return new Float32Array(X.memory.buffer, p, n).slice(); };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } },
  };
  // ---------- Garde-fou : le cœur est tombé ----------
  // Une erreur du cœur (pile dépassée, arrêt brutal) le laisse dans un état inconnu : on ne le rappelle plus.
  // Le programme chargé est retiré et la page relancée ; au retour, on le dit et le texte est dans l'historique.
  // Si le cœur retombe sans que l'on ait rien touché, c'est l'usine qui est mise de côté (dans « Mes créations ») ;
  // à la troisième fois, on s'arrête et on le dit. Un programme ou une usine enregistrés ne peuvent donc
  // jamais bloquer le site au rechargement, et rien de ce qui est enregistré n'est effacé.
  const K_FALL = 'learnio.secours.v1';
  let fallen = false, fallNote = '', userActed = false;
  ['pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, (e) => { if (e.isTrusted) userActed = true; }, true));
  function readFall() {
    try {
      const o = JSON.parse(store.get(K_FALL) || 'null');
      if (!o || typeof o !== 'object' || !okInt(o.n, 1, 3) || !Number.isFinite(o.t)) return null;
      return { n: o.n, t: o.t, prog: okStr(o.prog, PROG_MAX) ? o.prog : '', scene: okStr(o.scene, 16000) ? o.scene : '', vu: o.vu === 1 ? 1 : 0 };
    } catch (e) { return null; }
  }
  function fallSay(t) { fallNote = t; $('story').textContent = t; $('dot').style.background = '#ff6b5e'; }
  function coreFell() {
    if (fallen) return;
    fallen = true;
    if (DET) { fallSay("Cette fenêtre s'est arrêtée sur une erreur du simulateur. Fermez-la, puis rouvrez-la depuis la fenêtre principale."); return; }
    const prev = readFall(), now = Date.now();
    // Retombé au retour, sans que l'on ait rien touché : ce qui restait enregistré est en cause.
    const again = !!prev && !userActed && now - prev.t >= 0 && now - prev.t < 600000;
    const n = again ? Math.min(3, prev.n + 1) : 1;
    const prog = again ? prev.prog : String($('src').value || '').slice(0, PROG_MAX);
    // Ce qu'une chute précédente avait mis de côté sans avoir pu le dire (page retombée avant) n'est pas abandonné.
    const kept = prev && !prev.vu ? prev : null;
    if (kept && kept.prog.trim() && kept.prog !== prog) { try { histPush(kept.prog); } catch (e) { /* historique indisponible */ } }
    const sc = n < 2 ? (kept ? kept.scene : '') : (prev.scene || String(store.get(K_SCENE) || '').slice(0, 16000));
    const rec = JSON.stringify({ n, t: now, prog, scene: sc, vu: 0 });
    store.set(K_PROG, '');
    store.set('learnio.atelier.brouillon.v1', ''); // le brouillon de l'atelier est dans prog : il ne doit pas revenir tout seul
    if (n >= 2) store.set(K_SCENE, '');
    store.set(K_FALL, rec);
    // Sans stockage, rien ne dit au retour que le cœur est tombé : on ne relance pas (ce serait sans fin).
    if (n >= 3 || store.get(K_FALL) !== rec) {
      fallSay(n >= 3 ? "Le simulateur est tombé trois fois de suite : il reste à l'arrêt. Rechargez la page pour réessayer ; vos créations enregistrées sont intactes."
        : "Le simulateur s'est arrêté sur une erreur. Rechargez la page pour repartir.");
      return;
    }
    location.reload();
  }
  function guard(E) {
    const W = {};
    Object.keys(E).forEach((k) => {
      const f = E[k];
      W[k] = typeof f !== 'function' ? f : (...a) => {
        if (fallen) throw new Error('simulateur arrêté');
        try { return f(...a); } catch (e) { coreFell(); throw e; }
      };
    });
    return W;
  }
  const K_CMT = 'learnio.commentaires.v1';
  const okCmt = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  let comments = {};
  try { const o = JSON.parse(store.get(K_CMT) || '{}'); if (o && typeof o === 'object') Object.keys(o).slice(0, 400).forEach((k) => { if (/^[A-Z_][A-Z0-9_]{0,23}$/.test(k) && okCmt(o[k])) comments[k] = okCmt(o[k]); }); } catch (e) { comments = {}; }


  // ---------- Thèmes : trois visages au choix (Pupitre, Folio, Atelier). Voir DESIGN.md ----------
  // Le thème est gardé dans ce navigateur. docs/theme.js le met avant le premier affichage ; ici on le relit et on le vérifie.
  const K_THEME = 'learnio.theme.v1';
  const THEMES = [['pupitre', 'Pupitre'], ['folio', 'Folio (clair)'], ['atelier', 'Atelier']];
  const okTheme = (t) => (THEMES.some((x) => x[0] === t) ? t : 'pupitre');
  let theme = okTheme(store.get(K_THEME) || document.documentElement.dataset.theme);
  document.documentElement.dataset.theme = theme;
  // Le plan 2D garde ses couleurs d'origine dans le code ; chaque thème les traduit ici selon leur rôle (remplissage,
  // trait ou texte). Pupitre : aucune traduction. Atelier : le sol et les étiquettes. Folio : tout, comme un dessin à l'encre.
  const PAL_EXACT = {
    pupitre: { fill: {}, stroke: {}, text: {} },
    folio: { fill: { '#1b2027': '#ffffff', '#4ccb7f': '#0a7d44', '#ff6b5e': '#c0392b' }, stroke: { '#4ccb7f': '#0a7d44', '#ff6b5e': '#c0392b', '#e0584c': '#c0392b' }, text: {} },
    atelier: { fill: { '#1b2027': '#d8d6cf', '#232a33': '#16181a' }, stroke: { '#2c333d': '#b3afa4', '#313a46': '#c2beb3', '#222932': '#c8c5bb' }, text: { '#e6e9ed': '#f2b705' } },
  };
  function folioColor(c, role) {
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) return c;
    const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    let h = 0;
    if (d) { h = (mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; if (h < 0) h += 360; }
    const hsl = (hh, ss, ll) => 'hsl(' + Math.round(hh) + ',' + Math.round(ss * 100) + '%,' + Math.round(ll * 100) + '%)';
    if (s < 0.35) { // gris et gris bleutés : la feuille s'inverse (le sombre devient papier, le clair devient encre)
      if (role === 'text') return l > 0.5 ? '#14263a' : '#ffffff';
      if (role === 'stroke') return l < 0.1 || l > 0.5 ? '#14263a' : hsl(210, 0.22, Math.max(0.3, Math.min(0.8, 0.95 - 1.5 * l)));
      return hsl(210, 0.16, 1 - 0.4 * l);
    }
    // Couleurs franches : même teinte, assez foncée pour se lire sur du blanc
    return role === 'fill' ? hsl(h, Math.min(s, 0.75), Math.min(l, 0.6)) : hsl(h, Math.min(s, 0.8), Math.min(l, 0.4));
  }
  const palCache = new Map();
  function palette(c, role) {
    if (theme === 'pupitre' || typeof c !== 'string') return c;
    const k = role + c;
    let v = palCache.get(k);
    if (v === undefined) {
      const lc = c.toLowerCase();
      v = PAL_EXACT[theme][role][lc] || (role === 'text' && PAL_EXACT[theme].fill[lc]) || (theme === 'folio' ? folioColor(lc, role) : c);
      palCache.set(k, v);
    }
    return v;
  }
  // Contexte de dessin « à thème » : il traduit les couleurs qu'on lui donne (remplissage, trait, et texte au moment d'écrire).
  function themed(ctx) {
    const fns = new Map(), raw = { fillStyle: '#000000', strokeStyle: '#000000' }, stack = [];
    return new Proxy(ctx, {
      get(t, k) {
        if (k === 'fillStyle' || k === 'strokeStyle') return raw[k];
        const v = t[k];
        if (typeof v !== 'function') return v;
        let f = fns.get(k);
        if (!f) {
          if (k === 'fillText') f = (...a) => { const keep = t.fillStyle; t.fillStyle = palette(raw.fillStyle, 'text'); t.fillText(...a); t.fillStyle = keep; };
          else if (k === 'save') f = () => { stack.push([raw.fillStyle, raw.strokeStyle]); t.save(); };
          else if (k === 'restore') f = () => { const s = stack.pop(); if (s) { raw.fillStyle = s[0]; raw.strokeStyle = s[1]; } t.restore(); };
          else f = v.bind(t);
          fns.set(k, f);
        }
        return f;
      },
      set(t, k, v) {
        if (k === 'fillStyle' || k === 'strokeStyle') { raw[k] = v; t[k] = palette(v, k === 'fillStyle' ? 'fill' : 'stroke'); } else t[k] = v;
        return true;
      },
    });
  }
  // Cartouche du thème Folio : ce que l'on sait de la scène, comme au bas d'un plan
  function cartouche() {
    $('ctSol').textContent = fnum(scene.w) + ' × ' + fnum(scene.h) + ' m';
    $('ctN').textContent = String(scene.parts.filter((p) => POSED(p)).length);
    $('ctVer').textContent = VERSION; $('ctMaj').textContent = BUILD;
  }
  function setTheme(t) {
    theme = okTheme(t);
    store.set(K_THEME, theme); document.documentElement.dataset.theme = theme; palCache.clear();
    $('themeSel').value = theme;
    const mc = document.querySelector('meta[name=theme-color]');
    if (mc) mc.setAttribute('content', theme === 'folio' ? '#f5f6f4' : theme === 'atelier' ? '#16181a' : '#1c2024');
    if (started) { cartouche(); layout(); } // la bordure de l'usine change de largeur selon le thème
  }
  THEMES.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; $('themeSel').appendChild(o); });
  $('themeSel').value = theme;
  $('themeSel').addEventListener('change', () => setTheme($('themeSel').value));
  // Thème changé dans une autre fenêtre du site (programmation détachée) : celle-ci suit
  window.addEventListener('storage', (e) => { if (e.key === K_THEME && okTheme(e.newValue) === e.newValue && e.newValue !== theme) setTheme(e.newValue); });
  // ---------- Genres de capteurs, en données ----------
  // Les capteurs tout ou rien du moteur (cellule « opt », inductif « ind ») acceptent des réglages en données :
  // portee=… (cm, visée en travers de la bande, depuis son bord), metal / carton, rouge / vert / bleu, et modele=… (le nom du
  // genre ci-dessous, que le moteur garde sans s'en servir). Ajouter un genre de capteur = ajouter une entrée ici :
  // pas besoin de recompiler le moteur.
  //   base : genre du moteur (opt ou ind) ; portee : portée par défaut en cm (absente = faisceau en travers) ;
  //   mat : 'metal' ou 'carton' imposé ; col : 'rouge', 'vert' ou 'bleu' imposé ; vue : dessin (travers, visee, inductif) ;
  //   nom, court (dans les choix), couleur (catalogue), pref (début du nom), aide (fiche).
  const SENS_TYPES = {
    diffus: { base: 'opt', portee: 60, vue: 'visee', nom: 'Détection directe', court: 'Détection directe', couleur: '#3fc1b0', pref: 'S',
      aide: 'Cellule sans réflecteur, fixée au bord de la bande : elle vise en travers et passe à 1 quand une caisse passe devant elle, à moins de sa portée. 60 cm couvrent toute la largeur de la bande ; avec une portée courte, elle ne voit que les caisses assez larges.' },
  };
  const SENS_BASE_TXT = { opt: 'optique', ind: 'inductif' };
  // Genre du moteur d'un capteur (opt, ind, las, bal, code, col)
  const sensBase = (k) => (SENS_TYPES[k] ? SENS_TYPES[k].base : k);
  // Capteur tout ou rien (cellule, inductif, et tous les genres en données)
  const sensTor = (k) => sensBase(k) === 'opt' || sensBase(k) === 'ind';
  // Dessin : travers (cellule et réflecteur), inductif, visee (détection directe : en travers, depuis le bord, sur sa portée)
  const sensLook = (p) => (p.reach ? 'visee' : SENS_TYPES[p.kind] ? SENS_TYPES[p.kind].vue : sensBase(p.kind) === 'ind' ? 'inductif' : 'travers');
  // Lecture des options d'une ligne « sens » (après le genre et le nom). Tout ce qui n'est pas reconnu est ignoré ici :
  // le moteur, lui, refuse la ligne entière et l'explique.
  function sensReadOpts(p, base, r) {
    p.reach = 0; p.mat = ''; p.col = '';
    let model = '';
    for (const w of r) {
      if (/^portee=\d{1,3}$/.test(w)) { const n = parseInt(w.slice(7), 10); if (n >= 10 && n <= 500) p.reach = n; }
      else if (w === 'metal' || w === 'carton') p.mat = w;
      else if (w === 'rouge' || w === 'vert' || w === 'bleu') p.col = w;
      else if (/^modele=[a-z0-9_]{1,16}$/.test(w)) model = w.slice(7);
    }
    const ty = SENS_TYPES[model];
    p.kind = ty && ty.base === base ? model : base;
    // Réglages imposés par le genre : la ligne fait foi s'ils y sont, sinon ceux du genre
    if (ty && p.kind === model) { if (!p.reach && ty.portee) p.reach = ty.portee; }
  }
  // Écriture des options d'un capteur, dans l'ordre accepté par le moteur
  function sensWriteOpts(p) {
    if (!sensTor(p.kind)) return '';
    const ty = SENS_TYPES[p.kind];
    let s = '';
    if (p.reach) s += ' portee=' + Math.max(10, Math.min(500, Math.round(p.reach)));
    const mat = (ty && ty.mat) || p.mat;
    if (mat && sensBase(p.kind) === 'opt') s += ' ' + mat;
    const col = (ty && ty.col) || p.col;
    if (col) s += ' ' + col;
    if (ty) s += ' modele=' + p.kind;
    return s;
  }
  // Nom affiché d'un capteur
  function sensName(p) {
    const k = p.kind, ty = SENS_TYPES[k];
    let s = ty ? ty.nom : k === 'bal' ? 'Balance' : k === 'col' ? 'Capteur de couleur' : k === 'code' ? 'Lecteur de code' : k === 'las' ? 'Capteur laser' : 'Capteur ' + (SENS_BASE_TXT[k] || 'optique');
    if (sensTor(k)) {
      if (p.mat && sensBase(k) === 'opt') s += p.mat === 'metal' ? ', métal seulement' : ', carton seulement';
      if (p.col) s += ', ' + p.col + ' seulement';
    }
    return s;
  }
  // ---------- Modèles ----------
  const files = {};
  async function grab(path) {
    try { const r = await fetch(path + Q); if (r.ok) files[path] = (await r.text()).slice(0, 16000); } catch (e) { /* indisponible */ }
  }
  await Promise.all([].concat(
    ['tri', 'metal', 'variateur', 'hauteur', 'citerne', 'machines', 'securite', 'modes', 'vide'].map((n) => grab('modeles/' + n + '.scene.txt')),
    ['tri', 'simple', 'compteur', 'metal', 'variateur', 'hauteur', 'citerne', 'machines', 'securite', 'modes', 'vide'].map((n) => grab('exemples/' + n + '.txt')),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => grab('exercices/' + n + '.txt')),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => grab('lecons/' + n + '.txt'))));
  const sceneFile = (n) => files['modeles/' + n + '.scene.txt'] || 'learnio-scene 1\ngrid 12 8\n';
  const progFile = (n) => files['exemples/' + n + '.txt'] || '// Écrivez votre programme ici.\n';

  // ---------- Modèle de la scène (format 2 : placement libre) ----------
  // Chaque pièce posée : x, y = centre en mètres (y vers le sud), z = hauteur en mètres, a = angle en degrés (0 est, 90 sud).
  // Convoyeur droit : len (longueur) ; courbe : x, y = point d'entrée, a = direction d'entrée, r = rayon, sw = angle (+ à droite).
  // Les anciennes scènes (format 1, en cases) sont traduites par le cœur à l'ouverture.
  const LEVEL_M = 0.72; // un étage
  const DV = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] }; // repère d'une pièce dessinée « vers l'est »
  let scene = { w: 12, h: 8, parts: [] }; // et hmi : l'écran opérateur (voir 04-ecran-operateur.js)
  let IO = [];           // entrées/sorties données par le cœur
  const DECOS = ['barriere', 'rayonnage', 'armoire', 'cone', 'marquage'];
  const BELTS = new Set(['conv', 'courbe']);
  const POSED = (p) => !!p && p.x != null;
  let runIo = {}; // par nom de moteur : { i : entrée/sortie qui donne sa vitesse, drive : vrai si c'est un variateur }
  let phase = {};
  const R2D = 180 / Math.PI, D2R = Math.PI / 180;
  const wrapDeg = (a) => { let v = ((a % 360) + 360) % 360; if (v > 180) v -= 360; return Math.abs(v) < 1e-6 ? 0 : v; };
  // Nombre court pour le texte de la scène : au millimètre, sans zéros inutiles.
  const fnum = (v) => { const r = Math.round((Number(v) || 0) * 1000) / 1000; return String(Object.is(r, -0) ? 0 : r); };
  const pose = (p) => fnum(p.x) + ' ' + fnum(p.y) + ' ' + fnum(p.z || 0) + ' ' + fnum(wrapDeg(p.a || 0));

  // Caisses sur mesure : longueur, largeur, hauteur en cm, chacune [min, max] (égaux : cote fixe). Mêmes limites que le cœur.
  const DIM_LIM = [[20, 80], [20, 55], [15, 60]], DIM_DEF = [[50, 50], [40, 40], [40, 40]];
  const dimsText = (d) => (d || DIM_DEF).map(([a, b]) => (a === b ? String(a) : a + '-' + b)).join('x');
  function dimsRead(t) {
    const q = String(t || '').split('x').map((v) => v.split('-').map((n) => parseInt(n, 10)));
    return DIM_DEF.map((df, k) => { const [a, b = a] = q[k] || [], [lo, hi] = DIM_LIM[k]; return a >= lo && b <= hi && a <= b ? [a, b] : df.slice(); });
  }
  function toText(sc) {
    const L = ['learnio-scene 5', 'sol ' + fnum(sc.w) + ' ' + fnum(sc.h)];
    for (const p of sc.parts) {
      const at = POSED(p) ? p.t + ' ' + pose(p) : '';
      if (p.t === 'conv') L.push(at + ' ' + p.name + ' long ' + fnum(p.len || 1) + (p.rol ? ' rouleaux' : ''));
      else if (p.t === 'courbe') L.push(at + ' ' + p.name + ' rayon ' + fnum(p.r || 1) + ' angle ' + fnum(p.sw || 90));
      else if (p.t === 'src') L.push(at + ' ' + p.kind + (p.size && p.size !== 'moyen' ? ' ' + p.size + (p.size === 'mesure' ? ' ' + dimsText(p.dims) : '') : '') + (p.every && p.every !== 1000 ? ' cadence ' + p.every : '') + (p.rand ? ' hasard ' + p.rand : '') + (p.max ? ' max ' + p.max : '') + (p.name ? ' nom ' + p.name : '') + (p.colors ? ' couleurs' : ''));
      else if (p.t === 'lift' || p.t === 'turn') L.push(at + ' ' + p.name + (p.t === 'lift' && p.floors > 2 ? ' etages ' + p.floors : ''));
      else if (p.t === 'door') L.push(at + ' ' + p.name + (p.kind === 'verrou' || p.kind === 'immat' ? ' ' + p.kind : '')); // verrou : sortie NOM_DEV ; immat : barrière immatérielle
      else if (p.t === 'light' || p.t === 'pal' || p.t === 'push' || p.t === 'stop') L.push(at + ' ' + p.name);
      else if (p.t === 'deco') L.push(at + ' ' + p.kind);
      else if (p.t === 'div') L.push(at + ' ' + p.name + ' ' + (p.side === 'gauche' ? 'gauche' : 'droite'));
      else if (p.t === 'bin') L.push(at);
      else if (p.t === 'sens') L.push(at + ' ' + sensBase(p.kind) + ' ' + p.name + (p.nf && sensTor(p.kind) ? ' nf' : '') + (p.lvl && p.lvl !== 'bas' && sensTor(p.kind) ? ' ' + p.lvl : '') + sensWriteOpts(p));
      else if (p.t === 'vfd') L.push(at + ' ' + p.name + ' ' + (p.ramp || 2000));
      else if (p.t === 'tank') L.push(at + ' ' + p.name + (p.prop ? ' prop' : '') + (p.pump ? ' pompe' : '') + (p.conso ? ' conso' : ''));
      else if (p.t === 'aru' || p.t === 'pot' || p.t === 'disp') L.push(p.t + ' ' + p.name);
      else L.push(p.t + ' ' + p.color + ' ' + p.name);
    }
    L.push(...hmiText(sc.hmi)); // écran opérateur et alarmes
    return L.join('\n') + '\n';
  }
  // Une scène d'un ancien format (1 : cases ; 2 et 3 : caisses toutes de 84 cm ; 4 : cadence comptée une fois la place libre)
  // est traduite au format 5 par le cœur. Renvoie [ok, texte ou message].
  function upgradeScene(text) {
    const first = String(text || '').split('\n').map((l) => l.trim()).find((l) => l && l[0] !== '#') || '';
    if (!/^learnio-scene\s+[1234]$/.test(first)) return [true, text];
    return send(X.scene_v2, text);
  }
  // Lit un texte au format 5 déjà vérifié par le cœur.
  function fromText(text) {
    const sc = { w: 12, h: 8, parts: [], hmi: hmiEmpty() };
    const n = (s) => parseInt(s, 10) || 0, f = (s) => { const v = parseFloat(s); return Number.isFinite(v) ? v : 0; };
    const U = (s) => String(s || '').toUpperCase();
    for (const line of text.split('\n')) {
      const t = line.trim().split(/\s+/);
      if (!t[0] || t[0][0] === '#' || t[0] === 'learnio-scene') continue;
      if (t[0] === 'sol') { sc.w = f(t[1]); sc.h = f(t[2]); continue; }
      if (t[0] === 'ecran' || t[0] === 'alarme') { hmiLine(sc, t); continue; }
      if (t[0] === 'btn' || t[0] === 'lamp') { sc.parts.push({ t: t[0], color: t[1], name: U(t[2]) }); continue; }
      if (t[0] === 'pot' || t[0] === 'disp' || t[0] === 'aru') { sc.parts.push({ t: t[0], name: U(t[1]) }); continue; }
      const p = { t: t[0], x: f(t[1]), y: f(t[2]), z: f(t[3]), a: wrapDeg(f(t[4])) }, o = t.slice(5);
      if (p.t === 'conv') { p.name = U(o[0]); p.len = f(o[2]) || 1; p.rol = o.indexOf('rouleaux') >= 0; }
      else if (p.t === 'courbe') { p.name = U(o[0]); p.r = f(o[2]) || 1; p.sw = f(o[4]) || 90; }
      else if (p.t === 'src') {
        Object.assign(p, { kind: o[0], size: 'moyen', every: 1000, rand: 0, max: 0 });
        let i = 1;
        if (['petit', 'moyen', 'grand', 'varie'].indexOf(o[1]) >= 0) { p.size = o[1]; i = 2; }
        else if (o[1] === 'mesure') { p.size = 'mesure'; p.dims = dimsRead(o[2]); i = 3; }
        for (; i < o.length; i += 2) {
          const k = o[i], v = o[i + 1];
          if (k === 'couleurs') { p.colors = true; i--; continue; }
          if (k === 'cadence') p.every = n(v) || 1000; else if (k === 'hasard') p.rand = n(v); else if (k === 'max') p.max = n(v); else if (k === 'nom' && v && !p.name) p.name = U(v);
        }
      } else if (p.t === 'lift' || p.t === 'turn') { p.name = U(o[0]); if (p.t === 'lift') p.floors = o[1] === 'etages' ? Math.max(2, Math.min(4, n(o[2]))) : 2; }
      else if (p.t === 'door') { p.name = U(o[0]); p.kind = o[1] === 'verrou' || o[1] === 'immat' ? o[1] : ''; }
      else if (p.t === 'light' || p.t === 'pal' || p.t === 'push' || p.t === 'stop') p.name = U(o[0]);
      else if (p.t === 'deco') p.kind = DECOS.indexOf(o[0]) >= 0 ? o[0] : 'cone';
      else if (p.t === 'div') { p.name = U(o[0]); p.side = o[1] === 'gauche' ? 'gauche' : 'droite'; }
      else if (p.t === 'sens') { p.name = U(o[1]); const r = o.slice(2); sensReadOpts(p, o[0], r); p.nf = r.indexOf('nf') >= 0; p.lvl = r.indexOf('haut') >= 0 ? 'haut' : r.indexOf('milieu') >= 0 ? 'milieu' : 'bas'; }
      else if (p.t === 'vfd') { p.name = U(o[0]); p.ramp = n(o[1]) || 2000; }
      else if (p.t === 'tank') { p.name = U(o[0]); p.prop = o.indexOf('prop') >= 0; p.pump = o.indexOf('pompe') >= 0; p.conso = o.indexOf('conso') >= 0; }
      else if (p.t !== 'bin') continue;
      sc.parts.push(p);
    }
    return sc;
  }

  // ---------- Géométrie (pour l'affichage et la main ; le cœur décide de ce qui est permis) ----------
  // Point (x, y) dans le repère d'une pièce : [le long, sur le côté (+ à droite)].
  function localOf(p, x, y) { const c = Math.cos((p.a || 0) * D2R), s = Math.sin((p.a || 0) * D2R), dx = x - p.x, dy = y - p.y; return [dx * c + dy * s, -dx * s + dy * c]; }
  function worldOf(p, a, l) { const c = Math.cos((p.a || 0) * D2R), s = Math.sin((p.a || 0) * D2R); return [p.x + a * c - l * s, p.y + a * s + l * c]; }
  // Courbe : centre, rayon, angle de départ (vu du centre) et balayage, en radians.
  function curveGeo(p) {
    const a = (p.a || 0) * D2R, sw = (p.sw || 90) * D2R, sg = sw >= 0 ? 1 : -1, r = p.r || 1;
    const cx = p.x - sg * r * Math.sin(a), cy = p.y + sg * r * Math.cos(a);
    return { cx, cy, r, sw, sg, phi0: a - sg * Math.PI / 2 };
  }
  // Point de la courbe à la fraction t (0 entrée, 1 sortie), décalé de l vers l'extérieur du virage.
  function curvePt2(g, t, l) { const ph = g.phi0 + t * g.sw, rr = g.r + (l || 0); return [g.cx + rr * Math.cos(ph), g.cy + rr * Math.sin(ph)]; }
  // Fraction t et décalage d'un point sur la courbe, ou null s'il est en dehors.
  function onCurve(p, x, y) {
    const g = curveGeo(p), d = Math.hypot(x - g.cx, y - g.cy);
    if (Math.abs(d - g.r) > 0.5) return null;
    let da = Math.atan2(y - g.cy, x - g.cx) - g.phi0;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    if (g.sg < 0) da = -da;
    if (da < -0.02 && Math.abs(g.sw) < 2 * Math.PI - 0.1) { if (da + 2 * Math.PI <= Math.abs(g.sw)) da += 2 * Math.PI; else return null; }
    const t = da / Math.abs(g.sw);
    return t < -0.01 || t > 1.01 ? null : { t: Math.max(0, Math.min(1, t)), l: d - g.r };
  }
  const OVER = new Set(['sens', 'stop', 'vfd', 'div']); // pièces posées sur un convoyeur
  const isMark = (p) => !!p && p.t === 'deco' && p.kind === 'marquage'; // marquage au sol : peut passer sous une pièce
  // La pièce couvre-t-elle le point (x, y) ?
  function covers(p, x, y) {
    if (!POSED(p)) return false;
    if (p.t === 'courbe') return !!onCurve(p, x, y);
    const [a, l] = localOf(p, x, y);
    if (p.t === 'conv') return Math.abs(a) <= (p.len || 1) / 2 && Math.abs(l) <= 0.5;
    if (OVER.has(p.t)) return Math.abs(a) <= 0.3 && Math.abs(l) <= 0.5;
    return Math.abs(a) <= 0.5 && Math.abs(l) <= 0.5;
  }
  // Pièces sous le point, de la plus visible à la moins visible : capteurs et butées, puis le plus haut, puis le marquage.
  function hitsAt(x, y) {
    const rank = (p) => (OVER.has(p.t) ? 3 : isMark(p) ? 0 : 1);
    return scene.parts.map((p, i) => i).filter((i) => covers(scene.parts[i], x, y))
      .sort((i, j) => rank(scene.parts[j]) - rank(scene.parts[i]) || (scene.parts[j].z || 0) - (scene.parts[i].z || 0));
  }
  // Bande sous le point : la pièce, le point ramené sur la ligne du milieu, la direction de la bande (degrés) et sa hauteur.
  function beltAt(x, y, alsoMach) {
    let best = null;
    scene.parts.forEach((p, i) => {
      if (!POSED(p)) return;
      if (p.t === 'conv' && covers(p, x, y)) { const [a] = localOf(p, x, y), w = worldOf(p, a, 0); if (!best || (p.z || 0) > best.z) best = { i, p, x: w[0], y: w[1], ang: p.a || 0, z: p.z || 0 }; }
      else if (p.t === 'courbe') { const o = onCurve(p, x, y); if (o) { const g = curveGeo(p), w = curvePt2(g, o.t, 0), ph = g.phi0 + o.t * g.sw; if (!best || (p.z || 0) > best.z) best = { i, p, x: w[0], y: w[1], ang: wrapDeg(ph * R2D + g.sg * 90), z: p.z || 0, curve: true }; } }
      else if (alsoMach && (p.t === 'lift' || p.t === 'turn') && covers(p, x, y)) { if (!best || (p.z || 0) >= best.z) best = { i, p, x: p.x, y: p.y, ang: p.a || 0, z: p.z || 0, mach: true }; }
    });
    return best;
  }
  // Bouts de bande (pour continuer une ligne) : position, direction de sortie, hauteur et moteur.
  function beltEnds() {
    const out = [];
    scene.parts.forEach((p) => {
      if (p.t === 'conv') { const L = (p.len || 1) / 2, e = worldOf(p, L, 0), s = worldOf(p, -L, 0); out.push({ x: e[0], y: e[1], a: p.a || 0, z: p.z || 0, name: p.name, end: true }, { x: s[0], y: s[1], a: wrapDeg((p.a || 0) + 180), z: p.z || 0, name: p.name, end: false }); }
      else if (p.t === 'courbe') { const g = curveGeo(p), e = curvePt2(g, 1, 0); out.push({ x: e[0], y: e[1], a: wrapDeg((p.a || 0) + (p.sw || 90)), z: p.z || 0, name: p.name, end: true }, { x: p.x, y: p.y, a: wrapDeg((p.a || 0) + 180), z: p.z || 0, name: p.name, end: false }); }
    });
    return out;
  }
  function indexScene() {
    const parts = scene.parts;
    runIo = {};
    IO.forEach((d, i) => { if (d.kind === 'motor') runIo[d.name] = { i, drive: false }; });
    // Variateur : il entraîne le moteur de la bande sur laquelle il est posé
    IO.forEach((d, i) => {
      const v = parts[d.part];
      if (d.kind !== 'dvit' || !v || !POSED(v)) return;
      const b = beltAt(v.x, v.y);
      if (b && b.p.name) runIo[b.p.name] = { i, drive: true };
    });
    for (const k of Object.keys(phase)) if (!runIo[k]) delete phase[k];
    for (const k of Object.keys(runIo)) if (phase[k] == null) phase[k] = 0;
  }
  const ioIndex = (name) => IO.findIndex((d) => d.name === name);
  // Porte à verrou retenue par son verrou : le cœur donne un bit par porte à verrou, dans l'ordre de la scène (1 : déverrouillée).
  const doorLocked = (p, st) => {
    if (p.kind !== 'verrou') return false;
    const k = scene.parts.filter((q) => q.t === 'door' && q.kind === 'verrou').findIndex((q) => q.name === p.name);
    return k >= 0 && !(((st[14] || 0) >> k) & 1);
  };
  const doorWord = (p, open, st) => (p.kind === 'immat' ? (open ? 'franchie' : 'libre') : open ? 'ouverte' : doorLocked(p, st) ? 'verrouillée' : 'fermée');

  // ---------- Synchronisation avec le cœur ----------
  let mode = 'sim', wantRun = true, progOk = false, sel = -1;
  let exo = null; // exercice en cours : { x, hints, won }
  let lecon = null; // leçon du prof en cours (voir 26-prof.js) : { x, hints, res, verdict, sol, scene, miss }
  let loadedSrc = '', paused = false, speed = 1, fault = null, fFound = 0, fTotal = 0, fTries = 0;
  const src = $('src');
  function compile(announce) {
    const [ok, msg] = send(X.load, src.value);
    progOk = ok;
    const m = $('loadMsg');
    m.textContent = ok ? (announce ? msg : '') : msg;
    m.className = ok ? 'okmsg' : 'err';
    if (ok && started && announce) fallNote = ''; // un programme chargé à la main et accepté : le mot sur la chute du cœur a fait son temps
    if (ok) { store.set(K_PROG, src.value); if (started) store.set('learnio.atelier.brouillon.v1', ''); loadedSrc = src.value; if (DET) detPost({ t: 'prog', text: src.value }); else histPush(src.value); }
    if (!ok) X.set_run(0);
    else if (mode === 'sim' && wantRun) X.set_run(1);
    if (ok && started && announce) atHmiFollow(); // noms changés dans l'atelier : l'écran opérateur suit
    return [ok, msg];
  }
  // Envoie la scène au cœur. Renvoie null si tout va bien, sinon le message d'erreur.
  function sync() {
    const [ok, msg] = send(X.load_scene, toText(scene));
    if (!ok) return msg;
    X.io_dump();
    IO = out().trim().split('\n').filter(Boolean).map((l) => { const f = l.split('\t'); return { name: f[0], input: f[1] === 'I', kind: f[2], part: parseInt(f[3], 10), int: f[4] === 'W' }; });
    indexScene(); layout(); buildTables(); buildDesk(); buildHmi(); buildSrcPanel(); buildDeskList(); refreshInspector(); endFault('');
    // Le cœur oublie les objectifs à chaque changement de scène : on les lui redonne, ou l'exercice s'arrête.
    if (exo && !send(X.load_goals, exo.x.conds)[0]) quitExo("La scène a changé et ne correspond plus à l'exercice : il est arrêté.");
    wireKey = '';
    const text = toText(scene);
    $('sceneText').value = text; store.set(K_SCENE, text); cartouche();
    $('gridW').value = fnum(scene.w); $('gridH').value = fnum(scene.h);
    const [pok, pmsg] = compile(false);
    buildHmiEdit(); // après le programme : la liste des variables vient de lui
    if (mode === 'edit') edMsg(pok ? '' : 'Le programme ne correspond plus à la scène. ' + pmsg, !pok);
    return null;
  }
  function edMsg(text, bad) { const m = $('edMsg'); m.textContent = text || ''; m.className = 'msg' + (bad && text ? ' err' : ''); }
  // Applique une modification ; si le cœur la refuse, on revient en arrière.
  const undo = [], redo = [];
  let started = false;
  function undoBtns() { $('bUndo').disabled = !undo.length; $('bRedo').disabled = !redo.length; }
  // Une entrée d'historique : le texte de la scène, et pour un renommage le programme et les schémas d'avant.
  const snapAll = (sceneText) => ({ s: sceneText, p: src.value, l: JSON.stringify(lad), g: JSON.stringify(graf), w: JSON.stringify(watch) });
  function pushUndo(text) {
    const e = typeof text === 'string' ? { s: text } : text, top = undo[undo.length - 1];
    if (!top || top.s !== e.s || e.p != null) { undo.push(e); if (undo.length > 80) undo.shift(); }
    redo.length = 0; undoBtns();
  }
  let lastEditErr = '';
  function edit(fn) {
    const snap = JSON.stringify(scene), selSnap = sel, before = toText(scene);
    fn();
    const e = sync();
    lastEditErr = e || '';
    if (e) { scene = JSON.parse(snap); sel = selSnap; sync(); edMsg(String(e).replace(/^Scène, ligne \d+ : /, 'Impossible : ') + (/[.!]$/.test(e) ? '' : '.'), true); return false; }
    if (toText(scene) !== before) pushUndo(before);
    return true;
  }
  // ---------- Renommer : la scène, le programme, le ladder et le GRAFCET d'un seul coup ----------
  // Le texte du programme est renommé par le cœur (commentaires, durées et membres .Q laissés intacts).
  function renameInProgram(pairs, text) {
    const head = pairs.map(([a, b]) => a + ' ' + b).join('\n');
    return send(X.rename_vars, head + '\n\n' + text);
  }
  function renameSchemas(pairs) {
    // Les commentaires suivent le nouveau nom
    pairs.forEach(([o, n]) => { if (comments[o]) { comments[n] = comments[o]; delete comments[o]; } }); store.set(K_CMT, JSON.stringify(comments));
    const map = new Map(pairs), rn = (n) => { if (!n) return n; const k = n.indexOf('.'), base = k < 0 ? n : n.slice(0, k); return map.has(base) ? map.get(base) + (k < 0 ? '' : n.slice(k)) : n; };
    lad.rungs.forEach((g) => { g.br.forEach((b) => ladEach(b, (c) => { c.n = rn(c.n); })); g.coil.n = rn(g.coil.n); });
    graf.steps.forEach((st0) => {
      st0.acts = st0.acts.map(rn);
      st0.tr.forEach((t) => { if (t.c) { const [ok, out2] = renameInProgram(pairs, t.c); if (ok) t.c = out2; } });
    });
    saveLad(); saveGraf(); grafReset();
    atOnRename(pairs); // les réseaux LAD/FBD de l'atelier suivent aussi
  }
  // Signaux d'une pièce ; pour une bande, ceux de son moteur (partagé par toutes les bandes du même nom).
  const ioOfPart = (i) => { const p = scene.parts[i]; return p && BELTS.has(p.t) ? IO.filter((d) => d.name === p.name).map((d) => d.name) : IO.filter((d) => d.part === i).map((d) => d.name); };
  // Renomme la pièce n° i (et ses entrées/sorties dérivées : V1_RENTRE, VF1_CMD...) partout.
  function renamePart(i, raw, say) {
    const target = scene.parts[i], v = String(raw || '').trim().toUpperCase();
    if (!target || !v || v === target.name) return false;
    const before = ioOfPart(i), prog0 = src.value, snap = snapAll(toText(scene));
    const progWasOk = progOk;
    const old = target.name;
    // Une bande : toutes les bandes du même moteur changent de nom ensemble.
    if (!edit(() => { if (BELTS.has(target.t)) scene.parts.forEach((q) => { if (BELTS.has(q.t) && q.name === old) q.name = v; }); else target.name = v; })) { say(lastEditErr, true); return false; }
    undo.pop(); // remplacé par une entrée qui garde aussi le programme
    const after = ioOfPart(i), pairs = before.map((a, k) => [a, after[k]]).filter((pr) => pr[1] && pr[0] !== pr[1]);
    if (pairs.length) {
      const [ok, out2] = renameInProgram(pairs, prog0);
      if (!ok) { setScene(snap.s); src.value = prog0; compile(false); say(out2, true); undoBtns(); return false; }
      src.value = out2; renameSchemas(pairs);
      if (hmiRename(pairs)) sync(); // l'écran opérateur aussi
    }
    pushUndo(snap);
    const [pok] = compile(false);
    if (mode === 'sim' && pok && wantRun) X.set_run(1);
    say('Renommé en ' + v + (pairs.length > 1 ? ' (avec ' + pairs.slice(1).map((pr) => pr[1]).join(', ') + ')' : '') + (progWasOk || pok ? ', dans la scène et dans le programme.' : '.') + (pok ? '' : ' Le programme contient encore une erreur, sans lien avec ce renommage.'), !pok);
    wireKey = '';
    return true;
  }
  // Renomme une variable interne du programme (VAR ... END_VAR).
  function renameMem(old, raw, say) {
    const v = String(raw || '').trim().toUpperCase();
    if (!v || v === old) return;
    if (IO.some((d) => d.name === v)) { say('« ' + v + ' » est déjà le nom d\'une entrée ou d\'une sortie de la scène.', true); return; }
    const prog0 = src.value, snap = snapAll(toText(scene));
    const [ok, out2] = renameInProgram([[old, v]], prog0);
    if (!ok) { say(out2, true); return; }
    src.value = out2;
    const [pok, msg] = compile(false);
    if (!pok) { src.value = prog0; compile(false); say(msg, true); return; }
    renameSchemas([[old, v]]); if (hmiRename([[old, v]])) sync(); pushUndo(snap);
    if (mode === 'sim' && wantRun) X.set_run(1);
    say(old + ' renommée en ' + v + ' dans le programme.', false);
  }
  function freeName(prefix) {
    const used = new Set(IO.map((d) => d.name).concat(scene.parts.map((p) => p.name).filter(Boolean)));
    for (let n = 1; n < 500; n++) if (!used.has(prefix + n) && !used.has(prefix + n + '_RENTRE') && !used.has(prefix + n + '_CMD') && !used.has(prefix + n + '_VE') && !used.has(prefix + n + '_M') && !used.has(prefix + n + '_EVAC')) return prefix + n;
    return prefix + '999';
  }

  // ---------- Dessin ----------
  const cv = $('scene'), ctx = themed(cv.getContext('2d')); // couleurs traduites selon le thème (01-apparence.js)
  // Vue penchée : projection orthographique. On tourne autour de l'usine (cam.ang) et on l'incline (cam.tilt, angle au-dessus du sol).
  const SX = 34.6, TILT0 = Math.asin(20 / 34.6);
  let SY = 20, SZ = 40;
  const applyTilt = () => { SY = SX * Math.sin(cam.tilt); SZ = SX * Math.SQRT2 * Math.cos(cam.tilt); };
  // Les convoyeurs sont dessinés bas (demi-hauteur) pour ne pas cacher la case de derrière.
  const BH = 0.5;
  const zz = (z) => (z <= 1 ? z * BH : BH + (z - 1));
  // Caméra : zoom, déplacement (en pixels d'écran) et rotation de la vue par quarts de tour.
  const cam = { zoom: 1, px: 0, py: 0, ang: 0, tilt: TILT0, flat: false }; // flat : vue de dessus, à plat
  const U = 44; // taille d'une case en vue de dessus
  // Coordonnées de la grille -> coordonnées de la vue (tournée de cam.ang autour du centre de l'usine), et l'inverse.
  const RAD = () => Math.hypot(scene.w, scene.h) / 2;
  function V(x, y) {
    const c = Math.cos(cam.ang), s = Math.sin(cam.ang), dx = x - scene.w / 2, dy = y - scene.h / 2, r = RAD();
    return [dx * c - dy * s + r, dx * s + dy * c + r];
  }
  function invV(a, b) {
    const c = Math.cos(cam.ang), s = Math.sin(cam.ang), r = RAD(), u = a - r, v = b - r;
    return [u * c + v * s + scene.w / 2, -u * s + v * c + scene.h / 2];
  }
  const PV = (a, b, z) => (cam.flat ? [a * U, b * U] : [(a - b) * SX, (a + b) * SY - zz(z) * SZ]);
  let ZOFF = 0; // décalage de hauteur (pièces posées sur un convoyeur en hauteur)
  // Repère de la pièce en cours de dessin : chaque pièce est dessinée comme dans une case (0..1, centre 0,5) tournée vers l'est,
  // puis posée à sa place et à son angle. XF = null : coordonnées du sol, en mètres.
  let XF = null;
  const toW = (x, y) => { if (!XF) return [x, y]; const dx = x - 0.5, dy = y - 0.5; return [XF.x + XF.c * dx - XF.s * dy, XF.y + XF.s * dx + XF.c * dy]; };
  const P = (x, y, z) => { const w = toW(x, y), v = V(w[0], w[1]); return PV(v[0], v[1], z + ZOFF); };
  const UPZ = 1.2; // un étage
  const zd = (p) => ((p && p.z) || 0) / LEVEL_M * UPZ; // hauteur d'une pièce, en unités du dessin
  const dk = (x, y) => { const w = toW(x, y), v = V(w[0], w[1]); return v[0] + v[1]; }; // profondeur : plus c'est grand, plus c'est devant
  let BQ = []; // dessins à faire dans l'ordre de profondeur
  // Dessine la pièce p dans son repère : f reçoit une copie posée en (0, 0) vers l'est. Les dessins mis de côté gardent ce repère.
  function inPose(p, f, dz) {
    const sx = XF, sz = ZOFF, a = (p.a || 0) * D2R;
    XF = { x: p.x, y: p.y, c: Math.cos(a), s: Math.sin(a), ang: a }; ZOFF = zd(p) + (dz || 0);
    const xf = XF, zo = ZOFF, b0 = BQ.length;
    try { f(Object.assign({}, p, { x: 0, y: 0, d: 'E' })); } finally {
      for (let j = b0; j < BQ.length; j++) { const f0 = BQ[j].f; BQ[j].f = () => { const a2 = XF, b2 = ZOFF; XF = xf; ZOFF = zo; try { f0(); } finally { XF = a2; ZOFF = b2; } }; }
      XF = sx; ZOFF = sz;
    }
  }
  let view = { scale: 1, minX: 0, minY: 0, dpr: 1 };
  // Cadre de l'usine dans le dessin, pour la rotation et l'inclinaison actuelles.
  function bounds() {
    if (cam.flat) { // vue de dessus : le rectangle tourné, au plus juste
      const c = [[0, 0], [scene.w, 0], [0, scene.h], [scene.w, scene.h]].map((q) => P(q[0], q[1], 0));
      const xs = c.map((q) => q[0]), ys = c.map((q) => q[1]);
      return [Math.min(...xs) - 8, Math.max(...xs) + 8, Math.min(...ys) - 30, Math.max(...ys) + 8];
    }
    // Vue penchée : le cercle qui entoure l'usine, pour que le cadre ne change pas en tournant.
    const r = RAD(), e = r * Math.SQRT2;
    return [-e * SX - 8, e * SX + 8, (2 * r - e) * SY - zz(2.4) * SZ - 26, (2 * r + e) * SY + 14];
  }
  // Ajuste le dessin au cadre du canevas (sans changer sa taille) : appelé quand on tourne ou qu'on incline.
  function fitView() {
    const [x0, x1, y0, y1] = bounds(), cw = view.cssW || 1, ch = view.cssH || 1;
    const sc = Math.min(cw / (x1 - x0), ch / (y1 - y0));
    view.scale = sc; view.minX = x0 - (cw / sc - (x1 - x0)) / 2; view.minY = y0 - (ch / sc - (y1 - y0)) / 2;
  }
  function layout() {
    const t0 = cam.tilt; if (!cam.flat) { cam.tilt = TILT0; applyTilt(); } // taille du canevas : celle de l'inclinaison par défaut
    const [minX, maxX, minY, maxY] = bounds();
    if (!cam.flat) { cam.tilt = t0; applyTilt(); }
    const avail = Math.max(200, $('stageIn').clientWidth);
    let scale = avail / (maxX - minX);
    // En plein écran (mode Simulation), l'usine prend toute la hauteur laissée par les barres et le pupitre.
    const full = document.body.classList.contains('fs-scene') && !$('desk').hidden;
    const used = full ? document.querySelector('header').offsetHeight + document.querySelector('.story').offsetHeight + document.querySelector('.viewbar').offsetHeight + $('desk').offsetHeight + 8 : 0;
    const maxH = Math.max(260, full ? window.innerHeight - used : window.innerHeight * 0.62);
    if ((maxY - minY) * scale > maxH) scale = maxH / (maxY - minY);
    const cssW = Math.floor((maxX - minX) * scale), cssH = Math.floor((maxY - minY) * scale);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = cssW + 'px'; cv.style.height = 'auto';
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    view = { scale, minX, minY, dpr, cssW, cssH };
    fitView();
    clampCam();
    size3d();
    $('tools').style.maxHeight = Math.max(260, $('stageIn').offsetHeight) + 'px'; // la liste des composants suit la hauteur de l'usine
  }
  function path(a, proj, fill, stroke) {
    ctx.beginPath();
    for (let i = 0; i < a.length; i++) { const q = proj(a[i][0], a[i][1], a[i][2]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }
  const quad = (a, fill, stroke) => path(a, P, fill, stroke);    // points donnés dans la grille
  // Côtés d'un rectangle de la grille : [coin, coin, normale] ; un côté se voit si sa normale va vers nous.
  function sides(x0, y0, x1, y1) {
    return [[[x0, y1], [x1, y1], [0, 1]], [[x1, y0], [x1, y1], [1, 0]], [[x0, y0], [x1, y0], [0, -1]], [[x0, y0], [x0, y1], [-1, 0]]].map((sd) => {
      const A = cam.ang + (XF ? XF.ang : 0), c = Math.cos(A), s = Math.sin(A), na = sd[2][0] * c - sd[2][1] * s, nb = sd[2][0] * s + sd[2][1] * c;
      return { a: sd[0], b: sd[1], vis: na + nb > 1e-6, left: na - nb < 0 };
    });
  }
  // Pavé aligné sur la grille. c = [dessus, face de gauche, face de droite, contour du dessus]
  function box3(x0, y0, x1, y1, z0, z1, c) {
    if (!cam.flat) for (const sd of sides(x0, y0, x1, y1)) if (sd.vis) quad([[sd.a[0], sd.a[1], z0], [sd.b[0], sd.b[1], z0], [sd.b[0], sd.b[1], z1], [sd.a[0], sd.a[1], z1]], sd.left ? c[1] : c[2]);
    quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c[0], c[3]);
  }
  function seg(a, b, color, width) {
    const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke();
  }
  function chevron(cx, cy, z, d, color) {
    const q = [-d[1], d[0]];
    const tip = [cx + d[0] * 0.3, cy + d[1] * 0.3, z];
    seg([cx - d[0] * 0.3, cy - d[1] * 0.3, z], tip, color, 2.2);
    seg([cx + d[0] * 0.05 + q[0] * 0.18, cy + d[1] * 0.05 + q[1] * 0.18, z], tip, color, 2.2);
    seg([cx + d[0] * 0.05 - q[0] * 0.18, cy + d[1] * 0.05 - q[1] * 0.18, z], tip, color, 2.2);
  }
  // Citerne : cylindre (16 facettes) avec son liquide. v = { vin, vout, pump, alarm, hasPump } ou null pour l'aperçu.
  function drawTank(x, y, lvl, v, bad) {
    const cx = x + 0.5, cy = y + 0.5, r = 0.4, N = 16, zt = 2.2;
    const pt = (k, z, rr) => [cx + Math.cos(k / N * 2 * Math.PI) * (rr || r), cy + Math.sin(k / N * 2 * Math.PI) * (rr || r), z];
    const A = cam.ang + (XF ? XF.ang : 0), c = Math.cos(A), sn = Math.sin(A);
    const facing = (k) => { const a = (k + 0.5) / N * 2 * Math.PI, na = Math.cos(a) * c - Math.sin(a) * sn, nb = Math.cos(a) * sn + Math.sin(a) * c; return na + nb; };
    const ring = (z, rr) => Array.from({ length: N }, (_, k) => pt(k, z, rr));
    const shell = bad ? '#ff6b5e' : (v && v.alarm) ? '#ff6b5e' : '#9aa4b2';
    if (cam.flat) {
      quad(ring(zt), '#141a21', shell);
      ctx.globalAlpha = 0.25 + 0.65 * Math.max(0, Math.min(1, lvl)); quad(ring(zt, r * 0.85), '#3f8fe0'); ctx.globalAlpha = 1;
    } else {
      quad(ring(0), '#10161d');
      for (let k = 0; k < N; k++) if (facing(k) <= 0) quad([pt(k, 0), pt(k + 1, 0), pt(k + 1, zt), pt(k, zt)], '#1c2530'); // paroi du fond, vue de l'intérieur
      const zl = 0.05 + Math.max(0, Math.min(1, lvl)) * (zt - 0.1);
      if (lvl > 0.005) {
        for (let k = 0; k < N; k++) { const f = facing(k); if (f > 0) quad([pt(k, 0.05, r * 0.96), pt(k + 1, 0.05, r * 0.96), pt(k + 1, zl, r * 0.96), pt(k, zl, r * 0.96)], f > 0.7 ? '#2f7fd0' : '#2a6db3'); }
        quad(ring(zl, r * 0.96), '#5aa9ff');
      }
      ctx.globalAlpha = 0.28;
      for (let k = 0; k < N; k++) if (facing(k) > 0) quad([pt(k, 0), pt(k + 1, 0), pt(k + 1, zt), pt(k, zt)], '#9aa4b2');
      ctx.globalAlpha = 1;
      path(ring(zt), P, null, shell); path(ring(0), P, null, shell);
      // Graduations 10 % et 90 % (les deux sondes)
      for (const f of [0.1, 0.9]) { const z = 0.05 + f * (zt - 0.1); seg(pt(N * 0.125, z, r * 1.02), pt(N * 0.125, z, r * 1.15), '#f2b53a', 2); }
    }
    if (!v) return;
    // Vanne d'entrée (en haut, côté ouest) et vanne de sortie (en bas, côté est) : vertes quand elles laissent passer.
    const valve = (px, py, z, open) => box3(px - 0.09, py - 0.09, px + 0.09, py + 0.09, z - 0.09, z + 0.09, open > 0.01 ? ['#4ccb7f', '#2f9c5e', '#237a48'] : ['#7d8793', '#5f6873', '#4c545e']);
    seg([cx - 0.75, cy, zt + 0.15], [cx - 0.2, cy, zt + 0.15], '#c3cad4', 4);
    valve(cx - 0.55, cy, zt + 0.15, v.vin);
    if (v.vin > 0.01 && !cam.flat) { ctx.globalAlpha = 0.6; seg([cx - 0.2, cy, zt + 0.1], [cx - 0.2, cy, 0.1 + lvl * 2], '#5aa9ff', 2 + 3 * v.vin); ctx.globalAlpha = 1; }
    seg([cx + r, cy, 0.25], [cx + 0.85, cy, 0.25], '#c3cad4', 4);
    valve(cx + 0.62, cy, 0.25, v.vout);
    if (v.hasPump) box3(cx + 0.66, cy - 0.32, cx + 0.92, cy - 0.12, 0, 0.36, v.pump ? ['#4ccb7f', '#2f9c5e', '#237a48'] : ['#66727f', '#4a5564', '#3d4754']);
  }
  // Colonne lumineuse : v = { r, o, g, s } (allumés) ou null pour l'aperçu.
  function drawLight(x, y, v, bad) {
    const cx = x + 0.5, cy = y + 0.5, e = 0.09;
    box3(cx - 0.18, cy - 0.18, cx + 0.18, cy + 0.18, 0, 0.12, bad ? ['#ff6b5e', '#c0443a', '#99352d'] : ['#3d4754', '#2f3742', '#262d36']);
    seg([cx, cy, 0.1], [cx, cy, 1.5], bad ? '#ff6b5e' : '#9aa4b2', 3);
    const segs = [['g', 1.5, ['#4ccb7f', '#2f9c5e', '#237a48'], ['#24412f', '#1c3324', '#16281d']], ['o', 1.8, ['#f2a23a', '#c27e22', '#9c651a'], ['#4a3a20', '#3a2e19', '#2e2414']], ['r', 2.1, ['#ff6b5e', '#c0443a', '#99352d'], ['#4a2522', '#3a1d1a', '#2e1715']]];
    for (const [k, z, on, off] of segs) box3(cx - e, cy - e, cx + e, cy + e, z, z + 0.28, (v ? v[k] : true) ? on : off);
    box3(cx - e, cy - e, cx + e, cy + e, 2.4, 2.55, v && v.s ? ['#e6e9ed', '#aab4c0', '#8f9aa7'] : ['#2b3138', '#22272d', '#1b1f24']); // sonnerie
  }
  // Décor : barrière, rayonnage, armoire, cône. Le marquage au sol est dessiné avec le sol (drawMark).
  function drawDeco(p, bad) {
    const x = p.x, y = p.y, cx = x + 0.5, cy = y + 0.5, d = DV[p.d] || DV.E, q = [-d[1], d[0]];
    const tint = (c) => (bad ? ['#ff6b5e', '#c0443a', '#99352d', '#ff8b80'] : c);
    const k = p.kind;
    if (k === 'barriere') { // le long du bord de la case, du côté de la direction
      const ex = cx + d[0] * 0.45, ey = cy + d[1] * 0.45, A = [ex - q[0] * 0.5, ey - q[1] * 0.5], B = [ex + q[0] * 0.5, ey + q[1] * 0.5];
      for (const t of [0, 0.5, 1]) { const px = A[0] + (B[0] - A[0]) * t, py = A[1] + (B[1] - A[1]) * t; seg([px, py, 0], [px, py, 1.15], bad ? '#ff6b5e' : '#3d4754', 3); }
      for (const z of [0.55, 1.1]) seg([A[0], A[1], z], [B[0], B[1], z], bad ? '#ff6b5e' : '#f2c200', 3);
    } else if (k === 'rayonnage') { // étagères le long du côté opposé à la direction
      const bx = cx - d[0] * 0.2, by = cy - d[1] * 0.2, hx = Math.abs(q[0]) * 0.46 + Math.abs(d[0]) * 0.25, hy = Math.abs(q[1]) * 0.46 + Math.abs(d[1]) * 0.25;
      for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) seg([bx + sa * hx, by + sb * hy, 0], [bx + sa * hx, by + sb * hy, 2.6], bad ? '#ff6b5e' : '#3f7fc4', 3);
      for (const z of [0.25, 1.2, 1.9, 2.55]) {
        quad([[bx - hx, by - hy, z], [bx + hx, by - hy, z], [bx + hx, by + hy, z], [bx - hx, by + hy, z]], bad ? 'rgba(255,107,94,.3)' : '#8a6634', bad ? '#ff6b5e' : '#f2a23a');
        if (z < 2.5) box3(bx - hx * 0.5, by - hy * 0.5, bx + hx * 0.2, by + hy * 0.2, z, z + 0.4, tint(C_BOX[0]));
      }
    } else if (k === 'armoire') {
      const bx = cx - d[0] * 0.25, by = cy - d[1] * 0.25, hx = Math.abs(q[0]) * 0.35 + Math.abs(d[0]) * 0.18, hy = Math.abs(q[1]) * 0.35 + Math.abs(d[1]) * 0.18;
      box3(bx - hx, by - hy, bx + hx, by + hy, 0, 2.0, tint(['#b9c2cc', '#8f9aa7', '#7d8793', '#5f6873']));
      const fx = bx + d[0] * (Math.abs(d[0]) * 0.18 + Math.abs(d[1]) * 0.18) + d[0] * 0.01, fy = by + d[1] * 0.19;
      seg([fx + q[0] * 0.2, fy + q[1] * 0.2, 1.0], [fx + q[0] * 0.2, fy + q[1] * 0.2, 1.3], '#2b3138', 3); // poignée
    } else { // cône de signalisation
      box3(cx - 0.16, cy - 0.16, cx + 0.16, cy + 0.16, 0, 0.05, tint(['#2b3138', '#22272d', '#1b1f24']));
      seg([cx, cy, 0.05], [cx, cy, 0.85], bad ? '#ff6b5e' : '#ff7a1a', 9);
      seg([cx, cy, 0.45], [cx, cy, 0.58], '#e6e9ed', 9);
    }
  }
  // Marquage au sol : bandes jaunes en biais, dans le sens de la direction.
  function drawMark(p) {
    const x = p.x, y = p.y, flip = p.d === 'S' || p.d === 'N';
    quad([[x + 0.03, y + 0.03, 0], [x + 0.97, y + 0.03, 0], [x + 0.97, y + 0.97, 0], [x + 0.03, y + 0.97, 0]], '#2a2716', '#f2c200');
    for (let t = 0.3; t < 2; t += 0.35) {
      const a0 = Math.max(0, t - 1), a1 = Math.min(1, t);
      const A = [a0, t - a0], B = [a1, t - a1];
      const m = (u) => [x + 0.06 + 0.88 * (flip ? 1 - u[0] : u[0]), y + 0.06 + 0.88 * u[1], 0]; // à l'intérieur du cadre
      seg(m(A), m(B), '#f2c200', 3);
    }
  }
  // Couleurs lues par le capteur : 1 rouge, 2 vert, 3 bleu, 4 sans couleur
  const COLS = [null, '#d64541', '#3fae5a', '#3f7fd6', '#c9a46a'], COL_TXT = ['', 'rouge', 'vert', 'bleu', 'sans couleur'];
  const C_PAINT = [['#d64541', '#a8322f', '#8a2826', '#8a2826'], ['#3fae5a', '#2f8545', '#246a37', '#246a37'], ['#3f7fd6', '#2f62a8', '#254f88', '#254f88']];
  // Aiguillage : bras le long du bord opposé (repos) ou en biais vers le côté de sortie (pivoté).
  function drawDiv(x, y, hd, side, on, bad) {
    const d = DV[hd] || DV.E, s = side === 'gauche' ? -1 : 1, q = [-d[1] * s, d[0] * s];
    const px = x + 0.5 - d[0] * 0.42 - q[0] * 0.42, py = y + 0.5 - d[1] * 0.42 - q[1] * 0.42;
    const tip = on ? [px + (d[0] + q[0]) * 0.55, py + (d[1] + q[1]) * 0.55] : [px + d[0] * 0.8, py + d[1] * 0.8];
    box3(px - 0.08, py - 0.08, px + 0.08, py + 0.08, 1, 1.3, bad ? ['#ff6b5e', '#c0443a', '#99352d'] : ['#5f6873', '#4c545e', '#3d4754']);
    seg([px, py, 1.15], [tip[0], tip[1], 1.15], bad ? '#ff6b5e' : on ? '#4ccb7f' : '#f2b53a', 6);
  }
  // Porte de sécurité, sur le bord de la case du côté de sa direction : fermée dans l'alignement, ouverte d'un quart de tour.
  // Barrière immatérielle : deux colonnes et leurs faisceaux, sans battant. Porte à verrou : un boîtier sur le montant, rouge tant qu'il retient la porte.
  function drawDoor(p, open, bad, locked) {
    const d = DV[p.d] || DV.E, q = [-d[1], d[0]], ex = p.x + 0.5 + d[0] * 0.45, ey = p.y + 0.5 + d[1] * 0.45;
    const A = [ex - q[0] * 0.5, ey - q[1] * 0.5], B = [ex + q[0] * 0.5, ey + q[1] * 0.5];
    if (p.kind === 'immat') {
      const body = bad ? ['#ff6b5e', '#c0443a', '#99352d'] : ['#f2c200', '#c29b00', '#9c7d00'], ray = bad || open ? '#ff6b5e' : 'rgba(255,107,94,.45)';
      for (const pt of [A, B]) box3(pt[0] - 0.05, pt[1] - 0.05, pt[0] + 0.05, pt[1] + 0.05, 0, 1.5, body);
      for (let z = 0.2; z < 1.45; z += 0.2) seg([A[0], A[1], z], [B[0], B[1], z], ray, open ? 2.5 : 1.2);
      return;
    }
    const hinge = A, far = open ? [A[0] - d[0] * 0.85, A[1] - d[1] * 0.85] : [A[0] + q[0] * 0.92, A[1] + q[1] * 0.92];
    const post = bad ? '#ff6b5e' : '#3d4754', frame = bad ? '#ff6b5e' : open ? '#ff6b5e' : '#f2c200';
    for (const pt of [A, B]) seg([pt[0], pt[1], 0], [pt[0], pt[1], 1.5], post, 4);
    seg([hinge[0], hinge[1], 1.5], [B[0], B[1], 1.5], post, 3);
    quad([[hinge[0], hinge[1], 0.1], [far[0], far[1], 0.1], [far[0], far[1], 1.35], [hinge[0], hinge[1], 1.35]], 'rgba(154,164,178,.35)', frame);
    if (p.kind === 'verrou') box3(B[0] - 0.07, B[1] - 0.07, B[0] + 0.07, B[1] + 0.07, 0.95, 1.2, bad ? ['#ff6b5e', '#c0443a', '#99352d'] : locked ? ['#d64541', '#a8352f', '#8a2b26'] : ['#4ccb7f', '#2f9c5e', '#237a48']);
  }
  const C_CONV = ['#2f3742', '#232a33', '#1a1f26', '#465160'];
  const C_SRC = ['#3a4c63', '#2b3a4d', '#223040', '#52698a'];
  const C_BODY = ['#66727f', '#4a5564', '#3d4754'];
  const C_PLATE = ['#c3cad4', '#aab4c0', '#8f9aa7'];
  const C_BOX = [['#d99a2e', '#a8731d', '#8a5d15', '#8a5d15'], ['#c3ced9', '#8d9aa8', '#6d7986', '#6d7986']];

  // Bande droite, dans son repère (case 0..1 étirée à la longueur L) : châssis, pieds si elle est en hauteur, lattes qui défilent.
  function drawConv(p, ph, run, edit, bad) {
    const L = p.len || 1, x0 = 0.5 - L / 2, x1 = 0.5 + L / 2, up = ZOFF > 0.01;
    if (up) for (const xa of [x0 + 0.12, x1 - 0.12]) for (const yb of [0.12, 0.88]) seg([xa, yb, -ZOFF], [xa, yb, 0.7], '#5f6873', 3);
    box3(x0, 0, x1, 1, up ? 0.7 : 0, 1, bad ? ['#ff6b5e', '#c0443a', '#99352d', '#ff8b80'] : C_CONV);
    const col = run ? '#b98a2c' : '#465160';
    if (p.rol) { for (let a = x0 + 0.125; a < x1; a += 0.25) seg([a, 0.06, 1], [a, 0.94, 1], run ? col : '#8f9aa7', 4); }
    else for (let a = x0 + (((ph || 0) % 0.5) + 0.5) % 0.5; a < x1; a += 0.5) seg([a, 0.1, 1], [a, 0.9, 1], col, 2.5);
    if (edit) chevron(0.5, 0.5, 1, [1, 0], '#e6e9ed');
  }
  // Courbe : dessinée dans les coordonnées du sol (XF = null), à sa hauteur (ZOFF).
  function drawCurve(p, ph, run, edit, bad) {
    const g = curveGeo(p), len = Math.abs(g.sw) * g.r, N = Math.max(8, Math.ceil(Math.abs(g.sw) / 0.15));
    const band = (l0, l1) => { const pts = []; for (let k = 0; k <= N; k++) { const q = curvePt2(g, k / N, l0); pts.push([q[0], q[1], 1]); } for (let k = N; k >= 0; k--) { const q = curvePt2(g, k / N, l1); pts.push([q[0], q[1], 1]); } return pts; };
    if (ZOFF > 0.01) for (const t of [0.05, 0.95]) for (const l of [-0.38, 0.38]) { const q = curvePt2(g, t, l); seg([q[0], q[1], -ZOFF], [q[0], q[1], 0.7], '#5f6873', 3); }
    quad(band(-0.5, 0.5), bad ? 'rgba(255,107,94,.5)' : C_CONV[0], bad ? '#ff6b5e' : C_CONV[3]);
    const col = run ? '#b98a2c' : '#465160';
    for (let s2 = (((ph || 0) % 0.5) + 0.5) % 0.5; s2 < len; s2 += 0.5) { const t = s2 / len, A = curvePt2(g, t, -0.4), B = curvePt2(g, t, 0.4); seg([A[0], A[1], 1], [B[0], B[1], 1], col, 2.5); }
    if (edit) { const m = curvePt2(g, 0.5, 0), ph2 = g.phi0 + 0.5 * g.sw, d = [-Math.sin(ph2) * g.sg, Math.cos(ph2) * g.sg]; chevron(m[0], m[1], 1, d, '#e6e9ed'); }
  }

  function render(st) {
    const { w, h, parts } = scene, edit = mode === 'edit';
    const ioOn = (i) => i >= 0 && st[ST.IO + i] > 0.5;
    const ioVal = (i) => (i >= 0 ? st[ST.IO + i] : 0);
    const runSpeed = (r) => { const d = runIo[r]; return !d ? 0 : d.drive ? Math.max(0, Math.min(1, st[ST.IO + d.i] / 16384)) : (st[ST.IO + d.i] > 0.5 ? 1 : 0); };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const k = view.scale * view.dpr * cam.zoom;
    ctx.setTransform(k, 0, 0, k, -view.minX * k + cam.px * view.dpr, -view.minY * k + cam.py * view.dpr);
    XF = null; ZOFF = 0;
    // Sol et quadrillage (un trait par mètre)
    quad([[0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0]], '#1b2027', '#2c333d');
    if (showGrid) {
      const gl = edit ? '#313a46' : '#222932';
      for (let x = 1; x < w; x++) seg([x, 0, 0], [x, h, 0], gl, 1);
      for (let y = 1; y < h; y++) seg([0, y, 0], [w, y, 0], gl, 1);
    }
    themeFloor(w, h);

    const labels = [], B = BQ = [];
    // Marquages au sol, sous tout le reste
    parts.forEach((p) => { if (isMark(p)) inPose(p, drawMark); });
    // Couche du sol : dans l'ordre de profondeur, puis de hauteur
    const floorParts = parts.map((p, i) => i).filter((i) => POSED(parts[i]) && !OVER.has(parts[i].t) && !isMark(parts[i]));
    floorParts.sort((a, b) => (parts[a].z || 0) - (parts[b].z || 0) || dk(parts[a].x, parts[a].y) - dk(parts[b].x, parts[b].y));
    let kPush = 0, kBin = 0, kTank = 0, kLift = 0, kTurn = 0, kPal = 0;
    const pushIdx = {}, binIdx = {}, tankIdx = {}, liftIdx = {}, turnIdx = {}, palIdx = {};
    parts.forEach((p, i) => { if (p.t === 'push') pushIdx[i] = kPush++; if (p.t === 'bin') binIdx[i] = kBin++; if (p.t === 'tank') tankIdx[i] = kTank++; if (p.t === 'lift') liftIdx[i] = kLift++; if (p.t === 'turn') turnIdx[i] = kTurn++; if (p.t === 'pal') palIdx[i] = kPal++; });
    const named = new Set(); // un nom de moteur affiché une seule fois
    for (const i of floorParts) {
      const p0 = parts[i];
      if (p0.t === 'courbe') {
        ZOFF = zd(p0); drawCurve(p0, phase[p0.name], runSpeed(p0.name) > 0.01, edit, false);
        if (!named.has(p0.name)) { named.add(p0.name); const m = curvePt2(curveGeo(p0), 0.5, 0), lp = P(m[0], m[1], 1); labels.push({ t: p0.name, p: [lp[0], lp[1] + 17], on: ioOn(ioIndex(p0.name)), flat: true }); }
        ZOFF = 0; continue;
      }
      inPose(p0, (p) => {
        const x = 0, y = 0, cx = 0.5, cy = 0.5;
        if (p.t === 'conv') {
          drawConv(p, phase[p.name], runSpeed(p.name) > 0.01, edit, false);
          if (!named.has(p.name)) { named.add(p.name); const lp = P(0.5, 0.5, 1); labels.push({ t: p.name, p: [lp[0], lp[1] + 17], on: ioOn(ioIndex(p.name)), flat: true }); }
        } else if (p.t === 'lift') {
          const k2 = liftIdx[i], pos = st[ST.LIFTS + k2] || 0, deck = 1 + pos * UPZ, top = (p.floors || 2) - 1;
          for (const [a2, b2] of [[0.06, 0.06], [0.94, 0.06], [0.06, 0.94], [0.94, 0.94]]) seg([x + a2, y + b2, 0], [x + a2, y + b2, 1 + top * UPZ + 0.25], '#7d8793', 3);
          const on = ioOn(ioIndex(p.name + '_M'));
          B.push({ k: dk(cx, cy) - 0.3, f: () => { box3(x + 0.1, y + 0.1, x + 0.9, y + 0.9, deck - 0.12, deck, on ? ['#b98a2c', '#8a6a24', '#6d541d', '#e6e9ed'] : C_CONV); chevron(cx, cy, deck, [1, 0], '#e6e9ed'); } });
          const atLvl = Math.abs(pos - Math.round(pos)) <= 0.02;
          labels.push({ t: p.name + (!atLvl ? ' …' : top === 1 ? (pos < 0.5 ? ' bas' : ' haut') : ' étage ' + Math.round(pos)), p: P(cx, cy, 1 + top * UPZ + 0.5), on: !atLvl });
        } else if (p.t === 'light') {
          const on = (s2) => ioOn(ioIndex(p.name + s2));
          const v = { r: on('_R'), o: on('_O'), g: on('_V'), s: on('_S') };
          B.push({ k: dk(cx, cy) + 0.1, f: () => drawLight(x, y, v, false) });
          labels.push({ t: p.name + (v.s ? ' ♪' : ''), p: P(cx, cy, 2.95), on: v.r || v.o || v.g || v.s, bad: v.r });
        } else if (p.t === 'door') {
          // En Édition l'usine est à l'arrêt : la porte se dessine fermée, sans dire d'état.
          const op = !edit && !ioOn(ioIndex(p.name)), lk = !op && (edit ? p.kind === 'verrou' : doorLocked(p, st));
          B.push({ k: dk(cx, cy) + 0.1, f: () => drawDoor(p, op, false, lk) });
          labels.push({ t: edit ? p.name : p.name + ' ' + doorWord(p, op, st), p: P(cx, cy, 1.9), on: !edit && !op, bad: op });
        } else if (p.t === 'deco') {
          B.push({ k: dk(cx, cy) + 0.1, f: () => drawDeco(p, false) });
        } else if (p.t === 'turn') {
          const a = st[ST.TURNS + turnIdx[i]] || 0, ang = a * Math.PI / 2, d = [Math.cos(ang), Math.sin(ang)];
          box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 0.7, ['#3d4754', '#2f3742', '#262d36']);
          const corner = (sa, sb) => [cx + (d[0] * sa - d[1] * sb) * 0.47, cy + (d[1] * sa + d[0] * sb) * 0.47, 1];
          const on = ioOn(ioIndex(p.name + '_M'));
          quad([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], on ? '#6d541d' : '#2f3742', '#8f9aa7');
          chevron(cx, cy, 1, d, a <= 0.001 || a >= 0.999 ? '#e6e9ed' : '#f2b53a');
          labels.push({ t: p.name + (a <= 0.001 ? ' A' : a >= 0.999 ? ' B' : ' …'), p: P(cx, cy, 1.6), on: a > 0.001 && a < 0.999 });
        } else if (p.t === 'pal') {
          const k2 = palIdx[i], n = Math.round(st[ST.PALS + k2 * 2] || 0), ev = st[ST.PALS + k2 * 2 + 1] || 0;
          ctx.globalAlpha = 1 - ev;
          box3(x + 0.06, y + 0.06, x + 0.94, y + 0.94, 0, 0.22, ['#b88a4a', '#8a6634', '#6e5129', '#5c4422']);
          ctx.globalAlpha = 1;
          labels.push({ t: p.name + ' ' + n + '/4', p: P(cx, cy, 1.4), on: n >= 4, bad: false });
        } else if (p.t === 'src') {
          box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 1.5, C_SRC);
          chevron(cx, cy, 1.5, [1, 0], '#e6e9ed');
          const cc = p.kind === 'metal' ? [C_BOX[1][0]] : p.kind === 'mix' ? [C_BOX[0][0], C_BOX[1][0]] : [C_BOX[0][0]];
          cc.forEach((c, n) => { const o = P(cx, cy, 1.5); ctx.fillStyle = c; ctx.fillRect(o[0] - 8 + n * 9, o[1] + 11, 7, 7); });
        } else if (p.t === 'bin') {
          const x0 = x + 0.04, y0 = y + 0.04, x1 = x + 0.96, y1 = y + 0.96, sd = sides(x0, y0, x1, y1);
          const wall = (q, fill, stroke) => quad([[q.a[0], q.a[1], 0], [q.b[0], q.b[1], 0], [q.b[0], q.b[1], 0.6], [q.a[0], q.a[1], 0.6]], fill, stroke);
          quad([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], '#10161d');
          if (!cam.flat) sd.filter((q) => !q.vis).forEach((q) => wall(q, q.left ? '#18222d' : '#1c2835'));
          const kb = binIdx[i];
          B.push({ k: dk(cx, cy) + 0.95, f: () => {
            if (!cam.flat) sd.filter((q) => q.vis).forEach((q) => wall(q, q.left ? '#2b3a48' : '#223040', '#3b4d60'));
            else quad([[x0, y0, 0.6], [x1, y0, 0.6], [x1, y1, 0.6], [x0, y1, 0.6]], null, '#3b4d60');
            const n = Math.round(st[ST.BINS + kb * 2] + st[ST.BINS + kb * 2 + 1]);
            const o = P(cx, cy, 0.3);
            ctx.fillStyle = '#e6e9ed'; ctx.font = 'bold ' + (12 / (view.scale * cam.zoom)).toFixed(2) + 'px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(String(n), o[0], o[1]);
          } });
        } else if (p.t === 'tank') {
          const o = ST.TANKS + tankIdx[i] * ST.TF, lvl = st[o] || 0;
          const v = { vin: st[o + 1] || 0, vout: st[o + 2] || 0, pump: st[o + 3] > 0.5, alarm: Math.round(st[o + 4] || 0), hasPump: !!p.pump };
          B.push({ k: dk(cx, cy) + 0.5, f: () => drawTank(x, y, lvl, v, false) });
          labels.push({ t: p.name + ' ' + Math.round(lvl * 100) + ' %' + (v.alarm === 1 ? ' DÉBORDE' : v.alarm === 2 ? ' À SEC' : ''), p: P(cx, cy, 2.75), on: v.vin > 0.01 || v.vout > 0.01, bad: v.alarm > 0 });
        } else if (p.t === 'push') {
          const rod = st[ST.RODS + pushIdx[i]] || 0;
          seg([cx, cy + 0.2, 0], [cx, cy + 0.2, 1], '#3a4350', 4);
          seg([cx, cy - 0.2, 0], [cx, cy - 0.2, 1], '#3a4350', 4);
          const e = [cx + 0.5 + rod * 1.15, cy];
          B.push({ k: dk(cx, cy), f: () => box3(cx - 0.45, cy - 0.3, cx + 0.35, cy + 0.3, 1, 1.5, C_BODY) });
          B.push({ k: dk(e[0], e[1]) - 0.45, f: () => { seg([cx + 0.35, cy, 1.28], [e[0], e[1], 1.28], '#c3cad4', 4); box3(e[0] - 0.05, e[1] - 0.4, e[0] + 0.05, e[1] + 0.4, 1.05, 1.55, C_PLATE); } });
          labels.push({ t: p.name, p: P(cx, cy, 1.95), on: ioOn(ioIndex(p.name)) });
        }
      });
    }
    // Capteurs, butées, aiguillages et variateurs : dans le repère de la bande qui les porte
    parts.forEach((p0) => {
      if (!OVER.has(p0.t) || !POSED(p0)) return;
      const host = beltAt(p0.x, p0.y, p0.t === 'sens');
      const onLift = !!host && host.p.t === 'lift', dz = onLift ? (st[ST.LIFTS + liftIdx[host.i]] || 0) * UPZ : 0;
      inPose(p0, (p) => overlay(p, !!host && !!host.mach), dz);
    });
    function overlay(p, mach) {
      const d = [1, 0], q = [0, 1];
      // Le faisceau (ou la butée) passe au point de pose, comme dans la vue 3D.
      const ex = 0.5, ey = 0.5, cxx = 0.5, cyy = 0.5;
      void mach;
      const on = ioOn(ioIndex(p.name));
      if (p.t === 'vfd') { // armoire du variateur, posée au bord du convoyeur
        const bx = 0.5, by = 0;
        const etat = ioVal(ioIndex(p.name + '_ETAT')), vit = ioVal(ioIndex(p.name + '_VIT')) / 16384;
        const faultOn = (etat & 8) !== 0, running = (etat & 4) !== 0;
        B.push({ k: dk(bx, by) + 0.2, f: () => box3(bx - 0.17, by - 0.17, bx + 0.17, by + 0.17, 1, 1.75, faultOn ? ['#ff6b5e', '#c0443a', '#99352d', '#0c0f12'] : ['#d9a43a', '#a87c22', '#8a6519', '#0c0f12']) });
        labels.push({ t: p.name + ' ' + (faultOn ? 'DÉFAUT' : Math.round(vit * 100) + ' %'), p: P(bx, by, 2.15), on: running && !faultOn, bad: faultOn });
        return;
      }
      if (p.t === 'div') {
        const on2 = ioOn(ioIndex(p.name));
        B.push({ k: dk(0.5, 0.5) + 0.3, f: () => drawDiv(0, 0, 'E', p.side, on2, false) });
        labels.push({ t: p.name, p: P(0.5, 0.5, 1.7), on: on2 });
        return;
      }
      if (p.t === 'sens' && p.kind === 'col') {
        const v = ioVal(ioIndex(p.name)), c2 = COLS[v] || '#9aa4b2';
        B.push({ k: dk(ex, ey) + 0.3, f: () => {
          seg([ex, ey + 0.55, 1], [ex, ey + 0.55, 1.9], '#9aa4b2', 3);
          seg([ex, ey + 0.55, 1.9], [cxx, cyy, 1.9], '#9aa4b2', 3);
          box3(cxx - 0.1, cyy - 0.1, cxx + 0.1, cyy + 0.1, 1.75, 1.95, ['#2b3138', '#22272d', '#1b1f24']);
          ctx.globalAlpha = 0.8; seg([cxx, cyy, 1.75], [cxx, cyy, 1.15], v > 0 ? c2 : '#e6e9ed', 2.5); ctx.globalAlpha = 1;
        } });
        labels.push({ t: p.name + ' ' + v + (v ? ' ' + COL_TXT[v] : ''), p: P(cxx, cyy, 2.35), on: v > 0 });
        return;
      }
      if (p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code')) {
        const v = ioVal(ioIndex(p.name));
        if (p.kind === 'bal') {
          B.push({ k: dk(cxx, cyy) - 0.6, f: () => quad([[cxx - 0.46, cyy - 0.46, 1.02], [cxx + 0.46, cyy - 0.46, 1.02], [cxx + 0.46, cyy + 0.46, 1.02], [cxx - 0.46, cyy + 0.46, 1.02]], null, v > 0 ? '#4ccb7f' : '#c3cad4') });
          labels.push({ t: p.name + ' ' + (v / 1000).toFixed(1).replace('.', ',') + ' kg', p: P(ex, ey - 0.55, 1.6), on: v > 0 });
        } else {
          B.push({ k: dk(ex, ey) + 0.3, f: () => {
            seg([ex, ey + 0.55, 1], [ex, ey + 0.55, 2.1], '#9aa4b2', 3);
            seg([ex, ey + 0.55, 2.1], [cxx, cyy, 2.1], '#9aa4b2', 3);
            box3(cxx - 0.12, cyy - 0.12, cxx + 0.12, cyy + 0.12, 1.95, 2.15, ['#2b3a48', '#223040', '#1c2835']);
            ctx.globalAlpha = 0.7; seg([cxx, cyy, 1.95], [cxx, cyy, 1.15], v > 0 ? '#4ccb7f' : '#ff6b5e', 1.5); ctx.globalAlpha = 1;
          } });
          labels.push({ t: p.name + ' ' + v, p: P(cxx, cyy, 2.55), on: v > 0 });
        }
        return;
      }
      if (p.t === 'sens' && p.kind === 'las') { // laser de distance : faisceau vers l'amont
        const v = ioVal(ioIndex(p.name)), len = v / 27648 * 5;
        B.push({ k: dk(ex, ey) + 0.3, f: () => {
          seg([ex, ey + 0.5, 1], [ex, ey + 0.5, 1.5], '#9aa4b2', 3);
          seg([ex, ey + 0.5, 1.5], [ex, ey, 1.5], '#9aa4b2', 3);
          ctx.globalAlpha = 0.8; seg([ex, ey, 1.4], [ex - len, ey, 1.4], '#ff6b5e', 1.5); ctx.globalAlpha = 1;
        } });
        labels.push({ t: p.name + ' ' + Math.round(v), p: P(ex, ey + 0.5, 2.0), on: v < 27648 });
        return;
      }
      if (p.t === 'sens' && sensLook(p) === 'visee') { // détection directe : tête au bord de la bande, elle vise en travers sur sa portée
        // Sur le plan, la bande est dessinée large de 1 m pour 60 cm réels : la portée suit la même échelle (60 cm = toute la largeur)
        const lv = Math.max(0, LEVELS.indexOf(p.lvl || 'bas')), zb = 1.2 + 0.35 * lv, len = Math.min(500, p.reach || 60) / 60, sees = on !== !!p.nf;
        B.push({ k: dk(ex, ey) + 0.3, f: () => {
          seg([ex, ey + 0.5, 1], [ex, ey + 0.5, zb + 0.1], '#9aa4b2', 3);
          ctx.globalAlpha = sees ? 0.95 : 0.5; seg([ex, ey + 0.5, zb - 0.05], [ex, ey + 0.5 - len, zb - 0.05], sees ? '#4ccb7f' : '#3fc1b0', 2); ctx.globalAlpha = 1;
        } });
        labels.push({ t: p.name, p: P(ex, ey + 0.5, 2.25), on, up: lv });
        return;
      }
      if (p.t === 'sens') {
        const lv = Math.max(0, LEVELS.indexOf(p.lvl || 'bas')), zb = 1.2 + 0.35 * lv; // hauteur du faisceau
        const post = (sd, h2) => { const x2 = ex + q[0] * sd, y2 = ey + q[1] * sd; return { k: dk(x2, y2), x2, y2, h: h2 }; };
        if (sensLook(p) === 'travers') {
          const a2 = post(-0.5, zb + 0.15), b2 = post(0.5, zb + 0.15), far = a2.k <= b2.k ? a2 : b2, near = far === a2 ? b2 : a2;
          B.push({ k: far.k - 0.02, f: () => {
            seg([far.x2, far.y2, 1], [far.x2, far.y2, zb + 0.15], '#9aa4b2', 3);
            ctx.globalAlpha = on ? 1 : 0.55;
            seg([far.x2, far.y2, zb], [near.x2, near.y2, zb], on ? '#4ccb7f' : '#e0584c', 2);
            ctx.globalAlpha = 1;
          } });
          B.push({ k: near.k + 0.02, f: () => seg([near.x2, near.y2, 1], [near.x2, near.y2, zb + 0.15], '#9aa4b2', 3) });
        } else {
          const c2 = post(0.5, zb);
          B.push({ k: c2.k + (c2.k > dk(ex, ey) ? 0.02 : -0.02), f: () => {
            seg([c2.x2, c2.y2, 1], [c2.x2, c2.y2, zb], '#9aa4b2', 3);
            seg([c2.x2, c2.y2, zb], [ex + q[0] * 0.05, ey + q[1] * 0.05, zb], on ? '#4ccb7f' : '#5aa9ff', 6);
          } });
        }
        labels.push({ t: p.name, p: P(ex + q[0] * 0.5, ey + q[1] * 0.5, 2.25), on, up: lv });
      } else { // butée
        B.push({ k: dk(ex, ey) + 0.28, f: () => box3(ex - 0.04, ey - 0.4, ex + 0.04, ey + 0.4, 1, on ? 1.4 : 1.06, on ? ['#f2b53a', '#c98f1f', '#a87616'] : ['#7d8793', '#5f6873', '#4c545e']) });
        labels.push({ t: p.name, p: P(ex - q[0] * 0.5, ey - q[1] * 0.5, 1.75), on });
      }
      void d;
    }
    // Caisses : à leurs vraies dimensions, dans leur direction (données par le moteur)
    const hasCode = parts.some((p) => p.t === 'sens' && p.kind === 'code');
    const nb = Math.min(24, Math.round(st[5]));
    for (let b = 0; b < nb; b++) {
      const o = ST.BOXES + b * ST.BF, x = st[o], y = st[o + 1], z = st[o + 2], al = st[o + 3], code = Math.round(st[o + 4]), m = code & 1, bh = (st[o + 8] || 0.4) * 1.9, pc = (code >> 3) & 3;
      const ex2 = Math.round(st[o + 5] || 0), stacked = ex2 >= 16, num = ex2 & 15, len = st[o + 6] || 0.5, wid = st[o + 7] || 0.4, sk = stacked ? Math.min(1, 0.42 / Math.max(len, wid)) : 1, hl = len * sk / 2, hw = wid * sk / 2, hh = bh * sk;
      inPose({ x, y, z: 0, a: (st[o + 9] || 0) / D2R }, () => {
        B.push({ k: dk(0.5, 0.5), f: () => {
          ctx.globalAlpha = Math.max(0, Math.min(1, al)); box3(0.5 - hl, 0.5 - hw, 0.5 + hl, 0.5 + hw, z, z + hh, pc ? C_PAINT[pc - 1] : C_BOX[m]);
          if (hasCode && num && !stacked) { const t = P(0.5, 0.5, z + hh); ctx.fillStyle = '#0c0f12'; ctx.font = 'bold ' + (12 / (view.scale * cam.zoom)).toFixed(2) + 'px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(num), t[0], t[1]); }
          ctx.globalAlpha = 1;
        } });
      });
    }
    B.sort((a, b) => a.k - b.k);
    for (const it of B) it.f();
    XF = null; ZOFF = 0;
    // Aperçu de ce qui va être posé ou déplacé (vert : possible, rouge : impossible)
    if (edit) {
      if (ghost) drawGroup(ghost);
      if (moveDrag && moveDrag.plan) drawGroup(moveDrag.plan);
      ctx.lineWidth = 2.5 / view.scale;
      for (const i of selection()) outline(parts[i], multi.length ? 'rgba(242,181,58,.12)' : null, '#f2b53a');
      ctx.lineWidth = 1;
      if (rectSel && rectSel.b) {
        const x0 = Math.min(rectSel.a.x, rectSel.b.x), x1 = Math.max(rectSel.a.x, rectSel.b.x), y0 = Math.min(rectSel.a.y, rectSel.b.y), y1 = Math.max(rectSel.a.y, rectSel.b.y);
        ctx.setLineDash([6 / view.scale, 4 / view.scale]); ctx.lineWidth = 2 / view.scale;
        quad([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], 'rgba(242,181,58,.10)', '#f2b53a');
        ctx.setLineDash([]); ctx.lineWidth = 1;
      }
    }
    // Étiquettes
    const px = 1 / (view.scale * cam.zoom), fs = 11 * px; // taille constante à l'écran, quel que soit le zoom
    ctx.font = 'bold ' + fs + 'px ui-monospace,Menlo,Consolas,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of labels) {
      if (!l.t) continue;
      const tw = ctx.measureText(l.t).width + fs * 0.9, th = fs * 1.5;
      ctx.fillStyle = l.bad ? '#ff6b5e' : l.on ? '#4ccb7f' : '#232a33'; ctx.strokeStyle = '#0c0f12'; ctx.lineWidth = 1;
      const cy = l.flat ? l.p[1] : l.p[1] - th / 2 - (9 + 19 * (l.up || 0)) * px; // les cellules superposées ont leurs étiquettes l'une au-dessus de l'autre
      if (!l.flat) { ctx.beginPath(); ctx.moveTo(l.p[0], l.p[1]); ctx.lineTo(l.p[0], cy); ctx.lineWidth = px; ctx.strokeStyle = '#9aa4b2'; ctx.stroke(); }
      ctx.strokeStyle = '#0c0f12'; ctx.lineWidth = px; ctx.globalAlpha = l.on || l.bad ? 1 : 0.85;
      ctx.beginPath(); ctx.rect(l.p[0] - tw / 2, cy - th / 2, tw, th); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = l.on || l.bad ? '#0c0f12' : '#e6e9ed'; ctx.fillText(l.t, l.p[0], cy + 0.5 * px);
    }
  }

  // Habillage du sol selon le thème. Atelier : marquage jaune autour de la zone de travail. Folio : repères du folio,
  // un chiffre par mètre en haut et une lettre par mètre à gauche.
  function themeFloor(w, h) {
    if (theme === 'atelier') {
      const m = 0.14, c = [[m, m], [w - m, m], [w - m, h - m], [m, h - m]];
      c.forEach((a, i) => { const b = c[(i + 1) % 4]; seg([a[0], a[1], 0], [b[0], b[1], 0], '#f2b705', 5); });
    } else if (theme === 'folio') {
      const px = 1 / (view.scale * cam.zoom);
      ctx.font = (10 * px).toFixed(2) + 'px ui-monospace,Menlo,Consolas,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#9aa4b2';
      for (let x = 0; x < w; x++) { const q = P(x + 0.5, 0.16, 0); ctx.fillText(String(x + 1), q[0], q[1]); if (x) seg([x, 0, 0], [x, 0.12, 0], '#9aa4b2', 1.5); }
      for (let y = 0; y < h; y++) { const q = P(0.16, y + 0.5, 0); ctx.fillText((y >= 26 ? String.fromCharCode(64 + Math.floor(y / 26)) : '') + String.fromCharCode(65 + (y % 26)), q[0], q[1]); if (y) seg([0, y, 0], [0.12, y, 0], '#9aa4b2', 1.5); }
    }
  }

  // Contour d'une pièce au sol (sélection, aperçu).
  function outline(p, fill, stroke) {
    if (!POSED(p)) return;
    ZOFF = zd(p);
    if (p.t === 'courbe') {
      const g = curveGeo(p), N = Math.max(8, Math.ceil(Math.abs(g.sw) / 0.15)), pts = [];
      for (let k = 0; k <= N; k++) { const q = curvePt2(g, k / N, -0.5); pts.push([q[0], q[1], 1]); }
      for (let k = N; k >= 0; k--) { const q = curvePt2(g, k / N, 0.5); pts.push([q[0], q[1], 1]); }
      quad(pts, fill, stroke);
    } else {
      const ha = p.t === 'conv' ? (p.len || 1) / 2 : OVER.has(p.t) ? 0.3 : 0.5, hl = 0.5, z = p.t === 'bin' || isMark(p) ? 0 : 1;
      quad([[-ha, -hl], [ha, -hl], [ha, hl], [-ha, hl]].map(([a, l]) => { const q = worldOf(p, a, l); return [q[0], q[1], z]; }), fill, stroke);
    }
    ZOFF = 0;
  }
  // Une pièce en transparence (aperçu de pose ou de déplacement).
  function drawSpec(sp, bad) {
    const red = ['#ff6b5e', '#c0443a', '#99352d', '#ff8b80'], col = (good) => (bad ? red : good);
    const t = sp.t === 'sens' ? sp.kind : sp.t;
    if (sp.t === 'courbe') { ZOFF = zd(sp); drawCurve(sp, 0, false, true, bad); ZOFF = 0; return; }
    BQ = [];
    inPose(sp, (p) => {
      const x = 0, y = 0, cx = 0.5, cy = 0.5;
      if (t === 'conv') drawConv(p, 0, false, true, bad);
      else if (t === 'light') drawLight(x, y, null, bad);
      else if (t === 'deco') { if (p.kind === 'marquage') drawMark(p); else drawDeco(p, bad); }
      else if (t === 'src') { box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 1.5, col(C_SRC)); chevron(cx, cy, 1.5, [1, 0], '#e6e9ed'); }
      else if (t === 'bin') box3(x + 0.04, y + 0.04, x + 0.96, y + 0.96, 0, 0.6, col(['#2b3a48', '#223040', '#1c2835', '#3b4d60']));
      else if (t === 'tank') drawTank(x, y, 0.5, null, bad);
      else if (t === 'lift') { for (const [a2, b2] of [[0.06, 0.06], [0.94, 0.06], [0.06, 0.94], [0.94, 0.94]]) seg([x + a2, y + b2, 0], [x + a2, y + b2, 2.45], bad ? '#ff6b5e' : '#7d8793', 3); box3(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 0.88, 1, col(C_CONV)); chevron(cx, cy, 1, [1, 0], '#e6e9ed'); }
      else if (t === 'turn') { box3(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 1, col(['#3d4754', '#2f3742', '#262d36', '#8f9aa7'])); chevron(cx, cy, 1, [1, 0], '#e6e9ed'); }
      else if (t === 'pal') box3(x + 0.06, y + 0.06, x + 0.94, y + 0.94, 0, 0.22, col(['#b88a4a', '#8a6634', '#6e5129', '#5c4422']));
      else if (t === 'door') drawDoor(p, false, bad, true);
      else if (t === 'div') drawDiv(x, y, 'E', p.side || 'droite', false, bad);
      else if (t === 'push') { box3(cx - 0.45, cy - 0.3, cx + 0.35, cy + 0.3, 1, 1.5, col(C_BODY)); seg([cx + 0.35, cy, 1.28], [cx + 0.75, cy, 1.28], bad ? '#ff6b5e' : '#c3cad4', 4); chevron(cx + 0.75, cy, 1.28, [1, 0], bad ? '#ff6b5e' : '#e6e9ed'); }
      else if (t === 'bal') quad([[0.04, 0.04, 1.02], [0.96, 0.04, 1.02], [0.96, 0.96, 1.02], [0.04, 0.96, 1.02]], null, bad ? '#ff6b5e' : '#4ccb7f');
      else if (t === 'code' || t === 'col') box3(cx - 0.12, cy - 0.12, cx + 0.12, cy + 0.12, 1.95, 2.15, col(['#2b3a48', '#223040', '#1c2835']));
      else {
        const ex = 0.5, ey = 0.5, zb = 1.2 + 0.35 * Math.max(0, LEVELS.indexOf(sp.lvl || 'bas'));
        if (SENS_TYPES[t] && SENS_TYPES[t].vue === 'visee') { seg([ex, ey + 0.5, 1], [ex, ey + 0.5, zb + 0.1], bad ? '#ff6b5e' : '#9aa4b2', 3); seg([ex, ey + 0.5, zb - 0.05], [ex, ey + 0.5 - (SENS_TYPES[t].portee || 60) / 60, zb - 0.05], bad ? '#ff6b5e' : '#3fc1b0', 2); }
        else if (t === 'opt') { for (const s2 of [-0.5, 0.5]) seg([ex, ey + s2, 1], [ex, ey + s2, zb + 0.15], bad ? '#ff6b5e' : '#9aa4b2', 3); seg([ex, ey - 0.5, zb], [ex, ey + 0.5, zb], bad ? '#ff6b5e' : '#4ccb7f', 2); }
        else if (t === 'ind') { seg([ex, ey + 0.5, 1], [ex, ey + 0.5, zb], bad ? '#ff6b5e' : '#9aa4b2', 3); seg([ex, ey + 0.5, zb], [ex, ey + 0.05, zb], bad ? '#ff6b5e' : '#5aa9ff', 6); }
        else if (t === 'las') { seg([ex, ey + 0.5, 1], [ex, ey + 0.5, 1.5], bad ? '#ff6b5e' : '#9aa4b2', 3); seg([ex, ey, 1.4], [ex - 2, ey, 1.4], '#ff6b5e', 1.5); }
        else if (t === 'stop') box3(ex - 0.04, ey - 0.4, ex + 0.04, ey + 0.4, 1, 1.4, col(['#f2b53a', '#c98f1f', '#a87616']));
        else if (t === 'vfd') box3(0.33, -0.17, 0.67, 0.17, 1, 1.75, col(['#d9a43a', '#a87c22', '#8a6519', '#0c0f12']));
      }
    });
    for (const it of BQ) it.f();
    BQ = [];
  }
  // Un groupe de pièces (pose, déplacement ou collage) : plan = { specs, ok }.
  function drawGroup(plan) {
    if (!plan || !plan.specs) return;
    ctx.lineWidth = 1.5 / view.scale;
    for (const sp of plan.specs) if (!OVER.has(sp.t)) outline(sp, plan.ok ? 'rgba(76,203,127,.14)' : 'rgba(255,107,94,.18)', plan.ok ? '#4ccb7f' : '#ff6b5e');
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.65;
    for (const sp of plan.specs) if (!OVER.has(sp.t)) drawSpec(sp, !plan.ok);
    for (const sp of plan.specs) if (OVER.has(sp.t)) drawSpec(sp, !plan.ok);
    ctx.globalAlpha = 1;
    if (plan.line) { ctx.setLineDash([5 / view.scale, 4 / view.scale]); seg([plan.line[0], plan.line[1], 1], [plan.line[2], plan.line[3], 1], '#f2b53a', 1.5); ctx.setLineDash([]); }
  }

  // ---------- Sélection, déplacement, rotation, copier-coller (placement libre) ----------
  let multi = [];       // sélection de plusieurs pièces (indices) ; sinon `sel` seule
  let moveDrag = null;  // déplacement en cours : { list, dx, dy, plan }
  let rectSel = null;   // cadre de sélection en cours : { a, b } en mètres
  let clip = null;      // presse-papiers : pièces en coordonnées relatives
  let ghost = null;     // aperçu de la pose : { specs, ok }
  let convFrom = null;  // début du tracé d'un convoyeur
  const selection = () => (multi.length ? multi.filter((i) => POSED(scene.parts[i])) : sel >= 0 && POSED(scene.parts[sel]) ? [sel] : []);
  function setSelection(list) { multi = list.length > 1 ? list.slice() : []; sel = list.length === 1 ? list[0] : -1; refreshInspector(); }
  // Accrochage : pas de position (0 = libre) et pas d'angle, gardés dans ce navigateur.
  const SNAPS = [['0', 'Libre'], ['0.1', '10 cm'], ['0.25', '25 cm'], ['0.5', '50 cm'], ['1', '1 m']], ASNAPS = [['5', '5°'], ['15', '15°'], ['45', '45°'], ['90', '90°']];
  const okSnap = (v, list, d) => (list.some((o) => o[0] === v) ? v : d);
  let snapLen = parseFloat(okSnap(store.get('learnio.accroche'), SNAPS, '0.5')), snapAng = parseFloat(okSnap(store.get('learnio.accroche.angle'), ASNAPS, '90'));
  const snapV = (v) => (snapLen > 0 ? Math.round(v / snapLen) * snapLen : Math.round(v * 100) / 100);
  const snapA = (a) => wrapDeg(Math.round(a / snapAng) * snapAng);
  // Une pièce au sol emmène ce qui est posé dessus (capteurs, butées, variateurs, aiguillages).
  function ridersOf(i) {
    const h = scene.parts[i];
    if (!h || !(BELTS.has(h.t) || h.t === 'lift' || h.t === 'turn')) return [];
    const out = [];
    scene.parts.forEach((p, j) => { if (OVER.has(p.t) && POSED(p) && Math.abs((p.z || 0) - (h.z || 0)) < 0.3 && covers(h, p.x, p.y)) out.push(j); });
    return out;
  }
  function withRiders(list) {
    const out = new Set(list);
    for (const i of list) ridersOf(i).forEach((j) => out.add(j));
    return [...out].filter((i) => POSED(scene.parts[i]));
  }
  // Vérifie auprès du cœur une scène candidate, sans rien charger. Renvoie le message d'erreur, ou '' si elle est permise.
  function checkParts(parts) { const [ok, msg] = send(X.scene_v2, toText({ w: scene.w, h: scene.h, parts })); return ok ? '' : msg; }
  // Pièces déplacées de (dx, dy) et tournées de da degrés autour de (cx, cy).
  function placed(p, dx, dy, da, cx, cy) {
    const q = Object.assign({}, p);
    if (da) { const c = Math.cos(da * D2R), s = Math.sin(da * D2R), x = p.x - cx, y = p.y - cy; q.x = cx + x * c - y * s; q.y = cy + x * s + y * c; q.a = wrapDeg((p.a || 0) + da); }
    q.x = Math.round((q.x + dx) * 1000) / 1000; q.y = Math.round((q.y + dy) * 1000) / 1000;
    return q;
  }
  // Entrée et sortie d'une bande : point et direction de marche (degrés).
  function beltIO(p) {
    if (p.t === 'conv') { const L = (p.len || 1) / 2; return [{ pt: worldOf(p, -L, 0), a: p.a || 0, inn: true }, { pt: worldOf(p, L, 0), a: p.a || 0, inn: false }]; }
    if (p.t === 'courbe') return [{ pt: [p.x, p.y], a: p.a || 0, inn: true }, { pt: curvePt2(curveGeo(p), 1, 0), a: wrapDeg((p.a || 0) + (p.sw || 90)), inn: false }];
    return [];
  }
  // Aimant des bouts de bande (avec la grille) : une entrée déplacée tout près d'une sortie fixe (ou l'inverse), dans à peu près
  // la même direction, vient s'y raccorder exactement (position et angle). Renvoie les pièces corrigées, ou null.
  function beltMagnet(list, specs) {
    if (!(snapLen > 0)) return null;
    const set = new Set(list), fixed = [];
    scene.parts.forEach((p, i) => { if (!set.has(i)) beltIO(p).forEach((e) => fixed.push(Object.assign({ z: p.z || 0 }, e))); });
    let best = null;
    specs.forEach((sp) => beltIO(sp).forEach((m) => fixed.forEach((f) => {
      if (f.inn === m.inn || Math.abs(f.z - (sp.z || 0)) > 0.05) return;
      const d = Math.hypot(f.pt[0] - m.pt[0], f.pt[1] - m.pt[1]), da = wrapDeg(f.a - m.a);
      if (d < 0.3 && Math.abs(da) <= 30 && (d > 0.001 || Math.abs(da) > 0.05) && (!best || d < best.d)) best = { d, da, m, f };
    })));
    if (!best) return null;
    return specs.map((sp) => { const q = placed(sp, 0, 0, best.da, best.m.pt[0], best.m.pt[1]); q.x = Math.round((q.x + best.f.pt[0] - best.m.pt[0]) * 1000) / 1000; q.y = Math.round((q.y + best.f.pt[1] - best.m.pt[1]) * 1000) / 1000; return q; });
  }
  function planOf(list, dx, dy, da, cx, cy) {
    const set = new Set(list);
    let specs = list.map((i) => placed(scene.parts[i], dx, dy, da, cx, cy));
    const make = (sp) => scene.parts.map((p, i) => (set.has(i) ? sp[list.indexOf(i)] : p));
    const mag = beltMagnet(list, specs);
    if (mag && !checkParts(make(mag))) specs = mag;
    const parts = make(specs), err = checkParts(parts);
    return { specs, ok: !err, err, parts };
  }
  const movePlan = (list, dx, dy) => planOf(list, dx, dy, 0, 0, 0);
  const why = (e) => String(e || '').replace(/^Scène, ligne \d+ : /, '');
  // Applique un déplacement ; la sélection reste celle d'avant (sans les pièces emmenées).
  function applyPlan(list, plan, keep) {
    if (!plan.ok) { edMsg('Impossible : ' + why(plan.err) + '.', true); return false; }
    const after = (keep || selection()).slice();
    const done = edit(() => { list.forEach((i, k) => { scene.parts[i] = plan.specs[k]; }); });
    if (done) { setSelection(after); edMsg(''); }
    return done;
  }
  const doMove = (list, dx, dy, keep) => applyPlan(list, movePlan(list, dx, dy), keep);
  // Centre d'un groupe : le centre des pièces au sol (le milieu du virage pour une courbe).
  function centerOf(list) {
    const fl = list.filter((i) => !OVER.has(scene.parts[i].t)), use = fl.length ? fl : list;
    const c = use.map((i) => { const p = scene.parts[i]; return p.t === 'courbe' ? curvePt2(curveGeo(p), 0.5, 0) : [p.x, p.y]; });
    return [c.reduce((s, q) => s + q[0], 0) / c.length, c.reduce((s, q) => s + q[1], 0) / c.length];
  }
  function rotateSel(dir) {
    const base = selection();
    if (!base.length) return false;
    const list = withRiders(base), [cx, cy] = centerOf(base);
    applyPlan(list, planOf(list, 0, 0, (dir || 1) * snapAng, cx, cy));
    refreshInspector();
    return true;
  }
  function copySel() {
    const list = withRiders(selection());
    if (!list.length) { edMsg('Sélectionnez d\'abord une pièce ou une zone.', true); return false; }
    const [cx, cy] = centerOf(list);
    clip = list.map((i) => { const p = Object.assign({}, scene.parts[i]); p.x -= snapV(cx); p.y -= snapV(cy); return p; });
    refreshInspector();
    edMsg(clip.length + (clip.length > 1 ? ' pièces copiées.' : ' pièce copiée.') + ' « Coller » puis touchez où les poser.', false);
    return true;
  }
  const PREFIX = (p) => (p.t === 'door' ? (p.kind === 'immat' ? 'BI' : 'PORTE') : p.t === 'div' ? 'AIG' : p.t === 'sens' && p.kind === 'col' ? 'COUL' : p.t === 'light' ? 'COL' : p.t === 'lift' ? 'ASC' : p.t === 'turn' ? 'TT' : p.t === 'pal' ? 'PAL' : p.t === 'sens' && p.kind === 'bal' ? 'POIDS' : p.t === 'sens' && p.kind === 'code' ? 'CODE' : p.t === 'src' && p.name ? 'ARR' : p.t === 'tank' ? 'CUVE' : p.t === 'push' ? 'V' : p.t === 'stop' ? 'B' : p.t === 'vfd' ? 'VF' : p.t === 'sens' ? (p.kind === 'las' ? 'LASER' : SENS_TYPES[p.kind] ? SENS_TYPES[p.kind].pref : 'S') : '');
  // Pièces collées : chacune a un nouveau nom ; les bandes d'un même moteur gardent un moteur commun (nouveau).
  function pasteSpecs(c) {
    if (!clip) return null;
    const taken = new Set(), motors = {};
    const fresh = (prefix) => { let n = freeName(prefix), k = 1; while (taken.has(n)) n = prefix + (parseInt(n.slice(prefix.length), 10) + k++); taken.add(n); return n; };
    return clip.map((p) => {
      const q = Object.assign({}, p, { x: Math.round((p.x + c.x) * 1000) / 1000, y: Math.round((p.y + c.y) * 1000) / 1000 });
      if (BELTS.has(q.t)) q.name = motors[p.name] || (motors[p.name] = fresh('M'));
      else if (PREFIX(q)) q.name = fresh(PREFIX(q));
      return q;
    });
  }
  function pastePlan(c) {
    const specs = pasteSpecs(c);
    if (!specs) return null;
    const err = checkParts(scene.parts.concat(specs));
    return { specs, ok: !err, err };
  }
  function doPaste(c) {
    const plan = pastePlan(c);
    if (!plan) return;
    if (!plan.ok) { edMsg('Impossible de coller ici : ' + why(plan.err) + '.', true); return; }
    const start = scene.parts.length;
    const done = edit(() => { plan.specs.forEach((sp) => scene.parts.push(sp)); });
    if (done) { setTool('sel'); const n = scene.parts.length - start; setSelection(Array.from({ length: n }, (_, k) => start + k)); edMsg(n + (n > 1 ? ' pièces collées' : ' pièce collée') + ', avec de nouveaux noms.', false); }
  }
  function deleteSel() {
    const list = withRiders(selection());
    if (!list.length) return;
    edit(() => { list.sort((a, b) => b - a).forEach((i) => scene.parts.splice(i, 1)); sel = -1; multi = []; });
    refreshInspector();
  }
  function selectRect(a, b) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const list = []; scene.parts.forEach((p, i) => { if (POSED(p) && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) list.push(i); });
    setSelection(list);
    edMsg(list.length > 1 ? list.length + ' pièces sélectionnées : glissez-les pour les déplacer, ou utilisez les boutons.' : '', false);
  }
  function setTool(id) {
    tool = id; ghost = null; convFrom = null;
    document.querySelectorAll('#tools button').forEach((o) => o.setAttribute('aria-pressed', o.dataset.tool === id));
    edMsg(id === 'paste' ? 'Touchez où coller. Échap ou « Sélection » pour annuler.' : ''); toolHint();
  }
  const places = () => mode === 'edit' && tool !== 'move' && tool !== 'sel';
  // ---------- Écran opérateur (IHM) et alarmes ----------
  // Décrit dans le texte de la scène (lignes « ecran » et « alarme », vérifiées par le cœur, core/src/hmi.rs) et relié
  // directement aux variables du programme, sans câblage. Le cœur lit et écrit les variables, tient la liste d'alarmes
  // et son journal ; ici, on ne fait qu'afficher et transmettre.
  // Dans la scène : scene.hmi = { t: titre, i: [{ k, c, v, l, lo, hi, ch }], a: [{ k: 'defaut' | 'avert', v, l }] }
  const HMI_MAX = { i: 12, a: 24 };
  const HMI_KINDS = { voyant: 'Voyant', valeur: 'Valeur', reglage: 'Réglage', bouton: 'Bouton', choix: 'Choix' };
  const hmiEmpty = () => ({ t: '', i: [], a: [] });
  const hmiOf = (sc) => sc.hmi || (sc.hmi = hmiEmpty());
  const hmiAny = (h) => !!h && (h.i.length > 0 || h.a.length > 0);
  // Texte affiché : une ligne, espaces resserrés. Un « = » ou un « | » seuls serviraient de séparateurs : ils sont retirés.
  const hmiLbl = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f|]/g, ' ').replace(/(^|\s)=(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  function hmiText(h) {
    const L = []; if (!h) return L;
    if (h.t) L.push('ecran titre ' + h.t);
    h.i.forEach((x) => L.push('ecran ' + x.k + ' ' + (x.k === 'voyant' || x.k === 'bouton' ? x.c + ' ' : '') + x.v + (x.k === 'reglage' ? ' ' + x.lo + ' ' + x.hi : '') + ' ' + x.l + (x.k === 'choix' ? ' = ' + x.ch.join(' | ') : '')));
    h.a.forEach((x) => L.push('alarme ' + x.k + ' ' + x.v + ' ' + x.l));
    return L;
  }
  // Une ligne déjà vérifiée par le cœur → l'écran. t : les mots de la ligne.
  function hmiLine(sc, t) {
    const h = hmiOf(sc), V = (s) => String(s || '').toUpperCase(), rest = (n) => t.slice(n).join(' ');
    if (t[0] === 'alarme') { h.a.push({ k: t[1] === 'avert' ? 'avert' : 'defaut', v: V(t[2]), l: rest(3) }); return; }
    if (t[1] === 'titre') { h.t = rest(2); return; }
    if (t[1] === 'voyant' || t[1] === 'bouton') h.i.push({ k: t[1], c: okColor(t[2]), v: V(t[3]), l: rest(4) });
    else if (t[1] === 'valeur') h.i.push({ k: 'valeur', v: V(t[2]), l: rest(3) });
    else if (t[1] === 'reglage') h.i.push({ k: 'reglage', v: V(t[2]), lo: parseInt(t[3], 10) || 0, hi: parseInt(t[4], 10) || 0, l: rest(5) });
    else if (t[1] === 'choix') { const e = t.indexOf('=', 3); h.i.push({ k: 'choix', v: V(t[2]), l: t.slice(3, e).join(' '), ch: rest(e + 1).split('|').map((x) => x.trim()) }); }
  }

  // ---------- En simulation : l'écran ----------
  let hmiRows = [], hmiTab = 'cmd', hmiSeen = '', hmiJrn = '';
  const hmiTime = (ms) => { const s = Math.floor(ms / 100) / 10, m = Math.floor(s / 60); return m + ':' + (s - m * 60 < 10 ? '0' : '') + (s - m * 60).toFixed(1).replace('.', ','); };
  function buildHmi() {
    const box = $('hmi'), h = hmiOf(scene); box.textContent = ''; hmiRows = []; hmiSeen = ''; hmiJrn = '';
    box.hidden = !hmiAny(h) || DET; if (box.hidden) return;
    if (hmiTab !== 'cmd' && !h.a.length) hmiTab = 'cmd'; if (hmiTab === 'cmd' && !h.i.length) hmiTab = 'al';
    const head = mk('div', 'hmi-h'); head.append(mk('b', null, h.t || 'Écran opérateur'), mk('span', 'mono hmi-clk', '0:00,0')); box.appendChild(head);
    // Bandeau : la dernière alarme à acquitter reste visible quel que soit l'onglet
    const ban = mk('div', 'hmi-ban'); ban.id = 'hmiBan'; ban.hidden = true; ban.setAttribute('role', 'alert');
    const ack = mk('button', null, 'Acquitter'); ack.dataset.hmi = 'ack'; ban.append(mk('span', null, ''), ack); box.appendChild(ban);
    const tabs = [['cmd', 'Commandes', h.i.length], ['al', 'Alarmes', h.a.length], ['jr', 'Journal', h.a.length]].filter((x) => x[2]);
    if (tabs.length > 1) {
      const bar = mk('div', 'hmi-tabs'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Pages de l\'écran');
      tabs.forEach(([k, txt]) => { const b = mk('button', null, txt); b.dataset.tab = k; b.setAttribute('aria-pressed', String(k === hmiTab)); b.addEventListener('click', () => { hmiTab = k; hmiSeen = ''; hmiJrn = ''; hmiPage(); hmiLive(); }); bar.appendChild(b); });
      box.appendChild(bar);
    }
    const cmd = mk('div', 'hmi-p'); cmd.dataset.page = 'cmd';
    h.i.forEach((x, k) => {
      const r = mk('div', 'hmi-r k-' + x.k), lab = mk('span', 'hmi-l', x.l); r.appendChild(lab);
      const o = { x, r };
      if (x.k === 'voyant') { o.el = mk('span', 'hmi-v c-' + okColor(x.c)); o.el.setAttribute('role', 'img'); r.appendChild(o.el); }
      else if (x.k === 'valeur') { o.el = mk('span', 'mono hmi-n', '0'); r.appendChild(o.el); }
      else if (x.k === 'bouton') { lab.remove(); o.el = mk('button', 'hmi-b c-' + okColor(x.c), x.l); holdButton(o.el, (on) => X.hmi_set(k, on)); r.appendChild(o.el); }
      else if (x.k === 'choix') {
        o.el = mk('div', 'hmi-ch'); o.el.setAttribute('role', 'group'); o.el.setAttribute('aria-label', x.l);
        x.ch.forEach((c, j) => { const b = mk('button', null, c); b.addEventListener('click', () => { X.hmi_set(k, j); hmiLive(); }); o.el.appendChild(b); }); r.appendChild(o.el);
      } else { // réglage : − valeur +, ou la valeur tapée
        const w = mk('div', 'hmi-set'), dn = mk('button', 'mono', '−'), up = mk('button', 'mono', '+'), inp = mk('input', 'mono');
        inp.type = 'text'; inp.inputMode = x.lo < 0 ? 'text' : 'numeric'; inp.maxLength = 8; inp.setAttribute('aria-label', x.l + ', de ' + x.lo + ' à ' + x.hi);
        const st = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 10000, 60000].find((s) => (x.hi - x.lo) / s <= 25) || 60000;
        dn.setAttribute('aria-label', x.l + ' : moins ' + st); up.setAttribute('aria-label', x.l + ' : plus ' + st);
        const put = (v) => { X.hmi_set(k, Math.max(x.lo, Math.min(x.hi, v))); hmiLive(); };
        dn.addEventListener('click', () => put((o.v || 0) - st)); up.addEventListener('click', () => put((o.v || 0) + st));
        inp.addEventListener('change', () => { const v = parseInt(inp.value, 10); if (Number.isFinite(v)) put(v); inp.blur(); hmiLive(); });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
        w.append(dn, inp, up); o.el = inp; o.btns = [dn, up]; r.appendChild(w);
      }
      o.miss = mk('small', 'hmi-miss', x.v + ' : absente du programme'); o.miss.hidden = true; r.appendChild(o.miss);
      hmiRows.push(o); cmd.appendChild(r);
    });
    const al = mk('div', 'hmi-p'); al.dataset.page = 'al'; al.id = 'hmiAl';
    const jr = mk('div', 'hmi-p'); jr.dataset.page = 'jr'; jr.id = 'hmiJr';
    box.append(cmd, al, jr); hmiPage();
  }
  function hmiPage() {
    $('hmi').querySelectorAll('.hmi-p').forEach((p) => { p.hidden = p.dataset.page !== hmiTab; });
    $('hmi').querySelectorAll('.hmi-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === hmiTab)));
  }
  $('hmi').addEventListener('click', (e) => { const b = e.target.closest('button[data-hmi=ack]'); if (!b) return; X.hmi_ack(b.dataset.k == null || b.dataset.k === '' ? -1 : parseInt(b.dataset.k, 10)); hmiLive(); });
  // 10 fois par seconde : valeurs, bandeau, liste d'alarmes, journal
  function hmiLive() {
    const box = $('hmi'); if (box.hidden || DET) return;
    X.hmi_dump(); const text = out(); if (text === hmiSeen) return; hmiSeen = text;
    const h = hmiOf(scene), L = text.split('\n').map((l) => l.split('\t')), num = (s) => parseInt(s, 10) || 0;
    const clk = L.find((f) => f[0] === 'T'), I = L.filter((f) => f[0] === 'I'), A = L.filter((f) => f[0] === 'A'), set = (el, t) => { if (el.textContent !== t) el.textContent = t; };
    set(box.querySelector('.hmi-clk'), hmiTime(num(clk && clk[1])));
    hmiRows.forEach((o, k) => {
      const f = I[k]; if (!f) return; const st = num(f[1]), v = num(f[2]), x = o.x; o.v = v;
      const dead = st === 0 || (st < 2 && x.k !== 'voyant' && x.k !== 'valeur'); // absente, ou reliée à un signal que l'écran ne peut pas écrire
      if (o.miss.hidden === dead) { o.miss.hidden = !dead; o.miss.textContent = x.v + (st === 0 ? ' : absente du programme chargé' : ' : l\'écran ne peut pas l\'écrire (prenez une variable du programme)'); }
      if (x.k === 'voyant') { const on = v !== 0; if (o.el.classList.contains('on') !== on) o.el.classList.toggle('on', on); o.el.setAttribute('aria-label', x.l + (on ? ' : allumé' : ' : éteint')); }
      else if (x.k === 'valeur') set(o.el, st ? String(v) : '—');
      else if (x.k === 'bouton') { if (o.el.disabled !== dead) o.el.disabled = dead; }
      else if (x.k === 'choix') [...o.el.children].forEach((b, j) => { if (b.disabled !== dead) b.disabled = dead; b.setAttribute('aria-pressed', String(!dead && v === j)); });
      else { if (document.activeElement !== o.el && o.el.value !== String(v)) o.el.value = String(v); [o.el, ...o.btns].forEach((b) => { if (b.disabled !== dead) b.disabled = dead; }); }
    });
    // Alarmes dans la liste : présentes, ou disparues mais pas encore acquittées ; la plus récente en haut
    const list = A.map((f, k) => ({ k, link: num(f[1]), on: num(f[2]) === 1, ack: num(f[3]) === 1, t: num(f[4]), d: h.a[k] })).filter((a) => a.d && (a.on || !a.ack)).sort((a, b) => b.t - a.t || a.k - b.k);
    const wait = list.filter((a) => !a.ack), ban = $('hmiBan');
    ban.hidden = !wait.length; if (wait.length) set(ban.firstChild, wait[0].d.l + (wait.length > 1 ? ' (et ' + (wait.length - 1) + ' autre' + (wait.length > 2 ? 's' : '') + ')' : ''));
    if (wait.length) { const b = ban.lastChild; b.dataset.k = wait.length > 1 ? '' : String(wait[0].k); set(b, wait.length > 1 ? 'Tout acquitter' : 'Acquitter'); }
    const tb = box.querySelector('.hmi-tabs [data-tab=al]'); if (tb) { set(tb, 'Alarmes' + (list.length ? ' (' + list.length + ')' : '')); tb.classList.toggle('hot', wait.length > 0); }
    if (hmiTab === 'al') {
      const al = $('hmiAl'), key = list.map((a) => [a.k, a.on, a.ack, a.t].join()).join(';') + '|' + A.map((f) => f[1]).join('');
      if (al.dataset.key !== key || !al.childElementCount) {
        al.dataset.key = key; al.textContent = '';
        if (!list.length) al.appendChild(mk('p', 'hmi-none', 'Aucune alarme.'));
        list.forEach((a, j) => {
          const r = mk('div', 'hmi-a ' + a.d.k + (a.ack ? '' : ' new') + (a.on ? ' on' : '') + (j % 2 ? ' alt' : ''));
          r.append(mk('span', 'mono hmi-t', hmiTime(a.t)), mk('span', 'hmi-x', a.d.l), mk('small', null, (a.d.k === 'defaut' ? 'Défaut' : 'Avertissement') + ' · ' + (a.on ? 'présent' : 'disparu') + (a.d.k === 'defaut' ? (a.ack ? ', acquitté' : ', à acquitter') : '')));
          if (!a.ack) { const b = mk('button', null, 'Acquitter'); b.dataset.hmi = 'ack'; b.dataset.k = String(a.k); b.setAttribute('aria-label', 'Acquitter : ' + a.d.l); r.appendChild(b); }
          al.appendChild(r);
        });
        const lost = h.a.filter((d, k) => A[k] && A[k][1] === '0').map((d) => d.v);
        if (lost.length) al.appendChild(mk('p', 'hmi-miss', 'Sans variable dans le programme chargé : ' + lost.join(', ') + '.'));
      }
    } else if (hmiTab === 'jr') {
      const J = L.filter((f) => f[0] === 'J'), key = J.length + '|' + (J[0] || []).join();
      if (hmiJrn !== key) {
        hmiJrn = key; const jr = $('hmiJr'); jr.textContent = '';
        if (!J.length) jr.appendChild(mk('p', 'hmi-none', 'Rien pour l\'instant : chaque alarme y laissera son apparition, son acquittement et sa disparition.'));
        J.forEach((f, j) => { const d = h.a[num(f[2])]; if (!d) return; const r = mk('div', 'hmi-j e' + num(f[3]) + (j % 2 ? ' alt' : '')); r.append(mk('span', 'mono hmi-t', hmiTime(num(f[1]))), mk('span', 'hmi-e', { 1: 'apparue', 2: 'disparue', 3: 'acquittée' }[num(f[3])] || ''), mk('span', 'hmi-x', d.l)); jr.appendChild(r); });
      }
    }
  }

  // ---------- En édition : composer l'écran ----------
  // Variables du programme chargé qui conviennent : w (l'écran l'écrit), type 'b' (vrai/faux), 'n' (nombre) ou '' (les deux)
  function hmiVars(w, type) {
    X.vars_dump(); const res = [], add = (n, b) => { if ((!type || (type === 'b') === b) && res.indexOf(n) < 0) res.push(n); };
    out().split('\n').forEach((l) => { const f = l.split('\t'); if (f.length < 3 || /#|(^|\.)_/.test(f[0])) return; if (f[1] === 'BOOL') add(f[0], true); else if (f[1] === 'INT' || f[1] === 'DINT') add(f[0], false); else if (!w) { add(f[0] + '.Q', true); if (/ET=/.test(f[2])) add(f[0] + '.ET', false); if (/CV=/.test(f[2])) add(f[0] + '.CV', false); } });
    if (!w) IO.forEach((d) => add(d.name, !d.int));
    return res;
  }
  const hmiNeed = (k) => (k === 'bouton' ? [true, 'b'] : k === 'choix' || k === 'reglage' ? [true, 'n'] : k === 'valeur' ? [false, 'n'] : [false, 'b']);
  // Crée une variable pour l'écran, dans le bloc de données DB_ECRAN du programme (créé au besoin). Rend son nom, ou ''.
  function hmiNewVar(k) {
    const T = hmiNeed(k)[1] === 'b' ? 'BOOL' : 'INT', pre = { voyant: 'VOYANT', valeur: 'VALEUR', reglage: 'REGLAGE', bouton: 'CMD', choix: 'CHOIX', defaut: 'AL', avert: 'AL' }[k];
    const text = src.value, W = atWords(text); let at = -1, end = -1;
    for (let i = 0; i < W.length; i++) if (atIsDef(W, i, text) && W[i].w === 'DATA_BLOCK' && W[i + 1].w === 'DB_ECRAN') { at = i; end = W.findIndex((x, j) => j > i && x.w === 'END_VAR'); break; }
    const used = new Set(at >= 0 && end > at ? W.slice(at, end).map((x) => x.w) : []); let n = 1; while (used.has(pre + n)) n++;
    const line = '  ' + pre + n + ' : ' + T + ';\n';
    let next;
    if (at >= 0) { if (end < at) return ''; next = text.slice(0, W[end].s) + line.replace(/^ {2}/, /\n[ \t]*$/.test(text.slice(0, W[end].s)) ? '  ' : '\n  ') + text.slice(W[end].s); }
    else { const m = /^(?:[ \t]*(?:\/\/[^\n]*)?\n)*/.exec(text)[0]; next = m + 'DATA_BLOCK DB_ECRAN\nVAR\n' + line + 'END_VAR\nBEGIN\nEND_DATA_BLOCK\n\n' + text.slice(m.length); }
    const was = src.value; src.value = next; const [ok] = compile(false);
    if (!ok) { src.value = was; compile(false); return ''; }
    return 'DB_ECRAN.' + pre + n;
  }
  function hmiEditDo(fn) { // une modification de l'écran, programme compris : un seul Annuler pour les deux
    const snap = snapAll(toText(scene)), depth = undo.length;
    const ok = edit(() => fn(hmiOf(scene)));
    if (ok) { if (undo.length > depth) undo.pop(); pushUndo(snap); }
    return ok;
  }
  function hmiAdd(k) {
    const h = hmiOf(scene), alarm = k === 'defaut' || k === 'avert', list = alarm ? h.a : h.i, max = alarm ? HMI_MAX.a : HMI_MAX.i;
    if (list.length >= max) { edMsg('Pas plus de ' + max + (alarm ? ' alarmes.' : ' éléments sur l\'écran.'), true); return; }
    const snap = snapAll(toText(scene)), depth = undo.length, [w, type] = hmiNeed(k), used = new Set(h.i.concat(h.a).map((x) => x.v));
    // Une variable du programme qui convient et pas encore à l'écran ; sinon on en crée une.
    // Une commande ou un réglage ne prend qu'une variable que le programme n'écrit pas lui-même : il l'écraserait.
    const wrote = (n) => new RegExp('(^|[^A-Z0-9_.])"?' + n.replace(/\./g, '"?\\.') + '\\s*:=', 'i').test(src.value);
    let v = hmiVars(w, type).find((n) => !used.has(n) && (alarm ? /(^|[._])(AL|DEF|FAUTE)/.test(n) : !w || !wrote(n))) || hmiNewVar(k);
    if (!v) v = hmiVars(w, type)[0];
    if (!v) { edMsg('Le programme contient une erreur : corrigez-la d\'abord, puis ajoutez cet élément.', true); return; }
    const n = list.length + 1;
    const x = alarm ? { k, v, l: 'Alarme ' + n } : { k, c: k === 'bouton' ? 'blanc' : 'vert', v, l: HMI_KINDS[k] + ' ' + n, lo: 0, hi: 100, ch: ['Non', 'Oui'] };
    if (edit(() => { list.push(x); })) { if (undo.length > depth) undo.pop(); pushUndo(snap); const q = $('hmiList').querySelector('[data-row="' + (alarm ? 'a' : 'i') + (n - 1) + '"] input'); if (q && atFine()) q.focus(); }
  }
  function buildHmiEdit() {
    const box = $('hmiList'); if (!box) return; box.textContent = ''; const h = hmiOf(scene);
    $('hmiTitle').value = h.t || '';
    const row = (x, j, list, tag) => {
      const alarm = tag === 'a', r = mk('div', 'row hmi-er'); r.dataset.row = tag + j;
      const lab = mk('span', 'hmi-ek', alarm ? 'Alarme' : HMI_KINDS[x.k]);
      const inp = mk('input'); inp.type = 'text'; inp.maxLength = alarm ? 80 : 30; inp.value = x.l; inp.className = 'hmi-el'; inp.setAttribute('aria-label', alarm ? 'Texte de l\'alarme' : 'Libellé');
      inp.addEventListener('change', () => { const v = hmiLbl(inp.value, inp.maxLength); if (!v) { inp.value = x.l; return; } hmiEditDo(() => { list[j].l = v; }); });
      const sel2 = mk('select', 'mono hmi-ev'); sel2.setAttribute('aria-label', 'Variable'); const [w, type] = hmiNeed(x.k), vars = hmiVars(w, type);
      if (vars.indexOf(x.v) < 0) { const o = mk('option', null, x.v + ' (absente)'); o.value = x.v; sel2.appendChild(o); }
      vars.forEach((n) => { const o = mk('option', null, n); o.value = n; sel2.appendChild(o); });
      const nw = mk('option', null, '＋ Nouvelle variable'); nw.value = '+'; sel2.appendChild(nw); sel2.value = x.v;
      sel2.addEventListener('change', () => { const snap = snapAll(toText(scene)), depth = undo.length, v = sel2.value === '+' ? hmiNewVar(x.k) : sel2.value; if (!v) { edMsg('Le programme contient une erreur : corrigez-la avant de créer une variable.', true); sel2.value = x.v; return; } if (edit(() => { list[j].v = v; })) { if (undo.length > depth) undo.pop(); pushUndo(snap); } });
      r.append(lab, inp, sel2);
      if (alarm) { const s = mk('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', 'Classe'); [['defaut', 'Défaut'], ['avert', 'Avertissement']].forEach(([k, t]) => { const b = mk('button', null, t); b.setAttribute('aria-pressed', String(x.k === k)); b.addEventListener('click', () => { if (x.k !== k) hmiEditDo(() => { list[j].k = k; }); }); s.appendChild(b); }); r.appendChild(s); }
      if (x.k === 'voyant' || x.k === 'bouton') { const cs = mk('select'); cs.setAttribute('aria-label', 'Couleur'); COLORS.forEach((c) => { const o = mk('option', null, c); o.value = c; cs.appendChild(o); }); cs.value = okColor(x.c); cs.addEventListener('change', () => hmiEditDo(() => { list[j].c = okColor(cs.value); })); r.appendChild(cs); }
      if (x.k === 'reglage') [['lo', 'Minimum'], ['hi', 'Maximum']].forEach(([key, t]) => { const n = mk('input', 'mono hmi-em'); n.type = 'text'; n.inputMode = 'numeric'; n.maxLength = 8; n.value = String(x[key]); n.setAttribute('aria-label', t); n.title = t; n.addEventListener('change', () => { const v = parseInt(n.value, 10); if (!Number.isFinite(v) || !hmiEditDo(() => { list[j][key] = v; })) n.value = String(x[key]); }); r.appendChild(n); });
      if (x.k === 'choix') { const c = mk('input', 'hmi-ec'); c.type = 'text'; c.maxLength = 110; c.value = x.ch.join(' | '); c.setAttribute('aria-label', 'Possibilités, séparées par |'); c.title = 'De 2 à 6 possibilités, séparées par |. La première vaut 0.'; c.addEventListener('change', () => { const v = c.value.split('|').map((q) => hmiLbl(q, 16)).filter(Boolean); if (v.length < 2 || v.length > 6) { edMsg('Un choix a de 2 à 6 possibilités, séparées par | (exemple : Arrêt | Auto | Manuel).', true); c.value = x.ch.join(' | '); return; } hmiEditDo(() => { list[j].ch = v; }); }); r.appendChild(c); }
      if (j) { const up = mk('button', null, '↑'); up.setAttribute('aria-label', 'Monter ' + x.l); up.title = 'Monter'; up.addEventListener('click', () => hmiEditDo(() => { const [q] = list.splice(j, 1); list.splice(j - 1, 0, q); })); r.appendChild(up); }
      const del = mk('button', 'danger', '✕'); del.title = 'Supprimer'; del.setAttribute('aria-label', 'Supprimer ' + x.l); del.addEventListener('click', () => hmiEditDo(() => { list.splice(j, 1); })); r.appendChild(del);
      box.appendChild(r);
    };
    h.i.forEach((x, j) => row(x, j, h.i, 'i')); h.a.forEach((x, j) => row(x, j, h.a, 'a'));
    if (!box.childElementCount) box.appendChild(mk('p', 'sub', 'Pas d\'écran pour l\'instant. Ajoutez un élément : s\'il manque une variable, elle est créée dans le programme (bloc de données DB_ECRAN).'));
  }
  $('hmiTitle').addEventListener('change', () => { const v = hmiLbl($('hmiTitle').value, 30); hmiEditDo((h) => { h.t = v; }); });
  document.querySelectorAll('#hmiAdd button').forEach((b) => b.addEventListener('click', () => hmiAdd(b.dataset.k)));

  // ---------- Un nom change : l'écran suit ----------
  // pairs : [ancien, nouveau], noms simples ou chemins (DB_LIGNE.VIT)
  const hmiMove = (v, [a, b]) => (v === a ? b : v.indexOf(a + '.') === 0 ? b + v.slice(a.length) : v);
  function hmiRename(pairs) {
    const h = hmiOf(scene); let n = 0;
    h.i.concat(h.a).forEach((x) => { const v = pairs.reduce(hmiMove, x.v); if (v !== x.v) { x.v = v; n++; } });
    return n;
  }
  // Noms changés dans l'atelier : appliqués à l'écran quand le programme est chargé. Ils sont gardés avec le brouillon
  // (page rechargée entre les deux), et revérifiés à la lecture comme à l'arrivée de la fenêtre détachée.
  const K_NOMS = 'learnio.atelier.noms.v1', HMI_NAME = /^(?=.{1,100}$)[A-Z_][A-Z0-9_]*(\.[A-Z_][A-Z0-9_]*)*$/;
  const hmiPairsOk = (a) => (Array.isArray(a) ? a.filter((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'string' && HMI_NAME.test(n))).slice(-60) : []);
  let atHmiPairs = [];
  try { atHmiPairs = hmiPairsOk(JSON.parse(store.get(K_NOMS) || '[]')); } catch (e) { /* illisible : on repart de rien */ }
  function hmiNote(pairs) { atHmiPairs = hmiPairsOk(atHmiPairs.concat(pairs)); store.set(K_NOMS, atHmiPairs.length ? JSON.stringify(atHmiPairs) : ''); }
  // Seuls les éléments dont la variable a disparu du programme suivent, vers un nom qui y existe : un renommage annulé
  // dans l'atelier, ou fait en plusieurs fois, retombe donc juste.
  function atHmiFollow() {
    const pairs = atHmiPairs; atHmiPairs = []; store.set(K_NOMS, '');
    if (!pairs.length) return;
    if (DET) { detPost({ t: 'noms', p: pairs }); return; } // l'usine est dans la fenêtre principale
    if (!hmiAny(scene.hmi)) return;
    const all = new Set(hmiVars(false, '')); let n = 0;
    scene.hmi.i.concat(scene.hmi.a).forEach((x) => {
      if (all.has(x.v)) return;
      const seen = [x.v];
      for (let k = 0; k < seen.length && seen.length < 200; k++) {
        if (all.has(seen[k])) { x.v = seen[k]; n++; return; }
        for (let j = pairs.length - 1; j >= 0; j--) { const v = hmiMove(seen[k], pairs[j]); if (seen.indexOf(v) < 0) seen.push(v); }
      }
    });
    if (n) sync();
  }
  // ---------- Tables des variables ----------
  let rows = [];
  const KIND_TXT = { bal: 'Balance : poids en grammes', code: 'Lecteur de code : 1 à 3, 0 sans caisse', lbas: 'Ascenseur en bas', lhaut: 'Ascenseur en haut', ta: 'Table tournante en position A', tb: 'Table tournante en position B',
    pfull: 'Palette pleine (4 caisses)', pn: 'Caisses sur la palette', lm: "Bande de l'ascenseur", lup: "Monter l'ascenseur (0 : descendre)", tm: 'Bande de la table tournante', trot: 'Tourner en position B (0 : position A)', pevac: 'Évacuer la palette', srcon: 'Autoriser les arrivées de caisses', tnb: 'Sonde de niveau bas (10 %)', tnh: 'Sonde de niveau haut (90 %)', tniv: 'Niveau mesuré : 0 à 27648 pour vide à plein', tve: "Vanne d'entrée", tvs: 'Vanne de sortie', tp: 'Pompe de vidange', las: 'Laser de distance : 0 à 27648 pour 0 à 5 m', pot: 'Potentiomètre : 0 à 27648', detat: "Mot d'état du variateur", dvit: 'Vitesse réelle : 16384 = 100 %',
    dcmd: 'Mot de commande du variateur', dcons: 'Consigne de vitesse : 16384 = 100 %', disp: 'Afficheur du pupitre', rentre: 'Vérin rentré', sorti: 'Vérin sorti à fond', btn: 'Bouton du pupitre', motor: 'Moteur de convoyeur', push: 'Sortir le vérin', stop: 'Lever la butée', lamp: 'Voyant du pupitre',
    aru: "Arrêt d'urgence (contact à ouverture : 1 au repos, 0 enfoncé)", door: 'Porte de sécurité (1 fermée, 0 ouverte)', immat: 'Barrière immatérielle (1 libre, 0 franchie)', dlock: 'Déverrouiller la porte (à 1, elle peut s\'ouvrir)', div: "Pivoter l'aiguillage (la caisse part sur le côté)", col: 'Couleur : 0 rien, 1 rouge, 2 vert, 3 bleu, 4 sans couleur', lflr: "Ascenseur arrêté à cet étage", ldn: "Descendre l'ascenseur (avec MONTE : aucun ou les deux = frein serré)",
    kr: 'Colonne lumineuse : rouge', ko: 'Colonne lumineuse : orange', kv: 'Colonne lumineuse : verte', ks: 'Colonne lumineuse : sonnerie' };
  // Petit bouton ✎ qui ouvre un champ pour renommer, sous la ligne.
  function renameBtn(cur, label, apply) {
    const b2 = mk('button', 'ic ren', '✎'); b2.setAttribute('aria-label', label); b2.title = label;
    b2.addEventListener('click', () => {
      const row = b2.closest('.io'), old = row.nextElementSibling;
      if (old && old.classList.contains('renbox')) { old.remove(); return; }
      const box = mk('div', 'renbox'), inp = mk('input', 'mono'), ok = mk('button', 'primary', 'Renommer'), msg = mk('p', 'sub');
      inp.type = 'text'; inp.maxLength = 24; inp.value = cur; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('autocapitalize', 'characters'); inp.setAttribute('aria-label', label);
      const say = (t, bad) => { msg.textContent = t; msg.className = bad ? 'err' : 'okmsg'; };
      // La table est reconstruite après un renommage : en cas de refus, on rouvre le champ sur la nouvelle ligne avec le message.
      const go = () => {
        const typed = inp.value;
        apply(typed, (t, bad) => {
          if (!bad) { box.remove(); $('varMsg').textContent = t; $('varMsg').className = 'okmsg'; return; }
          if (box.isConnected) { say(t, true); return; }
          const again = Array.from(document.querySelectorAll('#tab-vars .io')).find((r) => { const bb = r.querySelector('b'); return bb && bb.textContent === b2.closest('.io').querySelector('b').textContent; });
          const btn = again && again.querySelector('button.ren');
          if (!btn) { $('varMsg').textContent = t; $('varMsg').className = 'err'; return; }
          btn.click();
          const nb = again.nextElementSibling;
          if (nb && nb.classList.contains('renbox')) { nb.querySelector('input').value = typed; const m2 = nb.querySelector('p'); m2.textContent = t; m2.className = 'err'; }
        });
      };
      ok.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') box.remove(); });
      box.append(inp, ok, msg); row.after(box); inp.focus(); inp.select();
    });
    return b2;
  }
  // Commentaires des variables (table des mémentos, comme dans TIA) : gardés dans ce navigateur, revérifiés à la lecture.
  function cmtField(name) {
    const inp = mk('input', 'cmt'); inp.type = 'text'; inp.maxLength = 80; inp.value = comments[name] || ''; inp.placeholder = 'commentaire…'; inp.autocomplete = 'off';
    inp.setAttribute('aria-label', 'Commentaire de ' + name);
    inp.addEventListener('change', () => { const v = okCmt(inp.value); inp.value = v; if (v) comments[name] = v; else delete comments[name]; store.set(K_CMT, JSON.stringify(comments)); });
    return inp;
  }
  function buildTables() {
    $('ins').textContent = ''; $('outs').textContent = ''; rows = [];
    let ki = 0, kq = 0, wi = 0, wq = 0, kd = 0;
    $('drives').textContent = '';
    IO.forEach((v, i) => {
      // Adresses façon Siemens : bits %I0.0, %Q0.0 ; mots %IW64, %QW64 et suivants
      let addr;
      if (v.int) { const k = v.input ? wi++ : wq++; addr = (v.input ? '%IW' : '%QW') + (64 + 2 * k); }
      else { const k = v.input ? ki++ : kq++; addr = (v.input ? '%I' : '%Q') + (k >> 3) + '.' + (k & 7); }
      if (v.kind === 'dcmd') {
        const k = kd++, nm = v.name.replace(/_CMD$/, '');
        const b = mk('button', null, 'Mettre ' + nm + ' en défaut');
        b.addEventListener('click', () => X.drive_trip(k));
        $('drives').appendChild(b);
      }
      const part = scene.parts[v.part];
      const desc = v.kind === 'sens' ? (part ? sensName(part) : 'Capteur optique') : KIND_TXT[v.kind] || '';
      const row = mk('div', 'io'), nm = mk('div', 'nm');
      nm.append(mk('b', 'mono', v.name), mk('small', null, addr + ' · ' + desc), cmtField(v.name));
      const owner = scene.parts[v.part];
      if (owner && owner.name) row.appendChild(renameBtn(owner.name, v.name !== owner.name ? v.name + ' vient de ' + owner.name + ' : renommer ' + owner.name : 'Renommer ' + v.name, (nv, say) => renamePart(v.part, nv, say)));
      if (v.int) { // un mot : valeur affichée en clair, forçage par saisie
        row.classList.add('w');
        const val = mk('span', 'valw mono', '0');
        const inp = mk('input', 'mono'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 6; inp.placeholder = 'valeur';
        inp.setAttribute('aria-label', 'Valeur à forcer pour ' + v.name);
        const bt = mk('button', null, 'Forcer'); bt.setAttribute('aria-pressed', 'false');
        const apply = (on) => { const n = parseInt(inp.value, 10); if (on && !(n >= -32768 && n <= 65535)) { inp.value = ''; return; } X.set_force_int(i, on ? 1 : 0, on ? n : 0); };
        bt.addEventListener('click', () => apply(bt.getAttribute('aria-pressed') !== 'true'));
        inp.addEventListener('change', () => { if (bt.getAttribute('aria-pressed') === 'true') apply(true); });
        const f = mk('div', 'forcew'); f.append(inp, bt);
        row.append(nm, val, f);
        $(v.input ? 'ins' : 'outs').appendChild(row);
        rows.push({ val, int: true, bt, hex: v.kind === 'dcmd' || v.kind === 'detat' });
        return;
      }
      const val = mk('span', 'val mono', '0');
      const f = mk('div', 'force'); f.setAttribute('role', 'group'); f.setAttribute('aria-label', 'Forçage de ' + v.name);
      const fb = ['—', '0', '1'].map((t, m) => {
        const bt = mk('button', 'mono', t);
        bt.setAttribute('aria-label', m === 0 ? 'Ne pas forcer ' + v.name : 'Forcer ' + v.name + ' à ' + t);
        bt.addEventListener('click', () => X.set_force(i, m));
        f.appendChild(bt); return bt;
      });
      row.append(nm, val, f);
      $(v.input ? 'ins' : 'outs').appendChild(row);
      rows.push({ val, fb });
    });
    const fg = $('fGuess'); fg.textContent = '';
    IO.forEach((d, i) => { if (FTXT[d.kind]) { const o = mk('option', null, (d.kind === 'dcmd' ? d.name.replace(/_CMD$/, '') + ' (variateur)' : d.name + ' (' + (KIND_TXT[d.kind] || 'capteur').toLowerCase() + ')')); o.value = String(i); fg.appendChild(o); } });
    $('drivesBox').hidden = !$('drives').childElementCount;
    for (const id of ['ins', 'outs']) if (!$(id).childElementCount) $(id).appendChild(mk('p', 'sub', 'Aucune pour le moment.'));
  }

  // ---------- Pupitre ----------
  let lamps = [], arus = [];
  // Bouton à impulsion : à 1 tant qu'on le tient (pupitre et écran opérateur). put(1 ou 0) transmet au cœur.
  function holdButton(b, put) {
    let t0 = 0, timer = 0, held = false;
    const down = () => { if (held || b.disabled) return; held = true; clearTimeout(timer); t0 = performance.now(); put(1); b.classList.add('down'); };
    const up = () => {
      if (!held) return; held = false;
      // Un appui très bref reste visible au moins 150 ms, pour que l'automate le voie.
      timer = setTimeout(() => { put(0); b.classList.remove('down'); }, Math.max(0, 150 - (performance.now() - t0)));
    };
    b.addEventListener('pointerdown', (e) => { try { b.setPointerCapture(e.pointerId); } catch (x) { /* sans capture */ } down(); });
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); down(); } });
    b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
    b.addEventListener('blur', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const COLORS = ['vert', 'rouge', 'jaune', 'bleu', 'blanc'];
  const okColor = (c) => (COLORS.includes(c) ? c : 'blanc');
  const potVals = {};
  let disps = [];
  // Panneau des arrivées de caisses (en simulation) : réglages en marche, compteur, bouton « une caisse ».
  let srcCounts = [];
  function buildSrcPanel() {
    const box = $('srcPanel'); box.textContent = ''; srcCounts = [];
    const srcs = scene.parts.filter((q) => q.t === 'src');
    box.hidden = !srcs.length;
    if (!srcs.length) return;
    const det = mk('details'); det.open = store.get('learnio.arrivees.ouvert') === '1';
    det.addEventListener('toggle', () => store.set('learnio.arrivees.ouvert', det.open ? '1' : '0'));
    const sm = mk('summary', null, srcs.length > 1 ? 'Arrivées de caisses (' + srcs.length + ')' : 'Arrivée de caisses'); det.appendChild(sm);
    srcs.forEach((p, k) => {
      const card = mk('div', 'srccard'), head = mk('div', 'row');
      const cnt = mk('span', 'sub mono', '0 sortie'); srcCounts.push(cnt);
      const one = mk('button', null, 'Une caisse'); one.dataset.src = 'drop'; one.setAttribute('aria-label', 'Faire tomber une caisse, arrivée ' + (k + 1));
      // La caisse demandée tombe dès que la place est libre devant l'arrivée : si rien ne tombe tout de suite, on le dit
      // (sinon le bouton semblerait mort). Lecture seule de l'état : combien de caisses, et combien près de l'arrivée.
      const say = mk('p', 'sub'); say.setAttribute('role', 'status'); say.hidden = true;
      const boxes = () => { const st2 = state(), nb = Math.min(24, Math.round(st2[5])); let near = 0; for (let b = 0; b < nb; b++) { const o = ST.BOXES + b * ST.BF; if (Math.hypot(st2[o] - p.x, st2[o + 1] - p.y) < 1.4) near++; } return [nb, near]; };
      one.addEventListener('click', () => {
        const [n0, c0] = boxes(); X.drop_box(k); say.hidden = true;
        setTimeout(() => {
          if (!say.isConnected) return;
          const [n1, c1] = boxes(); if (n1 > n0 || c1 > c0) return;
          say.textContent = paused ? 'Simulation en pause : la caisse tombera à la reprise.' : document.querySelector('.aru.down') ? 'Arrêt d\'urgence enfoncé ou porte ouverte : la caisse tombera quand la puissance reviendra.' : n1 >= 24 ? 'Il y a déjà 24 caisses dans l\'usine : la caisse tombera quand l\'une d\'elles sera sortie.' : 'Pas de place devant l\'arrivée pour l\'instant : la caisse tombera dès qu\'elle se libère.';
          say.hidden = false;
        }, 450);
      });
      head.append(mk('b', null, 'Arrivée ' + (k + 1) + ' · ' + ({ carton: 'carton', metal: 'métal', mix: 'mélange' }[p.kind] || '') + (p.name ? ' · commandée par ' + p.name : '')), cnt, one);
      card.append(head, say);
      srcControls(card, p, k, false);
      det.appendChild(card);
    });
    box.appendChild(det);
  }
  // Libellé du bouton d'une porte ou d'une barrière immatérielle sur le pupitre.
  const DOOR_TXT = (p, open, locked) => (p.kind === 'immat' ? (open ? 'Barrière franchie' : 'Barrière libre') : open ? 'Porte ouverte' : p.kind === 'verrou' && locked ? 'Porte verrouillée' : 'Porte fermée');
  // Porte verrouillée : le bouton dit non (il tremble un instant) au lieu de ne rien faire.
  let sayTimer = 0, sayFor = null; // sayFor : le bouton de porte dont parle le message du pupitre
  function flash(b, name) {
    b.classList.remove('refus'); void b.offsetWidth; b.classList.add('refus');
    const s = $('deskSay'); s.textContent = name + ' est verrouillée. Elle se libère quand le programme met ' + name + '_DEV à 1.'; s.hidden = false;
    sayFor = b; clearTimeout(sayTimer); sayTimer = setTimeout(() => { s.hidden = true; sayFor = null; }, 5000);
  }
  function buildDesk() {
    $('deskBtns').textContent = ''; $('deskLamps').textContent = ''; lamps = []; disps = []; arus = []; $('deskSay').hidden = true; sayFor = null;
    let nb = 0, np = 0;
    scene.parts.forEach((p) => {
      if (p.t === 'door') {
        // Porte de sécurité : un appui l'ouvre, un autre la referme (comme si on entrait dans la zone).
        // Barrière immatérielle : un appui la franchit, un autre la libère. Porte à verrou : le cœur refuse de l'ouvrir tant qu'elle est verrouillée.
        const k = nb++, box = mk('div', 'pb wide'), b = mk('button', 'door', DOOR_TXT(p, false, true)); // wide : le bouton de porte est plus large que les autres
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => {
          const open = b.classList.contains('down');
          if (!open && b.classList.contains('locked')) { flash(b, p.name); return; }
          X.set_button(k, open ? 0 : 1);
        });
        box.append(b, mk('span', 'mono', p.name)); $('deskBtns').appendChild(box);
        arus.push({ el: b, i: ioIndex(p.name), door: p });
      } else if (p.t === 'aru') {
        // Arrêt d'urgence coup de poing : un appui l'enfonce et il y reste ; un second appui le réarme (on le tire).
        const k = nb++, box = mk('div', 'pb'), b = mk('button', 'aru');
        b.setAttribute('aria-label', "Arrêt d'urgence " + p.name + ' : appuyer pour enfoncer, appuyer encore pour réarmer');
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => X.set_button(k, b.classList.contains('down') ? 0 : 1));
        box.append(b, mk('span', 'mono', p.name)); $('deskBtns').appendChild(box);
        arus.push({ el: b, i: ioIndex(p.name) });
      } else if (p.t === 'btn') {
        const box = mk('div', 'pb'), b = mk('button', 'push c-' + okColor(p.color));
        b.setAttribute('aria-label', 'Bouton ' + p.name);
        const k = nb++; holdButton(b, (on) => X.set_button(k, on));
        box.append(b, mk('span', 'mono', p.name)); $('deskBtns').appendChild(box);
      } else if (p.t === 'lamp') {
        const box = mk('div', 'pb'), l = mk('div', 'lamp c-' + okColor(p.color));
        box.append(l, mk('span', 'mono', p.name)); $('deskLamps').appendChild(box);
        lamps.push({ el: l, i: ioIndex(p.name) });
      } else if (p.t === 'pot') {
        const k = np++, box = mk('div', 'potbox'), sl = mk('input'), lab = mk('span', 'mono');
        sl.type = 'range'; sl.min = '0'; sl.max = '27648'; sl.step = '1';
        sl.value = String(potVals[p.name] != null ? potVals[p.name] : 13824);
        sl.setAttribute('aria-label', 'Potentiomètre ' + p.name);
        const set = () => { const v = Math.max(0, Math.min(27648, parseInt(sl.value, 10) || 0)); potVals[p.name] = v; X.set_analog(k, v); lab.textContent = p.name + ' ' + Math.round(v / 276.48) + ' %'; };
        sl.addEventListener('input', set); set();
        box.append(sl, lab); $('deskBtns').appendChild(box);
      } else if (p.t === 'disp') {
        const box = mk('div', 'pb'), d = mk('div', 'dispv mono', '0');
        box.append(d, mk('span', 'mono', p.name)); $('deskLamps').appendChild(box);
        disps.push({ el: d, i: ioIndex(p.name) });
      }
    });
    if (scene.parts.some((p) => p.t === 'light')) { const box = mk('div', 'pb'); box.append(soundBtn(), mk('span', null, 'Sonnerie')); $('deskLamps').appendChild(box); }
  }
  function buildDeskList() {
    const box = $('deskList'); box.textContent = '';
    scene.parts.forEach((p, i) => {
      if (p.x != null) return;
      const row = mk('div', 'row');
      row.appendChild(mk('span', null, { btn: 'Bouton', lamp: 'Voyant', pot: 'Potentiomètre', disp: 'Afficheur', aru: "Arrêt d'urgence" }[p.t] || ''));
      const cs = mk('select'); cs.setAttribute('aria-label', 'Couleur');
      COLORS.forEach((c) => { const o = mk('option', null, c); o.value = c; cs.appendChild(o); });
      cs.value = okColor(p.color);
      cs.hidden = p.t !== 'btn' && p.t !== 'lamp';
      cs.addEventListener('change', () => edit(() => { scene.parts[i].color = cs.value; }));
      const inp = mk('input', 'mono'); inp.type = 'text'; inp.maxLength = 20; inp.value = p.name; inp.spellcheck = false;
      inp.setAttribute('aria-label', 'Nom'); inp.setAttribute('autocapitalize', 'characters'); inp.setAttribute('autocomplete', 'off');
      inp.addEventListener('change', () => { if (!renamePart(i, inp.value, edMsg)) inp.value = scene.parts[i] ? scene.parts[i].name : inp.value; });
      const del = mk('button', 'danger', 'Supprimer');
      del.addEventListener('click', () => edit(() => { scene.parts.splice(i, 1); sel = -1; }));
      row.append(cs, inp, del); box.appendChild(row);
    });
    if (!box.childElementCount) box.appendChild(mk('p', 'sub', 'Le pupitre est vide.'));
  }

  // ---------- Éditeur (placement libre, comme en CAO) ----------
  const TOOLS = [['sel', 'Sélection', '#9aa4b2'], ['move', 'Déplacer la vue', '#e6e9ed'], ['conv', 'Convoyeur', '#465160'], ['courbe', 'Convoyeur courbe', '#5f6873'], ['src', 'Arrivée de caisses', '#3a4c63'], ['bin', 'Bac', '#2b3a48'],
    ['push', 'Vérin', '#66727f'], ['opt', 'Capteur optique', '#4ccb7f'], ['ind', 'Capteur inductif', '#5aa9ff'], ['las', 'Capteur laser', '#ff6b5e'], ['stop', 'Butée', '#f2b53a'], ['vfd', 'Variateur', '#d9a43a'], ['tank', 'Citerne', '#5aa9ff'],
    ['lift', 'Ascenseur', '#8f9aa7'], ['turn', 'Table tournante', '#7d8793'], ['pal', 'Palettiseur', '#b88a4a'], ['bal', 'Balance', '#c3cad4'], ['code', 'Lecteur de code', '#ff6b5e'], ['col', 'Capteur de couleur', '#d64541'], ['div', 'Aiguillage', '#f2b53a'], ['door', 'Porte de sécurité', '#f2c200'], ['immat', 'Barrière immatérielle', '#ff6b5e'],
    ['light', 'Colonne lumineuse', '#4ccb7f'], ['deco', 'Décor', '#f2c200'], ['erase', 'Gomme', '#ff6b5e']]
    .concat(Object.keys(SENS_TYPES).map((k) => [k, SENS_TYPES[k].nom, SENS_TYPES[k].couleur])); // genres de capteurs en données
  let tool = 'sel', toolAng = 0, decoKind = 'barriere';
  // Liste des composants à gauche de l'usine (mode Édition), rangée par familles ; une ligne sur deux un peu plus claire.
  const GROUPS = [['Outils', ['sel', 'move', 'erase']], ['Convoyeurs', ['conv', 'courbe', 'src', 'bin', 'div', 'lift', 'turn', 'pal']],
    ['Capteurs', ['opt'].concat(Object.keys(SENS_TYPES), ['ind', 'las', 'bal', 'code', 'col'])], ['Actionneurs', ['push', 'stop', 'vfd', 'light']], ['Sécurité', ['door', 'immat']], ['Autres', ['tank', 'deco']]];
  const TOOL_BY = {}; TOOLS.forEach((t) => { TOOL_BY[t[0]] = t; });
  GROUPS.forEach(([title, ids]) => {
    $('tools').appendChild(mk('h3', null, title));
    ids.forEach((id, k) => {
      const [, label, color] = TOOL_BY[id], b = mk('button', k % 2 ? 'alt' : null), sw = mk('i'); sw.style.background = color;
      b.append(sw, mk('span', null, label)); b.dataset.tool = id; b.setAttribute('aria-pressed', id === tool);
      b.addEventListener('click', () => setTool(id));
      $('tools').appendChild(b);
    });
  });
  const HINTS = { move: 'Un doigt déplace la vue. Deux doigts : zoomer et tourner.', sel: 'Pour ajouter une pièce, glissez-la depuis le catalogue jusque dans l\'usine (ou touchez-la, puis touchez l\'usine). Touchez une pièce pour la régler, glissez-la pour la déplacer (elle emmène ses capteurs). Glissez sur le sol pour sélectionner une zone. Deux doigts ou clic droit : déplacer la vue. Clavier : flèches, R (tourner), Suppr, Ctrl+C, Ctrl+V, Ctrl+D.',
    conv: 'Glissez du début à la fin du convoyeur : il prend la longueur tracée. Partez du bout d\'un convoyeur pour continuer la ligne (même moteur). Un simple toucher pose un convoyeur de 1 m (dans le prolongement, près du bout d\'un autre).',
    courbe: 'Touchez le bout d\'un convoyeur pour y accrocher une courbe de 90° (rayon 1 m) : touchez un peu à droite ou à gauche du bout pour le sens du virage. Elle peut partir de la sortie ou arriver à l\'entrée. Rayon, angle et sens se règlent dans la fiche.',
    deco: 'Barrière, rayonnage, armoire, cône ou marquage au sol : choisissez dans le réglage de la pièce posée. Le marquage peut passer sous les machines.', erase: 'Touchez les pièces à retirer. Deux doigts : déplacer la vue.' };
  function toolHint() { $('toolHint').textContent = HINTS[tool] || 'Un aperçu montre la pièce avant de la poser : vert, c\'est possible ; rouge, non. Au doigt, glissez puis lâchez pour poser. Touche R ou bouton « Angle » : tourner la pièce.'; }
  toolHint();
  const setAng = (a) => { toolAng = wrapDeg(a); $('rotLbl').textContent = fnum(toolAng) + '°'; };
  setAng(0);
  $('bRot').addEventListener('click', () => { setAng(toolAng + snapAng); if (ghost && lastPt) setGhost(lastPt); });
  // Accrochage : choix gardés dans ce navigateur
  SNAPS.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; $('snapLen').appendChild(o); });
  ASNAPS.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; $('snapAng').appendChild(o); });
  $('snapLen').value = String(snapLen); $('snapAng').value = String(snapAng);
  $('snapLen').addEventListener('change', () => { snapLen = parseFloat(okSnap($('snapLen').value, SNAPS, '0.5')); store.set('learnio.accroche', String(snapLen)); });
  $('snapAng').addEventListener('change', () => { snapAng = parseFloat(okSnap($('snapAng').value, ASNAPS, '90')); store.set('learnio.accroche.angle', String(snapAng)); });
  // Raccourcis de l'éditeur (hors des champs de saisie)
  document.addEventListener('keydown', (e) => {
    if (mode !== 'edit' || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    const step = snapLen > 0 ? snapLen : 0.1, arrows = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
    if (!mod && k === 'r') { if (tool === 'sel' && rotateSel(e.shiftKey ? -1 : 1)) return; setAng(toolAng + (e.shiftKey ? -1 : 1) * snapAng); if (lastPt) setGhost(lastPt); }
    else if (!mod && arrows[k] && tool === 'sel' && selection().length) { e.preventDefault(); const base = selection(); doMove(withRiders(base), arrows[k][0], arrows[k][1], base); }
    else if (!mod && (k === 'delete' || k === 'backspace') && selection().length) { e.preventDefault(); deleteSel(); }
    else if (mod && k === 'c' && selection().length) { e.preventDefault(); copySel(); }
    else if (mod && k === 'v' && clip) { e.preventDefault(); setTool('paste'); }
    else if (mod && k === 'd' && selection().length) { e.preventDefault(); if (copySel()) setTool('paste'); }
    else if (k === 'escape' && (tool !== 'sel' || selection().length)) { e.stopImmediatePropagation(); setTool('sel'); setSelection([]); }
  });

  // Position du pointeur dans le canevas, en pixels « de base » (taille calculée par layout).
  function local(ev) { const r = cv.getBoundingClientRect(), f = view.cssW / (r.width || 1); return [(ev.clientX - r.left) * f, (ev.clientY - r.top) * f]; }
  // Position à l'écran d'un point du sol, en mètres (pour les tests automatiques : lecture seule).
  cv.learnioPos = (x, y, z) => {
    const q = P(x, y, z || 0), r = cv.getBoundingClientRect(), f = (r.width || 1) / (view.cssW || 1);
    return [r.left + ((q[0] - view.minX) * view.scale * cam.zoom + cam.px) * f, r.top + ((q[1] - view.minY) * view.scale * cam.zoom + cam.py) * f];
  };
  // Point du sol sous le pointeur, en mètres (la vue 2D est un plan vu de dessus).
  function worldAt(ev) {
    const l = local(ev);
    const wx = (l[0] - cam.px) / cam.zoom / view.scale + view.minX, wy = (l[1] - cam.py) / cam.zoom / view.scale + view.minY;
    const g0 = invV(wx / U, wy / U);
    return g0[0] < 0 || g0[1] < 0 || g0[0] > scene.w || g0[1] > scene.h ? null : { x: g0[0], y: g0[1] };
  }
  const TYPE_TXT = { door: 'Porte de sécurité', div: 'Aiguillage', light: 'Colonne lumineuse', deco: 'Décor', aru: "Arrêt d'urgence", conv: 'Convoyeur', courbe: 'Convoyeur courbe', src: 'Arrivée de caisses', bin: 'Bac', push: 'Vérin', sens: 'Capteur', stop: 'Butée', vfd: 'Variateur de vitesse', tank: 'Citerne', lift: 'Ascenseur', turn: 'Table tournante', pal: 'Palettiseur' };
  const LEVELS = ['bas', 'milieu', 'haut'], LVL_TXT = { bas: 'basse', milieu: 'moyenne', haut: 'haute' };
  const SENS = new Set(['opt', 'ind', 'las', 'bal', 'code', 'col'].concat(Object.keys(SENS_TYPES)));
  const CELL = (k) => sensTor(k) || k === 'las'; // capteurs qui peuvent changer de genre sur place
  const MAXN = { tank: 4, door: 4, lift: 6, turn: 6, pal: 6, light: 6 };
  // Bout de bande le plus proche (à 0,6 m au plus) : pour continuer une ligne.
  function nearEnd(pt, onlyOut) {
    let best = null, bd = 0.6;
    for (const e of beltEnds()) { if (onlyOut && !e.end) continue; const d = Math.hypot(e.x - pt.x, e.y - pt.y); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  // Point de pose sur une bande : sur la ligne du milieu ; sur une bande droite, le long de la bande au pas d'accrochage.
  function snapAlong(host, pt) {
    if (host.mach || host.curve || !(snapLen > 0)) return [host.x, host.y];
    const p = host.p, L = p.len || 1, [a] = localOf(p, pt.x, pt.y), from = a + L / 2, s2 = Math.max(0, Math.min(L, Math.round(from / snapLen) * snapLen));
    return worldOf(p, s2 - L / 2, 0);
  }
  // Ce que l'outil poserait au point pt (en mètres). `to` : fin du tracé d'un convoyeur. Renvoie { specs, note } ou un message.
  function specFor(pt, to) {
    const P0 = { x: snapV(pt.x), y: snapV(pt.y) };
    if (tool === 'conv') {
      const e = convFrom ? convFrom.end : nearEnd(pt, true);
      // Un simple toucher : 1 m, centré sur le point (ou dans le prolongement d'un bout de bande tout proche).
      const C = convFrom && !convFrom.end ? convFrom.p : P0; // point touché (déjà accroché)
      const S = convFrom && (to || convFrom.end) ? convFrom.p : e ? { x: e.x, y: e.y } : { x: C.x - Math.cos(toolAng * D2R) * 0.5, y: C.y - Math.sin(toolAng * D2R) * 0.5 };
      const z = e ? e.z : 0, name = e ? e.name : freeName('M');
      let a = e ? e.a : toolAng, len = 1;
      if (to) {
        const vx = to.x - S.x, vy = to.y - S.y, d = Math.hypot(vx, vy);
        if (d >= 0.3) { a = snapA(Math.atan2(vy, vx) * R2D); len = Math.max(0.5, Math.min(20, snapLen > 0 ? Math.max(snapLen, Math.round((vx * Math.cos(a * D2R) + vy * Math.sin(a * D2R)) / snapLen) * snapLen) : Math.round((vx * Math.cos(a * D2R) + vy * Math.sin(a * D2R)) * 100) / 100)); }
      }
      const c = { x: S.x + Math.cos(a * D2R) * len / 2, y: S.y + Math.sin(a * D2R) * len / 2 };
      return { specs: [{ t: 'conv', x: Math.round(c.x * 1000) / 1000, y: Math.round(c.y * 1000) / 1000, z, a, name, len, rol: false }], note: 'Convoyeur de ' + fnum(len).replace('.', ',') + ' m à ' + fnum(a) + '°' };
    }
    if (tool === 'courbe') {
      // Près de la sortie d'une bande : la courbe part de là ; près de son entrée : la courbe y arrive.
      // Le côté touché (à gauche ou à droite du bout) choisit le sens du virage.
      const e = nearEnd(pt, false), name = e ? e.name : freeName('M');
      if (!e) return { specs: [{ t: 'courbe', x: P0.x, y: P0.y, z: 0, a: toolAng, name, r: 1, sw: 90 }] };
      const run = e.end ? e.a : wrapDeg(e.a + 180), side = -(pt.x - e.x) * Math.sin(run * D2R) + (pt.y - e.y) * Math.cos(run * D2R);
      const sw = side < -0.08 ? -90 : 90;
      if (e.end) return { specs: [{ t: 'courbe', x: e.x, y: e.y, z: e.z, a: run, name, r: 1, sw }], note: 'Virage à ' + (sw > 0 ? 'droite' : 'gauche') + ' (touchez de l\'autre côté du bout pour l\'autre sens)' };
      const a0 = wrapDeg(run - sw), q = { x: 0, y: 0, a: a0, r: 1, sw }, ex = curvePt2(curveGeo(q), 1, 0);
      return { specs: [{ t: 'courbe', x: Math.round((e.x - ex[0]) * 1000) / 1000, y: Math.round((e.y - ex[1]) * 1000) / 1000, z: e.z, a: a0, name, r: 1, sw }], note: 'Virage à ' + (sw > 0 ? 'droite' : 'gauche') + ' qui arrive sur ce convoyeur' };
    }
    if (tool === 'erase') {
      // Des capteurs, butées… à cet endroit : la gomme les retire tous d'un coup, et laisse la bande. Sinon la pièce et ce qui est posé dessus.
      const h = hitsAt(pt.x, pt.y);
      if (!h.length) return { specs: [] };
      const kill = OVER.has(scene.parts[h[0]].t) ? h.filter((i) => OVER.has(scene.parts[i].t)) : withRiders([h[0]]);
      return { specs: kill.map((i) => scene.parts[i]), kill };
    }
    if (tool === 'paste') { const pl = pastePlan(P0); return pl ? { specs: pl.specs } : { specs: [] }; }
    if (SENS.has(tool) || tool === 'stop' || tool === 'div' || tool === 'vfd') {
      const machOk = sensTor(tool) && !(SENS_TYPES[tool] && SENS_TYPES[tool].portee), host = beltAt(pt.x, pt.y, machOk);
      const t = SENS.has(tool) ? 'sens' : tool;
      if (!machOk && SENS.has(tool)) { const m = beltAt(pt.x, pt.y, true); if (m && m.mach) return { specs: [{ t, kind: tool, x: m.x, y: m.y, z: m.z, a: m.ang }], bad: 'Sur un ascenseur ou une table tournante, seulement une cellule ou un capteur inductif, sans portée.' }; }
      if (!host) return { specs: [{ t, kind: tool, x: pt.x, y: pt.y, z: 0, a: toolAng }], bad: machOk ? 'Ce capteur se pose sur un convoyeur, un ascenseur ou une table tournante.' : 'Cette pièce se pose sur un convoyeur.' };
      const x = snapAlong(host, pt), y = x[1];
      const sp = { t, x: Math.round(x[0] * 1000) / 1000, y: Math.round(y * 1000) / 1000, z: host.z, a: host.ang, mach: !!host.mach };
      if (t === 'sens') {
        sp.kind = tool; sp.nf = false; sp.lvl = 'bas'; sp.reach = SENS_TYPES[tool] ? SENS_TYPES[tool].portee || 0 : 0; sp.mat = ''; sp.col = ''; sp.name = freeName(SENS_TYPES[tool] ? SENS_TYPES[tool].pref : tool === 'las' ? 'LASER' : tool === 'bal' ? 'POIDS' : tool === 'col' ? 'COUL' : tool === 'code' ? 'CODE' : 'S');
        // Cellules superposées : à la première hauteur libre
        const near = scene.parts.filter((q) => q.t === 'sens' && Math.abs(q.x - sp.x) < 0.3 && Math.abs(q.y - sp.y) < 0.3 && Math.abs((q.z || 0) - sp.z) < 0.3);
        const r0 = { specs: [sp] }, oneKind = near.length === 1 && near[0].kind !== tool && CELL(near[0].kind) && CELL(tool);
        if (near.length && !oneKind) {
          if (host.mach) r0.bad = 'Cette plate-forme a déjà son capteur.';
          else if (['bal', 'code', 'col'].indexOf(tool) >= 0 || near.some((q) => ['bal', 'code', 'col'].indexOf(q.kind) >= 0)) r0.bad = 'Une balance, un lecteur de code ou un capteur de couleur se pose seul à son endroit.';
          else if (tool === 'las' || near.some((q) => q.kind === 'las')) r0.bad = 'Le laser se pose seul à son endroit.';
          else { const l = LEVELS.find((v) => !near.some((q) => (q.lvl || 'bas') === v)); if (l) sp.lvl = l; else r0.bad = 'Cet endroit a déjà ses trois cellules : basse, moyenne et haute.'; }
        }
        if (r0.bad) return r0;
      } else if (t === 'div') { sp.name = freeName('AIG'); sp.side = 'droite'; }
      else if (t === 'vfd') { sp.name = freeName('VF'); sp.ramp = 2000; }
      else sp.name = freeName('B');
      return { specs: [sp] };
    }
    const sp = { t: tool, x: P0.x, y: P0.y, z: 0, a: toolAng };
    if (tool === 'src') sp.kind = 'carton';
    else if (tool === 'lift' || tool === 'turn') { sp.name = freeName(tool === 'lift' ? 'ASC' : 'TT'); if (tool === 'lift') sp.floors = 2; }
    else if (tool === 'pal') sp.name = freeName('PAL');
    else if (tool === 'tank') sp.name = freeName('CUVE');
    else if (tool === 'push') sp.name = freeName('V');
    else if (tool === 'light') sp.name = freeName('COL');
    else if (tool === 'door') { sp.name = freeName('PORTE'); sp.kind = ''; }
    else if (tool === 'immat') { sp.t = 'door'; sp.kind = 'immat'; sp.name = freeName('BI'); } // barrière immatérielle : une porte sans battant
    else if (tool === 'deco') sp.kind = decoKind;
    return { specs: [sp] };
  }
  // Aperçu au point pt : le cœur dit si c'est permis.
  let lastPt = null;
  function setGhost(pt, to) {
    lastPt = pt;
    if (!pt || !places()) { ghost = null; return; }
    const r = specFor(pt, to);
    if (tool === 'erase') { ghost = r.specs.length ? { specs: r.specs, ok: false } : null; return; }
    if (!r.specs.length) { ghost = null; return; }
    const err = r.bad || checkParts(scene.parts.concat(r.specs));
    ghost = { specs: r.specs, ok: !err, err, note: r.note, line: convFrom && to ? [convFrom.p.x, convFrom.p.y, to.x, to.y] : null };
  }
  function applyTool(pt, to) {
    if (tool === 'move' || !pt) return;
    multi = [];
    if (tool === 'paste') { doPaste({ x: snapV(pt.x), y: snapV(pt.y) }); return; }
    if (tool === 'sel') { // un toucher : la pièce sous le doigt (plusieurs : chacune son tour)
      const here = hitsAt(pt.x, pt.y);
      sel = here.length ? here[(here.indexOf(sel) + 1) % here.length] : -1;
      refreshInspector(); edMsg(''); return;
    }
    const r = specFor(pt, to);
    if (tool === 'erase') { if (!r.specs.length) return; const kill = r.kill.slice(); edit(() => { kill.sort((a, b) => b - a).forEach((i) => scene.parts.splice(i, 1)); sel = -1; }); return; }
    if (r.bad) { edMsg(r.bad, true); return; }
    const t = r.specs[0].t;
    if (MAXN[t] && scene.parts.filter((q) => q.t === t).length >= MAXN[t]) { edMsg('Pas plus de ' + MAXN[t] + ' pièces de ce genre.', true); return; }
    // Un capteur d'un autre genre au même endroit : on change son genre (comme avant)
    const sp = r.specs[0];
    if (t === 'sens' && sp.kind !== 'bal' && sp.kind !== 'code' && sp.kind !== 'col') {
      const near = scene.parts.map((q, i) => i).filter((i) => scene.parts[i].t === 'sens' && Math.abs(scene.parts[i].x - sp.x) < 0.3 && Math.abs(scene.parts[i].y - sp.y) < 0.3 && Math.abs((scene.parts[i].z || 0) - sp.z) < 0.3);
      if (near.length === 1 && scene.parts[near[0]].kind !== sp.kind && CELL(scene.parts[near[0]].kind)) {
        const q = scene.parts[near[0]];
        edit(() => { q.kind = sp.kind; q.reach = sp.reach || 0; if (sensBase(sp.kind) !== 'opt') q.mat = ''; if (sp.kind === 'las') { q.lvl = 'bas'; q.nf = false; q.col = ''; } }); return;
      }
    }
    delete sp.mach;
    if (edit(() => { scene.parts.push(sp); sel = scene.parts.length - 1; }) && t === 'sens' && sp.lvl !== 'bas') edMsg('Cellule ajoutée au-dessus, à la hauteur « ' + LVL_TXT[sp.lvl] + ' ».', false);
    else if (lastEditErr) edMsg(why(lastEditErr), true);
  }
  // ---------- Gestes : déplacer, zoomer, tourner la vue ----------
  function viewInfo() {
    const deg = Math.round(((cam.ang * 180 / Math.PI) % 360 + 360) % 360); $('viewInfo').textContent = 'Zoom ×' + cam.zoom.toFixed(1).replace('.', ',') + ' · vue ' + deg + '°' + (cam.flat ? '' : ' · inclinaison ' + Math.round(cam.tilt * 180 / Math.PI) + '°');
    viewBtns();
  }
  // Aucun bouton mort : on ne zoome pas au-delà des limites, et « Recentrer » ne sert que si la vue a bougé (en 2D comme en 3D)
  function viewBtns() {
    const off = (id, v) => { const b = $(id); if (b.disabled !== v) b.disabled = v; };
    off('zIn', cam.zoom >= 5 - 1e-6); off('zOut', cam.zoom <= 1 + 1e-6);
    const turned = Math.abs(Math.sin(cam.ang)) > 1e-6 || Math.cos(cam.ang) < 0;
    off('vReset', v3dOn ? !!(v3d && v3d.atHome && v3d.atHome()) : (cam.zoom <= 1 + 1e-6 && !cam.px && !cam.py && !turned));
  }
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
  // La vue 2D est un plan vu de dessus ; le relief se regarde dans la vue 3D.
  const flatPref = () => true; void K_FLAT;
  function setFlat(on) {
    cam.flat = !!on; cv.classList.toggle('flat', cam.flat);
    if (cam.flat) cam.ang = Math.round(cam.ang / (Math.PI / 2)) * (Math.PI / 2); // à plat : un quart de tour juste
    const b = $('vFlat'); b.setAttribute('aria-pressed', 'false'); // bouton caché : la vue 2D est toujours un plan
    cam.zoom = 1; cam.px = 0; cam.py = 0; if (started) layout();
  }
  $('vFlat').hidden = true;
  $('vReset').addEventListener('click', () => { if (v3dOn && v3d) { v3d.resetCamera(); viewBtns(); return; } cam.zoom = 1; cam.px = 0; cam.py = 0; cam.ang = 0; cam.tilt = TILT0; applyTilt(); layout(); });

  // ---------- Vue 3D ----------
  // Chargée seulement quand on la demande (three.js est copié dans docs/vendor/three). Elle lit l'état du cœur, sans rien modifier.
  const api3d = { get scene() { return scene; }, get IO() { return IO; }, state, ST, ver: VERSION, sceneKey: () => toText(scene) + '|' + theme, theme: () => theme,
    // Avancée de la bande d'un moteur, en mètres (modulo 1), la même que la vue 2D : elle suit le moteur ou le variateur.
    beltPhase: (name) => phase[name] || 0,
    grid: () => showGrid, style: () => convStyle, curveGeo, worldOf, beltAt,
    // Modifier en 3D : la vue 3D donne un point du sol (en mètres), le site applique l'outil avec les mêmes règles qu'en 2D.
    editing: () => mode === 'edit', tool: () => tool, selected: () => selection(), snap: () => ({ len: snapLen, ang: snapAng }),
    hover: (pt) => { setGhost(pt); return ghost; },
    tap: (pt) => { applyTool(pt); return true; },
    // Glisser pour tracer un convoyeur : début, puis fin.
    convStart: (pt) => { const e = nearEnd(pt, true); convFrom = { p: e ? { x: e.x, y: e.y } : { x: snapV(pt.x), y: snapV(pt.y) }, end: e }; },
    convTo: (pt) => { if (convFrom) setGhost(convFrom.p, pt); return ghost; },
    convEnd: (pt) => { if (convFrom) applyTool(convFrom.p, pt); convFrom = null; ghost = null; },
    rotate: (dir) => rotateSel(dir),
    partMenu: (i, x, y) => partMenu(i, x, y), longPress: (el, open) => longPress(el, open),
    sensLook: (p) => sensLook(p),
    pickPart: (i, add) => { if (i < 0) { setSelection([]); return; } const cur = selection(); setSelection(add ? (cur.indexOf(i) >= 0 ? cur.filter((k) => k !== i) : cur.concat([i])) : [i]); },
    // Pose donnée par la poignée 3D : déplacement (dx, dy, dz) et rotation da (degrés) de la sélection, autour de son centre.
    centerOf: () => { const l = selection(); return l.length ? centerOf(l) : null; },
    // Ce que donnerait le déplacement (sans rien changer) : pièces d'arrivée, et si le cœur l'accepte.
    plan3d: (dx, dy, dz, da) => {
      const base = selection(); if (!base.length) return null;
      const list = withRiders(base), [cx, cy] = centerOf(base), plan = planOf(list, dx, dy, da, cx, cy);
      if (dz) plan.specs.forEach((sp) => { sp.z = Math.max(0, Math.min(4, Math.round(((sp.z || 0) + dz) * 1000) / 1000)); });
      if (dz) { const set = new Set(list), err = checkParts(scene.parts.map((p, i) => (set.has(i) ? plan.specs[list.indexOf(i)] : p))); plan.ok = !err; plan.err = err; }
      plan.list = list; plan.base = base;
      return plan;
    },
    transform: (dx, dy, dz, da) => { const plan = api3d.plan3d(dx, dy, dz, da); return plan ? applyPlan(plan.list, plan, plan.base) : false; },
    // Fiche d'une pièce touchée en 3D : ses signaux et leur valeur en ce moment.
    describe: (i) => {
      const p = scene.parts[i];
      if (!POSED(p)) return null;
      const st = state(), rows = [];
      IO.forEach((d, k) => {
        if (BELTS.has(p.t) ? d.name !== p.name : d.part !== i) return;
        const v = st[ST.IO + k];
        rows.push({ name: d.name, dir: d.input ? 'entrée' : 'sortie', val: d.int ? String(Math.round(v)) : (v > 0.5 ? '1' : '0'), on: !d.int && v > 0.5, txt: KIND_TXT[d.kind] || '' });
      });
      const nm = p.name || (rows[0] && !BELTS.has(p.t) ? rows[0].name.replace(/_.*$/, '') : '');
      return { title: (TYPE_TXT[p.t] || 'Pièce') + (nm ? ' ' + nm : ''), where: 'x ' + fnum(p.x).replace('.', ',') + ' m, y ' + fnum(p.y).replace('.', ',') + ' m' + (p.z ? ', hauteur ' + fnum(p.z).replace('.', ',') + ' m' : '') + ', ' + fnum(p.a || 0) + '°', rows,
        none: BELTS.has(p.t) ? 'Pas de signal : cette bande est entraînée par un variateur.' : 'Pas de signal pour l\'automate.' };
    } };
  function size3d() { if (v3dOn) $('scene3d').style.height = Math.max(300, Math.round(view.cssH || 0)) + 'px'; }
  // Interrupteur « 2D | 3D » : la vue affichée est la case colorée.
  function viewSwitch(is3d) { $('v2d').setAttribute('aria-pressed', String(!is3d)); $('v3d').setAttribute('aria-pressed', String(is3d)); }
  // La vue 3D (three.js) a besoin de WebGL 2. Un vieux navigateur ou une vieille carte graphique ne l'ont pas : on le
  // vérifie avant de charger la 3D, et on le dit en clair au lieu de laisser passer l'erreur de la bibliothèque.
  function webgl2() {
    try {
      const g = document.createElement('canvas').getContext('webgl2'); if (!g) return false;
      const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); // contexte d'essai rendu tout de suite
      return true;
    } catch (e) { return false; }
  }
  const NO_3D = 'La vue 3D ne peut pas s\'ouvrir ici : ce navigateur, ou la carte graphique de cet appareil, n\'offre pas ce qu\'elle demande (WebGL 2). Le plan 2D fait tout le reste. À essayer : un navigateur à jour (Chrome, Firefox, ou Safari 15 et plus) et l\'accélération matérielle activée dans ses réglages.';
  const NO_3D_AUTO = 'Vue 3D indisponible sur cet appareil (WebGL 2 absent) : voici le plan 2D. Touchez « 3D » pour en savoir plus.';
  function no3d(text) { v3dOn = false; $('scene3d').hidden = true; $('cvWrap').hidden = true; cv.hidden = false; viewSwitch(false); $('viewInfo').hidden = false; viewBtns(); $('viewHint').textContent = text; }
  // auto : ouverture d'office au chargement (un mot suffit) ; sinon c'est l'utilisateur qui demande la 3D (on explique)
  async function set3d(on, auto) {
    if (!on && !v3dOn && !v3dBusy) { $('viewHint').textContent = HINT_2D; return; } // déjà en 2D : on retire un éventuel message sur la 3D
    if (v3dBusy || on === v3dOn) return;
    const b = $('v3d');
    if (on && !webgl2()) { no3d(auto ? NO_3D_AUTO : NO_3D); return; }
    if (!on) {
      v3dOn = false; if (v3d) v3d.stop();
      $('scene3d').hidden = true; cv.hidden = false; $('cvWrap').hidden = true; // le style des convoyeurs ne se voit qu'en 3D
      for (const id of ['zOut', 'zIn', 'rotL', 'rotR', 'viewInfo']) $(id).hidden = false;
      $('viewHint').textContent = HINT_2D; viewSwitch(false);
      layout(); return;
    }
    v3dBusy = true; b.textContent = '3D…'; b.disabled = true;
    try {
      if (!v3d) v3d = await import('./vue3d.js?v=' + encodeURIComponent(VERSION));
      v3dOn = true; cv.hidden = true; $('scene3d').hidden = false; size3d(); viewBtns();
      await v3d.start(api3d, $('scene3d'));
      catalogThumbs();
      for (const id of ['zOut', 'zIn', 'rotL', 'rotR', 'viewInfo']) $(id).hidden = true; // zoom et quarts de tour : seulement en 2D
      $('cvWrap').hidden = false;
      $('viewHint').textContent = mode === 'edit' ? HINT_3D_EDIT : HINT_3D;
      viewSwitch(true);
    } catch (e) {
      const why = e && e.message ? String(e.message).slice(0, 160) : 'erreur inconnue';
      no3d(/webgl/i.test(why) ? NO_3D : 'La vue 3D n\'a pas pu s\'ouvrir (' + why + '). Le plan 2D fait tout le reste.');
    } finally { v3dBusy = false; b.disabled = false; b.textContent = '3D'; }
  }
  // ---------- Catalogue (mode Édition) : images des pièces, et glisser-déposer dans l'usine, en 3D comme en 2D ----------
  let thumbsDone = false;
  // refaire : seulement les images des convoyeurs, quand leur style change
  function catalogThumbs(refaire) {
    if ((thumbsDone && !refaire) || !v3d || !v3d.thumbnails) return;
    thumbsDone = true;
    try {
      const btns = [...document.querySelectorAll('#tools button[data-tool]')].filter((b) => !refaire || b.dataset.tool === 'conv' || b.dataset.tool === 'courbe');
      const imgs = v3d.thumbnails(btns.map((b) => b.dataset.tool), 128, 96);
      btns.forEach((b) => { const c = imgs[b.dataset.tool], old = b.querySelector('i, canvas.thumb'); if (c && old) { c.className = 'thumb'; c.setAttribute('aria-hidden', 'true'); old.replaceWith(c); b.classList.add('pic'); } });
    } catch (e) { /* sans images : les pastilles de couleur restent */ }
  }
  let catDrag = null;
  function catPoint(x, y) {
    if (v3dOn && v3d) return v3d.floorAt(x, y);
    const r = cv.getBoundingClientRect();
    return x < r.left || x > r.right || y < r.top || y > r.bottom ? null : worldAt({ clientX: x, clientY: y });
  }
  function catShow(pt) { setGhost(pt); if (!pt) ghost = null; if (v3dOn && v3d) v3d.showGhost(ghost); }
  function catEnd() { catDrag = null; document.body.classList.remove('catdrag'); }
  $('tools').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button[data-tool]');
    if (!b || mode !== 'edit' || ['sel', 'move', 'erase'].indexOf(b.dataset.tool) >= 0 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    catDrag = { id: b.dataset.tool, x: e.clientX, y: e.clientY, on: false, pid: e.pointerId };
  });
  window.addEventListener('pointermove', (e) => {
    if (!catDrag || e.pointerId !== catDrag.pid) return;
    if (!catDrag.on) {
      const dx = e.clientX - catDrag.x, dy = e.clientY - catDrag.y;
      if (Math.hypot(dx, dy) < 10) return;
      if (e.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx)) { catEnd(); return; } // au doigt, vers le haut ou le bas : la liste défile
      catDrag.on = true; setTool(catDrag.id); document.body.classList.add('catdrag');
    }
    e.preventDefault();
    catShow(catPoint(e.clientX, e.clientY));
  }, { passive: false });
  window.addEventListener('pointerup', (e) => {
    if (!catDrag || e.pointerId !== catDrag.pid) return;
    const d = catDrag; catEnd();
    if (!d.on) return; // simple toucher : le bouton choisit l'outil (on pose ensuite en touchant l'usine)
    const pt = catPoint(e.clientX, e.clientY), n = scene.parts.length;
    catShow(null);
    if (!pt) { edMsg('Lâchez la pièce sur le sol de l\'usine.', true); return; }
    applyTool(pt);
    if (scene.parts.length > n) { setTool('sel'); setSelection([scene.parts.length - 1]); } // posée : sélectionnée, prête à être ajustée
  });
  window.addEventListener('pointercancel', (e) => { if (catDrag && e.pointerId === catDrag.pid) { if (catDrag.on) catShow(null); catEnd(); } });
  const HINT_2D = $('viewHint').textContent;
  // Grille des cases : affichée ou non, en 2D comme en 3D (réglage gardé)
  let showGrid = store.get('learnio.grille') !== '0';
  const gridBtn = () => { $('vGrid').setAttribute('aria-pressed', String(showGrid)); $('vGrid').title = showGrid ? 'Quadrillage affiché : toucher pour le cacher' : 'Quadrillage caché : toucher pour l\'afficher'; };
  gridBtn();
  $('vGrid').addEventListener('click', () => { showGrid = !showGrid; store.set('learnio.grille', showGrid ? '1' : '0'); gridBtn(); });
  // Style des convoyeurs dans la vue 3D : quatre dessins au choix (réglage gardé dans ce navigateur, revérifié à la lecture)
  const CONV_STYLES = [['tole', 'Tôle', 'Tôle fine bleue'], ['tube', 'Tube', 'Tubulaire noir'], ['atelier', 'Atelier', 'Vert atelier'], ['classique', 'Classique', 'Classique d\'usine']];
  const okStyle = (v) => (CONV_STYLES.some((c) => c[0] === v) ? v : 'tole');
  let convStyle = okStyle(store.get('learnio.convoyeur'));
  const styleBtns = () => { $('cvSeg').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.style === convStyle))); };
  CONV_STYLES.forEach(([id, court, long]) => { const b = mk('button', null, court); b.dataset.style = id; b.title = 'Convoyeurs : ' + long; b.setAttribute('aria-label', 'Convoyeurs : ' + long); $('cvSeg').appendChild(b); });
  styleBtns();
  $('cvSeg').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-style]');
    if (!b || b.dataset.style === convStyle || !v3d || !v3dOn) return;
    const id = okStyle(b.dataset.style);
    if (!(await v3d.setStyle(id))) { $('viewHint').textContent = 'Ce style de convoyeur n\'a pas pu être chargé (hors connexion ?) : le style en cours est gardé.'; return; }
    convStyle = id; store.set('learnio.convoyeur', id); styleBtns(); catalogThumbs(true);
    $('viewHint').textContent = mode === 'edit' ? HINT_3D_EDIT : HINT_3D;
  });
  const HINT_3D = 'Vue 3D : un doigt pour déplacer, deux doigts pour tourner (glissez-les ou faites-les pivoter), pincer pour zoomer. À la souris : clic gauche pour tourner, clic droit pour déplacer, molette pour zoomer. Touchez une pièce pour voir ses signaux.';
  const HINT_3D_EDIT = 'Édition en 3D : avec « Sélection » ou « Déplacer la vue », un doigt (ou le clic gauche) glissé déplace la vue ; avec un autre outil, il sert à l\'outil. Avec « Sélection », touchez une pièce : tirez les flèches pour la déplacer, ou choisissez « Rotation » (anneau, ou ↺ ↻ d\'un cran) pour la faire pivoter. Deux doigts ou clic droit : tourner la vue ; pincer ou molette : zoomer.';
  // Vue choisie gardée dans ce navigateur : la 3D à l'ouverture, sauf si l'on a choisi la 2D
  $('v2d').addEventListener('click', () => { store.set('learnio.vue', '2d'); set3d(false); });
  $('v3d').addEventListener('click', () => { store.set('learnio.vue', '3d'); set3d(true); });
  cv.addEventListener('wheel', (ev) => { ev.preventDefault(); const l = local(ev); zoomAt(l[0], l[1], cam.zoom * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });

  const pts = new Map();
  let g = null; // geste en cours
  const one = (p, moved) => ({ kind: 'one', x0: p[0], y0: p[1], px0: cam.px, py0: cam.py, moved, fresh: !moved, pt: null });
  function two() {
    const [a, b] = [...pts.values()];
    return { kind: 'two', d0: Math.max(10, Math.hypot(b[0] - a[0], b[1] - a[1])), a0: Math.atan2(b[1] - a[1], b[0] - a[0]),
      mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, zoom0: cam.zoom, px0: cam.px, py0: cam.py, ang0: cam.ang };
  }
  cv.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    try { cv.setPointerCapture(ev.pointerId); } catch (x) { /* sans capture */ }
    pts.set(ev.pointerId, local(ev));
    if (pts.size === 1) {
      g = one(local(ev), false);
      // Clic droit ou molette enfoncée : déplacer la vue, quel que soit l'outil.
      if (ev.pointerType === 'mouse' && ev.button !== 0) { g.pan = true; return; }
      if (mode !== 'edit') return;
      const pt = g.pt = worldAt(ev);
      if (tool === 'sel') { // Sélection : glisser une pièce la déplace, glisser sur le sol trace un cadre
        const here = pt ? hitsAt(pt.x, pt.y) : [], cur = selection();
        if (!pt) g.pan = true;
        else if (here.some((i) => cur.indexOf(i) >= 0)) g.grab = { from: pt, list: withRiders(cur), keep: cur };
        else if (here.length) g.grab = { from: pt, list: null, hit: here[0] };
        else rectSel = { a: pt, b: null };
      } else if (tool === 'conv' && pt) { api3d.convStart(pt); setGhost(convFrom.p, pt); }
      else if (places() && ev.pointerType !== 'mouse') setGhost(pt); // au doigt : l'aperçu apparaît sous le doigt
    } else if (pts.size === 2) { g = two(); moveDrag = null; rectSel = null; convFrom = null; if (ev.pointerType !== 'mouse') ghost = null; }
  });
  // À la souris : l'aperçu suit le pointeur, sans cliquer.
  cv.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' && !pts.size) setGhost(places() ? worldAt(ev) : null); });
  cv.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && !pts.size) ghost = null; });
  // Un menu vient de s'ouvrir sous le doigt (appui long) : le geste en cours ne fait plus rien, ni en glissant ni en se levant.
  function cancelGesture() { if (g) g.dead = true; moveDrag = null; rectSel = null; convFrom = null; ghost = null; }
  cv.addEventListener('pointermove', (ev) => {
    if (!pts.has(ev.pointerId) || !g) return;
    const p = local(ev); pts.set(ev.pointerId, p);
    if (g.dead) return;
    if (g.kind === 'two' && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const nz = Math.min(5, Math.max(1, g.zoom0 * d / g.d0)), k = nz / g.zoom0;
      cam.zoom = nz; cam.px = mx - (g.mx - g.px0) * k; cam.py = my - (g.my - g.py0) * k; clampCam();
      let da = ang - g.a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      if (Math.abs(da) > 0.55) { rotateView(da > 0 ? 1 : -1); g = two(); } // un quart de tour par torsion des doigts
    } else if (g.kind === 'one') {
      const dx = p[0] - g.x0, dy = p[1] - g.y0;
      if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
      if (g.pan) { if (g.moved) { cam.px = g.px0 + dx; cam.py = g.py0 + dy; clampCam(); } return; }
      if (mode === 'edit' && tool === 'sel' && g.fresh && g.moved) {
        const pt = worldAt(ev);
        if (g.grab) {
          if (!g.grab.list) { setSelection([g.grab.hit]); g.grab.keep = [g.grab.hit]; g.grab.list = withRiders([g.grab.hit]); }
          if (pt) { const mx2 = snapV(pt.x - g.grab.from.x), my2 = snapV(pt.y - g.grab.from.y); if (!moveDrag || moveDrag.dx !== mx2 || moveDrag.dy !== my2) moveDrag = { list: g.grab.list, keep: g.grab.keep, dx: mx2, dy: my2, plan: mx2 || my2 ? movePlan(g.grab.list, mx2, my2) : null }; }
        } else if (rectSel && pt) rectSel.b = pt;
        return;
      }
      if (mode === 'edit' && tool === 'conv' && convFrom && g.fresh) { const pt = worldAt(ev); if (pt) { g.pt = pt; setGhost(convFrom.p, pt); } return; }
      if (places() && g.fresh && pts.size === 1 && ev.pointerType !== 'mouse') { const pt = worldAt(ev); if (pt) { g.pt = pt; setGhost(pt); } } // au doigt : glisser déplace l'aperçu, lâcher pose la pièce
      else if (g.moved && (mode === 'sim' || tool === 'move' || !g.fresh)) { cam.px = g.px0 + dx; cam.py = g.py0 + dy; clampCam(); }
    }
  });
  function release(ev) {
    if (!pts.has(ev.pointerId)) return;
    pts.delete(ev.pointerId);
    if (!g) return;
    if (g.dead) { if (pts.size === 0) g = null; return; }
    const up = ev.type === 'pointerup';
    if (g.kind === 'one' && mode === 'edit' && g.fresh && !g.pan && up) {
      const pt = worldAt(ev) || g.pt;
      if (tool === 'sel') {
        if (moveDrag && (moveDrag.dx || moveDrag.dy)) doMove(moveDrag.list, moveDrag.dx, moveDrag.dy, moveDrag.keep);
        else if (g.grab && !g.moved) applyTool(g.pt); // toucher : choisir la pièce (plusieurs au même endroit : chacune son tour)
        else if (rectSel && rectSel.b && g.moved) selectRect(rectSel.a, rectSel.b);
        else if (rectSel && !g.moved) { setSelection([]); edMsg(''); }
      } else if (tool === 'conv' && convFrom) { api3d.convEnd(g.moved ? pt : null); }
      else if (places() && pt && (!g.moved || ev.pointerType !== 'mouse')) applyTool(pt);
    }
    moveDrag = null; rectSel = null; if (tool === 'conv') convFrom = null;
    if (ev.pointerType !== 'mouse') ghost = null; else if (places() && up) setGhost(worldAt(ev));
    if (pts.size === 0) g = null;
    else if (pts.size === 1) g = one([...pts.values()][0], true);
  }
  cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release);
  // (le clic droit : menu de la pièce, voir 25-menu-piece.js ; un glisser au clic droit déplace la vue)
  for (const evn of ['mousedown', 'auxclick']) cv.addEventListener(evn, (ev) => { if (ev.button === 1) ev.preventDefault(); }); // molette enfoncée : pas de défilement automatique du navigateur

  // Petits boutons de choix (un seul enfoncé) ; pick(v) applique le choix.
  function chips(box, opts, cur, pick) {
    box.textContent = '';
    opts.forEach(([v, t]) => { const b = mk('button', null, t); b.dataset.v = v; b.setAttribute('aria-pressed', String(v === cur)); b.addEventListener('click', () => { if (v !== cur) pick(v); }); box.appendChild(b); });
  }
  // Réglages d'une arrivée de caisses : cadence, part au hasard, maximum, commande par l'automate.
  // En simulation, ils s'appliquent tout de suite au cœur, sans recharger l'usine.
  const EVERY = [['500', '0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['3000', '3 s'], ['5000', '5 s'], ['10000', '10 s']];
  const RAND = [['0', 'Fixe'], ['1000', '+ 0 à 1 s'], ['3000', '+ 0 à 3 s'], ['5000', '+ 0 à 5 s']];
  const MAXS = [['0', 'Sans limite'], ['1', '1'], ['5', '5'], ['10', '10'], ['20', '20']];
  function srcControls(box, p, k, inEdit) {
    const row = (label, opts2, cur, key) => {
      const r = mk('div', 'row'), c = mk('div', 'chips'); c.dataset.src = key; r.append(mk('span', 'lbl', label), c); box.appendChild(r);
      chips(c, opts2, cur, (v) => {
        const n = parseInt(v, 10);
        if (inEdit) { if (edit(() => { p[key] = n; })) refreshInspector(); return; }
        const nv = { every: p.every || 1000, rand: p.rand || 0, max: p.max || 0 }; nv[key] = n;
        const before = toText(scene);
        if (X.set_source(k, nv.every, nv.rand, nv.max)) { pushUndo(before); p[key] = n; const t = toText(scene); store.set(K_SCENE, t); $('sceneText').value = t; buildSrcPanel(); }
      });
    };
    // Une cadence hors de la liste (scène écrite à la main, ancienne scène traduite) a aussi son bouton
    const ev = String(p.every || 1000);
    row('Cadence', EVERY.some((x) => x[0] === ev) ? EVERY : EVERY.concat([[ev, String(Number(ev) / 1000).replace('.', ',') + ' s']]).sort((a, b) => a[0] - b[0]), ev, 'every');
    row('Hasard', RAND, String(p.rand || 0), 'rand');
    row('Maximum', MAXS, String(p.max || 0), 'max');
    if (inEdit) {
      const r = mk('div', 'row'), l = mk('label', 'chk'), c = mk('input'); c.type = 'checkbox'; c.checked = !!p.name; c.dataset.src = 'named';
      l.append(c, document.createTextNode(" Commandée par l'automate (sortie à 1 pour laisser venir les caisses)"));
      c.addEventListener('change', () => { if (edit(() => { p.name = c.checked ? freeName('ARR') : undefined; })) refreshInspector(); });
      r.appendChild(l); box.appendChild(r);
    }
  }
  function refreshInspector() {
    const box = $('insp'), list = selection(), p = list.length === 1 ? scene.parts[list[0]] : null;
    if (mode !== 'edit' || (!list.length && !clip)) { box.hidden = true; return; }
    box.hidden = false;
    $('selPaste').hidden = !clip; $('selCopy').hidden = $('selDup').hidden = $('inspDel').hidden = !list.length;
    $('inspRot').hidden = !list.length;
    for (const id of ['inspNameRow', 'inspKindRow', 'inspLvlRow', 'inspNfRow']) $(id).hidden = true;
    $('inspNote').textContent = ''; $('inspExtra').textContent = '';
    if (!list.length) { $('inspType').textContent = 'Presse-papiers : ' + clip.length + (clip.length > 1 ? ' pièces' : ' pièce'); return; }
    if (!p) { $('inspType').textContent = list.length + ' pièces sélectionnées'; $('inspNote').textContent = 'Glissez-les pour les déplacer ensemble. Suppr efface, Ctrl+C copie, Ctrl+D duplique.'; return; }
    let type = TYPE_TXT[p.t] || '';
    const meas = p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code' || p.kind === 'col');
    if (p.t === 'sens') type = sensName(p);
    if (p.t === 'door' && p.kind === 'immat') type = 'Barrière immatérielle';
    $('inspType').textContent = type + (p.name ? ' ' + p.name : '');
    const named = BELTS.has(p.t) || p.t === 'push' || p.t === 'sens' || p.t === 'stop' || p.t === 'vfd' || p.t === 'tank' || p.t === 'lift' || p.t === 'turn' || p.t === 'pal' || p.t === 'light' || p.t === 'door' || p.t === 'div' || (p.t === 'src' && !!p.name);
    $('inspNameRow').hidden = !named;
    if (named) {
      $('inspName').value = p.name;
      $('inspNameRow').firstChild.textContent = BELTS.has(p.t) ? 'Moteur (toutes les bandes de ce nom)' : 'Nom dans le programme';
    }
    const opts = p.t === 'src' ? [['carton', 'Carton'], ['metal', 'Métal'], ['mix', 'Mélange']]
      : p.t === 'sens' && !meas ? [['opt', 'Optique']].concat(Object.keys(SENS_TYPES).map((k) => [k, SENS_TYPES[k].court]), [['ind', 'Inductif (métal)'], ['las', 'Laser (distance)']])
      : p.t === 'vfd' ? [['500', 'Rampe 0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['5000', '5 s']]
      : p.t === 'tank' ? [['tor', 'Tout ou rien'], ['prop', 'Proportionnelles']]
      : p.t === 'door' ? [['', 'Porte'], ['verrou', 'Porte à verrou'], ['immat', 'Barrière immatérielle']]
      : p.t === 'deco' ? [['barriere', 'Barrière'], ['rayonnage', 'Rayonnage'], ['armoire', 'Armoire'], ['cone', 'Cône'], ['marquage', 'Marquage au sol']] : [];
    $('inspKindRow').hidden = !opts.length;
    $('inspKindLbl').textContent = p.t === 'vfd' ? 'Rampe' : p.t === 'src' ? 'Caisses' : p.t === 'tank' ? 'Vannes' : 'Type';
    if (opts.length) chips($('inspKind'), opts, p.t === 'vfd' ? String(p.ramp || 2000) : p.t === 'tank' ? (p.prop ? 'prop' : 'tor') : p.kind || '', (v) => edit(() => {
      if (p.t === 'vfd') p.ramp = parseInt(v, 10) || 2000; else if (p.t === 'tank') p.prop = v === 'prop';
      else if (p.t === 'deco') { p.kind = v; decoKind = v; } // le cœur refuse si la case est déjà prise
      else if (p.t === 'sens') { p.kind = v; p.reach = SENS_TYPES[v] ? SENS_TYPES[v].portee || 0 : 0; if (sensBase(v) !== 'opt') p.mat = ''; if (v === 'las') { p.lvl = 'bas'; p.nf = false; p.col = ''; } }
      else p.kind = v;
    }) && refreshInspector());
    const lo = p.t === 'src' ? [['petit', 'Petites'], ['moyen', 'Moyennes'], ['grand', 'Grandes'], ['varie', 'Variées'], ['mesure', 'Sur mesure']]
      : p.t === 'sens' && p.kind !== 'las' && !meas ? [['bas', 'Basse'], ['milieu', 'Moyenne'], ['haut', 'Haute']]
      : p.t === 'tank' ? [['grav', 'Par gravité'], ['pompe', 'Avec pompe']] : [];
    $('inspLvlRow').hidden = !lo.length;
    $('inspLvlLbl').textContent = p.t === 'src' ? 'Taille' : p.t === 'tank' ? 'Vidange' : 'Hauteur';
    if (lo.length) chips($('inspLvl'), lo, p.t === 'src' ? (p.size || 'moyen') : p.t === 'tank' ? (p.pump ? 'pompe' : 'grav') : (p.lvl || 'bas'), (v) => edit(() => { if (p.t === 'src') { p.size = v; if (v === 'mesure' && !p.dims) p.dims = DIM_DEF.map((d) => d.slice()); } else if (p.t === 'tank') p.pump = v === 'pompe'; else p.lvl = v; }) && refreshInspector());
    $('inspNfRow').hidden = !((p.t === 'sens' && p.kind !== 'las' && !meas) || p.t === 'tank');
    $('inspNfRow').querySelector('label').lastChild.textContent = p.t === 'tank' ? 'Consommation variable : le débit de sortie change tout seul' : 'Contact inversé (NF) : à 1 quand il ne voit rien';
    $('inspNf').checked = p.t === 'tank' ? !!p.conso : !!p.nf;
    // Réglages propres à certaines pièces
    const ex = $('inspExtra');
    const chipRow2 = (label, opts2, cur, pick) => { const r = mk('div', 'row'), c = mk('div', 'chips'); r.append(mk('span', 'lbl', label), c); chips(c, opts2, cur, pick); ex.appendChild(r); return r; };
    // Position et angle, au clavier (comme en CAO) ; les pièces posées dessus suivent.
    const numRow = (label, fields) => {
      const r = mk('div', 'row poserow'); r.appendChild(mk('span', 'lbl', label));
      fields.forEach(([key, lbl, val, min, max, step, apply]) => {
        const l = mk('label', 'num'), inp = mk('input', 'mono'); inp.type = 'number'; inp.step = String(step); inp.min = String(min); inp.max = String(max); inp.value = fnum(val); inp.dataset.k = key; inp.inputMode = 'decimal';
        l.append(mk('span', null, lbl), inp);
        inp.addEventListener('change', () => {
          if (!inp.isConnected) return; // champ déjà remplacé (fiche refaite)
          const v = parseFloat(String(inp.value).replace(',', '.'));
          if (!Number.isFinite(v) || v < min || v > max) { inp.value = fnum(val); edMsg(lbl + ' : de ' + fnum(min) + ' à ' + fnum(max) + '.', true); return; }
          apply(Math.round(v * 1000) / 1000); refreshInspector();
        });
        r.appendChild(l);
      });
      ex.appendChild(r);
    };
    // Les réglages relisent la pièce au moment du changement (elle a pu être remplacée entre-temps).
    const over = OVER.has(p.t), cur = () => scene.parts[list[0]], move = (dx, dy, dz, da) => (dx || dy || dz || da ? api3d.transform(dx, dy, dz, da) : false);
    numRow(p.t === 'courbe' ? 'Entrée' : 'Position', [['x', 'X (m)', p.x, 0, scene.w, 0.05, (v) => move(v - cur().x, 0, 0, 0)], ['y', 'Y (m)', p.y, 0, scene.h, 0.05, (v) => move(0, v - cur().y, 0, 0)]]
      .concat(over ? [] : [['z', 'Hauteur (m)', p.z || 0, 0, 4, 0.01, (v) => move(0, 0, v - (cur().z || 0), 0)], ['a', 'Angle (°)', p.a || 0, -360, 360, 1, (v) => move(0, 0, 0, wrapDeg(v - (cur().a || 0)))]]));
    if (p.t === 'conv') {
      // La longueur change par le bout : le début reste en place
      numRow('Taille', [['len', 'Longueur (m)', p.len || 1, 0.5, 20, 0.05, (v) => { const q = cur(), s0 = worldOf(q, -(q.len || 1) / 2, 0); edit(() => { q.len = v; q.x = Math.round((s0[0] + Math.cos((q.a || 0) * D2R) * v / 2) * 1000) / 1000; q.y = Math.round((s0[1] + Math.sin((q.a || 0) * D2R) * v / 2) * 1000) / 1000; }); }]]);
      chipRow2('Bande', [['bande', 'Bande'], ['rouleaux', 'Rouleaux']], p.rol ? 'rouleaux' : 'bande', (v) => edit(() => { p.rol = v === 'rouleaux'; }) && refreshInspector());
    } else if (p.t === 'courbe') {
      chipRow2('Sens', [['gauche', 'À gauche'], ['droite', 'À droite']], (p.sw || 90) < 0 ? 'gauche' : 'droite', (v) => { const q = cur(), s2 = v === 'gauche' ? -1 : 1; if (Math.sign(q.sw || 90) === s2) return; edit(() => { q.sw = -(q.sw || 90); }) && refreshInspector(); });
      numRow('Virage', [['r', 'Rayon (m)', p.r || 1, 0.5, 5, 0.05, (v) => edit(() => { cur().r = v; })], ['sw', 'Angle (°, + à droite)', p.sw || 90, -180, 180, 5, (v) => { if (Math.abs(v) < 5) { edMsg('Angle du virage : au moins 5°.', true); return; } edit(() => { cur().sw = v; }); }]]);
    }
    if (BELTS.has(p.t)) {
      const lv = Math.round((p.z || 0) / LEVEL_M * 100) / 100;
      chipRow2('Étage', [['0', 'Au sol'], ['1', 'Étage 1'], ['2', 'Étage 2'], ['3', 'Étage 3']], String(lv), (v) => move(0, 0, (parseInt(v, 10) || 0) * LEVEL_M - (p.z || 0), 0) && refreshInspector());
    }
    if (p.t === 'lift') {
      chipRow2('Étages', [['2', '2 (sol et étage 1)'], ['3', '3'], ['4', '4']], String(p.floors || 2), (v) => edit(() => { p.floors = parseInt(v, 10) || 2; }) && refreshInspector());
    } else if (p.t === 'div') {
      chipRow2('Sortie', [['gauche', 'À gauche'], ['droite', 'À droite']], p.side === 'gauche' ? 'gauche' : 'droite', (v) => edit(() => { p.side = v; }) && refreshInspector());
    } else if (p.t === 'src') {
      if (p.size === 'mesure') {
        // Chaque cote : la même valeur aux deux bouts = fixe ; sinon chaque caisse est tirée au hasard entre les deux
        const setDim = (k, e, v) => edit(() => { const d = (cur().dims || DIM_DEF).map((x) => x.slice()); d[k][e] = Math.round(v); if (d[k][0] > d[k][1]) d[k][1 - e] = d[k][e]; cur().dims = d; });
        ['Longueur', 'Largeur', 'Hauteur'].forEach((nm, k) => numRow(nm, [0, 1].map((e) => ['dim' + k + e, e ? 'Max (cm)' : 'Min (cm)', (p.dims || DIM_DEF)[k][e], DIM_LIM[k][0], DIM_LIM[k][1], 1, (v) => setDim(k, e, v)])));
      }
      srcControls(ex, p, scene.parts.filter((q) => q.t === 'src').indexOf(p), true);
      chipRow2('Couleurs', [['non', 'Sans'], ['oui', 'Rouge, vert, bleu au hasard']], p.colors ? 'oui' : 'non', (v) => edit(() => { p.colors = v === 'oui'; }) && refreshInspector());
    } else if (p.t === 'sens' && sensTor(p.kind)) {
      // Réglages en données des capteurs tout ou rien (le moteur les lit dans la scène)
      if (p.reach) numRow('Portée', [['reach', 'Portée (cm)', p.reach, 10, 500, 5, (v) => edit(() => { cur().reach = Math.round(v); })]]);
      if (sensBase(p.kind) === 'opt') chipRow2('Matière', [['', 'Toutes'], ['metal', 'Métal'], ['carton', 'Carton']], p.mat || '', (v) => edit(() => { p.mat = v; }) && refreshInspector());
      chipRow2('Couleur', [['', 'Toutes'], ['rouge', 'Rouge'], ['vert', 'Vert'], ['bleu', 'Bleu']], p.col || '', (v) => edit(() => { p.col = v; }) && refreshInspector());
    }
    $('inspNote').textContent = meas && p.kind === 'col' ? 'Donne la couleur de la caisse sous lui : 1 rouge, 2 vert, 3 bleu, 4 sans couleur, 0 sans caisse. Pour des caisses peintes, réglez « Couleurs » sur l\'arrivée.'
      : p.t === 'div' ? 'Sortie ' + p.name + ' : à 1, le bras pivote et la caisse qui arrive part sur le côté (convoyeur ou bac à côté). Pas dans un virage.'
      : p.t === 'door' && p.kind === 'immat' ? 'Entrée ' + p.name + ' : 1 barrière libre, 0 franchie. Franchie, elle coupe la puissance comme l\'arrêt d\'urgence, sans rien à ouvrir. On la franchit et on la libère sur le pupitre.'
      : p.t === 'door' && p.kind === 'verrou' ? 'Entrée ' + p.name + ' : 1 porte fermée, 0 ouverte. Sortie ' + p.name + '_DEV : à 1, le verrou libère la porte ; à 0 ou puissance coupée, il la retient fermée. Ouverte, elle coupe la puissance comme l\'arrêt d\'urgence.'
      : p.t === 'door' ? 'Entrée ' + p.name + ' : 1 porte fermée, 0 ouverte (contact à ouverture). Ouverte, elle coupe la puissance comme l\'arrêt d\'urgence. On l\'ouvre et la referme sur le pupitre.'
      : meas ? (p.kind === 'bal' ? 'Donne le poids de la caisse posée sur la case, en grammes (0 sans caisse)  : carton 1,5 / 3 / 6 kg, métal 4 / 9 / 16 kg pour une petite, moyenne ou grande ; sur mesure, selon son volume.' : 'Lit le code de la caisse sous lui : 1, 2 ou 3 (0 sans caisse). Le code est écrit sur chaque caisse.')
      : p.t === 'lift' && (p.floors || 2) > 2 ? 'Sorties : ' + p.name + '_MONTE et ' + p.name + '_DESCEND (aucune ou les deux : frein serré, il reste sur place), ' + p.name + '_M (bande). Entrées : ' + Array.from({ length: p.floors }, (_, k) => p.name + '_E' + k).join(', ') + ' (à 1 quand il est arrêté à cet étage). 2 s par étage.'
      : p.t === 'lift' ? 'Sorties : ' + p.name + '_MONTE (1 monter, 0 descendre) et ' + p.name + '_M (bande). Entrées : ' + p.name + '_BAS et ' + p.name + '_HAUT. Relie un convoyeur au sol à un convoyeur à l\'étage 1 ; 2 s de course. Choisissez 3 ou 4 étages pour aller plus haut.'
      : p.t === 'src' ? (p.size === 'mesure' ? 'Min et max égaux : cote fixe. Sinon chaque caisse est différente. ' : 'Longueur × largeur × hauteur : petite 30 × 25 × 24 cm, moyenne 50 × 40 × 40, grande 70 × 50 × 58. ') + 'Cellule basse : voit tout ; moyenne : les caisses de plus de 32 cm de haut ; haute : plus de 49 cm.'
      : p.t === 'light' ? 'Sorties : ' + p.name + '_R (rouge), ' + p.name + '_O (orange), ' + p.name + '_V (vert) et ' + p.name + '_S (sonnerie). Elle reste alimentée pendant un arrêt d\'urgence.'
      : p.t === 'deco' ? (p.kind === 'marquage' ? 'Marquage au sol : il peut passer sous les machines. Ne fait rien dans la simulation.' : 'Décor : ne fait rien dans la simulation, mais occupe la case (une caisse qui y arrive tombe).')
      : p.t === 'turn' ? 'Sorties : ' + p.name + '_TOURNE (1 vers la position B, un quart de tour) et ' + p.name + '_M (bande). Entrées : ' + p.name + '_A et ' + p.name + '_B. 1 s pour tourner.'
      : p.t === 'pal' ? 'Reçoit 4 caisses. Entrées : ' + p.name + '_PLEINE et ' + p.name + '_N (nombre de caisses). Sortie : ' + p.name + '_EVAC (évacue la palette, 2 s). Palette pleine : les caisses attendent sur le convoyeur.'
      : p.t === 'tank' ? 'Entrées : ' + p.name + '_NB (au-dessus de 10 %), ' + p.name + '_NH (au-dessus de 90 %), ' + p.name + '_NIV (0 à 27648). Sorties : ' + p.name + '_VE et ' + p.name + '_VS' + (p.prop ? ' (0 à 27648 = fermée à grande ouverte)' : '') + (p.pump ? ', ' + p.name + '_P (pompe)' : '') + '. 1000 litres ; entrée 50 l/s, sortie 35 l/s.'
      : p.t === 'vfd' ? 'Piloté par ' + p.name + '_CMD et ' + p.name + '_CONS ; renvoie ' + p.name + '_ETAT et ' + p.name + '_VIT.'
      : BELTS.has(p.t) && runIo[p.name] && runIo[p.name].drive ? 'Ce moteur est piloté par un variateur.'
      : BELTS.has(p.t) ? 'Les bandes qui portent le même nom de moteur tournent ensemble. Changez le nom pour leur donner un moteur à part.'
      : p.t === 'sens' && p.kind !== 'las' ? (SENS_TYPES[p.kind] ? SENS_TYPES[p.kind].aide + ' ' : '') + 'À 1 quand l\'avant de la caisse l\'atteint, à 0 quand l\'arrière le quitte. Devant un vérin : une demi-caisse après son axe (25 cm pour une moyenne), la caisse est centrée. Hauteur basse : voit toutes les caisses. Moyenne : moyennes et grandes. Haute : grandes seulement.' + (p.mat || p.col ? ' Il ne voit que les caisses de la matière et de la couleur choisies.' : '') : '';
  }
  $('inspName').addEventListener('change', () => {
    const p = scene.parts[sel]; if (!p) return;
    const v = $('inspName').value.trim().toUpperCase();
    if (v === p.name) return;
    renamePart(sel, v, edMsg);
  });
  $('inspNf').addEventListener('change', () => { const p = scene.parts[sel]; if (p && p.t === 'sens') edit(() => { p.nf = $('inspNf').checked; }); else if (p && p.t === 'tank') edit(() => { p.conso = $('inspNf').checked; }); });
  $('inspRot').addEventListener('click', () => rotateSel());
  $('inspDel').addEventListener('click', () => deleteSel());
  $('selCopy').addEventListener('click', () => copySel());
  $('selDup').addEventListener('click', () => { if (copySel()) setTool('paste'); });
  $('selPaste').addEventListener('click', () => { if (clip) setTool('paste'); });
  // Taille du sol : de 4 × 4 à 60 × 40 mètres (limites vérifiées aussi par le cœur).
  for (let n = 4; n <= 60; n++) { const o = mk('option', null, String(n)); o.value = String(n); $('gridW').appendChild(o); }
  for (let n = 4; n <= 40; n++) { const o = mk('option', null, String(n)); o.value = String(n); $('gridH').appendChild(o); }
  function setGridSize() {
    const w = parseInt($('gridW').value, 10), h = parseInt($('gridH').value, 10);
    if (!(w >= 4 && w <= 60 && h >= 4 && h <= 40)) return;
    const out = scene.parts.filter((p) => POSED(p) && (p.x > w || p.y > h)).length;
    if (out) { edMsg(out + (out > 1 ? ' pièces dépasseraient' : ' pièce dépasserait') + ' de cette taille : déplacez-les ou effacez-les d\'abord.', true); $('gridW').value = fnum(scene.w); $('gridH').value = fnum(scene.h); return; }
    if (edit(() => { scene.w = w; scene.h = h; sel = -1; multi = []; })) { edMsg('Sol de ' + w + ' × ' + h + ' m.', false); cam.zoom = 1; cam.px = 0; cam.py = 0; layout(); }
  }
  $('gridW').addEventListener('change', setGridSize);
  $('gridH').addEventListener('change', setGridSize);
  $('addBtn').addEventListener('click', () => edit(() => scene.parts.push({ t: 'btn', color: 'vert', name: freeName('BP') })));
  $('addLamp').addEventListener('click', () => edit(() => scene.parts.push({ t: 'lamp', color: 'jaune', name: freeName('H') })));
  $('addPot').addEventListener('click', () => edit(() => scene.parts.push({ t: 'pot', name: freeName('POT') })));
  $('addDisp').addEventListener('click', () => edit(() => scene.parts.push({ t: 'disp', name: freeName('AFF') })));
  $('addAru').addEventListener('click', () => {
    if (scene.parts.filter((q) => q.t === 'aru').length >= 4) { edMsg("Quatre arrêts d'urgence au maximum.", true); return; }
    edit(() => scene.parts.push({ t: 'aru', name: freeName('ARU') }));
  });

  // Boutons à confirmer en deux temps (pas de fenêtre de confirmation).
  function twoStep(btn, label, confirmLabel, action) {
    let armed = false, timer = 0;
    const disarm = () => { armed = false; btn.textContent = label; };
    btn.addEventListener('click', () => {
      if (!armed) { armed = true; btn.textContent = confirmLabel; clearTimeout(timer); timer = setTimeout(disarm, 4000); return; }
      clearTimeout(timer); disarm(); action();
    });
    return disarm;
  }
  function setScene(text) {
    const [uok, up] = upgradeScene(text);
    if (!uok) { sync(); return up; }
    const [ok, msg] = send(X.load_scene, up);
    if (!ok) { sync(); return msg; }
    scene = fromText(up); sel = -1; multi = []; phase = {};
    return sync();
  }
  function replaceScene(text) {
    const before = started ? toText(scene) : null;
    const e = setScene(text);
    if (!e && before != null && toText(scene) !== before) pushUndo({ s: before });
    return e;
  }
  // Annuler / Rétablir : on revient au texte de scène précédent (le programme n'est pas touché).
  function stepHistory(from, to, word) {
    if (!from.length) return;
    const t = from.pop(), cur = t.p != null ? snapAll(toText(scene)) : { s: toText(scene) };
    if (t.p != null) { src.value = t.p; try { lad = cleanLad(JSON.parse(t.l)); graf = cleanGraf(JSON.parse(t.g)); } catch (x) { /* schémas laissés tels quels */ } saveLad(); saveGraf(); grafReset(); }
    if (t.w) { try { watch = cleanWatch(JSON.parse(t.w)); saveWatch(); renderWatch(); } catch (x) { /* tables laissées telles quelles */ } }
    const e = setScene(t.s);
    if (e) { setScene(cur.s); edMsg(e, true); } else { to.push(cur); edMsg(word, false); }
    if (t.p != null && mode === 'sim' && progOk && wantRun) X.set_run(1);
    undoBtns();
  }
  $('bUndo').addEventListener('click', () => stepHistory(undo, redo, 'Modification annulée.'));
  $('bRedo').addEventListener('click', () => stepHistory(redo, undo, 'Modification rétablie.'));
  undoBtns();
  twoStep($('clearAll'), 'Tout effacer', 'Confirmer : tout effacer', () => {
    edit(() => { scene.parts = scene.parts.filter((p) => !POSED(p)); sel = -1; });
  });
  $('applyText').addEventListener('click', () => {
    // Texte refusé : il reste dans le champ pour être corrigé, et le message s'affiche juste dessous
    const typed = $('sceneText').value, e = replaceScene(typed), m = $('textMsg');
    if (e) $('sceneText').value = typed;
    m.textContent = e ? e + (/[.!?]$/.test(e) ? '' : '.') + ' Rien n\'a changé : corrigez le texte, puis appliquez-le de nouveau.' : 'Scène chargée depuis le texte.';
    m.className = 'msg' + (e ? ' err' : '');
    m.scrollIntoView({ block: 'nearest' });
  });
  const mSel = $('model');
  MODELS.forEach(([id, label]) => { const o = mk('option', null, label); o.value = id; mSel.appendChild(o); });
  const disarmModel = twoStep($('loadModel'), 'Charger', 'Confirmer le remplacement', () => {
    const m = MODELS.find((x) => x[0] === mSel.value) || MODELS[0];
    if (exo) quitExo('Un modèle a été chargé : exercice arrêté.');
    if (lecon) quitLecon('Un modèle a été chargé : la leçon est arrêtée.');
    src.value = progFile(m[3]);
    const e = replaceScene(sceneFile(m[2]));
    if (mode === 'sim') { X.reset(); if (progOk && wantRun) X.set_run(1); }
    $('modelMsg').textContent = e || 'Modèle chargé : ' + m[1] + '.';
  });
  mSel.addEventListener('change', disarmModel);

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

  // ---------- Commandes de l'automate et onglets ----------
  const TABS = ['prog', 'lad', 'graf', 'exo', 'vars', 'watch', 'wire', 'chrono', 'fault', 'help'];
  // Pas à pas : pause, vitesse réduite, un cycle à la fois.
  function setPaused(v) { paused = v; $('bPause').setAttribute('aria-pressed', v); $('bPause').textContent = v ? 'Reprendre' : 'Pause'; }
  $('bPause').addEventListener('click', () => setPaused(!paused));
  $('bStep').addEventListener('click', () => { if (mode !== 'sim') return; setPaused(true); X.step(10); });
  $('speed').addEventListener('change', () => { const v = parseFloat($('speed').value); speed = v > 0 && v <= 1 ? v : 1; });

  // ---------- Mode dépannage ----------
  const FTXT = {
    sens: ['Le capteur {n} reste à 0 : il ne voit plus les caisses (capteur hors service ou fil coupé).', 'Le capteur {n} reste à 1 même sans caisse (capteur encrassé ou court-circuit).'],
    rentre: ['Le capteur de position {n} reste à 0 : l\'automate ne sait plus que le vérin est rentré.', 'Le capteur de position {n} reste à 1, même vérin sorti.'],
    sorti: ['Le capteur de position {n} reste à 0 : l\'automate ne voit jamais le vérin arriver au bout.', 'Le capteur de position {n} reste à 1, même vérin rentré.'],
    btn: ['Le bouton {n} ne transmet plus rien (contact ou fil coupé).', 'Le bouton {n} est resté collé à 1.'],
    aru: ["Le contact de l'arrêt d'urgence {n} reste ouvert : l'automate croit qu'il est enfoncé (fil coupé). C'est le bon côté : une coupure arrête l'usine.", "Le contact de l'arrêt d'urgence {n} reste fermé (contact soudé) : l'automate ne voit plus l'appui. Seule la coupure de puissance arrête encore les machines."],
    immat: ['La barrière immatérielle {n} reste à 0 : l\'automate la croit franchie (colonne déréglée ou fil coupé).', 'La barrière immatérielle {n} reste à 1 : l\'automate ne voit plus qu\'on la franchit. Seule la coupure de puissance protège encore.'],
    dlock: ['Le verrou {n} ne se libère pas alors que sa sortie est à 1 (bobine ou fil coupé) : la porte reste fermée.', 'Le verrou {n} reste libéré, même sortie à 0 : la porte peut s\'ouvrir machine en marche.'],
    door: ['Le contact de la porte {n} reste ouvert : l\'automate croit la porte ouverte (fil coupé).', 'Le contact de la porte {n} reste fermé : l\'automate ne voit plus la porte s\'ouvrir. Seule la coupure de puissance protège encore.'],
    lflr: ["Le capteur d'étage {n} reste à 0 : l'automate ne voit plus l'ascenseur arriver à cet étage.", "Le capteur d'étage {n} reste à 1, même quand l'ascenseur est ailleurs."],
    motor: ['Le moteur {n} ne tourne pas alors que sa sortie est à 1 (moteur, contacteur ou fil).', 'Le moteur {n} tourne en permanence, même sortie à 0 (contacteur collé).'],
    push: ['Le vérin {n} ne sort pas alors que sa sortie est à 1 (distributeur ou air comprimé).', 'Le vérin {n} reste sorti, même sortie à 0 (distributeur bloqué).'],
    dcmd: ['Le variateur {n} est en défaut permanent : il ne démarre plus et refuse l\'acquittement (variateur ou moteur à contrôler).', ''],
    stop: ['La butée {n} ne se lève pas alors que sa sortie est à 1.', 'La butée {n} reste levée, même sortie à 0.'],
    tnb: ['La sonde basse {n} reste à 0, même cuve pleine (sonde hors service ou fil coupé).', 'La sonde basse {n} reste à 1, même cuve vide (sonde encrassée).'],
    tnh: ['La sonde haute {n} reste à 0 : elle ne voit plus la cuve pleine. Attention au débordement !', 'La sonde haute {n} reste à 1, même cuve vide.'],
    tve: ["La vanne d'entrée {n} reste fermée alors qu'elle est commandée (vanne bloquée ou bobine coupée).", "La vanne d'entrée {n} reste ouverte, même commande à 0 (vanne bloquée ouverte)."],
    tvs: ['La vanne de sortie {n} reste fermée alors qu\'elle est commandée.', 'La vanne de sortie {n} reste ouverte, même commande à 0.'],
    tp: ['La pompe {n} ne démarre pas alors que sa sortie est à 1 (moteur, contacteur ou fil).', 'La pompe {n} tourne en permanence (contacteur collé).'],
    lbas: ["Le capteur {n} reste à 0 : l'automate ne voit plus l'ascenseur en bas.", "Le capteur {n} reste à 1, même ascenseur en haut."],
    lhaut: ["Le capteur {n} reste à 0 : l'automate ne voit plus l'ascenseur en haut.", "Le capteur {n} reste à 1, même ascenseur en bas."],
    lup: ["L'ascenseur {n} ne monte pas alors que sa sortie est à 1 (moteur ou frein).", "L'ascenseur {n} reste en haut, même sortie à 0."],
    trot: ['La table {n} ne tourne pas alors que sa sortie est à 1.', 'La table {n} reste tournée, même sortie à 0.'],
    pevac: ["La palette {n} n'est pas évacuée alors que la sortie est à 1.", ''],
  };
  const fExplain = () => (FTXT[IO[fault.i].kind] || ['', ''])[fault.kind - 1].replace('{n}', IO[fault.i].name.replace(/_CMD$/, ''));
  function fScore() { $('fScore').textContent = fTotal ? 'Pannes trouvées : ' + fFound + ' sur ' + fTotal + '.' : ''; }
  function endFault(msg) {
    X.clear_faults(); fault = null;
    $('fPlay').hidden = true; $('fNew').textContent = 'Créer une panne cachée';
    $('fMsg').textContent = msg; $('fMsg').className = '';
    fScore();
  }
  $('fNew').addEventListener('click', () => {
    const cand = IO.map((d, i) => i).filter((i) => FTXT[IO[i].kind]);
    if (!cand.length) { $('fMsg').textContent = "Cette scène n'a rien qui puisse tomber en panne."; return; }
    if (fault) fTotal--; // une panne remplacée sans réponse ne compte pas
    X.clear_faults();
    const i = cand[Math.floor(Math.random() * cand.length)];
    const k = IO[i].kind;
    // Le plus souvent « ne répond plus » ; parfois « resté collé ».
    const kind = (k === 'btn' || k === 'dcmd' || k === 'pevac' || Math.random() < 0.7) ? 1 : 2;
    fault = { i, kind }; fTries = 0; fTotal++;
    X.set_fault(i, kind);
    $('fPlay').hidden = false; $('fNew').textContent = 'Changer de panne';
    $('fMsg').textContent = "Une panne est en place. Faites tourner l'usine et observez."; $('fMsg').className = '';
    fScore();
  });
  $('fCheck').addEventListener('click', () => {
    if (!fault) return;
    const gi = parseInt($('fGuess').value, 10);
    if (gi === fault.i) { fFound++; const e = fExplain(); endFault('Bien vu. ' + e + ' La panne est réparée.'); $('fMsg').className = 'okmsg'; return; }
    fTries++;
    const hint = fTries === 1 ? "Indice : comparez ce que montre la scène avec les valeurs de l'onglet Variables."
      : 'Indice : la panne touche ' + (IO[fault.i].input ? "une entrée (ce que l'automate lit)." : "une sortie (ce que l'automate commande).");
    $('fMsg').textContent = "Ce n'est pas " + (IO[gi] ? IO[gi].name : 'cet élément') + '. ' + hint; $('fMsg').className = 'err';
  });
  $('fGive').addEventListener('click', () => { if (fault) endFault('Réponse : ' + fExplain() + ' La panne est réparée.'); });

  // ---------- Vue ladder ----------
  const NS = 'http://www.w3.org/2000/svg';
  const CW = 86, CH = 50, RX = 34, ON = '#4ccb7f', OFF = '#5b6573', TXT = '#e6e9ed';
  let ladLast = null;
  function renderLadder() {
    // Programme écrit en LAD/FBD dans l'atelier : on montre ses réseaux tels quels (et non le SCL produit)
    if (atLadderView()) { $('lad').parentNode.hidden = true; ladLast = null; return; }
    $('lad').parentNode.hidden = false;
    X.ladder_dump();
    const raw = out();
    if (raw === ladLast) return;
    ladLast = raw;
    let rungs;
    try { rungs = JSON.parse(raw); } catch (e) { return; }
    if (!Array.isArray(rungs)) return;
    const svg = $('lad');
    svg.textContent = '';
    const add = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; svg.appendChild(e); return e; };
    const wire = (x1, y1, x2, y2, on) => add('line', { x1, y1, x2, y2, stroke: on ? ON : OFF, 'stroke-width': on ? 2.5 : 1.5 });
    const label = (x, y, t, color, size, max) => { const s = String(t); const e = add('text', { x, y, 'text-anchor': 'middle', fill: color || TXT, 'font-size': size || 11, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, s.length > (max || 12) ? s.slice(0, (max || 12) - 1) + '…' : s); if (s.length > (max || 12)) { const tt = document.createElementNS(NS, 'title'); tt.textContent = s; e.appendChild(tt); } return e; };
    const size = (n) => {
      if (n.t === 'c') return { w: Math.max(1, Math.ceil((n.s.length * 6.8 + 6) / CW)), h: 1 }; // un nom long (DB_LIGNE.M.MARCHE) prend plusieurs cases
      if (n.t === 'x') return { w: Math.max(1, Math.ceil((n.s.length * 6.8 + 30) / CW)), h: 1 };
      if (n.t === 'w') return { w: 0, h: 1 };
      const k = (n.k || []).map(size);
      return n.t === 's' ? { w: k.reduce((a, b) => a + b.w, 0), h: k.reduce((a, b) => Math.max(a, b.h), 1) }
        : { w: k.reduce((a, b) => Math.max(a, b.w), 0), h: k.reduce((a, b) => a + b.h, 0) };
    };
    // Dessine un réseau dans la largeur donnée ; renvoie vrai si le courant en sort.
    const draw = (n, x, y, w, pin) => {
      const wy = y + 30;
      if (n.t === 'c') {
        const x0 = x; x += (size(n).w - 1) * CW / 2;
        wire(x0, wy, x + 30, wy, pin);
        const col = n.v ? ON : OFF;
        add('line', { x1: x + 30, y1: wy - 11, x2: x + 30, y2: wy + 11, stroke: col, 'stroke-width': 3 });
        add('line', { x1: x + 56, y1: wy - 11, x2: x + 56, y2: wy + 11, stroke: col, 'stroke-width': 3 });
        if (n.n) add('line', { x1: x + 34, y1: wy + 10, x2: x + 52, y2: wy - 10, stroke: col, 'stroke-width': 2 });
        label(x + 43, y + 13, n.s, null, 0, 110);
        const o = pin && !!n.v;
        wire(x + 56, wy, x0 + w, wy, o);
        return o;
      }
      if (n.t === 'x') {
        const bw = size(n).w * CW;
        wire(x, wy, x + 6, wy, pin);
        add('rect', { x: x + 6, y: wy - 13, width: bw - 12, height: 26, rx: 4, fill: '#1c2128', stroke: n.v ? ON : OFF, 'stroke-width': n.v ? 2 : 1 });
        add('text', { x: x + bw / 2, y: wy + 4, 'text-anchor': 'middle', fill: TXT, 'font-size': 11, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, n.s);
        const o = pin && !!n.v;
        wire(x + bw - 6, wy, x + w, wy, o);
        return o;
      }
      if (n.t === 'w') { wire(x, wy, x + w, wy, pin); return pin; }
      if (n.t === 's') {
        let cx = x, p = pin;
        for (const c of n.k) { const cw = size(c).w * CW; p = draw(c, cx, y, cw, p); cx += cw; }
        if (cx < x + w) wire(cx, wy, x + w, wy, p);
        return p;
      }
      let cy = y, any = false, lastY = wy;
      for (const c of n.k) { const o = draw(c, x, cy, w, pin); any = any || o; lastY = cy + 30; cy += size(c).h * CH; }
      wire(x, wy, x, lastY, pin); wire(x + w, wy, x + w, lastY, any);
      return any;
    };
    const cols = Math.max(2, rungs.reduce((m, r) => (r.n ? Math.max(m, size(r.n).w) : m), 0));
    // Zone des sorties : deux cases, ou plus pour un nom long
    const isBox = (o) => ['TON', 'TOF', 'R_TRIG', 'F_TRIG', 'CTU', 'CTD'].indexOf(o.t) >= 0;
    const OW = rungs.reduce((m, r) => (r.o || []).reduce((q, o) => Math.max(q, Math.ceil((isBox(o) ? o.t.length + 1 + o.s.length : o.s.length) * 6.8) + (isBox(o) ? 56 : 48)), m), 2 * CW);
    const ox = RX + cols * CW, right = ox + OW + 8;
    const lines = loadedSrc.split('\n');
    let y = 8;
    rungs.forEach((r, k) => {
      label(15, y + 26, k + 1, '#9aa4b2', 12);
      label(15, y + 39, 'l.' + r.l, '#5b6573', 9);
      if (r.z) {
        const txt = lines.slice(r.l - 1, r.e).map((l) => l.trim()).filter(Boolean);
        const shown = txt.slice(0, 6); if (txt.length > 6) shown.push('…');
        const h = shown.length * 15 + 14;
        wire(RX, y + 20, RX + 10, y + 20, true);
        add('rect', { x: RX + 10, y: y + 4, width: right - RX - 20, height: h, rx: 4, fill: '#161a20', stroke: r.v === 1 ? ON : OFF, 'stroke-dasharray': '4 3' });
        shown.forEach((t, i) => add('text', { x: RX + 18, y: y + 20 + i * 15, fill: TXT, 'font-size': 11, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, t.length > 62 ? t.slice(0, 61) + '…' : t));
        y += Math.max(CH, h + 10);
        return;
      }
      const sz = size(r.n), outs = r.o || [];
      const p = draw(r.n, RX, y, cols * CW, true);
      outs.forEach((o, i) => {
        const oy = y + i * CH, wy = oy + 30;
        if (i > 0) wire(ox, y + 30, ox, wy, p);
        if (isBox(o)) {
          wire(ox, wy, ox + 6, wy, p);
          add('rect', { x: ox + 6, y: oy + 6, width: OW - 12, height: 40, rx: 4, fill: '#1c2128', stroke: o.q ? ON : OFF, 'stroke-width': o.q ? 2 : 1 });
          label(ox + OW / 2, oy + 22, o.t + ' ' + o.s, null, 0, 110);
          label(ox + OW / 2, oy + 38, o.t === 'TON' || o.t === 'TOF' ? o.et + ' / ' + o.pt + ' ms' : o.t === 'CTU' || o.t === 'CTD' ? 'CV ' + o.cv + ' / PV ' + o.pv + (o.r ? (o.t === 'CTU' ? ' · R ' : ' · LD ') + o.r : '') : o.t === 'F_TRIG' ? 'front descendant' : 'front montant', '#9aa4b2', 10);
          add('circle', { cx: ox + OW - 16, cy: oy + 16, r: 5, fill: o.q ? ON : '#333b46' });
        } else {
          const cx = ox + Math.max(0, o.s.length * 3.4 + 4 - 51); // le symbole reste sous son nom
          wire(ox, wy, cx + 34, wy, p);
          const col = p ? ON : OFF;
          add('path', { d: 'M' + (cx + 40) + ' ' + (wy - 12) + ' q-9 12 0 24 M' + (cx + 62) + ' ' + (wy - 12) + ' q9 12 0 24', fill: 'none', stroke: col, 'stroke-width': 3 });
          if (o.t !== '=') label(cx + 51, wy + 4, o.t, col, 12);
          label(cx + 51, oy + 13, o.s, null, 0, 110);
          wire(cx + 68, wy, ox + OW - 34, wy, p);
          add('rect', { x: ox + OW - 32, y: wy - 10, width: 20, height: 20, rx: 4, fill: o.v ? ON : '#232a33' });
          label(ox + OW - 22, wy + 4, o.v ? '1' : '0', o.v ? '#0c0f12' : TXT, 12);
        }
      });
      y += Math.max(sz.h, outs.length, 1) * CH + 6;
    });
    if (!rungs.length) { add('text', { x: RX + 10, y: 30, fill: '#9aa4b2', 'font-size': 13 }, 'Aucune instruction dans le programme chargé.'); y = 50; }
    add('line', { x1: RX, y1: 4, x2: RX, y2: y, stroke: ON, 'stroke-width': 3 });
    add('line', { x1: right, y1: 4, x2: right, y2: y, stroke: OFF, 'stroke-width': 3 });
    svg.setAttribute('width', right + 12); svg.setAttribute('height', y + 6);
    svg.setAttribute('viewBox', '0 0 ' + (right + 12) + ' ' + (y + 6));
  }

  // ---------- Chronogramme ----------
  function renderChrono() {
    const c = $('chrono'), g2 = c.getContext('2d');
    const n = parseInt($('chWin').value, 10) || 1000;
    // Les deux historiques d'abord, puis les vues (un appel peut agrandir la mémoire).
    const count = X.hist_dump(n);
    const wInt = X.hist_int_width(), cInt = wInt ? X.hist_int_dump(n) : 0;
    const data = new Uint32Array(X.memory.buffer, X.hist_ptr(), count * 2);
    const dInt = new Int16Array(X.memory.buffer, X.hist_int_ptr(), cInt * wInt);
    let kInt = 0;
    const LBL = 98, RH = 22, W = Math.max(300, c.parentNode.clientWidth - 2), H = Math.max(1, IO.length) * RH + 22;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.width = W + 'px'; c.style.height = H + 'px'; }
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, W, H);
    const pw = (W - LBL - 6) / n;
    g2.font = '11px ui-monospace,Menlo,Consolas,monospace'; g2.textBaseline = 'middle';
    // Repères de temps : une ligne par seconde
    g2.strokeStyle = '#222932'; g2.lineWidth = 1; g2.fillStyle = '#5b6573'; g2.textAlign = 'center';
    for (let t = 0; t <= n; t += 100) {
      const x = LBL + (n - t) * pw;
      g2.beginPath(); g2.moveTo(x, 0); g2.lineTo(x, H - 18); g2.stroke();
      if (t % (n > 1000 ? 500 : 100) === 0) g2.fillText(t === 0 ? '0 s' : '-' + t / 100, x, H - 9);
    }
    IO.forEach((d, i) => {
      const y0 = i * RH, hi = y0 + 5, lo = y0 + RH - 5;
      g2.textAlign = 'left'; g2.fillStyle = TXT;
      const cut = d.int ? 9 : 13;
      g2.fillText(d.name.length > cut ? d.name.slice(0, cut - 1) + '…' : d.name, 4, y0 + RH / 2);
      g2.strokeStyle = d.input ? '#5aa9ff' : '#f2b53a'; g2.lineWidth = 1.6;
      g2.beginPath();
      if (d.int) { // un mot : courbe, mise à l'échelle de sa plus grande valeur sur la période
        const col = kInt++;
        let max = d.kind === 'las' || d.kind === 'pot' || d.kind === 'tniv' || d.kind === 'tve' || d.kind === 'tvs' ? 27648 : d.kind === 'dvit' || d.kind === 'dcons' ? 16384 : 1;
        for (let k = 0; k < cInt; k++) max = Math.max(max, Math.abs(dInt[k * wInt + col]));
        for (let k = 0; k < cInt; k++) {
          const x = LBL + (n - cInt + k) * pw, y = lo - (lo - hi) * Math.max(0, dInt[k * wInt + col]) / max;
          if (k) g2.lineTo(x, y); else g2.moveTo(x, y);
        }
        g2.stroke();
        if (cInt) { g2.fillStyle = '#9aa4b2'; g2.textAlign = 'right'; g2.fillText(String(dInt[(cInt - 1) * wInt + col]), LBL - 4, y0 + RH / 2); }
        return;
      }
      let prev = -1;
      for (let k = 0; k < count; k++) {
        const bit = i < 32 ? (data[k * 2] >>> i) & 1 : (data[k * 2 + 1] >>> (i - 32)) & 1;
        const x = LBL + (n - count + k) * pw, y = bit ? hi : lo;
        if (prev < 0) g2.moveTo(x, y); else if (bit !== prev) { g2.lineTo(x, prev ? hi : lo); g2.lineTo(x, y); }
        prev = bit;
      }
      if (prev >= 0) g2.lineTo(LBL + n * pw, prev ? hi : lo);
      g2.stroke();
    });
    if (!IO.length) { g2.fillStyle = '#9aa4b2'; g2.textAlign = 'left'; g2.fillText("Cette scène n'a encore aucune entrée ni sortie.", 8, 12); }
    // Curseurs de mesure A et B (numéros de cycle : ils défilent avec les courbes)
    const now = Math.round(state()[2]);
    chGeo = { LBL, pw, n, now, W };
    [['A', chCur.a, '#5aa9ff'], ['B', chCur.b, '#f2b53a']].forEach(([lb, cyc, col]) => {
      if (cyc == null) return;
      const x = LBL + (n - (now - cyc)) * pw;
      if (x < LBL || x > W) return;
      g2.strokeStyle = col; g2.lineWidth = 1.5; g2.setLineDash([4, 3]);
      g2.beginPath(); g2.moveTo(x, 0); g2.lineTo(x, H - 18); g2.stroke(); g2.setLineDash([]);
      g2.fillStyle = col; g2.textAlign = 'center'; g2.fillText(lb, x, H - 9);
    });
    const t = chCur.a != null && chCur.b != null ? 'A → B : ' + Math.abs(chCur.b - chCur.a) * 10 + ' ms (' + Math.abs(chCur.b - chCur.a) + ' cycles)' : chCur.a != null ? 'Touchez le chronogramme pour placer le curseur B.' : 'Touchez le chronogramme pour placer le curseur A, puis le curseur B : l\'écart s\'affiche ici.';
    if ($('chCurTxt').textContent !== t) $('chCurTxt').textContent = t;
    $('chClear').disabled = chCur.a == null; // rien à effacer : le bouton attend
  }
  // Curseurs : un toucher place A, le suivant B, le suivant recommence avec A.
  let chCur = { a: null, b: null }, chGeo = null;
  $('chrono').addEventListener('click', (e) => {
    if (!chGeo) return;
    const r = $('chrono').getBoundingClientRect(), x = (e.clientX - r.left) * (chGeo.W / (r.width || 1));
    if (x < chGeo.LBL) return;
    const cyc = Math.round(chGeo.now - (chGeo.n - (x - chGeo.LBL) / chGeo.pw));
    if (chCur.a == null || chCur.b != null) chCur = { a: cyc, b: null }; else chCur.b = cyc;
    renderChrono();
  });
  $('chClear').addEventListener('click', () => { chCur = { a: null, b: null }; renderChrono(); });


  // ---------- Éditeurs ladder et GRAFCET ----------
  // Les deux éditeurs produisent du texte de programme, que le cœur vérifie comme n'importe quel autre.
  const REF_RE = /^[A-Z_][A-Z0-9_]{0,23}(\.(Q|%X([0-9]|[12][0-9]|3[01])))?$/;
  const NAME_RE = /^[A-Z_][A-Z0-9_]{0,23}$/;
  // Opérande d'une comparaison : un nombre, ou une variable (mot, .ET, .CV)
  const OPD_RE = /^(-?[0-9]{1,5}|[A-Z_][A-Z0-9_]{0,23}(\.(ET|CV))?)$/;
  const CMP_OPS = ['=', '<>', '<', '>', '<=', '>='];
  const BLOCKS = ['TON', 'TOF', 'CTU', 'CTD'];
  const COND_RE = /^[A-Za-z0-9_ .%()<>=+\-*\/#]{0,120}$/;
  // Parenthèses bien fermées : sinon « B1) OR (B2 » sortirait de la parenthèse où le programme range la condition
  const okParens = (c) => { let d = 0; for (const ch of c) { if (ch === '(') d++; else if (ch === ')' && --d < 0) return false; } return d === 0; };
  const okCond = (c) => typeof c === 'string' && COND_RE.test(c) && c.indexOf('//') < 0 && c.indexOf('(*') < 0 && okParens(c);
  const okMs = (v) => Number.isInteger(v) && v >= 0 && v <= 3600000;
  const boolIO = (input) => IO.filter((d) => !d.int && d.input === input).map((d) => d.name);
  function fillList(id, names) { const dl = $(id); dl.textContent = ''; names.forEach((n) => { const o = mk('option'); o.value = n; dl.appendChild(o); }); }
  function nameField(value, listId, label, re, onChange) {
    const inp = mk('input', 'mono nm'); inp.type = 'text'; inp.value = value || ''; inp.maxLength = 30; inp.setAttribute('list', listId);
    inp.setAttribute('aria-label', label); inp.autocapitalize = 'characters'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.placeholder = 'nom';
    const check = () => { inp.value = inp.value.trim().toUpperCase(); const ok = re.test(inp.value); inp.classList.toggle('bad', !ok); if (ok) onChange(inp.value); else onChange(''); };
    inp.addEventListener('change', check); inp.classList.toggle('bad', !re.test(inp.value));
    return inp;
  }
  function msField(value, label, onChange) {
    const inp = mk('input', 'mono ms'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 7; inp.value = String(value || 0); inp.setAttribute('aria-label', label);
    inp.addEventListener('change', () => { const v = parseInt(inp.value, 10); const ok = okMs(v); inp.value = String(ok ? v : 0); onChange(ok ? v : 0); });
    return inp;
  }
  const iconBtn = (text, label, fn) => { const b = mk('button', 'ic', text); b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  // Remplace le programme par un texte généré, puis le charge dans l'automate.
  function applyGenerated(text, msgEl, what) {
    src.value = text;
    const [ok, msg] = compile(true);
    msgEl.textContent = ok ? what + ' appliqué au programme. ' + msg : 'Le programme généré est refusé : ' + msg;
    msgEl.className = ok ? 'okmsg' : 'err';
    return ok;
  }

  // --- Ladder : une liste de réseaux. Chaque réseau = des branches en parallèle (OU) de contacts en série (ET), puis une bobine.
  const COILS = [['=', 'Bobine ( )'], ['S', 'Mise à 1 (S)'], ['R', 'Mise à 0 (R)'], ['TON', 'Temporisation (TON)'], ['TOF', 'Temporisation à la retombée (TOF)'], ['CTU', 'Compteur (CTU)'], ['CTD', 'Décompteur (CTD)']];
  let lad = { rungs: [] }, ladGen = null;
  // Nom libre d'un réseau : une seule ligne, 60 caractères, sans caractère de commande (il finit en commentaire dans le programme).
  const okTitle = (t) => (typeof t === 'string' ? t.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60) : '');
  // Un réseau : des lignes en parallèle (br), chacune une suite d'éléments en série.
  // Un élément est un contact { n, neg } ou un groupe { par: [[contacts], [contacts], ...] } :
  // des contacts en parallèle au milieu d'une ligne, par exemple A ET (B OU C) ET D.
  const isGrp = (x) => !!x && Array.isArray(x.par);
  function ladEach(row, fn) { row.forEach((x) => { if (isGrp(x)) x.par.forEach((b) => b.forEach(fn)); else fn(x); }); }
  const cleanCt = (c) => {
    const o = { n: c && typeof c.n === 'string' && REF_RE.test(c.n) ? c.n : '', neg: !!(c && c.neg) };
    if (c && (c.e === 'P' || c.e === 'N')) { o.e = c.e; o.neg = false; }
    if (c && c.cmp && typeof c.cmp === 'object') {
      const ok = (v) => (typeof v === 'string' && OPD_RE.test(v) ? v : '');
      o.cmp = { a: ok(c.cmp.a), op: CMP_OPS.indexOf(c.cmp.op) >= 0 ? c.cmp.op : '>', b: ok(c.cmp.b) }; o.n = ''; o.neg = false; delete o.e;
    }
    return o;
  };
  // Range un réseau : groupes vides retirés, groupe d'une seule branche remis à plat, lignes vides retirées.
  function ladNorm(g) {
    g.br = g.br.map((row) => {
      const out = [];
      row.forEach((x) => {
        if (!x) return;
        if (!isGrp(x)) { out.push(x); return; }
        x.par = x.par.map((b) => b.filter(Boolean)).filter((b) => b.length);
        if (x.par.length === 1) out.push(...x.par[0]); else if (x.par.length) out.push(x);
      });
      return out;
    });
    const full = g.br.filter((r) => r.length);
    g.br = full.length ? full : [[]];
    return g;
  }
  function cleanLad(o) { // tout ce qui vient du stockage est revérifié
    const r = { rungs: [] };
    if (!o || !Array.isArray(o.rungs)) return r;
    o.rungs.slice(0, 40).forEach((g) => {
      if (!g || !Array.isArray(g.br) || !g.coil) return;
      const br = g.br.slice(0, 6).map((b) => (Array.isArray(b) ? b.slice(0, 8) : []).map((x) => (isGrp(x)
        ? { par: x.par.slice(0, 4).map((pb) => (Array.isArray(pb) ? pb.slice(0, 8) : []).filter((c) => !isGrp(c)).map(cleanCt)) }
        : cleanCt(x))));
      const t = COILS.some((c) => c[0] === g.coil.t) ? g.coil.t : '=';
      const pv = Number.isInteger(g.coil.pv) && g.coil.pv >= -32768 && g.coil.pv <= 32767 ? g.coil.pv : 5;
      const rr = typeof g.coil.r === 'string' && NAME_RE.test(g.coil.r) ? g.coil.r : '';
      r.rungs.push(ladNorm({ t: okTitle(g.t), br: br.length ? br : [[]], coil: { t, n: typeof g.coil.n === 'string' && NAME_RE.test(g.coil.n) ? g.coil.n : '', ms: okMs(g.coil.ms) ? g.coil.ms : 1000, pv, r: rr } }));
    });
    return r;
  }
  const pb_multi = (t) => / AND /.test(t);
  const saveLad = () => store.set(K_LAD, JSON.stringify(lad));
  function ladToScl() {
    const io = new Set(IO.map((d) => d.name)), ioInt = new Set(IO.filter((d) => d.int).map((d) => d.name));
    const blocks = new Map(), mems = new Set(), ints = new Set(), edges = [];
    lad.rungs.forEach((g) => { if (BLOCKS.indexOf(g.coil.t) >= 0 && g.coil.n) blocks.set(g.coil.n, g.coil.t); });
    const isNum = (v) => /^-?[0-9]+$/.test(v);
    const useBool = (n) => { const base = n.split('.')[0]; if (!io.has(base) && !blocks.has(base)) mems.add(base); };
    const useInt = (v) => { if (isNum(v)) return; const base = v.split('.')[0]; if (!io.has(base) && !blocks.has(base)) ints.add(base); };
    const lines = [];
    for (let k = 0; k < lad.rungs.length; k++) {
      const g = lad.rungs[k], where = 'Réseau ' + (k + 1) + ' : ';
      if (!g.coil.n) return { err: where + 'la bobine n\'a pas de nom valide.' };
      const terms = [], pre = [];
      for (const b of g.br) {
        if (!b.length) continue;
        let bad = '';
        ladEach(b, (c) => {
          if (c.cmp) { if (!c.cmp.a || !c.cmp.b) bad = 'une comparaison n\'est pas complète.'; else { useInt(c.cmp.a); useInt(c.cmp.b); } }
          else if (!c.n) bad = 'un contact n\'a pas de nom valide.';
          else useBool(c.n);
        });
        if (bad) return { err: where + bad };
        const ct = (c) => {
          if (c.cmp) return '(' + c.cmp.a + ' ' + c.cmp.op + ' ' + c.cmp.b + ')';
          if (c.e) { // front montant ou descendant : un bloc R_TRIG ou F_TRIG caché, appelé juste avant le réseau
            const id = (c.e === 'P' ? 'FRONT_M' : 'FRONT_D') + (edges.length + 1);
            edges.push([id, c.e === 'P' ? 'R_TRIG' : 'F_TRIG']); pre.push(id + '(CLK := ' + c.n + ');');
            return id + '.Q';
          }
          return (c.neg ? 'NOT ' : '') + c.n;
        };
        terms.push(b.map((x) => (isGrp(x) ? '(' + x.par.map((pb) => pb.map(ct).join(' AND ')).map((t) => (x.par.length > 1 && pb_multi(t) ? '(' + t + ')' : t)).join(' OR ') + ')' : ct(x))).join(' AND '));
      }
      const e = !terms.length ? 'TRUE' : terms.length === 1 ? terms[0] : terms.map((t) => '(' + t + ')').join(' OR ');
      const c = g.coil;
      if (BLOCKS.indexOf(c.t) < 0 && !io.has(c.n)) mems.add(c.n);
      if ((c.t === 'CTU' || c.t === 'CTD') && c.r) useBool(c.r);
      lines.push('// Réseau ' + (k + 1) + (okTitle(g.t) ? ' : ' + okTitle(g.t) : ''));
      lines.push(...pre);
      if (c.t === '=') lines.push(c.n + ' := ' + e + ';');
      else if (c.t === 'S') lines.push('IF ' + e + ' THEN ' + c.n + ' := TRUE; END_IF;');
      else if (c.t === 'R') lines.push('IF ' + e + ' THEN ' + c.n + ' := FALSE; END_IF;');
      else if (c.t === 'CTU') lines.push(c.n + '(CU := ' + e + (c.r ? ', R := ' + c.r : '') + ', PV := ' + c.pv + ');');
      else if (c.t === 'CTD') lines.push(c.n + '(CD := ' + e + (c.r ? ', LD := ' + c.r : '') + ', PV := ' + c.pv + ');');
      else lines.push(c.n + '(IN := ' + e + ', PT := T#' + c.ms + 'ms);');
    }
    const head = ["// Programme généré par l'éditeur ladder de Learn I/O.", "// Modifiez-le dans l'onglet Ladder : une nouvelle application remplace ce texte."];
    const decl = [];
    blocks.forEach((t, n) => { mems.delete(n); ints.delete(n); });
    ints.forEach((n) => { if (ioInt.has(n)) ints.delete(n); mems.delete(n); });
    if (mems.size) decl.push('  ' + Array.from(mems).join(', ') + ' : BOOL;');
    if (ints.size) decl.push('  ' + Array.from(ints).join(', ') + ' : INT;');
    for (const t of BLOCKS) { const l = Array.from(blocks).filter((x) => x[1] === t).map((x) => x[0]); if (l.length) decl.push('  ' + l.join(', ') + ' : ' + t + ';'); }
    for (const t of ['R_TRIG', 'F_TRIG']) { const l = edges.filter((x) => x[1] === t).map((x) => x[0]); if (l.length) decl.push('  ' + l.join(', ') + ' : ' + t + ';'); }
    if (decl.length) head.push('VAR', ...decl, 'END_VAR');
    return { text: head.concat('', lines).join('\n') + '\n' };
  }
  // --- Éditeur ladder visuel : une palette, un schéma, et deux gestes équivalents :
  // glisser un élément de la palette sur le fil, ou toucher l'élément puis toucher l'endroit voulu.
  const LTOOLS = [['no', '┤ ├', 'Contact'], ['nc', '┤/├', 'Contact inversé'], ['P', '┤P├', 'Front montant'], ['N', '┤N├', 'Front descendant'], ['cmp', '┤>├', 'Comparaison'],
    ['=', '( )', 'Bobine'], ['S', '(S)', 'Mise à 1'], ['R', '(R)', 'Mise à 0'], ['TON', 'TON', 'Temporisation'], ['TOF', 'TOF', 'Retombée'], ['CTU', 'CTU', 'Compteur'], ['CTD', 'CTD', 'Décompteur']];
  const isCT = (t) => t === 'no' || t === 'nc' || t === 'P' || t === 'N' || t === 'cmp';
  const newCt = (t) => (t === 'cmp' ? { n: '', neg: false, cmp: { a: '', op: '>', b: '0' } } : t === 'P' || t === 'N' ? { n: '', neg: false, e: t } : { n: '', neg: t === 'nc' });
  const ctType = (c) => (c.cmp ? 'cmp' : c.e ? c.e : c.neg ? 'nc' : 'no');
  let ladTool = null, ladSel = null, ladDrag = null, ladSkip = false, ladMulti = false;
  function ladHint(t, bad) { const m = $('ladMsg'); m.textContent = t || ''; m.className = t ? (bad ? 'err' : 'sub') : ''; }
  function ladArm(kind, move) { const e = $('ladEdit'); e.dataset.ltool = kind || ''; e.dataset.lmove = move ? '1' : ''; }
  function ladSetTool(t) {
    ladTool = ladTool === t ? null : t;
    document.querySelectorAll('#ladPal button').forEach((b2) => b2.setAttribute('aria-pressed', b2.dataset.tool === ladTool));
    ladArm(ladTool ? (isCT(ladTool) ? 'contact' : 'coil') : '', false);
    ladHint(!ladTool ? '' : isCT(ladTool) ? 'Touchez maintenant un endroit du fil (en pointillés) pour y poser le contact.' : 'Touchez maintenant la bobine à remplacer, ou la zone « nouveau réseau ».');
  }
  // Où est un contact : { k, b, c } dans une ligne, ou { k, b, c, gb, gc } dans la branche gb du groupe posé en c.
  const ladList = (L) => (L.gb == null ? lad.rungs[L.k].br[L.b] : lad.rungs[L.k].br[L.b][L.c].par[L.gb]);
  const ladIdx = (L) => (L.gb == null ? L.c : L.gc);
  const sameLoc = (a, b) => a && b && a.k === b.k && a.b === b.b && a.c === b.c && a.gb === b.gb && a.gc === b.gc;
  // Pose un élément de la palette (type) ou déplace un contact existant (from) vers une cible.
  // Cibles : slot (ligne), gslot (branche d'un groupe), gnew (nouvelle branche d'un groupe), newbr (nouvelle ligne), new (nouveau réseau).
  function ladPut(type, tg, from) {
    const R = lad.rungs, fail = (t) => { ladHint(t, true); return false; };
    if (from || isCT(type)) {
      const item = from ? ladList(from)[ladIdx(from)] : newCt(type);
      if (!item || isGrp(item)) return false;
      let list, k = tg.k, i = tg.i, sel;
      if (tg.d === 'slot') { list = R[k].br[tg.b]; sel = { k, b: tg.b }; }
      else if (tg.d === 'gslot') { list = R[k].br[tg.b][tg.c].par[tg.gb]; sel = { k, b: tg.b, c: tg.c, gb: tg.gb }; }
      else if (tg.d === 'gnew') {
        const gp = R[k].br[tg.b][tg.c];
        if (gp.par.length >= 4) return fail('Quatre branches au maximum dans un groupe en parallèle.');
        list = []; gp.par.push(list); i = 0; sel = { k, b: tg.b, c: tg.c, gb: gp.par.length - 1 };
      } else if (tg.d === 'newbr') {
        if (R[k].br.length === 1 && !R[k].br[0].length) list = R[k].br[0];
        else { if (R[k].br.length >= 6) return fail('Six branches au maximum par réseau.'); list = []; R[k].br.push(list); }
        i = 0; sel = { k, b: R[k].br.indexOf(list) };
      } else if (tg.d === 'new') {
        if (R.length >= 40) return fail('Quarante réseaux au maximum.');
        list = []; R.push({ br: [list], coil: { t: '=', n: '', ms: 1000 } }); k = R.length - 1; i = 0; sel = { k, b: 0 };
      } else return false;
      const src = from ? ladList(from) : null;
      if (src !== list && list.length >= 8) return fail('Huit éléments au maximum sur une ligne.');
      // On marque l'ancienne place (null) avant d'insérer : les positions restent justes, le rangement retire la marque.
      if (from) src[ladIdx(from)] = null;
      list.splice(i, 0, item);
      ladNorm(R[k]); if (from && from.k !== k) ladNorm(R[from.k]);
      ladSel = ladFind(item);
    } else if (tg.d === 'coil') { R[tg.k].coil.t = type; ladSel = { k: tg.k, coil: true }; }
    else if (tg.d === 'new') {
      if (R.length >= 40) return fail('Quarante réseaux au maximum.');
      R.push({ br: [[]], coil: { t: type, n: '', ms: 1000 } }); ladSel = { k: R.length - 1, coil: true };
    } else return false;
    ladHint('');
    saveLad(); renderLadEd(); return true;
  }
  // Retrouve la place d'un contact après un changement.
  function ladFind(item) {
    for (let k = 0; k < lad.rungs.length; k++) for (let b = 0; b < lad.rungs[k].br.length; b++) {
      const row = lad.rungs[k].br[b];
      for (let c = 0; c < row.length; c++) {
        if (row[c] === item) return { k, b, c };
        if (isGrp(row[c])) for (let gb = 0; gb < row[c].par.length; gb++) { const gc = row[c].par[gb].indexOf(item); if (gc >= 0) return { k, b, c, gb, gc }; }
      }
    }
    return null;
  }
  function ladDelContact(L) {
    const list = ladList(L);
    if (L.c2 != null && L.gb == null) list.splice(Math.min(L.c, L.c2), Math.abs(L.c2 - L.c) + 1); else list.splice(ladIdx(L), 1);
    ladNorm(lad.rungs[L.k]);
    ladSel = null; saveLad(); renderLadEd();
  }
  // « En parallèle (OU) » : sur une plage de contacts d'une ligne, ou sur un contact déjà dans un groupe (nouvelle branche).
  function ladParallel(L) {
    const g = lad.rungs[L.k], row = g.br[L.b], nc = { n: '', neg: false };
    if (L.gb != null) {
      const gp = row[L.c];
      if (gp.par.length >= 4) { ladHint('Quatre branches au maximum dans un groupe en parallèle.', true); return; }
      gp.par.push([nc]);
    } else {
      const c0 = Math.min(L.c, L.c2 == null ? L.c : L.c2), c1 = Math.max(L.c, L.c2 == null ? L.c : L.c2), part = row.slice(c0, c1 + 1);
      if (part.length === 1 && isGrp(part[0])) { if (part[0].par.length >= 4) { ladHint('Quatre branches au maximum dans un groupe en parallèle.', true); return; } part[0].par.push([nc]); }
      else if (part.some(isGrp)) { ladHint('La sélection contient déjà un groupe en parallèle : choisissez seulement des contacts simples.', true); return; }
      else row.splice(c0, c1 - c0 + 1, { par: [part, [nc]] });
    }
    ladNorm(g); ladSel = ladFind(nc); ladMulti = false;
    ladHint('Contact ajouté en parallèle : donnez-lui un nom.', false);
    saveLad(); renderLadEd();
  }
  const SW = '#e6e9ed', LMONO = 'ui-monospace,Menlo,Consolas,monospace';
  function symContact(neg, mark) {
    const g = svg('svg', { width: 84, height: 26, viewBox: '0 0 84 26', 'aria-hidden': 'true' });
    [[0, 13, 32, 13, 2], [52, 13, 84, 13, 2], [32, 3, 32, 23, 3], [52, 3, 52, 23, 3]].forEach((l, j) => g.appendChild(svg('line', { x1: l[0], y1: l[1], x2: l[2], y2: l[3], stroke: SW, 'stroke-width': l[4], class: j ? '' : 'in' })));
    if (neg) g.appendChild(svg('line', { x1: 36, y1: 22, x2: 48, y2: 4, stroke: SW, 'stroke-width': 2 }));
    // Front (P, N) ou comparaison (>, = ...) : la marque au milieu du contact
    if (mark) g.appendChild(svg('text', { x: 42, y: 18, 'text-anchor': 'middle', fill: '#f2b53a', 'font-size': mark.length > 1 ? 11 : 13, 'font-weight': 700, 'font-family': LMONO }, mark));
    return g;
  }
  function symCoil(t) {
    const g = svg('svg', { width: 110, height: 26, viewBox: '0 0 110 26', 'aria-hidden': 'true' });
    if (BLOCKS.indexOf(t) >= 0) {
      g.appendChild(svg('line', { x1: 0, y1: 13, x2: 28, y2: 13, stroke: SW, 'stroke-width': 2, class: 'in' })); g.appendChild(svg('line', { x1: 82, y1: 13, x2: 110, y2: 13, stroke: SW, 'stroke-width': 2 }));
      g.appendChild(svg('rect', { x: 28, y: 1.5, width: 54, height: 23, fill: 'none', stroke: SW, 'stroke-width': 2, rx: 3 }));
      g.appendChild(svg('text', { x: 55, y: 18, 'text-anchor': 'middle', fill: SW, 'font-size': 12, 'font-weight': 700, 'font-family': LMONO }, t));
    } else {
      g.appendChild(svg('line', { x1: 0, y1: 13, x2: 39, y2: 13, stroke: SW, 'stroke-width': 2, class: 'in' })); g.appendChild(svg('line', { x1: 71, y1: 13, x2: 110, y2: 13, stroke: SW, 'stroke-width': 2 }));
      g.appendChild(svg('path', { d: 'M46 3 Q34 13 46 23', fill: 'none', stroke: SW, 'stroke-width': 2.5 })); g.appendChild(svg('path', { d: 'M64 3 Q76 13 64 23', fill: 'none', stroke: SW, 'stroke-width': 2.5 }));
      if (t !== '=') g.appendChild(svg('text', { x: 55, y: 18, 'text-anchor': 'middle', fill: SW, 'font-size': 13, 'font-weight': 700, 'font-family': LMONO }, t));
    }
    return g;
  }
  function ladInspector(k, names) {
    const g = lad.rungs[k], box = mk('div', 'linsp'), redo2 = () => { saveLad(); renderLadEd(); };
    const chipRow = (list, cur, pick) => {
      const r = mk('div', 'acts');
      list.forEach((n) => { const b2 = mk('button', 'chip mono', n); b2.setAttribute('aria-pressed', n === cur); b2.addEventListener('click', () => pick(n)); r.appendChild(b2); });
      return r;
    };
    const act = (text, id, fn, cls) => { const b2 = mk('button', cls || null, text); b2.dataset.act = id; b2.addEventListener('click', fn); return b2; };
    if (ladSel.coil) {
      const c = g.coil;
      box.appendChild(mk('b', null, ({ TON: 'Temporisation', TOF: 'Temporisation à la retombée', CTU: 'Compteur', CTD: 'Décompteur' }[c.t] || 'Bobine') + ' du réseau ' + (k + 1)));
      const ts = mk('select'); ts.setAttribute('aria-label', 'Type de bobine');
      COILS.forEach(([v, l]) => { const o = mk('option', null, l); o.value = v; ts.appendChild(o); });
      ts.value = c.t; ts.addEventListener('change', () => { c.t = ts.value; redo2(); });
      const blk = BLOCKS.indexOf(c.t) >= 0, cnt = c.t === 'CTU' || c.t === 'CTD';
      const row = mk('div', 'row'); row.append(ts, nameField(c.n, 'dlCoils', blk ? 'Nom du bloc' : 'Nom de la bobine', NAME_RE, (v) => { c.n = v; redo2(); }));
      if (c.t === 'TON' || c.t === 'TOF') row.append(msField(c.ms, 'Durée en millisecondes', (v) => { c.ms = v; redo2(); }), mk('span', 'sub', 'ms'));
      if (cnt) {
        const pv = mk('input', 'mono'); pv.type = 'number'; pv.min = '-32768'; pv.max = '32767'; pv.step = '1'; pv.value = String(c.pv == null ? 5 : c.pv); pv.dataset.f = 'pv';
        pv.setAttribute('aria-label', c.t === 'CTU' ? 'Valeur à atteindre (PV)' : 'Valeur de départ (PV)'); pv.style.width = '7em';
        pv.addEventListener('change', () => { const v = parseInt(pv.value, 10); if (Number.isInteger(v) && v >= -32768 && v <= 32767) { c.pv = v; redo2(); } else pv.value = String(c.pv); });
        row.append(mk('span', 'sub', 'PV'), pv);
      }
      box.appendChild(row);
      if (cnt) {
        const r2 = mk('div', 'row'); const rf = nameField(c.r || '', 'dlContacts', c.t === 'CTU' ? 'Remise à zéro (R), facultatif' : 'Chargement de PV (LD), facultatif', /^([A-Z_][A-Z0-9_]{0,23})?$/, (v) => { c.r = v; redo2(); });
        rf.dataset.f = 'r'; r2.append(mk('span', 'sub', c.t === 'CTU' ? 'Remise à zéro' : 'Chargement'), rf); box.appendChild(r2);
      }
      if (!blk) box.appendChild(chipRow(names.coils, c.n, (n) => { c.n = n; redo2(); }));
      else box.appendChild(mk('p', 'sub', !c.n ? 'Donnez-lui un nom, par exemple ' + ({ TON: 'T1', TOF: 'T1', CTU: 'C1', CTD: 'C1' }[c.t]) + '.'
        : c.t === 'TON' ? 'Le contact ' + c.n + '.Q passe à 1 quand le réseau est à 1 depuis ' + c.ms + ' ms.'
        : c.t === 'TOF' ? 'Le contact ' + c.n + '.Q reste à 1 encore ' + c.ms + ' ms après que le réseau est retombé à 0.'
        : c.t === 'CTU' ? 'Compte les fronts montants du réseau. ' + c.n + '.Q passe à 1 quand ' + c.n + '.CV atteint ' + c.pv + '.'
        : 'Décompte les fronts montants du réseau à partir de ' + c.pv + ' (après un chargement). ' + c.n + '.Q passe à 1 à 0.'));
    } else if (ladSel.c2 != null && ladSel.c2 !== ladSel.c) {
      // Plusieurs éléments d'une même ligne
      const row0 = g.br[ladSel.b], c0 = Math.min(ladSel.c, ladSel.c2), c1 = Math.max(ladSel.c, ladSel.c2);
      const nm = row0.slice(c0, c1 + 1).map((x) => (isGrp(x) ? '(…)' : x.n || '?'));
      box.appendChild(mk('b', null, nm.length + ' éléments sélectionnés : ' + nm.join(', ')));
      const row = mk('div', 'row');
      row.append(act('+ en parallèle de ces contacts (OU)', 'par', () => ladParallel(ladSel)),
        act('Supprimer', 'del', () => ladDelContact(ladSel), 'danger'),
        act('Annuler la sélection', 'unsel', () => { ladSel = { k, b: ladSel.b, c: ladSel.c }; ladMulti = false; renderLadEd(); }));
      box.appendChild(row);
    } else {
      const list = ladList(ladSel), c = list && list[ladIdx(ladSel)];
      if (!c || isGrp(c)) return null;
      const inGrp = ladSel.gb != null;
      box.appendChild(mk('b', null, (c.cmp ? 'Comparaison' : 'Contact') + ' du réseau ' + (k + 1) + (inGrp ? ', dans un groupe en parallèle' : '')));
      // Sorte de contact : normal, inversé, front montant, front descendant, comparaison
      const kinds = mk('div', 'acts');
      [['no', '┤ ├ Normal'], ['nc', '┤/├ Inversé'], ['P', '┤P├ Front montant'], ['N', '┤N├ Front descendant'], ['cmp', '┤>├ Comparaison']].forEach(([v, l]) => {
        const b2 = mk('button', 'chip', l); b2.dataset.kind = v; b2.setAttribute('aria-pressed', String(ctType(c) === v));
        b2.addEventListener('click', () => { const n0 = c.n; const nc = newCt(v); Object.keys(c).forEach((key) => delete c[key]); Object.assign(c, nc); if (v !== 'cmp') c.n = n0 || ''; redo2(); });
        kinds.appendChild(b2);
      });
      box.appendChild(kinds);
      const row = mk('div', 'row'), i0 = ladIdx(ladSel);
      if (c.cmp) {
        const ops = mk('div', 'acts');
        CMP_OPS.forEach((op) => { const b2 = mk('button', 'chip mono', op); b2.dataset.op = op; b2.setAttribute('aria-pressed', String(c.cmp.op === op)); b2.addEventListener('click', () => { c.cmp.op = op; redo2(); }); ops.appendChild(b2); });
        const fa = nameField(c.cmp.a, 'dlInts', 'Valeur de gauche (variable ou nombre)', OPD_RE, (v) => { c.cmp.a = v; redo2(); });
        const fb = nameField(c.cmp.b, 'dlInts', 'Valeur de droite (variable ou nombre)', OPD_RE, (v) => { c.cmp.b = v; redo2(); });
        fa.dataset.cmp = 'a'; fb.dataset.cmp = 'b';
        const rc = mk('div', 'row'); rc.append(fa, ops, fb); box.appendChild(rc);
        box.appendChild(mk('p', 'sub', 'Passant quand la comparaison est vraie. Exemples : CUVE_NIV > 20000, C1.CV >= 5, T1.ET < 300.'));
      } else {
        box.appendChild(chipRow(names.contacts, c.n, (n) => { c.n = n; redo2(); }));
        row.append(nameField(c.n, 'dlContacts', 'Nom du contact', REF_RE, (v) => { c.n = v; redo2(); }));
        if (c.e) box.appendChild(mk('p', 'sub', c.e === 'P' ? 'Passant un seul cycle, quand la variable passe de 0 à 1.' : 'Passant un seul cycle, quand la variable passe de 1 à 0.'));
      }
      row.append(
        act('←', 'left', () => { if (i0 > 0) { list.splice(i0 - 1, 0, list.splice(i0, 1)[0]); ladSel = ladFind(c); redo2(); } }, 'ic'),
        act('→', 'right', () => { if (i0 < list.length - 1) { list.splice(i0 + 1, 0, list.splice(i0, 1)[0]); ladSel = ladFind(c); redo2(); } }, 'ic'),
        act('Supprimer', 'del', () => ladDelContact(ladSel), 'danger'));
      box.appendChild(row);
      const row2 = mk('div', 'row');
      row2.append(act('+ en parallèle (OU)', 'par', () => ladParallel(ladSel)),
        act('+ en série (ET)', 'ser', () => { if (list.length >= 8) { ladHint('Huit éléments au maximum sur une ligne.', true); return; } const nc = { n: '', neg: false }; list.splice(i0 + 1, 0, nc); ladSel = ladFind(nc); redo2(); }));
      if (!inGrp) {
        const mb = act(ladMulti ? 'Touchez le dernier contact…' : 'Choisir plusieurs contacts', 'multi', () => { ladMulti = !ladMulti; renderLadEd(); });
        mb.setAttribute('aria-pressed', String(ladMulti)); row2.appendChild(mb);
      }
      box.appendChild(row2);
      if (ladMulti) box.appendChild(mk('p', 'sub', 'Touchez un autre contact de la même ligne : tous ceux entre les deux seront sélectionnés. Ensuite, « + en parallèle (OU) » met un contact en parallèle de ce morceau seulement. À la souris : Maj + clic.'));
    }
    return box;
  }
  function renderLadEd() {
    const box = $('ladEd'); box.textContent = '';
    const mems = new Set(), tons = [];
    const ints = IO.filter((d) => d.int).map((d) => d.name);
    lad.rungs.forEach((g) => { if (g.coil.n) { if (BLOCKS.indexOf(g.coil.t) >= 0) { tons.push(g.coil.n + '.Q'); ints.push(g.coil.n + (g.coil.t === 'CTU' || g.coil.t === 'CTD' ? '.CV' : '.ET')); } else if (!IO.some((d) => d.name === g.coil.n)) mems.add(g.coil.n); } });
    const names = { contacts: boolIO(true).concat(boolIO(false), Array.from(mems), tons), coils: boolIO(false).concat(Array.from(mems)) };
    fillList('dlContacts', names.contacts); fillList('dlCoils', names.coils); fillList('dlInts', ints);
    if (ladSel && !lad.rungs[ladSel.k]) ladSel = null;
    if (ladSel && !ladSel.coil) { let ok2 = false; try { const l = ladList(ladSel); ok2 = !!l && l[ladIdx(ladSel)] != null && (ladSel.c2 == null || ladSel.c2 < l.length); } catch (e) { ok2 = false; } if (!ok2) ladSel = null; }
    const redo2 = () => { saveLad(); renderLadEd(); };
    const target = (el, d, k, b2, i, label) => { el.dataset.d = d; if (k != null) el.dataset.k = k; if (b2 != null) el.dataset.b = b2; if (i != null) el.dataset.i = i; el.setAttribute('aria-label', label); return el; };
    lad.rungs.forEach((g, k) => {
      const card = mk('div', 'rung lrung');
      const head = mk('div', 'row'), ti = mk('input', 'ltitle');
      ti.type = 'text'; ti.maxLength = 60; ti.value = okTitle(g.t); ti.placeholder = 'nom du réseau (facultatif)'; ti.setAttribute('aria-label', 'Nom du réseau ' + (k + 1)); ti.autocomplete = 'off';
      ti.addEventListener('change', () => { g.t = okTitle(ti.value); ti.value = g.t; saveLad(); });
      head.append(mk('b', null, 'Réseau ' + (k + 1)), ti);
      if (k > 0) head.appendChild(iconBtn('↑', 'Monter le réseau ' + (k + 1), () => { lad.rungs.splice(k - 1, 0, lad.rungs.splice(k, 1)[0]); ladSel = null; redo2(); }));
      if (k < lad.rungs.length - 1) head.appendChild(iconBtn('↓', 'Descendre le réseau ' + (k + 1), () => { lad.rungs.splice(k + 1, 0, lad.rungs.splice(k, 1)[0]); ladSel = null; redo2(); }));
      head.appendChild(iconBtn('✕', 'Supprimer le réseau ' + (k + 1), () => { lad.rungs.splice(k, 1); ladSel = null; redo2(); }));
      card.appendChild(head);
      const lr = mk('div', 'lr'), lbr = mk('div', 'lbr');
      // Un contact du schéma (L : sa place)
      const ctEl = (c, L) => {
        const inRange = ladSel && !ladSel.coil && ladSel.k === L.k && ladSel.b === L.b && L.gb == null && ladSel.gb == null && ladSel.c2 != null && L.c >= Math.min(ladSel.c, ladSel.c2) && L.c <= Math.max(ladSel.c, ladSel.c2);
        const el = mk('button', 'lc' + (sameLoc(ladSel, L) || inRange ? ' sel' : '') + (c.n ? '' : ' bad'));
        el.dataset.k = L.k; el.dataset.b = L.b; el.dataset.c = L.c; if (L.gb != null) { el.dataset.gb = L.gb; el.dataset.gc = L.gc; }
        const txt = c.cmp ? (c.cmp.a || '?') + ' ' + c.cmp.op + ' ' + (c.cmp.b || '?') : c.n || '?';
        if (c.cmp ? c.cmp.a && c.cmp.b : c.n) el.classList.remove('bad'); else el.classList.add('bad');
        el.setAttribute('aria-label', (c.cmp ? 'Comparaison ' : c.e === 'P' ? 'Front montant ' : c.e === 'N' ? 'Front descendant ' : c.neg ? 'Contact inversé ' : 'Contact ') + txt + ', réseau ' + (L.k + 1));
        el.append(mk('span', 'mono lnm', txt), symContact(c.neg, c.cmp ? c.cmp.op : c.e || ''));
        el.addEventListener('pointerdown', (e) => ladGrab(e, ctType(c), L, txt));
        el.addEventListener('click', (e) => {
          if (ladSkip) return;
          // Plusieurs contacts : Maj + clic, ou le bouton « Choisir plusieurs contacts » puis un toucher
          if ((ladMulti || e.shiftKey) && ladSel && !ladSel.coil && ladSel.gb == null && L.gb == null && ladSel.k === L.k && ladSel.b === L.b) { ladSel = { k: L.k, b: L.b, c: ladSel.c, c2: L.c }; ladMulti = false; }
          else { ladSel = L; ladMulti = false; }
          renderLadEd();
        });
        return el;
      };
      const slotEl = (L, i, last, label) => {
        const sl = target(mk('button', 'lslot' + (last ? ' last' : '')), L.gb == null ? 'slot' : 'gslot', L.k, L.b, i, label);
        if (L.gb != null) { sl.dataset.c = L.c; sl.dataset.gb = L.gb; }
        const tg = L.gb == null ? { d: 'slot', k: L.k, b: L.b, i } : { d: 'gslot', k: L.k, b: L.b, c: L.c, gb: L.gb, i };
        sl.addEventListener('click', () => { if (ladSkip) return; if (ladTool && isCT(ladTool)) ladPut(ladTool, tg); else ladHint("Choisissez d'abord un contact dans la palette, puis touchez le fil.", false); });
        return sl;
      };
      g.br.forEach((row, bi) => {
        const r = mk('div', 'lrow');
        row.forEach((x, ci) => {
          r.appendChild(slotEl({ k, b: bi }, ci, false, 'Poser ici : réseau ' + (k + 1) + ', ligne ' + (bi + 1) + ', position ' + (ci + 1)));
          if (!isGrp(x)) { r.appendChild(ctEl(x, { k, b: bi, c: ci })); return; }
          // Groupe de contacts en parallèle au milieu de la ligne
          const gp = mk('div', 'lgrp'); gp.dataset.k = k; gp.dataset.b = bi; gp.dataset.c = ci;
          x.par.forEach((pb, gb) => {
            const gr = mk('div', 'lrow lgrow');
            pb.forEach((c, gc) => { gr.appendChild(slotEl({ k, b: bi, c: ci, gb }, gc, false, 'Poser ici, dans le groupe en parallèle')); gr.appendChild(ctEl(c, { k, b: bi, c: ci, gb, gc })); });
            gr.appendChild(slotEl({ k, b: bi, c: ci, gb }, pb.length, true, 'Poser ici, au bout de la branche ' + (gb + 1) + ' du groupe'));
            gp.appendChild(gr);
          });
          if (x.par.length < 4) {
            const ad = target(mk('button', 'lgadd', '+ OU'), 'gnew', k, bi, null, 'Ajouter une branche à ce groupe en parallèle');
            ad.dataset.c = ci;
            ad.addEventListener('click', () => { if (ladSkip) return; ladPut(ladTool && isCT(ladTool) ? ladTool : 'no', { d: 'gnew', k, b: bi, c: ci }); });
            gp.appendChild(ad);
          }
          gp.append(mk('i', 'lvj l'), mk('i', 'lvj r'));
          r.appendChild(gp);
        });
        r.appendChild(slotEl({ k, b: bi }, row.length, true, 'Poser ici : réseau ' + (k + 1) + ', ligne ' + (bi + 1) + ', au bout'));
        lbr.appendChild(r);
      });
      if (g.br.length < 6) {
        const nb = target(mk('button', 'lnewbr', '+ OU sur toute la ligne'), 'newbr', k, null, null, 'Nouvelle branche en parallèle dans le réseau ' + (k + 1));
        nb.addEventListener('click', () => { if (ladSkip) return; ladPut(ladTool && isCT(ladTool) ? ladTool : 'no', { d: 'newbr', k }); });
        lbr.appendChild(nb);
      }
      if (g.br.length > 1) lbr.appendChild(mk('i', 'ljoin'));
      const coil = target(mk('button', 'lcoil' + (ladSel && ladSel.coil && ladSel.k === k ? ' sel' : '') + (g.coil.n ? '' : ' bad')), 'coil', k, null, null, 'Bobine ' + (g.coil.n || 'sans nom') + ', réseau ' + (k + 1));
      coil.dataset.lk = k;
      coil.append(mk('span', 'mono lnm', (g.coil.n || '?') + (g.coil.t === 'TON' ? ' ' + g.coil.ms + ' ms' : '')), symCoil(g.coil.t));
      coil.addEventListener('click', () => { if (ladSkip) return; if (ladTool && !isCT(ladTool)) ladPut(ladTool, { d: 'coil', k }); else { ladSel = { k, coil: true }; renderLadEd(); } });
      const lw = mk('i', 'lwire'); lw.dataset.lk = k;
      lr.append(lbr, lw, coil);
      const sc = mk('div', 'lscroll'); sc.appendChild(lr); card.appendChild(sc);
      if (ladSel && ladSel.k === k) { const ins = ladInspector(k, names); if (ins) card.appendChild(ins); }
      box.appendChild(card);
      ladJoins(card);
    });
    const nw = target(mk('button', 'lnew', lad.rungs.length ? '+ nouveau réseau : déposez ou touchez ici' : 'Glissez ici un contact ou une bobine de la palette pour créer le premier réseau'), 'new', null, null, null, 'Nouveau réseau');
    nw.addEventListener('click', () => { if (ladSkip) return; ladPut(ladTool || 'no', { d: 'new' }); });
    box.appendChild(nw);
    $('ladAdd').disabled = lad.rungs.length >= 40;
  }
  // En direct dans l'éditeur : si le schéma est celui qui tourne, contacts passants et bobines à 1 s'allument en vert.
  let ladLiveKey = '', ladLiveOk = false;
  function ladLive(st) {
    const box = $('ladEd');
    const key = JSON.stringify(lad) + '|' + loadedSrc.length + '|' + loadedSrc.slice(0, 200);
    if (key !== ladLiveKey) { ladLiveKey = key; const r = ladToScl(); ladLiveOk = mode === 'sim' && !!r.text && r.text === loadedSrc; }
    const live = ladLiveOk && mode === 'sim';
    $('ladLiveNote').hidden = !live;
    if (!live) { box.querySelectorAll('.on,.pw,.pin').forEach((e) => e.classList.remove('on', 'pw', 'pin')); return; }
    // Valeurs : entrées/sorties de la scène, puis variables internes du programme
    const B2 = {}, N2 = {};
    IO.forEach((d, i) => { if (d.int) N2[d.name] = st[ST.IO + i]; else B2[d.name] = st[ST.IO + i] > 0.5; });
    X.vars_dump();
    out().split('\n').forEach((l) => {
      const f = l.split('\t'); if (f.length < 3) return;
      if (f[1] === 'BOOL') B2[f[0]] = f[2] === '1';
      else if (f[1] === 'INT' || f[1] === 'DINT') N2[f[0]] = parseInt(f[2], 10) || 0;
      else { const q = /Q=(\d)/.exec(f[2]), et = /(?:ET|CV)=(-?\d+)/.exec(f[2]); B2[f[0] + '.Q'] = !!(q && q[1] === '1'); if (et) N2[f[0] + (/CV=/.test(f[2]) ? '.CV' : '.ET')] = parseInt(et[1], 10); }
    });
    const num = (v) => (/^-?[0-9]+$/.test(v) ? parseInt(v, 10) : N2[v] || 0);
    const cmpOk = (c) => { const a = num(c.a), b = num(c.b); return c.op === '=' ? a === b : c.op === '<>' ? a !== b : c.op === '<' ? a < b : c.op === '>' ? a > b : c.op === '<=' ? a <= b : a >= b; };
    // Le courant part du rail de gauche : un fil est vert jusqu'où il arrive (comme en ligne dans TIA Portal).
    // Nom du contact en vert : sa variable le laisse passer. Symbole en vert : le courant le traverse.
    const M = new Map(), lkey = (t, d) => [t, d.k, d.b, d.c, d.gb, d.gc, d.i].join('|');
    box.querySelectorAll('.lslot,.lc,.lgrp').forEach((el) => M.set(lkey(el.classList.contains('lslot') ? 's' : el.classList.contains('lc') ? 'c' : 'g', el.dataset), el));
    const at = (t, k, b, c, gb, gc, i) => M.get(lkey(t, { k, b, c, gb, gc, i }));
    const put = (el, cls, v) => { if (el) el.classList.toggle(cls, !!v); };
    const passOf = (c) => (c.cmp ? cmpOk(c.cmp) : c.e ? false : (!!B2[c.n]) !== !!c.neg);
    const contact = (el, c, p) => { const ok = passOf(c); put(el, 'on', ok); put(el, 'pin', p); put(el, 'pw', p && ok); return p && ok; };
    lad.rungs.forEach((g, k) => {
      let rp = false;
      g.br.forEach((row, bi) => {
        let p = true;
        row.forEach((x, ci) => {
          put(at('s', k, bi, undefined, undefined, undefined, ci), 'pw', p);
          if (!isGrp(x)) { p = contact(at('c', k, bi, ci), x, p); return; }
          const gp = at('g', k, bi, ci); let o = false;
          x.par.forEach((pb, gb) => {
            let q = p;
            pb.forEach((c, gc) => { put(at('s', k, bi, ci, gb, undefined, gc), 'pw', q); q = contact(at('c', k, bi, ci, gb, gc), c, q); });
            put(at('s', k, bi, ci, gb, undefined, pb.length), 'pw', q); o = o || q;
          });
          if (gp) { put(gp.querySelector(':scope > .lvj.l'), 'pw', p); put(gp.querySelector(':scope > .lvj.r'), 'pw', o); }
          p = o;
        });
        put(at('s', k, bi, undefined, undefined, undefined, row.length), 'pw', p);
        rp = rp || p;
      });
      const lw = box.querySelector('.lwire[data-lk="' + k + '"]');
      if (lw) { put(lw, 'pw', rp); put(lw.parentNode.querySelector('.lbr > .ljoin'), 'pw', rp); }
      const coil = box.querySelector('.lcoil[data-lk="' + k + '"]');
      if (coil) { put(coil, 'pin', rp); put(coil, 'on', BLOCKS.indexOf(g.coil.t) >= 0 ? !!B2[g.coil.n + '.Q'] : !!B2[g.coil.n]); }
    });
  }
  // Les traits verticaux relient le fil de la première ligne à celui de la dernière (fil de 50 à 52 px du haut d'une ligne).
  function ladJoins(card) {
    const span = (el, rows) => { if (rows.length < 2) { el.style.display = 'none'; return; } const t = rows[0].offsetTop + 50; el.style.top = t + 'px'; el.style.height = (rows[rows.length - 1].offsetTop + 52 - t) + 'px'; el.style.bottom = 'auto'; };
    card.querySelectorAll('.lbr').forEach((lb) => { const j = lb.querySelector(':scope > .ljoin'); if (j) span(j, [...lb.querySelectorAll(':scope > .lrow')]); });
    card.querySelectorAll('.lgrp').forEach((gp) => { const rows = [...gp.querySelectorAll(':scope > .lgrow')]; gp.querySelectorAll(':scope > .lvj').forEach((v) => span(v, rows)); });
  }
  // Palette
  LTOOLS.forEach(([id, sym, label]) => {
    const b2 = mk('button'); b2.dataset.tool = id; b2.setAttribute('aria-pressed', 'false');
    b2.append(mk('b', 'mono', sym), mk('span', null, label));
    b2.addEventListener('pointerdown', (e) => ladGrab(e, id, null, sym));
    b2.addEventListener('click', () => { if (!ladSkip) ladSetTool(id); });
    $('ladPal').appendChild(b2);
  });
  // Glisser-déposer. À la souris, tout se glisse. Au doigt, seule la palette se glisse :
  // sur le schéma, le doigt doit pouvoir faire défiler la page, on y touche donc pour sélectionner.
  function ladGrab(e, type, from, label) {
    if (e.button > 0 || (from && e.pointerType !== 'mouse')) return;
    ladDrag = { type, from, label, x: e.clientX, y: e.clientY, on: false, ghost: null, over: null };
  }
  const ladAccept = (d, t) => { const k = t.dataset.d; return d.from || isCT(d.type) ? k === 'slot' || k === 'gslot' || k === 'gnew' || k === 'newbr' || k === 'new' || (k === 'trash' && !!d.from) : k === 'coil' || k === 'new'; };
  document.addEventListener('pointermove', (e) => {
    const d = ladDrag;
    if (!d) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
      d.on = true; d.ghost = mk('div', 'lghost mono', d.label); document.body.appendChild(d.ghost);
      ladArm(d.from || isCT(d.type) ? 'contact' : 'coil', !!d.from);
    }
    d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px';
    d.cx = e.clientX; d.cy = e.clientY;
    ladOver(d);
    // Près du haut ou du bas de l'écran : la page défile toute seule, pour atteindre un réseau plus bas.
    if (!d.raf) d.raf = requestAnimationFrame(function tick() {
      if (ladDrag !== d) return;
      const box = scrollBox($('ladEd')), r = box === document.scrollingElement ? { top: 0, bottom: innerHeight } : box.getBoundingClientRect();
      const v = d.cy < r.top + 70 ? -Math.ceil((r.top + 70 - d.cy) / 6) : d.cy > r.bottom - 70 ? Math.ceil((d.cy - r.bottom + 70) / 6) : 0;
      if (v) { box.scrollTop += v; ladOver(d); }
      d.raf = requestAnimationFrame(tick);
    });
  });
  // L'endroit visé est sous le doigt (pas sous l'étiquette, qui flotte au-dessus).
  function ladOver(d) {
    const el = document.elementFromPoint(d.cx, d.cy), t = el && el.closest ? el.closest('[data-d]') : null, ok = t && ladAccept(d, t) ? t : null;
    // Près du bord d'un réseau plus large que le panneau : on le fait défiler pour atteindre la suite.
    const sc = el && el.closest ? el.closest('.lscroll') : null;
    if (sc) { const r = sc.getBoundingClientRect(); if (d.cx > r.right - 40) sc.scrollLeft += 16; else if (d.cx < r.left + 40) sc.scrollLeft -= 16; }
    if (d.over && d.over !== ok) d.over.classList.remove('over');
    d.over = ok; if (ok) ok.classList.add('over');
    if (d.ghost) d.ghost.classList.toggle('ok', !!ok);
  }
  function scrollBox(el) {
    for (let n = el && el.parentElement; n && n !== document.body; n = n.parentElement) {
      const o = getComputedStyle(n).overflowY;
      if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 2) return n;
    }
    return document.scrollingElement;
  }
  function ladDrop(cancel) {
    const d = ladDrag;
    if (!d) return;
    ladDrag = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    if (!d.on) return;
    d.ghost.remove(); ladSkip = true; setTimeout(() => { ladSkip = false; }, 60);
    const t = d.over;
    if (t) t.classList.remove('over');
    ladTool = null; document.querySelectorAll('#ladPal button').forEach((b2) => b2.setAttribute('aria-pressed', 'false')); ladArm('', false);
    if (cancel || !t) { ladHint(d.from ? '' : 'Lâchez l\'élément sur un endroit en pointillés du schéma.', false); return; }
    const num = (v) => (v == null ? undefined : parseInt(v, 10));
    if (t.dataset.d === 'trash') { if (d.from) ladDelContact(d.from); return; }
    ladPut(d.type, { d: t.dataset.d, k: num(t.dataset.k), b: num(t.dataset.b), c: num(t.dataset.c), gb: num(t.dataset.gb), i: num(t.dataset.i) }, d.from);
  }
  document.addEventListener('pointerup', () => ladDrop(false));
  document.addEventListener('pointercancel', () => ladDrop(true));
  $('ladAdd').addEventListener('click', () => { lad.rungs.push({ br: [[]], coil: { t: '=', n: '', ms: 1000 } }); ladSel = { k: lad.rungs.length - 1, coil: true }; saveLad(); renderLadEd(); });
  twoStep($('ladClear'), 'Tout vider', 'Confirmer : tout vider', () => { lad = { rungs: [] }; ladSel = null; saveLad(); renderLadEd(); $('ladMsg').textContent = ''; $('ladMsg').className = ''; });
  twoStep($('ladApply'), 'Appliquer au programme', 'Confirmer : remplacer le programme', () => {
    const r = ladToScl(), m = $('ladMsg');
    if (r.err) { m.textContent = r.err; m.className = 'err'; return; }
    if (applyGenerated(r.text, m, 'Ladder')) { ladGen = r.text; setLadMode(false); }
  });
  function setLadMode(ed) {
    $('ladView').hidden = ed; $('ladEdit').hidden = !ed;
    $('ladSee').setAttribute('aria-pressed', !ed); $('ladMod').setAttribute('aria-pressed', ed);
    if (ed) {
      // Schéma vide alors qu'un programme tourne : on le reprend tout de suite (rien à perdre).
      if (!lad.rungs.length && progOk && src.value.trim()) ladImportNow();
      // Le programme a changé depuis le dernier « Appliquer » : on le signale.
      else if (lad.rungs.length && progOk && ladGen !== null && ladGen !== src.value) ladHint('Le programme a changé depuis ce schéma : « Reprendre le programme chargé » pour repartir du programme actuel.', false);
      renderLadEd();
    }
  }
  $('ladSee').addEventListener('click', () => setLadMode(false));
  $('ladMod').addEventListener('click', () => setLadMode(true));

  // --- GRAFCET : des étapes, leurs actions, et des transitions vers d'autres étapes. La première étape est l'étape initiale.
  let graf = { steps: [{ acts: [], tr: [] }] }, grafGen = null, grafKey = '';
  function cleanGraf(o) {
    const r = { steps: [] };
    if (o && Array.isArray(o.steps)) o.steps.slice(0, 12).forEach((st0) => {
      if (!st0) return;
      const acts = (Array.isArray(st0.acts) ? st0.acts : []).filter((a) => typeof a === 'string' && NAME_RE.test(a)).slice(0, 16);
      const ints = (v) => (Array.isArray(v) ? v : Number.isInteger(v) ? [v] : []).filter((k) => Number.isInteger(k));
      const tr = (Array.isArray(st0.tr) ? st0.tr : []).slice(0, 3).map((t) => ({ c: t && okCond(t.c) ? t.c : '', ms: t && okMs(t.ms) ? t.ms : 0, to: ints(t && t.to), and: ints(t && t.and) }));
      r.steps.push({ nm: okTitle(st0.nm), acts, tr });
    });
    if (!r.steps.length) r.steps.push({ acts: [], tr: [] });
    const n = r.steps.length, uniq = (a) => a.filter((k, j) => k >= 0 && k < n && a.indexOf(k) === j);
    r.steps.forEach((s2, i) => s2.tr.forEach((t) => {
      t.to = uniq(t.to).slice(0, 3); if (!t.to.length) t.to = [0];
      t.and = uniq(t.and).filter((k) => k !== i).slice(0, 2);
    }));
    return r;
  }
  const saveGraf = () => store.set(K_GRAF, JSON.stringify(graf));
  const G_HEAD = "// Programme généré par l'éditeur GRAFCET de Learn I/O.";
  const stepVar = () => (IO.some((d) => /^X\d+$/.test(d.name)) ? 'ETAPE' : 'X');
  function grafToScl() {
    const X0 = stepVar(), n = graf.steps.length, outs = new Set(boolIO(false));
    const xs = graf.steps.map((_, i) => X0 + i), fs = [], ts = [], pre = [], fire = [], off = [], on = [];
    for (let i = 0; i < n; i++) {
      const s2 = graf.steps[i];
      for (const a of s2.acts) if (!outs.has(a)) return { err: 'Étape E' + i + ' : « ' + a + ' » n\'est pas une sortie tout ou rien de la scène.' };
      for (let k = 0; k < s2.tr.length; k++) {
        const t = s2.tr[k], f = 'F' + i + '_' + k;
        if (!okCond(t.c)) return { err: 'Étape E' + i + ' : une condition contient un caractère non permis, ou une parenthèse mal fermée.' };
        if (!t.c.trim() && !t.ms) return { err: 'Étape E' + i + ' : une transition n\'a ni condition ni délai.' };
        const why = grafCondWhy(t.c);
        if (why) return { err: 'Étape E' + i + ' : la condition « ' + t.c.trim() + ' » est incomplète, ' + why + '.' };
        let e = [i].concat(t.and).map((k) => xs[k]).join(' AND ') + (t.c.trim() ? ' AND (' + t.c.trim() + ')' : '');
        if (t.ms) { const tn = 'T' + i + '_' + k; ts.push(tn); pre.push(tn + '(IN := ' + xs[i] + ', PT := T#' + t.ms + 'ms);'); e += ' AND ' + tn + '.Q'; }
        fs.push(f); fire.push(f + ' := ' + e + ';');
        off.push('IF ' + f + ' THEN ' + [i].concat(t.and).map((k) => xs[k] + ' := FALSE;').join(' ') + ' END_IF;');
        // Une étape qui revient sur elle-même repart de zéro : ses délais sont relancés (sinon, toujours active, elle serait franchie à chaque cycle)
        const again = t.to.indexOf(i) >= 0 ? s2.tr.map((t2, k2) => (t2.ms ? ' T' + i + '_' + k2 + '(IN := FALSE, PT := T#' + t2.ms + 'ms);' : '')).join('') : '';
        on.push('IF ' + f + ' THEN ' + t.to.map((k) => xs[k] + ' := TRUE;').join(' ') + again + ' END_IF;');
      }
    }
    const acts = [];
    outs.forEach((o) => { const w = xs.filter((_, i) => graf.steps[i].acts.indexOf(o) >= 0); if (w.length) acts.push(o + ' := ' + w.join(' OR ') + ';'); });
    const L = [G_HEAD, "// Modifiez-le dans l'onglet Grafcet : une nouvelle application remplace ce texte.", 'VAR',
      '  ' + xs.join(', ') + ' : BOOL;', '  G_INIT : BOOL;'];
    if (fs.length) L.push('  ' + fs.join(', ') + ' : BOOL;');
    if (ts.length) L.push('  ' + ts.join(', ') + ' : TON;');
    L.push('END_VAR', '', "// Au premier cycle : l'étape initiale est active", 'IF NOT G_INIT THEN ' + xs[0] + ' := TRUE; G_INIT := TRUE; END_IF;');
    if (pre.length) L.push('', "// Temps passé dans l'étape", ...pre);
    if (fire.length) L.push('', "// Transitions franchissables (calculées avant de changer d'étape)", ...fire, '', '// Évolution : on désactive, puis on active', ...off, ...on);
    const named = graf.steps.map((s2, i) => (s2.nm ? '//   ' + xs[i] + ' : ' + s2.nm : '')).filter(Boolean);
    if (named.length) L.splice(2, 0, '// Étapes :', ...named);
    if (acts.length) L.push('', '// Actions', ...acts);
    return { text: L.join('\n') + '\n', xs };
  }
  function svg(tag, attrs, text) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }
  let grafBoxes = [], grafTried = null;
  function drawGraf() {
    const g = $('grafSvg'); g.textContent = ''; grafBoxes = [];
    const W = 340, SQ = 44, X1 = 22, TH = 44; let y = 14; // TH : hauteur d'une transition (44 : elle se touche du doigt)
    const hits = [];
    graf.steps.forEach((s2, i) => {
      const r = svg('rect', { x: X1, y, width: SQ, height: SQ, fill: '#1c2128', stroke: TXT, 'stroke-width': 2 });
      g.appendChild(r);
      if (i === 0) g.appendChild(svg('rect', { x: X1 + 5, y: y + 5, width: SQ - 10, height: SQ - 10, fill: 'none', stroke: TXT, 'stroke-width': 1.5 }));
      const lab0 = svg('text', { x: X1 + SQ / 2, y: y + SQ / 2 + 5, 'text-anchor': 'middle', fill: TXT, 'font-size': 14, 'font-weight': 700, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, 'E' + i);
      g.appendChild(lab0); grafBoxes.push([r, lab0]);
      if (s2.nm) g.appendChild(svg('text', { x: X1 + SQ + (s2.acts.length ? 16 : 10), y: y - 3, fill: '#9aa4b2', 'font-size': 11, 'font-family': 'system-ui,sans-serif' }, s2.nm.length > 40 ? s2.nm.slice(0, 39) + '…' : s2.nm));
      if (s2.acts.length) {
        const txt = s2.acts.join(', '), aw = Math.min(W - X1 - SQ - 30, 16 + txt.length * 7.4);
        g.appendChild(svg('line', { x1: X1 + SQ, y1: y + SQ / 2, x2: X1 + SQ + 16, y2: y + SQ / 2, stroke: TXT, 'stroke-width': 1.5 }));
        g.appendChild(svg('rect', { x: X1 + SQ + 16, y: y + 8, width: aw, height: SQ - 16, fill: '#0f1216', stroke: '#f2b53a', 'stroke-width': 1.5 }));
        g.appendChild(svg('text', { x: X1 + SQ + 24, y: y + SQ / 2 + 4, fill: '#f2b53a', 'font-size': 12, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, txt.length > 34 ? txt.slice(0, 33) + '…' : txt));
      }
      hits.push(svg('rect', { x: 0, y, width: W, height: SQ, fill: 'transparent', class: 'gr-hit', 'data-s': i }));
      y += SQ;
      const cx = X1 + SQ / 2;
      s2.tr.forEach((t, k) => {
        const cur = !!grafPick && grafPick.i === i && grafPick.k === k, bar = cur ? '#f2b53a' : TXT;
        g.appendChild(svg('line', { x1: cx, y1: y, x2: cx, y2: y + TH, stroke: OFF, 'stroke-width': 1.5 }));
        const par = t.to.length > 1 || t.and.length > 0, by = y + TH / 2;
        g.appendChild(svg('line', { x1: cx - 13, y1: by, x2: cx + 13, y2: by, stroke: bar, 'stroke-width': 3 }));
        if (par) g.appendChild(svg('line', { x1: cx - 13, y1: by + 5, x2: cx + 13, y2: by + 5, stroke: bar, 'stroke-width': 3 }));
        let lab = (t.c.trim() || '') + (t.ms ? (t.c.trim() ? ' et ' : '') + (t.ms >= 1000 && t.ms % 100 === 0 ? t.ms / 1000 + ' s' : t.ms + ' ms') + ' écoulées' : '');
        if (!lab) lab = '(à compléter)';
        if (t.and.length) lab = '(avec ' + t.and.map((q) => 'E' + q).join(', ') + ') ' + lab;
        if (t.to.length > 1 || t.to[0] !== i + 1) lab += '  → ' + t.to.map((q) => 'E' + q).join(' + ');
        g.appendChild(svg('text', { x: cx + 22, y: by + 4, fill: cur ? '#f2b53a' : TXT, 'font-size': 12, 'font-family': 'ui-monospace,Menlo,Consolas,monospace' }, lab.length > 38 ? lab.slice(0, 37) + '…' : lab));
        hits.push(svg('rect', { x: 0, y, width: W, height: TH, fill: 'transparent', class: 'gr-hit', 'data-t': i + ':' + k }));
        y += TH;
      });
      if (!s2.tr.length) y += 14;
    });
    hits.forEach((h) => g.appendChild(h)); // par-dessus le dessin : toucher une étape ou une transition mène à ses réglages
    g.setAttribute('viewBox', '0 0 ' + W + ' ' + (y + 10)); g.setAttribute('width', W); g.setAttribute('height', y + 10);
  }
  // Étapes actives, lues dans les variables internes de l'automate (seulement si le programme chargé est bien celui du GRAFCET).
  function grafLive() {
    // Après un rechargement de la page : on reconnaît le programme du GRAFCET s'il tourne encore.
    if (!grafGen && graf.steps.length && grafTried !== loadedSrc) { grafTried = loadedSrc; const r = grafToScl(); if (r.text && r.text === loadedSrc) grafGen = r; }
    const live = grafGen != null && loadedSrc === grafGen.text;
    if (live) grafApplied = grafGen.text;
    const older = !live && loadedSrc.indexOf(G_HEAD) === 0; // l'automate fait tourner un GRAFCET, mais plus celui-ci
    const note = live ? 'En orange : les étapes actives en ce moment.' : older ? "Ce dessin a changé depuis le dernier « Appliquer » : l'automate fait encore tourner l'ancien GRAFCET."
      : "Touchez « Appliquer au programme » pour faire tourner ce GRAFCET et voir les étapes actives.";
    if ($('grafNote').textContent !== note) $('grafNote').textContent = note;
    let key = live ? 'L' : '-';
    const act = {};
    if (live) { X.vars_dump(); out().split('\n').forEach((l) => { const f = l.split('\t'); if (f.length >= 3) act[f[0]] = f[2] === '1' || f[2] === 'TRUE'; }); grafGen.xs.forEach((x) => { key += act[x] ? '1' : '0'; }); }
    // Sur le pupitre aussi : les étapes actives, pendant la simulation
    const names = live ? grafGen.xs.map((x, i) => (act[x] ? 'E' + i + (graf.steps[i] && graf.steps[i].nm ? ' ' + graf.steps[i].nm : '') : '')).filter(Boolean) : [];
    const gd = $('grafDesk'); gd.hidden = !live; const gt = names.length ? 'GRAFCET : ' + names.join(', ') : 'GRAFCET : aucune étape active';
    if (gd.textContent !== gt) gd.textContent = gt;
    if (key === grafKey) return;
    grafKey = key;
    grafBoxes.forEach((b, i) => { const a = live && act[grafGen.xs[i]]; b[0].setAttribute('fill', a ? '#f2b53a' : '#1c2128'); b[1].setAttribute('fill', a ? '#0c0f12' : TXT); });
  }
  // ---------- Éditeur : le moins de gestes possible ----------
  // Une condition se compose en touchant des choix (pas de clavier au doigt), un mot touché se change directement,
  // un délai se choisit d'un toucher, une étape s'ajoute déjà reliée ou s'insère dans une transition, tout s'annule.
  const grafUndo = [], grafRedo = [];
  let grafPick = null;   // transition dont les choix sont ouverts : { i, k }
  let grafTok = -1;      // mot choisi dans sa condition (-1 : aucun, les choix s'ajoutent à la fin)
  let grafMulti = '';    // « i:k » : transition où « vers » ajoute des étapes au lieu de changer la seule
  let grafHold = false;  // un doigt est posé sur un choix : le champ ne doit pas enregistrer sa saisie à la place
  let grafKb = false;    // au doigt : clavier demandé (sinon toucher une condition n'ouvre que les choix)
  let grafGoTo = null;   // après le dessin : amener à l'écran { i } (étape) ou { i, k } (transition)
  let grafFocus = false; // après le dessin : rendre le curseur au champ de la transition ouverte
  let grafApplied = null; // dernier texte que le GRAFCET a mis dans le programme (le remplacer ne fait rien perdre)
  let grafRows = [];     // lignes de transition à l'écran : { i, k, row, panel, ci }
  let grafRender = 0;    // numéro du dessin des fiches : un champ d'un ancien dessin (retiré de la page) n'enregistre plus rien
  const G_MS = [['0', 'aucun'], ['500', '0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['5000', '5 s'], ['10000', '10 s']];
  // Souris et clavier (bureau) ou doigt : au doigt, toucher une condition ouvre les choix, pas le clavier
  function grafFine() { try { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return false; } }
  // Le GRAFCET vient d'être remplacé ou renommé d'ailleurs (création ouverte, pièce renommée) : l'historique ne vaut plus
  function grafReset() { grafUndo.length = 0; grafRedo.length = 0; grafPick = null; grafTok = -1; grafMulti = ''; grafGen = null; grafTried = null; }
  function grafSay(text, bad) { const m = $('grafMsg'); m.textContent = text || ''; m.className = text ? (bad ? 'err' : 'okmsg') : ''; }
  function grafHistBtns() { $('grafUndo').disabled = !grafUndo.length; $('grafRedo').disabled = !grafRedo.length; }
  // Applique une modification : gardée pour « Annuler », enregistrée, redessinée. light : sans refaire les fiches
  // (une saisie au clavier garde son curseur). Le dessin n'est plus forcément le programme qui tourne : on le revérifie.
  function grafEdit(fn, say, light) {
    const before = JSON.stringify(graf);
    fn();
    graf = cleanGraf(graf);
    if (JSON.stringify(graf) !== before) { grafUndo.push(before); if (grafUndo.length > 60) grafUndo.shift(); grafRedo.length = 0; }
    grafGen = null; grafTried = null; saveGraf();
    if (light) { drawGraf(); grafKey = ''; grafHistBtns(); grafPanelDraw(); } else renderGraf();
    grafSay(say || '');
  }
  function grafStep(from, to, say) {
    if (!from.length) return;
    let g2; try { g2 = cleanGraf(JSON.parse(from.pop())); } catch (e) { return; }
    to.push(JSON.stringify(graf)); graf = g2; grafPick = null; grafTok = -1; grafGen = null; grafTried = null;
    saveGraf(); renderGraf(); grafSay(say);
  }
  // Mots d'une condition simple (noms, AND, OR, XOR, NOT) ; null si elle contient autre chose (parenthèses, comparaison,
  // calcul) : elle se modifie alors au clavier, et un choix s'ajoute à la fin.
  const G_OPS = { AND: 'ET', OR: 'OU', XOR: 'OU exclusif' };
  function grafToks(c) {
    const out = [];
    for (const p of String(c || '').trim().split(/\s+/).filter(Boolean)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)?$/.test(p)) return null;
      const u = p.toUpperCase();
      out.push(u === 'NOT' ? { k: 'not', w: 'NOT' } : G_OPS[u] ? { k: 'op', w: u } : { k: 'v', w: p });
    }
    return out;
  }
  const grafJoin = (ts) => ts.map((t) => t.w).join(' ');
  // Ce qui manque à une condition simple ('' : rien ; une condition libre est vérifiée par le cœur, pas ici)
  function grafCondWhy(c) {
    const ts = grafToks(c); if (!ts || !ts.length) return '';
    let want = 'v';
    for (const t of ts) {
      if (want === 'v') { if (t.k === 'op') return 'il manque un nom avant « ' + t.w + ' »'; if (t.k === 'v') want = 'op'; }
      else { if (t.k !== 'op') return 'il manque AND ou OR avant « ' + t.w + ' »'; want = 'v'; }
    }
    return want === 'v' ? 'il manque un nom après « ' + ts[ts.length - 1].w + ' »' : '';
  }
  // Un nom : à la place du mot choisi, sinon à la fin (relié par AND si la condition ne finit pas par un opérateur)
  function grafAddVar(ts, sel, name) {
    const r = ts.slice();
    if (sel >= 0) { r[sel] = { k: 'v', w: name }; return r; }
    if (r.length && r[r.length - 1].k === 'v') r.push({ k: 'op', w: 'AND' });
    r.push({ k: 'v', w: name }); return r;
  }
  // AND / OR : après un nom ; si la condition finit déjà par un opérateur, il est changé
  function grafAddOp(ts, op) {
    const r = ts.slice(), last = r[r.length - 1];
    if (!last || last.k === 'not') return r;
    if (last.k === 'op') r[r.length - 1] = { k: 'op', w: op }; else r.push({ k: 'op', w: op });
    return r;
  }
  // NOT : devant le mot choisi (ou le dernier nom) ; s'il y est déjà, il s'enlève. Après un opérateur : pour le prochain nom.
  function grafNot(ts, sel) {
    const r = ts.slice(), last = r[r.length - 1]; let j = sel;
    if (j < 0) {
      if (!last || last.k === 'op') { r.push({ k: 'not', w: 'NOT' }); return r; }
      if (last.k === 'not') { r.pop(); return r; }
      j = r.length - 1;
    }
    if (j > 0 && r[j - 1].k === 'not') r.splice(j - 1, 1); else r.splice(j, 0, { k: 'not', w: 'NOT' });
    return r;
  }
  // ⌫ : le mot choisi (avec son NOT et l'opérateur qui le relie), sinon le dernier mot
  function grafDelTok(ts, sel) {
    const r = ts.slice();
    if (sel < 0) { r.pop(); return r; }
    let a = sel, b = sel + 1;
    while (a > 0 && r[a - 1].k === 'not') a--;
    if (a > 0 && r[a - 1].k === 'op') a--; else if (r[b] && r[b].k === 'op') b++;
    r.splice(a, b - a); return r;
  }
  // Change une transition (condition, délai...) : c'est une modification comme les autres
  function grafTr(i, k, fn, say) { grafTok = -1; grafFocus = grafFine() || grafKb; grafEdit(() => { const t = graf.steps[i] && graf.steps[i].tr[k]; if (t) fn(t); }, say); }
  function grafOpen(i, k) {
    if (grafPick && grafPick.i === i && grafPick.k === k) return;
    grafPick = { i, k }; grafTok = -1; grafPanelDraw(); drawGraf(); grafKey = '';
  }
  // Les choix de la transition ouverte : sa condition mot par mot, de quoi l'allonger, les signaux, les délais courants
  function grafPanelDraw() {
    grafRows.forEach((r) => { r.panel.textContent = ''; r.panel.hidden = true; r.row.classList.remove('cur'); });
    const R = grafPick && grafRows.find((r) => r.i === grafPick.i && r.k === grafPick.k);
    const t = R && graf.steps[R.i] && graf.steps[R.i].tr[R.k];
    if (!t) return;
    const { i, k, ci, panel } = R;
    R.row.classList.add('cur'); panel.hidden = false;
    const base = okCond(ci.value) ? ci.value : t.c, ts = grafToks(base); // ce qui est écrit dans le champ compte, même pas encore validé
    const sel = ts && grafTok >= 0 && ts[grafTok] && ts[grafTok].k === 'v' ? grafTok : -1;
    // Rien n'est coupé en silence : une condition trop longue est refusée, et dite
    const put = (toks) => { const c2 = grafJoin(toks); if (!okCond(c2)) { grafSay('Condition trop longue : 120 caractères au plus.', true); return; } grafTr(i, k, (q) => { q.c = c2; }); };
    const btn = (cls, text, label, fn, off) => {
      const b = mk('button', cls, text); b.type = 'button'; b.disabled = !!off;
      if (label) { b.setAttribute('aria-label', label); b.title = label; }
      b.addEventListener('mousedown', (ev) => { if (document.activeElement === ci) ev.preventDefault(); }); // le champ de la condition garde son curseur
      b.addEventListener('click', () => { fn(); grafHold = false; });
      return b;
    };
    if (ts && ts.length) { // la condition, mot par mot : toucher un mot le change
      const line = mk('div', 'gr-line gr-toks'); line.setAttribute('role', 'group'); line.setAttribute('aria-label', 'Condition, mot par mot');
      ts.forEach((tk, j) => {
        if (tk.k === 'v') { const b = btn('chip mono', tk.w, (sel === j ? 'Mot choisi : ' : 'Choisir ') + tk.w + ' (pour le remplacer, le nier ou l\'enlever)', () => { grafTok = sel === j ? -1 : j; grafPanelDraw(); }); b.setAttribute('aria-pressed', String(sel === j)); b.dataset.tok = String(j); line.appendChild(b); }
        else if (tk.k === 'op') { const to = tk.w === 'AND' ? 'OR' : 'AND', b = btn('gr-op mono', tk.w, 'Changer ' + tk.w + ' en ' + to, () => { const r = ts.slice(); r[j] = { k: 'op', w: to }; put(r); }); b.dataset.tok = String(j); line.appendChild(b); }
        else { const b = btn('gr-op mono', 'NOT', 'Enlever ce NOT', () => { const r = ts.slice(); r.splice(j, 1); put(r); }); b.dataset.tok = String(j); line.appendChild(b); }
      });
      panel.appendChild(line);
    }
    const add = mk('div', 'gr-line gr-add'), last = ts && ts[ts.length - 1];
    if (ts) {
      const noOp = !last || last.k === 'not';
      [['AND', 'ET : il faut les deux'], ['OR', 'OU : l\'un des deux suffit']].forEach(([op, txt]) => { const b = btn('gr-op mono', op, (last && last.k === 'op' ? 'Changer ' + last.w + ' en ' + op : txt), () => put(grafAddOp(ts, op)), noOp || (last.k === 'op' && last.w === op)); b.dataset.g = op; add.appendChild(b); });
      const bn = btn('gr-op mono', 'NOT', sel >= 0 ? 'NON : inverser ' + ts[sel].w : 'NON : inverser le signal', () => put(grafNot(ts, sel))); bn.dataset.g = 'NOT'; add.appendChild(bn);
      const bd = btn('ic', '⌫', sel >= 0 ? 'Enlever ' + ts[sel].w : 'Enlever le dernier mot', () => put(grafDelTok(ts, sel)), !ts.length); bd.dataset.g = 'DEL'; add.appendChild(bd);
    } else {
      add.appendChild(mk('span', 'sub', 'Condition écrite au clavier (parenthèses, comparaison) : un choix s\'ajoute à la fin.'));
      const be = btn(null, 'Effacer', 'Effacer la condition', () => grafTr(i, k, (q) => { q.c = ''; })); be.dataset.g = 'CLR'; add.appendChild(be);
    }
    if (!grafFine()) { // au doigt : le clavier ne vient que si on le demande
      const kb = btn('ic', '⌨', grafKb ? 'Refermer le clavier' : 'Écrire la condition au clavier', () => { grafKb = !grafKb; ci.inputMode = grafKb ? 'text' : 'none'; if (grafKb) { try { ci.focus({ preventScroll: true }); } catch (e) { /* champ retiré */ } } else ci.blur(); grafPanelDraw(); });
      kb.setAttribute('aria-pressed', String(grafKb)); kb.dataset.g = 'KB'; add.appendChild(kb);
    }
    panel.appendChild(add);
    const vars = mk('div', 'gr-vars'); vars.setAttribute('role', 'group'); vars.setAttribute('aria-label', 'Signaux');
    const grp = (label, names) => {
      if (!names.length) return;
      const ln = mk('div', 'gr-line'); vars.appendChild(ln); // un groupe par ligne : son nom en tête
      ln.appendChild(mk('span', 'sub at-pg', label));
      names.forEach((nm) => { const b = btn('mono', nm, (sel >= 0 ? 'Remplacer ' + ts[sel].w + ' par ' : 'Ajouter ') + nm, () => {
        if (ts) { put(grafAddVar(ts, sel, nm)); return; }
        const b0 = base.trim(), c2 = b0 + (/(\(|\b(AND|OR|XOR|NOT))$/i.test(b0) ? ' ' : ' AND ') + nm;
        if (okCond(c2)) grafTr(i, k, (q) => { q.c = c2; }); else grafSay('Condition trop longue : 120 caractères au plus.', true);
      }); b.dataset.v = nm; ln.appendChild(b); });
    };
    grp('Entrées', boolIO(true)); grp('Sorties', boolIO(false));
    if (vars.childNodes.length) panel.appendChild(vars);
    atSegBar(panel, 'Délai dans l\'étape', G_MS, String(t.ms), (v) => grafTr(i, k, (q) => { if (okCond(ci.value)) q.c = ci.value; q.ms = +v; }));
  }
  function renderGraf() {
    const gen = ++grafRender; // avant de vider : un champ retiré avec une saisie en cours envoie encore « change »
    const box = $('grafEd'); box.textContent = ''; grafRows = [];
    fillList('dlConds', boolIO(true).concat(boolIO(false)));
    const outs = boolIO(false), n = graf.steps.length, fine = grafFine();
    if (grafPick && !(graf.steps[grafPick.i] && graf.steps[grafPick.i].tr[grafPick.k])) grafPick = null;
    graf.steps.forEach((s2, i) => {
      const card = mk('div', 'rung'); card.id = 'grafStep' + i;
      const head = mk('div', 'row'), sn = mk('input', 'ltitle');
      sn.type = 'text'; sn.maxLength = 60; sn.value = s2.nm || ''; sn.placeholder = "nom de l'étape (facultatif)"; sn.setAttribute('aria-label', "Nom de l'étape E" + i); sn.autocomplete = 'off';
      sn.addEventListener('change', () => { if (gen !== grafRender) return; const v = okTitle(sn.value); sn.value = v; grafEdit(() => { graf.steps[i].nm = v; }, '', true); });
      head.append(mk('b', null, 'E' + i + (i === 0 ? ' (initiale)' : '')), sn);
      if (n > 1) head.appendChild(iconBtn('✕', "Supprimer l'étape E" + i, () => grafDelStep(i)));
      card.appendChild(head);
      const ar = mk('div', 'acts'); ar.setAttribute('role', 'group'); ar.setAttribute('aria-label', "Actions de l'étape E" + i);
      ar.appendChild(mk('span', 'sub', 'Sorties à 1 :'));
      outs.forEach((o) => {
        const b = mk('button', 'chip mono', o), on = s2.acts.indexOf(o) >= 0; b.setAttribute('aria-pressed', on);
        b.addEventListener('click', () => grafEdit(() => { const q = graf.steps[i]; if (on) q.acts = q.acts.filter((a) => a !== o); else q.acts.push(o); }));
        ar.appendChild(b);
      });
      // Une sortie que la scène n'a pas (ou plus) : montrée, barrée, pour pouvoir la retirer (sinon « Appliquer » la refuserait sans qu'on puisse y toucher)
      s2.acts.filter((a) => outs.indexOf(a) < 0).forEach((o) => {
        const b = mk('button', 'chip mono gone', o); b.setAttribute('aria-pressed', 'true'); b.title = o + ' n\'existe pas dans cette scène : toucher pour la retirer'; b.setAttribute('aria-label', o + ', absente de la scène : retirer');
        b.addEventListener('click', () => grafEdit(() => { const q = graf.steps[i]; q.acts = q.acts.filter((a) => a !== o); }, o + ' retirée de E' + i + '.'));
        ar.appendChild(b);
      });
      if (!outs.length) ar.appendChild(mk('span', 'sub', "cette scène n'a pas de sortie tout ou rien."));
      card.appendChild(ar);
      s2.tr.forEach((t, k) => {
        const row = mk('div', 'trans'); row.id = 'grafTr' + i + '_' + k;
        const ci = mk('input', 'mono cond'); ci.type = 'text'; ci.value = t.c; ci.maxLength = 120; ci.placeholder = fine ? 'condition, ex. S1 AND NOT S2' : 'touchez pour choisir la condition';
        if (fine) ci.setAttribute('list', 'dlConds'); else ci.inputMode = grafKb ? 'text' : 'none'; // au doigt : les choix, pas le clavier
        ci.setAttribute('aria-label', 'Condition de la transition'); ci.autocomplete = 'off'; ci.spellcheck = false; ci.autocapitalize = 'characters';
        ci.addEventListener('focus', () => grafOpen(i, k));
        ci.addEventListener('input', () => { if (grafPick && grafPick.i === i && grafPick.k === k) { grafTok = -1; grafPanelDraw(); } });
        ci.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ci.blur(); } });
        ci.addEventListener('change', () => {
          if (grafHold || gen !== grafRender) return; // un choix est en train d'être touché : c'est lui qui reprend ce qui est écrit
          const cur = graf.steps[i] && graf.steps[i].tr[k]; if (!cur || ci.value === cur.c) return;
          if (okCond(ci.value)) { const v = ci.value; grafEdit(() => { graf.steps[i].tr[k].c = v; }, '', true); return; }
          // Refusée : on le dit, et le champ revient à la condition gardée (sinon il montrerait autre chose que le programme)
          grafSay('Condition refusée (« ' + ci.value.slice(0, 40) + ' ») : parenthèse mal fermée ou caractère non permis. L\'ancienne condition est gardée.', true);
          ci.value = cur.c; grafPanelDraw();
        });
        row.append(mk('span', 'mono', '━╋━'), ci, mk('span', 'sub', 'après'), msField(t.ms, 'Délai dans l\'étape, en millisecondes', (v) => { if (gen === grafRender) grafEdit(() => { graf.steps[i].tr[k].ms = v; }, '', true); }), mk('span', 'sub', 'ms'),
          iconBtn('✕', 'Supprimer cette transition', () => grafEdit(() => { graf.steps[i].tr.splice(k, 1); if (grafPick && grafPick.i === i) grafPick = null; })));
        const panel = mk('div', 'gr-pick'); panel.hidden = true;
        // le doigt ou la souris posés sur un choix : le champ ne doit pas enregistrer sa saisie à la place du choix
        panel.addEventListener('pointerdown', (ev) => { if (ev.target.closest && ev.target.closest('button')) { grafHold = true; setTimeout(() => { grafHold = false; }, 700); } }, true);
        row.appendChild(panel);
        card.appendChild(row); grafRows.push({ i, k, row, panel, ci });
        // Étape suivante : un toucher la change. « plusieurs » : elles démarrent ensemble (divergence en ET).
        const key = i + ':' + k, multi = t.to.length > 1 || grafMulti === key;
        const to = mk('div', 'acts to'); to.setAttribute('role', 'group'); to.setAttribute('aria-label', 'vers');
        to.appendChild(mk('span', 'sub', 'vers'));
        graf.steps.forEach((_, j) => {
          const on = t.to.indexOf(j) >= 0, b = mk('button', 'chip mono', 'E' + j); b.setAttribute('aria-pressed', on);
          b.disabled = multi && !on && t.to.length >= 3;
          b.title = on ? (multi && t.to.length > 1 ? 'Ne plus aller vers E' + j : 'Étape suivante actuelle') : (multi ? 'Aller aussi vers E' + j : 'Aller vers E' + j + ' à la place');
          b.addEventListener('click', () => {
            if (!multi) { if (!on) grafEdit(() => { graf.steps[i].tr[k].to = [j]; }); return; }
            if (on && t.to.length < 2) return; // la seule étape suivante : il en faut une
            grafEdit(() => { const q = graf.steps[i].tr[k]; if (on) q.to = q.to.filter((x) => x !== j); else { q.to.push(j); q.to.sort((a, c) => a - c); } });
          });
          to.appendChild(b);
        });
        if (n > 1) {
          const mb = mk('button', 'chip', 'plusieurs'); mb.setAttribute('aria-pressed', multi); mb.dataset.multi = '1';
          mb.title = multi ? 'Revenir à une seule étape suivante' : 'Faire démarrer plusieurs étapes ensemble';
          mb.addEventListener('click', () => {
            if (!multi) { grafMulti = key; renderGraf(); return; }
            grafMulti = '';
            if (t.to.length > 1) grafEdit(() => { const q = graf.steps[i].tr[k]; q.to = [q.to[0]]; }, 'Une seule étape suivante gardée : E' + t.to[0] + '.'); else renderGraf();
          });
          to.appendChild(mb);
        }
        if (n < 12) { const ins = mk('button', 'add', '+ étape ici'); ins.dataset.ins = '1'; ins.title = 'Insérer une étape dans cette transition'; ins.addEventListener('click', () => grafInsert(i, k)); to.appendChild(ins); }
        card.appendChild(to);
        if (n > 2) {
          const r2 = mk('div', 'acts and'); r2.setAttribute('role', 'group'); r2.setAttribute('aria-label', 'attendre aussi');
          r2.appendChild(mk('span', 'sub', 'attendre aussi'));
          graf.steps.forEach((_, j) => {
            if (j === i) return;
            const on = t.and.indexOf(j) >= 0, b = mk('button', 'chip mono', 'E' + j); b.setAttribute('aria-pressed', on);
            b.disabled = !on && t.and.length >= 2; // deux étapes à attendre au plus
            b.addEventListener('click', () => grafEdit(() => { const q = graf.steps[i].tr[k]; if (on) q.and = q.and.filter((x) => x !== j); else { q.and.push(j); q.and.sort((a, c) => a - c); } }));
            r2.appendChild(b);
          });
          card.appendChild(r2);
        }
      });
      if (s2.tr.length < 3) {
        const add = mk('button', 'add', '+ transition');
        add.addEventListener('click', () => { grafPick = { i, k: s2.tr.length }; grafTok = -1; grafFocus = fine; grafGoTo = { i, k: s2.tr.length }; grafEdit(() => { graf.steps[i].tr.push({ c: '', ms: 0, to: [i + 1 < n ? i + 1 : 0], and: [] }); }, 'Transition ajoutée : choisissez sa condition.'); });
        card.appendChild(add);
      }
      box.appendChild(card);
    });
    $('grafAdd').disabled = n >= 12;
    grafHistBtns(); grafPanelDraw(); drawGraf(); grafKey = '';
    // Ce qui vient d'être créé ou touché sur le dessin arrive à l'écran
    const go = grafGoTo; grafGoTo = null;
    const R = grafPick && grafRows.find((r) => r.i === grafPick.i && r.k === grafPick.k);
    if (go) {
      const el = go.k != null ? $('grafTr' + go.i + '_' + go.k) : $('grafStep' + go.i);
      if (el) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ancien navigateur */ } if (go.k == null) el.classList.add('cur'); }
    }
    if (grafFocus && R) { try { R.ci.focus({ preventScroll: true }); } catch (e) { /* champ retiré */ } }
    grafFocus = false;
  }
  // Une étape de plus dans une transition : E(i) → nouvelle étape → là où menait la transition. Les numéros suivants se décalent.
  function grafInsert(i, k) {
    if (graf.steps.length >= 12) { grafSay('Douze étapes au plus.', true); return; }
    const at = i + 1;
    grafPick = { i: at, k: 0 }; grafTok = -1; grafMulti = ''; grafFocus = grafFine(); grafGoTo = { i: at, k: 0 };
    grafEdit(() => {
      const sh = (a) => a.map((x) => (x >= at ? x + 1 : x));
      graf.steps.forEach((s2) => s2.tr.forEach((q) => { q.to = sh(q.to); q.and = sh(q.and); }));
      const t = graf.steps[i].tr[k], next = t.to.slice();
      graf.steps.splice(at, 0, { acts: [], tr: [{ c: '', ms: 0, to: next, and: [] }] });
      t.to = [at];
    }, 'Étape E' + at + ' insérée après E' + i + ' : choisissez ses sorties, et la condition qui la termine.');
  }
  // Supprimer une étape sans casser la chaîne : ce qui y menait mène à sa suite (sa première transition).
  function grafDelStep(i) {
    const s0 = graf.steps[i]; if (!s0 || graf.steps.length < 2) return;
    const next = s0.tr.length ? s0.tr[0].to.filter((x) => x !== i) : [];
    const sh = (x) => (x > i ? x - 1 : x);
    let linked = false;
    grafPick = null; grafTok = -1; grafMulti = '';
    grafEdit(() => {
      graf.steps.forEach((o, j) => {
        if (j === i) return;
        o.tr.forEach((t) => {
          if (t.to.indexOf(i) >= 0) {
            const nt = [];
            t.to.forEach((x) => (x === i ? next : [x]).forEach((y2) => { if (nt.indexOf(y2) < 0 && nt.length < 3) nt.push(y2); }));
            if (next.length) linked = true;
            t.to = nt;
          }
          t.and = t.and.filter((x) => x !== i);
        });
        o.tr = o.tr.filter((t) => t.to.length);
      });
      graf.steps.splice(i, 1);
      graf.steps.forEach((o, j) => o.tr.forEach((t) => { t.to = t.to.map(sh); t.and = t.and.map(sh).filter((x) => x !== j); }));
    });
    grafSay('Étape E' + i + ' supprimée' + (linked ? ', la chaîne est gardée : ce qui y menait mène à sa suite' : '') + '. ↶ pour la retrouver.');
  }
  // Toucher une étape ou une transition du dessin : ses réglages arrivent à l'écran (la transition s'ouvre)
  $('grafSvg').addEventListener('click', (e) => {
    const h = e.target && e.target.closest ? e.target.closest('[data-s],[data-t]') : null; if (!h) return;
    if (h.dataset.t) { const [i, k] = h.dataset.t.split(':').map(Number); grafPick = { i, k }; grafTok = -1; grafGoTo = { i, k }; }
    else grafGoTo = { i: +h.dataset.s };
    renderGraf();
  });
  $('grafAdd').addEventListener('click', () => {
    const n = graf.steps.length, last = n - 1; if (n >= 12) return;
    const link = !graf.steps[last].tr.length; // la dernière étape ne mène nulle part : on la relie à la nouvelle
    if (link) { grafPick = { i: last, k: 0 }; grafTok = -1; grafFocus = grafFine(); grafGoTo = { i: last, k: 0 }; } else grafGoTo = { i: n };
    grafEdit(() => { graf.steps.push({ acts: [], tr: [] }); if (link) graf.steps[last].tr.push({ c: '', ms: 0, to: [n], and: [] }); },
      link ? 'Étape E' + n + ' ajoutée, reliée à E' + last + ' : choisissez la condition du passage.' : 'Étape E' + n + ' ajoutée. Pour y mener : « vers E' + n + ' » dans une transition, ou « + étape ici ».');
  });
  $('grafUndo').addEventListener('click', () => grafStep(grafUndo, grafRedo, 'Modification annulée.'));
  $('grafRedo').addEventListener('click', () => grafStep(grafRedo, grafUndo, 'Modification rétablie.'));
  // Tout vider : d'un toucher, puisque « Annuler » le rend
  $('grafClear').addEventListener('click', () => { grafPick = null; grafTok = -1; grafMulti = ''; grafEdit(() => { graf = { steps: [{ acts: [], tr: [] }] }; }, 'GRAFCET vidé. ↶ pour le retrouver.'); });
  // Appliquer : d'un toucher quand il n'y a rien à perdre (programme vide, ou celui que ce GRAFCET a lui-même écrit) ;
  // sinon une confirmation, puisque le programme écrit à la main est remplacé.
  let grafArm = 0;
  const grafDisarm = () => { clearTimeout(grafArm); grafArm = 0; $('grafApply').textContent = 'Appliquer au programme'; };
  $('grafApply').addEventListener('click', () => {
    const safe = !src.value.trim() || (grafApplied != null && src.value === grafApplied);
    if (!safe && !grafArm) { $('grafApply').textContent = 'Confirmer : remplacer le programme'; grafArm = setTimeout(grafDisarm, 4000); return; }
    grafDisarm();
    const r = grafToScl(), m = $('grafMsg');
    if (r.err) { m.textContent = r.err; m.className = 'err'; return; }
    grafApplied = r.text; // ce texte est le nôtre, accepté ou non par le cœur : le remplacer ensuite ne fait rien perdre
    if (applyGenerated(r.text, m, 'GRAFCET')) { grafGen = r; X.reset(); if (mode === 'sim' && wantRun) X.set_run(1); if (lecon) profCheck(true); }
    grafKey = '';
  });
  try { lad = cleanLad(JSON.parse(store.get(K_LAD) || 'null')); } catch (e) { lad = { rungs: [] }; }
  try { graf = cleanGraf(JSON.parse(store.get(K_GRAF) || 'null')); } catch (e) { graf = cleanGraf(null); }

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

  // ---------- Exercices guidés ----------
  // Chaque exercice est un fichier texte : énoncé, indices, scène, programme de départ, objectifs, solution.
  // Les objectifs sont vérifiés par le cœur, pas ici.
  function parseExo(text) {
    if (typeof text !== 'string' || text.indexOf('titre: ') !== 0) return null;
    const x = { title: text.split('\n')[0].slice(7).trim(), hints: [], enonce: '', scene: '', depart: '', solution: '', labels: [], conds: '' };
    text.split(/\n--- /).slice(1).forEach((part) => {
      const nl = part.indexOf('\n'), key = part.slice(0, nl).trim(), body = part.slice(nl + 1);
      if (key === 'indice') x.hints.push(body.trim());
      else if (key === 'enonce') x.enonce = body.trim();
      else if (key === 'scene' || key === 'depart' || key === 'solution') x[key] = body;
      else if (key === 'objectifs') body.split('\n').forEach((l) => { const k = l.indexOf('|'); if (k > 0) { x.conds += l.slice(0, k).trim() + '\n'; x.labels.push(l.slice(k + 1).trim()); } });
    });
    return x.scene && x.labels.length ? x : null;
  }
  const EXOS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => parseExo(files['exercices/' + n + '.txt'])).filter(Boolean);
  const exoSel = $('exoSel');
  EXOS.forEach((x, k) => { const o = mk('option', null, x.title); o.value = String(k); exoSel.appendChild(o); });
  let exoKey = '';
  function renderExo() {
    const x = exo ? exo.x : EXOS[parseInt(exoSel.value, 10) || 0];
    $('exoNone').hidden = EXOS.length > 0; $('exoPick').hidden = !EXOS.length;
    if (!x) return;
    $('exoText').textContent = x.enonce;
    $('exoPlay').hidden = !exo; exoSel.disabled = !!exo; $('exoStart').hidden = !!exo;
    const hb = $('exoHints'); hb.textContent = '';
    if (exo) x.hints.slice(0, exo.hints).forEach((h, k) => hb.appendChild(mk('p', 'hint', 'Indice ' + (k + 1) + ' : ' + h)));
    $('exoHint').disabled = !exo || exo.hints >= x.hints.length;
    $('exoHint').textContent = exo && exo.hints >= x.hints.length ? "Plus d'indice" : 'Un indice';
    const gl = $('exoGoals'); gl.textContent = '';
    if (exo) x.labels.forEach((l) => { const li = mk('li', null, l); gl.appendChild(li); });
    exoKey = '';
  }
  function quitExo(msg) {
    exo = null; send(X.load_goals, '');
    $('exoMsg').textContent = msg || ''; $('exoMsg').className = msg ? 'sub' : '';
    renderExo();
  }
  function exoLive() {
    if (!exo) return;
    X.goals_dump();
    const d = out();
    if (d === exoKey) return;
    exoKey = d;
    const items = $('exoGoals').children; let all = d.length > 1;
    for (let k = 0; k < items.length; k++) { const ok = d[k + 1] === '1'; all = all && ok; items[k].className = ok ? 'done' : ''; }
    exo.ok = all && d[0] !== 'F'; // lu par la ligne d'état et par l'atelier : la réussite s'annonce même onglet fermé
    const m = $('exoMsg');
    if (all) exo.won = true;
    if (d[0] === 'F') { m.textContent = "Un forçage a été utilisé : touchez « Remise à zéro » pour que l'exercice compte."; m.className = 'err'; }
    else if (all) { m.textContent = 'Exercice réussi : tous les objectifs sont atteints.'; m.className = 'okmsg win'; }
    else if (exo.won) { m.textContent = 'Déjà réussi une fois. Les objectifs sont de nouveau en cours.'; m.className = 'okmsg'; }
    else { m.textContent = "Objectifs en cours. Ils ne comptent que si l'automate est en RUN, sans forçage."; m.className = 'sub'; }
  }
  exoSel.addEventListener('change', renderExo);
  twoStep($('exoStart'), 'Commencer cet exercice', 'Confirmer : remplacer la scène et le programme', () => {
    const x = EXOS[parseInt(exoSel.value, 10) || 0];
    if (!x) return;
    if (lecon) quitLecon('');
    exo = null;
    const e = replaceScene(x.scene);
    if (e) { $('exoMsg').textContent = e; $('exoMsg').className = 'err'; return; }
    src.value = x.depart; compile(false);
    exo = { x, hints: 0, won: false };
    const [ok, msg] = send(X.load_goals, x.conds);
    if (!ok) { quitExo(msg); return; }
    X.reset(); wantRun = true; if (mode === 'sim' && progOk) X.set_run(1);
    $('exoMsg').textContent = ''; renderExo();
  });
  $('exoHint').addEventListener('click', () => { if (exo && exo.hints < exo.x.hints.length) { exo.hints++; renderExo(); } });
  twoStep($('exoSol'), 'Voir la solution', 'Confirmer : remplacer mon programme', () => {
    if (!exo) return;
    src.value = exo.x.solution; compile(true); X.reset(); if (mode === 'sim' && progOk && wantRun) X.set_run(1);
    $('exoMsg').textContent = "Solution chargée dans l'onglet Programme : lisez-la, puis faites tourner l'usine."; $('exoMsg').className = 'sub'; exoKey = '';
  });
  $('exoQuit').addEventListener('click', () => quitExo('Exercice quitté. La scène et le programme restent en place.'));

  // ---------- Schéma de câblage ----------
  // Schéma de principe, dessiné à partir des entrées/sorties de la scène. Les fils sous tension passent au vert.
  let wireKey = '', wireEls = [];
  const WSYM = { btn: 'bouton', sens: 'capteur', las: 'laser', rentre: 'fin de course', sorti: 'fin de course', pot: 'potentiomètre', motor: 'moteur', push: 'électrovanne', stop: 'électrovanne', lamp: 'voyant', disp: 'afficheur', aru: "arrêt d'urgence NF", lflr: 'capteur d\'étage', kr: 'colonne', ko: 'colonne', kv: 'colonne', ks: 'sonnerie', door: 'porte NF', immat: 'barrière immatérielle', dlock: 'verrou de porte', div: 'électrovanne', col: 'capteur couleur' };
  function drawWire() {
    const key = IO.map((d) => d.name + d.kind).join('|');
    if (key === wireKey) return;
    wireKey = key; wireEls = [];
    const g = $('wireSvg'); g.textContent = '';
    const W = 344, RH = 58, MONO = 'ui-monospace,Menlo,Consolas,monospace';
    const txt = (x, y, t, o) => g.appendChild(svg('text', Object.assign({ x, y, fill: TXT, 'font-size': 11, 'font-family': MONO }, o || {}), t));
    const line = (x1, y1, x2, y2, o) => g.appendChild(svg('line', Object.assign({ x1, y1, x2, y2, stroke: OFF, 'stroke-width': 1.6 }, o || {})));
    let y = 18, ki = 0, kq = 0, wi = 0, wq = 0;
    const addrOf = (d) => (d.int ? (d.input ? '%IW' + (64 + 2 * wi++) : '%QW' + (64 + 2 * wq++)) : (d.input ? '%I' + (ki >> 3) + '.' + (ki++ & 7) : '%Q' + (kq >> 3) + '.' + (kq++ & 7)));
    const block = (title, input, railLabel) => {
      const list = IO.map((d, i) => [d, i]).filter((p) => p[0].input === input);
      txt(4, y, title, { 'font-size': 12, 'font-weight': 700, fill: '#9aa4b2' }); y += 12;
      const top = y, h = Math.max(1, list.length) * RH + 8;
      // Automate à gauche pour les sorties, à droite pour les entrées ; rail d'alimentation de l'autre côté.
      const px = input ? W - 96 : 4, rail = input ? 12 : W - 12;
      g.appendChild(svg('rect', { x: px, y: top, width: 92, height: h, fill: '#1c2128', stroke: TXT, 'stroke-width': 1.5, rx: 4 }));
      txt(px + 46, top + h - 6, 'AUTOMATE', { 'text-anchor': 'middle', 'font-size': 9, fill: '#9aa4b2' });
      line(rail, top, rail, top + h, { stroke: input ? '#ff6b5e' : '#5aa9ff', 'stroke-width': 2.2 });
      txt(rail, top - 3, railLabel, { 'text-anchor': input ? 'start' : 'end', 'font-size': 10, fill: input ? '#ff6b5e' : '#5aa9ff' });
      list.forEach(([d, i], k) => {
        const cy = top + 4 + k * RH + RH / 2, a = addrOf(d);
        const tx = input ? px : px + 92, sx = input ? 120 : W - 120; // borne de l'automate, centre du symbole
        txt(input ? px + 6 : px + 86, cy + 4, a, { 'text-anchor': input ? 'start' : 'end' });
        const bus = d.kind === 'detat' || d.kind === 'dvit' || d.kind === 'dcmd' || d.kind === 'dcons';
        const w1 = line(rail, cy, sx - (input ? 16 : -16), cy, bus ? { 'stroke-dasharray': '2 4', stroke: '#2c333d' } : {});
        const w2 = line(sx + (input ? 16 : -16), cy, tx, cy, bus ? { 'stroke-dasharray': '5 3' } : {});
        const round = d.kind === 'motor' || d.kind === 'lamp' || d.kind === 'kr' || d.kind === 'ko' || d.kind === 'kv';
        const box = g.appendChild(svg(round ? 'circle' : 'rect', round
          ? { cx: sx, cy, r: 13, fill: '#0f1216', stroke: TXT, 'stroke-width': 1.5 } : { x: sx - 16, y: cy - 11, width: 32, height: 22, fill: '#0f1216', stroke: TXT, 'stroke-width': 1.5, rx: 3 }));
        const glyph = { btn: '┤ ├', sens: '◇', las: '◇→', rentre: '┤ ├', sorti: '┤ ├', pot: '⌇', motor: 'M', push: 'EV', stop: 'EV', lamp: '✕', disp: '888', detat: 'VAR', dvit: 'VAR', dcmd: 'VAR', dcons: 'VAR', tnb: '◇', tnh: '◇', tniv: '4-20', tve: 'EV', tvs: 'EV', tp: 'M', aru: '┤/├', lflr: '◇', lm: 'M', lup: 'M', ldn: 'M', kr: '✕', ko: '✕', kv: '✕', ks: '♪', door: '┤/├', immat: 'OSSD', dlock: 'EV', div: 'EV', col: 'RVB' }[d.kind] || '?';
        txt(sx, cy + 4, glyph, { 'text-anchor': 'middle', 'font-size': 10 });
        const nm = d.name.length > 16 ? d.name.slice(0, 15) + '…' : d.name;
        txt(sx, cy - 17, nm, { 'text-anchor': 'middle', 'font-weight': 700 });
        txt(sx, cy + 24, bus ? 'par le réseau' : (WSYM[d.kind] || ''), { 'text-anchor': 'middle', 'font-size': 9, fill: '#9aa4b2' });
        if (!bus) wireEls.push({ i, int: d.int, input, w1, w2, box });
      });
      if (!list.length) txt(W / 2, top + RH / 2 + 8, input ? 'aucune entrée' : 'aucune sortie', { 'text-anchor': 'middle', fill: '#9aa4b2' });
      y = top + h + 26;
    };
    block('ENTRÉES', true, '+24 V');
    block('SORTIES', false, '0 V');
    g.setAttribute('viewBox', '0 0 ' + W + ' ' + y); g.setAttribute('width', W); g.setAttribute('height', y);
  }
  function wireLive(st) {
    drawWire();
    for (const e of wireEls) {
      const on = e.int ? st[ST.IO + e.i] !== 0 : st[ST.IO + e.i] > 0.5;
      // Entrée : le courant passe du +24 V à l'automate quand le contact est fermé. Sortie : de l'automate à la charge.
      e.w2.setAttribute('stroke', on ? ON : OFF);
      if (!e.input) e.w1.setAttribute('stroke', on ? ON : OFF); // sortie à 1 : le courant traverse la charge jusqu'au 0 V
      e.box.setAttribute('stroke', on ? ON : TXT);
    }
  }
  renderExo();

  $('bRun').addEventListener('click', () => { wantRun = true; if (mode === 'sim' && progOk) X.set_run(1); });
  $('bStop').addEventListener('click', () => { wantRun = false; X.set_run(0); });
  $('bReset').addEventListener('click', () => { X.reset(); });
  $('bLoad').addEventListener('click', () => { const [ok] = compile(true); if (!ok) $('loadMsg').textContent += " L'automate est arrêté en attendant la correction."; else if (lecon) profCheck(true); });
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((o) => o.setAttribute('aria-pressed', o === b));
    curTab = b.dataset.tab;
    TABS.forEach((t) => { $('tab-' + t).hidden = t !== b.dataset.tab; });
    placeCards();
    if (b.dataset.tab === 'graf') renderGraf();
    if (b.dataset.tab === 'watch') { fillList('dlWatch', watchNames()); renderWatch(); }
    if (b.dataset.tab === 'wire') drawWire();
    if (b.dataset.tab === 'lad' && !$('ladEdit').hidden) renderLadEd();
  }));
  // Panneaux déplaçables : sous l'usine (deux au plus, au choix) et table de forçage sous le ladder.
  // Un panneau n'est qu'à un endroit : son onglet à droite propose alors de le ramener.
  let curTab = 'prog';
  const K_LADWATCH = 'learnio.ladder.table', K_UNDER = 'learnio.sous.usine';
  const UNDER_T = { lad: 'Ladder', watch: 'Table de forçage', graf: 'GRAFCET', chrono: 'Chronogramme', vars: 'Variables' };
  let under = (() => { try { const a2 = JSON.parse(store.get(K_UNDER) || '[]'); return Array.isArray(a2) ? [0, 1].map((k) => (Object.prototype.hasOwnProperty.call(UNDER_T, a2[k]) ? a2[k] : '')) : ['', '']; } catch (e) { return ['', '']; } })();
  if (under[1] === under[0]) under[1] = '';
  const anchors = {};
  Object.keys(UNDER_T).forEach((id) => { const c = $('tab-' + id), a3 = document.createComment(id); c.parentNode.insertBefore(a3, c); anchors[id] = a3; });
  const goHome = (c, id) => { const a3 = anchors[id]; if (c.previousSibling !== a3) a3.parentNode.insertBefore(c, a3.nextSibling); };
  function fillUnder() {
    ['under1', 'under2'].forEach((sid, k) => {
      const sl = $(sid); sl.textContent = '';
      [['', k ? '— rien —' : '— rien —']].concat(Object.keys(UNDER_T).map((id) => [id, UNDER_T[id]])).forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; sl.appendChild(o); });
      sl.value = under[k];
    });
  }
  function placeCards() {
    const b = document.body, act = DET || b.classList.contains('fs-panel') ? ['', ''] : under;
    const ladShown = curTab === 'lad' || act.indexOf('lad') >= 0;
    const watchInLad = store.get(K_LADWATCH) === '1' && act.indexOf('watch') < 0 && ladShown;
    Object.keys(UNDER_T).forEach((id) => {
      const c = $('tab-' + id), k = act.indexOf(id);
      if (k >= 0) { const slot = $('underSlot' + (k + 1)); if (c.parentNode !== slot) slot.appendChild(c); c.dataset.titre = UNDER_T[id]; c.hidden = false; return; }
      delete c.dataset.titre;
      if (id === 'watch' && watchInLad) { const slot = $('ladWatchSlot'); if (c.parentNode !== slot) slot.appendChild(c); c.hidden = false; return; }
      goHome(c, id); c.hidden = curTab !== id;
    });
    const away = act.indexOf(curTab) >= 0;
    $('tab-away').hidden = !away;
    if (away) $('awayTxt').textContent = 'Le panneau « ' + UNDER_T[curTab] + ' » est affiché sous l\'usine.';
    $('ladWatchBtn').setAttribute('aria-pressed', String(store.get(K_LADWATCH) === '1'));
    if (act.indexOf('graf') >= 0 || curTab === 'graf') renderGraf();
    if (act.indexOf('watch') >= 0 || watchInLad || curTab === 'watch') { fillList('dlWatch', watchNames()); renderWatch(); }
    if (ladShown && !$('ladEdit').hidden) renderLadEd();
  }
  const saveUnder = () => store.set(K_UNDER, JSON.stringify(under));
  ['under1', 'under2'].forEach((sid, k) => $(sid).addEventListener('change', () => {
    under[k] = Object.prototype.hasOwnProperty.call(UNDER_T, $(sid).value) ? $(sid).value : '';
    if (under[0] && under[0] === under[1]) under[1 - k] = '';
    saveUnder(); fillUnder(); placeCards();
  }));
  $('awayBack').addEventListener('click', () => { const k = under.indexOf(curTab); if (k >= 0) { under[k] = ''; saveUnder(); fillUnder(); placeCards(); } });
  $('ladWatchBtn').addEventListener('click', () => { store.set(K_LADWATCH, store.get(K_LADWATCH) === '1' ? '0' : '1'); placeCards(); });
  function setMode(m) {
    ghost = null;
    mode = m;
    if (!v3dOn) setFlat(flatPref(m)); // la vue 3D reste ouverte : on peut aussi modifier l'usine en 3D
    if (v3dOn) $('viewHint').textContent = m === 'edit' ? HINT_3D_EDIT : HINT_3D;
    $('mSim').setAttribute('aria-pressed', m === 'sim'); $('mEdit').setAttribute('aria-pressed', m === 'edit');
    $('desk').hidden = m !== 'sim'; $('editor').hidden = m !== 'edit'; $('tools').hidden = m !== 'edit';
    if (started) layout();
    cv.classList.toggle('edit', m === 'edit'); document.body.classList.toggle('mode-edit', m === 'edit');
    X.set_run(0); X.reset();
    if (m === 'sim') { sel = -1; multi = []; moveDrag = null; rectSel = null; if (progOk && wantRun) X.set_run(1); }
    else edMsg(progOk ? '' : 'Le programme ne correspond pas à la scène : voir l\'onglet Programme.', !progOk);
    refreshInspector(); layout();
  }
  $('mSim').addEventListener('click', () => setMode('sim'));
  $('mEdit').addEventListener('click', () => setMode('edit'));
  window.addEventListener('resize', layout);
  if (window.ResizeObserver) { let lastW = 0; new ResizeObserver(() => { const w = $('stageIn').clientWidth; if (w !== lastW) { lastW = w; layout(); } }).observe($('stageIn')); }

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

  // ---------- Table de visualisation et de forçage (façon TIA Portal) ----------
  const K_WATCH = 'learnio.tables.v1';
  const W_FMT = [['auto', 'auto'], ['bool', 'booléen'], ['dec', 'décimal'], ['hex', 'hexa 16#'], ['bin', 'binaire 2#'], ['time', 'temps T#']];
  // Une variable, la sortie d'un bloc (T1.Q, C1.CV) ou une donnée d'instance de FB, instances imbriquées comprises (LIGNE.CONV.COMPTE)
  const W_NAME = /^(?=.{1,100}$)[A-Z_][A-Z0-9_]{0,31}(\.[A-Z_][A-Z0-9_]{0,31}){0,9}$/;
  const W_SPECIAL = ['triées', 'perdues', 'palettes'];
  const okWName = (v) => { const t = String(v == null ? '' : v).trim(); if (W_SPECIAL.indexOf(t.toLowerCase()) >= 0) return t.toLowerCase(); const u = t.toUpperCase(); return W_NAME.test(u) ? u : ''; };
  // Toute table relue (stockage, fichier) est reconstruite et bornée : 10 tables, 40 lignes.
  function cleanWatch(o) {
    const out2 = { cur: 0, tables: [] };
    const tabs = o && Array.isArray(o.tables) ? o.tables.slice(0, 10) : [];
    tabs.forEach((t, k) => {
      if (!t || typeof t !== 'object') return;
      const n = okName(t.n).slice(0, 30) || 'Table ' + (k + 1);
      const rows = (Array.isArray(t.rows) ? t.rows : []).slice(0, 40).map((r) => ({ v: okWName(r && r.v), f: W_FMT.some((f) => f[0] === (r && r.f)) ? r.f : 'auto' })).filter((r) => r.v);
      out2.tables.push({ n, rows });
    });
    if (!out2.tables.length) out2.tables.push({ n: 'Table 1', rows: [] });
    out2.cur = o && Number.isInteger(o.cur) && o.cur >= 0 && o.cur < out2.tables.length ? o.cur : 0;
    return out2;
  }
  let watch = (() => { try { return cleanWatch(JSON.parse(store.get(K_WATCH) || 'null')); } catch (e) { return cleanWatch(null); } })();
  let watchHolds = new Set();
  const saveWatch = () => store.set(K_WATCH, JSON.stringify(watch));
  const wMsg = (t, bad) => { const m = $('wMsg'); m.textContent = t; m.className = bad ? 'err' : 'sub'; };
  // Valeurs : entrées/sorties de la scène, variables internes, compteurs de l'usine
  function watchValues(st) {
    const V = {};
    IO.forEach((d, i) => { V[d.name] = { v: d.int ? Math.round(st[ST.IO + i]) : (st[ST.IO + i] > 0.5 ? 1 : 0), b: !d.int, io: i, forced: !!st[ST.FORCE + i], rw: 'force' }; });
    X.vars_dump();
    out().split('\n').forEach((l) => {
      const f = l.split('\t'); if (f.length < 3) return;
      if (f[1] === 'BOOL') V[f[0]] = { v: f[2] === '1' ? 1 : 0, b: true, io: -1, rw: 'var' };
      else if (f[1] === 'INT' || f[1] === 'DINT') V[f[0]] = { v: parseInt(f[2], 10) || 0, b: false, w: f[1] === 'DINT', io: -1, rw: 'var' };
      else {
        const q = /Q=(\d)/.exec(f[2]), et = /ET=(-?\d+)/.exec(f[2]), cv = /CV=(-?\d+)/.exec(f[2]);
        V[f[0] + '.Q'] = { v: q && q[1] === '1' ? 1 : 0, b: true, io: -1, rw: 'ro' };
        if (et) V[f[0] + '.ET'] = { v: parseInt(et[1], 10), b: false, t: true, io: -1, rw: 'ro' };
        if (cv) V[f[0] + '.CV'] = { v: parseInt(cv[1], 10), b: false, io: -1, rw: 'var' };
      }
    });
    V['triées'] = { v: Math.round(st[3]), b: false, io: -1, rw: 'ro' };
    V['perdues'] = { v: Math.round(st[4]), b: false, io: -1, rw: 'ro' };
    V['palettes'] = { v: Math.round(st[12] || 0), b: false, io: -1, rw: 'ro' };
    return V;
  }
  function fmtW(x, f) {
    const v = x.v | 0, k = f === 'auto' ? (x.b ? 'bool' : x.t ? 'time' : 'dec') : f;
    if (k === 'bool') return v ? 'TRUE' : 'FALSE';
    if (k === 'hex') return x.w ? '16#' + ('00000000' + (v >>> 0).toString(16).toUpperCase()).slice(-8) : '16#' + ('0000' + (v & 0xFFFF).toString(16).toUpperCase()).slice(-4);
    if (k === 'bin') { const n = x.w ? 32 : 16; return '2#' + ('0'.repeat(n) + (x.w ? v >>> 0 : v & 0xFFFF).toString(2)).slice(-n).replace(/(\d{4})(?=\d)/g, '$1_'); }
    if (k === 'time') { const ms = Math.max(0, v), sec = Math.floor(ms / 1000), r = ms % 1000; return 'T#' + (sec ? sec + 's' : '') + (r || !sec ? r + 'ms' : ''); }
    return String(v);
  }
  // Valeur tapée : TRUE/FALSE, 1/0, décimal, 16#…, 2#…
  // wide : la variable est un DINT ou un TIME (32 bits), sinon un INT (16 bits)
  function parseW(t, wide) {
    const u = String(t || '').trim().toUpperCase().replace(/_/g, '');
    if (u === 'TRUE') return 1; if (u === 'FALSE') return 0;
    let v = NaN;
    if (wide && atDurMs(u) != null) v = atDurMs(u);
    else if ((wide ? /^16#[0-9A-F]{1,8}$/ : /^16#[0-9A-F]{1,4}$/).test(u)) v = parseInt(u.slice(3), 16);
    else if ((wide ? /^2#[01]{1,32}$/ : /^2#[01]{1,16}$/).test(u)) v = parseInt(u.slice(2), 2);
    else if ((wide ? /^-?\d{1,10}$/ : /^-?\d{1,6}$/).test(u)) v = parseInt(u, 10);
    if (!Number.isFinite(v)) return null;
    return wide ? (v >= -2147483648 && v <= 4294967295 ? v : null) : (v >= -32768 && v <= 65535 ? v : null);
  }
  function wWrite(name, v, hold, wide) {
    if (wide) { if (v > 2147483647) v -= 4294967296; } // 16#FFFFFFFF = -1 pour un DINT
    else if (v > 32767) v -= 65536; // 16#FFFF = -1 pour un INT
    if (DET) { detPost({ t: 'var', n: name, v: String(v), h: hold ? 1 : 0 }); wMsg(name + ' : demande envoyée à l\'usine.', false); return; }
    const [ok, msg] = send((n) => X.var_write(n, hold ? 1 : 0), name + '=' + v);
    wMsg(msg, !ok);
  }
  function wRelease(name) {
    if (DET) { detPost({ t: 'release', n: name }); return; }
    send(X.var_release, name);
  }
  function wTable() { return watch.tables[watch.cur] || watch.tables[0]; }
  let wRows = [], wDrag = -1;
  function renderWatch() {
    const sel = $('wTable'); sel.textContent = '';
    watch.tables.forEach((t, k) => { const o = mk('option', null, t.n); o.value = String(k); sel.appendChild(o); });
    sel.value = String(watch.cur);
    sel.disabled = watch.tables.length < 2; // une seule table : rien à choisir
    $('wDel').disabled = watch.tables.length < 2;
    const body = $('wBody'); body.textContent = ''; wRows = [];
    const tb = wTable();
    if (!tb.rows.length) { const tr = mk('tr'), td = mk('td', 'sub', 'Table vide : ajoutez des variables ci-dessous.'); td.colSpan = 6; tr.appendChild(td); body.appendChild(tr); }
    tb.rows.forEach((r, k) => {
      const tr = mk('tr'), nm = mk('td', 'wnm mono'), fm = mk('td'), val = mk('td', 'wval mono', '…'), inp = mk('td'), act = mk('td'), del = mk('td');
      const lab = mk('button', 'xrlink', r.v), badge = mk('span', 'wf', 'F'); badge.hidden = true; badge.title = 'Forcé ou maintenu';
      lab.title = 'Où ' + r.v + ' est lu et écrit'; lab.addEventListener('click', () => openRefs(r.v));
      nm.append(lab, badge); const cm = comments[r.v.split('.')[0]]; if (cm) nm.appendChild(mk('small', null, cm));
      const fs = mk('select'); fs.setAttribute('aria-label', 'Format de ' + r.v);
      W_FMT.forEach(([id, t]) => { const o = mk('option', null, t); o.value = id; fs.appendChild(o); });
      fs.value = r.f; fs.addEventListener('change', () => { r.f = fs.value; saveWatch(); });
      fm.appendChild(fs);
      const iv = mk('input'); iv.type = 'text'; iv.className = 'mono'; iv.maxLength = 22; iv.placeholder = 'valeur'; iv.setAttribute('aria-label', 'Valeur à écrire dans ' + r.v); iv.autocomplete = 'off';
      inp.appendChild(iv);
      const acts = mk('div', 'wacts'); act.appendChild(acts);
      const x = mk('button', null, '✕'); x.setAttribute('aria-label', 'Retirer ' + r.v + ' de la table');
      x.addEventListener('click', () => { tb.rows.splice(k, 1); saveWatch(); renderWatch(); });
      const move = (to) => { if (to < 0 || to >= tb.rows.length) return; tb.rows.splice(to, 0, tb.rows.splice(k, 1)[0]); saveWatch(); renderWatch(); };
      const up = mk('button', null, '↑'), dn = mk('button', null, '↓');
      up.setAttribute('aria-label', 'Monter ' + r.v); dn.setAttribute('aria-label', 'Descendre ' + r.v);
      up.disabled = k === 0; dn.disabled = k === tb.rows.length - 1;
      up.addEventListener('click', () => move(k - 1)); dn.addEventListener('click', () => move(k + 1));
      const mv = mk('div', 'wmove'); mv.append(up, dn, x); del.appendChild(mv);
      // À la souris : glisser la ligne par sa poignée ⋮⋮
      const grip = mk('span', 'wgrip', '⋮⋮'); grip.title = 'Glisser pour déplacer'; grip.setAttribute('aria-hidden', 'true');
      nm.insertBefore(grip, nm.firstChild);
      grip.addEventListener('mousedown', () => { tr.draggable = true; });
      tr.addEventListener('dragstart', (e) => { wDrag = k; tr.classList.add('drag'); try { e.dataTransfer.setData('text/plain', String(k)); e.dataTransfer.effectAllowed = 'move'; } catch (e2) { /* rien */ } });
      tr.addEventListener('dragend', () => { tr.draggable = false; tr.classList.remove('drag'); wDrag = -1; });
      tr.addEventListener('dragover', (e) => { if (wDrag < 0) return; e.preventDefault(); tr.classList.add('over'); });
      tr.addEventListener('dragleave', () => tr.classList.remove('over'));
      tr.addEventListener('drop', (e) => { e.preventDefault(); tr.classList.remove('over'); const from = wDrag; wDrag = -1; if (from >= 0 && from !== k && from < tb.rows.length) { tb.rows.splice(k, 0, tb.rows.splice(from, 1)[0]); saveWatch(); renderWatch(); } });
      tr.append(nm, fm, val, inp, act, del); body.appendChild(tr);
      wRows.push({ r, val, iv, acts, badge, kind: '' });
    });
    const st = state(); updateWatch(st);
  }
  // Boutons d'action selon ce qu'est la variable (connue seulement une fois le programme et la scène lus)
  function wActions(w, x) {
    const kind = !x ? 'none' : x.rw;
    w.wide = !!(x && x.w);
    if (w.kind === kind) return;
    w.kind = kind; w.acts.textContent = '';
    const val = () => { const v = parseW(w.iv.value, w.wide); if (v == null) { wMsg(w.wide ? 'Valeur attendue : un nombre entier (DINT), une durée (T#2s), 16#… ou 2#…' : 'Valeur attendue : TRUE, FALSE, un nombre de -32768 à 32767, 16#… ou 2#…', true); w.iv.focus(); } return v; };
    const btn = (t, f, cls) => { const b = mk('button', cls || null, t); b.addEventListener('click', f); w.acts.appendChild(b); };
    if (kind === 'force') {
      btn('Forcer', () => {
        const v = val(); if (v == null) return;
        const cur = watchValues(state())[w.r.v]; if (!cur) return;
        if (cur.b) X.set_force(cur.io, v ? 2 : 1); else X.set_force_int(cur.io, 1, v);
        wMsg(w.r.v + ' forcé à ' + v + '.', false);
      });
      btn('Arrêter', () => { const cur = watchValues(state())[w.r.v]; if (!cur) return; if (cur.b) X.set_force(cur.io, 0); else X.set_force_int(cur.io, 0, 0); wMsg('Forçage de ' + w.r.v + ' arrêté.', false); });
    } else if (kind === 'var') {
      btn('Modifier', () => { const v = val(); if (v != null) wWrite(w.r.v, v, false, w.wide); });
      btn('Maintenir', () => { const v = val(); if (v != null) wWrite(w.r.v, v, true, w.wide); });
      btn('Arrêter', () => { wRelease(w.r.v); wMsg(w.r.v + ' n\'est plus maintenu.', false); });
    } else w.acts.appendChild(mk('span', 'sub', kind === 'ro' ? 'lecture seule' : 'inconnu'));
    w.iv.disabled = kind !== 'force' && kind !== 'var';
  }
  function updateWatch(st) {
    if (!wRows.length) return;
    const V = watchValues(st);
    for (const w of wRows) {
      const x = V[w.r.v];
      wActions(w, x);
      const t = x ? fmtW(x, w.r.f) : '—';
      if (w.val.textContent !== t) w.val.textContent = t;
      w.val.classList.toggle('on', !!x && x.b && x.v === 1);
      const f = !!x && (x.forced || watchHolds.has(w.r.v));
      if (w.badge.hidden === f) w.badge.hidden = !f;
    }
  }
  function wAdd(names) {
    const tb = wTable(); let n = 0, bad = '';
    for (const raw of names) {
      const v = okWName(raw);
      if (!v) { bad = String(raw).slice(0, 40); continue; }
      if (tb.rows.some((r) => r.v === v)) continue;
      if (tb.rows.length >= 40) { wMsg('Quarante lignes au plus par table.', true); break; }
      tb.rows.push({ v, f: 'auto' }); n++;
    }
    saveWatch(); renderWatch();
    if (bad) wMsg('« ' + bad + ' » n\'est pas un nom valable (lettres, chiffres, _ ; un point pour un bloc ou une instance : T1.Q, C1.CV, CONV1.COMPTE).', true);
    else if (n) wMsg(n + (n > 1 ? ' lignes ajoutées.' : ' ligne ajoutée.'), false);
  }
  $('wAddBtn').addEventListener('click', () => {
    if (!$('wAdd').value.trim()) { wMsg('Écrivez d\'abord le nom d\'une variable (par exemple M1), ou touchez « Ajouter toutes les E/S ».', true); try { $('wAdd').focus(); } catch (e) { /* champ absent */ } return; }
    wAdd([$('wAdd').value]); $('wAdd').value = '';
  });
  $('wAdd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { wAdd([$('wAdd').value]); $('wAdd').value = ''; } });
  $('wAll').addEventListener('click', () => wAdd(IO.map((d) => d.name)));
  $('wTable').addEventListener('change', () => { const k = parseInt($('wTable').value, 10); if (k >= 0 && k < watch.tables.length) { watch.cur = k; saveWatch(); renderWatch(); } });
  $('wNew').addEventListener('click', () => {
    if (watch.tables.length >= 10) { wMsg('Dix tables au plus.', true); return; }
    watch.tables.push({ n: 'Table ' + (watch.tables.length + 1), rows: [] }); watch.cur = watch.tables.length - 1; saveWatch(); renderWatch();
  });
  $('wRen').addEventListener('click', () => { $('wRenRow').hidden = false; $('wRenName').value = wTable().n; $('wRenName').focus(); });
  const wRenDo = () => { const n = okName($('wRenName').value).slice(0, 30); if (n) { wTable().n = n; saveWatch(); renderWatch(); } $('wRenRow').hidden = true; };
  $('wRenOk').addEventListener('click', wRenDo);
  $('wRenName').addEventListener('keydown', (e) => { if (e.key === 'Enter') wRenDo(); });
  twoStep($('wDel'), 'Supprimer', 'Sûr ? Toucher encore', () => { if (watch.tables.length < 2) return; watch.tables.splice(watch.cur, 1); watch.cur = 0; saveWatch(); renderWatch(); });
  $('wStopAll').addEventListener('click', () => {
    IO.forEach((d, i) => { if (d.int) X.set_force_int(i, 0, 0); else X.set_force(i, 0); });
    wRelease('');
    wMsg('Tous les forçages et les valeurs maintenues sont arrêtés.', false);
  });
  function watchNames() {
    const names = IO.map((d) => d.name);
    X.vars_dump();
    out().split('\n').forEach((l) => { const f = l.split('\t'); if (f.length < 3 || f[0].indexOf('#') >= 0) return; /* # : variable temporaire d'un bloc, remise à zéro à chaque cycle */ if (f[1] === 'BOOL' || f[1] === 'INT' || f[1] === 'DINT') names.push(f[0]); else { names.push(f[0] + '.Q'); if (/ET=/.test(f[2])) names.push(f[0] + '.ET'); if (/CV=/.test(f[2])) names.push(f[0] + '.CV'); } });
    return names.concat(W_SPECIAL);
  }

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

  // ---------- Historique du programme : les 20 derniers programmes chargés ----------
  const K_HIST = 'learnio.historique.v1', HIST_MAX = 20, HIST_CHARS = 1200000;
  var progHist = (() => { // « var » : compile() peut l'appeler avant que ce morceau soit lu
    try {
      const a = JSON.parse(store.get(K_HIST) || '[]');
      return Array.isArray(a) ? a.filter((h) => h && typeof h.t === 'string' && h.t.length <= PROG_MAX && typeof h.d === 'string' && h.d.length <= 40).slice(0, HIST_MAX) : [];
    } catch (e) { return []; }
  })();
  // Appelé après chaque chargement réussi
  function histPush(text) {
    if (!progHist) return;
    if (progHist.length && progHist[0].t === text) return;
    progHist.unshift({ t: text, d: new Date().toISOString() });
    if (progHist.length > HIST_MAX) progHist.length = HIST_MAX;
    // De gros programmes rempliraient à eux seuls la mémoire du navigateur, et le programme en cours ne s'enregistrerait plus
    while (progHist.length > 1 && progHist.reduce((n, h) => n + h.t.length, 0) > HIST_CHARS) progHist.pop();
    // Si le navigateur manque de place, on garde moins de versions plutôt que rien
    while (progHist.length) { try { localStorage.setItem(K_HIST, JSON.stringify(progHist)); break; } catch (e) { progHist.pop(); } }
    if (!$('histBox').hidden) renderHist();
  }
  // Différences ligne par ligne (plus longue sous-suite commune), bornée pour rester rapide
  function lineDiff(a, b) {
    const A = a.split('\n').slice(0, 600), B = b.split('\n').slice(0, 600), n = A.length, m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out2 = []; let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out2.push([' ', A[i]]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) out2.push(['-', A[i++]]);
      else out2.push(['+', B[j++]]);
    }
    while (i < n) out2.push(['-', A[i++]]);
    while (j < m) out2.push(['+', B[j++]]);
    return out2;
  }
  function renderHist() {
    const ul = $('histList'); ul.textContent = '';
    if (!progHist.length) { ul.appendChild(mk('li', 'sub', 'Aucun programme chargé pour l\'instant.')); return; }
    progHist.forEach((h, k) => {
      const li = mk('li'), first = (h.t.split('\n').find((l) => l.trim()) || '').trim().slice(0, 60);
      const head = mk('div', 'histhead');
      head.append(mk('b', null, fmtDate(h.d) + (k === 0 ? ' · en cours' : '')), mk('span', 'sub mono', first));
      const acts = mk('div', 'row');
      const see = mk('button', null, 'Différences avec le programme affiché');
      const box = mk('pre', 'diff mono'); box.hidden = true;
      see.addEventListener('click', () => {
        if (!box.hidden) { box.hidden = true; return; }
        box.textContent = ''; let changed = 0;
        lineDiff(h.t, src.value).forEach(([s, l]) => { if (s !== ' ') changed++; const sp = mk('span', s === '+' ? 'add' : s === '-' ? 'del' : null, s + ' ' + l + '\n'); box.appendChild(sp); });
        if (!changed) box.textContent = 'Identique au programme affiché.';
        box.hidden = false;
      });
      acts.appendChild(see);
      if (k > 0) {
        const back = mk('button', null, 'Revenir à cette version');
        twoStep(back, 'Revenir à cette version', 'Confirmer : remplacer le programme', () => { src.value = h.t; compile(true); $('loadMsg').scrollIntoView({ block: 'center' }); });
        acts.appendChild(back);
      }
      li.append(head, acts, box); ul.appendChild(li);
    });
  }
  $('histBtn').addEventListener('click', () => { const b = $('histBox'); b.hidden = !b.hidden; $('histBtn').setAttribute('aria-expanded', String(!b.hidden)); if (!b.hidden) renderHist(); });

  // ---------- Rangement du panneau de droite ----------
  // Les cadres (Modèles, Mes créations, Automate simulé, Programme et onglets) se replient sur leur nom
  // et se rangent dans l'ordre voulu ; les boutons d'onglets aussi. Tout est gardé dans ce navigateur.
  const K_BLK = 'learnio.panneau.ordre.v2', K_BLK1 = 'learnio.panneau.ordre', K_FOLD = 'learnio.panneau.replies', K_TABORD = 'learnio.onglets.ordre', K_TABLINE = 'learnio.onglets.ligne';
  // Ordre de départ : RUN et STOP d'abord (juste sous le pupitre sur un téléphone), puis les modèles, le programme, les créations
  const BLK_IDS = ['plc', 'mod', 'prog', 'crea'];
  const readList = (k, allowed) => { try { const a2 = JSON.parse(store.get(k) || '[]'); return Array.isArray(a2) ? a2.filter((x, i) => allowed.indexOf(x) >= 0 && a2.indexOf(x) === i) : []; } catch (e) { return []; } };
  let blkOrder = readList(K_BLK, BLK_IDS);
  // Un ordre choisi avant la 0.23.2 est gardé ; l'ancien ordre de départ (Modèles, Mes créations, Automate, Programme) laisse place au nouveau
  if (!blkOrder.length) { const old = readList(K_BLK1, BLK_IDS); if (old.length && old.join() !== 'mod,crea,plc,prog') blkOrder = old; }
  BLK_IDS.forEach((id) => { if (blkOrder.indexOf(id) < 0) blkOrder.push(id); });
  let blkFold = readList(K_FOLD, BLK_IDS);
  // Glisser à la souris : appuyer, déplacer de quelques pixels, lâcher sur un autre élément du même groupe.
  // Le clic qui suit un glissement est ignoré (le bouton n'est pas « cliqué » par erreur).
  function mouseSort(el, pick, onDrop) {
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY; let moving = false, over = null;
      const mv = (ev) => {
        if (!moving && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) { moving = true; el.classList.add('dragging'); document.body.style.cursor = 'grabbing'; }
        if (!moving) return;
        const t = pick(document.elementFromPoint(ev.clientX, ev.clientY));
        if (over && over !== t) over.classList.remove('over');
        over = t && t !== el ? t : null; if (over) over.classList.add('over');
      };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        el.classList.remove('dragging'); document.body.style.cursor = '';
        if (over) over.classList.remove('over');
        if (!moving) return;
        const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        document.addEventListener('click', eat, true); setTimeout(() => document.removeEventListener('click', eat, true), 0);
        if (over) onDrop(over);
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
  }
  const blkEl = (id) => document.querySelector('.right [data-blk="' + id + '"]');
  document.querySelectorAll('.right > [id^="tab-"]').forEach((c) => c.classList.add('inprog'));
  $('fsDeskSlot').style.order = '-100';
  function applyBlocks() {
    blkOrder.forEach((id, k) => {
      const el = blkEl(id); if (!el) return;
      el.style.order = String(k * 10);
      if (id === 'prog') document.querySelectorAll('.right > .inprog').forEach((x) => { x.style.order = String(k * 10); });
      const folded = !DET && blkFold.indexOf(id) >= 0;
      if (id === 'prog') document.body.classList.toggle('blkfold-prog', folded); else el.classList.toggle('folded', folded);
      if (id === 'prog') el.classList.toggle('folded', folded);
      const f = el.querySelector('.blkfold'); if (f) f.setAttribute('aria-expanded', String(!folded));
      const up = el.querySelector('.mv.up'), dn = el.querySelector('.mv.dn');
      if (up) up.disabled = k === 0; if (dn) dn.disabled = k === blkOrder.length - 1;
    });
  }
  const saveBlocks = () => { store.set(K_BLK, JSON.stringify(blkOrder)); store.set(K_FOLD, JSON.stringify(blkFold)); applyBlocks(); };
  BLK_IDS.forEach((id) => {
    const el = blkEl(id); if (!el) return;
    const h2 = el.querySelector(':scope > h2'), title = h2 ? h2.textContent : id;
    const head = mk('div', 'blkhead'), fold = mk('button', 'blkfold'), arr = mk('span', 'arr', '▾');
    fold.setAttribute('aria-label', 'Replier ou déplier ' + title);
    if (h2) { fold.append(arr, h2); } else fold.append(arr, mk('h2', null, title));
    const up = mk('button', 'mv up', '↑'), dn = mk('button', 'mv dn', '↓');
    up.setAttribute('aria-label', 'Monter ' + title); dn.setAttribute('aria-label', 'Descendre ' + title);
    head.append(fold, up, dn);
    el.insertBefore(head, el.firstChild);
    fold.addEventListener('click', () => { const k = blkFold.indexOf(id); if (k >= 0) blkFold.splice(k, 1); else blkFold.push(id); saveBlocks(); });
    const move = (d) => { const k = blkOrder.indexOf(id), j = k + d; if (j < 0 || j >= blkOrder.length) return; blkOrder.splice(j, 0, blkOrder.splice(k, 1)[0]); saveBlocks(); };
    up.addEventListener('click', () => move(-1)); dn.addEventListener('click', () => move(1));
    // À la souris : glisser le titre d'un cadre sur un autre pour le placer avant lui
    mouseSort(head, (t) => (t ? t.closest('.right .blkhead') : null), (tgt) => {
      const to = tgt.parentNode.dataset.blk || (tgt.closest('[data-blk]') || {}).dataset.blk;
      if (!to || to === id) return;
      blkOrder.splice(blkOrder.indexOf(id), 1); blkOrder.splice(blkOrder.indexOf(to), 0, id); saveBlocks();
    });
  });
  applyBlocks();

  // Boutons d'onglets : ordre, une seule ligne, et mode « Ranger » (◀ ▶ sur chaque bouton, pratique au doigt)
  const tabBar = document.querySelector('.tabs');
  const tabBtn = (t) => tabBar.querySelector('button[data-tab="' + t + '"]');
  let tabOrder = readList(K_TABORD, TABS); TABS.forEach((t) => { if (tabOrder.indexOf(t) < 0) tabOrder.push(t); });
  function applyTabs() {
    tabOrder.forEach((t) => { const b = tabBtn(t); if (b) tabBar.appendChild(b); });
    const line = store.get(K_TABLINE) === '1';
    tabBar.classList.toggle('line', line);
    $('tabGrid').setAttribute('aria-pressed', String(!line)); $('tabLine').setAttribute('aria-pressed', String(line));
  }
  const saveTabs = () => { store.set(K_TABORD, JSON.stringify(tabOrder)); applyTabs(); };
  TABS.forEach((t) => {
    const b = tabBtn(t); if (!b) return;
    const name = b.textContent;
    const l = mk('span', 'tmv', '◀'), r = mk('span', 'tmv', '▶');
    l.setAttribute('aria-hidden', 'true'); r.setAttribute('aria-hidden', 'true');
    b.insertBefore(l, b.firstChild); b.appendChild(r);
    const move = (d, e) => { e.stopPropagation(); e.preventDefault(); const k = tabOrder.indexOf(t), j = k + d; if (j < 0 || j >= tabOrder.length) return; tabOrder.splice(j, 0, tabOrder.splice(k, 1)[0]); saveTabs(); };
    l.addEventListener('click', (e) => move(-1, e)); r.addEventListener('click', (e) => move(1, e));
    b.title = name;
    mouseSort(b, (x) => (x ? x.closest('.tabs button') : null), (tgt) => {
      const to = tgt.dataset.tab; if (!to || to === t) return;
      tabOrder.splice(tabOrder.indexOf(t), 1); tabOrder.splice(tabOrder.indexOf(to), 0, t); saveTabs();
    });
  });
  $('tabGrid').addEventListener('click', () => { store.set(K_TABLINE, '0'); applyTabs(); });
  $('tabLine').addEventListener('click', () => { store.set(K_TABLINE, '1'); applyTabs(); });
  $('tabSort').addEventListener('click', () => { const on = !tabBar.classList.contains('sorting'); tabBar.classList.toggle('sorting', on); $('tabSort').setAttribute('aria-pressed', String(on)); $('tabSort').textContent = on ? 'Terminé' : 'Ranger'; });
  applyTabs();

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
  // ---------- Atelier : blocs de données (DB) et types de données (structures) ----------
  // Dans le texte du programme, comme dans une source TIA :
  //   TYPE MOTEUR / STRUCT ... END_STRUCT; / END_TYPE          DATA_BLOCK DB_LIGNE / VAR ... END_VAR / BEGIN / END_DATA_BLOCK
  // Dans le projet : proj.types et proj.dbs = [{ name, f: [{ n, t, v (valeur de départ), c }], of (FB ou type), raw }].
  // Ce que le tableau ne sait pas montrer (structure écrite sur place, valeurs après BEGIN...) garde son texte (raw), sans perte.
  const AT_DATA_MAX = 120;
  // « TYPE » et « DATA_BLOCK » n'ouvrent une définition que suivis d'un nom : ce ne sont pas des mots réservés (même règle que le cœur).
  function atIsDef(W, i, text) {
    const t = W[i], nx = W[i + 1];
    return (t.w === 'TYPE' || t.w === 'DATA_BLOCK') && !!nx && /^[\s"]*$/.test(text.slice(t.e, nx.s)) && !AT_KW.has(nx.w);
  }
  // Valeur de départ écrite pour ce type : texte normalisé, '' (aucune) ou null (ne convient pas).
  function atLit(t, raw) {
    const v = String(raw == null ? '' : raw).trim().toUpperCase().replace(/\s+/g, '');
    if (!v) return '';
    if (t === 'BOOL') return v === 'TRUE' || v === '1' ? 'TRUE' : v === 'FALSE' || v === '0' ? 'FALSE' : null;
    const num = /^-?[0-9]{1,10}$/.test(v) ? parseInt(v, 10) : /^16#[0-9A-F]{1,8}$/.test(v) ? parseInt(v.slice(3), 16) : /^2#[01]{1,31}$/.test(v) ? parseInt(v.slice(2), 2) : null;
    if (t === 'INT') return num != null && num >= -32768 && num <= 32767 ? v : null;
    if (t === 'DINT') return num != null && Math.abs(num) <= 2147483647 ? v : null;
    if (t === 'TIME') return atDurMs(v) != null || (num != null && num >= 0 && num <= 3600000) ? v : null;
    return null;
  }
  // Champs d'une structure écrite en lignes « a, b : TYPE := valeur; // commentaire ». null : il y a autre chose.
  function atFieldLines(text) {
    const f = [];
    for (const ln of text.replace(/\{[^}]*\}/g, ' ').split('\n')) {
      const k = ln.indexOf('//'), c = k >= 0 ? atTxt(ln.slice(k + 2), 80) : '', code = (k >= 0 ? ln.slice(0, k) : ln).trim();
      if (!code) { if (c) return null; continue; }
      const m = /^([A-Za-z_"][A-Za-z0-9_",\s]*?)\s*:\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s*(?::=\s*([^;]+?)\s*)?;$/.exec(code);
      if (!m) return null;
      const t = m[2].toUpperCase(), v = atLit(t, m[3]);
      if (t === 'STRUCT' || v == null) return null;
      for (const nm of m[1].split(',')) {
        const n = nm.replace(/["\s]/g, '').toUpperCase();
        if (!/^[A-Z_][A-Z0-9_]*$/.test(n) || AT_KW.has(n)) return null;
        f.push({ n, t, v, c });
      }
    }
    return f.length ? f : null;
  }
  // Champs d'une définition gardée en texte : seulement pour connaître leurs noms et leurs types (listes de choix, conversion en schéma).
  // Une structure écrite sur place donne un champ { n, t: 'STRUCT', f }.
  function atRawFields(raw) {
    const T = raw.replace(/\(\*[\s\S]*?\*\)|\/\/[^\n]*|\{[^}]*\}/g, ' ').toUpperCase().match(/[A-Z_][A-Z0-9_]*|[^\sA-Z_]/g) || [];
    let i = T.findIndex((x, k) => k > 1 && (x === 'VAR' || x === 'STRUCT'));
    if (i < 0) return [];
    const list = (deep) => { // après VAR ou STRUCT, jusqu'à END_VAR ou END_STRUCT
      const f = [];
      while (i < T.length && !/^(END_VAR|END_STRUCT|BEGIN|END_TYPE|END_DATA_BLOCK)$/.test(T[i]) && f.length < 4000) {
        const names = [];
        while (i < T.length && T[i] !== ':' && T[i] !== ';' && !/^END_/.test(T[i])) { if (/^[A-Z_]/.test(T[i])) names.push(T[i]); i++; }
        if (T[i] !== ':') { if (T[i] === ';') i++; continue; }
        i++; while (T[i] === '"') i++;
        const t = T[i++] || ''; let sub = null;
        if (t === 'STRUCT') { if (deep > 8) return f; sub = list(deep + 1); if (T[i] === 'END_STRUCT') i++; }
        while (i < T.length && T[i] !== ';' && !/^END_/.test(T[i])) i++;
        if (T[i] === ';') i++;
        names.forEach((n) => f.push(sub ? { n, t, v: '', c: '', f: sub } : { n, t, v: '', c: '' }));
      }
      return f;
    };
    i++; return list(0);
  }
  // Une définition, de son mot-clé à son END_... : { kind: 'types' | 'dbs', d }
  function atDataParse(W, i, e, text) {
    const type = W[i].w === 'TYPE', d = { name: W[i + 1].w, f: [], of: '', raw: '' };
    const all = text.slice(W[i].s, W[e].e), keep = () => { d.raw = all; d.f = atRawFields(all); d.of = ''; return { kind: type ? 'types' : 'dbs', d }; };
    if (/\(\*/.test(all)) return keep();
    const inner = W.slice(i + 2, e), find = (w) => inner.find((x) => x.w === w);
    const beg = find('BEGIN'), tail = beg ? text.slice(beg.e, W[e].s) : '';
    if (tail.trim()) return keep();
    const open = type ? find('STRUCT') : find('VAR') || find('STRUCT');
    const head = text.slice(W[i + 1].e, open ? open.s : beg ? beg.s : W[e].s).replace(/^"/, '').replace(/\{[^}]*\}/g, ' ').replace(/\bVERSION\s*:\s*[0-9.]+/gi, ' ').replace(/\bNON_RETAIN\b/gi, ' ').trim();
    if (!open) {
      const m = /^"?([A-Za-z_][A-Za-z0-9_]*)"?\s*;?$/.exec(head);
      if (type || !m) return keep();
      d.of = m[1].toUpperCase(); return { kind: 'dbs', d };
    }
    const close = [...inner].reverse().find((x) => x.w === (open.w === 'VAR' ? 'END_VAR' : 'END_STRUCT'));
    if (!close || (head && head !== ':') || !/^\s*;?\s*$/.test(text.slice(close.e, beg ? beg.s : W[e].s))) return keep();
    const f = atFieldLines(text.slice(open.e, close.s));
    if (!f) return keep();
    d.f = f; return { kind: type ? 'types' : 'dbs', d };
  }
  // Écrit les types puis les blocs de données ; map : où chacun se trouve dans le texte
  function atDataBuild(proj, L, map) {
    const line = (d) => '  ' + d.n + ' : ' + d.t + (d.v ? ' := ' + d.v : '') + ';' + (d.c ? ' // ' + d.c : '');
    map.data = [];
    [['types', 'TYPE'], ['dbs', 'DATA_BLOCK']].forEach(([kind, kw]) => proj[kind].forEach((d, i) => {
      if (L.length) L.push('');
      const l0 = L.length + 1;
      if (d.raw) d.raw.split('\n').forEach((l) => L.push(l));
      else if (d.of) L.push(kw + ' ' + d.name + ' ' + d.of, 'BEGIN', 'END_DATA_BLOCK');
      else {
        L.push(kw + ' ' + d.name, kind === 'types' ? 'STRUCT' : 'VAR');
        d.f.forEach((x) => L.push(line(x)));
        if (kind === 'types') L.push('END_STRUCT;', 'END_TYPE'); else L.push('END_VAR', 'BEGIN', 'END_DATA_BLOCK');
      }
      map.data.push({ kind, i, l0, l1: L.length });
    }));
  }
  // Champs d'un type, à plat : [[« M.VITESSE », 'INT', champ]] ; deep : profondeur déjà descendue.
  // Des types qui s'emboîtent se multiplient vite (40 champs sur 8 niveaux...) : la visite s'arrête à 4000 champs, comme
  // le cœur à 4000 variables, et à 12000 pas. Le cœur, lui, refuse un tel programme et le dit.
  function atFlat(proj, f, pre, deep) {
    const out3 = []; let steps = 0;
    const go = (list, p, k) => { for (const d of list) {
      if (out3.length >= 4000 || ++steps > 12000) return;
      const n = p + d.n, ty = proj.types.find((x) => x.name === d.t), sub = d.f || (ty && ty.f);
      if (sub && k < 8) go(sub, n + '.', k + 1); else out3.push([n, d.t, d]);
    } };
    go(f, pre, deep); return out3;
  }
  // Toutes les données structurées que le programme peut nommer : blocs de données et variables d'un type structuré
  function atPaths(proj) {
    const of = (t, pre) => { const ty = proj.types.find((x) => x.name === t); if (ty) return atFlat(proj, ty.f, pre, 1); const fb = proj.blocks.find((b) => b.kind === 'FB' && b.name === t); return fb ? atFlat(proj, fb.iface.filter((v) => v.s === 'OUT' || v.s === 'IN'), pre, 1) : []; };
    return proj.dbs.reduce((a, d) => a.concat(d.of ? of(d.of, d.name + '.') : atFlat(proj, d.f, d.name + '.', 0)), [])
      .concat(proj.tags.reduce((a, g) => a.concat(proj.types.some((x) => x.name === g.t) ? of(g.t, g.n + '.') : []), []));
  }
  // Champs des paramètres et variables structurés du bloc ouvert : #M.VITESSE
  const atLocalPaths = (proj, b) => (b ? b.iface : []).reduce((a, v) => { const ty = proj.types.find((x) => x.name === v.t); return ty ? a.concat(atFlat(proj, ty.f, v.n + '.', 1).map((x) => [x[0], x[1], v])) : a; }, []);
  // Types connus d'un bloc, pour convertir son SCL en schéma : nom complet → type
  function atTypesFor(proj, b) {
    const types = {};
    IO.forEach((d) => { types[d.name] = d.int ? 'INT' : 'BOOL'; });
    proj.tags.forEach((d) => { types[d.n] = d.t; });
    proj.dbs.forEach((d) => { if (d.of) types[d.name] = d.of; });
    atPaths(proj).forEach(([n, t]) => { types[n] = t; });
    atLocalPaths(proj, b).forEach(([n, t]) => { types[n] = t; });
    b.iface.forEach((d) => { types[d.n] = d.t; });
    return types;
  }
  // ---------- Renommer un champ : partout où il est écrit ----------
  // Chaque [chemin, nouveau dernier nom], par exemple ['DB_LIGNE.VIT', 'VITESSE'] ; b : seulement dans ce bloc
  function atRenamePaths(proj, pairs, only) {
    const R = pairs.map(([a, nn]) => { const s = a.split('.'), last = s.pop(); return [new RegExp('(^|[^A-Za-z0-9_.])([#"]?' + s[0] + '"?\\.' + s.slice(1).map((x) => x + '\\.').join('') + ')' + last + '(?![A-Za-z0-9_])', 'gi'), nn]; });
    const rn = (t) => R.reduce((x, [re, nn]) => String(x).replace(re, (m, p1, p2) => p1 + p2 + nn), t);
    const walk = (list) => list.forEach((e) => { if (e.k === 'par') e.br.forEach(walk); else ['v', 'a', 'b'].forEach((k) => { if (e[k]) e[k] = rn(e[k]); }); });
    // valeurs de départ écrites après BEGIN dans un bloc de données gardé en texte : chemins depuis le bloc
    if (!only) proj.dbs.forEach((d) => { const p = pairs.filter(([a]) => d.raw && a.indexOf(d.name + '.') === 0), k = d.raw.search(/\bBEGIN\b/i); if (!p.length || k < 0) return; d.raw = d.raw.slice(0, k) + p.reduce((t, [a, nn]) => { const s = a.split('.').slice(1), last = s.pop(); return s.length ? t.replace(new RegExp('(^|[^A-Za-z0-9_.])(' + s.join('\\.') + '\\.)' + last + '(?![A-Za-z0-9_])', 'gi'), (m, p1, p2) => p1 + p2 + nn) : t; }, d.raw.slice(k)); });
    proj.blocks.forEach((b) => {
      if (only && b !== only) return;
      if (b.lang === 'SCL') b.body = rn(b.body || '');
      b.nets.forEach((nt) => { walk(nt.s); nt.o.forEach((o) => { ['v', 'i', 'q'].forEach((k) => { if (o[k]) o[k] = rn(o[k]); }); Object.keys(o.p || {}).forEach((k) => { o.p[k] = rn(o.p[k]); }); }); });
    });
  }
  // Où se trouve une structure de ce type ? Chemins globaux, et variables locales de chaque bloc
  function atWhereType(proj, name) {
    const glob = []; let steps = 0; // même garde que atFlat
    const dig = (f, pre, deep) => f.forEach((d) => { if (++steps > 20000) return; const ty = d.f ? d : proj.types.find((x) => x.name === d.t); if (!ty || deep > 8) return; if (!d.f && d.t === name) glob.push(pre + d.n); dig(ty.f, pre + d.n + '.', deep + 1); });
    proj.dbs.forEach((d) => { if (d.of === name) glob.push(d.name); if (d.of) dig([{ n: d.name, t: d.of }], '', 0); else dig(d.f, d.name + '.', 0); });
    dig(proj.tags, '', 0);
    const loc = proj.blocks.map((b) => { const l = [], keep = glob.length; dig(b.iface, '', 0); l.push(...glob.splice(keep)); return [b, l]; });
    // données d'une instance de FB lues de l'extérieur : INST.X.CHAMP
    proj.tags.concat(proj.dbs.filter((d) => d.of).map((d) => ({ n: d.name, t: d.of }))).forEach((g) => { const k = loc.find(([b]) => b.kind === 'FB' && b.name === g.t); if (k) k[1].forEach((p) => glob.push(g.n + '.' + p)); });
    return { glob: [...new Set(glob)], loc };
  }
  // L'écran opérateur suit les noms changés ici, au moment du chargement (hmiNote, atHmiFollow)
  function atDataRename(kind, d, x, v) {
    const old = x.n; atSnap(); x.n = v;
    if (kind === 'dbs') { const p = d.name + '.' + old; atRenamePaths(atProj, [[p, v]]); hmiNote([[p, d.name + '.' + v]]); }
    else {
      const w = atWhereType(atProj, d.name);
      if (w.glob.length) { atRenamePaths(atProj, w.glob.map((p) => [p + '.' + old, v])); hmiNote(w.glob.map((p) => [p + '.' + old, p + '.' + v])); }
      w.loc.forEach(([b, l]) => { if (l.length) atRenamePaths(atProj, l.map((p) => [p + '.' + old, v]), b); });
    }
    atCommit(); atRender(true);
  }

  // ---------- Les vues « bloc de données » et « type de données » ----------
  let atData = 0; // numéro du DB ou du type ouvert (atView : 'dbs' ou 'types')
  const atDataTaken = (v, self) => IO.some((d) => d.name === v) || atProj.tags.some((d) => d.n === v) || atProj.blocks.some((b) => b.name === v) || atProj.types.concat(atProj.dbs).some((d) => d !== self && d.name === v);
  function atDataTree(T) {
    const list = (kind, title, ico, addTxt) => {
      T.appendChild(mk('div', 'at-th', title));
      atProj[kind].forEach((d, k) => {
        const it = mk('button', 'tb' + (k % 2 ? ' alt' : '') + (atView === kind && k === atData ? ' cur' : '')); it.dataset.d = kind + ':' + k;
        it.appendChild(mk('span', 'ico ' + (kind === 'dbs' ? 'db' : 'udt'), ico)); it.appendChild(mk('span', 'nm', d.name + (kind === 'dbs' ? ' [DB' + (k + 1) + ']' : '')));
        if (d.of || d.raw) it.appendChild(mk('span', 'sub', d.of || 'texte')); else it.title = d.f.map((x) => x.n).join(', ').slice(0, 200);
        it.addEventListener('click', () => { atView = kind; atData = k; atSel = null; atRender(true); }); T.appendChild(it);
      });
      const add = mk('button', 'tb add', addTxt); add.dataset.add = kind;
      add.addEventListener('click', () => {
        if (atProj[kind].length >= AT_DATA_MAX) { atInfo('Pas plus de ' + AT_DATA_MAX + ' dans un programme.', 'err'); return; }
        atSnap(); const pre = kind === 'dbs' ? 'DB_' : 'TYPE_'; let n = 1; while (atDataTaken(pre + n)) n++;
        atProj[kind].push({ name: pre + n, f: [{ n: 'CHAMP1', t: 'BOOL', v: '', c: '' }], of: '', raw: '' });
        atView = kind; atData = atProj[kind].length - 1; atCommit(); atRender(true);
      });
      T.appendChild(add);
    };
    list('dbs', 'Blocs de données', 'DB', '＋ Ajouter un bloc de données');
    list('types', 'Types de données', '{ }', '＋ Ajouter un type de données');
  }
  // Réglage de la valeur de départ d'une donnée x : { t, v } ; un BOOL change d'un toucher, un nombre ou une durée se tape
  function atStartEd(x) {
    const simple = AT_SIMPLE.indexOf(x.t) >= 0; let vi;
    if (x.t === 'BOOL') { const on = atLit('BOOL', x.v) === 'TRUE'; vi = mk('button', 'mono at-bool', on ? 'TRUE' : 'FALSE'); vi.setAttribute('aria-label', 'Valeur de départ de ' + x.n + ' : ' + vi.textContent + ', toucher pour changer'); vi.title = 'Valeur de départ'; vi.addEventListener('click', () => { atSnap(); x.v = on ? '' : 'TRUE'; atCommit(); atRender(true); }); }
    else {
      vi = mk('input', 'mono'); vi.value = x.v || ''; vi.maxLength = 20; vi.disabled = !simple && !x.v; vi.placeholder = simple ? (x.t === 'TIME' ? 'T#0MS' : '0') : '—'; vi.title = 'Valeur de départ'; vi.setAttribute('aria-label', 'Valeur de départ de ' + x.n);
      vi.addEventListener('change', () => { const v = atLit(x.t, vi.value); if (v == null) { atInfo('« ' + vi.value + ' » ne convient pas à un ' + x.t + (x.t === 'TIME' ? ' : écrivez une durée, exemple T#2S.' : x.t === 'INT' ? ' : un nombre de -32768 à 32767 (plus grand : prenez un DINT).' : ' : un nombre entier.'), 'err'); vi.value = x.v || ''; return; } if (v === (x.v || '')) return; atSnap(); x.v = v; atCommit(); atRender(true); });
    }
    const dv = mk('label', 'at-dv'); dv.append(mk('span', 'sub', 'Départ'), vi); return dv; // le mot ne s'affiche que sur téléphone, où il n'y a pas d'en-têtes
  }
  let atDataCells = []; // cellules « valeur actuelle » : [élément, nom complet]
  function atDataRender(H, B) {
    const kind = atView, d = atProj[kind][atData], db = kind === 'dbs'; atDataCells = [];
    const row = mk('div', 'at-bhead');
    row.appendChild(mk('h2', null, d.name + (db ? ' [DB' + (atData + 1) + ']' : '')));
    row.appendChild(mk('span', 'sub', db ? (d.of ? 'Bloc de données de type ' + d.of + '.' : 'Bloc de données : des valeurs rangées ensemble, que tous les blocs lisent et écrivent. On écrit ' + d.name + '.' + (d.f[0] ? d.f[0].n : 'CHAMP') + '.')
      : 'Type de données : un modèle de structure, que l\'on donne comme type à une variable ou à un champ (un moteur, un vérin...).'));
    const tools = mk('div', 'row'), nm = mk('input', 'mono'); nm.value = d.name; nm.maxLength = 24; nm.setAttribute('aria-label', db ? 'Nom du bloc de données' : 'Nom du type');
    nm.disabled = !!d.raw;
    nm.addEventListener('change', () => { const v = nm.value.trim().toUpperCase(), old = d.name; if (v === old) return; if (!atOkName(v) || atDataTaken(v, d)) { atInfo('« ' + v + ' » : nom invalide ou déjà pris (lettres, chiffres et _, 24 caractères au plus).', 'err'); nm.value = old; return; } const k = atData, vw = atView; if (!atRenameAll([[old, v]])) { nm.value = old; return; } atView = vw; atData = k; atRender(true); });
    const ln = mk('label', 'atf'); ln.append(mk('span', 'sub', 'Nom'), nm); tools.appendChild(ln);
    const del = mk('button', 'danger', 'Supprimer');
    twoStep(del, 'Supprimer', 'Confirmer la suppression', () => { atSnap(); atProj[kind].splice(atData, 1); atView = 'block'; atCommit(); atInfo(d.name + ' supprimé : les endroits du programme qui s\'en servent sont signalés en erreur.', 'sub'); atRender(true); });
    tools.appendChild(del); row.appendChild(tools);
    const eb = mk('div', 'at-errbar'); eb.id = 'atErrBar'; eb.setAttribute('role', 'status'); eb.addEventListener('click', () => { if (atErr && atErr.where) atGo(atErr.where); }); row.appendChild(eb);
    H.appendChild(row);
    if (d.raw) {
      B.appendChild(mk('p', 'sub', 'Cette définition contient une écriture que le tableau ne montre pas (structure écrite sur place, valeurs après BEGIN, commentaire seul...). Elle se modifie ici en texte.'));
      const ta = mk('textarea', 'mono at-raw'); ta.value = d.raw; ta.rows = Math.min(24, d.raw.split('\n').length + 1); ta.spellcheck = false; ta.setAttribute('aria-label', 'Texte de ' + d.name);
      ta.addEventListener('change', () => {
        const W = atWords(ta.value), end = kind === 'types' ? 'END_TYPE' : 'END_DATA_BLOCK', e = W.findIndex((x) => x.w === end);
        if (!W.length || !atIsDef(W, 0, ta.value) || (W[0].w === 'TYPE') !== (kind === 'types') || e !== W.length - 1) { atInfo('Le texte doit commencer par ' + (kind === 'types' ? 'TYPE' : 'DATA_BLOCK') + ' et finir par ' + end + '.', 'err'); return; }
        atSnap(); atProj[kind][atData] = atDataParse(W, 0, e, ta.value).d; atCommit(); atRender(true);
      });
      B.appendChild(ta); return;
    }
    const tbl = mk('div', 'at-table'), hd = mk('div', 'at-sec'); hd.appendChild(mk('strong', null, d.of ? 'Contenu' : 'Champs'));
    if (!d.of) {
      const add = mk('button', 'mini', '＋'); add.title = 'Ajouter un champ'; add.setAttribute('aria-label', 'Ajouter un champ');
      add.addEventListener('click', () => { atSnap(); let k = d.f.length + 1; while (d.f.some((x) => x.n === 'CHAMP' + k)) k++; const last = d.f[d.f.length - 1]; d.f.push({ n: 'CHAMP' + k, t: last ? last.t : 'BOOL', v: '', c: '' }); atCommit(); atRender(true); });
      hd.appendChild(add);
    }
    tbl.appendChild(hd);
    const cols = mk('div', 'at-row dat at-cols'); ['Nom', 'Type', 'Valeur de départ', db ? 'Valeur actuelle' : '', 'Commentaire', ''].forEach((t) => cols.appendChild(mk('span', 'sub', t))); tbl.appendChild(cols);
    const now = (path) => { const s = mk('span', 'mono at-now', ''); if (db) atDataCells.push([s, path]); return s; };
    let z = 0; const zebra = () => (z++ % 2 ? ' alt' : '');
    let rows = 0;
    const inner = (list, pre, deep) => list.forEach((x) => { // champs d'une structure : on les lit ici, ils se modifient dans leur type
      if (++rows > 300) { if (rows === 301) tbl.appendChild(mk('p', 'sub', 'La suite n\'est pas affichée (plus de 300 champs).')); return; }
      const r = mk('div', 'at-row dat ro' + zebra()), ty = x.f ? x : atProj.types.find((q) => q.name === x.t), n = mk('span', 'mono', x.n); n.style.paddingLeft = (12 * deep) + 'px';
      r.append(n, mk('span', 'sub', x.t), mk('span', 'mono sub', ty ? '' : x.v || (x.t === 'BOOL' ? 'FALSE' : AT_SIMPLE.indexOf(x.t) >= 0 ? '0' : '')), ty ? mk('span') : now(pre + x.n), mk('span', 'sub', x.c || ''), mk('span')); tbl.appendChild(r);
      if (ty && deep < 6) inner(ty.f, pre + x.n + '.', deep + 1);
    });
    if (d.of) { const ty = atProj.types.find((q) => q.name === d.of), fb = atProj.blocks.find((b) => b.kind === 'FB' && b.name === d.of); inner(ty ? ty.f : fb ? fb.iface.filter((v) => v.s !== 'TEMP' && v.s !== 'INOUT') : [], d.name + '.', 0); }
    const names = atProj.types.map((x) => x.name).filter((n) => db || n !== d.name);
    d.f.forEach((x, j) => {
      const r = mk('div', 'at-row dat' + zebra());
      const ni = mk('input', 'mono'); ni.value = x.n; ni.maxLength = 24; ni.setAttribute('aria-label', 'Nom du champ');
      ni.addEventListener('change', () => { const v = ni.value.trim().toUpperCase(); if (v === x.n) return; if (!atOkName(v) || d.f.some((q) => q.n === v)) { atInfo('« ' + v + ' » : nom invalide ou déjà pris dans ' + d.name + '.', 'err'); ni.value = x.n; return; } atDataRename(kind, d, x, v); });
      const ty = mk('select'); ty.setAttribute('aria-label', 'Type de ' + x.n);
      AT_BASE.concat(names).forEach((t) => { const o = mk('option', null, t); o.value = t; ty.appendChild(o); });
      if (![...ty.options].some((o) => o.value === x.t)) { const o = mk('option', null, x.t); o.value = x.t; ty.appendChild(o); }
      ty.value = x.t; ty.addEventListener('change', () => { atSnap(); x.t = ty.value; if (!atLit(x.t, x.v)) x.v = ''; atCommit(); atRender(true); });
      const vi = atStartEd(x);
      const cm = mk('input'); cm.value = x.c || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire de ' + x.n);
      cm.addEventListener('change', () => { atSnap(); x.c = atTxt(cm.value, 80).replace(/@/g, ''); atCommit(); });
      const rm = mk('button', 'mini danger', '✕'); rm.title = 'Supprimer ' + x.n; rm.setAttribute('aria-label', 'Supprimer ' + x.n); rm.disabled = d.f.length < 2;
      rm.addEventListener('click', () => { atSnap(); d.f.splice(j, 1); atCommit(); atRender(true); });
      const sub = atProj.types.find((q) => q.name === x.t);
      r.append(ni, ty, vi, sub || !db ? mk('span') : now(d.name + '.' + x.n), cm, rm); tbl.appendChild(r);
      if (sub) inner(sub.f, d.name + '.' + x.n + '.', 1);
    });
    B.appendChild(tbl); atDataLive();
  }
  // Valeurs en direct du programme chargé (rien si le DB n'est pas encore chargé)
  function atDataLive() {
    if (!atOpen || atView !== 'dbs' || !atDataCells.length) return;
    const V = watchValues(state());
    atDataCells.forEach(([el, n]) => { const x = V[n], t = !x ? '—' : x.b ? (x.v ? 'TRUE' : 'FALSE') : String(x.v); if (el.textContent !== t) el.textContent = t; el.classList.toggle('on', !!(x && x.b && x.v)); });
  }
  // ---------- Atelier de programmation (façon TIA Portal) : le projet ----------
  // Le programme reste UN texte source (comme une « source externe » TIA) : table des variables API (VAR globales),
  // blocs FUNCTION (FC), FUNCTION_BLOCK (FB) et ORGANIZATION_BLOCK (OB, le programme cyclique « Main »).
  // L'atelier découpe ce texte en blocs pour l'afficher, puis le réécrit à chaque modification.
  // Un bloc LAD ou FBD garde ses réseaux dans une ligne « // @reseaux {...} » au début de son corps ; le SCL qui suit
  // est produit à partir des réseaux. Tout ce qui est relu (texte, réseaux) est revérifié et borné.
  const AT_SECS = [['IN', 'VAR_INPUT', 'Input'], ['OUT', 'VAR_OUTPUT', 'Output'], ['INOUT', 'VAR_IN_OUT', 'InOut'], ['STAT', 'VAR', 'Static'], ['TEMP', 'VAR_TEMP', 'Temp']];
  const AT_BASE = ['BOOL', 'INT', 'DINT', 'TIME', 'TON', 'TOF', 'TP', 'R_TRIG', 'F_TRIG', 'CTU', 'CTD'];
  const AT_SIMPLE = ['BOOL', 'INT', 'DINT', 'TIME'];
  const AT_KW = new Set(['IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'VAR', 'END_VAR', 'TRUE', 'FALSE', 'AND', 'OR', 'XOR', 'NOT', 'MOD', 'BOOL', 'INT', 'TON', 'R_TRIG', 'TOF', 'F_TRIG', 'CTU', 'CTD', 'TP', 'DINT', 'TIME',
    'FUNCTION', 'FUNCTION_BLOCK', 'ORGANIZATION_BLOCK', 'END_FUNCTION', 'END_FUNCTION_BLOCK', 'END_ORGANIZATION_BLOCK', 'VAR_INPUT', 'VAR_OUTPUT', 'VAR_IN_OUT', 'VAR_TEMP', 'BEGIN', 'VOID']);
  const AT_NAME = /^[A-Z_][A-Z0-9_]{0,23}$/;
  const atOkName = (n) => AT_NAME.test(n) && !AT_KW.has(n);
  const atTxt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const AT_END = { FUNCTION: 'END_FUNCTION', FUNCTION_BLOCK: 'END_FUNCTION_BLOCK', ORGANIZATION_BLOCK: 'END_ORGANIZATION_BLOCK' };
  const AT_KIND = { FUNCTION: 'FC', FUNCTION_BLOCK: 'FB', ORGANIZATION_BLOCK: 'OB' };

  // Mots du texte (hors commentaires), avec leur position : de quoi repérer les blocs et les sections.
  function atWords(text) {
    const out2 = []; let i = 0, line = 1; const n = text.length;
    while (i < n) {
      const ch = text[i];
      if (ch === '\n') { line++; i++; continue; }
      if (ch === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      if (ch === '(' && text[i + 1] === '*') { i += 2; while (i < n && !(text[i] === '*' && text[i + 1] === ')')) { if (text[i] === '\n') line++; i++; } i += 2; continue; }
      if (/[A-Za-z_]/.test(ch) && !(i > 0 && /[A-Za-z0-9_#]/.test(text[i - 1]))) {
        const s = i; while (i < n && /[A-Za-z0-9_]/.test(text[i])) i++;
        out2.push({ w: text.slice(s, i).toUpperCase(), s, e: i, line });
        continue;
      }
      i++;
    }
    return out2;
  }
  // Déclarations d'une section : « a, b : TYPE; // commentaire » (plusieurs par ligne possibles).
  function atDecls(text) {
    const res = [];
    text.split('\n').forEach((ln) => {
      const k = ln.indexOf('//'), cmt = k >= 0 ? atTxt(ln.slice(k + 2), 80) : '', code = (k >= 0 ? ln.slice(0, k) : ln).replace(/\(\*[\s\S]*?\*\)/g, ' ');
      code.split(';').forEach((part) => {
        const m = /^\s*([A-Za-z_#"][A-Za-z0-9_",\s#]*?)(?:\s+AT\s+(%[IQMiqm][Ww]?[0-9]{1,5}(?:\.[0-7])?))?\s*:\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s*(?::=\s*([^:=;]{1,40}?)\s*)?$/i.exec(part.replace(/\b(VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|VAR|END_VAR)\b/gi, ' '));
        if (!m) return;
        m[1].split(',').map((x) => x.replace(/["#\s]/g, '').toUpperCase()).filter(Boolean).forEach((nm) => res.push({ n: nm, t: m[3].toUpperCase(), c: cmt, a: m[2] ? m[2].toUpperCase() : '', v: m[4] ? m[4].toUpperCase() : '' }));
      });
    });
    return res;
  }
  const atAuto = (c) => c === '@auto';
  // Texte → projet. Ne lance jamais d'erreur : un texte que l'atelier ne sait pas découper reste un bloc SCL.
  // opt.trust : ne pas comparer le texte de chaque schéma à ce que ce schéma produit (voir atDrift) ; pour un renommage,
  // où le texte vient d'être renommé et les réseaux pas encore.
  function atParse(text, opt) {
    const W = atWords(text), proj = { head: '', tags: [], autoTags: [], types: [], dbs: [], blocks: [] };
    const top = []; let cursor = 0, i = 0, ob = null;
    const pushTop = (a, b) => { if (b > a) top.push(text.slice(a, b)); };
    while (i < W.length) {
      const t = W[i];
      if (atIsDef(W, i, text)) { // type de données ou bloc de données (voir 21-atelier-donnees.js)
        const endW = t.w === 'TYPE' ? 'END_TYPE' : 'END_DATA_BLOCK';
        let e = i + 2; while (e < W.length && W[e].w !== endW) e++;
        if (e >= W.length) break;
        pushTop(cursor, t.s);
        const r = atDataParse(W, i, e, text); proj[r.kind].push(r.d);
        cursor = W[e].e; if (text[cursor] === ';') cursor++;
        i = e + 1; continue;
      }
      if (t.w === 'VAR') {
        let j = i + 1; while (j < W.length && W[j].w !== 'END_VAR' && !AT_END[W[j].w]) j++;
        if (j >= W.length || W[j].w !== 'END_VAR') break;
        pushTop(cursor, t.s);
        atDecls(text.slice(t.e, W[j].s)).forEach((d) => { if (atAuto(d.c)) proj.autoTags.push(d); else proj.tags.push(d); });
        cursor = W[j].e; if (text[cursor] === ';') cursor++;
        i = j + 1; continue;
      }
      if (AT_END[t.w]) {
        const endW = AT_END[t.w];
        let b = i + 1; while (b < W.length && W[b].w !== 'BEGIN' && W[b].w !== endW) b++;
        let e = b + 1; while (e < W.length && W[e].w !== endW) e++;
        if (b >= W.length || W[b].w !== 'BEGIN' || e >= W.length) break;
        pushTop(cursor, t.s);
        const head = text.slice(W[i + 1] ? W[i + 1].s : t.e, W[b].s), name = W[i + 1] ? W[i + 1].w : 'BLOC';
        const blk = { kind: AT_KIND[t.w], name, lang: 'SCL', iface: [], body: '', nets: [], cmt: '' };
        const lm = /\/\/\s*@learnio\s+(LAD|FBD)\b(?:[ \t]+v(\d{1,3}))?/.exec(head); if (lm) blk.lang = lm[1];
        const ver = lm && lm[2] ? parseInt(lm[2], 10) : 1;
        const cm = /\/\/\s*@titre\s+(.*)/.exec(head); if (cm) blk.cmt = atTxt(cm[1], 120);
        // Sections de l'interface, dans l'ordre du texte
        const hw = atWords(head);
        hw.forEach((h, k) => {
          const sec = AT_SECS.find((x) => x[1] === h.w); if (!sec) return;
          const endk = hw.slice(k + 1).find((x) => x.w === 'END_VAR'); if (!endk) return;
          atDecls(head.slice(h.e, endk.s)).forEach((d) => { blk.iface.push({ s: sec[0], n: d.n, t: d.t, v: d.v, c: atAuto(d.c) ? '' : d.c, auto: atAuto(d.c) }); });
        });
        const autoI = blk.iface.filter((v) => v.auto);
        blk.iface = blk.iface.filter((v) => !v.auto);
        let body = text.slice(W[b].e, W[e].s).replace(/^[ \t]*\n/, '').replace(/\s+$/, '');
        if (blk.lang !== 'SCL') {
          const rm = /^[ \t]*\/\/\s*@reseaux\s+(.*)$/m.exec(body);
          let nets = null; try { nets = rm ? atCleanNets(JSON.parse(rm[1])) : null; } catch (x) { nets = null; }
          if (nets) { blk.nets = nets; blk.kept = { body, autoI, ver }; if (blk.lang === 'LAD' && nets.some((nt) => atHasX(nt.s))) blk.lang = 'FBD'; } else blk.lang = 'SCL';
        }
        if (blk.lang === 'SCL') blk.body = body;
        proj.blocks.push(blk); if (blk.kind === 'OB' && !ob) ob = blk;
        cursor = W[e].e; if (text[cursor] === ';') cursor++;
        i = e + 1; continue;
      }
      i++;
    }
    if (i < W.length) {
      // Texte mal formé (bloc non terminé...) : on le garde tel quel comme corps de Main, le cœur dira où est l'erreur.
      return { head: '', tags: [], autoTags: [], types: [], dbs: [], blocks: [{ kind: 'OB', name: 'MAIN', lang: 'SCL', iface: [], body: text.replace(/\s+$/, ''), nets: [], cmt: '', raw: true }] };
    }
    pushTop(cursor, text.length);
    // Début du texte fait seulement de commentaires : l'en-tête du programme
    if (top.length && top[0] === text.slice(0, top[0].length) && !atWords(top[0]).length) proj.head = top.shift().replace(/^\s+|\s+$/g, '');
    const stray = top.map((x) => x.replace(/^\s*\n|\s+$/g, '')).filter((x) => x.trim()).join('\n');
    if (!ob) { ob = { kind: 'OB', name: 'MAIN', lang: 'SCL', iface: [], body: '', nets: [], cmt: '' }; proj.blocks.push(ob); }
    if (stray) { if (ob.lang === 'SCL') ob.body = stray + (ob.body ? '\n' + ob.body : ''); else proj.blocks.push({ kind: 'OB', name: 'MAIN_SUITE', lang: 'SCL', iface: [], body: stray, nets: [], cmt: '' }); }
    // Commentaires de la table des variables : ceux du texte, sinon ceux de la page Variables
    proj.tags.forEach((g) => { if (!g.c && comments[g.n]) g.c = comments[g.n]; });
    if (opt && opt.trust) proj.blocks.forEach((b) => { delete b.kept; }); else atDrift(proj);
    return proj;
  }
  // Le texte SCL rangé sous un schéma est-il bien celui que ce schéma produit ? Il a pu être retouché à la main (onglet
  // Programme), ou dépasser une limite. S'il diffère : pour un texte de la version courante (AT_GEN), c'est le texte qui fait foi, car
  // c'est lui que l'automate exécute, et le bloc s'ouvre en SCL (b.edited) ; pour un texte plus ancien, produit par une
  // version précédente, on garde le schéma et on signale que le texte est à recharger (proj.stale).
  const atCode = (lines) => lines.map((l) => l.replace(/\/\/.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  function atDrift(proj) {
    const before = atBuildProj; atBuildProj = proj; // les appels de blocs cherchent leur interface dans ce projet
    try {
      proj.blocks.forEach((b) => {
        const k = b.kept; delete b.kept;
        if (!k || b.lang === 'SCL') return;
        const ctx = { edge: 0, edgeName: (n2) => (b.kind === 'FB' ? '_F' + n2 : ('_' + b.name).slice(0, 18) + '_F' + n2) };
        const stored = k.body.split('\n').filter((l) => !/^[ \t]*\/\/\s*@reseaux\s/.test(l));
        if (atCode(b.nets.reduce((a, nt, j) => a.concat(atNetScl(nt, j, ctx)), [])) === atCode(stored)) return;
        if (k.ver < AT_GEN) { proj.stale = true; return; }
        // Le bloc redevient du SCL, avec ses variables internes (fronts, résultats intermédiaires) déclarées pour de bon
        b.lang = 'SCL'; b.nets = []; b.edited = true; b.body = stored.join('\n').replace(/^\s*\n|\s+$/g, '');
        k.autoI.forEach((d) => b.iface.push({ s: d.s, n: d.n, t: d.t, c: '' }));
        const pre = ('_' + b.name).slice(0, 18) + '_F';
        if (b.kind !== 'FB') proj.autoTags = proj.autoTags.filter((d) => { if (d.n.indexOf(pre) !== 0) return true; proj.tags.push({ n: d.n, t: d.t, c: 'front', a: '' }); return false; });
      });
    } finally { atBuildProj = before; }
  }

  // ---------- Réseaux (LAD et FBD partagent le même modèle) ----------
  // Réseau : { t: titre, c: commentaire, s: [éléments en série], o: [sorties] }
  // Élément : { k: 'no'|'nc'|'p'|'n'|'not', v } | { k: 'cmp', op, a, b } | { k: 'par', br: [[...], [...]] }
  // Un groupe 'par' est un OU ; avec x: 1 c'est un OU exclusif (porte X du logigramme, absente du schéma à contacts).
  // Sortie : { k: 'coil'|'ncoil'|'set'|'reset', v } | { k: 'box', f, i (instance), p: { paramètre: valeur }, q (bobine sur Q) }
  const AT_OPND = /^([#"]?[A-Z_][A-Z0-9_]{0,31}"?(\.(%X([0-9]|[12][0-9]|3[01])|[A-Z_][A-Z0-9_]{0,31}))*|%[IQM](W[0-9]{1,5}|[0-9]{1,5}\.[0-7]))$/;
  const AT_ADDR = /^%[IQM](W[0-9]{1,5}|[0-9]{1,5}\.[0-7])$/;
  // Ce que l'on tape parfois à la place d'un nom : une adresse (M2.1, %MW10...)
  const atLooksAddr = (n) => /^%?[IQM][WBD]?[0-9]+(\.[0-9])?$/i.test(String(n).trim());
  // Adresses : entrées et sorties de l'usine (même règle que le cœur), puis variables de la table
  function atAddrs(proj) {
    const byName = {}, byAddr = {}; let bi = 0, bq = 0, wi = 0, wq = 0;
    IO.forEach((d) => { let a; if (d.int) a = '%' + (d.input ? 'I' : 'Q') + 'W' + (64 + 2 * (d.input ? wi++ : wq++)); else { const k = d.input ? bi++ : bq++; a = '%' + (d.input ? 'I' : 'Q') + Math.floor(k / 8) + '.' + (k % 8); } byName[d.name] = a; byAddr[a] = d.name; });
    (proj ? proj.tags : []).forEach((d) => { if (d.a) { byName[d.n] = d.a; byAddr[d.a] = d.n; } });
    return { byName, byAddr };
  }
  // Bits occupés par une adresse de mémento : un seul pour %M2.1, seize pour un mot %MW10, trente-deux si la
  // variable est un DINT ou une durée (quatre octets). Même règle que le cœur, qui signale les recouvrements.
  function atSpan(a, type) {
    let m = /^%MW([0-9]{1,5})$/.exec(a || '');
    if (m) { const s0 = parseInt(m[1], 10) * 8; return [s0, s0 + (type === 'DINT' || type === 'TIME' ? 31 : 15)]; }
    m = /^%M([0-9]{1,5})\.([0-7])$/.exec(a || '');
    if (m) { const s0 = parseInt(m[1], 10) * 8 + parseInt(m[2], 10); return [s0, s0]; }
    return null;
  }
  // La variable de la table (autre que `self`) dont l'adresse occupe les mêmes octets que `a`, ou null.
  // Sur un vrai automate, les deux partageraient la même mémoire : %M10.0 est dans %MW10.
  function atOverlap(proj, a, type, self) {
    const sp = atSpan(a, type); if (!sp) return null;
    return proj.tags.find((d) => { if (d === self || !d.a) return false; const o = atSpan(d.a, d.t); return !!o && sp[0] <= o[1] && o[0] <= sp[1]; }) || null;
  }
  // Prochaine adresse libre, qui ne recouvre aucune autre : %M bit pour un BOOL, %MW mot pair pour un INT, un DINT ou une durée
  function atFreeAddr(proj, type, self) {
    if (type === 'BOOL') { for (let k = 0; k < 8192 * 8; k++) { const a = '%M' + Math.floor(k / 8) + '.' + (k % 8); if (!atOverlap(proj, a, type, self)) return a; } }
    if (type === 'INT' || type === 'DINT' || type === 'TIME') { for (let k = 100; k < 8190; k += 2) { const a = '%MW' + k; if (!atOverlap(proj, a, type, self)) return a; } }
    return '';
  }
  const AT_VAL = /^(TRUE|FALSE|-?[0-9]{1,10}|16#[0-9A-F]{1,8}|2#[01_]{1,40})$/;
  // Durée, lue comme le moteur : T#500MS, T#2S, T#1M30S, T#1S_500MS, T#1.5S (unités d, h, m, s, ms ; une heure au plus).
  // Rend la durée en millisecondes, ou null si le texte n'est pas une durée valable.
  function atDurMs(v) {
    const AT_DUR_K = { MS: 1, S: 1000, M: 60000, H: 3600000, D: 86400000 };
    const m = /^(?:T|TIME)#([0-9A-Z._]{1,40})$/.exec(String(v == null ? '' : v).toUpperCase()); if (!m) return null;
    let rest = m[1], ms = 0, parts = 0;
    while (rest) {
      const q = /^([0-9]{1,9})(?:\.([0-9]{1,3}))?(MS|D|H|M|S)(?:_(?=[0-9]))?/.exec(rest); if (!q) return null;
      const k = AT_DUR_K[q[3]];
      ms += parseInt(q[1], 10) * k + Math.floor(parseInt(((q[2] || '') + '000').slice(0, 3), 10) * k / 1000);
      if (ms > 3600000) return null;
      parts++; rest = rest.slice(q[0].length);
    }
    return parts ? ms : null;
  }
  // Expression de calcul (boîte CALCULATE) : noms, nombres, + - * / MOD et parenthèses, sans commentaire
  const atExpr = (v) => { const u = atTxt(v, 160).toUpperCase(); return /^[A-Z0-9_#".%+\-*\/() ]{1,160}$/.test(u) && u.indexOf('//') < 0 && u.indexOf('(*') < 0 && u.indexOf('*)') < 0 ? u : ''; };
  const atOpnd = (v) => { const u = atTxt(v, 100).toUpperCase().replace(/\s+/g, ''); return AT_OPND.test(u) || AT_VAL.test(u) || atDurMs(u) != null ? u : ''; };
  const AT_CMP = ['==', '<>', '<', '<=', '>', '>='];
  const AT_BOX = {
    TON: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TON' }, TOF: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TOF' }, TP: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TP' },
    CTU: { ins: ['R', 'PV'], outs: ['CV'], q: true, inst: 'CTU' }, CTD: { ins: ['LD', 'PV'], outs: ['CV'], q: true, inst: 'CTD' },
    MOVE: { ins: ['IN'], outs: ['OUT'] }, ADD: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, SUB: { ins: ['IN1', 'IN2'], outs: ['OUT'] },
    MUL: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, DIV: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, MOD: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, CALL: { ins: [], outs: [] },
    R_TRIG: { ins: [], outs: [], q: true, inst: 'R_TRIG' }, F_TRIG: { ins: [], outs: [], q: true, inst: 'F_TRIG' },
    CALC: { ins: ['EXPR'], outs: ['OUT'] },
  };
  // Limites d'un bloc en réseaux. Rien n'est jamais coupé sans le dire : l'éditeur refuse d'aller au-delà (avec un
  // message), la conversion du SCL aussi, et un texte qui dépasse quand même est repéré à la relecture (atDrift).
  const AT_MAX = { nets: 400, elems: 16, br: 8, depth: 6, outs: 8 };
  // Version du texte produit par un schéma (« // @learnio LAD v2 »). À AUGMENTER à chaque changement de ce que produit atNetScl :
  // un texte d'une version plus ancienne garde son schéma et est signalé « à recharger » ; sans cela, il serait pris pour
  // un texte retouché à la main (voir atDrift) et son bloc s'ouvrirait en SCL.
  const AT_GEN = 2;
  // Ce qui dépasse dans une liste de réseaux : null, ou { net, why }
  function atOver(nets) {
    if (nets.length > AT_MAX.nets) return { net: AT_MAX.nets, why: 'ce bloc donnerait ' + nets.length + ' réseaux : un bloc en schéma en compte ' + AT_MAX.nets + ' au plus (répartissez le programme dans plusieurs blocs, ou gardez celui-ci en SCL)' };
    const bad = (list, depth) => {
      if (depth > AT_MAX.depth) return 'parenthèses imbriquées sur plus de ' + (AT_MAX.depth + 1) + ' niveaux';
      if (list.length > AT_MAX.elems) return list.length + ' conditions en série : un réseau en compte ' + AT_MAX.elems + ' au plus';
      for (const e of list) {
        if (e.k !== 'par') continue;
        if (e.br.length > AT_MAX.br) return e.br.length + ' branches en parallèle : ' + AT_MAX.br + ' au plus';
        for (const b of e.br) { const w = bad(b, depth + 1); if (w) return w; }
      }
      return '';
    };
    for (let k = 0; k < nets.length; k++) {
      if ((nets[k].o || []).length > AT_MAX.outs) return { net: k, why: nets[k].o.length + ' sorties dans le même réseau : ' + AT_MAX.outs + ' au plus' };
      const w = bad(nets[k].s || [], 0); if (w) return { net: k, why: w };
    }
    return null;
  }
  function atCleanElems(a, depth) {
    if (!Array.isArray(a) || depth > AT_MAX.depth) return [];
    return a.slice(0, AT_MAX.elems).map((e) => {
      if (!e || typeof e !== 'object') return null;
      if (e.k === 'par') { const br = (Array.isArray(e.br) ? e.br : []).slice(0, AT_MAX.br).map((b) => atCleanElems(b, depth + 1)).filter((b) => b.length); return br.length > 1 ? (e.x ? { k: 'par', x: 1, br } : { k: 'par', br }) : br.length === 1 ? { k: 'grp', s: br[0] } : null; }
      if (e.k === 'cmp') return { k: 'cmp', op: AT_CMP.indexOf(e.op) >= 0 ? e.op : '==', a: atOpnd(e.a), b: atOpnd(e.b) };
      if (['no', 'nc', 'p', 'n'].indexOf(e.k) >= 0) return { k: e.k, v: atOpnd(e.v) };
      if (e.k === 'not') return { k: 'not' };
      return null;
    }).flatMap((e) => (e && e.k === 'grp' ? e.s : e ? [e] : []));
  }
  function atCleanNets(a) {
    if (!Array.isArray(a)) return null;
    return a.slice(0, AT_MAX.nets).map((nt) => {
      const o = nt && typeof nt === 'object' ? nt : {};
      const outs = (Array.isArray(o.o) ? o.o : []).slice(0, AT_MAX.outs).map((x) => {
        if (!x || typeof x !== 'object') return null;
        if (['coil', 'ncoil', 'set', 'reset'].indexOf(x.k) >= 0) return { k: x.k, v: atOpnd(x.v) };
        if (x.k === 'box' && AT_BOX[x.f]) {
          const p = {}; if (x.p && typeof x.p === 'object') Object.keys(x.p).slice(0, 16).forEach((k2) => { const kk = String(k2).toUpperCase(); if (AT_NAME.test(kk)) { const v = kk === 'EXPR' ? atExpr(x.p[k2]) : atOpnd(x.p[k2]); if (v) p[kk] = v; } });
          const r = { k: 'box', f: x.f, i: atOpnd(x.i), p, q: atOpnd(x.q) };
          if (x.f === 'CALL') r.b = AT_NAME.test(String(x.b || '').toUpperCase()) ? String(x.b).toUpperCase() : '';
          return r;
        }
        return null;
      }).filter(Boolean);
      return { t: atTxt(o.t, 80), c: atTxt(o.c, 300), s: atCleanElems(o.s, 0), o: outs };
    });
  }
  const atNewNet = () => ({ t: '', c: '', s: [], o: [] });

  // Réseaux → SCL. ctx : { edge (compteur de mémoires de fronts), edgeName, rlo, tmp / tmpMax (résultats intermédiaires _P1...) }
  // Règle du LAD de TIA : un NOT inverse le courant qui lui arrive. Dans une branche parallèle, ce courant est celui
  // d'avant le groupe (pin) : les branches d'un groupe qui contient un NOT partent donc toutes de lui.
  const atHasNot = (list) => list.some((e) => e.k === 'not' || (e.k === 'par' && e.br.some(atHasNot)));
  // Le réseau contient-il un OU exclusif ? (un tel réseau ne se dessine qu'en logigramme)
  const atHasX = (list) => list.some((e) => e.k === 'par' && (!!e.x || e.br.some(atHasX)));
  const atEdges = (list) => list.reduce((a, e) => a + (e.k === 'p' || e.k === 'n' ? 1 : e.k === 'par' ? e.br.reduce((x, b) => x + atEdges(b), 0) : 0), 0);
  const AT_ONE = /^[#"]?[A-Z_][A-Z0-9_]*"?(\.[A-Z_%][A-Z0-9_]*)?$/;
  function atExprOf(list, ctx, pre, pin) {
    let acc = pin || '';
    for (const e of list) {
      if (e.k === 'not') { acc = 'NOT (' + (acc || 'TRUE') + ')'; continue; }
      let x;
      if (e.k === 'no') x = e.v || '???';
      else if (e.k === 'nc') x = 'NOT ' + (e.v || '???');
      else if (e.k === 'p' || e.k === 'n') {
        ctx.edge++; const m = ctx.edgeName(ctx.edge, e.k);
        pre.push(m + '(CLK := ' + (e.v || '???') + ');'); x = m + '.Q';
      } else if (e.k === 'cmp') x = '(' + (e.a || '???') + ' ' + (e.op === '==' ? '=' : e.op) + ' ' + (e.b || '???') + ')';
      else if (e.k === 'par') {
        if (acc && e.br.some(atHasNot)) {
          let p = acc;
          if (!AT_ONE.test(p)) { ctx.tmp = (ctx.tmp || 0) + 1; ctx.tmpMax = Math.max(ctx.tmpMax || 0, ctx.tmp); p = '_P' + ctx.tmp; pre.push(p + ' := ' + acc + ';'); }
          const parts = e.br.map((b) => atExprOf(b, ctx, pre, p));
          acc = '(' + parts.map((q) => (/ AND /.test(q) ? '(' + q + ')' : q)).join(e.x ? ' XOR ' : ' OR ') + ')';
          continue;
        }
        const parts = e.br.map((b) => atExprOf(b, ctx, pre)); x = '(' + parts.map((p) => (/ AND /.test(p) ? '(' + p + ')' : p)).join(e.x ? ' XOR ' : ' OR ') + ')';
      }
      acc = acc ? acc + ' AND ' + x : x;
    }
    return acc || 'TRUE';
  }
  function atNetScl(nt, k, ctx) {
    const lines = ['// Réseau ' + (k + 1) + (nt.t ? ' : ' + nt.t : '')], pre = [];
    ctx.tmp = 0;
    let rlo = atExprOf(nt.s, ctx, pre);
    pre.forEach((l) => lines.push(l));
    // Plusieurs sorties : le résultat logique est calculé une seule fois (comme le RLO d'un réseau TIA). Une condition
    // faite d'une seule variable se relit telle quelle, sauf si une sortie l'écrit : les suivantes ne la verraient plus.
    const bare = (x) => String(x || '').replace(/[#"]/g, '').split('.')[0];
    const wrote = (o) => { const w = [o.v, o.q, o.i]; if (o.p) Object.keys(o.p).forEach((k2) => { if (['OUT', 'ET', 'CV'].indexOf(k2) >= 0 || o.f === 'CALL') w.push(o.p[k2]); }); return w.filter(Boolean); };
    const one = AT_ONE.test(rlo), before = nt.o.slice(0, -1).reduce((a, o) => a.concat(wrote(o)), []);
    const touched = one && before.some((w) => bare(w) === bare(rlo) || w[0] === '%');
    if (nt.o.length > 1 && rlo !== 'TRUE' && (!one || touched)) { lines.push('_RLO := ' + rlo + ';'); rlo = '_RLO'; ctx.rlo = true; }
    const cond = (body) => (rlo === 'TRUE' ? body : 'IF ' + rlo + ' THEN ' + body + ' END_IF;');
    nt.o.forEach((o) => {
      const v = o.v || '???';
      if (o.k === 'coil') lines.push(v + ' := ' + rlo + ';');
      else if (o.k === 'ncoil') lines.push(v + ' := NOT (' + rlo + ');');
      else if (o.k === 'set') lines.push(cond(v + ' := TRUE;'));
      else if (o.k === 'reset') lines.push(cond(v + ' := FALSE;'));
      else if (o.k === 'box') {
        const P = (n2, d) => o.p[n2] || d, inst = o.i || '???';
        if (['TON', 'TOF', 'TP'].indexOf(o.f) >= 0) {
          lines.push(inst + '(IN := ' + rlo + ', PT := ' + P('PT', 'T#1s') + ');');
          if (o.q) lines.push(o.q + ' := ' + inst + '.Q;'); if (o.p.ET) lines.push(o.p.ET + ' := ' + inst + '.ET;');
        } else if (o.f === 'CTU' || o.f === 'CTD') {
          const r = o.f === 'CTU' ? 'R' : 'LD';
          lines.push(inst + '(' + (o.f === 'CTU' ? 'CU' : 'CD') + ' := ' + rlo + (o.p[r] ? ', ' + r + ' := ' + o.p[r] : '') + ', PV := ' + P('PV', '1') + ');');
          if (o.q) lines.push(o.q + ' := ' + inst + '.Q;'); if (o.p.CV) lines.push(o.p.CV + ' := ' + inst + '.CV;');
        } else if (o.f === 'R_TRIG' || o.f === 'F_TRIG') {
          lines.push(inst + '(CLK := ' + rlo + ');'); if (o.q) lines.push(o.q + ' := ' + inst + '.Q;');
        } else if (o.f === 'MOVE') lines.push(cond(P('OUT', '???') + ' := ' + P('IN', '0') + ';'));
        else if (o.f === 'CALL') {
          const pj = atBuildProj || atProj, blk = pj && pj.blocks.find((b) => b.name === o.b), args = [];
          if (blk) blk.iface.forEach((d) => { const v2 = o.p[d.n]; if (!v2) return; if (d.s === 'OUT') args.push(d.n + ' => ' + v2); else if (d.s === 'IN' || d.s === 'INOUT') args.push(d.n + ' := ' + v2); });
          const who = blk && blk.kind === 'FB' ? inst : (o.b || '???');
          lines.push(cond(who + '(' + args.join(', ') + ');'));
        } else if (o.f === 'CALC') lines.push(cond(P('OUT', '???') + ' := ' + P('EXPR', '0') + ';'));
        else { const sym = { ADD: '+', SUB: '-', MUL: '*', DIV: '/', MOD: 'MOD' }[o.f]; lines.push(cond(P('OUT', '???') + ' := ' + P('IN1', '0') + ' ' + sym + ' ' + P('IN2', '0') + ';')); }
      }
    });
    if (!nt.o.length) lines.push('// (réseau sans sortie)');
    return lines;
  }

  // Projet → texte. Rend aussi où se trouve chaque bloc (et chaque réseau) dans le texte, pour situer les erreurs.
  let atBuildProj = null; // projet en cours d'écriture (les appels de blocs y cherchent leur interface)
  function atBuild(proj) {
    atBuildProj = proj;
    try { return atBuildIn(proj); } finally { atBuildProj = null; }
  }
  function atBuildIn(proj) {
    const L = [], map = { tags: null, blocks: [] };
    const decl = (d) => '  ' + d.n + (d.a ? ' AT ' + d.a : '') + ' : ' + d.t + (d.v ? ' := ' + d.v : '') + ';' + (d.c ? ' // ' + d.c : '');
    // Mémoires de fronts des réseaux : statiques dans un FB, globales ailleurs (créées automatiquement)
    const autoG = [], bodies = new Map();
    proj.blocks.forEach((b) => {
      if (b.lang === 'SCL') { bodies.set(b, null); return; }
      const autoS = [], ctx = { edge: 0, edgeName: (k, kind) => {
        if (b.kind === 'FB') { const n = '_F' + k; autoS.push({ n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG' }); return n; }
        const n = ('_' + b.name).slice(0, 18) + '_F' + k; autoG.push({ n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG' }); return n;
      } };
      const nets = b.nets.map((nt, k) => atNetScl(nt, k, ctx));
      bodies.set(b, { nets, autoS, autoT: (ctx.rlo ? [{ n: '_RLO', t: 'BOOL' }] : []).concat(Array.from({ length: ctx.tmpMax || 0 }, (_, j) => ({ n: '_P' + (j + 1), t: 'BOOL' }))) });
    });
    if (proj.head) proj.head.split('\n').forEach((l) => L.push(l));
    atDataBuild(proj, L, map);
    if (proj.tags.length || autoG.length) {
      if (L.length) L.push('');
      const l0 = L.length + 1; L.push('VAR');
      proj.tags.forEach((d) => L.push(decl(d)));
      autoG.forEach((d) => L.push('  ' + d.n + ' : ' + d.t + '; // @auto'));
      L.push('END_VAR'); map.tags = { l0, l1: L.length };
    }
    const main = proj.blocks.filter((b) => b.kind === 'OB'), others = proj.blocks.filter((b) => b.kind !== 'OB');
    const flat = !others.length && main.length === 1 && main[0].lang === 'SCL' && !main[0].iface.length && !main[0].cmt && main[0].name === 'MAIN';
    others.concat(main).forEach((b) => {
      if (L.length) L.push('');
      const info = { name: b.name, kind: b.kind, l0: L.length + 1, nets: [] };
      if (flat && b.kind === 'OB') {
        info.body0 = L.length + 1; (b.body || '').split('\n').forEach((l) => L.push(l)); info.body1 = L.length; info.l1 = L.length;
        map.blocks.push(info); return;
      }
      const kw = b.kind === 'FC' ? 'FUNCTION' : b.kind === 'FB' ? 'FUNCTION_BLOCK' : 'ORGANIZATION_BLOCK';
      L.push(kw + ' ' + b.name + (b.kind === 'FC' ? ' : Void' : ''));
      if (b.lang !== 'SCL') L.push('// @learnio ' + b.lang + ' v' + AT_GEN);
      if (b.cmt) L.push('// @titre ' + b.cmt);
      const gen = bodies.get(b), autoS = gen ? gen.autoS : [];
      info.decl0 = L.length + 1;
      AT_SECS.forEach(([s, kwd]) => {
        const list = b.iface.filter((d) => d.s === s), extra = s === 'STAT' ? autoS : s === 'TEMP' && gen ? gen.autoT : [];
        if (!list.length && !extra.length) return;
        L.push(kwd); list.forEach((d) => L.push(decl(d))); extra.forEach((d) => L.push('  ' + d.n + ' : ' + d.t + '; // @auto')); L.push('END_VAR');
      });
      info.decl1 = L.length;
      L.push('BEGIN');
      info.body0 = L.length + 1;
      if (gen) {
        L.push('// @reseaux ' + JSON.stringify(b.nets));
        gen.nets.forEach((lines) => { const n0 = L.length + 1; lines.forEach((l) => L.push(l)); info.nets.push({ l0: n0, l1: L.length }); });
      } else (b.body || '').split('\n').forEach((l) => L.push(l));
      info.body1 = L.length;
      L.push('END_' + kw); info.l1 = L.length;
      map.blocks.push(info);
    });
    return { text: L.join('\n') + '\n', map };
  }
  // Où est la ligne n du texte ? → { block (index dans proj.blocks), line (dans le corps), net } ou { tags: true }
  function atWhere(map, n) {
    if (map.tags && n >= map.tags.l0 && n <= map.tags.l1) return { tags: true };
    const dt = (map.data || []).find((d) => n >= d.l0 && n <= d.l1); if (dt) return { data: dt.kind, i: dt.i, line: n - dt.l0 + 1 };
    for (const info of map.blocks) {
      if (n < info.l0 || n > info.l1) continue;
      const bi = atProj.blocks.findIndex((b) => b.name === info.name);
      if (info.body0 && n >= info.body0 && n <= info.body1) {
        const net = info.nets.findIndex((r) => n >= r.l0 && n <= r.l1);
        return { block: bi, line: n - info.body0 + 1, net: net >= 0 ? net : null };
      }
      return { block: bi, iface: true };
    }
    return null;
  }
  let atProj = null;

  // ---------- SCL → réseaux (pour passer un bloc SCL en LAD ou FBD) ----------
  // Une instruction devient un réseau. Ce qui n'a pas d'équivalent simple en schéma est refusé, avec la ligne et la raison.
  // types : nom → 'BOOL' | 'INT' | type d'instance (TON, CTU, nom de FB...) ; blocks : FC/FB du projet
  // opt.lad : la conversion vise le schéma à contacts, qui n'a pas de OU exclusif
  function atSclToNets(body, types, proj, opt) {
    const T = [], cmts = []; let i = 0, line = 1; const n = body.length;
    while (i < n) {
      const ch = body[i];
      if (ch === '\n') { line++; i++; continue; }
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '/' && body[i + 1] === '/') { const e = body.indexOf('\n', i); const t = body.slice(i + 2, e < 0 ? n : e).trim(); cmts.push({ line, t }); i = e < 0 ? n : e; continue; }
      if (ch === '(' && body[i + 1] === '*') { const e = body.indexOf('*)', i + 2); const t = body.slice(i + 2, e < 0 ? n : e); line += (t.match(/\n/g) || []).length; i = e < 0 ? n : e + 2; continue; }
      let m;
      const rest = body.slice(i);
      if ((m = /^((?:T|TIME)#(?:[0-9]+(?:\.[0-9]{1,3})?(?:MS|[DHMS])(?:_(?=[0-9]))?)+|16#[0-9A-F_]+|2#[01_]+|[0-9]+)/i.exec(rest))) { T.push({ t: 'v', v: m[1].toUpperCase().replace(/_/g, ''), line }); i += m[1].length; continue; }
      if ((m = /^(%[IQMiqm](?:[Ww][0-9]+|[0-9]+\.[0-7]))/.exec(rest))) { T.push({ t: 'n', v: m[1].toUpperCase(), line }); i += m[1].length; continue; }
      if ((m = /^([#"]?[A-Za-z_][A-Za-z0-9_]*"?(?:\.(?:%[Xx][0-9]+|[A-Za-z_][A-Za-z0-9_]*))*)/.exec(rest))) {
        const raw = m[1].toUpperCase(), w = raw.replace(/[#"]/g, '');
        T.push(['IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'AND', 'OR', 'XOR', 'NOT', 'MOD', 'TRUE', 'FALSE'].indexOf(w) >= 0 ? { t: 'k', v: w, line } : { t: 'n', v: raw, line });
        i += m[1].length; continue;
      }
      if ((m = /^(:=|=>|<>|<=|>=|[<>=();,+\-*/&])/.exec(rest))) { T.push({ t: 'o', v: m[1] === '&' ? 'AND' : m[1], line }); if (m[1] === '&') T[T.length - 1].t = 'k'; i += m[1].length; continue; }
      return { bad: [{ line, why: 'caractère « ' + ch + ' » non reconnu' }] };
    }
    let p = 0;
    const pk = () => T[p] || { t: 'eof', v: '', line };
    const is = (t, v) => pk().t === t && pk().v === v;
    class Fail { constructor(why) { this.why = why; } }
    const need = (t, v) => { if (!is(t, v)) throw new Fail('« ' + v + ' » attendu'); p++; };
    const bare = (x) => x.replace(/[#"]/g, '').split('.')[0];
    const typeOf = (x) => {
      if (/^%[IQM]W/.test(x)) return 'INT';
      if (/^%[IQM][0-9]/.test(x)) return 'BOOL';
      const u = x.replace(/[#"]/g, ''), parts = u.split('.');
      if (parts.length > 1) { const last = parts[parts.length - 1]; if (/^%X/.test(last) || last === 'Q') return 'BOOL'; if (last === 'ET' || last === 'CV') return 'INT'; }
      return types[u] || types[parts[0]] || (parts.length > 1 ? types[u] || 'BOOL' : 'BOOL');
    };
    const neg = (list) => {
      // NOT d'une série → OU des négations ; NOT d'un OU → série des négations (De Morgan)
      if (list.length === 1) {
        const e = list[0];
        if (e.k === 'no') return [{ k: 'nc', v: e.v }];
        if (e.k === 'nc') return [{ k: 'no', v: e.v }];
        if (e.k === 'cmp') return [{ k: 'cmp', op: { '==': '<>', '<>': '==', '<': '>=', '<=': '>', '>': '<=', '>=': '<' }[e.op], a: e.a, b: e.b }];
        if (e.k === 'par' && e.x) return [{ k: 'par', x: 1, br: [neg(e.br[0])].concat(e.br.slice(1)) }]; // NOT (a XOR b) = (NOT a) XOR b
        if (e.k === 'par') return e.br.map(neg).reduce((a2, b2) => a2.concat(b2), []);
        throw new Fail('front ou NOT impossible à inverser');
      }
      if (!list.length) throw new Fail('NOT TRUE n\'a pas d\'équivalent en schéma');
      return [{ k: 'par', br: list.map((e) => neg([e])) }];
    };
    const opnd = () => {
      const t = pk();
      if (t.t === 'n' || t.t === 'v') { p++; const v = atOpnd(t.v); if (!v) throw new Fail('opérande « ' + t.v + ' » non reconnu'); return v; }
      if (is('o', '-') && T[p + 1] && T[p + 1].t === 'v') { p += 2; return '-' + T[p - 1].v; }
      throw new Fail('opérande attendu');
    };
    const CMPO = { '=': '==', '<>': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
    function prim() {
      if (is('o', '(')) { p++; const r = orx(); need('o', ')'); return r; }
      if (is('k', 'TRUE')) { p++; return []; }
      if (is('k', 'FALSE')) throw new Fail('FALSE seul n\'a pas d\'équivalent en schéma');
      const a = opnd();
      if (pk().t === 'o' && CMPO[pk().v]) { const op = CMPO[pk().v]; p++; const b = opnd(); if (pk().t === 'o' && '+-*/'.indexOf(pk().v) >= 0) throw new Fail('calcul dans une comparaison : faites le calcul dans un réseau à part'); return [{ k: 'cmp', op, a, b }]; }
      if (pk().t === 'o' && '+-*/'.indexOf(pk().v) >= 0) throw new Fail('calcul dans une condition');
      if (typeOf(a) !== 'BOOL' && !/^TRUE|FALSE$/.test(a)) throw new Fail('« ' + a + ' » est un nombre : comparez-le (= 0, > 5...)');
      return [{ k: 'no', v: a }];
    }
    function una() { if (is('k', 'NOT')) { p++; return neg(una()); } return prim(); }
    function andx() { let s2 = una(); while (is('k', 'AND')) { p++; s2 = s2.concat(una()); } return s2; }
    // Priorités du langage : OR, puis XOR, puis AND
    function xorx() {
      const br = [andx()];
      while (is('k', 'XOR')) {
        if (opt && opt.lad) throw new Fail('XOR (OU exclusif) n\'existe pas en schéma à contacts : convertissez ce bloc en FBD (LOG)');
        p++; br.push(andx());
      }
      if (br.length === 1) return br[0];
      if (br.some((b2) => !b2.length)) throw new Fail('XOR avec TRUE n\'a pas d\'équivalent en schéma');
      return [{ k: 'par', x: 1, br }];
    }
    function orx() {
      const br = [xorx()];
      while (is('k', 'OR')) { p++; br.push(xorx()); }
      if (br.length === 1) return br[0];
      if (br.some((b2) => !b2.length)) return [];
      return [{ k: 'par', br }];
    }
    // Calcul entier simple → boîte MOVE / ADD / SUB / MUL / DIV / MOD
    function intBox(dst) {
      const a = opnd();
      if (is('o', ';')) return { k: 'box', f: 'MOVE', i: '', p: { IN: a, OUT: dst }, q: '' };
      const op = pk().v, f = { '+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV', MOD: 'MOD' }[op];
      if (!f) throw new Fail('calcul non reconnu');
      p++; const b = opnd();
      if (!is('o', ';')) throw new Fail('calcul à plusieurs opérations : découpez-le (une opération par réseau)');
      return { k: 'box', f, i: '', p: { IN1: a, IN2: b, OUT: dst }, q: '' };
    }
    // Une affectation dans un IF (ou seule) → sortie
    function assignOut(inIf) {
      const dst = opnd(); need('o', ':=');
      const ty = typeOf(dst);
      if (ty === 'BOOL') {
        if (inIf) {
          if (is('k', 'TRUE') || is('k', 'FALSE')) { const set = pk().v === 'TRUE'; p++; need('o', ';'); return { out: { k: set ? 'set' : 'reset', v: dst } }; }
          throw new Fail('dans un IF, une variable BOOL ne peut que passer à TRUE (S) ou FALSE (R)');
        }
        const s2 = orx(); need('o', ';');
        return { rlo: s2, out: { k: 'coil', v: dst } };
      }
      if (ty !== 'INT' && ty !== 'DINT' && ty !== 'TIME') throw new Fail('« ' + dst + ' » ne s\'affecte pas directement');
      const box = intBox(dst); need('o', ';'); return { out: box };
    }
    function callOut() {
      const nm = opnd(), base = bare(nm), ty = types[nm.replace(/[#"]/g, '')] || types[base] || '';
      need('o', '(');
      const args = {};
      while (!is('o', ')')) {
        const k = pk(); if (k.t !== 'n') throw new Fail('paramètre attendu'); p++;
        const dir = pk().v; if (dir !== ':=' && dir !== '=>') throw new Fail('« := » ou « => » attendu');
        p++;
        if (dir === ':=' && ['IN', 'CU', 'CD', 'CLK'].indexOf(k.v) >= 0) args[k.v] = { rlo: orx() };
        else args[k.v.replace(/[#"]/g, '')] = { v: opnd() };
        if (is('o', ',')) p++; else break;
      }
      need('o', ')'); need('o', ';');
      const timer = ['TON', 'TOF', 'TP'].indexOf(ty) >= 0, cnt = ty === 'CTU' || ty === 'CTD', edge = ty === 'R_TRIG' || ty === 'F_TRIG';
      if (timer || cnt || edge) {
        const main = timer ? 'IN' : edge ? 'CLK' : ty === 'CTU' ? 'CU' : 'CD';
        if (!args[main]) throw new Fail(ty + ' sans ' + main);
        const o = { k: 'box', f: ty, i: nm, p: {}, q: '' };
        Object.keys(args).forEach((k) => { if (k !== main) { if (!args[k].v) throw new Fail(k + ' doit être une variable ou une valeur'); o.p[k] = args[k].v; } });
        return { rlo: args[main].rlo, out: o };
      }
      const blk = proj.blocks.find((b) => b.name === base) || proj.blocks.find((b) => b.name === ty);
      if (!blk) throw new Fail('« ' + nm + ' » : appel non reconnu');
      const o = { k: 'box', f: 'CALL', b: blk.name, i: blk.kind === 'FB' ? nm : '', p: {}, q: '' };
      Object.keys(args).forEach((k) => { if (!args[k].v) throw new Fail('paramètre ' + k + ' : une variable ou une valeur seulement'); o.p[k] = args[k].v; });
      return { rlo: [], out: o };
    }
    // Noms lus par une condition, et noms écrits par un réseau (pour vérifier que l'ordre des réseaux garde le sens du SCL)
    const namesIn = (list, out2) => { list.forEach((e) => { if (e.k === 'par') e.br.forEach((b2) => namesIn(b2, out2)); else [e.v, e.a, e.b].forEach((x) => { if (x) out2.add(bare(x)); }); }); return out2; };
    const writes = (nt) => { const w = new Set(); nt.o.forEach((o) => { if (o.v) w.add(bare(o.v)); if (o.q) w.add(bare(o.q)); if (o.i) w.add(bare(o.i)); if (o.p) Object.keys(o.p).forEach((k) => { if (['OUT', 'ET', 'CV'].indexOf(k) >= 0 || o.f === 'CALL') w.add(bare(o.p[k])); }); }); return w; };
    const nets = [], bad = [];
    let lastLine = 0, title = '', curLine = 0;
    // Ajoute un réseau ; terms : conditions figées [{ elems, at }] (at = nombre de réseaux quand le SCL les évalue)
    function emit(terms, own, outs) {
      const k = nets.length;
      terms.forEach((t) => {
        const used = namesIn(t.elems, new Set());
        for (let j = t.at; j < k; j++) { for (const w of writes(nets[j])) if (used.has(w)) throw new Fail('« ' + w + ' » est modifié plus haut dans ce IF et sert aussi de condition : à garder en SCL'); }
      });
      nets.push({ t: title, c: '', s: terms.reduce((a2, t) => a2.concat(t.elems), []).concat(own || []), o: outs, line: curLine });
      title = '';
    }
    // Instructions d'une branche (corps d'un IF, ou le bloc entier) jusqu'à un des mots de fin
    function stmts(terms, enders) {
      let group = null; // sorties simples consécutives sous la même condition : un seul réseau
      // plus de sorties qu'un réseau n'en porte : plusieurs réseaux de suite, sous la même condition (emit vérifie qu'elle n'a pas changé)
      const flush = () => { if (group) for (let g0 = 0; g0 < group.length; g0 += AT_MAX.outs) emit(terms, [], group.slice(g0, g0 + AT_MAX.outs)); group = null; };
      while (pk().t !== 'eof' && !enders.some((e) => is('k', e))) {
        if (is('o', ';')) { p++; continue; }
        if (!terms.length && !group) { const l0 = pk().line; title = atTxt(cmts.filter((x) => x.line > lastLine && x.line <= l0).map((x) => x.t).join(' ') || (cmts.find((x) => x.line === l0) || {}).t || '', 80); }
        if (is('k', 'IF')) {
          flush(); p++;
          const at = nets.length, prev = [];
          for (;;) {
            const c = orx(); need('k', 'THEN');
            if (!c.length) throw new Fail('IF TRUE n\'a pas d\'équivalent en schéma');
            stmts(terms.concat(prev.map((e) => ({ elems: e, at })), [{ elems: c, at }]), ['ELSIF', 'ELSE', 'END_IF']);
            prev.push(neg(c));
            if (is('k', 'ELSIF')) { p++; continue; }
            if (is('k', 'ELSE')) { p++; stmts(terms.concat(prev.map((e) => ({ elems: e, at }))), ['END_IF']); }
            need('k', 'END_IF'); if (is('o', ';')) p++;
            break;
          }
          continue;
        }
        if (pk().t !== 'n') throw new Fail('instruction non reconnue');
        if (T[p + 1] && T[p + 1].v === '(') {
          const r = callOut();
          if (r.out.f !== 'CALL') { if (terms.length) throw new Fail('temporisation, compteur ou front appelé dans un IF : l\'appel serait sauté quand la condition est fausse'); flush(); emit([], r.rlo, [r.out]); }
          else (group = group || []).push(r.out);
          continue;
        }
        // Affectation
        const save = p, dst = opnd(); need('o', ':='); const ty = typeOf(dst);
        if (ty === 'BOOL') {
          if (is('k', 'TRUE') || is('k', 'FALSE')) { const set = pk().v === 'TRUE'; p++; need('o', ';'); (group = group || []).push({ k: set ? 'set' : 'reset', v: dst }); continue; }
          const e = orx(); need('o', ';'); flush();
          if (!terms.length) { emit([], e, [{ k: 'coil', v: dst }]); continue; }
          // Dans un IF : mise à 1 si l'expression est vraie, à 0 sinon (deux réseaux)
          if (!e.length) { emit(terms, [], [{ k: 'set', v: dst }]); continue; }
          if (namesIn(e, new Set()).has(bare(dst))) throw new Fail('« ' + dst + ' » dépend de lui-même dans un IF (exemple : x := NOT x) : à garder en SCL');
          const at = nets.length;
          emit(terms, e, [{ k: 'set', v: dst }]);
          emit(terms.concat([{ elems: e, at }]).slice(0, -1), neg(e), [{ k: 'reset', v: dst }]);
          continue;
        }
        p = save; opnd(); need('o', ':=');
        if (ty !== 'INT' && ty !== 'DINT' && ty !== 'TIME') throw new Fail('« ' + dst + ' » ne s\'affecte pas directement');
        // Calcul : MOVE, une opération (ADD...), sinon CALCULATE
        const e0 = p; let box = null;
        try { box = intBox(dst); } catch (x) { if (!(x instanceof Fail)) throw x; box = null; }
        if (!box || !is('o', ';')) {
          p = e0; const parts = [];
          while (pk().t !== 'eof' && !is('o', ';')) { const t = pk(); if (t.t === 'k' && t.v !== 'MOD') throw new Fail('calcul non reconnu'); parts.push(t.v); p++; }
          const ex = atExpr(parts.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')'));
          if (!ex) throw new Fail('calcul non reconnu');
          box = { k: 'box', f: 'CALC', i: '', p: { EXPR: ex, OUT: dst }, q: '' };
        }
        need('o', ';');
        (group = group || []).push(box);
      }
      flush();
    }
    // Chaque instruction du bloc est convertie à part : une erreur ne cache pas les suivantes
    while (p < T.length) {
      const l0 = pk().line, n0 = nets.length, sv = p;
      curLine = l0;
      // Limites de l'instruction (ou du IF complet)
      let depth = 0, e = p;
      while (e < T.length) { const t = T[e++]; if (t.v === 'IF') depth++; if (t.v === 'END_IF') { depth--; if (depth <= 0) { if (T[e] && T[e].v === ';') e++; break; } } if (t.v === ';' && depth <= 0) break; }
      const tail = T.splice(e);
      try {
        p = sv; stmts([], []);
      } catch (x) {
        if (!(x instanceof Fail)) { T.push(...tail); throw x; }
        nets.length = n0;
        bad.push({ line: l0, why: x.why });
      }
      T.push(...tail);
      p = e;
      lastLine = T[p - 1] ? T[p - 1].line : l0;
    }
    if (bad.length) return { bad };
    const over = atOver(nets);
    if (over) return { bad: [{ line: (nets[Math.min(over.net, nets.length - 1)] || {}).line || 0, why: over.why }] };
    return { nets: atCleanNets(nets) };
  }
  // ---------- Atelier : éditeur de réseaux, en schéma à contacts (LAD) ou en logigramme (FBD) ----------
  // Le même modèle sert aux deux langages : un réseau est une suite d'éléments en série (avec des branches
  // parallèles) qui commande une ou plusieurs sorties. On sélectionne un élément, puis on choisit une instruction :
  // elle se place après la sélection. Les réglages de l'élément choisi sont dans la barre de propriétés.
  const AT_SVGNS = 'http://www.w3.org/2000/svg';
  function atSv(tag, attrs, parent, text) {
    const e = document.createElementNS(AT_SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, String(attrs[k])));
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const LCW = 104, LRH = 76, LWY = 40; // largeur d'un élément, hauteur d'une ligne, hauteur du fil dans la ligne
  // Largeur d'un élément : une case, ou plus si son nom (DB_LIGNE.M.MARCHE) n'y tient pas ; une comparaison garde la place de ses valeurs
  const atNw = (v, more) => Math.round(String(v || '').length * 7.3 + more);
  const atLw = (e) => Math.max(LCW, e.k === 'not' ? 0 : e.k === 'cmp' ? atNw(String(e.a || '').length > String(e.b || '').length ? e.a : e.b, 58) : atNw(e.v, 16));
  // Place ajoutée devant une sortie : nom de bobine large, ou longs paramètres à gauche d'une boîte
  // Largeur d'une boîte : celle de son titre, ou de ses deux colonnes de broches (les noms d'un bloc appelé vont jusqu'à 24 lettres)
  const atBoxW = (o) => {
    if (o.f !== 'CALL') return 120;
    const ps = atCallParams(o), ins = ['EN'].concat(ps.filter((d) => d.s !== 'OUT').map((d) => d.n)), outs = ps.filter((d) => d.s === 'OUT').map((d) => d.n);
    // l'entrée k est une ligne plus bas que la sortie k : seules celles d'une même ligne se gênent
    const pair = ins.reduce((m, n, k) => Math.max(m, (n.length + (outs[k] || '').length) * 6.8 + (outs[k] ? 26 : 14)), 0);
    return Math.ceil(Math.max(120, String(o.b || '').length * 8.2 + 16, String(o.i || '').length * 7.4, pair));
  };
  const atOutPad = (o) => (o.k !== 'box' ? Math.max(0, atNw(o.v, 16) - LCW) : Math.max(0, ...Object.keys(o.p || {}).map((n) => (atIsOutPin(o, n) ? 0 : Math.round(String(o.p[n] || '').length * 6.8) - 52))));
  const atIsOutPin = (o, n) => (o.f === 'CALL' ? atCallParams(o).some((d) => d.n === n && d.s === 'OUT') : (AT_BOX[o.f] ? AT_BOX[o.f].outs : []).indexOf(n) >= 0);
  // { net } | { net, path } | { net, out } | { net, gate: { l, e } } : porte & du logigramme, faite des éléments 0 à e de la
  // liste de chemin l (gate.pin : porte qui reçoit aussi le courant d'avant un groupe, non modifiable directement)
  // | { net, at: { l, i } } : point d'insertion posé sur un fil, avant l'élément de rang i de la liste de chemin l
  let atSel = null;
  // Zone touchable d'un fil : la toucher y pose le point d'insertion (la prochaine instruction s'y place)
  function atInsZone(g, x, y, w, h, l, i, onPick) {
    const r = atSv('rect', { x, y, width: w, height: h, class: 'ins-hit', 'data-at': l.join(',') + '|' + i }, g);
    atSv('title', null, r, 'Touchez ce fil, puis une instruction : elle se place ici');
    r.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ at: { l, i } }); });
  }
  // Repère du point d'insertion choisi
  const atInsIs = (l, i) => !!(atSel && atSel.net === atNetCur && atSel.at && atSel.at.i === i && atSamePath(atSel.at.l, l));
  function atInsMark(g, x, y) {
    const m = atSv('g', { class: 'ins-mark', 'pointer-events': 'none' }, g);
    atSv('circle', { cx: x, cy: y, r: 8 }, m); atSv('text', { x, y: y + 4.5, class: 'mid' }, m, '+');
  }
  const atSamePath = (a, b) => a && b && a.length === b.length && a.every((x, k) => x === b[k]);

  // Liste qui contient l'élément au chemin p, et sa place : [i] = s[i] ; [i, b, j] = s[i].br[b][j]...
  function atListOf(nt, p) {
    let list = nt.s;
    for (let k = 0; k < p.length - 1; k += 2) { const e = list[p[k]]; if (!e || e.k !== 'par') return null; list = e.br[p[k + 1]]; if (!list) return null; }
    return { list, idx: p[p.length - 1] };
  }
  const atElemAt = (nt, p) => { const r = atListOf(nt, p); return r ? r.list[r.idx] : null; };

  // ---------- Taille et dessin LAD ----------
  function atLsize(list) {
    let w = 0, h = 1;
    list.forEach((e) => { if (e.k === 'par') { const s2 = e.br.map(atLsize); w += Math.max(...s2.map((x) => x.w)); h = Math.max(h, s2.reduce((a, x) => a + x.h, 0)); } else { w += atLw(e) / LCW; } });
    return { w, h };
  }
  const AT_BOX_ROWS = (o) => (o.k !== 'box' ? 1 : o.f === 'CALL' ? Math.max(2, Math.ceil((atCallParams(o).length + 2) * 22 / LRH)) : 2);
  function atCallParams(o) { const b = atProj.blocks.find((x) => x.name === o.b); return b ? b.iface.filter((d) => d.s !== 'STAT' && d.s !== 'TEMP') : []; }

  // live : { val(opnd) → nombre|null, edge(k) → bool|null } ou null hors visualisation
  function atLflow(list, pin, live, path, st) {
    let p = pin;
    list.forEach((e, i) => {
      const me = path.concat([i]);
      if (e.k === 'par') {
        let any = false;
        e.br.forEach((b, bi) => { if (atLflow(b, p, live, me.concat([bi]), st)) any = true; });
        st.set(me.join(','), { pin: p, pout: any }); p = any; return;
      }
      let out2 = p;
      if (live) {
        if (e.k === 'not') out2 = !p;
        else if (e.k === 'p' || e.k === 'n') { st.edge++; const q = live.edge(st.edge); out2 = p && !!q; }
        else if (e.k === 'cmp') {
          const a = live.val(e.a), b = live.val(e.b);
          const r = a == null || b == null ? false : { '==': a === b, '<>': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[e.op];
          out2 = p && r;
        } else { const v = live.val(e.v); out2 = p && (v == null ? false : e.k === 'nc' ? !v : !!v); }
      }
      st.set(me.join(','), { pin: p, pout: out2 }); p = out2;
    });
    return p;
  }
  function atLdraw(g, list, x, y, W, path, st, live, onPick) {
    let cx = x;
    const on = (k) => (live ? (st.get(k) || {}) : {});
    list.forEach((e, i) => {
      const me = path.concat([i]), key = me.join(','), s0 = on(key);
      const sel = atSel && atSel.net === atNetCur && atSel.path && atSamePath(atSel.path, me);
      if (e.k === 'par') {
        const sizes = e.br.map(atLsize), w = Math.max(...sizes.map((z) => z.w));
        let by = y;
        const gp = atSv('g', { class: 'lad-par' + (sel ? ' sel' : ''), 'data-p': key }, g);
        e.br.forEach((b, bi) => {
          const bon = live && s0.pin;
          if (bi > 0) atSv('line', { x1: cx, y1: y + LWY, x2: cx, y2: by + LWY, class: 'w' + (bon ? ' on' : '') }, g);
          const bw = sizes[bi].w;
          atLdraw(g, b, cx, by, bw, me.concat([bi]), st, live, onPick);
          const bend = live && (atLflowEnd(st, me.concat([bi]), b, s0.pin));
          if (bw < w - 0.005) atSv('line', { x1: cx + bw * LCW, y1: by + LWY, x2: cx + w * LCW, y2: by + LWY, class: 'w' + (bend ? ' on' : '') }, g);
          if (bi > 0) atSv('line', { x1: cx + w * LCW, y1: y + LWY, x2: cx + w * LCW, y2: by + LWY, class: 'w' + (bend ? ' on' : '') }, g);
          by += sizes[bi].h * LRH;
        });
        // Poignée de la branche : toucher le nœud de gauche sélectionne tout le groupe parallèle
        const hd = atSv('circle', { cx, cy: y + LWY, r: 7, class: 'lad-node' }, gp);
        hd.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: me }); });
        cx += w * LCW; return;
      }
      const x0 = cx, ew = atLw(e); cx += (ew - LCW) / 2; // le symbole reste au milieu de sa case ; les fils vont d'un bord à l'autre
      const ge = atSv('g', { class: 'lad-el' + (sel ? ' sel' : '') + (live && s0.pout ? ' on' : ''), 'data-p': key }, g);
      atSv('rect', { x: x0 + 2, y: y + 2, width: ew - 4, height: LRH - 4, rx: 6, class: 'hit' }, ge);
      const win = live && s0.pin, wout = live && s0.pout, wy = y + LWY;
      atSv('line', { x1: x0, y1: wy, x2: cx + 36, y2: wy, class: 'w' + (win ? ' on' : '') }, ge);
      atSv('line', { x1: cx + 68, y1: wy, x2: x0 + ew, y2: wy, class: 'w' + (wout ? ' on' : '') }, ge);
      if (e.k === 'cmp') {
        atSv('rect', { x: cx + 30, y: wy - 16, width: 44, height: 32, rx: 3, class: 'sym' }, ge);
        atSv('text', { x: cx + 52, y: wy + 5, class: 'op mid' }, ge, e.op === '==' ? '=' : e.op);
        atSv('text', { x: cx + LCW / 2, y: y + 13, class: 'opnd mid' + (e.a ? '' : ' miss') }, ge, e.a || '<??.?>');
        atSv('text', { x: cx + LCW / 2, y: wy + 31, class: 'opnd mid' + (e.b ? '' : ' miss') }, ge, e.b || '<??.?>');
        if (live) { const a = live.val(e.a), b = live.val(e.b); atSv('text', { x: x0 + ew - 4, y: y + 13, class: 'lv end' }, ge, a == null ? '' : String(a)); atSv('text', { x: x0 + ew - 4, y: wy + 31, class: 'lv end' }, ge, b == null ? '' : String(b)); }
        atSv('line', { x1: cx + 36, y1: wy, x2: cx + 30, y2: wy, class: 'w' }, ge); atSv('line', { x1: cx + 74, y1: wy, x2: cx + 68, y2: wy, class: 'w' }, ge);
      } else {
        atSv('line', { x1: cx + 38, y1: wy - 14, x2: cx + 38, y2: wy + 14, class: 'sym' }, ge);
        atSv('line', { x1: cx + 66, y1: wy - 14, x2: cx + 66, y2: wy + 14, class: 'sym' }, ge);
        if (e.k === 'nc') atSv('line', { x1: cx + 43, y1: wy + 12, x2: cx + 61, y2: wy - 12, class: 'sym' }, ge);
        if (e.k === 'p' || e.k === 'n') atSv('text', { x: cx + 52, y: wy + 5, class: 'op mid' }, ge, e.k.toUpperCase());
        if (e.k === 'not') atSv('text', { x: cx + 52, y: wy + 4, class: 'op mid sm' }, ge, 'NOT');
        if (e.k !== 'not') atSv('text', { x: cx + LCW / 2, y: y + 15, class: 'opnd mid' + (e.v ? '' : ' miss') }, ge, e.v || '<??.?>');
        if (live && e.k !== 'not') { const v = live.val(e.v); if (v != null && !(v === 0 || v === 1)) atSv('text', { x: cx + LCW / 2, y: wy + 30, class: 'lv mid' }, ge, String(v)); }
      }
      atTip(ge, e.k === 'cmp' ? [e.a, e.b] : [e.v]);
      ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: me }); });
      cx = x0 + ew;
    });
    if (cx < x + W * LCW - 0.5) atSv('line', { x1: cx, y1: y + LWY, x2: x + W * LCW, y2: y + LWY, class: 'w' + (live && atLflowEndList(st, path, list) ? ' on' : '') }, g);
    // Points d'insertion (au-dessus des éléments, mais à l'écart de leur symbole et de la poignée d'un groupe parallèle) :
    // au début de la liste, entre deux éléments, et au bout du réseau. Dans l'atelier seulement (pas dans l'onglet Ladder).
    if (atOpen && onPick && list.length) {
      const wy = y + LWY, root = !path.length;
      let bx = x;
      list.forEach((e, i) => {
        const prevPar = i > 0 && list[i - 1].k === 'par';
        if (i === 0) { if (e.k !== 'par') { const zx = root ? 0 : x + 8, zw = root ? 30 : 26; atInsZone(g, zx, wy - 22, zw, 44, path, 0, onPick); if (atInsIs(path, 0)) atInsMark(g, zx + zw / 2 + (root ? 6 : 0), wy); } }
        else {
          const zx = e.k === 'par' ? bx - 36 : prevPar ? bx - 6 : bx - 22, zw = e.k === 'par' ? 28 : prevPar ? 28 : 44;
          atInsZone(g, zx, wy - 22, zw, 44, path, i, onPick); if (atInsIs(path, i)) atInsMark(g, zx + zw / 2, wy);
        }
        bx += e.k === 'par' ? Math.max(...e.br.map((b2) => atLsize(b2).w)) * LCW : atLw(e);
      });
      if (root) { const prevPar = list[list.length - 1].k === 'par', zx = prevPar ? bx - 6 : bx - 22, zw = prevPar ? 28 : 44; atInsZone(g, zx, wy - 22, zw, 44, path, list.length, onPick); if (atInsIs(path, list.length)) atInsMark(g, zx + zw / 2, wy); }
    }
  }
  // Courant à la sortie d'une liste (fin de branche)
  function atLflowEndList(st, path, list) { if (!list.length) { const k = path.join(','); return k ? false : false; } const r = st.get(path.concat([list.length - 1]).join(',')); return r ? r.pout : false; }
  function atLflowEnd(st, path, list, pin) { if (!list.length) return pin; const r = st.get(path.concat([list.length - 1]).join(',')); return r ? r.pout : false; }

  let atBoxH = 0; // hauteur de la dernière boîte dessinée (le LOG range la sortie suivante juste dessous)
  function atLout(g, o, x, y, rlo, live, onPick, k) {
    const sel = atSel && atSel.net === atNetCur && atSel.out === k, ge = atSv('g', { class: 'lad-out' + (sel ? ' sel' : '') + (live && rlo ? ' on' : ''), 'data-o': k }, g), wy = y + LWY;
    ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ out: k }); });
    const pad = atOutPad(o), xl = x; // xl : bord gauche, où le fil arrive
    if (o.k !== 'box') {
      x += pad / 2;
      atSv('rect', { x: xl + 2, y: y + 2, width: LCW + pad - 4, height: LRH - 4, rx: 6, class: 'hit' }, ge);
      atSv('line', { x1: xl, y1: wy, x2: x + 36, y2: wy, class: 'w' + (live && rlo ? ' on' : '') }, ge);
      atSv('path', { d: 'M' + (x + 44) + ' ' + (wy - 13) + ' Q' + (x + 34) + ' ' + wy + ' ' + (x + 44) + ' ' + (wy + 13), class: 'sym' }, ge);
      atSv('path', { d: 'M' + (x + 60) + ' ' + (wy - 13) + ' Q' + (x + 70) + ' ' + wy + ' ' + (x + 60) + ' ' + (wy + 13), class: 'sym' }, ge);
      const t = { coil: '', ncoil: '/', set: 'S', reset: 'R' }[o.k];
      if (t) atSv('text', { x: x + 52, y: wy + 5, class: 'op mid' }, ge, t);
      atSv('text', { x: x + 52, y: y + 15, class: 'opnd mid' + (o.v ? '' : ' miss') }, ge, o.v || '<??.?>');
      atTip(ge, [o.v]);
      if (live) { const v = live.val(o.v); atSv('circle', { cx: x + 90, cy: wy, r: 4, class: 'lamp' + (v ? ' on' : '') }, ge); }
      return 1;
    }
    const spec = AT_BOX[o.f], ins = o.f === 'CALL' ? atCallParams(o).filter((d) => d.s !== 'OUT').map((d) => d.n) : spec.ins;
    const outs = o.f === 'CALL' ? atCallParams(o).filter((d) => d.s === 'OUT').map((d) => d.n) : (spec.q ? ['Q'] : []).concat(spec.outs);
    const rows = Math.max(ins.length + 1, outs.length + 1), bh = 26 + rows * 22, bx = x + 70 + pad, bw = atBoxW(o);
    atBoxH = bh;
    atSv('rect', { x: x + 2, y: y + 2, width: 2 * LCW + 60 + pad + bw - 120, height: Math.max(LRH, bh + 26) - 4, rx: 6, class: 'hit' }, ge);
    atSv('line', { x1: x, y1: wy, x2: bx, y2: wy, class: 'w' + (live && rlo ? ' on' : '') }, ge);
    atSv('rect', { x: bx, y: wy - 18, width: bw, height: bh, rx: 3, class: 'box' }, ge);
    const title = o.f === 'CALL' ? (o.b || '???') : o.f === 'CALC' ? 'CALCULATE' : o.f;
    atSv('text', { x: bx + bw / 2, y: wy - 24, class: 'opnd mid' + ((o.f === 'CALL' && !o.b) || (spec.inst && !o.i) ? ' miss' : '') }, ge, spec.inst || (o.f === 'CALL' && atBlockKind(o.b) === 'FB') ? (o.i || '<instance>') : '');
    atSv('text', { x: bx + bw / 2, y: wy - 3, class: 'op mid' }, ge, title);
    atSv('text', { x: bx + 6, y: wy + 19, class: 'pin' }, ge, spec.inst ? (o.f === 'CTU' ? 'CU' : o.f === 'CTD' ? 'CD' : 'IN') : 'EN');
    ins.forEach((n2, j) => {
      const py = wy + 19 + (j + 1) * 22;
      atSv('text', { x: bx + 6, y: py, class: 'pin' }, ge, n2);
      atSv('line', { x1: bx - 10, y1: py - 4, x2: bx, y2: py - 4, class: 'w' }, ge);
      atSv('text', { x: bx - 12, y: py, class: 'pv end' + (o.p[n2] ? '' : ' miss') }, ge, o.p[n2] || '…');
    });
    outs.forEach((n2, j) => {
      const py = wy + 19 + j * 22, v = n2 === 'Q' ? o.q : o.p[n2];
      atSv('text', { x: bx + bw - 6, y: py, class: 'pin end' }, ge, n2);
      atSv('line', { x1: bx + bw, y1: py - 4, x2: bx + bw + 10, y2: py - 4, class: 'w' }, ge);
      atSv('text', { x: bx + bw + 12, y: py, class: 'pv' }, ge, v || '');
      if (live && v) { const lv = live.val(v); if (lv != null) atSv('text', { x: bx + bw + 12, y: py + 12, class: 'lv' }, ge, String(lv)); }
    });
    if (live && spec.inst && o.i) { const q = live.val(o.i + '.Q'); atSv('circle', { cx: bx + bw - 30, cy: wy + 15, r: 4, class: 'lamp' + (q ? ' on' : '') }, ge); }
    return Math.ceil((bh + 26) / LRH);
  }
  const atBlockKind = (n) => { const b = atProj && atProj.blocks.find((x) => x.name === n); return b ? b.kind : ''; };

  // ---------- Logigramme (FBD) : le même réseau dessiné en boîtes & / >=1, à la façon de STEP 7 et de TIA Portal ----------
  // Tous les fils sont droits : la sortie d'une boîte est à la hauteur de sa dernière entrée, et une boîte qui en
  // alimente une autre se range à la hauteur de la broche où elle arrive. Seul le départ vers plusieurs sorties descend.
  // Nœud : { t: 'leaf', v, neg, path } | { t: 'and'|'or'|'xor', ch, neg, path } | { t: 'box', label, ch, labels, path }
  // Une porte & n'est pas un élément du modèle : c'est une suite d'éléments en série. Elle porte gl (chemin de sa liste),
  // ge (rang de son dernier élément), gr (étendue [de, à] de chacune de ses entrées dans la liste) et gpin (elle contient
  // le courant d'avant le groupe : on ne peut pas la changer seule).
  // neg : signal inversé à l'arrivée (rond sur la broche qui le reçoit) ; np : le NOT d'où vient ce rond, s'il y en a un
  // pin : le courant qui arrive (nœud déjà construit) ; ec : rang des fronts dans le réseau, dans l'ordre du modèle.
  // Comme dans le texte produit, un NOT inverse le courant qui lui arrive : les branches d'un groupe parallèle qui
  // contient un NOT partent donc du courant d'avant le groupe, redessiné devant chacune d'elles.
  function atFnode(list, path, pin, ec) {
    let acc = pin || null;
    const pinned = !!pin;
    if (pin) pin.gpin = true;
    list.forEach((e, i) => {
      const me = path.concat([i]);
      if (e.k === 'not') { if (acc) acc = Object.assign({}, acc, { neg: !acc.neg, np: me, path: acc.path || me }); else acc = { t: 'leaf', v: 'TRUE', neg: true, path: me }; return; }
      let n;
      if (e.k === 'no' || e.k === 'nc') n = { t: 'leaf', v: e.v, neg: e.k === 'nc', path: me };
      else if (e.k === 'p' || e.k === 'n') n = { t: 'box', label: e.k.toUpperCase(), ch: [{ t: 'leaf', v: e.v, path: me }], labels: [''], path: me, ei: ++ec.n };
      else if (e.k === 'cmp') n = { t: 'box', label: e.op === '==' ? 'CMP ==' : 'CMP ' + e.op, ch: [{ t: 'leaf', v: e.a, path: me }, { t: 'leaf', v: e.b, path: me }], labels: ['IN1', 'IN2'], path: me };
      else if (e.k === 'par') {
        const t = e.x ? 'xor' : 'or';
        if (acc && e.br.some(atHasNot)) { const p0 = JSON.stringify(acc); acc = { t, ch: e.br.map((b, bi) => atFnode(b, me.concat([bi]), JSON.parse(p0), ec)), path: me }; return; }
        n = { t, ch: e.br.map((b, bi) => atFnode(b, me.concat([bi]), null, ec)), path: me };
      }
      if (!acc) acc = n;
      else if (acc.t === 'and' && !acc.neg) { acc.ch.push(n); if (!acc.gpin) { acc.ge = i; acc.gr.push([i, i]); } }
      else acc = { t: 'and', ch: [acc, n], gl: path, ge: i, gr: [[0, i - 1], [i, i]], gpin: pinned };
    });
    return acc || { t: 'leaf', v: 'TRUE', neg: false, path: null };
  }
  // Point d'insertion juste après ce que couvre un nœud (porte, boîte) : { l, i }, ou null (copie du courant d'avant un groupe)
  const atFafter = (n) => (n.gpin ? null : n.t === 'and' ? (n.gl ? { l: n.gl, i: n.ge + 1 } : null) : n.path && n.t !== 'leaf' ? { l: n.path.slice(0, -1), i: n.path[n.path.length - 1] + 1 } : null);
  // F_ROW : une entrée (44 px, pour le doigt) ; F_BOX : une boîte et son fil de sortie ; F_GAP : fil entre deux boîtes ;
  // F_STUB : fil d'une entrée ; F_CH : largeur d'un caractère ; F_HEAD, F_FOOT : boîte au-dessus de la première broche
  // et sous la dernière ; F_OW : boîte d'une affectation
  const F_ROW = 44, F_BW = 54, F_BOX = 64, F_GAP = 24, F_STUB = 14, F_CH = 7.4, F_HEAD = 30, F_FOOT = 16, F_OW = 56;
  const atFname = (v) => v || '<??.?>';
  // Mesure un nœud : w (largeur), h (hauteur de sa bande), o (hauteur de sa sortie dans la bande), hd (place du titre)
  function atFsize(n) {
    if (n.t === 'leaf') { n.w = F_STUB + 10 + Math.max(3, atFname(n.v).length) * F_CH; n.h = F_ROW; n.o = F_ROW / 2; return n; }
    n.ch.forEach(atFsize);
    const last = n.ch[n.ch.length - 1];
    n.hd = Math.max(0, F_HEAD + 6 - n.ch[0].o); // 6 px d'air au-dessus de la boîte
    n.h = n.hd + n.ch.reduce((a, c) => a + c.h, 0);
    n.o = n.h - last.h + last.o;
    n.w = F_BOX + Math.max(...n.ch.map((c) => c.w + (c.t === 'leaf' ? 0 : F_GAP)));
    return n;
  }
  // Valeur d'un nœud en visualisation (null : inconnue). rv : sur son fil ; lv : après le rond d'inversion.
  function atFval(n, live, st) {
    let v;
    if (n.t === 'leaf') { v = n.v === 'TRUE' ? 1 : live.val(n.v); v = v == null ? null : !!v; }
    else if (n.t === 'box') {
      if (n.label === 'P' || n.label === 'N') { atFval(n.ch[0], live, st); v = !!live.edge(st.base + n.ei); }
      else { const a = live.val(n.ch[0].v), b = live.val(n.ch[1].v), op = n.label.slice(4); v = a == null || b == null ? null : { '==': a === b, '<>': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[op]; }
    } else { const vs = n.ch.map((c) => atFval(c, live, st)); v = n.t === 'and' ? vs.every((x) => x) : n.t === 'xor' ? vs.filter((x) => x).length % 2 === 1 : vs.some((x) => x); }
    n.rv = v;
    if (v != null && n.neg) v = !v;
    n.lv = v; return v;
  }
  // Rond d'inversion sur la broche en (x, y). S'il vient d'un NOT, le toucher choisit ce NOT (pour le supprimer).
  function atFneg(g, x, y, n, onPick) {
    const own = !!n.np, sel = own && atSel && atSel.net === atNetCur && atSel.path && atSamePath(atSel.path, n.np);
    const ge = atSv('g', { class: 'fbd-not' + (sel ? ' sel' : '') }, g);
    if (own) atSv('circle', { cx: x - 5, cy: y, r: n.t === 'leaf' ? 14 : 22, class: 'hit' }, ge); // plus petit sur une entrée, pour lui laisser sa place
    atSv('circle', { cx: x - 5, cy: y, r: 5, class: 'neg' }, ge);
    if (own) ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.np }); });
    else ge.setAttribute('pointer-events', 'none');
  }
  // Dessine un nœud mesuré ; xr = bord droit (sa sortie), yt = haut de sa bande. Rend l'ordonnée de la sortie.
  function atFdraw(g, n, xr, yt, live, onPick) {
    const cls = (v) => 'w' + (live && v ? ' on' : ''), cur = (p) => !!(atSel && atSel.net === atNetCur && atSel.path && p && atSamePath(atSel.path, p));
    if (n.t === 'leaf') {
      const y = yt + n.o, ge = atSv('g', { class: 'fbd-leaf' + (cur(n.path) ? ' sel' : '') }, g);
      atSv('rect', { x: xr - n.w, y: yt, width: n.w - 2, height: F_ROW, rx: 4, class: 'hit' }, ge);
      atSv('text', { x: xr - F_STUB - 4, y: y + 4, class: 'opnd end' + (n.v ? '' : ' miss') }, ge, atFname(n.v));
      atSv('line', { x1: xr - F_STUB, y1: y, x2: xr, y2: y, class: cls(n.rv) }, ge);
      if (live && n.v && n.v !== 'TRUE') { const v = live.val(n.v); if (v != null && !(v === 0 || v === 1) && String(v) !== n.v) atSv('text', { x: xr - F_STUB - 4, y: y + 17, class: 'lv end' }, ge, String(v)); }
      atTip(ge, [n.v]);
      if (n.path) ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.path }); });
      return y;
    }
    const bx = xr - F_BOX, pins = [];
    let cy = yt + n.hd;
    n.ch.forEach((c) => {
      const leaf = c.t === 'leaf', yo = atFdraw(g, c, leaf ? bx : bx - F_GAP, cy, live, onPick);
      if (!leaf) {
        atSv('line', { x1: bx - F_GAP, y1: yo, x2: bx, y2: yo, class: cls(c.rv) }, g);
        const at = atOpen && atFafter(c);
        if (at) { atInsZone(g, bx - F_GAP - 6, yo - 18, F_GAP + 2, 36, at.l, at.i, onPick); if (atInsIs(at.l, at.i)) atInsMark(g, bx - F_GAP / 2 - 5, yo); }
      }
      pins.push(yo); cy += c.h;
    });
    const top = pins[0] - F_HEAD, oy = pins[pins.length - 1], title = n.t === 'and' ? '&' : n.t === 'or' ? '>=1' : n.t === 'xor' ? 'X' : n.label;
    const gsel = n.t === 'and' && !n.gpin && !!(atSel && atSel.net === atNetCur && atSel.gate && !atSel.gate.pin && atSamePath(atSel.gate.l, n.gl) && atSel.gate.e === n.ge);
    const ge = atSv('g', { class: 'fbd-box' + (n.t === 'and' ? ' fbd-gate' : '') + (gsel || (n.t !== 'and' && cur(n.path)) ? ' sel' : '') }, g);
    atSv('rect', { x: bx, y: top, width: F_BW, height: oy + F_FOOT - top, rx: 3, class: 'box' }, ge);
    atSv('text', { x: bx + F_BW / 2, y: top + 17, class: 'op mid' + (title.length > 3 ? ' sm' : '') }, ge, title);
    if (n.labels) n.labels.forEach((t, j) => { if (t) atSv('text', { x: bx + 5, y: pins[j] + 4, class: 'pin sm' }, ge, t); });
    atSv('line', { x1: bx + F_BW, y1: oy, x2: xr, y2: oy, class: cls(n.rv) }, ge);
    if (n.t === 'and') ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ gate: n.gpin ? { pin: 1 } : { l: n.gl, e: n.ge } }); });
    else if (n.path) ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ path: n.path }); });
    if (n.t === 'and' || n.t === 'or' || n.t === 'xor') atSv('title', null, ge, { and: 'Porte & (ET)', or: 'Porte >=1 (OU)', xor: 'Porte X (OU exclusif)' }[n.t] + ' : touchez-la pour la changer');
    n.ch.forEach((c, j) => { if (c.neg) atFneg(g, bx, pins[j], c, onPick); });
    return oy;
  }
  // Dessine une sortie dont la broche d'entrée est en (x, py) ; neg : nœud inversé qui l'alimente (rond sur la broche).
  // Rend la hauteur occupée sous la broche.
  function atFout(g, o, x, py, live, rlo, neg, onPick, k) {
    const sel = atSel && atSel.net === atNetCur && atSel.out === k, ge = atSv('g', { class: 'fbd-out' + (sel ? ' sel' : '') }, g);
    ge.addEventListener('click', (ev) => { ev.stopPropagation(); onPick({ out: k }); });
    if (o.k !== 'box') {
      const name = atFname(o.v), tw = name.length * F_CH, wide = tw > F_OW + 24;
      atSv('rect', { x: x - 10, y: py - 36, width: Math.max(F_OW + 36, tw + 8), height: 56, rx: 4, class: 'hit' }, ge);
      atSv('text', { x: wide ? x - 6 : x + F_OW / 2, y: py - 22, class: 'opnd' + (wide ? '' : ' mid') + (o.v ? '' : ' miss') }, ge, name);
      atSv('rect', { x, y: py - 16, width: F_OW, height: 32, rx: 3, class: 'box' }, ge);
      atSv('text', { x: x + F_OW / 2, y: py + 5, class: 'op mid' }, ge, { coil: '=', ncoil: '/=', set: 'S', reset: 'R' }[o.k]);
      if (live) { const v = live.val(o.v); atSv('circle', { cx: x + F_OW + 13, cy: py, r: 4, class: 'lamp' + (v ? ' on' : '') }, ge); }
      atTip(ge, [o.v]);
      if (neg) atFneg(g, x, py, neg, onPick);
      return 24;
    }
    // Les boîtes (temporisations, compteurs, calculs, appels) ont le même dessin qu'en LAD
    atLout(g, o, x, py - LWY, rlo, live, onPick, k);
    if (neg) atFneg(g, x + 70, py, neg, onPick);
    return atBoxH - 12;
  }

  // ---------- Un réseau dans la page ----------
  // Réseau en cours de dessin : l'élément choisi n'est mis en avant que dans son propre réseau
  let atNetCur = -1;
  function atNetSvg(b, nt, k, live, st) {
    atNetCur = k;
    const lad = b.lang === 'LAD', svg = atSv('svg', { class: 'net-svg', role: 'img', 'aria-label': 'Réseau ' + (k + 1) });
    const g = atSv('g', null, svg);
    const pick = (what) => { atSel = Object.assign({ net: k }, what); atRender(); };
    svg.addEventListener('click', () => { atSel = { net: k }; atRender(); });
    atDropTarget(svg, k);
    let W, H;
    if (lad) {
      const sz = atLsize(nt.s), sw = Math.max(sz.w, nt.s.length ? 0 : 1);
      atSv('line', { x1: 8, y1: 4, x2: 8, y2: Math.max(sz.h, 1) * LRH, class: 'rail' }, g);
      const rlo = live ? atLflow(nt.s, true, live, [], st) : false;
      atLdraw(g, nt.s, 8, 0, sw, [], st, live, pick);
      if (!nt.s.length) { const hint = atSv('text', { x: 20, y: LWY - 8, class: 'hintsvg' }, g, nt.o.length ? '' : 'Réseau vide : choisissez une instruction'); hint.addEventListener('click', () => pick({})); }
      let ox = 8 + sw * LCW, oy = 0, rows = Math.max(sz.h, 1);
      const xs = ox + 24;
      atSv('line', { x1: ox, y1: LWY, x2: xs, y2: LWY, class: 'w' + (live && rlo ? ' on' : '') }, g);
      nt.o.forEach((o, j) => {
        if (j > 0) atSv('line', { x1: xs, y1: LWY, x2: xs, y2: oy + LWY, class: 'w' + (live && rlo ? ' on' : '') }, g);
        oy += atLout(g, o, xs, oy, rlo, live, pick, j) * LRH;
      });
      if (!nt.o.length) atSv('text', { x: xs + 8, y: LWY + 5, class: 'hintsvg' }, g, '→ ajoutez une bobine ou une boîte');
      rows = Math.max(rows, Math.ceil(oy / LRH));
      const outW = (o) => (o.k === 'box' ? 86 + atBoxW(o) + Math.max(0, ...[o.q].concat(Object.keys(o.p || {}).filter((n) => atIsOutPin(o, n)).map((n) => o.p[n])).map((v) => String(v || '').length * 6.8)) : LCW) + atOutPad(o);
      W = Math.ceil(xs + Math.max(2 * LCW + 180, ...nt.o.map(outW)) + (nt.o.some(atOutPad) ? 12 : 0)); H = rows * LRH + 8;
    } else {
      const root = atFsize(atFnode(nt.s, [], null, { n: 0 }));
      let rlo = false;
      if (live) { st.base = st.edge; rlo = atFval(root, live, st); st.edge = st.base + atEdges(nt.s); }
      // Place au-dessus de la broche de la première sortie (son nom, ou celui de son instance)
      const top = Math.max(4, (nt.o.length && nt.o[0].k === 'box' ? 46 : 40) - root.o), xr = 12 + root.w, xs = xr + 22, xo = xs + 16;
      let low = top + root.h, right = nt.o.length ? xo : xs + 270;
      if (!nt.s.length && !nt.o.length) atSv('text', { x: 14, y: top + root.o + 4, class: 'hintsvg' }, g, 'Réseau vide : choisissez une instruction');
      else {
        const gw = atSv('g', null, g), wc = 'w' + (live && root.rv ? ' on' : ''), pins = []; // les fils, sous les ronds d'inversion
        const oy = atFdraw(g, root, xr, top, live, pick);
        let py = oy, yb = 0;
        nt.o.forEach((o, j) => {
          if (j > 0) py = yb + (o.k === 'box' ? 46 : 40);
          pins.push(py);
          yb = py + atFout(g, o, xo, py, live, rlo, root.neg ? root : null, pick, j);
          const names = o.k === 'box' ? [o.q].concat(Object.keys(o.p).map((n2) => o.p[n2])) : [o.v];
          const len = Math.max(...names.map((v) => String(v || '').length));
          right = Math.max(right, o.k === 'box' ? xo + 86 + atBoxW(o) + atOutPad(o) + Math.max(64, len * 6.8) : xo + Math.max(F_OW + 30, len * F_CH + 6));
        });
        atSv('line', { x1: xr, y1: oy, x2: nt.o.length ? xo : xs, y2: oy, class: wc }, gw);
        if (atOpen && nt.s.length) { atInsZone(g, xr + 1, oy - 18, xs - xr + 4, 36, [], nt.s.length, pick); if (atInsIs([], nt.s.length)) atInsMark(g, xr + 12, oy); }
        if (pins.length > 1) atSv('line', { x1: xs, y1: oy, x2: xs, y2: pins[pins.length - 1], class: wc }, gw);
        pins.forEach((p, j) => {
          if (j > 0) atSv('line', { x1: xs, y1: p, x2: xo, y2: p, class: wc }, gw);
          if (j < pins.length - 1) atSv('circle', { cx: xs, cy: p, r: 3.5, class: 'dot' + (live && root.rv ? ' on' : '') }, gw);
        });
        if (!nt.o.length) atSv('text', { x: xs + 8, y: oy + 4, class: 'hintsvg' }, g, '→ ajoutez une affectation ou une boîte');
        low = Math.max(low, yb);
      }
      W = right + 10; H = low + 8;
    }
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    return svg;
  }

  // ---------- Glisser une instruction de la liste vers un réseau (souris) ----------
  let atDragInstr = null;
  function atDropTarget(svg, k) {
    svg.addEventListener('dragover', (ev) => { if (atDragInstr) { ev.preventDefault(); svg.classList.add('drop'); } });
    svg.addEventListener('dragleave', () => svg.classList.remove('drop'));
    svg.addEventListener('drop', (ev) => {
      ev.preventDefault(); svg.classList.remove('drop');
      if (!atDragInstr) return;
      const tg = ev.target.closest ? ev.target.closest('[data-at],[data-p],[data-o]') : null;
      atSel = { net: k };
      if (tg && tg.dataset.at != null) { const q = tg.dataset.at.split('|'); atSel.at = { l: q[0] ? q[0].split(',').map(Number) : [], i: Number(q[1]) }; atInsert(atDragInstr); atDragInstr = null; return; }
      if (tg && tg.dataset.p != null) atSel.path = tg.dataset.p.split(',').map(Number);
      else if (tg && tg.dataset.o != null) atSel.out = Number(tg.dataset.o);
      atInsert(atDragInstr); atDragInstr = null;
    });
  }

  // ---------- Instructions ----------
  // [id, libellé LAD, libellé FBD, famille]
  const AT_INSTR = [
    ['no', '┤ ├ Contact', '─ Entrée', 'Logique sur bits'], ['nc', '┤/├ Contact inversé', '─○ Entrée inversée', 'Logique sur bits'],
    ['p', '┤P├ Front montant', 'P Front montant', 'Logique sur bits'], ['n', '┤N├ Front descendant', 'N Front descendant', 'Logique sur bits'],
    ['not', '┤NOT├ Inverser', 'NOT Inverser', 'Logique sur bits'], ['par', '┬ Branche parallèle', '>=1 Entrée en OU', 'Logique sur bits'],
    ['coil', '( ) Bobine', '[=] Affectation', 'Logique sur bits'], ['ncoil', '(/) Bobine inversée', '[/=] Affectation inversée', 'Logique sur bits'],
    ['set', '(S) Mise à 1', '[S] Mise à 1', 'Logique sur bits'], ['reset', '(R) Mise à 0', '[R] Mise à 0', 'Logique sur bits'],
    ['TON', 'TON Retard à la montée', 'TON Retard à la montée', 'Temporisations'], ['TOF', 'TOF Retard à la retombée', 'TOF Retard à la retombée', 'Temporisations'], ['TP', 'TP Impulsion', 'TP Impulsion', 'Temporisations'],
    ['CTU', 'CTU Compteur', 'CTU Compteur', 'Compteurs'], ['CTD', 'CTD Décompteur', 'CTD Décompteur', 'Compteurs'],
    ['cmp', 'CMP Comparaison', 'CMP Comparaison', 'Comparaison'], ['MOVE', 'MOVE Copier', 'MOVE Copier', 'Transfert'],
    ['ADD', 'ADD Addition', 'ADD Addition', 'Calcul'], ['SUB', 'SUB Soustraction', 'SUB Soustraction', 'Calcul'], ['MUL', 'MUL Multiplication', 'MUL Multiplication', 'Calcul'],
    ['DIV', 'DIV Division', 'DIV Division', 'Calcul'], ['MOD', 'MOD Reste', 'MOD Reste', 'Calcul'], ['CALC', 'CALCULATE Calcul libre', 'CALCULATE Calcul libre', 'Calcul'],
    ['R_TRIG', 'R_TRIG Front montant', 'R_TRIG Front montant', 'Fronts (boîtes)'], ['F_TRIG', 'F_TRIG Front descendant', 'F_TRIG Front descendant', 'Fronts (boîtes)'],
  ];
  // Nom libre : préfixe + numéro, absent des E/S, de la table des variables, des interfaces et des blocs
  function atFreeName(prefix) {
    const used = new Set(IO.map((d) => d.name).concat(atProj.tags.map((d) => d.n), atProj.blocks.map((b) => b.name), atProj.dbs.map((d) => d.name), atProj.types.map((d) => d.name)));
    atProj.blocks.forEach((b) => b.iface.forEach((d) => used.add(d.n)));
    for (let k = 1; k < 999; k++) { const n = prefix + k; if (!used.has(n)) return n; }
    return prefix + 'X';
  }
  // Instance d'une temporisation, d'un compteur ou d'un FB : en multi-instance dans un FB, sinon dans la table des variables API
  function atNewInstance(b, prefix, type) {
    const n = atFreeName(prefix);
    if (b.kind === 'FB') { b.iface.push({ s: 'STAT', n, t: type, c: '' }); atInfo('Instance ' + n + ' (' + type + ') créée dans les variables statiques du bloc ' + b.name + '.', 'ok'); }
    else { atProj.tags.push({ n, t: type, c: '' }); atInfo('Instance ' + n + ' (' + type + ') créée dans la table des variables API.', 'ok'); }
    return n;
  }
  // Place une instruction à l'endroit choisi. id : instruction (AT_INSTR) ou 'call:NOM' (bloc du programme).
  function atInsert(id) {
    const b = atProj.blocks[atCur];
    if (!b || b.lang === 'SCL') return;
    if (!b.nets.length) b.nets.push(atNewNet());
    if (!atSel || atSel.net == null || !b.nets[atSel.net]) atSel = { net: b.nets.length - 1 };
    const nt = b.nets[atSel.net];
    // Porte & choisie : l'instruction se place après sa dernière entrée
    if (atSel.gate) atSel = !atSel.gate.pin && atGateFind(nt, atSel) ? { net: atSel.net, path: atSel.gate.l.concat([atSel.gate.e]) } : { net: atSel.net };
    // Point d'insertion : s'il n'existe plus (après une annulation...), l'instruction va à la fin
    if (atSel.at) { const L0 = atListAt(nt.s, atSel.at.l); if (!L0 || !(atSel.at.i >= 0 && atSel.at.i <= L0.length)) atSel = { net: atSel.net }; }
    const contact = ['no', 'nc', 'p', 'n', 'not', 'cmp'].indexOf(id) >= 0;
    // Une branche parallèle se pose sur l'élément qui précède le point d'insertion (ou le premier de la liste)
    if (atSel.at && id === 'par') { const L0 = atListAt(nt.s, atSel.at.l); atSel = L0.length ? { net: atSel.net, path: atSel.at.l.concat([Math.max(0, atSel.at.i - 1)]) } : { net: atSel.net }; }
    // Limites d'un réseau : on le dit au lieu de laisser faire (le surplus serait perdu à la relecture)
    const full = (() => {
      if (contact) { const r = atSel.at ? { list: atListAt(nt.s, atSel.at.l) } : atSel.path ? atListOf(nt, atSel.path) : { list: nt.s }; return r && r.list.length >= AT_MAX.elems ? AT_MAX.elems + ' éléments en série au plus dans un réseau' : ''; }
      if (id === 'par') {
        if (!atSel.path) return '';
        const e = atElemAt(nt, atSel.path);
        if (e && e.k === 'par') return e.br.length >= AT_MAX.br ? AT_MAX.br + ' branches en parallèle au plus' : '';
        return (atSel.path.length - 1) / 2 + 1 > AT_MAX.depth ? 'branches imbriquées sur ' + (AT_MAX.depth + 1) + ' niveaux au plus' : '';
      }
      return nt.o.length >= AT_MAX.outs ? AT_MAX.outs + ' sorties au plus dans un réseau' : '';
    })();
    if (full) { atInfo('Rien n\'a été ajouté : ' + full + '. Continuez dans un nouveau réseau.', 'err'); return; }
    atSnap();
    if (contact) {
      const e = id === 'cmp' ? { k: 'cmp', op: '==', a: '', b: '' } : id === 'not' ? { k: 'not' } : { k: id, v: '' };
      if (atSel.at) { atListAt(nt.s, atSel.at.l).splice(atSel.at.i, 0, e); atSel = { net: atSel.net, path: atSel.at.l.concat([atSel.at.i]) }; }
      else if (atSel.path) { const r = atListOf(nt, atSel.path); r.list.splice(r.idx + 1, 0, e); atSel = { net: atSel.net, path: atSel.path.slice(0, -1).concat([r.idx + 1]) }; }
      else { nt.s.push(e); atSel = { net: atSel.net, path: [nt.s.length - 1] }; }
    } else if (id === 'par') {
      if (!atSel.path) { if (!nt.s.length) { nt.s.push({ k: 'no', v: '' }); } atSel = { net: atSel.net, path: [nt.s.length - 1] }; }
      const r = atListOf(nt, atSel.path), e = r.list[r.idx];
      if (e.k === 'par') { e.br.push([{ k: 'no', v: '' }]); atSel = { net: atSel.net, path: atSel.path.concat([e.br.length - 1, 0]) }; }
      else { r.list[r.idx] = { k: 'par', br: [[e], [{ k: 'no', v: '' }]] }; atSel = { net: atSel.net, path: atSel.path.concat([1, 0]) }; }
    } else {
      let o;
      if (['coil', 'ncoil', 'set', 'reset'].indexOf(id) >= 0) o = { k: id, v: '' };
      else if (id.indexOf('call:') === 0) {
        const nm = id.slice(5), tb = atProj.blocks.find((x) => x.name === nm);
        if (!tb) return;
        o = { k: 'box', f: 'CALL', b: nm, i: tb.kind === 'FB' ? atNewInstance(b, nm.slice(0, 16) + '_I', nm) : '', p: {}, q: '' };
      } else {
        const spec = AT_BOX[id];
        o = { k: 'box', f: id, i: spec.inst ? atNewInstance(b, spec.inst === 'CTU' || spec.inst === 'CTD' ? 'C' : spec.inst === 'R_TRIG' || spec.inst === 'F_TRIG' ? 'FR' : 'T', spec.inst) : '', p: {}, q: '' };
        if (spec.inst && ['TON', 'TOF', 'TP'].indexOf(id) >= 0) o.p.PT = 'T#1S';
        if (spec.inst && (id === 'CTU' || id === 'CTD')) o.p.PV = '5';
      }
      if (atSel.out != null) { nt.o.splice(atSel.out + 1, 0, o); atSel = { net: atSel.net, out: atSel.out + 1 }; }
      else { nt.o.push(o); atSel = { net: atSel.net, out: nt.o.length - 1 }; }
    }
    atCommit(); atRender(true);
  }
  // Supprime l'élément ou la sortie choisis (ou le réseau entier si seul le réseau est choisi)
  function atDelete() {
    const b = atProj.blocks[atCur];
    if (!b || b.lang === 'SCL' || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    const nt = b.nets[atSel.net];
    if (atSel.at || (atSel.gate && (atSel.gate.pin || !atGateFind(nt, atSel)))) { atSel = { net: atSel.net }; atRender(); return; } // rien à supprimer
    atSnap();
    if (atSel.gate) { atListAt(nt.s, atSel.gate.l).splice(0, atSel.gate.e + 1); nt.s = atCleanElems(nt.s, 0); atSel = { net: atSel.net }; } // la porte & et ses entrées
    else if (atSel.path) { const r = atListOf(nt, atSel.path); if (r) r.list.splice(r.idx, 1); nt.s = atCleanElems(nt.s, 0); atSel = { net: atSel.net }; }
    else if (atSel.out != null) { nt.o.splice(atSel.out, 1); atSel = { net: atSel.net }; }
    else { b.nets.splice(atSel.net, 1); atSel = null; }
    atCommit(); atRender(true);
  }

  // ---------- Changer une porte du logigramme : & (ET), >=1 (OU), X (OU exclusif) ----------
  // La porte change, ses entrées restent à leur place. Avant d'être gardé, le réseau obtenu est comparé au réseau voulu
  // (celui d'origine où seule cette porte a changé) sur toutes les combinaisons de ses entrées : s'ils diffèrent, rien
  // n'est modifié et la raison est dite.
  const AT_GATES = [['and', '&', 'ET'], ['or', '>=1', 'OU'], ['xor', 'X', 'OU exclusif']];
  const AT_GATE_PIN = 'cette porte reçoit aussi le courant qui arrive avant le groupe (à cause d\'un NOT dans une branche) : elle ne se change pas directement';
  const atListAt = (s, l) => { const r = atListOf({ s }, l.concat([0])); return r ? r.list : null; };
  // Le nœud n est-il la porte désignée par la sélection ? (les copies d'une même porte, redessinées devant des branches, aussi)
  const atGateIs = (n, sel) => (sel.gate
    ? n.t === 'and' && !n.gpin && !sel.gate.pin && !!n.gl && atSamePath(n.gl, sel.gate.l) && n.ge === sel.gate.e
    : !!sel.path && (n.t === 'or' || n.t === 'xor') && !!n.path && atSamePath(n.path, sel.path));
  function atGateFind(nt, sel) {
    let hit = null;
    const walk = (n) => { if (!hit && atGateIs(n, sel)) hit = n; if (n.ch) n.ch.forEach(walk); };
    walk(atFnode(nt.s, [], null, { n: 0 }));
    return hit;
  }
  // Valeur d'un nœud pour des entrées données ; env(clé) → booléen. Un front ou une comparaison est une entrée comme une
  // autre (une comparaison et son contraire partagent la même clé) ; st.u numérote les opérandes encore vides.
  const AT_CMP_INV = { '<>': '==', '>=': '<', '>': '<=' };
  function atFtruth(n, env, st) {
    let v;
    if (n.t === 'leaf') v = n.v === 'TRUE' ? true : env(n.v ? 'v:' + n.v : 'u:' + (st.u++));
    else if (n.t === 'box') {
      if (n.label === 'P' || n.label === 'N') v = env('e:' + n.label + ':' + (n.ch[0].v || '?' + (st.u++)));
      else { const op = n.label.slice(4), base = AT_CMP_INV[op]; v = env('c:' + (base || op) + ':' + n.ch[0].v + ':' + n.ch[1].v); if (base) v = !v; }
    } else { const vs = n.ch.map((c) => atFtruth(c, env, st)); v = n.t === 'and' ? vs.every(Boolean) : n.t === 'xor' ? vs.filter(Boolean).length % 2 === 1 : vs.some(Boolean); }
    return n.neg ? !v : v;
  }
  // Même table de vérité ? Toutes les combinaisons jusqu'à 12 entrées, 4096 tirages au-delà.
  function atFsame(a, b) {
    const keys = [], rec = (k) => { if (keys.indexOf(k) < 0) keys.push(k); return false; };
    atFtruth(a, rec, { u: 0 }); atFtruth(b, rec, { u: 0 });
    const n = keys.length, total = n <= 12 ? (1 << n) : 4096;
    let seed = 20261225;
    for (let m = 0; m < total; m++) {
      const val = {};
      keys.forEach((k, i) => { if (n <= 12) val[k] = !!((m >> i) & 1); else { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; val[k] = !!(seed & 0x10000); } });
      const env = (k) => !!val[k];
      if (atFtruth(a, env, { u: 0 }) !== atFtruth(b, env, { u: 0 })) return false;
    }
    return true;
  }
  // Essaie de changer la porte choisie (sel) du réseau nt en kind ('and' | 'or' | 'xor'), sans rien modifier.
  // Rend { same } (déjà cette porte), { why } (refus et raison) ou { s, sel, from } (nouvelle série et sélection).
  function atGateTry(nt, sel, kind) {
    if (sel.gate && sel.gate.pin) return { why: AT_GATE_PIN };
    if (!sel.gate && !sel.path) return { why: 'aucune porte n\'est choisie' };
    const want = atFnode(nt.s, [], null, { n: 0 });
    let from = '', gr = null;
    const mark = (n) => { if (atGateIs(n, sel)) { from = n.t; gr = gr || n.gr; n.t = kind; } if (n.ch) n.ch.forEach(mark); };
    mark(want);
    if (!from) return { why: 'cette porte n\'existe plus' };
    if (from === kind) return { same: true };
    const cands = [], copy = () => JSON.parse(JSON.stringify(nt.s));
    if (sel.gate) {
      // & → >=1 ou X : chaque entrée de la porte devient une branche du groupe, dans le même ordre
      const s = copy(), L = atListAt(s, sel.gate.l), br = gr.map(([a, z]) => L.slice(a, z + 1));
      L.splice(0, sel.gate.e + 1, kind === 'xor' ? { k: 'par', x: 1, br } : { k: 'par', br });
      cands.push({ s, sel: { path: sel.gate.l.concat([0]) } });
    } else if (kind !== 'and') {
      // >=1 ↔ X : le groupe reste, seul son type change
      const s = copy(), e = atElemAt({ s }, sel.path);
      if (kind === 'xor') e.x = 1; else delete e.x;
      cands.push({ s, sel: { path: sel.path } });
    } else {
      // >=1 ou X → & : les branches se mettent en série, dans le même ordre ; si une seule branche porte un NOT et que rien
      // ne précède le groupe, elle peut aussi passer en tête (son NOT n'inverse alors qu'elle)
      const idx = sel.path[sel.path.length - 1], l = sel.path.slice(0, -1);
      const put = (order) => { const s = copy(), r = atListOf({ s }, sel.path), e = r.list[r.idx]; r.list.splice(r.idx, 1, ...order(e.br).reduce((a, x) => a.concat(x), [])); cands.push({ s, gate: { l, idx } }); };
      put((br) => br);
      const e0 = atElemAt(nt, sel.path), withNot = e0.br.filter((x) => x.some((y) => y.k === 'not'));
      if (idx === 0 && withNot.length === 1 && e0.br[0] !== withNot[0]) put((br) => { const w = br.filter((x) => x.some((y) => y.k === 'not')); return w.concat(br.filter((x) => w.indexOf(x) < 0)); });
    }
    let why = '';
    for (const c of cands) {
      const over = atOver([{ s: c.s, o: [] }]);
      if (over) { why = why || over.why; continue; }
      const s2 = atCleanElems(c.s, 0), got = atFnode(s2, [], null, { n: 0 });
      if (!atFsame(want, got)) continue;
      let ns = c.sel;
      if (c.gate) {
        // la porte & où les entrées sont arrivées : la plus petite qui contient leur place
        let best = null;
        const walk = (n) => { if (n.t === 'and' && !n.gpin && n.gl && atSamePath(n.gl, c.gate.l) && n.ge >= c.gate.idx && (!best || n.ge < best.ge)) best = n; if (n.ch) n.ch.forEach(walk); };
        walk(got);
        ns = best ? { gate: { l: best.gl, e: best.ge } } : {};
      }
      return { s: s2, sel: ns, from };
    }
    return { why: why || 'une de ses entrées passe par un NOT que ce changement déplacerait : remplacez d\'abord ce NOT par des entrées inversées' };
  }
  function atGateSet(kind) {
    const b = atProj.blocks[atCur];
    if (!b || b.lang !== 'FBD' || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    const nt = b.nets[atSel.net], r = atGateTry(nt, atSel, kind);
    if (r.same) return;
    if (r.why) { atInfo('La porte n\'a pas été changée : ' + r.why + '.', 'err'); atRender(); return; }
    atSnap(); nt.s = r.s; atSel = Object.assign({ net: atSel.net }, r.sel);
    atCommit(); atRender(true);
  }
  // ---------- Changer directement ce qui est choisi : un toucher, sans supprimer ni refaire ----------
  // Boutons de choix : celui en cours est enfoncé, toucher un autre change tout de suite. items : [clé, texte, nom complet]
  function atSegBar(bar, label, items, cur, on) {
    const w = mk('div', 'atf'), seg = mk('div', 'seg at-seg');
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
    items.forEach(([k, text, name]) => {
      const bt = mk('button', null, text); bt.type = 'button'; bt.dataset.k = k;
      bt.setAttribute('aria-pressed', String(k === cur)); bt.setAttribute('aria-label', name || text);
      bt.title = (k === cur ? 'Choix actuel : ' : 'Changer en : ') + (name || text);
      bt.addEventListener('click', () => { if (k !== cur) on(k); }); seg.appendChild(bt);
    });
    w.appendChild(mk('span', 'sub', label)); w.appendChild(seg); bar.appendChild(w);
  }
  const atGateBar = (bar, cur) => atSegBar(bar, 'Porte', AT_GATES.map(([k, sym, name]) => [k, sym + ' ' + name, 'porte ' + sym + ' (' + name + ')']), cur, atGateSet);
  // Types d'un contact (ou d'une entrée du logigramme), d'une sortie, d'une comparaison : [clé, texte du bouton, nom complet]
  const atElemKinds = (lang) => (lang === 'LAD'
    ? [['no', '┤ ├', 'contact (NO)'], ['nc', '┤/├', 'contact inversé (NF)'], ['p', '┤P├', 'front montant'], ['n', '┤N├', 'front descendant'], ['cmp', 'CMP', 'comparaison'], ['not', 'NOT', 'NOT (inverse ce qui précède)']]
    : [['no', 'Entrée', 'entrée'], ['nc', 'Inversée', 'entrée inversée'], ['p', 'P', 'front montant'], ['n', 'N', 'front descendant'], ['cmp', 'CMP', 'comparaison'], ['not', 'NOT', 'NOT (inverse ce qui précède)']]);
  const atOutKinds = (lang) => (lang === 'LAD'
    ? [['coil', '( )', 'bobine'], ['ncoil', '(/)', 'bobine inversée'], ['set', '(S)', 'mise à 1'], ['reset', '(R)', 'mise à 0']]
    : [['coil', '=', 'affectation'], ['ncoil', '/=', 'affectation inversée'], ['set', 'S', 'mise à 1'], ['reset', 'R', 'mise à 0']]);
  const AT_CMP_TXT = { '==': 'égal', '<>': 'différent', '<': 'plus petit', '<=': 'plus petit ou égal', '>': 'plus grand', '>=': 'plus grand ou égal' };
  // Familles de boîtes qui se changent l'une en l'autre en gardant leurs réglages
  const AT_FAMS = [['TON', 'TOF', 'TP'], ['CTU', 'CTD'], ['R_TRIG', 'F_TRIG'], ['ADD', 'SUB', 'MUL', 'DIV', 'MOD']];
  const AT_BOX_TXT = { TON: 'retard à la montée', TOF: 'retard à la retombée', TP: 'impulsion', CTU: 'compteur', CTD: 'décompteur', R_TRIG: 'front montant', F_TRIG: 'front descendant',
    ADD: 'addition', SUB: 'soustraction', MUL: 'multiplication', DIV: 'division', MOD: 'reste de la division' };
  const AT_BOX_SYM = { ADD: 'ADD +', SUB: 'SUB -', MUL: 'MUL ×', DIV: 'DIV ÷' };
  const atFamOf = (f) => AT_FAMS.find((fam) => fam.indexOf(f) >= 0) || null;
  // Applique un changement à ce qui est choisi dans le bloc ouvert (avec Annuler)
  function atChange(fn) {
    const b = atProj.blocks[atCur];
    if (!b || b.lang === 'SCL' || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    atSnap(); fn(b, b.nets[atSel.net]); atCommit(); atRender(true);
  }
  function atElemKind(v) {
    atChange((b, nt) => {
      const r = atSel.path && atListOf(nt, atSel.path), e = r && r.list[r.idx];
      if (!e || e.k === 'par' || e.k === v) return;
      r.list[r.idx] = v === 'cmp' ? { k: 'cmp', op: '==', a: e.v || '', b: '' } : v === 'not' ? { k: 'not' } : { k: v, v: e.v || e.a || '' };
    });
  }
  function atOutKind(v) { atChange((b, nt) => { const o = nt.o[atSel.out]; if (o && o.k !== 'box' && ['coil', 'ncoil', 'set', 'reset'].indexOf(v) >= 0) o.k = v; }); }
  // L'instance d'une boîte est-elle appelée ailleurs (autre boîte d'un schéma, ou appel écrit en SCL) ?
  function atInstElsewhere(o, name) {
    const bare = (x) => String(x || '').replace(/[#"]/g, '').toUpperCase(), N = bare(name);
    const call = new RegExp('(^|[^A-Z0-9_.])[#"]?' + N.replace(/[^A-Z0-9_]/g, '') + '"?\\s*\\(', 'i');
    return atProj.blocks.some((x) => (x.lang === 'SCL'
      ? call.test((x.body || '').replace(/\/\/.*$/gm, ''))
      : x.nets.some((nt) => nt.o.some((o2) => o2 !== o && o2.k === 'box' && bare(o2.i) === N))));
  }
  // Change une boîte en une autre de sa famille. Les réglages restent ; l'instance change de type avec la boîte si elle
  // n'est appelée nulle part ailleurs, sinon la boîte reçoit une nouvelle instance (l'ancienne reste pour les autres).
  function atBoxSet(b, o, f) {
    const fam = o && o.k === 'box' ? atFamOf(o.f) : null;
    if (!fam || fam.indexOf(f) < 0 || o.f === f) return;
    const to = AT_BOX[f], name = String(o.i || '').replace(/[#"]/g, '');
    if (to.inst && name) {
      const d = (b.kind === 'FB' && b.iface.find((x) => x.s === 'STAT' && x.n.toUpperCase() === name.toUpperCase())) || atProj.tags.find((x) => x.n.toUpperCase() === name.toUpperCase());
      if (d && d.t !== to.inst) {
        if (d.t === AT_BOX[o.f].inst && !atInstElsewhere(o, name)) { atInfo('Instance ' + d.n + ' : ' + d.t + ' changée en ' + to.inst + ', comme sa boîte.', 'ok'); d.t = to.inst; }
        else o.i = atNewInstance(b, to.inst === 'CTU' || to.inst === 'CTD' ? 'C' : to.inst === 'R_TRIG' || to.inst === 'F_TRIG' ? 'FR' : 'T', to.inst);
      }
    }
    // Compteur : l'opérande de remise à zéro (R) et celui de chargement (LD) se remplacent l'un l'autre
    if (o.f === 'CTU' && f === 'CTD') { if (o.p.R) o.p.LD = o.p.R; delete o.p.R; }
    else if (o.f === 'CTD' && f === 'CTU') { if (o.p.LD) o.p.R = o.p.LD; delete o.p.LD; }
    o.f = f;
  }
  function atBoxKind(f) { atChange((b, nt) => atBoxSet(b, nt.o[atSel.out], f)); }

  // ---------- Choisir une variable dans une liste, sous les champs de la barre ----------
  let atFields = [];      // champs de texte de la barre : { label, wrap, inp, value, on, kind, need }
  let atPick = null;      // { key, idx, auto } : champ dont la liste de choix est ouverte (key : la sélection)
  let atPickHold = false; // un choix de la liste est en cours : la saisie du champ ne doit pas s'enregistrer à sa place
  const atFine = () => { try { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return false; } };
  // Ce qui convient à un champ. kind : 'br' / 'bw' (BOOL à lire / à écrire), 'nr' / 'nw' (nombre), 'time', 'count', 'inst:TYPE'
  // Rend [[groupe, [valeurs]], ...]
  function atPickItems(b, kind) {
    const G = [], seen = new Set();
    const add = (g, vals) => { const v = vals.filter((x) => x && !seen.has(x)); v.forEach((x) => seen.add(x)); if (v.length) G.push([g, v.slice(0, 60)]); };
    const isB = (t) => t === 'BOOL', isN = (t) => t === 'INT' || t === 'DINT' || t === 'TIME';
    const io = (input, int) => IO.filter((d) => d.input === input && !!d.int === int).map((d) => d.name);
    const tags = (ok) => atProj.tags.filter((d) => ok(d.t)).map((d) => d.n);
    const loc = (ok, write) => b.iface.filter((d) => ok(d.t) && !(write && d.s === 'IN')).map((d) => '#' + d.n);
    const insts = atProj.tags.concat(b.iface);
    const paths = atPaths(atProj), data = (ok) => paths.filter((d) => ok(d[1])).map((d) => d[0]), locP = atLocalPaths(atProj, b), locD = (ok, write) => locP.filter((d) => ok(d[1]) && !(write && d[2].s === 'IN')).map((d) => '#' + d[0]);
    const inDb = paths.filter((d) => AT_BASE.indexOf(d[1]) >= 4).map((d) => ({ n: d[0], t: d[1] })); // temporisations et compteurs rangés dans un DB
    if (kind === 'br') {
      add('Entrées', io(true, false)); add('Variables', tags(isB)); add('Blocs de données', data(isB)); add('Bloc', loc(isB, false).concat(locD(isB, false))); add('Sorties', io(false, false));
      add('Temporisations, compteurs', insts.concat(inDb).filter((d) => AT_BASE.indexOf(d.t) >= 4).map((d) => d.n + '.Q'));
    } else if (kind === 'bw') { add('Sorties', io(false, false)); add('Variables', tags(isB)); add('Blocs de données', data(isB)); add('Bloc', loc(isB, true).concat(locD(isB, true))); }
    else if (kind === 'nr' || kind === 'count') {
      if (kind === 'count') add('Valeurs', ['1', '2', '3', '5', '10']);
      add('Entrées', io(true, true)); add('Variables', tags(isN)); add('Blocs de données', data(isN)); add('Bloc', loc(isN, false).concat(locD(isN, false))); add('Sorties', io(false, true));
      add('Temporisations, compteurs', insts.concat(inDb).filter((d) => ['TON', 'TOF', 'TP'].indexOf(d.t) >= 0).map((d) => d.n + '.ET').concat(insts.concat(inDb).filter((d) => d.t === 'CTU' || d.t === 'CTD').map((d) => d.n + '.CV')));
    } else if (kind === 'nw') { add('Variables', tags(isN)); add('Blocs de données', data(isN)); add('Bloc', loc(isN, true).concat(locD(isN, true))); add('Sorties', io(false, true)); }
    else if (kind === 'time') { add('Durées', ['T#500MS', 'T#1S', 'T#2S', 'T#5S', 'T#10S', 'T#30S', 'T#1M']); add('Variables', tags((t) => t === 'TIME').concat(data((t) => t === 'TIME'))); }
    else if (kind && kind.indexOf('inst:') === 0) {
      const t = kind.slice(5);
      add('Instances ' + t, (b.kind === 'FB' ? b.iface.filter((d) => d.s === 'STAT' && d.t === t).map((d) => d.n) : []).concat(atProj.tags.filter((d) => d.t === t).map((d) => d.n), inDb.filter((d) => d.t === t).map((d) => d.n), atProj.dbs.filter((d) => d.of === t).map((d) => d.name)));
    }
    return G;
  }
  // Dessine la liste du champ ouvert (filtrée par ce qui est tapé dans le champ)
  function atPickDraw(b) {
    const bar = $('atProps'), old = bar.querySelector('.at-pick'); if (old) old.remove();
    atFields.forEach((f, k) => f.wrap.classList.toggle('pick', !!atPick && atPick.idx === k));
    const f = atPick && atFields[atPick.idx]; if (!f || !f.kind) return;
    const typed = f.inp.value.trim().toUpperCase(), flt = typed && typed !== String(f.value || '').toUpperCase() ? typed : '';
    const box = mk('div', 'at-pick'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Choisir pour ' + f.label);
    let n = 0;
    atPickItems(b, f.kind).forEach(([g, vals]) => {
      const vs = vals.filter((v) => !flt || v.toUpperCase().indexOf(flt) >= 0); if (!vs.length) return;
      box.appendChild(mk('span', 'sub at-pg', g));
      vs.forEach((v) => {
        const bt = mk('button', 'mono' + (v.toUpperCase() === String(f.value || '').toUpperCase() ? ' cur' : ''), v); bt.type = 'button'; bt.dataset.v = v; n++;
        // le doigt ou la souris posés sur un choix : le champ ne doit pas enregistrer sa saisie à la place du choix
        bt.addEventListener('pointerdown', () => { atPickHold = true; setTimeout(() => { atPickHold = false; }, 700); });
        bt.addEventListener('mousedown', (ev) => ev.preventDefault()); // le champ garde le curseur
        bt.addEventListener('click', () => { atPickHold = false; const c = atOpnd(v.toUpperCase()); if (!c) return; atPick = null; f.on(c); });
        box.appendChild(bt);
      });
    });
    if (n) bar.appendChild(box);
  }
  // Après le dessin de la barre : garde la liste ouverte sur le même champ, ou l'ouvre toute seule sur le premier champ
  // obligatoire encore vide (élément qui vient d'être posé, ou pas encore nommé). À la souris, le curseur y va aussi.
  function atPickSync(b) {
    const key = JSON.stringify(atSel);
    if (atPick && (atPick.key !== key || !atFields[atPick.idx])) atPick = null;
    if (!atPick) { const k = atFields.findIndex((f) => f.need && !f.value); if (k >= 0) atPick = { key, idx: k, auto: true }; }
    atPickDraw(b);
    if (atPick && atPick.auto && atFine()) { atPick.auto = false; try { atFields[atPick.idx].inp.focus({ preventScroll: true }); } catch (e) { /* champ retiré */ } }
  }

  // ---------- Barre de propriétés de l'élément choisi ----------
  // opts : ph (exemple), expr (calcul libre), pick (ce que la liste propose, voir atPickItems), need (champ obligatoire)
  function atField(label, value, on, opts) {
    const wrap = mk('label', 'atf'); wrap.appendChild(mk('span', 'sub', label));
    let inp;
    if (opts && opts.choices) { inp = mk('select'); opts.choices.forEach(([v, t]) => { const o2 = mk('option', null, t); o2.value = v; inp.appendChild(o2); }); inp.value = value; inp.addEventListener('change', () => on(inp.value)); }
    else {
      inp = mk('input', 'mono'); inp.type = 'text'; inp.value = value || ''; inp.maxLength = 100; inp.spellcheck = false; inp.autocapitalize = 'characters';
      if (!(opts && opts.pick)) inp.setAttribute('list', 'atNames'); // les champs qui ont leur liste de choix n'ont pas besoin de celle du navigateur
      if (opts && opts.ph) inp.placeholder = opts.ph;
      const go = () => { if (atPickHold) return; const v = inp.value.trim().toUpperCase(); if (v === (value || '')) return; atPick = null; const c = opts && opts.expr ? atExpr(v) : atOpnd(v); if (v && !c) { atInfo('« ' + v + ' » n\'est pas un opérande valide : un nom (S1, MARCHE, T1.Q, #local, "GLOBAL") ou une valeur (5, TRUE, T#2S).', 'err'); inp.value = value || ''; return; } on(c); };
      inp.addEventListener('change', go); inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } });
      // La liste de choix s'ouvre sur le champ où l'on entre, et se filtre à la frappe
      const idx = atFields.length, b0 = atProj.blocks[atCur];
      atFields.push({ label, wrap, inp, value: value || '', on, kind: opts && opts.pick, need: !!(opts && opts.need) });
      inp.addEventListener('focus', () => { if (!atPick || atPick.idx !== idx) { atPick = { key: JSON.stringify(atSel), idx }; atPickDraw(b0); } });
      inp.addEventListener('input', () => { if (atPick && atPick.idx === idx) atPickDraw(b0); });
    }
    wrap.appendChild(inp); return wrap;
  }
  function atProps(b) { atFields = []; atPropsIn(b); atPickSync(b); }
  function atPropsIn(b) {
    const bar = $('atProps'); bar.textContent = '';
    if (!atSel || atSel.net == null || !b.nets[atSel.net]) { bar.appendChild(mk('span', 'sub', 'Touchez un élément d\'un réseau pour le régler, puis choisissez une instruction : elle se place juste après.')); return; }
    const nt = b.nets[atSel.net], set = (fn) => (v) => { atSnap(); fn(v); atCommit(); atRender(true); };
    const del = mk('button', 'danger', 'Supprimer'); del.addEventListener('click', atDelete);
    if (atSel.at) {
      if (atListAt(nt.s, atSel.at.l)) { bar.appendChild(mk('span', null, 'Point d\'insertion posé sur le fil : l\'instruction que vous choisissez se place là.')); return; }
      atSel = { net: atSel.net };
    }
    if (atSel.gate) {
      // Porte & du logigramme
      if (atSel.gate.pin) { bar.appendChild(mk('span', null, 'Porte & : ' + AT_GATE_PIN + '.')); return; }
      const gn = atGateFind(nt, atSel);
      if (gn) { atGateBar(bar, 'and'); bar.appendChild(mk('span', 'sub', gn.ch.length + ' entrées · une instruction choisie s\'ajoute comme entrée de cette porte')); bar.appendChild(del); return; }
      atSel = { net: atSel.net };
    }
    if (atSel.path) {
      const e = atElemAt(nt, atSel.path); if (!e) return;
      if (e.k === 'par') {
        if (b.lang === 'FBD') { atGateBar(bar, e.x ? 'xor' : 'or'); bar.appendChild(mk('span', 'sub', e.br.length + ' entrées · « Entrée en OU » en ajoute une à cette porte')); }
        else bar.appendChild(mk('span', null, 'Branche parallèle (' + e.br.length + ' branches) · « Branche parallèle » en ajoute une'));
        bar.appendChild(del); return;
      }
      if (e.k !== 'not') atSegBar(bar, 'Type', atElemKinds(b.lang), e.k, atElemKind);
      if (e.k === 'cmp') {
        bar.appendChild(atField('IN1', e.a, set((v) => { e.a = v; }), { ph: 'MOT1 ou 5', pick: 'nr', need: true }));
        atSegBar(bar, 'Comparaison', AT_CMP.map((c) => [c, c === '==' ? '=' : c, AT_CMP_TXT[c]]), e.op, set((v) => { e.op = v; }));
        bar.appendChild(atField('IN2', e.b, set((v) => { e.b = v; }), { ph: 'MOT2 ou 5', pick: 'count', need: true }));
      } else if (e.k !== 'not') bar.appendChild(atField('Opérande', e.v, set((v) => { e.v = v; }), { ph: 'S1, MARCHE...', pick: 'br', need: true }));
      else bar.appendChild(mk('span', null, 'NOT : inverse le résultat logique de ce qui est à sa gauche.'));
    } else if (atSel.out != null) {
      const o = nt.o[atSel.out]; if (!o) return;
      if (o.k !== 'box') {
        atSegBar(bar, 'Type', atOutKinds(b.lang), o.k, atOutKind);
        bar.appendChild(atField('Opérande', o.v, set((v) => { o.v = v; }), { ph: 'M1, MARCHE...', pick: 'bw', need: true }));
      } else {
        const spec = AT_BOX[o.f];
        const fam = atFamOf(o.f);
        if (fam) atSegBar(bar, 'Boîte', fam.map((f) => [f, AT_BOX_SYM[f] || f, f + ' (' + AT_BOX_TXT[f] + ')']), o.f, atBoxKind);
        else bar.appendChild(mk('strong', null, o.f === 'CALL' ? 'Appel de ' + (o.b || '?') : o.f));
        if (spec.inst || (o.f === 'CALL' && atBlockKind(o.b) === 'FB')) bar.appendChild(atField('Instance', o.i, set((v) => { o.i = v; }), { ph: 'T1', pick: 'inst:' + (spec.inst || o.b) }));
        const call = o.f === 'CALL' ? atCallParams(o) : null, params = call ? call.map((d) => d.n) : spec.ins.concat(spec.outs);
        // Ce que la liste propose pour chaque réglage, et s'il est obligatoire
        const kindOf = (n2) => {
          if (call) { const d = call.find((q) => q.n === n2), w = d && d.s !== 'IN'; return d && d.t === 'BOOL' ? (w ? 'bw' : 'br') : d && AT_SIMPLE.indexOf(d.t) >= 0 ? (w ? 'nw' : 'nr') : null; }
          return { PT: 'time', PV: 'count', R: 'br', LD: 'br', ET: 'nw', CV: 'nw', IN: 'nr', IN1: 'nr', IN2: 'count', OUT: 'nw' }[n2] || null;
        };
        const needs = !call && !spec.inst;
        params.forEach((n2) => bar.appendChild(atField(n2 === 'EXPR' ? 'Calcul' : n2, o.p[n2], set((v) => { if (v) o.p[n2] = v; else delete o.p[n2]; }), { ph: n2 === 'PT' ? 'T#2S' : n2 === 'EXPR' ? '(A + B) * 100 / C' : '', expr: n2 === 'EXPR', pick: kindOf(n2), need: needs })));
        if (spec.q) bar.appendChild(atField('Q →', o.q, set((v) => { o.q = v; }), { ph: 'bobine sur Q', pick: 'bw' }));
      }
    } else {
      bar.appendChild(mk('span', null, 'Réseau ' + (atSel.net + 1) + ' choisi : une instruction s\'ajoute à la fin.'));
      bar.appendChild(del); return;
    }
    bar.appendChild(del);
  }

  // Bulle au survol : le nom et l'adresse de chaque opérande (comme l'affichage symbole + adresse de TIA)
  function atTip(g, ops) {
    const A = atAddrs(atProj), parts = [];
    ops.filter(Boolean).forEach((v) => { const u = String(v).replace(/[#"]/g, ''); if (A.byAddr[v]) parts.push(v + ' = ' + A.byAddr[v]); else if (A.byName[u]) parts.push(u + ' = ' + A.byName[u]); });
    if (parts.length) atSv('title', null, g, parts.join('\n'));
  }
  // ---------- Atelier : éditeur SCL (numéros de ligne, couleurs, complétion, erreur sur la ligne fautive) ----------
  // Une zone de texte transparente posée sur un calque coloré : on tape dans un vrai champ de texte
  // (sélection, copier-coller, annuler du navigateur), le calque recopie le texte avec ses couleurs.
  const SCL_KW = new Set(['IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'AND', 'OR', 'XOR', 'NOT', 'MOD', 'TRUE', 'FALSE']);
  const SCL_SNIP = [['IF', 'IF  THEN\n  \nEND_IF;'], ['ELSIF', 'ELSIF  THEN'], ['ELSE', 'ELSE'], ['TON', '(IN := , PT := T#1S);']];
  let sclErrLine = 0, sclLiveTick = 0;
  function sclColor(pre, text, live) {
    pre.textContent = '';
    const names = atKnownNames();
    text.split('\n').forEach((ln, k) => {
      const row = mk('div', 'sl' + (k + 1 === sclErrLine ? ' bad' : ''));
      let i = 0;
      const push = (t, cls) => { if (!t) return; if (cls) row.appendChild(mk('span', cls, t)); else row.appendChild(document.createTextNode(t)); };
      while (i < ln.length) {
        const ch = ln[i];
        if (ch === '/' && ln[i + 1] === '/') { push(ln.slice(i), 'c-cmt'); i = ln.length; break; }
        if (ch === '(' && ln[i + 1] === '*') { const e = ln.indexOf('*)', i + 2); const j = e < 0 ? ln.length : e + 2; push(ln.slice(i, j), 'c-cmt'); i = j; continue; }
        if (ch === '%' && /^%[IQMiqm](?:[Ww][0-9]+|[0-9]+\.[0-7])/.test(ln.slice(i))) { const m2 = /^%[IQMiqm](?:[Ww][0-9]+|[0-9]+\.[0-7])/.exec(ln.slice(i))[0]; push(m2, 'c-glob'); i += m2.length; continue; }
        if (/[0-9]/.test(ch) || (ch === 'T' && ln[i + 1] === '#')) { let j = i + 1; while (j < ln.length && /[A-Za-z0-9_#]/.test(ln[j])) j++; push(ln.slice(i, j), 'c-num'); i = j; continue; }
        if (/[A-Za-z_#"]/.test(ch)) {
          let j = i + 1; while (j < ln.length && /[A-Za-z0-9_"]/.test(ln[j])) j++;
          const w = ln.slice(i, j), u = w.replace(/[#"]/g, '').toUpperCase();
          push(w, SCL_KW.has(u) ? 'c-kw' : ch === '#' ? 'c-loc' : ch === '"' || names.glob.has(u) ? 'c-glob' : names.loc.has(u) ? 'c-loc' : names.blk.has(u) ? 'c-blk' : AT_BASE.indexOf(u) >= 0 ? 'c-kw' : null);
          i = j; continue;
        }
        push(ch, null); i++;
      }
      if (!ln.length) row.appendChild(document.createTextNode(' '));
      // Visualisation : valeurs des variables écrites sur cette ligne
      if (live) {
        const vals = [];
        const re = /([#"]?[A-Za-z_][A-Za-z0-9_]*"?(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*:=/g; let m;
        while ((m = re.exec(ln.replace(/\/\/.*$/, ''))) && vals.length < 3) { const v = live.val(m[1].toUpperCase()); if (v != null) vals.push(m[1].replace(/[#"]/g, '').toUpperCase() + ' = ' + (live.isBool(m[1].toUpperCase()) ? (v ? 'TRUE' : 'FALSE') : v)); }
        const cm = /^\s*(IF|ELSIF)\s+(.*)\s+THEN/i.exec(ln);
        if (cm) { const t = live.cond(cm[2]); if (t != null) vals.unshift(t ? 'vrai' : 'faux'); }
        if (vals.length) row.appendChild(mk('span', 'c-live', '   ⟵ ' + vals.join('   ')));
      }
      pre.appendChild(row);
    });
  }
  function sclGutter(g, n) { g.textContent = ''; for (let k = 1; k <= n; k++) g.appendChild(mk('div', k === sclErrLine ? 'bad' : '', String(k))); }

  // Complétion : noms connus à partir du début de mot tapé
  function sclWordAt(ta) {
    const p = ta.selectionStart, t = ta.value.slice(0, p), m = /([#"]?[A-Za-z_][A-Za-z0-9_]*(?:"?\.[A-Za-z0-9_]*)*)$/.exec(t);
    return m ? { w: m[1], s: p - m[1].length, e: p } : null;
  }
  let sclPop = { list: [], k: 0, at: null };
  function sclComplete(ta, pop, force) {
    const at = sclWordAt(ta);
    if (!at || (!force && at.w.replace(/[#"]/g, '').length < 1)) { pop.hidden = true; return; }
    const pref = at.w.replace(/[#"]/g, '').toUpperCase(), names = atKnownNames(), seen = new Set(), list = [];
    const add = (n, kind) => { if (n.indexOf(pref) === 0 && n !== pref && !seen.has(n)) { seen.add(n); list.push([n, kind]); } };
    names.loc.forEach((n) => add(n, 'local')); names.glob.forEach((n) => add(n, names.io.has(n) ? 'E/S' : 'global')); names.blk.forEach((n) => add(n, 'bloc')); names.data.forEach((n) => add(n, 'donnée'));
    SCL_SNIP.forEach(([n]) => add(n, 'mot-clé')); ['THEN', 'END_IF', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'XOR', 'MOD'].forEach((n) => add(n, 'mot-clé'));
    if (!list.length) { pop.hidden = true; return; }
    sclPop = { list: list.slice(0, 12), k: 0, at };
    pop.textContent = '';
    sclPop.list.forEach(([n, kind], j) => {
      const it = mk('div', 'opt' + (j === 0 ? ' on' : '') + (j % 2 ? ' alt' : ''));
      it.appendChild(mk('span', 'mono', n)); it.appendChild(mk('span', 'sub', kind));
      it.addEventListener('mousedown', (ev) => { ev.preventDefault(); sclPop.k = j; sclAccept(ta, pop); });
      pop.appendChild(it);
    });
    sclPlace(ta, pop); pop.hidden = false; sclPop.t = performance.now();
  }
  // Position de la liste : sous le curseur (police à chasse fixe)
  function sclPlace(ta, pop) {
    const lines = ta.value.slice(0, sclPop.at.e).split('\n'), row = lines.length - 1, col = lines[row].length;
    const cw = sclCharW(ta), lh = 20;
    pop.style.left = Math.min(ta.clientWidth - 220, Math.max(0, 8 + col * cw - ta.scrollLeft)) + 'px';
    pop.style.top = (8 + (row + 1) * lh - ta.scrollTop) + 'px';
  }
  let sclCW = 0;
  function sclCharW(ta) { if (sclCW) return sclCW; const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(ta).font; sclCW = c.measureText('MMMMMMMMMM').width / 10 || 8; return sclCW; }
  function sclAccept(ta, pop) {
    const it = sclPop.list[sclPop.k]; if (!it || !sclPop.at) return;
    const snip = SCL_SNIP.find((s) => s[0] === it[0]);
    let ins = it[0], caret;
    if (snip && it[0] === 'IF') { ins = snip[1]; caret = 3; }
    const v = ta.value, s = sclPop.at.s, pre = v.slice(s, sclPop.at.e).match(/^[#"]*/)[0];
    ta.value = v.slice(0, s) + pre + ins + (pre === '"' ? '"' : '') + v.slice(sclPop.at.e);
    const p = s + pre.length + (caret != null ? caret : ins.length + (pre === '"' ? 1 : 0));
    ta.setSelectionRange(p, p); pop.hidden = true;
    ta.dispatchEvent(new Event('input'));
  }
  // L'éditeur d'un bloc SCL
  function sclEditor(b) {
    const box = mk('div', 'scl');
    const gut = mk('div', 'scl-gut'), layer = mk('div', 'scl-layer'), pre = mk('div', 'scl-pre mono'), ta = mk('textarea', 'scl-ta mono'), pop = mk('div', 'scl-pop');
    pop.hidden = true; ta.spellcheck = false; ta.value = b.body || ''; ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocomplete', 'off'); ta.setAttribute('aria-label', 'Code SCL du bloc ' + b.name);
    ta.wrap = 'off';
    layer.append(pre, ta, pop); box.append(gut, layer);
    const paint = (live) => { sclColor(pre, ta.value, live); sclGutter(gut, ta.value.split('\n').length); };
    paint(null);
    let t0 = 0;
    ta.addEventListener('input', () => {
      paint(null); sclComplete(ta, pop, false);
      clearTimeout(t0);
      t0 = setTimeout(() => { if (b.body !== ta.value) { atSnap(true); b.body = ta.value; atCommit(); } }, 300);
    });
    ta.addEventListener('scroll', () => { pre.style.transform = 'translate(' + (-ta.scrollLeft) + 'px,' + (-ta.scrollTop) + 'px)'; gut.scrollTop = ta.scrollTop;
      // Une ligne longue défile pendant la frappe (téléphone) : la liste suit. Un défilement voulu la ferme.
      if (!pop.hidden) { if (performance.now() - (sclPop.t || 0) < 400) sclPlace(ta, pop); else pop.hidden = true; } });
    ta.addEventListener('blur', () => { setTimeout(() => { pop.hidden = true; }, 150); if (b.body !== ta.value) { atSnap(true); b.body = ta.value; atCommit(); } });
    ta.addEventListener('keydown', (ev) => {
      if (!pop.hidden) {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); sclPop.k = (sclPop.k + (ev.key === 'ArrowDown' ? 1 : -1) + sclPop.list.length) % sclPop.list.length; [...pop.children].forEach((c, j) => c.classList.toggle('on', j === sclPop.k)); return; }
        if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); sclAccept(ta, pop); return; }
        if (ev.key === 'Escape') { ev.preventDefault(); pop.hidden = true; return; }
      }
      if (ev.key === ' ' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); sclComplete(ta, pop, true); return; }
      if (ev.key === 'Tab') { ev.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); return; }
      if (ev.key === 'Enter') {
        // Garde le retrait de la ligne (et l'augmente après THEN / ELSE)
        const s = ta.selectionStart, before = ta.value.slice(0, s), ln = before.slice(before.lastIndexOf('\n') + 1), ind = /^\s*/.exec(ln)[0] + (/\b(THEN|ELSE)\s*$/i.test(ln) ? '  ' : '');
        ev.preventDefault(); ta.setRangeText('\n' + ind, s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input'));
      }
    });
    box.goLine = (n) => { const lines = ta.value.split('\n'); let p = 0; for (let k = 0; k < Math.min(n - 1, lines.length); k++) p += lines[k].length + 1; ta.focus(); ta.setSelectionRange(p, p + (lines[n - 1] || '').length); ta.scrollTop = Math.max(0, (n - 4) * 20); };
    box.paint = paint;
    box.ta = ta;
    return box;
  }
  // ---------- Atelier de programmation : la fenêtre plein écran ----------
  // À gauche l'arbre du projet, au centre le bloc ouvert (interface + code), à droite les instructions,
  // en bas les informations (erreurs cliquables). « Compiler » vérifie sans toucher à l'automate ;
  // « Charger » envoie le programme ; « Visualiser » montre les états en direct dans le bloc ouvert.
  const K_DRAFT = 'learnio.atelier.brouillon.v1';
  let atOpen = false, atCur = 0, atView = 'block', atMon = false, atMap = null, atText = '', atSeen = null, atChk = 0, atMonInst = '';
  const atUndoS = [], atRedoS = [];
  let atLastSnap = 0, atLoadedKey = null, atLoadedBuilt = '';
  let atShown = ''; // vue et bloc affichés au dernier rendu complet (pour garder la position de défilement)

  // Noms connus (complétion, couleurs) : E/S, table des variables, blocs, interface du bloc ouvert
  function atKnownNames() {
    const b = atProj && atProj.blocks[atCur];
    return {
      io: new Set(IO.map((d) => d.name)),
      glob: new Set(IO.map((d) => d.name).concat(atProj ? atProj.tags.map((d) => d.n).concat(atProj.dbs.map((d) => d.name)) : [])),
      data: atProj ? atPaths(atProj).map((d) => d[0]).concat(atLocalPaths(atProj, b).map((d) => d[0])) : [], // champs : DB_LIGNE.CONSIGNE, M.VITESSE
      loc: new Set(b ? b.iface.map((d) => d.n) : []),
      blk: new Set(atProj ? atProj.blocks.filter((x) => x.kind !== 'OB').map((x) => x.name) : []),
    };
  }
  function atFillNames() {
    const n = atKnownNames(), all = [...n.loc].map((x) => '#' + x).concat([...n.glob], n.data);
    // Membres utiles : sorties des temporisations, compteurs et instances
    const insts = (atProj.tags.concat(atProj.blocks[atCur] ? atProj.blocks[atCur].iface : [])).filter((d) => AT_BASE.indexOf(d.t) >= 4 || atBlockKind(d.t) === 'FB');
    insts.forEach((d) => { if (['TON', 'TOF', 'TP'].indexOf(d.t) >= 0) all.push(d.n + '.Q', d.n + '.ET'); else if (d.t === 'CTU' || d.t === 'CTD') all.push(d.n + '.Q', d.n + '.CV'); else if (d.t === 'R_TRIG' || d.t === 'F_TRIG') all.push(d.n + '.Q'); else { const fb = atProj.blocks.find((x) => x.name === d.t); if (fb) fb.iface.filter((v) => v.s === 'OUT').forEach((v) => all.push(d.n + '.' + v.n)); } });
    fillList('atNames', all.slice(0, 400));
  }

  // ---------- Historique des modifications de l'atelier ----------
  function atSnap(coalesce) {
    const now = Date.now();
    if (coalesce && now - atLastSnap < 1500) return;
    atLastSnap = now;
    atUndoS.push(JSON.stringify(atProj)); if (atUndoS.length > 80) atUndoS.shift();
    atRedoS.length = 0; atUndoBtns();
  }
  function atRestore(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(atProj));
    try { atProj = JSON.parse(from.pop()); } catch (e) { return; }
    if (atCur >= atProj.blocks.length) atCur = 0;
    atSel = null; atCommit(); atRender(true); atUndoBtns();
  }
  const atUndoBtns = () => { $('atUndo').disabled = !atUndoS.length; $('atRedo').disabled = !atRedoS.length; };

  // ---------- Texte du programme ----------
  // Le texte suit le projet ; le texte chargé dans l'automate ne change qu'avec « Charger ».
  function atCommit() {
    const r = atBuild(atProj);
    atText = r.text; atMap = r.map; src.value = atText; atSeen = atText;
    store.set(K_DRAFT, atText.length <= PROG_MAX ? atText : '');
    atStatus(); clearTimeout(atChk); atChk = setTimeout(atCheck, 350);
  }
  // Relit le texte s'il a changé ailleurs (modèle, exercice, historique, renommage, page Programme)
  function atSync(force) {
    if (!force && atProj && src.value === atSeen) return false;
    if (atSeen !== null && src.value !== atSeen) store.set(K_DRAFT, ''); // changé ailleurs : le brouillon n'a plus cours
    atProj = atParse(src.value); atSeen = src.value;
    atProj.blocks.forEach((b) => {
      if (!b.edited) return;
      delete b.edited;
      atInfo('Le texte du bloc ' + b.name + ' ne correspond plus à son schéma (il a été modifié en dehors de l\'atelier). Il s\'ouvre donc en SCL, tel que l\'automate l\'exécute. Pour le revoir en schéma : Langage, puis LAD ou FBD.', 'err');
    });
    if (atProj.stale) { delete atProj.stale; atInfo('Ce programme vient d\'une version précédente de Learn I/O : le texte produit par un de ses schémas a été corrigé depuis. « Charger » applique la correction.', 'sub'); }
    const r = atBuild(atProj); atText = r.text; atMap = r.map;
    if (atCur >= atProj.blocks.length || force) atCur = atProj.blocks.findIndex((b) => b.kind === 'OB');
    if (atCur < 0) atCur = 0;
    atSel = null; atUndoS.length = 0; atRedoS.length = 0;
    return true;
  }
  // Le programme de l'automate est-il celui de l'atelier ?
  let atLoadedStale = false; // le texte chargé vient d'une version précédente et ne serait plus produit tel quel
  function atLoadedText() {
    if (atLoadedKey !== loadedSrc) { atLoadedKey = loadedSrc; const p = loadedSrc ? atParse(loadedSrc) : null; atLoadedStale = !!(p && p.stale); atLoadedBuilt = p ? atBuild(p).text : ''; }
    return atLoadedBuilt;
  }
  const atSame = () => progOk && atText === atLoadedText() && !atLoadedStale;
  // Même code pour l'automate ? Un commentaire, un titre de réseau ou le passage de LAD à FBD ne changent rien à ce qui
  // s'exécute : la visualisation reste alors juste, même si le texte est « à charger ».
  const atCodeA = [null, ''], atCodeB = [null, ''];
  const atCodeOf = (cache, text) => { if (cache[0] !== text) { cache[0] = text; cache[1] = atCode(text.split('\n')); } return cache[1]; };
  // atEquiv : le bloc SCL chargé vient d'être converti en schéma, sans autre modification. La conversion garde le sens du
  // programme : le schéma montre donc bien ce que l'automate exécute, jusqu'à la première retouche.
  let atEquiv = null;
  const atSameCode = () => { const lt = atLoadedText(); return progOk && !atLoadedStale && (atCodeOf(atCodeA, atText) === atCodeOf(atCodeB, lt) || !!(atEquiv && atEquiv.text === atText && atEquiv.loaded === loadedSrc)); };
  // Barre d'erreur : l'erreur de vérification d'abord, sinon l'arrêt de l'automate pendant la marche
  let atRunErr = '';
  function atErrPaint() {
    const e = $('atErrBar'); if (!e) return;
    e.textContent = atErr ? '✕ ' + atErrText(atErr.msg, atErr.where) : atRunErr ? '✕ Arrêt pendant la marche : ' + atRunErr : '✓ Aucune erreur';
    e.className = 'at-errbar ' + (atErr || atRunErr ? 'bad' : 'ok');
  }
  function atStatus() {
    const s = $('atState'); if (!s) return;
    // L'état vient de l'automate lui-même : après une erreur pendant la marche (division par zéro...), il est en STOP
    const st = state(), error = st[1] > 0.5;
    let em = ''; if (error) { X.error_dump(); em = out(); }
    if (em !== atRunErr) { atRunErr = em; atErrPaint(); if (em) atInfo('L\'automate s\'est arrêté pendant la marche : ' + em, 'err', atErrWhere(em)); }
    const same = atSame();
    s.textContent = error ? '● Arrêté sur une erreur' : same ? '● Chargé dans l\'automate' : '● Modifié : à charger';
    s.className = 'at-state ' + (error ? 'bad' : same ? 'ok' : 'todo');
    const run = mode === 'sim' && st[0] > 0.5;
    $('atRun').setAttribute('aria-pressed', String(run)); $('atStop').setAttribute('aria-pressed', String(!run));
  }

  // ---------- Informations (en bas) ----------
  let atMsgs = [];
  function atInfo(text, kind, where) {
    atMsgs.unshift({ text, kind: kind || 'sub', where, at: new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) });
    atMsgs = atMsgs.slice(0, 30); atInfoRender();
  }
  function atInfoRender() {
    const L = $('atInfoList'); if (!L) return; L.textContent = '';
    atMsgs.forEach((m, j) => {
      const row = mk(m.where ? 'button' : 'div', 'at-msg ' + m.kind + (j % 2 ? ' alt' : ''));
      row.appendChild(mk('span', 'sub mono', m.at)); row.appendChild(mk('span', null, m.text));
      if (m.where) { row.appendChild(mk('span', 'sub', 'aller à l\'erreur →')); row.addEventListener('click', () => atGo(m.where)); }
      L.appendChild(row);
    });
  }
  // Erreur du cœur « Ligne N : ... » → où est-ce dans le projet ?
  function atErrWhere(msg) {
    const m = /^Ligne (\d+)/.exec(msg || ''); if (!m || !atMap) return null;
    return atWhere(atMap, parseInt(m[1], 10));
  }
  function atErrText(msg, w) {
    const rest = String(msg).replace(/^Ligne \d+ : /, '');
    if (!w) return msg;
    if (w.tags) return 'Table des variables API : ' + rest;
    if (w.data) { const d = atProj[w.data][w.i]; return (w.data === 'dbs' ? 'Bloc de données ' : 'Type ') + (d ? d.name : '') + ' : ' + rest; }
    const b = atProj.blocks[w.block]; if (!b) return msg;
    const nm = atBlockLabel(b, w.block);
    if (w.iface) return nm + ', interface : ' + rest;
    if (w.net != null) return nm + ', réseau ' + (w.net + 1) + ' : ' + rest;
    return nm + ', ligne ' + w.line + ' : ' + rest;
  }
  function atGo(w) {
    if (w.tags) { atView = 'tags'; atRender(true); return; }
    if (w.data) { atView = w.data; atData = w.i; atRender(true); return; }
    if (w.block == null || !atProj.blocks[w.block]) return;
    atView = 'block'; atCur = w.block; atSel = w.net != null ? { net: w.net } : null; atRender(true);
    const b = atProj.blocks[atCur];
    setTimeout(() => {
      if (b.lang === 'SCL' && w.line && atScl) atScl.goLine(w.line);
      else if (w.net != null) { const c = document.querySelectorAll('#atBody .net')[w.net]; if (c) c.scrollIntoView({ block: 'center' }); }
      else if (w.iface) { const d = $('atIfaceBox'); if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } }
    }, 30);
  }
  // Une FC n'a pas de mémoire : le front (P ou N) d'un de ses réseaux garde son état dans une variable cachée, commune à
  // tous ses appels. Exécutée plusieurs fois par cycle, elle verrait de faux fronts (un bouton tenu compterait à chaque
  // cycle). On le refuse, en le disant : un FB, lui, a une mémoire par instance. Rend null, ou { block, net, msg }.
  function atFcEdges(proj) {
    const fcs = proj.blocks.filter((b) => b.kind === 'FC' && b.lang !== 'SCL' && b.nets.some((nt) => atEdges(nt.s)));
    if (!fcs.length) return null;
    const isBlock = (n) => proj.blocks.some((x) => x.name === n);
    const typeOf = (b, inst) => { const d = b.iface.find((x) => x.n === inst) || proj.tags.find((x) => x.n === inst); return d ? d.t : ''; };
    // appels écrits dans chaque bloc : nom du bloc appelé → nombre
    const calls = new Map();
    proj.blocks.forEach((b) => {
      const c = new Map(), add = (n) => { if (isBlock(n)) c.set(n, (c.get(n) || 0) + 1); };
      if (b.lang === 'SCL') {
        const code = String(b.body || '').replace(/\/\/.*$/gm, '').replace(/\(\*[\s\S]*?\*\)/g, ' ').toUpperCase(), re = /(^|[^A-Z0-9_.])[#"]?([A-Z_][A-Z0-9_]*)"?\s*\(/g;
        let m; while ((m = re.exec(code))) add(isBlock(m[2]) ? m[2] : typeOf(b, m[2]));
      } else b.nets.forEach((nt) => nt.o.forEach((o) => { if (o.k === 'box' && o.f === 'CALL' && o.b) add(o.b); }));
      calls.set(b.name, c);
    });
    const memo = new Map();
    const runs = (name, depth) => { // nombre d'exécutions du bloc par cycle
      if (memo.has(name)) return memo.get(name);
      const b = proj.blocks.find((x) => x.name === name); if (!b || depth > 12) return 0;
      let n = b.kind === 'OB' ? 1 : 0;
      if (b.kind !== 'OB') proj.blocks.forEach((c) => { const k = calls.get(c.name).get(name) || 0; if (k && c.name !== name) n += k * runs(c.name, depth + 1); });
      memo.set(name, n); return n;
    };
    for (const f of fcs) {
      const n = runs(f.name, 0);
      if (n > 1) return { block: proj.blocks.indexOf(f), net: f.nets.findIndex((nt) => atEdges(nt.s)), msg: 'ce réseau détecte un front (P ou N), et la fonction ' + f.name + ' peut s\'exécuter ' + n + ' fois par cycle : la mémoire du front serait commune à tous ses appels, et un signal tenu compterait à chaque cycle. Faites-en un FB : chaque instance a sa propre mémoire' };
    }
    return null;
  }
  let atErr = null; // { where, msg } de la dernière vérification
  function atCheck() {
    let [ok, msg] = send(X.export_scl, atText);
    atErr = ok ? null : { msg, where: atErrWhere(msg) };
    if (ok) { const fe = atFcEdges(atProj); if (fe) { ok = false; atErr = { msg: fe.msg, where: { block: fe.block, net: fe.net } }; } }
    sclErrLine = atErr && atErr.where && atErr.where.block === atCur && atErr.where.line && atProj.blocks[atCur].lang === 'SCL' ? atErr.where.line : 0;
    atErrPaint();
    if (atScl) atScl.paint(null);
    document.querySelectorAll('#atBody .net').forEach((c, k) => c.classList.toggle('bad', !!(atErr && atErr.where && atErr.where.block === atCur && atErr.where.net === k)));
    document.querySelectorAll('#atTree .tb').forEach((t) => t.classList.toggle('bad', !!(atErr && atErr.where && (atErr.where.data ? atErr.where.data + ':' + atErr.where.i === t.dataset.d : String(atErr.where.block) === t.dataset.b))));
    return ok;
  }
  function atCompile() {
    const ok = atCheck();
    if (ok) atInfo('Compilation terminée : aucune erreur (' + atProj.blocks.length + ' bloc' + (atProj.blocks.length > 1 ? 's' : '') + ').', 'ok');
    else atInfo(atErrText(atErr.msg, atErr.where), 'err', atErr.where);
    return ok;
  }
  function atLoad() {
    src.value = atText; atSeen = atText;
    if (!atCompile()) { atInfo('Rien n\'a été chargé : corrigez d\'abord l\'erreur. L\'automate garde l\'ancien programme.', 'err'); return; }
    const [ok, msg] = compile(true);
    atInfo(ok ? 'Chargé dans l\'automate. ' + msg : msg, ok ? 'ok' : 'err', ok ? null : atErrWhere(msg));
    if (ok) store.set(K_DRAFT, '');
    atStatus();
    if (ok && lecon) profCheck(true); // en leçon : le prof essaie le programme qui vient d'être chargé
  }

  // ---------- Renommages ----------
  function atRenameNets(proj, pairs) {
    const map = new Map(pairs);
    const rn = (v) => {
      if (!v) return v;
      const m = /^([#"]?)([A-Z_][A-Z0-9_]*)("?)(.*)$/.exec(v); if (!m || !map.has(m[2])) return v;
      return m[1] + map.get(m[2]) + m[3] + m[4];
    };
    // Un calcul (boîte CALCULATE) : chaque nom du texte, sauf un membre (T1.ET), une durée (T#2S) ou un nombre en base (16#FF)
    const rnExpr = (v) => String(v).replace(/([#"]?)([A-Z_][A-Z0-9_]*)("?)/g, (m, a, n, c, at, all) => {
      const prev = at > 0 ? all[at - 1] : '', next = all[at + m.length] || '';
      if (prev === '.' || /[A-Z0-9_#"]/.test(prev) || next === '#' || !map.has(n)) return m;
      return a + map.get(n) + c;
    });
    const walk = (list) => list.forEach((e) => { if (e.k === 'par') e.br.forEach(walk); else { if (e.v) e.v = rn(e.v); if (e.a) e.a = rn(e.a); if (e.b) e.b = rn(e.b); } });
    proj.blocks.forEach((b) => b.nets.forEach((nt) => { walk(nt.s); nt.o.forEach((o) => { if (o.v) o.v = rn(o.v); if (o.i) o.i = rn(o.i); if (o.q) o.q = rn(o.q); if (o.b) o.b = rn(o.b); Object.keys(o.p || {}).forEach((k) => { o.p[k] = k === 'EXPR' ? rnExpr(o.p[k]) : rn(o.p[k]); }); }); }));
  }
  // Après un renommage fait par la scène (le texte est déjà renommé) : les réseaux suivent.
  function atOnRename(pairs) {
    const p = atParse(src.value, { trust: true }); // le texte vient d'être renommé, les réseaux pas encore
    if (!p.blocks.some((b) => b.nets.length)) return;
    atRenameNets(p, pairs);
    src.value = atBuild(p).text;
  }
  // Renomme partout (texte, réseaux, appels) depuis l'atelier
  function atRenameAll(pairs) {
    const [ok, out2] = renameInProgram(pairs, atText);
    if (!ok) { atInfo(out2, 'err'); return false; }
    atSnap();
    const keep = atProj.blocks[atCur] ? atProj.blocks[atCur].name : '';
    const p = atParse(out2, { trust: true }); atRenameNets(p, pairs);
    atProj = p; const k = p.blocks.findIndex((b) => b.name === (new Map(pairs).get(keep) || keep)); atCur = k >= 0 ? k : 0;
    hmiNote(pairs);
    pairs.forEach(([a, b2]) => { if (comments[a]) { comments[b2] = comments[a]; delete comments[a]; } }); store.set(K_CMT, JSON.stringify(comments));
    atCommit(); atRender(true); return true;
  }

  // ---------- Dessin de l'atelier ----------
  const atBlockNum = (b, k) => { const same = atProj.blocks.slice(0, k + 1).filter((x) => x.kind === b.kind); return b.kind === 'OB' ? (same.length === 1 ? 1 : 123 + same.length - 1) : same.length; };
  const atBlockLabel = (b, k) => (b.kind === 'OB' && b.name === 'MAIN' ? 'Main' : b.name) + ' [' + b.kind + atBlockNum(b, k) + ']';
  let atScl = null;
  function atRender(full) {
    if (!atOpen) return;
    const b = atProj.blocks[atCur];
    // Arbre du projet
    const T = $('atTree'); T.textContent = '';
    T.appendChild(mk('div', 'at-th', 'Blocs de programme'));
    atProj.blocks.forEach((x, k) => {
      const it = mk('button', 'tb' + (k % 2 ? ' alt' : '') + (atView === 'block' && k === atCur ? ' cur' : ''));
      it.dataset.b = String(k);
      it.appendChild(mk('span', 'ico ' + x.kind.toLowerCase(), x.kind));
      it.appendChild(mk('span', 'nm', atBlockLabel(x, k)));
      it.appendChild(mk('span', 'sub', x.lang));
      it.addEventListener('click', () => { atView = 'block'; atCur = k; atSel = null; atMonInst = ''; atRender(true); });
      T.appendChild(it);
    });
    const add = mk('button', 'tb add', '＋ Ajouter un nouveau bloc'); add.addEventListener('click', () => { atView = 'new'; atRender(true); }); T.appendChild(add);
    if (!DET) { const ti = mk('button', 'tb add', '📂 Ouvrir un programme TIA'); ti.addEventListener('click', tiaShow); T.appendChild(ti); }
    T.appendChild(mk('div', 'at-th', 'Données'));
    const tg = mk('button', 'tb' + (atView === 'tags' ? ' cur' : ''), 'Variables API'); tg.prepend(mk('span', 'ico tag', '▦')); tg.addEventListener('click', () => { atView = 'tags'; atRender(true); }); T.appendChild(tg);
    const fw2 = mk('button', 'tb alt', 'Table de forçage ↗'); fw2.prepend(mk('span', 'ico tag', '◉')); fw2.addEventListener('click', () => { atClose(); const tb = document.querySelector('.tabs [data-tab=watch]'); if (tb) { tb.click(); $('tab-watch').scrollIntoView({ block: 'nearest' }); } }); T.appendChild(fw2);
    atDataTree(T);
    if (atErr) atCheck();
    if ((atView === 'dbs' || atView === 'types') && !atProj[atView][atData]) atView = 'block'; // supprimé, ou annulé
    // Centre
    const H = $('atHead'), I = $('atIface'), P = $('atProps'), B = $('atBody'), R = $('atInstr');
    if (!full && atView === 'block' && b && b.lang !== 'SCL') { atBodyRender(b); atProps(b); return; }
    // Le rendu complet vide puis refait le centre : on reste où l'on était (même vue, même bloc), au lieu de remonter en haut
    const ed = H.parentNode, same = atShown === atView + '|' + atCur + '|' + atData, keepY = ed ? ed.scrollTop : 0;
    atShown = atView + '|' + atCur + '|' + atData;
    try {
      H.textContent = ''; I.textContent = ''; P.textContent = ''; B.textContent = ''; R.textContent = ''; atScl = null;
      P.hidden = true;
      if (atView === 'tags') { atTagsRender(H, B); R.hidden = true; return; }
      if (atView === 'new') { atNewBlockRender(H, B); R.hidden = true; return; }
      if (atView === 'dbs' || atView === 'types') { atDataRender(H, B); R.hidden = true; atCheck(); return; }
      if (!b) return;
      atHeadRender(H, b);
      atIfaceRender(I, b);
      R.hidden = false; atInstrRender(R, b);
      if (b.lang === 'SCL') { atScl = sclEditor(b); B.appendChild(atScl); }
      else { P.hidden = false; atProps(b); atBodyRender(b); }
      atFillNames(); atCheck();
    } finally { if (ed && same) ed.scrollTop = keepY; }
  }
  function atHeadRender(H, b) {
    const k = atCur, row = mk('div', 'at-bhead');
    row.appendChild(mk('h2', null, atBlockLabel(b, k)));
    const kindTxt = { OB: 'Bloc d\'organisation : programme cyclique, exécuté à chaque cycle', FC: 'Fonction : sans mémoire, appelée avec des paramètres', FB: 'Bloc fonctionnel : avec mémoire (instance)' }[b.kind];
    row.appendChild(mk('span', 'sub', kindTxt));
    const tools = mk('div', 'row');
    const lang = mk('select'); [['LAD', 'LAD (CONT)'], ['FBD', 'FBD (LOG)'], ['SCL', 'SCL']].forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; lang.appendChild(o); });
    lang.value = b.lang; lang.setAttribute('aria-label', 'Langage du bloc');
    lang.addEventListener('change', () => atSetLang(b, lang.value, lang));
    const ll = mk('label', 'atf'); ll.appendChild(mk('span', 'sub', 'Langage')); ll.appendChild(lang); tools.appendChild(ll);
    if (!(b.kind === 'OB' && b.name === 'MAIN')) {
      const nm = mk('input', 'mono'); nm.value = b.name; nm.maxLength = 24; nm.setAttribute('aria-label', 'Nom du bloc');
      nm.addEventListener('change', () => { const v = nm.value.trim().toUpperCase(); if (v === b.name) return; if (!atOkName(v) || atDataTaken(v)) { atInfo('« ' + v + ' » : nom de bloc invalide ou déjà pris.', 'err'); nm.value = b.name; return; } atRenameAll([[b.name, v]]); });
      const ln = mk('label', 'atf'); ln.appendChild(mk('span', 'sub', 'Nom')); ln.appendChild(nm); tools.appendChild(ln);
      const del = mk('button', 'danger', 'Supprimer le bloc');
      twoStep(del, 'Supprimer le bloc', 'Confirmer la suppression', () => { atSnap(); atProj.blocks.splice(k, 1); atCur = atProj.blocks.findIndex((x) => x.kind === 'OB'); atCommit(); atInfo('Bloc ' + b.name + ' supprimé (les appels restants sont signalés en erreur).', 'sub'); atRender(true); });
      tools.appendChild(del);
    }
    if (b.kind === 'FB') {
      const insts = atProj.tags.filter((d) => d.t === b.name).map((d) => d.n);
      atProj.blocks.forEach((x) => x.iface.forEach((d) => { if (d.s === 'STAT' && d.t === b.name) insts.push(x.name + ' › ' + d.n); }));
      const sel = mk('select'); sel.setAttribute('aria-label', 'Instance observée');
      if (!insts.length) { const o = mk('option', null, 'aucune instance'); o.value = ''; sel.appendChild(o); }
      insts.forEach((n) => { const o = mk('option', null, n); o.value = n; sel.appendChild(o); });
      if (!atMonInst || insts.indexOf(atMonInst) < 0) atMonInst = insts[0] || '';
      sel.value = atMonInst; sel.addEventListener('change', () => { atMonInst = sel.value; });
      const li = mk('label', 'atf'); li.appendChild(mk('span', 'sub', 'Instance visualisée')); li.appendChild(sel); tools.appendChild(li);
    }
    row.appendChild(tools);
    const eb = mk('div', 'at-errbar'); eb.id = 'atErrBar'; eb.setAttribute('role', 'status');
    eb.addEventListener('click', () => { if (atErr && atErr.where) atGo(atErr.where); });
    row.appendChild(eb);
    H.appendChild(row);
  }
  function atSetLang(b, v, sel) {
    if (v === b.lang) return;
    if (b.lang !== 'SCL' && v !== 'SCL') {
      // Le schéma à contacts n'a pas de OU exclusif : on ne le dessine pas autrement qu'il ne s'exécute
      if (v === 'LAD' && b.nets.some((nt) => atHasX(nt.s))) {
        if (sel) sel.value = b.lang;
        atInfo('Le bloc ' + b.name + ' reste en FBD (LOG) : il contient une porte X (OU exclusif), que le schéma à contacts ne sait pas dessiner. Changez-la en & ou en >=1, puis passez en LAD.', 'err');
        return;
      }
      atSnap(); b.lang = v; if (atSel && atSel.gate) atSel = { net: atSel.net }; atCommit(); atRender(true); return;
    }
    if (b.lang === 'SCL') {
      if (!(b.body || '').replace(/\/\/.*$/gm, '').replace(/\(\*[\s\S]*?\*\)/g, '').trim()) { atSnap(); b.lang = v; b.nets = [atNewNet()]; b.body = ''; atCommit(); atRender(true); return; }
      // Conversion : une instruction devient un réseau ; refusée (sans rien changer) si une ligne n'a pas d'équivalent en schéma
      const types = atTypesFor(atProj, b);
      const r = atSclToNets(b.body, types, atProj, { lad: v === 'LAD' });
      if (r.bad) {
        if (sel) sel.value = b.lang;
        atInfo('Conversion en ' + v + ' impossible : ' + r.bad.length + ' instruction' + (r.bad.length > 1 ? 's' : '') + ' sans équivalent en schéma. Le bloc reste en SCL, rien n\'a changé.', 'err');
        r.bad.slice(0, 6).reverse().forEach((x) => atInfo(atBlockLabel(b, atCur) + ', ligne ' + x.line + ' : ' + x.why, 'err', { block: atCur, line: x.line }));
        return;
      }
      const was = atSameCode();
      atSnap(); b.lang = v; b.nets = r.nets.length ? r.nets : [atNewNet()]; b.body = ''; atSel = null;
      atCommit(); atEquiv = was ? { text: atText, loaded: loadedSrc } : null;
      atInfo('Bloc ' + b.name + ' converti en ' + v + ' : ' + r.nets.length + ' réseau' + (r.nets.length > 1 ? 'x' : '') + ' (Annuler pour revenir au SCL).', 'ok'); atRender(true); return;
    }
    // LAD/FBD → SCL : le code produit devient le texte du bloc (sans retour possible, sauf « Annuler »)
    atSnap();
    const ctx = { edge: 0, edgeName: (k, kind) => { const n = b.kind === 'FB' ? '_F' + k : ('_' + b.name).slice(0, 18) + '_F' + k; const d = { n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG', c: 'front (réseau converti)' }; if (b.kind === 'FB') b.iface.push(Object.assign({ s: 'STAT' }, d)); else atProj.tags.push(d); return n; } };
    b.body = b.nets.map((nt, k) => atNetScl(nt, k, ctx).join('\n')).join('\n\n');
    // Les résultats intermédiaires du texte produit (_RLO, _P1...) deviennent des variables temporaires du bloc
    const tmp = (ctx.rlo ? ['_RLO'] : []).concat(Array.from({ length: ctx.tmpMax || 0 }, (_, j) => '_P' + (j + 1)));
    tmp.forEach((n) => { if (!b.iface.some((d) => d.n === n)) b.iface.push({ s: 'TEMP', n, t: 'BOOL', c: 'résultat d\'un réseau converti' }); });
    b.lang = 'SCL'; b.nets = []; atCommit(); atInfo('Bloc ' + b.name + ' converti en SCL (Annuler pour revenir aux réseaux).', 'ok'); atRender(true);
  }
  // Interface du bloc : sections Input, Output, InOut, Static, Temp
  function atIfaceRender(I, b) {
    const allowed = { OB: ['TEMP'], FC: ['IN', 'OUT', 'INOUT', 'TEMP'], FB: ['IN', 'OUT', 'INOUT', 'STAT', 'TEMP'] }[b.kind];
    const det = mk('details', 'at-iface'); det.id = 'atIfaceBox';
    const ip = store.get('learnio.atelier.iface'); det.open = ip ? ip !== '0' : !window.matchMedia('(max-width: 760px)').matches;
    det.addEventListener('toggle', () => store.set('learnio.atelier.iface', det.open ? '1' : '0'));
    det.appendChild(mk('summary', null, 'Interface du bloc (' + b.iface.length + ' variable' + (b.iface.length > 1 ? 's' : '') + ')'));
    const tbl = mk('div', 'at-table');
    if (b.kind === 'FB') { const cols = mk('div', 'at-row tag at-cols'); ['Nom', 'Type', 'Valeur de départ', 'Commentaire', ''].forEach((t) => cols.appendChild(mk('span', 'sub', t))); tbl.appendChild(cols); }
    const fbs = atProj.blocks.filter((x) => x.kind === 'FB' && x !== b).map((x) => x.name);
    allowed.forEach((s) => {
      const sec = AT_SECS.find((x) => x[0] === s);
      const hd = mk('div', 'at-sec'); hd.appendChild(mk('strong', null, sec[2])); hd.appendChild(mk('span', 'sub', sec[1]));
      const addb = mk('button', 'mini', '＋'); addb.title = 'Ajouter une variable ' + sec[2];
      addb.addEventListener('click', () => { atSnap(); b.iface.push({ s, n: atFreeName(s === 'IN' ? 'IN' : s === 'OUT' ? 'OUT' : s === 'TEMP' ? 'TMP' : s === 'INOUT' ? 'IO' : 'STAT'), t: 'BOOL', c: '' }); atCommit(); atRender(true); });
      hd.appendChild(addb); tbl.appendChild(hd);
      b.iface.filter((d) => d.s === s).forEach((d, j) => {
        const r = mk('div', 'at-row' + (j % 2 ? ' alt' : ''));
        const nm = mk('input', 'mono'); nm.value = d.n; nm.maxLength = 24; nm.setAttribute('aria-label', 'Nom');
        nm.addEventListener('change', () => {
          const v = nm.value.trim().toUpperCase(); if (v === d.n) return;
          if (!atOkName(v) || b.iface.some((x) => x.n === v) || IO.some((x) => x.name === v)) { atInfo(atLooksAddr(v) ? '« ' + v + ' » est une adresse : les variables d\'un bloc n\'ont pas d\'adresse, donnez-leur un nom (exemple : MARCHE).' : '« ' + v + ' » : nom invalide ou déjà pris dans ce bloc.', 'err'); nm.value = d.n; return; }
          atSnap(); const old = d.n; d.n = v;
          if (b.lang === 'SCL') { const [ok, t] = renameInProgram([[old, v]], b.body || ''); if (ok) b.body = t; } else atRenameNets({ blocks: [b] }, [[old, v]]);
          // Les boîtes d'appel de ce bloc suivent le nouveau nom de paramètre
          atProj.blocks.forEach((x) => x.nets.forEach((nt) => nt.o.forEach((o) => { if (o.f === 'CALL' && o.b === b.name && o.p[old] != null) { o.p[v] = o.p[old]; delete o.p[old]; } })));
          atCommit(); atRender(true);
          if (s !== 'TEMP' && s !== 'STAT') atInfo('Paramètre renommé : vérifiez les appels de ' + b.name + ' écrits en SCL.', 'sub');
        });
        const ty = mk('select'); ty.setAttribute('aria-label', 'Type');
        (s === 'STAT' ? AT_BASE.concat(fbs) : AT_SIMPLE).concat(atProj.types.map((x) => x.name)).forEach((t) => { const o = mk('option', null, t); o.value = t; ty.appendChild(o); });
        if (![...ty.options].some((o) => o.value === d.t)) { const o = mk('option', null, d.t); o.value = d.t; ty.appendChild(o); }
        ty.value = d.t; ty.addEventListener('change', () => { atSnap(); d.t = ty.value; if (!atLit(d.t, d.v)) d.v = ''; atCommit(); atRender(true); });
        const cm = mk('input'); cm.value = d.c || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire');
        cm.addEventListener('change', () => { atSnap(); d.c = atTxt(cm.value, 80).replace(/@/g, ''); atCommit(); });
        const x = mk('button', 'mini danger', '✕'); x.title = 'Supprimer ' + d.n; x.addEventListener('click', () => { atSnap(); b.iface.splice(b.iface.indexOf(d), 1); atCommit(); atRender(true); });
        // Entrées, sorties et variables statiques d'un FB : une valeur de départ, reprise dans chacune de ses instances
        if ((b.kind === 'FB' && s !== 'INOUT' && s !== 'TEMP') || d.v) { r.classList.add('tag'); r.append(nm, ty, atStartEd(d), cm, x); } else r.append(nm, ty, cm, x);
        tbl.appendChild(r);
      });
    });
    det.appendChild(tbl); I.appendChild(det);
  }
  // Un bloc en schéma compte un nombre limité de réseaux : on le dit, au lieu de perdre les derniers à la relecture
  function atNetsFull(b) {
    if (b.nets.length < AT_MAX.nets) return false;
    atInfo('Rien n\'a été ajouté : un bloc compte ' + AT_MAX.nets + ' réseaux au plus. Continuez dans un nouveau bloc (FC), appelé depuis celui-ci.', 'err');
    return true;
  }
  // Copie le réseau k juste après lui. Ses temporisations, compteurs, fronts et appels de FB reçoivent leur propre
  // instance : deux réseaux qui appelleraient la même instance se marcheraient dessus.
  function atNetDup(b, k) {
    if (!b.nets[k] || atNetsFull(b)) return;
    atSnap();
    const nt = JSON.parse(JSON.stringify(b.nets[k]));
    nt.o.forEach((o) => {
      if (o.k !== 'box' || !o.i) return;
      const type = o.f === 'CALL' ? (atBlockKind(o.b) === 'FB' ? o.b : '') : (AT_BOX[o.f] || {}).inst;
      if (type) o.i = atNewInstance(b, o.f === 'CALL' ? o.b.slice(0, 16) + '_I' : type === 'CTU' || type === 'CTD' ? 'C' : type === 'R_TRIG' || type === 'F_TRIG' ? 'FR' : 'T', type);
    });
    b.nets.splice(k + 1, 0, nt); atSel = { net: k + 1 };
    atInfo('Réseau ' + (k + 1) + ' copié : la copie est le réseau ' + (k + 2) + '.', 'ok');
    atCommit(); atRender(true);
  }
  // Réseaux du bloc (LAD/FBD)
  function atBodyRender(b, live) {
    const B = $('atBody');
    if (live && B.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const keepY = B.scrollTop;
    B.textContent = '';
    const st = new Map(); st.edge = 0;
    b.nets.forEach((nt, k) => {
      const card = mk('div', 'net' + (atSel && atSel.net === k ? ' cur' : '') + (atErr && atErr.where && atErr.where.block === atCur && atErr.where.net === k ? ' bad' : ''));
      const hd = mk('div', 'net-h');
      hd.appendChild(mk('strong', null, 'Réseau ' + (k + 1) + ' :'));
      const ti = mk('input'); ti.value = nt.t; ti.maxLength = 80; ti.placeholder = 'Titre du réseau'; ti.setAttribute('aria-label', 'Titre du réseau ' + (k + 1));
      ti.addEventListener('change', () => { atSnap(); nt.t = atTxt(ti.value, 80); atCommit(); });
      hd.appendChild(ti);
      const mv = (d) => { const j = k + d; if (j < 0 || j >= b.nets.length) return; atSnap(); b.nets.splice(j, 0, b.nets.splice(k, 1)[0]); atSel = { net: j }; atCommit(); atRender(true); };
      const up = mk('button', 'mini', '↑'); up.title = 'Monter'; up.disabled = k === 0; up.addEventListener('click', () => mv(-1));
      const dn = mk('button', 'mini', '↓'); dn.title = 'Descendre'; dn.disabled = k === b.nets.length - 1; dn.addEventListener('click', () => mv(1));
      const cp = mk('button', 'mini', '⧉'); cp.title = 'Dupliquer le réseau'; cp.setAttribute('aria-label', 'Dupliquer le réseau ' + (k + 1)); cp.dataset.dup = String(k);
      cp.addEventListener('click', () => atNetDup(b, k));
      const x = mk('button', 'mini danger', '✕'); x.title = 'Supprimer le réseau';
      x.addEventListener('click', () => { atSnap(); b.nets.splice(k, 1); atSel = null; atCommit(); atRender(true); });
      hd.append(up, dn, cp, x);
      card.appendChild(hd);
      const cm = mk('input', 'net-c'); cm.value = nt.c; cm.maxLength = 300; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire du réseau ' + (k + 1));
      cm.addEventListener('change', () => { atSnap(); nt.c = atTxt(cm.value, 300); atCommit(); });
      card.appendChild(cm);
      const wrap = mk('div', 'net-w'), svg0 = atNetSvg(b, nt, k, live || null, st); wrap.atSig = atSvgSig(svg0); wrap.appendChild(svg0); card.appendChild(wrap);
      card.addEventListener('click', (ev) => { if (ev.target === card || ev.target === hd) { atSel = { net: k }; atRender(); } });
      B.appendChild(card);
    });
    const add = mk('button', 'net-add', '＋ Ajouter un réseau');
    add.addEventListener('click', () => { if (atNetsFull(b)) return; atSnap(); const j = atSel && atSel.net != null ? atSel.net + 1 : b.nets.length; b.nets.splice(j, 0, atNewNet()); atSel = { net: j }; atCommit(); atRender(true); });
    B.appendChild(add);
    B.scrollTop = keepY;
  }
  // Visualisation : ce que montre le dessin d'un réseau (classes et textes). Sert à ne redessiner que ce qui change.
  function atSvgSig(svg) {
    let s = '';
    svg.querySelectorAll('*').forEach((e) => { s += (e.getAttribute('class') || '') + '|' + (e.childElementCount ? '' : e.textContent) + ';'; });
    return s;
  }
  // Visualisation en direct : les réseaux restent en place, seul le dessin d'un réseau dont une valeur a changé est remplacé
  // (avant, tout était reconstruit quatre fois par seconde : un clic pouvait tomber sur un élément déjà remplacé).
  let atPress = false;
  $('atBody').addEventListener('pointerdown', () => { atPress = true; }, true);
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => { atPress = false; }, true);
  function atBodyLive(b, live) {
    const B = $('atBody'), wraps = B.querySelectorAll('.net > .net-w');
    if (wraps.length !== b.nets.length) { atBodyRender(b, live); return; }
    if (atPress || (B.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) return; // un geste est en cours
    const st = new Map(); st.edge = 0;
    b.nets.forEach((nt, k) => {
      const svg = atNetSvg(b, nt, k, live, st), sig = atSvgSig(svg), w = wraps[k];
      if (w.atSig === sig) return;
      w.atSig = sig; w.replaceChildren(svg);
    });
  }
  // Instructions (à droite) : LAD/FBD → instructions ; SCL → modèles de code à insérer
  function atInstrRender(R, b) {
    R.textContent = '';
    R.appendChild(mk('div', 'at-th', b.lang === 'SCL' ? 'Modèles SCL' : 'Instructions'));
    const others = atProj.blocks.filter((x) => x.kind !== 'OB' && x !== b);
    if (b.lang === 'SCL') {
      const snips = [['IF … THEN … END_IF', 'IF  THEN\n  \nEND_IF;'], ['IF … ELSE …', 'IF  THEN\n  \nELSE\n  \nEND_IF;'], ['Temporisation TON', 'T1(IN := , PT := T#1S);'], ['Impulsion TP', 'T1(IN := , PT := T#1S);'],
        ['Compteur CTU', 'C1(CU := , R := , PV := 5);'], ['Front montant R_TRIG', 'F1(CLK := );'], ['Mise à 1 (S)', 'IF  THEN\n  X := TRUE;\nEND_IF;'], ['Mise à 0 (R)', 'IF  THEN\n  X := FALSE;\nEND_IF;']];
      others.forEach((x) => { const args = x.iface.filter((d) => d.s !== 'STAT' && d.s !== 'TEMP').map((d) => d.n + (d.s === 'OUT' ? ' => ' : ' := ')).join(', '); snips.push(['Appel de ' + x.name + ' [' + x.kind + ']', (x.kind === 'FB' ? 'INSTANCE' : x.name) + '(' + args + ');']); });
      snips.forEach(([t, code], j) => {
        const bt = mk('button', 'ins' + (j % 2 ? ' alt' : ''), t);
        bt.addEventListener('mousedown', (ev) => ev.preventDefault());
        bt.addEventListener('click', () => { if (!atScl) return; const ta = atScl.ta; const s = ta.selectionStart; ta.setRangeText(code, s, ta.selectionEnd, 'end'); ta.focus(); ta.dispatchEvent(new Event('input')); });
        R.appendChild(bt);
      });
      R.appendChild(mk('p', 'sub', 'Ctrl+Espace : liste des noms. Les noms locaux peuvent s\'écrire #nom et les globaux "nom", comme dans TIA Portal.'));
      return;
    }
    let fam = '', j = 0;
    AT_INSTR.forEach(([id, l1, l2, f]) => {
      if (f !== fam) { fam = f; R.appendChild(mk('div', 'at-fam', f)); j = 0; }
      R.appendChild(atInstrBtn(id, b.lang === 'LAD' ? l1 : l2, j++));
    });
    if (others.length) { R.appendChild(mk('div', 'at-fam', 'Blocs du programme')); others.forEach((x, k) => R.appendChild(atInstrBtn('call:' + x.name, x.name + ' [' + x.kind + ']', k))); }
  }
  function atInstrBtn(id, label, j) {
    const bt = mk('button', 'ins' + (j % 2 ? ' alt' : ''), label);
    bt.draggable = true;
    bt.addEventListener('dragstart', (ev) => { atDragInstr = id; try { ev.dataTransfer.setData('text/plain', id); ev.dataTransfer.effectAllowed = 'copy'; } catch (e) { /* glisser non pris en charge */ } });
    bt.addEventListener('dragend', () => { atDragInstr = null; });
    bt.addEventListener('click', () => atInsert(id));
    return bt;
  }
  // Table des variables API : entrées/sorties de la scène (lecture) et mémentos, instances...
  function atTagsRender(H, B) {
    H.appendChild(mk('h2', null, 'Variables API'));
    H.appendChild(mk('p', 'sub', 'Les entrées et sorties viennent de l\'usine (renommez les pièces en mode Édition). Les autres variables sont globales : tous les blocs peuvent les lire et les écrire. Dans le code, on écrit le nom ou l\'adresse (%I0.0, %M2.1, %MW10). Différence avec un vrai automate : une adresse ne désigne qu\'une variable (%MW2 et %M2.0 ne partagent pas la même mémoire).'));
    const tbl = mk('div', 'at-table');
    const hd = mk('div', 'at-sec'); hd.appendChild(mk('strong', null, 'Entrées et sorties de l\'usine')); tbl.appendChild(hd);
    let bi = 0, bq = 0, wi = 0, wq = 0;
    IO.forEach((d, j) => {
      const r = mk('div', 'at-row io' + (j % 2 ? ' alt' : ''));
      let a; if (d.int) { a = '%' + (d.input ? 'I' : 'Q') + 'W' + (64 + 2 * (d.input ? wi++ : wq++)); } else { const nn = d.input ? bi++ : bq++; a = '%' + (d.input ? 'I' : 'Q') + Math.floor(nn / 8) + '.' + (nn % 8); }
      r.append(mk('span', 'mono', d.name), mk('span', 'sub', d.int ? 'INT' : 'BOOL'), mk('span', 'mono sub', a));
      const cm = mk('input'); cm.value = comments[d.name] || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire de ' + d.name);
      cm.addEventListener('change', () => { const v = okCmt(cm.value); if (v) comments[d.name] = v; else delete comments[d.name]; store.set(K_CMT, JSON.stringify(comments)); });
      r.appendChild(cm); tbl.appendChild(r);
    });
    const hd2 = mk('div', 'at-sec'); hd2.appendChild(mk('strong', null, 'Variables globales (mémentos, temporisations, instances)'));
    const auto = mk('button', 'mini', 'Adresses automatiques'); auto.title = 'Donne une adresse %M ou %MW à chaque variable BOOL ou INT qui n\'en a pas';
    auto.addEventListener('click', () => { atSnap(); let n2 = 0; atProj.tags.forEach((d) => { if (!d.a && ['BOOL', 'INT', 'DINT', 'TIME'].indexOf(d.t) >= 0) { d.a = atFreeAddr(atProj, d.t); n2++; } }); atCommit(); atInfo(n2 + ' adresse' + (n2 > 1 ? 's' : '') + ' donnée' + (n2 > 1 ? 's' : '') + '.', 'ok'); atRender(true); });
    const add = mk('button', 'mini', '＋'); add.title = 'Ajouter une variable';
    add.addEventListener('click', () => { atSnap(); atProj.tags.push({ n: atFreeName('VAR_'), t: 'BOOL', c: '', a: atFreeAddr(atProj, 'BOOL') }); atCommit(); atRender(true); });
    hd2.append(add, auto); tbl.appendChild(hd2);
    const cols = mk('div', 'at-row tag at-cols'); ['Nom', 'Type', 'Adresse', 'Commentaire', ''].forEach((t) => cols.appendChild(mk('span', 'sub', t))); tbl.appendChild(cols);
    const fbs = atProj.blocks.filter((x) => x.kind === 'FB').map((x) => x.name);
    atProj.tags.forEach((d, j) => {
      const r = mk('div', 'at-row' + (j % 2 ? ' alt' : ''));
      const nm = mk('input', 'mono'); nm.value = d.n; nm.maxLength = 24; nm.setAttribute('aria-label', 'Nom');
      nm.addEventListener('change', () => { const v = nm.value.trim().toUpperCase(); if (v === d.n) return; if (!atOkName(v)) { atInfo(atBadName(v), 'err'); nm.value = d.n; return; } if (!atRenameAll([[d.n, v]])) nm.value = d.n; });
      const ty = mk('select'); ty.setAttribute('aria-label', 'Type');
      AT_BASE.concat(fbs, atProj.types.map((x) => x.name)).forEach((t) => { const o = mk('option', null, t); o.value = t; ty.appendChild(o); });
      if (![...ty.options].some((o) => o.value === d.t)) { const o = mk('option', null, d.t); o.value = d.t; ty.appendChild(o); }
      ty.value = d.t; ty.addEventListener('change', () => {
        atSnap(); const was = d.t; d.t = ty.value;
        // L'adresse suit le type : bit pour un BOOL, mot pour un INT, rien pour une temporisation ou une instance
        const okBit = d.t === 'BOOL', okWord = ['INT', 'DINT', 'TIME'].indexOf(d.t) >= 0;
        if (!(okBit && /\./.test(d.a || '')) && !(okWord && /^%MW/.test(d.a || ''))) d.a = (okBit || okWord) && (d.a || was) ? atFreeAddr(atProj, d.t, d) : '';
        // Un INT devenu DINT ou durée prend quatre octets au lieu de deux : s'il déborde sur la variable suivante, il change d'adresse
        const ov = d.a ? atOverlap(atProj, d.a, d.t, d) : null, old = d.a;
        if (ov) d.a = atFreeAddr(atProj, d.t, d);
        atCommit(); atRender(true);
        if (ov) atInfo(d.n + ' passe de ' + old + ' à ' + (d.a || 'aucune adresse') + ' : en ' + d.t + ', ' + old + ' occuperait les mêmes octets que ' + ov.a + ' (' + ov.n + ').', 'ok');
      });
      const ad = mk('input', 'mono'); ad.value = d.a || ''; ad.maxLength = 10; ad.placeholder = ['BOOL', 'INT', 'DINT', 'TIME'].indexOf(d.t) >= 0 ? 'aucune' : '—'; ad.setAttribute('aria-label', 'Adresse de ' + d.n);
      ad.disabled = ['BOOL', 'INT', 'DINT', 'TIME'].indexOf(d.t) < 0;
      ad.addEventListener('change', () => {
        let v = ad.value.trim().toUpperCase(); if (v && v[0] !== '%') v = '%' + v;
        if (v && !AT_ADDR.test(v)) { atInfo('« ' + v + ' » : adresse invalide. Un BOOL prend un bit (%M2.1), un INT un mot (%MW10).', 'err'); ad.value = d.a || ''; return; }
        if (v && /^%[IQ]/.test(v)) { atInfo(v + ' est une adresse d\'entrée ou de sortie de l\'usine : utilisez une adresse %M (mémento).', 'err'); ad.value = d.a || ''; return; }
        if (v && atProj.tags.some((x) => x !== d && x.a === v)) { atInfo('L\'adresse ' + v + ' est déjà utilisée par ' + atProj.tags.find((x) => x !== d && x.a === v).n + '.', 'err'); ad.value = d.a || ''; return; }
        const ov = v ? atOverlap(atProj, v, d.t, d) : null;
        if (ov) { atInfo(v + ' occupe les mêmes octets que ' + ov.a + ' (' + ov.n + ') : sur un vrai automate, les deux variables partageraient la même mémoire. Prenez une adresse libre' + (atFreeAddr(atProj, d.t, d) ? ', par exemple ' + atFreeAddr(atProj, d.t, d) : '') + '.', 'err'); ad.value = d.a || ''; return; }
        atSnap(); d.a = v; atCommit(); atRender(true);
      });
      const cm = mk('input'); cm.value = d.c || ''; cm.maxLength = 80; cm.placeholder = 'Commentaire'; cm.setAttribute('aria-label', 'Commentaire de ' + d.n);
      cm.addEventListener('change', () => { atSnap(); d.c = atTxt(cm.value, 80).replace(/@/g, ''); if (d.c) comments[d.n] = d.c; else delete comments[d.n]; store.set(K_CMT, JSON.stringify(comments)); atCommit(); });
      const x = mk('button', 'mini danger', '✕'); x.title = 'Supprimer ' + d.n; x.addEventListener('click', () => { atSnap(); atProj.tags.splice(j, 1); atCommit(); atRender(true); });
      r.classList.add('tag'); r.append(nm, ty, ad, cm, x); tbl.appendChild(r);
      // Une variable de la table démarre à 0 : la valeur écrite dans le texte est refusée par l'automate, on propose de la retirer
      if (d.v) { const rv = mk('button', 'mini', 'Retirer la valeur de départ ' + d.v + ' de ' + d.n); rv.addEventListener('click', () => { atSnap(); d.v = ''; atCommit(); atRender(true); atInfo('Pour une valeur de départ, rangez la donnée dans un bloc de données.', 'sub'); }); tbl.appendChild(rv); }
    });
    B.appendChild(tbl);
  }
  // « Ajouter un nouveau bloc » (comme dans TIA Portal)
  function atNewBlockRender(H, B) {
    H.appendChild(mk('h2', null, 'Ajouter un nouveau bloc'));
    const f = mk('div', 'at-new');
    const kinds = [['FC', 'Fonction (FC)', 'Sans mémoire : les mêmes entrées donnent les mêmes sorties. Pour un calcul ou une commande simple.'], ['FB', 'Bloc fonctionnel (FB)', 'Avec mémoire (instance) : temporisations, compteurs, états d\'une machine. Chaque instance a ses propres données.']];
    let kind = 'FC', lang = 'LAD';
    const kk = mk('div', 'seg'); const kb = kinds.map(([v, t]) => { const bt = mk('button', null, t); bt.setAttribute('aria-pressed', String(v === kind)); bt.addEventListener('click', () => { kind = v; kb.forEach((x, j) => x.setAttribute('aria-pressed', String(kinds[j][0] === kind))); help.textContent = kinds.find((x) => x[0] === kind)[2]; }); kk.appendChild(bt); return bt; });
    const help = mk('p', 'sub', kinds[0][2]);
    const lsel = mk('select'); [['LAD', 'LAD (CONT)'], ['FBD', 'FBD (LOG)'], ['SCL', 'SCL']].forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; lsel.appendChild(o); }); lsel.addEventListener('change', () => { lang = lsel.value; });
    const nm = mk('input', 'mono'); nm.maxLength = 24; nm.placeholder = 'CONVOYEUR'; nm.setAttribute('aria-label', 'Nom du bloc');
    const go = mk('button', 'primary', 'Créer le bloc');
    go.addEventListener('click', () => {
      const v = nm.value.trim().toUpperCase();
      if (!atOkName(v) || atDataTaken(v)) { atInfo('« ' + (v || '?') + ' » : nom invalide ou déjà pris (lettres, chiffres et _, 24 caractères au plus).', 'err'); return; }
      atSnap();
      const blk = { kind, name: v, lang, iface: [], body: lang === 'SCL' ? '// ' + (kind === 'FC' ? 'Fonction' : 'Bloc fonctionnel') + ' ' + v + '\n' : '', nets: lang === 'SCL' ? [] : [atNewNet()], cmt: '' };
      const ob = atProj.blocks.findIndex((x) => x.kind === 'OB');
      atProj.blocks.splice(ob < 0 ? atProj.blocks.length : ob, 0, blk);
      atCur = atProj.blocks.indexOf(blk); atView = 'block'; atSel = null;
      atCommit(); atInfo('Bloc ' + v + ' [' + kind + '] créé. Ajoutez son interface (entrées, sorties) puis appelez-le depuis Main.', 'ok'); atRender(true);
    });
    const l1 = mk('label', 'atf'); l1.append(mk('span', 'sub', 'Nom'), nm);
    const l2 = mk('label', 'atf'); l2.append(mk('span', 'sub', 'Langage'), lsel);
    f.append(kk, help, l1, l2, go); B.appendChild(f);
  }

  // ---------- Visualisation en ligne ----------
  function atLive(b) {
    const V = watchValues(state());
    const fbInst = b.kind === 'FB' ? (atMonInst.indexOf(' › ') > 0 ? atMonInst.split(' › ')[1] : atMonInst) : '';
    // Une instance multi-instance (FB dans un FB) : l'instance mère est celle visualisée de ce bloc mère, si elle existe
    const fbPrefix = (() => {
      if (!fbInst) return '';
      if (atMonInst.indexOf(' › ') < 0) return fbInst;
      const mother = atMonInst.split(' › ')[0], mi = atProj.tags.find((d) => d.t === mother);
      return mi ? mi.n + '.' + fbInst : '';
    })();
    const AD = atAddrs(atProj);
    const key = (op) => {
      if (AD.byAddr[String(op || '').toUpperCase()]) return AD.byAddr[String(op).toUpperCase()];
      const m = /^([#"]?)([A-Z_][A-Z0-9_]*)"?(.*)$/.exec(String(op || '').toUpperCase()); if (!m) return null;
      const loc = b.iface.find((d) => d.n === m[2]), base = m[2], rest = m[3];
      if (!loc || m[1] === '"') return base + rest;
      if (b.kind === 'OB') return b.name + '#.' + base + rest;
      if (b.kind === 'FC' || loc.s === 'TEMP') return b.name + '#1.' + base + rest;
      return fbPrefix ? fbPrefix + '.' + base + rest : null;
    };
    const val = (op) => {
      const u = String(op || '').toUpperCase(); if (!u) return null;
      if (u === 'TRUE') return 1; if (u === 'FALSE') return 0;
      if (/^-?\d+$/.test(u)) return parseInt(u, 10);
      const tm = atDurMs(u); if (tm != null) return tm;
      if (/^16#/.test(u)) return parseInt(u.slice(3), 16);
      const k = key(u), x = k && V[k]; return x ? x.v : null;
    };
    const isBool = (op) => { const k = key(op), x = k && V[k]; return !!(x && x.b); };
    const edge = (k) => { const n = b.kind === 'FB' ? (fbPrefix ? fbPrefix + '._F' + k : null) : ('_' + b.name).slice(0, 18) + '_F' + k; const x = n && V[n + '.Q']; return x ? x.v : null; };
    const cond = (expr) => { const m = /^\s*(NOT\s+)?([#"]?[A-Z_][A-Z0-9_]*"?(?:\.[A-Z_][A-Z0-9_]*)*)\s*$/i.exec(expr); if (!m) return null; const v = val(m[2]); return v == null ? null : (m[1] ? !v : !!v); };
    return { val, edge, isBool, cond };
  }
  let atMonT = 0, atMonHold = false;
  function atMonTick() {
    if (!atOpen) return;
    // Programme changé ailleurs (fenêtre détachée, page Programme...) : l'atelier le relit
    const ae = document.activeElement;
    if (src.value !== atSeen && !(ae && $('atelier').contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) {
      atSync(false); atRender(true); atInfo('Le programme a changé en dehors de l\'atelier : il a été relu.', 'sub');
    }
    if (exo && exo.ok && !exo.told) { exo.told = true; atInfo('Exercice réussi : tous les objectifs sont atteints.', 'ok'); }
    atDataLive(); // valeurs actuelles du bloc de données ouvert
    if (!atMon) { atMonHold = false; atStatus(); return; }
    const b = atProj.blocks[atCur];
    // Le schéma affiché n'est pas celui que l'automate exécute (modifié et pas rechargé) : ses couleurs mentiraient
    if (!atSameCode()) {
      if (!atMonHold) { atMonHold = true; atInfo('Visualisation en pause : ce bloc est modifié et pas encore chargé, l\'automate exécute toujours l\'ancien programme. « Charger » relance la visualisation.', 'sub');
        // En SCL, seules les couleurs s'effacent : redessiner le bloc retirerait le champ sous les doigts, en pleine frappe
        if (atView === 'block' && b && b.lang === 'SCL' && atScl) atScl.paint(null); else atRender(true); }
      atStatus(); return;
    }
    if (atMonHold) { atMonHold = false; atInfo('Visualisation reprise : le programme affiché est celui de l\'automate.', 'sub'); }
    if (atView === 'block' && b) {
      const live = atLive(b);
      if (b.lang === 'SCL') { if (atScl) atScl.paint(live); } else atBodyLive(b, live);
    }
    atStatus();
  }

  // ---------- Ouvrir / fermer ----------
  function atOpenUI() {
    atSync(false);
    if (!atProj) atSync(true);
    atOpen = true; $('atelier').hidden = false; document.body.classList.add('at-open');
    atUndoBtns(); atStatus(); atRender(true);
    if (!atMsgs.length) atInfo('Bienvenue dans l\'atelier. Choisissez un bloc à gauche. « Compiler » vérifie, « Charger » envoie le programme dans l\'automate.', 'sub');
    clearInterval(atMonT); atMonT = setInterval(atMonTick, 250);
  }
  function atClose() {
    atOpen = false; $('atelier').hidden = true; document.body.classList.remove('at-open'); clearInterval(atMonT);
    if (atText && src.value !== atText) src.value = atText;
  }
  $('atOpen').addEventListener('click', atOpenUI);
  $('atOpen2').addEventListener('click', atOpenUI);
  // Depuis l'onglet Ladder : Main s'ouvre toujours en LAD (converti s'il est en SCL, basculé s'il est en FBD)
  $('atOpen3').addEventListener('click', () => {
    atOpenUI();
    const k = atProj.blocks.findIndex((x) => x.kind === 'OB');
    if (k < 0) return;
    atView = 'block'; atCur = k; atSel = null;
    if (atProj.blocks[k].lang !== 'LAD') atSetLang(atProj.blocks[k], 'LAD', null);
    atRender(true);
  });
  $('atClose').addEventListener('click', atClose);
  $('atCompile').addEventListener('click', atCompile);
  $('atLoad').addEventListener('click', atLoad);
  $('atRun').addEventListener('click', () => { if (mode !== 'sim') $('mSim').click(); $('bRun').click(); atStatus(); });
  $('atStop').addEventListener('click', () => { $('bStop').click(); atStatus(); });
  $('atMon').addEventListener('click', () => { atMon = !atMon; $('atMon').setAttribute('aria-pressed', String(atMon)); if (!atMon) atRender(true); else atInfo('Visualisation : les contacts et fils passants sont en vert. Elle montre le programme chargé dans l\'automate.', 'sub'); });
  $('atUndo').addEventListener('click', () => atRestore(atUndoS, atRedoS));
  $('atRedo').addEventListener('click', () => atRestore(atRedoS, atUndoS));
  // Clavier : dans l'atelier, les raccourcis de l'usine ne s'appliquent pas
  document.addEventListener('keydown', (e) => {
    if (!atOpen || !$('tiaWin').hidden) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
    const mod = e.ctrlKey || e.metaKey;
    // Le curseur va tout seul dans le champ d'un élément qu'on vient de poser : tant que ce champ est vide, les raccourcis
    // de l'atelier restent valables (Annuler, Rétablir, Suppr), et Échap quitte le champ.
    const inProps = typing && $('atProps').contains(document.activeElement), free = !typing || (inProps && !document.activeElement.value);
    if (mod && e.key === 'Enter') { e.preventDefault(); atLoad(); }
    else if (mod && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); atCompile(); }
    else if (free && mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); atRestore(e.shiftKey ? atRedoS : atUndoS, e.shiftKey ? atUndoS : atRedoS); }
    else if (free && mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); atRestore(atRedoS, atUndoS); }
    else if ((!typing && (e.key === 'Delete' || e.key === 'Backspace')) || (free && typing && e.key === 'Delete')) { e.preventDefault(); atDelete(); }
    else if (inProps && e.key === 'Escape') { e.preventDefault(); atPick = null; document.activeElement.blur(); atPickDraw(atProj.blocks[atCur]); }
    else if (!typing && e.key === 'Escape') { atSel = null; atRender(); }
    else if (typing) return; // la frappe va au champ (complétion, retrait...)
    // Les autres touches restent dans l'atelier (pas de déplacement de pièce de l'usine pendant qu'on programme)
    e.stopImmediatePropagation();
  }, true);
  // Un brouillon non chargé (page rechargée) revient dans l'atelier
  (() => {
    const d = store.get(K_DRAFT);
    if (DET || typeof d !== 'string' || !d || d.length > PROG_MAX || d === src.value) return;
    src.value = d;
  })();

  // Message clair quand le nom tapé n'en est pas un (souvent une adresse façon Siemens)
  function atBadName(v) {
    if (atLooksAddr(v)) return '« ' + v + ' » est une adresse, pas un nom : donnez un nom à la variable (exemple : MARCHE) et mettez ' + (v[0] === '%' ? v : '%' + v) + ' dans la colonne Adresse.';
    return '« ' + v + ' » : nom invalide (lettres, chiffres et _, 24 caractères au plus, sans commencer par un chiffre).';
  }

  // ---------- Onglet Ladder : les réseaux du programme chargé, tels qu'écrits dans l'atelier ----------
  // Un gros programme (ouvert depuis TIA, par exemple) se regarde un bloc à la fois ; et le dessin, refait en continu pour
  // montrer les états, se repose d'autant plus longtemps qu'il a coûté cher : la page reste vive.
  let ladProjKey = null, ladProj = null, ladT = 0, ladBlk = '';
  const LAD_ALL = 40;
  const ladPick = mk('select'); ladPick.id = 'ladBlk'; ladPick.setAttribute('aria-label', 'Bloc affiché'); ladPick.hidden = true;
  $('ladNets').before(ladPick);
  ladPick.addEventListener('change', () => { ladBlk = ladPick.value; ladT = 0; atLadderView(); });
  function atLadderView() {
    const box = $('ladNets');
    if (ladProjKey !== loadedSrc) {
      ladProjKey = loadedSrc; ladProj = loadedSrc ? atParse(loadedSrc) : null; ladT = 0;
      const bl = ladProj ? ladProj.blocks : [], big = bl.length > 1 && bl.reduce((n, b) => n + b.nets.length, 0) > LAD_ALL;
      ladPick.hidden = !big; ladPick.textContent = '';
      if (big) {
        if (!bl.some((b) => b.name === ladBlk)) ladBlk = (bl.find((b) => b.kind === 'OB') || bl[0]).name;
        bl.forEach((b) => { const o = mk('option', null, (b.name === 'MAIN' ? 'Main' : b.name) + ' (' + b.kind + ', ' + (b.lang === 'SCL' ? 'SCL' : b.nets.length + ' réseau' + (b.nets.length > 1 ? 'x' : '')) + ')'); o.value = b.name; o.selected = b.name === ladBlk; ladPick.appendChild(o); });
      } else ladBlk = '';
    }
    const useIt = !!(ladProj && ladProj.blocks.some((b) => b.lang !== 'SCL'));
    box.hidden = !useIt; if (!useIt) ladPick.hidden = true;
    if (!useIt) return false;
    const now = performance.now(); if (now < ladT) return true;
    // Le dessin des réseaux lit le projet « courant » : on prête le programme chargé le temps du dessin
    const keep = [atProj, atSel, atMonInst, atCur];
    try {
      atProj = ladProj; atSel = null;
      const frag = document.createDocumentFragment();
      ladProj.blocks.forEach((b, k) => {
        if (ladBlk && b.name !== ladBlk) return;
        atCur = k;
        frag.appendChild(mk('h4', null, atBlockLabel(b, k) + ' · ' + b.lang));
        if (b.lang === 'SCL') { frag.appendChild(mk('p', 'sub', 'Bloc écrit en SCL : ouvrez l\'atelier pour le voir.')); return; }
        atMonInst = b.kind === 'FB' ? ((ladProj.tags.find((d) => d.t === b.name) || {}).n || '') : '';
        const live = progOk ? atLive(b) : null, st = new Map(); st.edge = 0;
        b.nets.forEach((nt, j) => {
          const card = mk('div', 'net');
          card.appendChild(mk('div', 'net-h', 'Réseau ' + (j + 1) + (nt.t ? ' : ' + nt.t : '')));
          if (nt.c) card.appendChild(mk('p', 'sub', nt.c));
          const w = mk('div', 'net-w'); w.appendChild(atNetSvg(b, nt, j, live, st)); card.appendChild(w);
          frag.appendChild(card);
        });
      });
      box.textContent = ''; box.appendChild(frag);
      const t1 = performance.now(); ladT = t1 + Math.min(2000, Math.max(200, 5 * (t1 - now)));
    } finally { [atProj, atSel, atMonInst, atCur] = keep; }
    return true;
  }
  // ---------- Menu d'une pièce (clic droit, ou appui long au doigt), en 2D comme en 3D ----------
  // Fiche, signaux en direct (avec forçage), renommer, régler, voir dans le programme, pivoter, supprimer.
  // pmOpen : n° de la pièce, -2 pour le menu de l'atelier, -1 fermé. pmEval : valeur en direct d'un opérande de l'atelier.
  let pmOpen = -1, pmT = 0, pmEval = null;
  function pmClose() { pmOpen = -1; pmEval = null; clearInterval(pmT); const m = $('pmenu'); if (m) m.hidden = true; }
  function pmPlace(m, x, y) {
    m.hidden = false;
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(6, Math.min(x, window.innerWidth - w - 6)) + 'px';
    m.style.top = Math.max(6, Math.min(y, window.innerHeight - h - 6)) + 'px';
  }
  function partMenu(i, x, y) {
    const p = scene.parts[i];
    if (!p || !POSED(p)) return;
    const d = api3d.describe(i);
    if (!d) return;
    pmOpen = i;
    const m = $('pmenu'); m.textContent = '';
    const head = mk('div', 'pm-h'); head.appendChild(mk('strong', null, d.title));
    const x0 = mk('button', 'mini', '✕'); x0.setAttribute('aria-label', 'Fermer'); x0.addEventListener('click', pmClose); head.appendChild(x0);
    m.appendChild(head); m.appendChild(mk('p', 'sub pm-w', d.where));
    // Signaux en direct, avec forçage (comme la table de forçage)
    const tbl = mk('div', 'pm-sig');
    const ios = IO.map((dd, k) => ({ dd, k })).filter((o) => (BELTS.has(p.t) ? o.dd.name === p.name : o.dd.part === i));
    if (!ios.length) tbl.appendChild(mk('p', 'sub', d.none || 'Pas de signal.'));
    ios.forEach((o, j) => {
      const r = mk('div', 'pm-row' + (j % 2 ? ' alt' : ''));
      r.appendChild(mk('span', 'mono', o.dd.name));
      r.appendChild(mk('span', 'sub', (o.dd.input ? 'entrée' : 'sortie') + (KIND_TXT[o.dd.kind] ? ' · ' + KIND_TXT[o.dd.kind] : '')));
      const v = mk('span', 'mono pm-v'); v.dataset.k = String(o.k); r.appendChild(v);
      const fz = mk('span', 'pm-f');
      if (!o.dd.int) {
        [['1', 2], ['0', 1], ['×', 0]].forEach(([t, mo]) => { const b = mk('button', 'mini', t); b.title = mo ? 'Forcer à ' + t : 'Arrêter le forçage'; if (!mo) b.dataset.unf = String(o.k); b.addEventListener('click', () => { X.set_force(o.k, mo); pmTick(); }); fz.appendChild(b); });
      } else {
        const inp = mk('input', 'mono'); inp.type = 'number'; inp.style.width = '80px'; inp.setAttribute('aria-label', 'Valeur forcée de ' + o.dd.name);
        const b = mk('button', 'mini', 'Forcer'); b.addEventListener('click', () => { const n = parseInt(inp.value, 10); if (Number.isFinite(n) && n >= -32768 && n <= 32767) { X.set_force_int(o.k, 1, n); pmTick(); } });
        const s0 = mk('button', 'mini', '×'); s0.title = 'Arrêter le forçage'; s0.dataset.unf = String(o.k); s0.addEventListener('click', () => { X.set_force_int(o.k, 0, 0); pmTick(); });
        fz.append(inp, b, s0);
      }
      r.appendChild(fz); tbl.appendChild(r);
    });
    m.appendChild(tbl);
    // Actions
    const acts = mk('div', 'pm-acts');
    const act = (t, fn) => { const b = mk('button', null, t); b.addEventListener('click', () => { fn(); }); acts.appendChild(b); return b; };
    act('⚙ Régler', () => { pmClose(); if (mode !== 'edit') $('mEdit').click(); setTool('sel'); setSelection([i]); edMsg('', false); });
    const rn = act('✎ Renommer', () => {
      rn.hidden = true;
      const f = mk('span', 'pm-rn'), inp = mk('input', 'mono'); inp.value = p.name || ''; inp.maxLength = 24; inp.setAttribute('aria-label', 'Nouveau nom');
      const ok = mk('button', 'primary', 'OK');
      const go = () => { const v = inp.value.trim().toUpperCase(); if (!v || v === p.name) { pmClose(); return; } if (renamePart(i, v, (t, bad) => { if (bad) $('pmMsg').textContent = t; })) pmClose(); };
      ok.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') pmClose(); });
      f.append(inp, ok); acts.insertBefore(f, rn); inp.focus(); inp.select();
    });
    if (ios.length) act('⌨ Dans le programme', () => { pmClose(); atShowRefs(ios.map((o) => o.dd.name)); });
    if (mode === 'edit') {
      act('↻ Pivoter de 90°', () => { setSelection([i]); rotateSel(1); pmClose(); });
      const del = act('🗑 Supprimer', () => {});
      twoStep(del, '🗑 Supprimer', 'Confirmer la suppression', () => { setSelection([i]); deleteSel(); pmClose(); });
    }
    m.appendChild(acts);
    const msg = mk('p', 'err'); msg.id = 'pmMsg'; m.appendChild(msg);
    pmPlace(m, x, y);
    pmTick(); clearInterval(pmT); pmT = setInterval(pmTick, 200);
  }
  // Valeurs en direct (et forcées : marquées)
  function pmTick() {
    if (pmOpen === -1) return;
    if (pmOpen >= 0 && !scene.parts[pmOpen]) { pmClose(); return; }
    if (pmOpen === -2 && !atOpen) { pmClose(); return; }
    const st = state();
    document.querySelectorAll('#pmenu .pm-v').forEach((el) => {
      const k = +el.dataset.k, dd = IO[k]; if (!dd) return;
      const v = st[ST.IO + k], forced = !!st[ST.FORCE + k];
      el.textContent = (dd.int ? String(Math.round(v)) : (v > 0.5 ? '1' : '0')) + (forced ? ' F' : '');
      el.classList.toggle('on', !dd.int && v > 0.5); el.classList.toggle('forced', forced);
    });
    // « × » (arrêter le forçage) ne sert que si le signal est forcé
    document.querySelectorAll('#pmenu button[data-unf]').forEach((b) => { const off = !st[ST.FORCE + (+b.dataset.unf)]; if (b.disabled !== off) b.disabled = off; });
    if (pmEval) document.querySelectorAll('#pmenu .pm-x').forEach((el) => { const v = pmEval(el.dataset.op); el.textContent = v == null ? '—' : String(v); });
  }
  document.addEventListener('pointerdown', (e) => { const m = $('pmenu'); if (pmOpen !== -1 && m && !m.contains(e.target)) pmClose(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pmOpen !== -1) pmClose(); });
  window.addEventListener('scroll', () => { if (pmOpen !== -1) pmClose(); }, { passive: true });
  // Appui long au doigt = clic droit. Les navigateurs n'envoient pas tous « contextmenu » pour un doigt (jamais sur
  // iPhone) : on compte donc nous-mêmes (0,55 s sans bouger), et on écarte le doublon quand le navigateur l'envoie aussi.
  // skip(cible) : les endroits où l'appui long reste celui du navigateur (un champ de texte : sélection, copier, coller).
  function longPress(el, open, skip) {
    let timer = 0, p0 = null;
    const stop = () => { clearTimeout(timer); timer = 0; };
    el.addEventListener('pointerdown', (e) => {
      stop(); p0 = null;
      if (e.pointerType === 'mouse' || !e.isPrimary || (skip && skip(e.target))) return;
      p0 = { x: e.clientX, y: e.clientY, id: e.pointerId, tg: e.target };
      timer = setTimeout(() => { timer = 0; if (p0) open(p0.x, p0.y, p0.tg); }, 550);
    }, true);
    el.addEventListener('pointermove', (e) => { if (timer && p0 && e.pointerId === p0.id && Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 8) stop(); }, true);
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, stop, true);
    el.addEventListener('contextmenu', (e) => {
      if (!e.isTrusted || !p0) return; // un clic droit de souris, ou notre propre envoi : le chemin habituel
      e.preventDefault(); e.stopImmediatePropagation();
      if (timer) { stop(); open(p0.x, p0.y, p0.tg); } // le navigateur a été le plus rapide : le même menu, une seule fois
    }, true);
  }
  // Clic droit sur l'usine en 2D (sans glisser : un glisser au clic droit déplace la vue)
  let pmDown = null;
  function cvMenu(x, y, finger) {
    const pt = worldAt({ clientX: x, clientY: y }), hs = pt ? hitsAt(pt.x, pt.y) : [];
    if (!hs.length) return;
    if (finger) cancelGesture(); // au doigt, le geste en cours (déplacer une pièce, tracer un cadre) s'arrête là : le doigt qui se lève ne fait rien de plus
    partMenu(hs[0], x, y);
  }
  cv.addEventListener('pointerdown', (e) => { pmDown = { x: e.clientX, y: e.clientY }; }, true);
  // Au doigt : pas pendant qu'on pose une pièce (le doigt immobile vise, il ne demande pas un menu)
  longPress(cv, (x, y) => { if (!(mode === 'edit' && tool !== 'sel' && tool !== 'move')) cvMenu(x, y, true); });
  cv.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (pmDown && Math.hypot(e.clientX - pmDown.x, e.clientY - pmDown.y) > 6) return;
    cvMenu(e.clientX, e.clientY);
  });
  // Dans l'atelier : le même menu que le clic droit, sur l'élément sous le doigt
  longPress($('atBody'), (x, y, tg) => { if (tg && tg.isConnected) tg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y })); },
    (tg) => !tg || !tg.tagName || /^(TEXTAREA|INPUT|SELECT|BUTTON|SUMMARY)$/.test(tg.tagName));

  // Atelier : où un signal est-il utilisé ? (blocs SCL : lignes ; blocs LAD/FBD : réseaux)
  function atShowRefs(names) {
    atOpenUI();
    const set = new Set(names.map((n) => n.toUpperCase())), A = atAddrs(atProj);
    names.forEach((n) => { if (A.byName[n]) set.add(A.byName[n]); });
    const hits = [];
    const has = (v) => { if (!v) return false; const u = String(v).toUpperCase().replace(/[#"]/g, ''); return set.has(u) || set.has(u.split('.')[0]); };
    atProj.blocks.forEach((b, k) => {
      if (b.lang === 'SCL') (b.body || '').split('\n').forEach((ln, j) => { const code = ln.replace(/\/\/.*$/, ''); if ([...set].some((n) => new RegExp('(^|[^A-Za-z0-9_])' + n.replace(/[.%]/g, (c) => '\\' + c) + '($|[^A-Za-z0-9_])', 'i').test(code))) hits.push({ k, line: j + 1, txt: ln.trim() }); });
      else b.nets.forEach((nt, j) => {
        let found = false;
        const walk = (l) => l.forEach((e) => { if (e.k === 'par') e.br.forEach(walk); else if (has(e.v) || has(e.a) || has(e.b)) found = true; });
        walk(nt.s); nt.o.forEach((o) => { if (has(o.v) || has(o.q) || Object.keys(o.p || {}).some((pk2) => has(o.p[pk2]))) found = true; });
        if (found) hits.push({ k, net: j, txt: nt.t || '' });
      });
    });
    if (!hits.length) { atInfo([...names].join(', ') + ' : utilisé nulle part dans le programme.', 'sub'); return; }
    hits.slice(0, 20).reverse().forEach((h) => atInfo(names.join(', ') + ' → ' + atBlockLabel(atProj.blocks[h.k], h.k) + (h.net != null ? ', réseau ' + (h.net + 1) : ', ligne ' + h.line) + (h.txt ? ' : ' + h.txt.slice(0, 70) : ''), 'sub', h.net != null ? { block: h.k, net: h.net } : { block: h.k, line: h.line }));
    atInfo('Références croisées de ' + names.join(', ') + ' : ' + hits.length + ' endroit' + (hits.length > 1 ? 's' : '') + ' (touchez une ligne pour y aller).', 'ok');
  }

  // ---------- Menu de l'atelier (clic droit, ou appui long au doigt, sur un élément d'un réseau ou un mot du SCL) ----------
  // Infos de chaque opérande (adresse, valeur en direct, forçage d'une entrée ou sortie), modifier, références croisées,
  // copier, supprimer ; sur un réseau vide : ajouter un réseau après, supprimer le réseau.
  const AT_KIND_TXT = { no: 'Contact (NO)', nc: 'Contact inversé (NF)', p: 'Front montant P', n: 'Front descendant N', cmp: 'Comparaison', not: 'NOT', par: 'Branche parallèle',
    coil: 'Bobine', ncoil: 'Bobine inversée', set: 'Mise à 1 (S)', reset: 'Mise à 0 (R)' };
  // Noms de variables d'un opérande ou d'une expression (pas les valeurs : 5, TRUE, T#2S)
  function atOpNames(v) {
    const out = [];
    String(v || '').toUpperCase().replace(/(^|[^A-Z0-9_"#])(?:(?:T|TIME)#[0-9][0-9A-Z._]*|(?:16|2)#[0-9A-F_]+)/g, '$1 ').replace(/%[IQM]W?\d+(\.\d)?|[#"]?[A-Z_][A-Z0-9_]*"?(\.[A-Z_][A-Z0-9_]*)*/g, (w) => { if (!/^(TRUE|FALSE|MOD|AND|OR|XOR|NOT|IF|THEN|ELSIF|ELSE|END_IF|CASE|OF|END_CASE|VAR|VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|END_VAR|BOOL|INT|DINT|TIME|FUNCTION|FUNCTION_BLOCK|ORGANIZATION_BLOCK|END_FUNCTION|END_FUNCTION_BLOCK|END_ORGANIZATION_BLOCK|BEGIN|AT|T#.*)$/.test(w) && out.indexOf(w) < 0) out.push(w); return w; });
    return out;
  }
  function atCtxMenu(x, y, title, ops, b, extra) {
    pmClose(); pmOpen = -2;
    const L = atLive(b), A = atAddrs(atProj);
    pmEval = (op) => { const v = L.val(op); return v == null ? null : L.isBool(op) ? (v ? 1 : 0) : v; };
    const m = $('pmenu'); m.textContent = '';
    const head = mk('div', 'pm-h'); head.appendChild(mk('strong', null, title));
    const x0 = mk('button', 'mini', '✕'); x0.setAttribute('aria-label', 'Fermer'); x0.addEventListener('click', pmClose); head.appendChild(x0);
    m.appendChild(head);
    const tbl = mk('div', 'pm-sig');
    const paths = ops.some((o) => o.indexOf('.') > 0) ? atPaths(atProj) : []; // champs de blocs de données et de structures
    if (ops.length) m.appendChild(mk('p', 'sub pm-w', 'Valeurs en direct (automate en marche)'));
    ops.forEach((op, j) => {
      const u = op.replace(/[#"]/g, ''), base = u.split('.')[0], io = IO.findIndex((d) => d.name === (A.byAddr[op] || base));
      const tag = atProj.tags.find((d) => d.n === base), loc = b.iface.find((d) => d.n === base);
      const r = mk('div', 'pm-row' + (j % 2 ? ' alt' : ''));
      r.appendChild(mk('span', 'mono', op));
      const info = io >= 0 ? (IO[io].input ? 'entrée ' : 'sortie ') + (A.byName[IO[io].name] || '') + (KIND_TXT[IO[io].kind] ? ' · ' + KIND_TXT[IO[io].kind] : '')
        : paths.some((q) => q[0] === u) ? ((q) => (atProj.dbs.some((d) => d.name === base) ? 'bloc de données ' : 'champ de structure ') + q[1] + (q[2].c ? ' · ' + q[2].c : ''))(paths.find((q) => q[0] === u)) : loc ? 'variable du bloc (' + loc.s + ', ' + loc.t + ')' : tag ? 'variable API ' + tag.t + (tag.a ? ' ' + tag.a : '') + (tag.c ? ' · ' + tag.c : '') : A.byAddr[op] ? A.byAddr[op] : 'variable';
      r.appendChild(mk('span', 'sub', info));
      const v = mk('span', 'mono ' + (io >= 0 ? 'pm-v' : 'pm-x'));
      if (io >= 0) v.dataset.k = String(io); else v.dataset.op = op;
      r.appendChild(v);
      const fz = mk('span', 'pm-f');
      if (io >= 0 && !IO[io].int) [['1', 2], ['0', 1], ['×', 0]].forEach(([t, mo]) => { const bt = mk('button', 'mini', t); bt.title = mo ? 'Forcer à ' + t : 'Arrêter le forçage'; if (!mo) bt.dataset.unf = String(io); bt.addEventListener('click', () => { X.set_force(io, mo); pmTick(); }); fz.appendChild(bt); });
      r.appendChild(fz); tbl.appendChild(r);
    });
    if (ops.length) m.appendChild(tbl);
    const acts = mk('div', 'pm-acts');
    const act = (t, fn) => { const bt = mk('button', null, t); bt.addEventListener('click', fn); acts.appendChild(bt); return bt; };
    extra.forEach(([t, fn, confirm]) => { const bt = act(t, confirm ? () => {} : () => { pmClose(); fn(); }); if (confirm) twoStep(bt, t, confirm, () => { pmClose(); fn(); }); });
    if (ops.length) {
      act('⌕ Références croisées', () => { pmClose(); atShowRefs(ops.map((o) => { const u = o.replace(/[#"]/g, ''); return paths.some((q) => q[0] === u) ? u : u.split('.')[0]; })); });
      act('⧉ Copier le nom', () => { pmClose(); try { navigator.clipboard.writeText(ops[0]).catch(() => {}); } catch (e) { /* presse-papiers refusé */ } atInfo('« ' + ops[0] + ' » copié.', 'sub'); });
    }
    m.appendChild(acts);
    pmPlace(m, x, y);
    pmTick(); clearInterval(pmT); pmT = setInterval(pmTick, 200);
  }
  // Ouvre le menu de l'élément choisi d'un réseau (après l'avoir sélectionné comme d'un clic gauche)
  function atNetMenu(x, y) {
    const b = atProj.blocks[atCur];
    if (!b || !atSel || atSel.net == null || !b.nets[atSel.net]) return;
    const nt = b.nets[atSel.net], k = atSel.net;
    const focusProps = () => { const f = $('atProps').querySelector('input, select'); if (f) { f.focus(); if (f.select) f.select(); } };
    const del = ['🗑 Supprimer', () => atDelete(), 'Confirmer la suppression'];
    // Porte du logigramme : la changer directement en une autre
    const gates = (cur) => AT_GATES.filter((g) => g[0] !== cur).map((g) => ['⇄ Changer en ' + g[1] + ' (' + g[2] + ')', () => atGateSet(g[0])]);
    if (atSel.gate) {
      if (atSel.gate.pin || !atGateFind(nt, atSel)) { atInfo('Porte & : ' + AT_GATE_PIN + '.', 'sub'); return; }
      atCtxMenu(x, y, 'Porte & (ET) — réseau ' + (k + 1), [], b, gates('and').concat([del]));
    } else if (atSel.path) {
      const e = atElemAt(nt, atSel.path); if (!e) return;
      if (e.k === 'par' && b.lang === 'FBD') { atCtxMenu(x, y, 'Porte ' + (e.x ? 'X (OU exclusif)' : '>=1 (OU)') + ' — réseau ' + (k + 1), [], b, gates(e.x ? 'xor' : 'or').concat([del])); return; }
      const ops = e.k === 'cmp' ? atOpNames(e.a).concat(atOpNames(e.b)) : atOpNames(e.v);
      // Changer directement : un contact en son inverse, un front en l'autre front
      const other = { no: 'nc', nc: 'no', p: 'n', n: 'p' }[e.k], kn = other ? atElemKinds(b.lang).find((q) => q[0] === other) : null;
      const chg = kn ? [['⇄ Changer en ' + kn[2], () => atElemKind(other)]] : [];
      atCtxMenu(x, y, (AT_KIND_TXT[e.k] || 'Élément') + (e.v ? ' · ' + e.v : '') + ' — réseau ' + (k + 1), ops, b, e.k === 'not' || e.k === 'par' ? [del] : chg.concat([['✎ Modifier', focusProps], del]));
    } else if (atSel.out != null) {
      const o = nt.o[atSel.out]; if (!o) return;
      let ops = [];
      if (o.k === 'box') { if (o.i) ops.push(o.i); Object.keys(o.p || {}).forEach((pk) => atOpNames(o.p[pk]).forEach((n) => { if (ops.indexOf(n) < 0) ops.push(n); })); if (o.q) atOpNames(o.q).forEach((n) => ops.push(n)); }
      else ops = atOpNames(o.v);
      const title = o.k === 'box' ? (o.f === 'CALL' ? 'Appel de ' + (o.b || '?') : 'Boîte ' + o.f) + (o.i ? ' · ' + o.i : '') : (AT_KIND_TXT[o.k] || 'Sortie') + (o.v ? ' · ' + o.v : '');
      // Changer directement : une sortie en une autre, une boîte en une autre de sa famille (ses réglages restent)
      const fam = o.k === 'box' ? atFamOf(o.f) : null;
      const chg = o.k === 'box'
        ? (fam || []).filter((f) => f !== o.f).map((f) => ['⇄ Changer en ' + f + ' (' + AT_BOX_TXT[f] + ')', () => atBoxKind(f)])
        : atOutKinds(b.lang).filter((q) => q[0] !== o.k).map((q) => ['⇄ Changer en ' + q[2], () => atOutKind(q[0])]);
      atCtxMenu(x, y, title + ' — réseau ' + (k + 1), ops.slice(0, 12), b, chg.concat([['✎ Modifier', focusProps], del]));
    } else {
      atCtxMenu(x, y, 'Réseau ' + (k + 1) + (nt.t ? ' : ' + nt.t : ''), [], b, [
        ['⧉ Dupliquer le réseau', () => atNetDup(b, k)],
        ['＋ Ajouter un réseau après', () => { if (atNetsFull(b)) return; atSnap(); b.nets.splice(k + 1, 0, atNewNet()); atSel = { net: k + 1 }; atCommit(); atRender(true); }],
        ['🗑 Supprimer le réseau', () => atDelete(), 'Confirmer la suppression du réseau']]);
    }
  }
  // Clic droit dans les réseaux : on choisit l'élément touché (même chemin qu'un clic gauche), puis son menu
  $('atBody').addEventListener('contextmenu', (e) => {
    const b = atProj && atProj.blocks[atCur];
    if (!b) return;
    if (b.lang === 'SCL') {
      // SCL : le menu porte sur le mot sous le curseur ; Maj + clic droit garde le menu du navigateur (copier, coller)
      const ta = e.target && e.target.tagName === 'TEXTAREA' ? e.target : null;
      if (!ta || e.shiftKey) return;
      e.preventDefault();
      const cx = e.clientX, cy = e.clientY;
      setTimeout(() => { // le navigateur place d'abord le curseur au point du clic
        const t = ta.value, s = ta.selectionStart, s2 = ta.selectionEnd;
        let a = s, z = s2 > s ? s2 : s;
        if (s2 === s) { while (a > 0 && /[A-Za-z0-9_#".%]/.test(t[a - 1])) a--; while (z < t.length && /[A-Za-z0-9_#".%]/.test(t[z])) z++; }
        const lineStart = t.lastIndexOf('\n', a - 1) + 1, cmt = t.slice(lineStart, a).indexOf('//') >= 0; // dans un commentaire : rien
        const ops = cmt ? [] : atOpNames(t.slice(a, z).slice(0, 80)).slice(0, 6);
        const ln = t.slice(0, s).split('\n').length;
        atCtxMenu(cx, cy, 'SCL, ligne ' + ln + (ops.length ? ' · ' + ops[0] : ''), ops, b, []);
      }, 0);
      return;
    }
    const el = e.target && e.target.closest ? e.target.closest('.lad-el, .lad-out, .lad-par, .fbd-not, .fbd-leaf, .fbd-box, .fbd-out, .net-svg') : null;
    if (!el) return;
    e.preventDefault();
    const tgt = el.classList.contains('lad-par') ? el.querySelector('.lad-node') : el;
    if (tgt) tgt.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    atNetMenu(e.clientX, e.clientY);
  });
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
  // Fin du code du site (tout est dans une seule fonction : rien n'est exposé à la page).
})();
