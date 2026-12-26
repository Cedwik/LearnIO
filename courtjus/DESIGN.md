# Design : Court-Jus

Tâche n°1 : poser les points électriques sur le plan de la maison et les ranger par circuit ; l'unifilaire en découle.

Contexte d'usage : chez soi ou sur chantier, au téléphone d'abord, puis à l'ordinateur pour imprimer. Souvent debout, le plan papier dans l'autre main.

Matière et geste signature : le tableau électrique. Fond gris de coffret, feuille blanche de plan, et **la rangée de circuits dessinée comme des disjoncteurs** (calibre, grande lettre, manette de couleur). Tout le reste est calme.

Dose d'organique (0-3) : 1. Outil de dessin technique : l'identité passe par la rangée de disjoncteurs, la lettre et les mots.

Couleurs (thème clair seulement pour l'instant) :

| Rôle | Valeur |
|---|---|
| Fond (coffret) | `#E6E9E7` |
| Feuille | `#FFFFFF` |
| Encre (traits, texte) | `#16242C` |
| Texte secondaire | `#4A5A63` |
| Filets, bordures | `#C5CCC9` |
| Action et sélection (un seul bleu) | `#1D5FA6` |
| Avertissement | `#8A4413` |

Toutes les couleurs passent par des variables CSS.

Polices : titres et grands chiffres en lettre étroite de type DIN prise sur l'appareil (Bahnschrift, DIN Alternate, Roboto Condensed), texte courant en police système. Aucun fichier de police n'est embarqué (Barlow, prévue sur le croquis, attend un accord).

Rayons par rôle : feuille 4 px, boutons 6 px, disjoncteurs 8 px en haut et 3 px en bas, fiche du bas 14 px en haut.

Espacements : pas de 8 px ; cibles tactiles de 44 px au moins.

Mouvement : aucun décor animé. La fiche du bas monte en 180 ms ; rien si « réduire les animations » est demandé.

Ton des textes, 3 exemples :
- « Dessiné tout seul à partir du plan : 12 points, 5 circuits. »
- « Touchez le plan pour poser une prise sur le circuit B. »
- « Ligne 7 : ce circuit n'existe pas. Le fichier n'a pas été repris. »

Symboles : ceux du tableau 2.23 du Livre 1 du RGIE, redessinés trait par trait (`courtjus/outils/symboles.py`), même épaisseur de trait partout (1,6), jamais remplis d'une couleur. Un repère qui finit par « ? » (commande à relier) est en ocre à l'écran, noir sur le papier.

Taille des symboles : sur le plan, un symbole fait 50 cm de large, son repère et le nom des pièces suivent. Ils grandissent et rétrécissent avec le plan quand on l'agrandit, comme les murs (une taille fixe à l'écran a été essayée en 0.1 à 0.3 et refusée : « c'est bizarre »). La zone à toucher, elle, garde 44 points d'écran au moins. Sur le papier, un symbole fait 6 mm.

Cartouche imprimé : les mentions et la disposition des figures 3.1 et 3.2 du RGIE (document, numéro et version, adresse, tension, nature du courant, responsable, organisme agréé). Ne rien y ajouter de décoratif.

Constantes de la famille : roue des réglages en haut à droite, pastille de version en bas à gauche, onglets qui se changent aussi en glissant le doigt (sauf sur les dessins, où le geste appartient au dessin), une ligne sur deux plus claire dans les listes, textes centrés dans leurs boutons.

Interdits propres à cette appli :
- pas de fond sombre « schéma fluo », pas de dégradé, pas d'ombre décorative ;
- pas de deuxième couleur d'accent : la couleur sert à dire « sélectionné » ou « à vérifier », jamais à décorer ;
- sur la feuille imprimée : noir sur blanc uniquement ;
- aucun logo de fabricant.

Choix refusés par l'utilisateur, et pourquoi : pistes B (« Le tableau d'abord ») et C (« La liste d'abord ») du croquis du 26/12/2026 : la piste A (« Le plan d'abord ») a été retenue.
