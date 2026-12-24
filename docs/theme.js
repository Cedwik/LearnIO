// Learn I/O : le thème choisi est mis avant le premier affichage, pour ne pas voir l'écran changer de couleur.
// Fichier à part : la page n'accepte aucun script écrit dans le HTML (règle de sécurité de contenu).
(() => {
  try {
    const t = localStorage.getItem('learnio.theme.v1');
    if (t === 'pupitre' || t === 'folio' || t === 'atelier') document.documentElement.dataset.theme = t;
  } catch (e) { /* stockage refusé : thème par défaut */ }
})();
