#!/usr/bin/env bash
# Monte une copie du site pour les essais au doigt : la même page, plus un crochet de lecture (window.__D) ajouté à la
# copie seulement, pour lire l'état interne (caméra, mode, outil, sélection, GRAFCET, atelier) sans rien changer au site.
# Usage : tests-site/doigt/monter.sh   (sert la copie sur http://127.0.0.1:8771/ jusqu'à ce qu'on l'arrête)
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"; RACINE="$(cd "$ICI/../.." && pwd)"; OUT=/tmp/learnio-doigt
rm -rf "$OUT" && mkdir -p "$OUT" && cp -r "$RACINE/docs" "$OUT/site" && cp "$ICI"/sonde.js "$OUT/site/"
python3 - "$OUT/site" <<'PY'
import sys
d=sys.argv[1]
p=d+'/app.js'; s=open(p,encoding='utf-8').read(); i=s.rstrip().rfind("})();")
hook="""
  window.__D = {
    cam: () => JSON.stringify(cam), mode: () => mode, tool: () => tool, sel: () => sel, run: () => !!wantRun,
    scene: () => JSON.stringify(scene), graf: () => JSON.stringify(graf), src: () => document.getElementById('src').value,
    at: () => JSON.stringify({ open: atOpen, view: atView, cur: atCur, sel: atSel, pick: atPick && atPick.idx }),
    proj: () => { try { return atOpen ? atBuild(atProj) : ''; } catch (e) { return 'err'; } },
    st: () => { try { const s = state(); return [s[0], s[1], s[3], s[4]].join(','); } catch (e) { return ''; } },
  };
"""
open(p,'w',encoding='utf-8').write(s[:i]+hook+s[i:])
h=d+'/index.html'; s=open(h,encoding='utf-8').read()
tag='<script src="sonde.js"></script>'
assert '</body>' in s; open(h,'w',encoding='utf-8').write(s.replace('</body>', tag+'</body>'))
# pas de service worker dans la copie : chaque essai lit les fichiers tels qu'ils sont
open(d+'/sw.js','w').write("self.addEventListener('install',()=>self.skipWaiting());\n")
PY
echo "copie montée dans $OUT/site"
