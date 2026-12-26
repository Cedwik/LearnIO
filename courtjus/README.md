# Court-Jus

Site pour dessiner des schémas électriques. **Logé ici en attendant son propre dépôt** : il ne partage rien avec Learn I/O, sauf l'hébergement.

**Essayer :** https://cedwik.github.io/LearnIO/courtjus/ (ou le bouton « Court-Jus : schémas électriques » en bas de Learn I/O).

## Ce qu'on peut faire (0.3)

L'installation domestique belge, avec les deux documents que le RGIE demande : le **plan de position** et le **schéma unifilaire**. Ils sont dessinés d'après le texte officiel, Livre 1 (version 2026) : section 3.1.2 pour leur contenu, tableau 2.23 pour les symboles, figures 3.1 et 3.2 pour leur disposition.

- **Dessiner la maison** : des pièces, dont les murs extérieurs (épais) et les cloisons (fines) se distinguent tout seuls, des portes et des fenêtres qui s'accrochent aux murs, comme sur l'exemple de plan du RGIE (figure 3.2).
- **Y poser l'installation** : tableau, et tous les symboles du tableau 2.23 (prises, éclairage, interrupteurs et commandes, appareils, sources, boîtes, domotique, compteur et terre).
- **Repères officiels, donnés tout seuls** : une lettre par circuit ; un numéro par point lumineux, prise ou appareil, dans l'ordre du circuit ; un interrupteur porte le numéro de ce qu'il commande ; des lampes commandées ensemble partagent leur numéro (« x3 » sur l'unifilaire).
- **Obtenir le schéma unifilaire sans le dessiner** : tension et nature du courant, compteur, terre, différentiels (« 40/0.03A type A »), protection de chaque circuit (« C20 », « gG 16A »), câble avec ses conducteurs et son mode de pose, boîtes, mention « partie ancienne ».
- **Symbole hors tableau** : un code libre ou la batterie, expliqués dans une légende imprimée, comme le RGIE le permet.
- **Savoir ce qui manque** : l'onglet Imprimer liste ce que le dossier ne porte pas encore (adresse, version, mode de pose, interrupteur à relier…), et un toucher mène à l'endroit à corriger.
- **Imprimer** les deux schémas en A4 couché, avec le cartouche des figures du RGIE (document, numéro, version et date, adresse, tension, nature du courant, responsable, organisme agréé).
- Enregistrer et reprendre un schéma dans un fichier texte ; le dernier schéma reste dans le navigateur. Un schéma de la version 0.1 est repris et traduit.

Tout se passe dans le navigateur : aucun compte, aucun serveur, rien n'est envoyé.

## Limites connues

- **Court-Jus dessine les schémas, il ne vérifie pas l'installation** (sections, nombre de prises par circuit, pièces d'eau…). C'est l'organisme agréé qui contrôle, et qui a le dernier mot sur les schémas.
- Un seul tableau par schéma (pas de tableau divisionnaire).
- Les pièces sont des rectangles (une pièce en L se fait de deux rectangles accolés, dont la cloison commune reste dessinée). Une porte est un simple passage, sans sens d'ouverture.
- Les symboles ne se tournent pas sur le plan.
- Pas de schéma multifilaire, pas de liste des voies d'évacuation ni d'installations de sécurité.
- Pas encore : implantation du tableau, image du plan de la maison en fond, armoire d'usine, électronique, copie hors connexion.
- Non vérifié : un vrai téléphone, Safari et Firefox, une impression sur papier, l'avis d'un organisme agréé.

## Organisation

| Dossier / fichier | Rôle |
|---|---|
| `courtjus/core/src/doc.rs` | Le schéma : lecture et vérification des formats `courtjus 2` et `courtjus 1`, repères, contrôle du dossier, légende, exemple |
| `courtjus/core/src/sym.rs` | Le catalogue des symboles. **Fabriqué** par `courtjus/outils/symboles.py` : ne pas le modifier à la main |
| `courtjus/core/src/uni.rs` | Calcul du schéma unifilaire (7 circuits par rangée, une rangée par page imprimée) |
| `courtjus/core/src/lib.rs` | Fonctions exportées vers WebAssembly (le seul `unsafe`) |
| `courtjus/core/tests/base.rs` | Tests du cœur, dont des textes au hasard |
| `courtjus/outils/symboles.py` | Les symboles du tableau 2.23, décrits trait par trait ; écrit `sym.rs` |
| `courtjus/build.sh` | Tests, compilation, copie du cœur dans `docs/courtjus/` |
| `docs/courtjus/index.html` | La page (structure, styles, impression) |
| `docs/courtjus/app.js` | Le site : gestes, dessin en SVG, fiches. Aucune bibliothèque |
| `docs/courtjus/courtjus_core.wasm` | Le cœur compilé (ne pas modifier à la main) |
| `courtjus/DESIGN.md` | Matière, couleurs, lettres, interdits |
| `tests-site/courtjus1.py`, `tests-site/voisin1.py` | Essais de la page et du bouton depuis Learn I/O |

## Compiler et tester

```
python3 courtjus/outils/symboles.py     # seulement si un symbole change
cd courtjus
RUSTC_BOOTSTRAP=1 COURTJUS_CARGO_FLAGS="-Zbuild-std=std,panic_abort" ./build.sh
python3 ../tests-site/courtjus1.py      # serveur local sur docs/, port 8765
python3 ../tests-site/voisin1.py
```

## Format du fichier (`courtjus 2`)

Texte, une ligne par élément, cotes en centimètres (0 à 6000) :

```
courtjus 2
titre …   adresse …   responsable …   qualite …   tva …   numero …   version …   date …
tension 230 V
nature mono | tri | continu
compteur 0|1          terre 0|1
alim 3 encastre XVB Cca 3G10                 conducteurs, mode de pose, câble d'alimentation
diff 1 40 300 A 0                            numéro, ampères, mA, type (A, AC, B, F), différentiel placé avant (0 : aucun)
piece x y largeur hauteur nom
baie porte v 850 440 90                      porte|fenetre, mur h|v, milieu x y, largeur
circuit A disj C 16 1 3 encastre 0 XVB Cca 3G1,5 | Éclairage
        lettre, disj|fus, courbe (B C D) ou type (gG aM), ampères, différentiel, conducteurs, pose, partie ancienne, câble | nom
point A 1 lumiere - 240 400 texte            circuit, numéro, symbole, mention (- si aucune), x, y, texte
point A 1+2 inter_double - 430 500           une commande porte le ou les numéros de ce qu'elle commande
point - 0 compteur - 760 560                 avant le tableau : pas de circuit
tableau x y
```

Modes de pose : `encastre`, `apparent`, `conduit`, `conduit_encastre`, `souterrain`, `aerien`, `?` (à préciser).
Limites : 60 000 octets, 80 pièces, 200 portes et fenêtres, 26 circuits, 8 différentiels, 500 points. Tout fichier est relu et vérifié par le cœur ; une ligne refusée est citée avec son numéro. À la lecture, les numéros d'un circuit sont remis en ordre (1, 2, 3…), un point de numéro 0 prend le suivant.

## Règles

Celles d'`AGENTS.md` s'appliquent (cœur en Rust, sécurité d'abord, page sans `innerHTML` ni script externe, tout revérifié à la lecture). En plus :

- Le cœur n'a **aucune dépendance**.
- Un seul modèle : le plan et l'unifilaire sont deux dessins de la même description. On ne corrige jamais l'un sans l'autre.
- **Le texte officiel fait foi.** Toute règle de dessin vient du Livre 1 du RGIE et se cite (section, tableau, figure). Rien ne s'écrit « de mémoire ».
- Les symboles sont **redessinés**, jamais copiés : aucune image du RGIE ni d'un autre logiciel n'entre dans le dépôt.
- Un dessin de symbole n'est fait que de chemins et de courts textes (un test du cœur le vérifie) : le site les pose tels quels.
- Le gardien hors connexion de Learn I/O (`docs/sw.js`) laisse passer tout ce qui est sous `courtjus/`.
