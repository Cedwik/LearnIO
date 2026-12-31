# Learn I/O

Simulateur d'usine **libre** pour apprendre la programmation d'automates, avec son **propre automate simulé** : aucun matériel, aucune licence, tout dans le navigateur.

**Essayer :** https://cedwik.github.io/LearnIO/

## Ce qu'on peut faire

- **Construire son usine** librement, comme en CAO (positions en mètres, angles, hauteurs) : convoyeurs de la longueur voulue, courbes, arrivées de caisses (carton ou métal, de trois tailles), bacs, vérins, capteurs optiques et inductifs réglables sur trois hauteurs (jusqu'à trois au même endroit), butées, boutons et voyants.
- **La programmer** : chaque pièce crée ses entrées/sorties, et le programme de l'automate (langage proche du SCL de Siemens) se modifie et se recharge à volonté. Renommer une pièce ou une variable met à jour la scène et le programme d'un coup.
- **La voir et la modifier en 3D** : interrupteur « 2D | 3D » (la 3D s'ouvre au chargement), caméra libre au doigt ou à la souris ; en Édition, une poignée à flèches déplace et fait tourner les pièces.
- **Choisir le style des convoyeurs** en 3D : tôle fine bleue, tubulaire noir, vert atelier ou classique d'usine (rangée « Convoyeurs » sous la vue ; ce n'est qu'une apparence, la simulation ne change pas).
- **Choisir son thème** : Pupitre (sombre, tôle et étiquettes gravées), Folio (clair, comme un schéma électrique) ou Atelier (sol d'usine et marquage jaune) ; la vue 3D prend l'ambiance du thème.
- **La faire tourner** : RUN / STOP, suivi des entrées/sorties en direct, forçage à 0 ou à 1.
- **Programmer comme dans TIA Portal** : un atelier plein écran avec des blocs OB, FC et FB, chacun en LAD (schéma à contacts), FBD (logigramme) ou SCL (texte), des éléments qui se changent directement d'un toucher (contact, sortie, boîte d'une même famille, portes &, >=1 et X du logigramme), une instruction qui se pose en touchant un fil, une liste de choix des variables, la copie d'un réseau, une table des variables API, des erreurs situées et cliquables, et la visualisation en direct. Un éditeur GRAFCET en plus. Les types se comportent comme sur un automate Siemens : un INT tient sur 16 bits, DINT et TIME sur 32, les variables temporaires repartent de zéro à chaque appel, les durées s'écrivent `T#1m30s`. Export du programme en source SCL pour TIA Portal (non testé dans TIA).
- **Décrire la machine en GRAFCET** : des étapes et des transitions qui écrivent le programme entier ; une condition se compose en touchant des choix (sans clavier au doigt), un mot touché se change directement, une étape s'ajoute déjà reliée ou se glisse dans une transition, tout s'annule.
- **Tout au doigt** : un doigt déplace la vue, deux la tournent, pincer zoome ; un appui long ouvre le menu d'une pièce ou d'un élément (comme un clic droit) ; aucune cible sous 44 px sur téléphone.
- **Ouvrir ses programmes TIA Portal** : blocs LAD, LOG et SCL, blocs de données, types et tables de variables, exportés de TIA V13 SP1 à V21 (XML, SIMATIC SD, sources). Un compte rendu dit, réseau par réseau, ce qui est repris ; les entrées et sorties deviennent un pupitre ou se relient à l'usine. Les fichiers restent dans le navigateur. Pas encore repris : REAL, TONR, CTUD, sauts, temporisations S5.
- **Ranger ses données** : des blocs de données (DB) et des types de données (structures) comme dans TIA Portal, avec valeurs de départ, valeurs en direct et noms qui suivent partout.
- **Donner un écran à l'opérateur** : voyants, valeurs, réglages, boutons, choix du mode, reliés directement aux variables ; liste d'alarmes à acquitter, avec son journal.
- **Sécurité machine** : arrêt d'urgence, porte de sécurité, porte à verrou (elle ne s'ouvre que si le programme la libère, et jamais puissance coupée) et barrière immatérielle ; les trois coupent la puissance, quoi que dise le programme.
- **Apprendre avec un prof** : un cours de seize leçons, de la première bobine au cycle complet, puis la sécurité (porte verrouillée, réarmement) et la vraie machine (bloc de données, alarme, auto et manuel, retour en position initiale, pas à pas). Le prof explique une notion, vous laisse la faire (en LAD, LOG ou SCL), essaie votre programme sur une usine à part et dit ce qui ne va pas, et pourquoi. Sans IA, hors connexion.
- **S'exercer** : dix exercices libres dont les objectifs se cochent tout seuls, et le schéma de câblage de la scène.
- **Variateurs et valeurs analogiques** : variateur de vitesse piloté par mot de commande et consigne (modèle simplifié, façon PROFIdrive), capteur laser de distance, potentiomètre et afficheur.
- **La comprendre et la dépanner** : programme affiché en ladder animé, chronogramme des signaux, pause et pas à pas, pannes cachées à retrouver.
- Partir d'un des dix modèles, et sauvegarder ou partager une scène sous forme de texte.

Détails, choix et feuille de route : [docs/cadrage.md](docs/cadrage.md).

**Court-Jus**, un autre site pour dessiner des schémas électriques, loge dans ce dépôt en attendant le sien : [courtjus/README.md](courtjus/README.md), https://cedwik.github.io/LearnIO/courtjus/ (bouton en bas de Learn I/O).

## Organisation

- `core/` : le cœur en Rust (automate simulé, physique de la scène), sans dépendance externe.
- `docs/` : le site (HTML + JavaScript) et le cœur compilé en WebAssembly.
- `build-web.sh` : lance les tests, compile le cœur et met le site à jour.

```sh
rustup target add wasm32-unknown-unknown   # une seule fois
./build-web.sh
```

Pour essayer en local : `python3 -m http.server --directory docs` puis ouvrir http://localhost:8000.

## Sécurité

Le site ne communique avec rien : pas de serveur, pas de compte, aucun automate réel piloté. La connexion à de vrais automates viendra avec l'application de bureau. Voir [SECURITY.md](SECURITY.md).

## Mentions

Learn I/O est un projet indépendant. Il n'est affilié ni à Real Games (Factory I/O), ni à Siemens. SIMATIC, TIA Portal, PLCSIM et S7 sont des marques de Siemens AG.

## Licence

[MIT](LICENSE)
