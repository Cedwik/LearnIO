# Learn I/O : document de cadrage

Mis à jour le 19/12/2026 (version 0.11 : compteurs, TOF, fronts, comparaisons en ladder, GRAFCET en direct sur le pupitre, commentaires des variables). Learn I/O devient d'abord une **interface web avec son propre automate simulé**, où la scène bouge réellement. L'application de bureau et la connexion à de vrais automates viennent ensuite, sur le même cœur.

## 1. Objet

Nom affiché : **Learn I/O**. Le dépôt et les adresses gardent « LearnIO », la barre oblique n'y étant pas permise.

Un simulateur d'usine **libre**, pour apprendre la programmation d'automates sans aucun matériel ni licence : on écrit un programme, l'automate simulé l'exécute, et l'usine réagit à l'écran.

- Public : soi-même d'abord, puis écoles, collègues et toute personne qui apprend l'automatisme.
- Étape 1 (en cours) : site web, utilisable sur ordinateur et téléphone, sans installation.
- Étape 2 : application de bureau (Windows, Linux), qui ajoute la connexion à de vrais automates.

## 2. Ce qui existe (version 0.12)

- **Éditeur d'usine** : on construit sa scène sur un sol de la taille choisie (de 4 × 4 à 60 × 40 m) en posant des pièces librement (position en mètres, angle, hauteur), puis on la simule. Depuis la 0.19 ; avant, une grille de cases.
- **Vue 3D** (bouton « Vue 3D ») : la même usine, en relief, avec les bandes qui défilent au rythme du moteur ou du variateur, les caisses qui roulent, les vérins qui poussent, les faisceaux des cellules qui changent de couleur et les bacs. Caméra libre : un doigt pour tourner autour, deux doigts pour zoomer et déplacer. Elle ne fait qu'afficher l'état calculé par le cœur ; en mode Édition, elle sert aussi à construire (outils, poignée de déplacement et de rotation). Affichage par three.js 0.187.0, chargé seulement à l'ouverture de la vue 3D.
- **Modèles 3D** (`docs/modeles3d/`) : toutes les pièces ont leur modèle .glb, fabriqué sans bibliothèque par `docs/modeles3d/fabrique/fabrique.py` (convoyeur, vérin, citerne) et `pieces.py` (arrivée, bac, ascenseur, table tournante, palette, butée, variateur, aiguillage, porte, colonne lumineuse, éléments de capteurs, balance, lecteur de code, capteur de couleur, barrière, rayonnage, armoire, cône), et vérifié avec le validateur glTF officiel. Les pièces qui bougent ou s'allument ont des éléments nommés (Plateau, Bras, Battant, Lame, Feu vert…) lus par la vue 3D. Les nouvelles pièces doivent être faites au même niveau de détail.
- **Navigation dans la scène** : déplacement à un doigt, zoom par pincement ou molette, rotation de la vue par quarts de tour (torsion à deux doigts ou boutons).
- **Automate simulé** : RUN, STOP, remise à zéro, voyants RUN / STOP / ERREUR, cycle de 10 ms.
- **Programme modifiable**, dans un langage proche du SCL de Siemens.
- **Table des variables** : valeurs en direct et forçage de chaque entrée et sortie.
- **Éditeur ladder** : un vrai schéma, avec une palette. On glisse un contact ou une bobine sur le fil, ou on touche l'élément puis l'endroit où le poser ; on touche un élément posé pour le nommer, l'inverser, le déplacer ou le supprimer (contacts en série et en parallèle, bobine, mise à 1, mise à 0, temporisation). À la souris, les contacts posés se déplacent aussi en les glissant ; au doigt, seule la palette se glisse, pour que la page puisse défiler. « Appliquer » écrit le programme texte correspondant ; un nom inconnu de la scène devient une mémoire interne. « Reprendre le programme chargé » redessine un programme existant et signale les instructions qui ne se dessinent pas.
- **Éditeur GRAFCET** : étapes, sorties actives par étape, transitions avec condition et délai, sauts vers n'importe quelle étape. Le dessin montre en direct l'étape active. Une transition peut lancer plusieurs étapes ensemble (divergence en ET) et attendre plusieurs étapes (convergence en ET).
- **Exercices guidés** : six exercices (du convoyeur simple au tri par hauteur). Chacun installe sa scène et un programme de départ, donne des objectifs qui se cochent tout seuls, des indices et une solution. Les objectifs sont vérifiés par le cœur ; un forçage les annule jusqu'à la remise à zéro. Un test vérifie que chaque solution réussit.
- **Schéma de câblage** : schéma de principe des entrées et sorties de la scène (alimentation, organe, borne et adresse de l'automate), avec en vert ce qui est sous tension.
- **Annuler / Rétablir** en mode Édition (80 dernières modifications de la scène).
- **Export vers TIA Portal** : le programme en fichier source SCL, avec la liste des variables à créer. Non testé dans TIA Portal.
- **Vue ladder animée** : le programme chargé est affiché en schéma à contacts, avec en vert ce qui laisse passer le courant. Les instructions sans équivalent simple (calculs, IF avec ELSE) apparaissent en texte.
- **Chronogramme** : tous les signaux enregistrés à chaque cycle, sur 5, 10 ou 30 secondes.
- **Pas à pas** : pause, vitesse réduite jusqu'à ÷ 10, avance d'un seul cycle.
- **Mode dépannage** : une panne cachée (capteur ou bouton bloqué, moteur, vérin ou butée qui ne répond plus ou reste collé) à retrouver, avec indices et score.
- **Variateurs de vitesse** : posé sur un convoyeur, un variateur remplace son moteur tout ou rien. Il se pilote par un mot de commande et une consigne, et renvoie un mot d'état et sa vitesse réelle, avec rampe, défaut et acquittement. Modèle simplifié, inspiré du télégramme standard 1 du profil PROFIdrive (`16#047E` prêt, `16#047F` marche, bit 7 pour acquitter).
- **Valeurs analogiques** : entrées et sorties sur 16 bits (`%IW64`, `%QW64`…), pleine échelle 27648 comme sur un automate Siemens ; vitesse 100 % = 16384. Forçage d'une valeur depuis la table des variables, courbes dans le chronogramme.
- **Langage** : nombres en hexadécimal, binaire ou octal (`16#047F`, `2#1010`), lecture d'un bit d'un mot (`VF1_ETAT.%X3`).
- **Caisses de trois tailles** (petite, moyenne, grande, ou variées au hasard), au choix sur chaque arrivée. **Cellules réglables sur trois hauteurs** : basse (voit tout), moyenne (moyennes et grandes), haute (grandes seulement), avec jusqu'à trois cellules sur la même case, une par hauteur.
- **Sept modèles** prêts à l'emploi (scène + programme), dont un tri du métal avec capteur inductif, virage et deux bacs, et un convoyeur à variateur réglé au potentiomètre.

### Les pièces

| Pièce | Rôle | Entrées / sorties créées |
|---|---|---|
| Convoyeur | Transporte les caisses ; les cases alignées forment un tronçon | 1 sortie moteur par tronçon (`M1`, `M2`…) |
| Arrivée de caisses | Dépose des caisses (carton, métal ou mélange ; petites, moyennes, grandes ou variées) sur le convoyeur devant elle | aucune |
| Bac | Reçoit et compte les caisses | aucune |
| Vérin | Pousse la caisse placée devant lui jusqu'à la case suivante | 1 sortie (`V1`), 2 entrées (`V1_RENTRE`, `V1_SORTI`) |
| Capteur optique | Voit les caisses assez hautes pour couper son faisceau (hauteur basse, moyenne ou haute) | 1 entrée (`S1`…) |
| Capteur inductif | Ne voit que le métal, à sa hauteur | 1 entrée |
| Butée | À 1, retient les caisses au milieu de sa case | 1 sortie (`B1`…) |
| Capteur laser | Mesure la distance de la caisse la plus proche en amont (0 à 5 cases) | 1 entrée numérique, 0 à 27648 |
| Variateur | Pilote le tronçon de convoyeur où il est posé ; rampe de 0,5 à 5 s | 2 sorties (`VF1_CMD`, `VF1_CONS`), 2 entrées (`VF1_ETAT`, `VF1_VIT`) |
| Citerne | 1000 litres ; vanne d'entrée 50 l/s, vanne de sortie 35 l/s ; options : vannes proportionnelles, vidange avec pompe, consommation variable. Débordement et pompe à sec comptés | 3 entrées (`CUVE_NB` à 10 %, `CUVE_NH` à 90 %, `CUVE_NIV` 0 à 27648), 2 sorties (`CUVE_VE`, `CUVE_VS`, numériques si proportionnelles), + `CUVE_P` avec pompe |
| Bouton, voyant | Sur le pupitre, couleur au choix | 1 entrée par bouton, 1 sortie par voyant |
| Potentiomètre, afficheur | Sur le pupitre | 1 entrée numérique par potentiomètre (0 à 27648), 1 sortie numérique par afficheur |

Les capteurs optiques et inductifs ont une option « contact inversé (NF) » : à 1 quand ils ne voient rien.

Chaque pièce porte un nom, modifiable, que le programme utilise. Renommer une pièce (depuis l'inspecteur, la liste du pupitre ou le bouton ✎ de l'onglet Variables, en Simulation comme en Édition) reporte le nouveau nom partout : scène, programme, ladder et GRAFCET ; le cœur fait le remplacement dans le texte en laissant les commentaires intacts, et refuse un nom déjà employé. Les variables internes se renomment de la même façon, et Annuler défait un renommage en entier. Les adresses (`%I0.0`, `%Q0.0`…) sont attribuées automatiquement, entrées puis sorties.

### Le format d'une scène

Un texte court, une pièce par ligne, que l'on peut copier pour sauvegarder ou partager une usine :

```
learnio-scene 1
grid 12 8
src 0 3 E carton
conv 1 3 E M1
push 5 2 S V1
sens 5 3 opt S2
btn vert BP_MARCHE
```

Ce texte est entièrement vérifié par le cœur avant usage (positions, noms, doublons, limites).

### Le langage de l'automate simulé

Un sous-ensemble du SCL : affectations (`:=`), `IF / ELSIF / ELSE / END_IF`, logique (`AND OR XOR NOT`), nombres entiers (`+ - * / MOD`, comparaisons), variables internes (`VAR ... END_VAR` : `BOOL`, `INT`), temporisations `TON`, `TOF` et `TP`, fronts `R_TRIG` et `F_TRIG`, compteurs `CTU` et `CTD`, durées `T#500ms`.

Depuis la 0.20, le texte est organisé comme une source externe TIA Portal : table des variables API (`VAR` globales), blocs `FUNCTION` (FC), `FUNCTION_BLOCK` (FB, avec instances, y compris multi-instances) et `ORGANIZATION_BLOCK` (Main, le programme cyclique). Paramètres `VAR_INPUT`, `VAR_OUTPUT`, `VAR_IN_OUT`, statiques `VAR` (FB) et temporaires `VAR_TEMP`. Appel : `NOM(a := x, q => y);`. Le cœur « déplie » chaque appel à l'analyse (le corps du bloc est relu à l'endroit de l'appel) ; un bloc ne peut pas s'appeler lui-même. Noms façon TIA acceptés : `#local` et `"GLOBAL"`. Un ancien programme sans blocs reste valable tel quel.

L'**atelier de programmation** (0.20) présente ce texte comme TIA Portal : arbre des blocs, interface de chaque bloc, table des variables API, éditeurs LAD et FBD (même modèle de réseaux, dessinés en schéma à contacts ou en logigramme) et SCL, erreurs situées et cliquables, Compiler / Charger / Visualiser. Les réseaux d'un bloc LAD ou FBD sont gardés dans une ligne `// @reseaux {...}` au début du corps, suivie du SCL produit, que le cœur vérifie comme le reste. Exception connue à « toute la logique dans le cœur » : cette traduction des réseaux en SCL est faite dans le site (comme l'ancien éditeur ladder).

Volontairement **sans boucle** : un cycle se termine toujours. Une erreur d'exécution (division par zéro, dépassement) met l'automate en STOP avec le voyant ERREUR, comme un vrai.

## 3. Principes

1. La sécurité passe avant les fonctions et le design.
2. Toute la logique est dans le cœur Rust : l'interface ne fait qu'afficher et transmettre.
3. Une scène doit toujours fonctionner sans matériel.
4. Aucune dépendance externe tant qu'elle n'est pas indispensable. Une seule aujourd'hui : three.js 0.187.0 pour la vue 3D (licence MIT), copiée dans `docs/vendor/three/` avec sa version, son empreinte et la seule modification faite (les chemins d'import), voir `VERSION.md`. La 0.19 y ajoute un fichier du même paquet : `TransformControls.js` (la poignée de la vue 3D).
5. Aucun élément (modèle, texte, logo) repris d'un logiciel existant.

## 4. Architecture

| Brique | Choix | Rôle |
|---|---|---|
| `core/` | Rust, sans dépendance | Automate simulé (`plc.rs`), lecture et physique de la scène (`scene.rs`), liaison des deux (`world.rs`) |
| `docs/` | HTML + JavaScript | Le site : affichage de la scène, pupitre, éditeur, table des variables. Vue 3D dans `vue3d.js` (three.js) |
| Liaison | WebAssembly | Le cœur Rust est compilé en `learnio_core.wasm` et chargé par la page |
| Application future | Même cœur Rust, en natif | Ajoute les pilotes vers de vrais automates |

Point important : **un navigateur ne peut pas ouvrir de connexion directe vers un automate** (ni S7comm, ni Modbus TCP). La connexion à un automate réel ou à PLCSIM passera donc par l'application de bureau, pas par le site.

La 3D passe par three.js dans le navigateur (Godot, envisagé au départ, est abandonné).

Compilation du site : `./build-web.sh` (lance les tests, compile le cœur, copie le fichier dans `docs/`).

## 5. Sécurité

- Tout s'exécute dans le navigateur : aucune donnée envoyée, aucun compte, aucun serveur.
- Le site ne charge que ses propres fichiers (règle CSP stricte, inchangée par la 3D). La seule bibliothèque, three.js, est copiée dans le site, version fixée et empreinte vérifiée contre le registre npm ; elle ne contient ni `eval` ni `new Function`.
- Les éditeurs ladder et GRAFCET ne font qu'écrire du texte de programme : le cœur le vérifie comme un texte tapé à la main. Leurs schémas, gardés dans le navigateur, sont revérifiés à chaque ouverture.
- Le texte du programme est limité à 64 000 caractères (16 000 avant la 0.20, relevé pour les blocs et les réseaux), 1 500 variables, 40 blocs, 8 appels imbriqués et 20 000 instructions une fois les appels dépliés ; il est entièrement vérifié par le cœur avant exécution et n'est jamais exécuté comme du JavaScript.
- Le programme de l'utilisateur est mémorisé uniquement dans le navigateur (stockage local).
- Limites dans le cœur : taille, nombre de variables, niveaux d'imbrication, calculs vérifiés.
- Pour la suite (pilotes réels) : S7comm et Modbus TCP n'ont ni authentification ni chiffrement, réseau isolé uniquement, jamais sur une installation en production ; OPC UA en mode signé et chiffré par défaut ; aucun identifiant dans le dépôt.

## 6. Licence

**MIT**.

## 7. Étapes

| Version | Contenu |
|---|---|
| 0.1 (fait) | Simulateur web : scène de tri, automate simulé, programme modifiable, forçage |
| 0.2 (fait) | Éditeur d'usine : pièces sur une grille, virages, capteur inductif, butée, pupitre configurable, modèles, sauvegarde, navigation tactile (déplacer, zoomer, tourner) |
| 0.3 (fait) | Diagnostic : vue ladder animée, chronogramme, pas à pas, mode dépannage (pannes cachées à trouver) |
| 0.4 (fait) | Variateurs et analogique : mot de commande et mot d'état (façon PROFIdrive), consigne de vitesse, rampe, défaut et acquittement, capteur laser, potentiomètre, afficheur, forçage de valeurs. Reportés : profils de comportement par type de matériel, marche arrière, cuves (niveau, pression) |
| 0.5 (fait) | Éditeur ladder, éditeur GRAFCET, Annuler et Rétablir en mode Édition, étiquettes de la scène revues (taille fixe, posées au-dessus de la pièce), export SCL vers TIA Portal (non testé dans TIA) |
| 0.6 (fait) | Exercices guidés, schéma de câblage, reprise d'un programme existant dans l'éditeur ladder, branches simultanées dans le GRAFCET, capteurs correctement cachés par les caisses, largeur du panneau de droite réglable sur grand écran, plein écran pour l'usine ou pour le programme, qui occupe alors toute la hauteur (0.6.2) |
| 0.7 (fait) | Éditeur ladder refait en schéma, avec palette et glisser-déposer |
| 0.8 (fait) | Caisses de trois tailles, cellules sur trois hauteurs et superposées sur une même case, modèle et exercice de tri par hauteur. 0.8.1 : nom des réseaux ladder. 0.8.2 : renommer partout d'un coup, nom des étapes GRAFCET |
| 0.9 (fait) | Première vue 3D : three.js, modèles du convoyeur et du vérin, caisses, capteurs, butées, bacs ; modèle de citerne préparé. 0.9.1 : bandes animées en 3D |
| 0.10 (fait) | Citerne simulée (vannes tout ou rien ou proportionnelles, pompe, consommation variable, sondes basse et haute, niveau analogique, débordement, marche à sec, pannes), en 2D et en 3D, modèle et exercice 7 ; usine de 4 × 4 à 24 × 16 cases ; vue 2D qu'on fait tourner et pencher comme la 3D. Avant : 0.9.2 à 0.9.8 (étiquettes 3D, créations enregistrées, aperçu de pose, éditeur refait, groupes en parallèle dans le ladder) |
| 0.11 (fait) | Blocs CTU, CTD, TOF et F_TRIG dans le langage (export TIA : CTU_INT, CTD_INT, TOF_TIME, F_TRIG) ; dans l'éditeur ladder : contacts front montant ┤P├, front descendant ┤N├ et comparaison, blocs TOF, CTU, CTD, reprise de ces éléments depuis le programme ; étapes GRAFCET actives affichées sur le pupitre ; commentaire modifiable pour chaque variable, repris dans l'export TIA |
| 0.12 (fait) | Convoyeur à rouleaux et convoyeur en hauteur, ascenseur, table tournante, palettiseur (4 caisses, évacuation), balance (poids en grammes), lecteur de code (1 à 3) ; arrivées de caisses réglables (cadence, part au hasard, maximum, commandées par une sortie de l'automate), modifiables pendant la simulation depuis le pupitre avec un bouton « Une caisse » ; schéma ladder allumé en vert en mode Modifier quand il tourne ; pupitre gardé en plein écran du programme ; modèle « Machines ». En 2D et en 3D. 0.12.1 (après audit indépendant) : modèle Machines qui ne se bloque plus à la longue, état du cœur copié à chaque image (plus de vue mémoire détachée), lignes de scène tapées à la main relues dans l'ordre comme le cœur, réglage en marche annulable, programme en plein écran plus haut sur téléphone, tests de robustesse. 0.12.2 : fils du ladder tous à la même hauteur, et en direct le fil s'allume en vert jusqu'où le courant arrive (groupes OU compris) |
| 0.13 (fait) | Fenêtre de programmation détachable (« ⧉ Détacher dans une fenêtre » : texte, ladder et GRAFCET dans une autre fenêtre ou sur un deuxième écran ; l'usine tourne dans la fenêtre principale ; canal BroadcastChannel du navigateur, messages revérifiés, état envoyé 10 fois par seconde seulement tant que la fenêtre détachée répond ; barre du bas avec RUN, STOP, état et pupitre replié). Clic sur une pièce en 3D : fiche de ses signaux en direct. Boutons « Agrandir » et « Plein écran » bien visibles |
| 0.14 (fait) | Cœur : capteurs, laser, balance et arrivées ne voient que les caisses de leur étage ; capteur de présence (cellule ou inductif) sur l'ascenseur et la table tournante ; caisse bien posée centrée sur une plate-forme en mouvement, caisse déjà plus qu'à moitié sur la case voisine laissée sur celle-ci. Table de visualisation et de forçage façon TIA (onglet « Table de forçage » : plusieurs tables, formats, Forcer pour les E/S, Modifier une fois et Maintenir pour les variables internes, LED FORCE, aussi dans la fenêtre détachée, gardées avec les créations) ; écriture des variables dans le cœur (`var_write`, `var_release`, `holds_dump` : variables déclarées seulement, type et bornes vérifiés). Préparation de la 0.15 dans le cœur : module `scenario.rs` (format en français, marche accélérée sur une usine neuve, rapport ligne par ligne, comparaison de deux programmes ; exports `scen_set`, `scen_run`, `scen_compare`), testé et soumis au fuzz 0.14.1 : table de forçage affichable sous le ladder. 0.14.2 (après audit indépendant) : fenêtre détachée liée à la fenêtre qui l'a ouverte (identifiant au hasard, deux onglets ne se mélangent plus), reprise en ladder par le cœur local, messages ladder revérifiés et boucle d'affichage protégée, refus d'écriture renvoyé à la fenêtre détachée, tables d'une création appliquées seulement si elle est acceptée, 16#FFFF = -1 pour un INT, capteur d'ascenseur qui suit la plate-forme en 3D 0.14.3 : « Sous l'usine », jusqu'à deux panneaux au choix sous le pupitre (ladder, table de forçage, GRAFCET, chronogramme, variables), l'onglet propose de les ramener ; lignes de la table de forçage déplaçables (↑ ↓ et poignée à glisser à la souris) |
| 0.14.4 (fait) | Bandeau « nouvelle version disponible » et site installable, utilisable hors connexion (`docs/sw.js`, `manifest.webmanifest` ; la CSP gagne `manifest-src 'self'` et `worker-src 'self'`, seulement les fichiers du site), raccourcis clavier (F2, F3, Ctrl+Entrée, Ctrl+S, Ctrl+Z, Ctrl+Y), références croisées (onglet Variables, ou nom dans la table de forçage), deux curseurs de mesure dans le chronogramme, historique des 20 derniers programmes chargés (différences, retour arrière), tables de forçage dans « Annuler ». Code du site rangé en 17 morceaux dans `site/app/`, assemblés par `./assemble-site.sh` (site identique) ; anciens tests remis à jour 0.14.5 : panneau de droite rangeable — cadres repliables sur leur nom et déplaçables (↑ ↓, ou titre glissé à la souris), boutons d'onglets dans l'ordre voulu (mode « Ranger » avec ◀ ▶, ou glissés à la souris) et affichage « Une ligne » ; tout est gardé dans le navigateur |
| 0.15 (fait) | Nouvelle 3D dans le style d'Open Industry Project : ciel et lumière du jour (tonalité AgX, lumière principale avec ombres douces, appoint, reflets du ciel sur les métaux), sol en béton, bande en toile qui défile, caisses en carton ou en métal, tôle larmée (bacs, ascenseur, table), palettes en bois, trémie sur pieds, châssis bleu et pieds en acier. Textures reprises d'Open Industry Project (MIT), réduites et listées dans `THIRD_PARTY_NOTICES.md`. Le cœur Rust pilote toujours tout |
| 0.16 (fait) | Sécurité, signalisation, virages et étages : arrêt d'urgence coup de poing (contact à ouverture, coupe la puissance même si le programme l'oublie : convoyeurs, variateurs, arrivées, vérins rentrés, vannes fermées, ascenseur et table freinés sur place), colonne lumineuse (vert, orange, rouge, sonnerie avec bip), virages (une case de coin devient un quart de cercle suivi par les caisses), convoyeurs aux étages 0 à 3, ascenseur de 2 à 4 étages (`_MONTE`, `_DESCEND`, un capteur `_E0`… par étage au-delà de 2), décor (barrière, rayonnage, armoire, cône, marquage au sol). Nouveau modèle « Sécurité et étages » |
| 0.17 (fait) | Sécurité complète et tri : porte de sécurité (contact à ouverture, coupe la puissance quand elle est ouverte, ouverture et fermeture sur le pupitre), aiguillage (bras pivotant, la caisse part à gauche ou à droite), capteur de couleur et caisses peintes au hasard (rouge, vert, bleu ; objectifs par couleur dans un bac), exercices 8 (arrêt d'urgence et réarmement), 9 (porte de sécurité) et 10 (tri par couleur) |
| 0.18 (fait) | Modifier l'usine en 3D : mêmes outils qu'en 2D (aperçu vert ou rouge sur la case visée), tracé des convoyeurs et gomme en glissant, sélection d'une pièce (sa fiche de réglages s'ouvre), déplacement en glissant (ce qui est posé dessus suit). En Édition, clic gauche ou un doigt pour l'outil, clic droit ou deux doigts pour la vue |
| 0.18.1 (fait) | Bouton « Grille : oui / non » : afficher ou cacher le quadrillage des cases, en 2D et en 3D (réglage gardé) |
| 0.19 (fait) | Placement libre, comme en CAO (format de scène 2, en mètres et en degrés) : convoyeurs de 0,5 à 20 m tracés en glissant, courbes de rayon et d'angle libres, pièces à n'importe quel angle et à n'importe quelle hauteur, croisements à un étage d'écart. Plan 2D vu de dessus ; en 3D, poignée à flèches (X, Y, hauteur) et anneau de rotation. Accrochage réglable (libre à 1 m ; 5° à 90°), position, hauteur, angle, longueur, rayon dans la fiche. Les anciennes usines sont traduites à l'ouverture, à l'identique (vérifié par des tests du cœur). Voir « Placement libre : conception » plus bas |
| 0.19.1 (fait) | Clic de la molette dans la vue 2D ou 3D : il ne lance plus le défilement automatique du navigateur (Windows), il sert seulement à la vue |
| 0.19.2 (fait) | Poignée 3D : anneau de rotation complet, plus épais et posé au-dessus de la pièce ; bouton « Rotation » (au lieu de « Tourner ») et boutons ↺ ↻ pour tourner d'un cran |
| 0.19.3 (fait) | Poignée 3D en direct : la pièce (et ce qui est posé dessus) suit la poignée pendant qu'on la tire ou la tourne ; l'emprise d'arrivée s'affiche en vert si c'est permis, en rouge sinon ; une pose refusée revient à sa place |
| 0.19.4 (fait) | La vue 3D s'ouvre d'abord au chargement de la page ; si l'on choisit la vue 2D, ce choix est gardé dans le navigateur |
| 0.19.5 (fait) | Vue 3D : les rouleaux d'extrémité du modèle d'un mètre ne dépassent plus de la toile entre deux mètres de convoyeur |
| 0.19.6 (fait) | Barre de la vue plus claire : interrupteur « 2D \| 3D » (la vue affichée est la case colorée), « Grille » s'allume quand le quadrillage est affiché, « Plein écran » orange seulement quand il est actif, zoom et angle de la 2D cachés en 3D, aide de l'édition 3D qui parle de « Rotation » |
| 0.19.7 (fait) | Bibliothèque 3D refaite : les 18 pièces dessinées en blocs simples ont maintenant un vrai modèle (détails, couleurs, pièces mobiles nommées), au niveau du convoyeur et du vérin |
| 0.19.8 (fait) | Ascenseur repensé : tête en cadre ouvert placée au-dessus de la plus grande caisse au dernier étage, moteur sur le côté ; les caisses ne traversent plus le moteur ni le haut |
| 0.19.9 (fait) | Édition : liste des composants à gauche de l'usine, rangée par familles. Courbes : posées à la sortie ou à l'entrée d'une bande, sens du virage choisi par le côté touché, choix « À gauche / À droite » dans la fiche, rotation autour du milieu du virage, et aimant des bouts de bande (avec la grille) qui raccorde exactement une bande déplacée près d'une autre |
| 0.19.10 (fait) | Édition façon Factory I/O : catalogue à gauche avec une image de chaque pièce (rendue depuis son modèle 3D), glisser-déposer de la pièce dans l'usine (3D et 2D) avec la pièce en transparence pendant le glisser ; la pièce posée est sélectionnée, prête à être ajustée. Toucher une pièce du catalogue puis l'usine marche toujours |
| 0.20.0 (fait) | **Atelier de programmation façon TIA Portal** : blocs OB, FC et FB dans le cœur (appels avec paramètres, instances et multi-instances, temporisation TP, noms #local et "GLOBAL", export TIA bloc par bloc) ; atelier plein écran avec arbre du projet, interface des blocs, table des variables API, éditeurs LAD et FBD neufs (réseaux numérotés avec titre et commentaire, instructions à poser après l'élément choisi, branches parallèles, temporisations, compteurs, comparaisons, MOVE, calculs, appels de blocs), éditeur SCL (couleurs, complétion, ligne fautive), erreurs cliquables, Compiler / Charger / Visualiser en direct. L'ancien onglet Ladder est remplacé par l'atelier |
| 0.20.1 (fait) | Conversion SCL → LAD/FBD dans l'atelier (une instruction = un réseau ; IF/ELSIF/ELSE et IF imbriqués, mises à 1 et à 0, MOVE, ADD…, CALCULATE, temporisations, compteurs, fronts, appels de blocs) : refusée avec la ligne et la raison quand le sens du programme ne serait pas gardé ; vérifiée cycle par cycle sur 8 des 9 programmes d'exemple. Le bouton de l'onglet Ladder ouvre Main en LAD. Réseaux à plusieurs sorties : résultat logique calculé une seule fois, comme dans TIA |
| 0.20.2 (fait) | Adresses absolues façon Siemens : déclaration `nom AT %M2.1 : BOOL;` / `AT %MW10 : INT;` (table des variables API seulement), %I/%Q des entrées et sorties de l'usine, adresses utilisables dans le code SCL et les opérandes LAD/FBD, colonne Adresse dans l'atelier (adresses automatiques), message clair quand on tape une adresse à la place d'un nom, export TIA qui remplace les adresses par les noms. Une adresse ne désigne qu'une variable (pas de recouvrement %MW2 / %M2.0) |
| 0.20.3 (fait) | Onglet Ladder : un programme écrit en LAD/FBD dans l'atelier y est montré tel quel (mêmes réseaux, mêmes numéros, état en direct), au lieu du schéma recalculé depuis le SCL produit (qui montrait les mémoires de fronts internes et décalait les numéros). Un programme tout en SCL garde l'ancienne vue |
| 0.20.4 (fait) | Clic droit (ou appui long) sur une pièce, en 2D comme en 3D : un petit menu montre ses signaux en direct avec forçage 1 / 0 / × (ou une valeur pour un mot), puis Régler, Renommer, « Dans le programme » (références croisées dans l'atelier) et, en mode Édition, Pivoter 90° et Supprimer. Le clic droit glissé tourne toujours la vue 3D |
| 0.21.0 (fait) | Capteurs en données : les cellules et capteurs inductifs du moteur acceptent `portee=` (visée le long de la bande vers l'amont), `metal` / `carton`, `rouge` / `vert` / `bleu` et `modele=` ; un nouveau genre de capteur s'ajoute par une entrée du tableau `SENS_TYPES` (`site/app/01-capteurs.js`), sans recompiler. Premier genre : **détection directe** (portée 60 cm par défaut). Clic droit dans l'atelier : infos, valeurs en direct, forçage, modifier, supprimer, références croisées, menu de réseau, et mot sous le pointeur en SCL |
| 0.21.1 (fait) | Détection à l'endroit exact : cellules, inductifs, lasers et détection directe voyaient les caisses 40 à 50 cm trop tard. Format de scène 3 (même écriture que le 2) ; les scènes 1 et 2 sont converties en avançant leurs capteurs (40 cm, laser 50 cm), pour garder le même moment de détection. Tests qui mesurent les distances réelles |
| 0.21.2 (fait) | Vue 3D : les caisses ont la même longueur que dans le moteur et en 2D (84 cm au lieu de 52) ; un capteur ne réagit plus avant que la caisse dessinée touche son faisceau |
| 0.22.0 (fait) | Caisses à leurs vraies dimensions (longueur, largeur, hauteur) : petite 30 × 25 × 24 cm, moyenne 50 × 40 × 40, grande 70 × 50 × 58, ou sur mesure (`mesure LxPxH`, cm, chaque cote fixe ou MIN-MAX au hasard). Capteurs, laser, files, butées (elles arrêtent l'avant), vérins et poids en tiennent compte ; la caisse garde sa direction et tourne avec les courbes et les tables. Format de scène 4 ; les scènes 1 à 3 sont converties en gardant le centre des caisses |
| 0.22.1 (fait) | Atelier, visualisation en direct : les réseaux ne sont plus reconstruits quatre fois par seconde, seul le dessin d'un réseau dont une valeur change est remplacé (un clic pouvait se perdre). L'élément choisi n'est plus mis en avant dans tous les réseaux à la fois, seulement dans le sien |
| 0.23.0 (fait) | Refonte graphique : trois thèmes au choix (liste « Thème » en haut), gardés dans le navigateur. **Pupitre** (par défaut, sombre : tôle d'armoire, étiquettes gravées), **Folio** (clair : schéma à l'encre, repères du folio et cartouche), **Atelier** (sol d'usine, marquage jaune, boîte à boutons). Toutes les couleurs de la page passent par des variables ; le plan 2D traduit ses couleurs selon le thème ; la vue 3D prend l'ambiance du thème (studio sombre, maquette blanche, jour avec marquage au sol). Polices du système seulement (la règle de sécurité de la page n'accepte aucun fichier de police). Voir `DESIGN.md` |
| 0.23.1 (fait) | Huit défauts relevés par six testeurs. **Arrivées de caisses** : la cadence réglée est le temps réel entre deux caisses (avant : 1 s de plus, le temps que la précédente libère la place), la caisse arrive dès qu'il y a la place pour elle (calculée sur ses vraies dimensions), et deux lignes parallèles à 1 m ne se bloquent plus ; format de scène 5, les scènes des formats 1 à 4 gardent leur rythme tant que la bande tourne (cadence réécrite avec 1 s de plus) ; sur une ligne qui s'arrête souvent, les caisses arrivent plus régulièrement qu'avant, donc plus nombreuses (modèle Tri : 90 caisses en 3 minutes au lieu de 69, toujours sans perte). **Vérin** : il ne pousse plus une caisse à travers une autre, la tige s'arrête contre la file (le capteur « sorti » ne vient pas) et repart quand la place se libère. **Ligne d'état** : message quand les 24 caisses sont atteintes, et « Exercice réussi » même onglet Exercices fermé (aussi dans les informations de l'atelier). **Atelier** : une erreur pendant la marche (division par zéro…) s'y voit : état « Arrêté sur une erreur », STOP, cause dans la barre et dans les informations. **Texte de la scène** : un texte refusé reste dans le champ, le message s'affiche juste dessous. **Hors connexion** : le cœur était gardé sous un autre nom que celui demandé par la page ; les fichiers déjà chargés à la première visite sont maintenant gardés. **Listes** : une ligne sur deux dans Variables, Mes créations et le pupitre en Édition ; étiquette de l'arbre de l'atelier lisible en thème Folio. **Détection directe** : elle vise en travers de la bande, depuis son bord, sur sa portée (avant : le long de la bande depuis le milieu, alors que son boîtier était dessiné au bord) ; 60 cm couvrent toute la largeur, une portée plus courte ne voit que les caisses assez larges ; dans les scènes des formats 1 à 4, le capteur est reculé de son ancienne portée (l'avant de la caisse est vu au même endroit) et sa portée passe à 60 cm. **Atelier** : « Modifier en LAD dans l'atelier » ouvre Main en CONT même s'il était en LOG. Essais : `core/tests/arrivees_et_verins.rs`, `core/tests/capteurs_donnees.rs` |
| 0.23.2 (fait) | **Ascenseur et table tournante** : une caisse posée sur un plateau qui bouge reste où elle est sur lui (elle n'est plus ramenée d'un coup au centre, ni reposée d'un coup sur le convoyeur voisin) et tourne avec la table autour de son centre ; un plateau ne part pas tant qu'une caisse posée sur lui dépasse de son bord vers un convoyeur voisin : ce convoyeur la dégage s'il tourne, sinon la ligne d'état dit « Plateau retenu » ; le recentrage sur une bande ne pousse plus une caisse dans sa voisine. Conséquence : redescendre, ou retourner la table, dès que la cellule du plateau ne voit plus la caisse la remmène avec lui. Les modèles sont corrigés : Machines (cellule S_ASC posée sur le plateau, convoyeur d'amenée arrêté dès qu'une caisse y est) et Sécurité (0,6 s d'attente en haut). **Page** : cadres de droite dans l'ordre Automate simulé, Modèles, Programme, Mes créations (un ordre déjà choisi est gardé) ; sur grand écran, en Simulation, l'usine reste en vue pendant qu'on fait défiler le programme. Essais : `core/tests/plateaux.rs` |
| 0.23.3 (fait) | **Dessin FBD (LOG) refait** dans l'atelier et l'onglet Ladder. Tous les fils sont droits : la sortie d'une boîte est à la hauteur de sa dernière entrée, et une boîte qui en alimente une autre se range à la hauteur de la broche où elle arrive ; seul le départ vers plusieurs sorties descend, avec un point de jonction. Les affectations (=, /=, S, R) portent leur opérande au-dessus et reçoivent leur fil au milieu. Défauts corrigés : fils en escalier ; inversion non dessinée quand le réseau n'a qu'une entrée inversée, ou finit par un NOT (le schéma montrait le contraire du programme) ; titre de la comparaison écrit sur IN1 ; noms longs coupés à gauche ou écrits sur une boîte ; deux phrases l'une sur l'autre dans un réseau vide ; grand vide sous une temporisation. Le rond d'un NOT se touche pour le choisir et le supprimer (avant, il ne se choisissait pas en FBD). Entrées et sorties de 44 px au doigt, dessin pas plus large que nécessaire (un ET à trois entrées tient sur un téléphone). L'affectation inversée s'écrit « /= ». En visualisation, le fil d'une entrée montre son état avant le rond. Rien ne change dans le programme produit, ni dans le format enregistré, ni dans le dessin LAD (comparé au pixel près). Cœur inchangé. |
| 0.21 (en dernier) | Lien de partage (usine et programme compressés dans le lien, tout revérifié à l'ouverture), défis entre amis (objectif, chrono, résultat partagé par lien) |
| Plus tard (mis de côté) | Programmer avec une IA : bouton « Copier pour l'IA » (usine, entrées et sorties avec commentaires, programme, objectif, erreurs, rien n'est envoyé), scénarios de test dans le site, bac à sable pour un programme proposé (vérification, différences en texte et en ladder, scénarios lancés avant de remplacer le programme) |
| Ensuite (à revoir) | Open Industry Project propose déjà une version bureau reliée aux vrais automates (Modbus TCP, OPC UA, S7…) : piste d'un export vers lui plutôt que notre propre application. Plan d'origine : Application de bureau sur le même cœur (avec la traduction ladder et GRAFCET déplacée dans le cœur), pilotes Modbus TCP puis S7comm. À voir avant : le même principe de glisser-déposer pour le GRAFCET |
| Plus tard | OPC UA, passerelle PLCSIM classique, PROFINET, édition de l'usine en 3D |

Marques de matériel : Learn I/O modélise des comportements (portée, type de sortie, rampes, défauts), sans logo, photo ni documentation de constructeur. Les pièces restent génériques, avec un profil de comportement et une mention de non-affiliation.

## 8. Questions ouvertes

1. Langage : **décidé, les deux** : texte type SCL et schéma à contacts (ladder), sur le même automate simulé.
2. Langue de l'interface : français seul, ou aussi anglais ?


## Placement libre : conception (0.19)

Décidé le 22/12/2026 : placement libre (choix B, préparé pour un vrai moteur physique plus tard), convoyeurs à longueur réglable, la 2D devient un plan vu de dessus, une seule livraison.

**Format de scène 5** (`learnio-scene 5`, depuis la 0.23.1 ; même écriture que les formats 2 à 4, mais les capteurs détectent là où ils sont posés, les caisses ont leurs vraies dimensions, `cadence` est le temps réel entre deux caisses, et `portee=` (détection directe) se compte en travers de la bande depuis son bord : en lisant un format 1 à 4, le cœur ajoute 1 s à la cadence et recule chaque détection directe de son ancienne portée) : `sol L P` (largeur et profondeur en mètres), puis une pièce par ligne : `type x y z angle options…`. `x`, `y` : centre de la pièce en mètres (origine au coin nord-ouest du sol, y vers le sud) ; `z` : hauteur de la pièce au-dessus du sol en mètres (0 au sol ; un étage = 0,72 m) ; `angle` en degrés, 0 vers l'est, 90 vers le sud. Les options sont celles du format 1. Pièces nouvelles : `conv x y z a NOM long L [rouleaux]` (plusieurs convoyeurs peuvent porter le même NOM : un seul moteur) ; `courbe x y z a NOM rayon R angle A` (x, y : point d'entrée, a : direction à l'entrée, A : angle tourné, positif = vers la droite). Le format 1 (cases) reste lu tel quel : le cœur le traduit en positions (centre de case, virages automatiques, tronçons).

**Cœur** : la physique ne travaille plus par cases mais sur des « appuis » (convoyeur droit, courbe, plateau d'ascenseur, table tournante), chacun avec sa position, son angle et sa hauteur. Une caisse cherche l'appui sous elle, avance dans son repère (le long, en travers), passe à l'appui suivant au même niveau, sinon tombe (bac, palette ou sol). Capteurs, butées, aiguillages, vérins : repérés par leur position et leur angle. Deux pièces ne peuvent pas se chevaucher (contrôle des rectangles tournés). La partie « mouvement des caisses » est séparée pour pouvoir brancher plus tard un moteur physique (Rapier).

**Site** : plan 2D vu de dessus (léger, pour le téléphone) ; éditeur en 3D façon CAO (flèches X, Y, Z et anneau de rotation, TransformControls de three.js 0.187.0), aimant de grille réglable (aucun, 10 cm, 25 cm, 50 cm, 1 m ; 5°, 15°, 45°, 90°), longueur réglée en traçant le convoyeur ou dans la fiche (le début reste en place) ; réglages au clavier (x, y, z, angle, longueur) dans la fiche de la pièce. Les anciennes usines (format 1) s'ouvrent et sont enregistrées au format 2.
