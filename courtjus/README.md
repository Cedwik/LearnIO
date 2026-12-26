# Court-Jus

Site pour dessiner des schémas électriques. **Logé ici en attendant son propre dépôt** : il ne partage rien avec Learn I/O, sauf l'hébergement.

**Essayer :** https://cedwik.github.io/LearnIO/courtjus/ (ou le bouton « Court-Jus : schémas électriques » en bas de Learn I/O).

## Ce qu'on peut faire (0.1)

Première étape : l'installation domestique belge, avec les deux documents demandés par le RGIE (Livre 1, sous-sections 3.1.2.1 a et 3.1.2.2).

- **Dessiner le plan** de la maison : pièces, prises, points lumineux, interrupteurs, appareils fixes, tableau.
- **Ranger chaque point dans un circuit** : une lettre par circuit, un numéro par point, attribués tout seuls.
- **Obtenir le schéma unifilaire sans le dessiner** : il est calculé à partir du plan, avec les mêmes repères.
- **Imprimer** le schéma de position et le schéma unifilaire en A4 paysage, chacun avec son cartouche (adresse, responsable, date, signature).
- Enregistrer et reprendre un schéma dans un fichier texte ; le dernier schéma reste dans le navigateur.

Tout se passe dans le navigateur : aucun compte, aucun serveur, rien n'est envoyé.

## Limites connues

- **Les symboles sont simplifiés.** La liste officielle du SPF Économie n'a pas encore été reprise : à faire avant de présenter un schéma à un organisme de contrôle.
- Le site ne vérifie pas la conformité de l'installation (sections, nombre de prises par circuit, pièces d'eau…). Il dessine ce qu'on lui décrit.
- Pas encore : implantation du tableau, boîtes de dérivation, image du plan de la maison en fond, armoire d'usine, électronique.
- Pas de copie hors connexion pour l'instant.

## Organisation

| Dossier / fichier | Rôle |
|---|---|
| `courtjus/core/src/doc.rs` | Le schéma : lecture et vérification du format `courtjus 1`, repères, texte canonique, exemple |
| `courtjus/core/src/uni.rs` | Calcul du schéma unifilaire (8 circuits par bande, une bande par page imprimée) |
| `courtjus/core/src/lib.rs` | Fonctions exportées vers WebAssembly (le seul `unsafe`) |
| `courtjus/core/tests/base.rs` | Tests du cœur, dont des textes au hasard |
| `courtjus/build.sh` | Tests, compilation, copie du cœur dans `docs/courtjus/` |
| `docs/courtjus/index.html` | La page (structure, styles, impression) |
| `docs/courtjus/app.js` | Le site : gestes, dessin en SVG, fiches. Aucune bibliothèque |
| `docs/courtjus/courtjus_core.wasm` | Le cœur compilé (ne pas modifier à la main) |
| `courtjus/DESIGN.md` | Matière, couleurs, lettres, interdits |
| `tests-site/courtjus1.py`, `tests-site/voisin1.py` | Essais de la page et du bouton depuis Learn I/O |

## Compiler et tester

```
cd courtjus
RUSTC_BOOTSTRAP=1 COURTJUS_CARGO_FLAGS="-Zbuild-std=std,panic_abort" ./build.sh
python3 ../tests-site/courtjus1.py      # serveur local sur docs/, port 8765
python3 ../tests-site/voisin1.py
```

## Format du fichier (`courtjus 1`)

Texte, une ligne par élément, dimensions en centimètres (0 à 6000) :

```
courtjus 1
titre Maison d'exemple
adresse …            responsable …            date …
arrivee 230 V monophasé
general 300 40                         différentiel général : mA, A
piece x y largeur hauteur nom
circuit A 16 300 XVB 3G2,5 | Prises séjour     lettre, calibre, 300 ou 30 mA, câble | nom
point A prise x y texte                 genres : prise, lumiere, inter, appareil
tableau x y
```

Limites : 60 000 octets, 80 pièces, 26 circuits, 500 points. Tout fichier est relu et vérifié par le cœur avant d'être affiché ; une ligne refusée est citée avec son numéro.

## Règles

Celles d'`AGENTS.md` s'appliquent (cœur en Rust, sécurité d'abord, page sans `innerHTML` ni script externe, tout revérifié à la lecture). En plus :

- Le cœur n'a **aucune dépendance**.
- Un seul modèle : le plan et l'unifilaire sont deux dessins de la même description. On ne corrige jamais l'un sans l'autre.
- Le gardien hors connexion de Learn I/O (`docs/sw.js`) laisse passer tout ce qui est sous `courtjus/`.
