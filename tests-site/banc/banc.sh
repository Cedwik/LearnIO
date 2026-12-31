#!/bin/bash
# Banc d'essai des systèmes de programmation de Learn I/O : le dessin, le texte produit et l'exécution disent-ils la même chose ?
#
# Pour chaque programme tiré au hasard, trois lectures indépendantes sont comparées :
#   - le dessin LAD et le dessin FBD, relus fil par fil sur le SVG (sans regarder le modèle) ;
#   - le texte SCL produit par le schéma, exécuté par le cœur ;
#   - un évaluateur de référence (règle du courant : un NOT inverse le courant qui lui arrive).
# S'y ajoutent : le changement direct d'une porte du logigramme (& / >=1 / X), dont le résultat doit avoir la table de
# vérité voulue, la conversion SCL vers LAD comparée à l'original (au hasard, et sur les modèles livrés),
# l'onglet Ladder (schéma calculé par le cœur), le GRAFCET contre un simulateur de référence, et un essai
# de sensibilité (le banc doit voir un défaut mis exprès).
#
# Le banc travaille sur une COPIE de docs/ (dans /tmp/learnio-banc), où il ajoute un accès aux fonctions
# internes du site et ses propres scripts. Rien de cela n'est publié. Il lui faut Python, Playwright et Chrome.
#
# Usage : tests-site/banc/banc.sh [nombre de programmes au hasard, 150 par défaut]
set -e
N=${1:-150}
ICI=$(cd "$(dirname "$0")" && pwd); RACINE=$(cd "$ICI/../.." && pwd); OUT=/tmp/learnio-banc
rm -rf "$OUT" && mkdir -p "$OUT" && cp -r "$RACINE/docs" "$OUT/site" && cp "$ICI"/audit*.js "$OUT/site/"
python3 - "$OUT/site" <<'PY'
import sys
d=sys.argv[1]
p=d+'/app.js'; s=open(p,encoding='utf-8').read(); i=s.rstrip().rfind("})();")
hook="""
  window.__L = {
    X, send, out, state, ST, src,
    io: () => IO, setScene, compile, pause: (v) => { paused = v; }, loaded: () => loadedSrc,
    atParse, atBuild, atSclToNets, atCleanNets, atNetSvg, atLive, atExprOf, atNetScl, atAddrs,
    proj: (p) => { if (p !== undefined) atProj = p; return atProj; },
    sel: (v) => { atSel = v; }, cur: (k) => { atCur = k; },
    grafSet: (g) => { graf = cleanGraf(g); return graf; }, grafToScl, drawGraf, grafGet: () => graf, grafLive,
    watchValues, renderLadder, setMode, atRenameNets, renameInProgram, atFcEdges, atOver, AT_MAX,
    atFnode, atGateTry, atGateFind, atHasX,
    tiaPut, tiaClean, tiaBuild, tiaR: (r) => { tiaR = r; },
  };
"""
open(p,'w',encoding='utf-8').write(s[:i]+hook+s[i:])
p=d+'/index.html'; h=open(p,encoding='utf-8').read()
h=h.replace('</body>','<script src="audit.js"></script>\n<script src="audit-nets.js"></script>\n<script src="audit-scl.js"></script>\n<script src="audit-lad.js"></script>\n<script src="audit-graf.js"></script>\n</body>')
open(p,'w',encoding='utf-8').write(h)
PY
node --check "$OUT/site/app.js"
# « exec » : le numéro noté est bien celui du serveur, pour l'arrêter à la fin (sinon il resterait et prendrait le port)
(cd "$OUT/site" && exec python3 -m http.server 8770 --bind 127.0.0.1 >/dev/null 2>&1) &
SRV=$!; trap 'kill $SRV 2>/dev/null || true' EXIT; sleep 1
if ! kill -0 $SRV 2>/dev/null; then echo "Le port 8770 est déjà pris : arrêtez l'ancien serveur du banc, puis relancez."; exit 2; fi
cd "$ICI"; ECHECS=0
essai() { echo; echo "=== $1"; shift; if ! python3 "$@"; then ECHECS=$((ECHECS+1)); echo ">>> ÉCHEC"; fi; }
essai "Le banc voit-il un défaut mis exprès ?" sensibilite.py
essai "Réseaux LAD / FBD, avec rebouclages" reseaux.py "$N" sem
essai "Réseaux LAD / FBD, affichage en direct" reseaux.py "$N" disp
essai "Logigramme avec portes X, avec rebouclages" reseaux.py "$N" semx
essai "Logigramme avec portes X, affichage en direct" reseaux.py "$N" dispx
essai "Changement de porte (& / >=1 / X)" portes.py "$N"
essai "Conversion SCL vers LAD : cas précis" cas.py
essai "Conversion SCL vers LAD : programmes au hasard" conversions.py "$N" 3
essai "Conversion SCL vers LOG, avec XOR : programmes au hasard" conversions.py "$N" 3 FBD
essai "Conversion SCL vers LAD : modèles livrés" modeles.py
essai "Onglet Ladder (schéma calculé par le cœur)" ladder.py "$N"
essai "GRAFCET" grafcet.py "$N"
essai "Ouverture de programmes TIA (XML et SIMATIC SD) : même sens que dans TIA" tia.py "$N"
echo; echo "Banc terminé : $ECHECS série(s) en échec."
exit $ECHECS
