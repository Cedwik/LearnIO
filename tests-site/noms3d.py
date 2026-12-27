#!/usr/bin/env python3
"""Les noms que la vue 3D cherche dans les modèles existent bien, et elle les cherche de la bonne façon.

Le chargeur de modèles remplace les espaces d'un nom par des tirets bas : une recherche directe de
« Vanne remplissage » ne trouve rien, sans aucune erreur (les vannes de la citerne ne s'allumaient jamais, jusqu'à la 0.35).
Cet essai lit docs/vue3d.js et les .glb servis par le serveur local ; il n'ouvre pas de navigateur.

Usage : python3 noms3d.py   (serveur local sur le port 8765, comme les autres essais)
"""
import json, re, struct, sys, urllib.request

BASE = "http://127.0.0.1:8765/"
fails = []


def ok(c, m):
    print(("ok " if c else "ÉCHEC ") + m)
    if not c: fails.append(m)


def lire(chemin):
    with urllib.request.urlopen(BASE + chemin, timeout=20) as r: return r.read()


js = lire("vue3d.js").decode("utf-8")

# 1. Toute recherche par nom passe par nameOf() (ou node(), qui l'appelle)
directes = [m.group(0) for m in re.finditer(r"getObjectByName\((?!nameOf\()[^)]*\)", js)]
ok(not directes, "aucune recherche de noeud sans nameOf() %s" % directes[:3])

# 2. Les modèles déclarés existent, se lisent, et leurs noeuds sont connus
bloc = re.search(r"const MODELES = \{(.*?)\};", js, re.S)
modeles = dict(re.findall(r"(\w+): '([\w-]+)'", bloc.group(1))) if bloc else {}
ok(len(modeles) >= 22, "liste des modèles lue (%d)" % len(modeles))
noeuds = {}
for cle, fichier in modeles.items():
    try:
        d = lire("modeles3d/" + fichier + ".glb")
        assert d[:4] == b"glTF" and len(d) < 2_000_000
        n = struct.unpack("<I", d[12:16])[0]
        noeuds[cle] = {nd.get("name", "") for nd in json.loads(d[20:20 + n]).get("nodes", [])}
    except Exception as e:
        ok(False, "modèle %s illisible : %s" % (fichier, e)); noeuds[cle] = set()
# Les styles de convoyeur : chaque modèle tient le même contrat (noms lus par la vue 3D et par le catalogue)
bloc = re.search(r"const STYLES = \{(.*?)\n\};", js, re.S)
styles = re.findall(r"(\w+): \{ f: '([\w-]+)'", bloc.group(1)) if bloc else []
ok(len(styles) == 4 and styles[0] == ("tole", "convoyeur"), "styles de convoyeur lus %s" % [k for k, _ in styles])
for cle, fichier in styles:
    try:
        d = lire("modeles3d/" + fichier + ".glb"); n = struct.unpack("<I", d[12:16])[0]
        noms = {nd.get("name", "") for nd in json.loads(d[20:20 + n]).get("nodes", [])}
    except Exception as e:
        ok(False, "style %s illisible : %s" % (cle, e)); noms = set()
    manque = [x for x in ("Châssis", "Pieds", "Moteur", "Bouts", "Paliers", "Rouleaux", "Bande transporteuse") if x not in noms]
    ok(not manque, "style %s : tous les éléments attendus %s" % (cle, manque))
    noeuds["style " + cle] = noms
tous = set().union(*noeuds.values()) if noeuds else set()
ok(len(tous) > 80, "noeuds nommés dans les modèles (%d)" % len(tous))

# 3. Chaque nom cherché par la vue 3D existe dans un modèle
cherches = set(re.findall(r"\b(?:node|own|vm)\(\s*\w+\s*,\s*'([^']+)'\s*\)", js)) | set(re.findall(r"\bvm\('([^']+)'\)", js)) \
    | set(re.findall(r"nameOf\('([^']+)'\)", js))
for liste in re.findall(r"\[((?:'[^']+'\s*,\s*)+'[^']+')\]\.map\(\(n\) => \{ const m = own\(", js): cherches |= set(re.findall(r"'([^']+)'", liste))
ok(len(cherches) >= 20, "noms cherchés relevés (%d)" % len(cherches))
for nom in sorted(cherches): ok(nom in tous, "« %s » existe dans un modèle" % nom)

# 4. Chaque matière remplacée (restyle) vise un noeud du bon modèle
for cle, corps in re.findall(r"restyle\(models\.(\w+),\s*\{([^}]*)\}", js):
    for nom in re.findall(r"'([^']+)'\s*:", corps): ok(nom in noeuds.get(cle, set()), "restyle %s : « %s » existe" % (cle, nom))

# 5. Les éléments cachés des vignettes du catalogue existent aussi
cata = re.search(r"const CATA = \{(.*?)\};", js, re.S)
if cata:
    for cle, liste in re.findall(r"\['(\w+)',\s*\[([^\]]*)\]\]", cata.group(1)):
        for nom in re.findall(r"'([^']+)'", liste): ok(nom in noeuds.get(cle, set()), "catalogue %s : « %s » existe" % (cle, nom))

print("TOUT PASSE" if not fails else "ÉCHECS :\n  " + "\n  ".join(fails))
sys.exit(1 if fails else 0)
