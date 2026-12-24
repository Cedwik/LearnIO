// Learn I/O : interface web. Toute la logique (automate simulé, physique de la
// Ce fichier docs/app.js est assemblé depuis site/app/ par ./assemble-site.sh : modifier les morceaux, pas ce fichier.
// scène, vérification des textes) est dans le cœur Rust compilé en WebAssembly ;
// ce fichier affiche son état, transmet les actions et gère l'éditeur de scène.
'use strict';
(async function () {
  const VERSION = '0.23.3', BUILD = '24/12/2026 21:56'; // date et heure de cette version (heure de Bruxelles)
  // Le numéro de version suit l'adresse du script : un fichier modifié n'est jamais repris d'un ancien cache.
  const cs = document.currentScript, Q = cs && cs.src.indexOf('?') >= 0 ? cs.src.slice(cs.src.indexOf('?')) : '';
  const $ = (id) => document.getElementById(id);
  $('ver').textContent = 'v' + VERSION + ' · ' + BUILD;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Disposition du tableau d'état (identique à core/src/world.rs, vérifiée par un test).
  const ST = { IO: 16, FORCE: 80, RODS: 144, BINS: 160, BOXES: 192, BF: 10, TANKS: 432, TF: 5, LIFTS: 452, TURNS: 458, PALS: 464, SRCS: 476 };
  let v3d = null, v3dOn = false, v3dBusy = false; // vue 3D (voir plus bas)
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
    X = instance.exports;
    if (DET) {
      // Fenêtre détachée : son cœur sert à vérifier le programme et à lire la scène.
      // L'usine tourne dans la fenêtre principale : les commandes y partent, l'état en revient.
      const E = instance.exports;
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
  const K_CMT = 'learnio.commentaires.v1';
  const okCmt = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  let comments = {};
  try { const o = JSON.parse(store.get(K_CMT) || '{}'); if (o && typeof o === 'object') Object.keys(o).slice(0, 400).forEach((k) => { if (/^[A-Z_][A-Z0-9_]{0,23}$/.test(k) && okCmt(o[k])) comments[k] = okCmt(o[k]); }); } catch (e) { comments = {}; }


