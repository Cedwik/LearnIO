# LearnIO

Simulateur d'usine **libre** pour apprendre la programmation d'automates, avec son **propre automate simulé** : aucun matériel, aucune licence, tout dans le navigateur.

**Essayer :** https://cedwik.github.io/LearnIO/

## Ce qu'on peut faire

- Regarder une petite usine tourner : des caisses avancent sur un convoyeur, un vérin les pousse dans un bac.
- Appuyer sur MARCHE et ARRÊT, comme sur un vrai pupitre.
- Lire et **modifier le programme** de l'automate (langage proche du SCL de Siemens), puis le recharger.
- Mettre l'automate en RUN ou en STOP, suivre les entrées/sorties en direct et les **forcer** à 0 ou à 1.

Détails, choix et feuille de route : [docs/cadrage.md](docs/cadrage.md).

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

LearnIO est un projet indépendant. Il n'est affilié ni à Real Games (Factory I/O), ni à Siemens. SIMATIC, TIA Portal, PLCSIM et S7 sont des marques de Siemens AG.

## Licence

[MIT](LICENSE)
