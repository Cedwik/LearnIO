# Design : Learn I/O

Tâche n° 1 : faire tourner l'usine et voir si son programme la pilote comme prévu.
Contexte d'usage : au poste (grand écran) ou sur téléphone, concentré, souvent en train de chercher pourquoi « ça ne marche pas ».
Dose d'organique : 1 (outil dense). L'identité passe par la matière du pupitre, la lettre et les mots ; les écrans de travail restent calmes.

## Trois thèmes au choix (liste « Thème » en haut de la page, gardé dans le navigateur)

Même disposition et mêmes fonctions dans les trois : seuls changent la matière, les couleurs, les formes et un geste signature.

| Thème | Matière | Geste signature | Fond / texte / accent |
|---|---|---|---|
| **Pupitre** (par défaut) | Tôle d'armoire grise, plaques gravées noires à lettres blanches | Les étiquettes gravées : sous les boutons, sur les compteurs et les titres de panneaux | `#1c2024` / `#e8eaed` / jaune signal `#ffd23f` |
| **Folio** | Papier de schéma électrique, traits à l'encre, angles droits | Les repères du folio sur le plan (chiffres et lettres, un par mètre) et le cartouche sous l'usine | `#f5f6f4` / encre `#14263a` / encre |
| **Atelier** | Sol d'usine en béton, marquage jaune, boîte à boutons | Le marquage jaune autour de la zone de travail (plan 2D et vue 3D) | `#1d2023` et béton `#d8d6cf` / `#eceae4` / jaune `#f2b705` |

Vert « à 1 » : `#3ecf7a` (sombre), `#0a7d44` (Folio). Rouge : `#ff6b5e`, `#c0392b` (Folio). Les couleurs des boutons, voyants, arrêt d'urgence et porte sont celles des vrais appareils : elles ne changent pas avec le thème.

## Règles techniques

- Toutes les couleurs de la page sont des variables CSS (`:root` = Pupitre ; `html[data-theme=folio]`, `html[data-theme=atelier]`). Ne jamais écrire une couleur en dur dans une règle, sauf pour un appareil réel.
- Le plan 2D garde ses couleurs d'origine dans le code ; `site/app/01-apparence.js` les traduit par thème (remplissage, trait, texte).
- Schémas (ladder calculé, GRAFCET, câblage) et chronogramme : ce sont des « écrans » sombres dans les trois thèmes (classe `ecran`).
- Vue 3D : fond, sol et quadrillage par thème (`DECO` dans `docs/vue3d.js`). Les modèles ne changent pas.
- Polices : celles du système seulement. Titres et étiquettes : Bahnschrift (Windows), DIN Alternate (Apple), Roboto Condensed (Android). La règle de sécurité de la page n'accepte aucun fichier de police : ne pas l'assouplir pour une police.
- Rayons : 4 px (Pupitre), 0 (Folio), 3 px (Atelier) ; boutons du pupitre, voyants et arrêt d'urgence toujours ronds.
- Mouvement : aucun ajouté. Pas d'ombre portée, de halo ni de dégradé décoratif.
- Contraste : 4,5:1 pour tout texte, mesuré par `tests-site/contraste.py` dans les trois thèmes.

Ton des textes : phrases courtes, mots de l'atelier (« L'automate tourne et attend : appuyez sur un bouton du pupitre. »).

## Interdits propres à Learn I/O

- Rien de Factory I/O, aucun logo ni photo de constructeur.
- Pas de thème qui retire une fonction ou change la place d'un bouton.

## Choix refusés par l'utilisateur, et pourquoi

- (aucun pour l'instant)
