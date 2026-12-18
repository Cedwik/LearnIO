# LearnIO

Simulateur d'usine 3D **libre** pour apprendre et tester la programmation d'automates, piloté par un automate réel ou simulé.

> **Statut : en préparation.** Rien n'est encore codé. Seule la maquette d'interface est disponible.

**Maquette de l'interface :** https://cedwik.github.io/LearnIO/

## Ce que LearnIO veut faire

- Construire une petite usine en 3D (convoyeurs, capteurs, vérins, caisses) par glisser-déposer.
- La faire tourner avec un **vrai automate** ou un **automate simulé** (PLCSIM), sans toucher à la scène.
- Forcer les entrées et sorties à la main pour tester sans aucun matériel.
- Communiquer en Modbus TCP, S7comm, OPC UA, puis plus tard PROFINET.

Détails, choix et feuille de route : [docs/cadrage.md](docs/cadrage.md).

## Architecture

- `core/` : cœur en Rust (table de tags, mappage des E/S, pilotes de communication, validation).
- `sim/` : projet Godot 4 (pièces, scènes, interface), relié au cœur par godot-rust.
- `docs/` : cadrage, maquette, guides.

## ⚠️ Sécurité

LearnIO écrit dans la mémoire de l'automate. **Ne jamais le connecter à une installation en production.**
S7comm et Modbus TCP n'ont ni authentification ni chiffrement : à utiliser uniquement sur un réseau isolé ou un banc d'essai.
Voir [SECURITY.md](SECURITY.md).

## Mentions

LearnIO est un projet indépendant. Il n'est affilié ni à Real Games (Factory I/O), ni à Siemens. SIMATIC, TIA Portal, PLCSIM et S7 sont des marques de Siemens AG.

## Licence

[MIT](LICENSE)
