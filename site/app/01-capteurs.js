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
