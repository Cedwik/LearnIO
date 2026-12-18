# LearnIO : document de cadrage

Rédigé le 18/12/2026. Rien n'est encore codé ; ce document fixe le périmètre et les choix de départ avant la version 0.1.

## 1. Objet

Un simulateur d'usine 3D **libre**, pour apprendre et tester la programmation d'automates, piloté par un automate réel ou simulé. L'ergonomie visée est celle des simulateurs d'usine pédagogiques du commerce ; les protocoles visés en priorité sont ceux de Siemens.

- Public : soi-même d'abord, puis écoles, collègues et toute personne qui apprend l'automatisme.
- Logiciel de bureau (Windows et Linux).
- **Les deux modes de travail** : LearnIO fonctionne aussi bien avec un automate **simulé** (PLCSIM, sans aucun matériel) que **branché à un vrai automate**. Passer de l'un à l'autre ne demande que de changer la cible dans la fenêtre de pilotes, sans toucher à la scène.
- **Cible finale : tout couvrir.** Automates réels S7-300/400/1200/1500, PLCSIM classique et PLCSIM Advanced, et tous les protocoles de la section 5. Les pilotes arrivent un par un, dans l'ordre de la section 9, chacun testé avant de passer au suivant.

## 2. Principes d'ergonomie repris

- palette de pièces à glisser-déposer dans la scène ;
- bascule mode Édition / mode Exécution ;
- étiquettes (tags) des capteurs et actionneurs affichées sur les pièces ;
- fenêtre de pilotes avec mappage des entrées/sorties sur l'automate ;
- caméras orbite, vol libre et première personne ;
- forçage des E/S et injection de pannes.

Aucun modèle 3D, texture, icône, scène, nom, logo ni texte d'un logiciel existant n'est repris. Toutes les pièces et toute l'identité visuelle de LearnIO sont créées pour le projet, ou proviennent de sources sous licence libre dont l'origine est notée dans le dépôt.

## 3. Principes

1. La sécurité passe avant les fonctions et le design.
2. Cœur en Rust (communication, tags, mappage, validation), sans dépendance à la 3D : il doit se tester seul.
3. Ne pas refaire ce qui existe : moteur 3D et physique viennent d'un moteur libre.
4. Une scène doit fonctionner sans automate (forçage manuel) pour pouvoir tester sans matériel.
5. Bibliothèques externes connues, maintenues, versions fixées.

## 4. Architecture

| Brique | Choix | Pourquoi |
|---|---|---|
| Cœur | Bibliothèque Rust `learnio-core` | Testable sans interface |
| 3D, physique, éditeur | Godot 4 | Libre (MIT), éditeur de scène et physique déjà là |
| Liaison | godot-rust (GDExtension) | Appelle le cœur Rust depuis Godot |
| Alternative écartée | Bevy (100 % Rust) | Outils d'édition de scène encore trop jeunes pour un projet centré sur l'interface |

Le cœur expose une seule notion à l'interface : une **table de tags** (nom, type, sens, valeur). Chaque pilote lit et écrit cette table ; la 3D ne connaît jamais le protocole utilisé.

## 5. Protocoles

| Protocole | Usage | Brique libre envisagée | Version |
|---|---|---|---|
| Aucun (forçage manuel) | Tester une scène sans automate | — | 0.1 |
| Modbus TCP | Le plus simple ; marche aussi avec OpenPLC, CODESYS | crate Rust Modbus | 0.2 |
| S7comm (port 102) | S7-300/400, S7-1200/1500 avec PUT/GET activé | Snap7 (LGPL, liaison dynamique) ou implémentation Rust | 0.3 |
| OPC UA | S7-1500 et S7-1200 récents ; seule voie correctement sécurisée | crate Rust OPC UA | 0.4 |
| PROFINET IO | Se comporter comme un périphérique réel | p-net ou équivalent (souvent GPL : module séparé et optionnel) | Après la 0.5 |
| S7CommPlus | Protocole chiffré des S7-1200/1500, accès sans PUT/GET | Non documenté par Siemens ; seuls des pilotes communautaires issus de rétro-ingénierie existent, à évaluer | En dernier, sans garantie |

Le choix exact des bibliothèques se fera à la version concernée, après vérification de leur état de maintenance.

### Automate simulé ou automate réel

| Cible | Connexion | Remarque |
|---|---|---|
| Automate réel S7-1200/1500 | S7comm (PUT/GET activé) ou OPC UA, par Ethernet | Réseau isolé |
| Automate réel S7-300/400 | S7comm | Réseau isolé |
| PLCSIM Advanced (S7-1500 simulé) | Comme un automate réel : il a sa propre adresse IP | Licence Siemens payante |
| PLCSIM classique (livré avec TIA Portal) | Pas joignable par le réseau tel quel ; passerelle nécessaire | Point le plus délicat, à étudier avant la 0.3 |
| Automate libre simulé (OpenPLC, CODESYS) | Modbus TCP ou OPC UA | Apprendre sans licence Siemens |

## 6. Sécurité

- **S7comm et Modbus TCP n'ont ni authentification ni chiffrement** : réseau isolé ou banc d'essai uniquement. Avertissement dans l'interface à l'activation de ces pilotes.
- **Jamais sur une installation en production** : LearnIO écrit dans la mémoire de l'automate. Confirmation demandée avant la première écriture vers une adresse nouvelle.
- OPC UA : mode sécurisé (signature et chiffrement) par défaut ; le mode « sans sécurité » doit être choisi volontairement.
- Identifiants OPC UA et certificats : jamais dans le dépôt ni dans les fichiers de scène ; stockés dans le trousseau du système.
- Toutes les trames reçues sont validées (longueurs, types, bornes) avant usage. Tests par fuzzing sur les analyseurs de trames.
- Fichiers de scène : format texte validé à l'ouverture, aucun code exécutable dedans.
- Le dépôt ne contient aucune adresse IP d'automate réel ni aucun projet TIA Portal d'un client ou d'un employeur.
- `cargo audit` et relecture sécurité avant chaque livraison.

## 7. Licence

**MIT**. Conséquences :

- Snap7 (LGPL) : utilisable en liaison dynamique, sans intégrer son code dans le dépôt.
- Piles PROFINET libres souvent sous GPL : module séparé et optionnel le moment venu.
- Chaque pièce 3D ou ressource importée doit avoir une licence compatible, notée dans le dépôt.

## 8. Étapes

| Version | Contenu |
|---|---|
| 0.1 | Socle : cœur Rust avec table de tags, liaison Godot, une scène (convoyeur, deux capteurs, un vérin), forçage manuel des E/S, modes Édition / Exécution |
| 0.2 | Pilote Modbus TCP, fenêtre de pilotes et mappage des E/S |
| 0.3 | Pilote S7comm, guide de connexion TIA Portal, test sur S7-1200 ou PLCSIM Advanced |
| 0.4 | Pilote OPC UA sécurisé |
| 0.5 | Palette de pièces élargie, enregistrement et ouverture de scènes, injection de pannes |
| 0.6 | Passerelle PLCSIM classique |
| Plus tard | PROFINET IO, S7CommPlus (si un pilote fiable existe), autres marques (EtherNet/IP), scènes d'exercices |
