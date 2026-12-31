# Learn I/O : consignes pour l'assistant de code

Ce fichier rassemble toutes les règles à suivre dans ce dépôt : celles du projet « Applications Et Sites », la façon de travailler, et ce qu'il faut savoir sur Learn I/O. Le détail du produit (pièces, langage, feuille de route) est dans `docs/cadrage.md`, à lire avant tout changement important.

Réponds toujours en français, simplement, sans jargon inutile.

---

## 1. Règles du projet (à respecter en premier)

### Langages
- Le cœur des applications (logique, réseau, calculs, chiffrement, stockage, serveurs) est écrit en **Rust**.
- L'interface Android est en Kotlin (ou Java pour les applis existantes), et appelle le cœur Rust.
- Ne pas réécrire une appli existante en Rust sans me le demander.

### Sécurité : priorité n° 1, avant les fonctionnalités et le design
- Aucun mot de passe, clé API ou jeton écrit dans le code : stockage sécurisé du téléphone (Android Keystore) ou variables d'environnement côté serveur.
- Toutes les communications en HTTPS, aucune exception.
- Toujours vérifier les données qui arrivent (saisies, réponses réseau, fichiers) avant de les utiliser.
- Demander le minimum de permissions Android, et expliquer chacune.
- Bibliothèques externes : seulement des projets connus et maintenus, avec des versions fixées.
- Aucun service exposé sur internet sans authentification. Pour le serveur sur ZimaOS, accès par VPN plutôt que par ouverture de ports.
- Avant chaque livraison : relecture sécurité du code et liste des points vérifiés.
- En cas de doute entre pratique et sûr, choisir sûr et me le signaler.

---

## 2. Façon de travailler

1. **Réfléchis avant de coder.** Si la demande est vraiment ambiguë, pose la question ; sinon, avance. Si une approche plus simple existe, dis-le avant d'écrire du code.
2. **Le plus simple possible.** Le minimum de code qui résout le problème. Pas de fonctionnalité non demandée, pas d'abstraction prématurée.
3. **Juste ce qu'on demande.** Modifications ciblées. Ne reformate pas et ne « nettoie » pas le code voisin sans qu'on te le demande.
4. **Un objectif vérifiable.** Définis d'abord comment on saura que c'est réussi, et vérifie-le avant de dire que c'est fini.

Et aussi :
- Vérifie chaque changement deux ou trois fois avant de le livrer, surtout l'affichage. Dis clairement ce qui ne peut être vérifié que sur un vrai téléphone.
- À chaque version, vérifie que les textes et les chiffres sont bien centrés dans leurs cadres.
- Quand je donne plusieurs remarques après un essai, rassemble-les en une liste de choses à faire, mettons-nous d'accord, puis fais tout en une fois.
- N'hésite pas à proposer d'autres idées d'amélioration, mais propose-les sans les coder d'office.
- Je suis débutant sur GitHub : explique les manipulations pas à pas, sans jargon. Je veux apprendre à les faire moi-même.
- Ne rédige pas de document (audit, rapport) si je ne le demande pas : réponds simplement.
- Dans toutes les listes, une ligne sur deux légèrement plus claire.

---

## 3. Learn I/O en bref

Simulateur d'usine libre (licence MIT) pour apprendre la programmation d'automates, avec son propre automate simulé. Tout tourne dans le navigateur : aucun serveur, aucun compte, aucune donnée envoyée. Site : https://cedwik.github.io/LearnIO/ (GitHub Pages, dossier `docs/` de la branche `main`).

Nom affiché : **Learn I/O**. Le dépôt et les adresses gardent « LearnIO ».

### Organisation
| Dossier / fichier | Rôle |
|---|---|
| `core/src/plc.rs` | Automate simulé : lecture, vérification et exécution du langage type SCL (blocs FC, FB, OB dépliés à l'analyse ; types de données et blocs de données mis à plat en variables `DB.CHAMP`), schéma ladder calculé |
| `core/src/scene.rs` | Lecture du format de scène (`learnio-scene 5`, en mètres ; les anciens formats 1 à 4 sont traduits) et pièces posées |
| `core/src/hmi.rs` | Écran opérateur et alarmes : lignes `ecran …` et `alarme …` de la scène, liste d'alarmes et journal. Le site (`site/app/04-ecran-operateur.js`) affiche et transmet |
| `core/src/motion.rs` | Mouvement des caisses sur les appuis (convoyeurs, courbes, plateaux), séparé pour un futur moteur physique |
| `core/src/world.rs` | Relie la scène et l'automate : cycle de 10 ms, forçages, variateurs, historique, objectifs d'exercices |
| `core/src/export.rs` | Export SCL pour TIA Portal, renommage de variables dans un programme |
| `core/src/tia/` | Ouverture des programmes de TIA Portal : lecture du XML (`xml.rs`), des textes SIMATIC SD et des sources SCL (`sd.rs`, `lex.rs`), des tables de variables (`tags.rs`), des archives (`zip.rs`) ; conversion des réseaux (`graph.rs`), du SCL (`scl.rs`), des noms et valeurs (`names.rs`) ; construction du programme et compte rendu (`build.rs`, `out.rs`) |
| `core/src/lib.rs` | Fonctions exportées vers WebAssembly (le seul `unsafe` du projet) |
| `core/tests/scenarios.rs` | Tests du cœur, dont des tests au hasard (fuzz) |
| `docs/index.html` | La page du site (structure, styles, aide) |
| `site/app/*.js` | Le code du site, en morceaux numérotés par thème (dessin, éditeurs, table de forçage, atelier de programmation 21 à 24…), tous dans une seule fonction fermée par `99-fin.js`. HTML + JavaScript sans bibliothèque |
| `site/app/01-capteurs.js` | Genres de capteurs en données (`SENS_TYPES`) : un nouveau capteur tout ou rien (portée, matière, couleur) s'ajoute ici sans recompiler le cœur |
| `docs/app.js` | Le code du site **assemblé** par `./assemble-site.sh` à partir de `site/app/` : ne jamais le modifier directement |
| `docs/vue3d.js` | Vue 3D (three.js), chargée seulement quand on clique sur « Vue 3D ». Elle lit l'état du cœur, ne modifie rien |
| `docs/vendor/three/` | three.js 0.187.0 copié tel quel (voir `VERSION.md`). Ne pas modifier ; pour changer de version, suivre `VERSION.md` |
| `docs/modeles3d/` | Modèles 3D (.glb). Un seul script les fabrique tous, avec Blender : `fabrique/blender_pieces.py` (outils dans `blender_outils.py`). Modifier le script puis le relancer, jamais le .glb à la main. Toute nouvelle pièce : un vrai modèle du niveau des pièces Blender, pas des blocs simples |
| `docs/textures/` | Textures de la vue 3D, reprises d'Open Industry Project (MIT) : voir `THIRD_PARTY_NOTICES.md` |
| `docs/learnio_core.wasm` | Le cœur compilé (ne pas modifier à la main) |
| `docs/modeles/`, `docs/exemples/`, `docs/exercices/` | Scènes, programmes et exercices en texte ; plusieurs sont lus par les tests Rust |
| `docs/lecons/N.txt` | Le cours du prof (`site/app/26-prof.js`) : notion, consigne, scène, programme de départ, essai, indices, pièges, solution. L'essai est un scénario du cœur (`core/src/scenario.rs`) ; chaque vérification s'écrit `règle \| libellé \| explication donnée si elle échoue`. `core/tests/lecons.rs` exige que la solution réussisse et que chaque piège (programme faux courant) bute sur la vérification annoncée : toute leçon ajoutée ou retouchée doit le passer (monter `NB` et la liste lue par le site) |
| `DESIGN.md` | Les trois thèmes (Pupitre, Folio, Atelier) : matières, couleurs, polices, interdits. À lire avant de toucher à l'apparence |
| `docs/theme.js` | Met le thème choisi avant le premier affichage (fichier à part : aucun script n'est accepté dans le HTML) |
| `docs/cadrage.md` | Document de cadrage et feuille de route : **à mettre à jour à chaque version** |
| `courtjus/`, `docs/courtjus/` | **Court-Jus**, un autre site (schémas électriques), logé ici en attendant son propre dépôt. Il ne partage rien avec Learn I/O : son cœur Rust, sa page, sa version et ses règles sont dans `courtjus/README.md` et `courtjus/DESIGN.md`. Learn I/O n'y mène que par le bouton du bas de page, et son gardien hors connexion (`docs/sw.js`) laisse passer tout ce qui est sous `courtjus/` |

### Compiler et tester
```sh
rustup target add wasm32-unknown-unknown   # une seule fois
./build-web.sh                             # lance les tests, compile le cœur, copie le .wasm dans docs/
./assemble-site.sh                         # rassemble site/app/*.js dans docs/app.js (suffit si le cœur n'a pas changé)
python3 -m http.server --directory docs    # puis ouvrir http://localhost:8000
tests-site/banc/banc.sh                    # banc des systèmes de programmation : dessin, texte produit et exécution comparés (réseaux, portes, conversions, GRAFCET)
```
Une version n'est livrable que si `cargo test` passe entièrement. Tout changement dans l'atelier, le GRAFCET ou le langage : relancer aussi `tests-site/banc/banc.sh` (Python, Playwright et Chrome ; il travaille sur une copie de `docs/`, rien n'est publié).

---

## 4. Règles propres à Learn I/O

### Architecture
- **Toute la logique est dans le cœur Rust.** L'interface ne fait qu'afficher et transmettre. Ce qui s'exécute ou se vérifie (programme, scène, objectifs, renommages, export) passe par le cœur.
- Exception connue, à corriger avant l'application de bureau : la traduction des réseaux LAD/FBD de l'atelier et du GRAFCET en texte est faite dans le site (`site/app/21-atelier-modele.js`, `11-grafcet.js`). Le cœur revérifie le texte produit.
- **Zéro dépendance externe** tant que ce n'est pas indispensable. Seule exception acceptée dans le site : three.js 0.187.0 pour la vue 3D, copié dans `docs/vendor/three/`. Toute autre dépendance : projet connu et maintenu, version fixée, et me le demander d'abord.
- **Blender est un outil de fabrication, pas une dépendance du site** (accepté le 27/12/2026) : module Python `bpy`, version fixée à 5.3.1 (`pip install bpy==5.3.1`), piloté par script, sans fenêtre. Il fabrique les fichiers `.glb` ; le site ne le charge pas et ne le livre pas.
- Le langage de l'automate reste **sans boucle** : un cycle se termine toujours. Garder les limites (400 000 caractères dans le site, 480 000 octets dans le cœur, profondeur, 500 opérations à la suite dans une formule, 4 000 variables, 120 blocs, 8 appels imbriqués, 20 000 instructions dépliées, calculs vérifiés).
- **Rien ne descend sans borne dans le cœur.** Le navigateur ne donne qu'environ 1 Mo de pile : tout ce qui se parcourt en s'appelant soi-même (formules, blocs imbriqués) a une hauteur limitée à l'analyse, et `core/tests/garde_fous.rs` le vérifie dans une petite pile. Toute nouvelle construction du langage : se demander jusqu'où elle peut s'empiler.
- **Si le cœur tombe quand même, le site ne reste jamais bloqué** (`coreFell`, `site/app/00-debut-et-coeur.js`) : tous les appels au cœur passent par `X`, qui est gardé. Ne jamais appeler le module WebAssembly autrement, ni rattraper une erreur du cœur pour continuer avec lui. `tests-site/long1.py` provoque des chutes pour le vérifier.

### Sécurité de la page
- Règle CSP stricte dans `docs/index.html` : la page ne charge que ses propres fichiers. Ne pas l'assouplir.
- Jamais `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` ni `new Function` : construire les éléments un par un (`textContent`, `createElement`).
- Tout ce qui vient du stockage local, d'un fichier ou d'une saisie est revérifié avant usage.
- WebAssembly : toujours relire les pointeurs et longueurs **après** un appel qui peut agrandir la mémoire (sinon `ArrayBuffer` détaché).

### Vrais automates (application de bureau, plus tard)
- Un navigateur ne peut pas se connecter à un automate : les pilotes réels viendront avec l'application de bureau, sur le même cœur.
- S7comm et Modbus TCP n'ont ni authentification ni chiffrement : réseau isolé uniquement, **jamais sur une installation en production**. OPC UA signé et chiffré par défaut.
- Aucune adresse IP d'automate réel, aucun projet TIA Portal d'un client ou d'un employeur, aucun identifiant dans le dépôt.

### Marques et contenus
- Ne rien reprendre de Factory I/O (nom, logo, modèles, textes, captures). Learn I/O a sa propre identité.
- Les marques de matériel (Siemens, Sick, ifm, Festo, Danfoss, SEW…) ne sont jamais représentées par un logo, une photo ou une documentation de constructeur : les pièces restent génériques.
- Le variateur est un modèle simplifié inspiré du télégramme standard 1 PROFIdrive : le dire ainsi, sans prétendre reproduire un appareil précis.

### Modèles 3D
- Une pièce de 1 × 1 m : origine au centre de la pièce au sol, axe Y vers le haut, la pièce regarde vers +X (la scène la tourne et la place).
- Dessus de la bande des convoyeurs à y = 0,60 ; passage des caisses de z = -0,30 à 0,30 ; rien d'autre que la bande et les rouleaux au-dessus de y = 0,56 dans ce passage.
- Fabrique Blender : `python3 docs/modeles3d/fabrique/blender_pieces.py [pièces]`. Garder les noms de noeuds que lit `docs/vue3d.js` (les noeuds qui bougent ou s'allument), des matières à une seule face, des UV en mètres (les textures de la vue 3D prennent leur vraie échelle), aucun objet hors du mètre de la pièce. Deux lancements donnent le même fichier. Un noeud que la vue 3D étire (montants et chaînes de l'ascenseur, pieds du convoyeur) ne porte que des formes droites. Une texture de la vue 3D qui n'est pas un motif répétable (le bois de palette et le carton sont des planches d'images) demande des UV visés à la main (`uv_fn`, pour tout l'objet ou pour une seule de ses formes). Un noeud que la vue 3D retrouve par son nom se cherche avec `node()` dans `docs/vue3d.js` : le chargeur remplace les espaces du nom par des tirets bas (`tests-site/noms3d.py` le vérifie, et vérifie que chaque nom cherché existe dans un modèle ; sans navigateur).
- **Convoyeur : quatre styles, au choix dans la vue 3D** (rangée « Convoyeurs », réglage `learnio.convoyeur` gardé dans le navigateur et revérifié ; table `STYLES` de `docs/vue3d.js`) : tôle fine bleue (`convoyeur.glb`, style de départ), tubulaire noir, vert atelier, classique d'usine. Ce n'est qu'une apparence : rien dans la scène ni dans le cœur. Chaque modèle tient le même contrat (`tests-site/noms3d.py` le vérifie) : « Châssis » tiré de -0,5 à 0,5 et pas plus haut que 0,598, « Pieds » (étirés quand la bande est en hauteur), « Moteur » (un seul objet, en tête de ligne au bout +X côté +Z, pas plus haut que 0,60 : une caisse poussée de côté passe au-dessus), « Bouts » (paliers au bout +X, montrés aux bouts libres et retournés pour l'autre bout), « Rouleaux » et « Bande transporteuse » (catalogue seulement). La vue 3D dessine la toile, sa sole, son brin de retour et ses nez arrondis aux bouts libres, et les courbes dans le style choisi (`haut`, `tube`). Un nouveau style : son modèle dans `blender_pieces.py`, une ligne dans `STYLES` et une dans `CONV_STYLES` (`site/app/06-vue3d.js`), puis `tests-site/styles1.py` et la mesure du temps par image.
- Poids : le module de convoyeur est répété à chaque mètre, il reste sous 1 000 triangles visibles (châssis et pieds) ; une pièce ordinaire, sous 4 000. La finesse coûte : mesurer le temps par image avant et après un lot (la 0.32 a coûté environ un tiers de temps en plus sur un navigateur sans carte graphique). Un décor se pose en nombre : pas de chanfrein qui ne se voit pas, pas de planches séparées là où une dalle texturée suffit (seize lattes par rayonnage coûtaient plus que tout le reste de la pièce).
- Modèles et textures originaux, ou repris d'un projet libre sous licence compatible (MIT) avec mention dans `THIRD_PARTY_NOTICES.md` (cas des textures d'Open Industry Project, sans leur nom ni leur logo) ; vérifier chaque fichier (dimensions, validateur glTF) avant de le livrer.

### Blocs de données et écran opérateur
- `TYPE`, `STRUCT` et `DATA_BLOCK` **ne sont pas des mots réservés** : ils n'ouvrent une définition que suivis d'un nom (un ancien programme avec une variable TYPE se recharge). La même règle est écrite dans le cœur (`is_def`) et dans l'atelier (`atIsDef`) : les changer ensemble.
- Ce que le tableau de l'atelier ne sait pas montrer (structure écrite sur place, valeurs après `BEGIN`) garde son texte (`raw`) et se modifie en texte : **rien n'est perdu ni réécrit sans le dire**.
- L'écran est relié aux variables par leur nom : tout renommage (pièce, variable, champ, bloc) passe aussi par `hmiRename` (dans l'usine) ou `hmiNote` (dans l'atelier, appliqué au chargement).
- **Acquitter n'est pas réarmer** : acquitter une alarme ne change jamais une variable du programme.
- Limites du cœur : 120 types, 120 blocs de données, 8 niveaux de structures, 12 éléments d'écran, 24 alarmes, 100 lignes de journal.

### Ouverture des programmes TIA Portal
- Les fichiers viennent de l'extérieur : tout est borné (taille, nombre d'éléments, profondeur, décompression) et `core/tests/tia.rs` les abîme au hasard. Rien n'est envoyé : ils sont lus dans le navigateur.
- **Rien n'est laissé de côté sans le dire** : un réseau qui n'est pas repris reste à sa place, vide, avec la raison et son contenu en commentaire ; une donnée d'un type non repris est listée. Ne jamais convertir « à peu près ».
- Le programme obtenu doit faire la même chose que dans TIA. Le banc `tests-site/banc/tia.py` compare des réseaux au hasard (LAD en XML et en texte, LOG en XML) à un évaluateur de référence, cycle par cycle : le relancer à chaque changement de `core/src/tia/`.
- Les fichiers d'essai (`core/tests/tia/`) sont écrits à la main d'après les formats. **Jamais un vrai projet dans le dépôt**, même anonymisé.

### Interface
- Le site doit marcher au doigt sur téléphone (cibles de 44 px au moins, gestes à un et deux doigts) comme à la souris.
- Tout changement d'un format enregistré (scène, ladder, GRAFCET) doit relire les anciennes données sans perte.
- **Le moins de gestes possible** : programmer et modifier doit rester le plus simple possible. Ce qui est choisi se change directement, d'un toucher, sans le supprimer pour le refaire et en gardant ses réglages (contact, sortie, comparaison, boîte d'une même famille, porte du logigramme). Un choix entre quelques valeurs est une rangée de boutons (`atSegBar`), pas une liste déroulante. Avant d'ajouter une fonction à l'atelier ou au GRAFCET, compter les gestes qu'elle demande et chercher à en retirer.
- **Le schéma est le programme** : ce qui est dessiné (LAD, FBD, GRAFCET, onglet Ladder) doit être ce que l'automate exécute, et rien n'est jamais coupé ou converti sans le dire. Le texte produit par un schéma porte un numéro (`// @learnio LAD v2`, constante `AT_GEN` de `site/app/21-atelier-modele.js`) : l'augmenter à chaque changement de ce texte, sinon les programmes enregistrés avant seraient pris pour des textes retouchés à la main.

### À chaque nouvelle version
1. Monter `VERSION` et mettre la date et l'heure de Bruxelles dans `BUILD` (début de `site/app/00-debut-et-coeur.js`), puis `./assemble-site.sh`, et le même numéro dans `VERSION` de `docs/sw.js` (sinon les navigateurs gardent l'ancienne copie hors connexion), et le même numéro dans `app.js?v=…` de `docs/index.html` (sinon le navigateur garde l'ancien fichier).
2. `./build-web.sh` : tous les tests passent.
3. Essayer dans le navigateur, en largeur ordinateur et en largeur téléphone (environ 412 px). **Au doigt, pour de vrai** : tout ce qui se manipule (vue 2D, vue 3D, atelier, GRAFCET) s'essaie avec des gestes de doigt simulés (un doigt glissé, deux doigts, pincer, appui long ; `tests-site/doigt3d.py` montre comment), pas seulement à la souris ni par des clics envoyés à la page. Une largeur de 412 px avec une souris n'est pas un téléphone.
   Essais au doigt : `tests-site/gestes1.py` (gestes partout), `tests-site/graf1.py` (GRAFCET), et le balayage `tests-site/doigt/servir.sh` puis `tests-site/doigt/balayage.py 1/2` et `2/2` (touche chaque commande de chaque écran : sans effet, inatteignable, plus petite que 44 px).
   **L'appui long est compté par le site** (`longPress`, `site/app/25-menu-piece.js`), pas par le navigateur : tout nouveau menu de clic droit passe par lui.
   **Aucun bouton mort** : chaque outil ou bouton visible dans une vue et un mode doit y faire quelque chose. Un outil sans effet (comme « Déplacer la vue » en 3D jusqu'à la 0.28.0) est un défaut, à chercher avant de livrer.
4. Relecture sécurité, avec la liste des points vérifiés.
5. Mettre à jour `docs/cadrage.md` (et le README si ce qu'on peut faire change).
6. Commit avec un message en français qui dit ce qui change.

La version s'affiche à côté du nom, en haut de la page, avec la date et l'heure : c'est un choix voulu pour Learn I/O (les autres sites du projet utilisent une pastille en bas à gauche).
