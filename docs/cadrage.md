# LearnIO : document de cadrage

Mis à jour le 18/12/2026 (après-midi) : changement de direction. LearnIO devient d'abord une **interface web avec son propre automate simulé**, où la scène bouge réellement. L'application de bureau et la connexion à de vrais automates viennent ensuite, sur le même cœur.

## 1. Objet

Un simulateur d'usine **libre**, pour apprendre la programmation d'automates sans aucun matériel ni licence : on écrit un programme, l'automate simulé l'exécute, et l'usine réagit à l'écran.

- Public : soi-même d'abord, puis écoles, collègues et toute personne qui apprend l'automatisme.
- Étape 1 (en cours) : site web, utilisable sur ordinateur et téléphone, sans installation.
- Étape 2 : application de bureau (Windows, Linux), qui ajoute la connexion à de vrais automates.

## 2. Ce qui existe (version 0.1)

- **Scène « tri de caisses »** : des caisses arrivent sur un convoyeur, deux capteurs les détectent, un vérin les pousse dans un bac. Les caisses, la bande et le vérin bougent réellement.
- **Pupitre** : boutons MARCHE et ARRÊT, voyant, compteurs de caisses.
- **Automate simulé** : RUN, STOP, remise à zéro, voyants RUN / STOP / ERREUR, cycle de 10 ms.
- **Programme modifiable**, dans un langage proche du SCL de Siemens, avec trois exemples.
- **Table des variables** : valeurs en direct et forçage de chaque entrée et sortie.

### Entrées et sorties de la scène

| Nom | Adresse | Sens | Rôle |
|---|---|---|---|
| `S1` | `%I0.0` | Entrée | Capteur d'entrée : une caisse arrive |
| `S2` | `%I0.1` | Entrée | Capteur du poussoir : caisse devant le vérin |
| `V1_RENTRE` | `%I0.2` | Entrée | Vérin rentré |
| `V1_SORTI` | `%I0.3` | Entrée | Vérin sorti à fond |
| `BP_MARCHE` | `%I0.4` | Entrée | Bouton MARCHE |
| `BP_ARRET` | `%I0.5` | Entrée | Bouton ARRÊT |
| `M1` | `%Q0.0` | Sortie | Moteur du convoyeur |
| `V1` | `%Q0.1` | Sortie | Sortir le vérin |
| `H1` | `%Q0.2` | Sortie | Voyant du pupitre |

### Le langage de l'automate simulé

Un sous-ensemble du SCL : affectations (`:=`), `IF / ELSIF / ELSE / END_IF`, logique (`AND OR XOR NOT`), nombres entiers (`+ - * / MOD`, comparaisons), variables internes (`VAR ... END_VAR` : `BOOL`, `INT`), temporisation `TON` et front montant `R_TRIG`, durées `T#500ms`.

Volontairement **sans boucle** : un cycle se termine toujours. Une erreur d'exécution (division par zéro, dépassement) met l'automate en STOP avec le voyant ERREUR, comme un vrai.

## 3. Principes

1. La sécurité passe avant les fonctions et le design.
2. Toute la logique est dans le cœur Rust : l'interface ne fait qu'afficher et transmettre.
3. Une scène doit toujours fonctionner sans matériel.
4. Aucune dépendance externe tant qu'elle n'est pas indispensable (aujourd'hui : zéro).
5. Aucun élément (modèle, texte, logo) repris d'un logiciel existant.

## 4. Architecture

| Brique | Choix | Rôle |
|---|---|---|
| `core/` | Rust, sans dépendance | Automate simulé (`plc.rs`), physique de la scène (`scene.rs`), liaison des deux (`world.rs`) |
| `docs/` | HTML + JavaScript, sans dépendance | Le site : affichage de la scène, pupitre, éditeur, table des variables |
| Liaison | WebAssembly | Le cœur Rust est compilé en `learnio_core.wasm` et chargé par la page |
| Application future | Même cœur Rust, en natif | Ajoute les pilotes vers de vrais automates |

Point important : **un navigateur ne peut pas ouvrir de connexion directe vers un automate** (ni S7comm, ni Modbus TCP). La connexion à un automate réel ou à PLCSIM passera donc par l'application de bureau, pas par le site.

Godot, envisagé au départ pour la 3D, est mis de côté. À réévaluer si un vrai rendu 3D devient prioritaire.

Compilation du site : `./build-web.sh` (lance les tests, compile le cœur, copie le fichier dans `docs/`).

## 5. Sécurité

- Tout s'exécute dans le navigateur : aucune donnée envoyée, aucun compte, aucun serveur.
- Le site ne charge que ses propres fichiers (règle CSP stricte), sans aucune bibliothèque externe.
- Le texte du programme est limité à 16 000 caractères et entièrement vérifié par le cœur avant exécution ; il n'est jamais exécuté comme du JavaScript.
- Le programme de l'utilisateur est mémorisé uniquement dans le navigateur (stockage local).
- Limites dans le cœur : taille, nombre de variables, niveaux d'imbrication, calculs vérifiés.
- Pour la suite (pilotes réels) : S7comm et Modbus TCP n'ont ni authentification ni chiffrement, réseau isolé uniquement, jamais sur une installation en production ; OPC UA en mode signé et chiffré par défaut ; aucun identifiant dans le dépôt.

## 6. Licence

**MIT**.

## 7. Étapes

| Version | Contenu |
|---|---|
| 0.1 (fait) | Simulateur web : scène de tri, automate simulé, programme modifiable, forçage |
| 0.2 | Confort : numéros de ligne, erreur surlignée, exercices guidés pas à pas, deuxième scène |
| 0.3 | Éditeur de scène : palette de pièces à poser, enregistrement de scènes |
| 0.4 | Automate plus complet : compteurs, TOF, bascules, vue en schéma à contacts (ladder) |
| 0.5 | Application de bureau sur le même cœur, pilote Modbus TCP |
| 0.6 | Pilote S7comm (automates réels, PLCSIM Advanced) |
| Plus tard | OPC UA, passerelle PLCSIM classique, PROFINET, vraie 3D |

## 8. Questions ouvertes

1. Langage : rester sur du texte type SCL, ou donner la priorité au schéma à contacts (ladder) ?
2. Prochaine scène souhaitée (tri par taille, ascenseur, feux, remplissage de cuve...) ?
3. Langue de l'interface : français seul, ou aussi anglais ?
