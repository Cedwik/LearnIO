#!/usr/bin/env python3
"""Fabrique les modèles 3D de Learn I/O (fichiers .glb), sans aucune bibliothèque externe.

Règles communes (voir REGLES.md) : une case = 1 x 1 m, origine au centre de la case au sol,
axe Y vers le haut, sens de marche / de poussée vers +X. Dessus de la bande des convoyeurs à y = 0,60.

Usage : python3 fabrique.py            -> écrit convoyeur.glb, verin.glb et citerne.glb dans docs/modeles3d/
"""
import json, math, os, struct

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.dirname(ICI)

# ---------- Formes de base (faces plates, normales par face) ----------
def boite(x0, y0, z0, x1, y1, z1):
    p, n, idx = [], [], []
    faces = [((1, 0, 0), [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)]),
             ((-1, 0, 0), [(x0, y0, z1), (x0, y1, z1), (x0, y1, z0), (x0, y0, z0)]),
             ((0, 1, 0), [(x0, y1, z0), (x0, y1, z1), (x1, y1, z1), (x1, y1, z0)]),
             ((0, -1, 0), [(x0, y0, z1), (x0, y0, z0), (x1, y0, z0), (x1, y0, z1)]),
             ((0, 0, 1), [(x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (x0, y0, z1)]),
             ((0, 0, -1), [(x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0)])]
    for nn, q in faces:
        b = len(p); p += q; n += [nn] * 4; idx += [b, b + 1, b + 2, b, b + 2, b + 3]
    return p, n, idx

def cylindre(axe, c, r, a0, a1, seg=20):
    """Cylindre fermé d'axe 'x', 'y' ou 'z', de centre c=(c1,c2) dans le plan perpendiculaire, de a0 à a1 le long de l'axe."""
    def P(a, u, v):
        return (a, c[0] + u, c[1] + v) if axe == 'x' else (c[0] + u, a, c[1] + v) if axe == 'y' else (c[0] + u, c[1] + v, a)
    def N(u, v, along=0):
        return (along, u, v) if axe == 'x' else (u, along, v) if axe == 'y' else (u, v, along)
    p, n, idx = [], [], []
    for k in range(seg):
        t0, t1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
        tm = (t0 + t1) / 2
        u0, v0, u1, v1 = r * math.cos(t0), r * math.sin(t0), r * math.cos(t1), r * math.sin(t1)
        b = len(p)
        p += [P(a0, u0, v0), P(a1, u0, v0), P(a1, u1, v1), P(a0, u1, v1)]
        n += [N(math.cos(tm), math.sin(tm))] * 4
        idx += [b, b + 2, b + 1, b, b + 3, b + 2] if axe == 'x' else [b, b + 1, b + 2, b, b + 2, b + 3]
        for a, s in ((a0, -1), (a1, 1)):  # couvercles
            b = len(p)
            p += [P(a, 0, 0), P(a, u0, v0), P(a, u1, v1)]
            n += [N(0, 0, s)] * 3
            idx += ([b, b + 1, b + 2] if (s > 0) == (axe == 'x') else [b, b + 2, b + 1])
    return p, n, idx

def anneau(r_int, r_ext, y0, y1, seg=28):
    """Anneau creux d'axe Y (cerclage) : paroi extérieure, paroi intérieure, dessus et dessous."""
    p, n, idx = [], [], []
    for k in range(seg):
        t0, t1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
        tm = (t0 + t1) / 2
        c0, s0, c1, s1 = math.cos(t0), math.sin(t0), math.cos(t1), math.sin(t1)
        for r, sg in ((r_ext, 1), (r_int, -1)):
            b = len(p)
            p += [(r * c0, y0, r * s0), (r * c0, y1, r * s0), (r * c1, y1, r * s1), (r * c1, y0, r * s1)]
            n += [(sg * math.cos(tm), 0, sg * math.sin(tm))] * 4
            idx += [b, b + 1, b + 2, b, b + 2, b + 3]
        for y, sg in ((y1, 1), (y0, -1)):
            b = len(p)
            p += [(r_int * c0, y, r_int * s0), (r_ext * c0, y, r_ext * s0), (r_ext * c1, y, r_ext * s1), (r_int * c1, y, r_int * s1)]
            n += [(0, sg, 0)] * 4
            idx += [b, b + 1, b + 2, b, b + 2, b + 3]
    return p, n, idx

def fusion(*formes):
    P, N, I = [], [], []
    for p, n, i in formes:
        b = len(P); P += p; N += n; I += [k + b for k in i]
    return P, N, I

def orienter(forme):
    """Remet chaque triangle dans le sens de sa normale (sens direct vu de l'extérieur)."""
    p, n, idx = forme
    out = []
    for k in range(0, len(idx), 3):
        a, b, c = idx[k:k + 3]
        A, B, C = p[a], p[b], p[c]
        u = [B[j] - A[j] for j in range(3)]; v = [C[j] - A[j] for j in range(3)]
        cr = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        out += [a, b, c] if sum(cr[j] * n[a][j] for j in range(3)) >= 0 else [a, c, b]
    return p, n, out

# ---------- Écriture glTF binaire ----------
class Glb:
    def __init__(self, generateur):
        self.j = {"asset": {"version": "2.0", "generator": generateur, "copyright": "Learn I/O, licence MIT"},
                  "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [],
                  "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}]}
        self.bin = bytearray(); self.mats = {}

    def _vue(self, data, cible=None):
        while len(self.bin) % 4: self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if cible: v["target"] = cible
        self.bin += data; self.j["bufferViews"].append(v); return len(self.j["bufferViews"]) - 1

    def _acc(self, vue, ctype, n, typ, mn=None, mx=None):
        a = {"bufferView": vue, "componentType": ctype, "count": n, "type": typ}
        if mn is not None: a["min"], a["max"] = mn, mx
        self.j["accessors"].append(a); return len(self.j["accessors"]) - 1

    def matiere(self, nom, rgb, metal=0.1, rugosite=0.7, alpha=1.0, emission=None):
        if nom in self.mats: return self.mats[nom]
        m = {"name": nom, "pbrMetallicRoughness": {"baseColorFactor": [*rgb, alpha], "metallicFactor": metal, "roughnessFactor": rugosite}}
        if alpha < 1: m["alphaMode"] = "BLEND"; m["doubleSided"] = True
        if emission: m["emissiveFactor"] = emission
        self.j["materials"].append(m); self.mats[nom] = len(self.j["materials"]) - 1; return self.mats[nom]

    def maillage(self, nom, forme, mat):
        p, n, idx = orienter(forme)
        pos = b"".join(struct.pack("<3f", *v) for v in p)
        nor = b"".join(struct.pack("<3f", *v) for v in n)
        ind = b"".join(struct.pack("<H", i) for i in idx)
        mn = [min(v[k] for v in p) for k in range(3)]; mx = [max(v[k] for v in p) for k in range(3)]
        ap = self._acc(self._vue(pos, 34962), 5126, len(p), "VEC3", mn, mx)
        an = self._acc(self._vue(nor, 34962), 5126, len(n), "VEC3")
        ai = self._acc(self._vue(ind, 34963), 5123, len(idx), "SCALAR")
        self.j["meshes"].append({"name": nom, "primitives": [{"attributes": {"POSITION": ap, "NORMAL": an}, "indices": ai, "material": mat}]})
        return len(self.j["meshes"]) - 1

    def noeud(self, nom, maillage=None, translation=None, enfants=None, extras=None, racine=True):
        nd = {"name": nom}
        if maillage is not None: nd["mesh"] = maillage
        if translation: nd["translation"] = list(translation)
        if enfants: nd["children"] = enfants
        if extras: nd["extras"] = extras
        self.j["nodes"].append(nd); k = len(self.j["nodes"]) - 1
        if racine: self.j["scenes"][0]["nodes"].append(k)
        return k

    def animation(self, nom, pistes):
        """pistes : liste de (noeud, 'translation'|'scale', temps, valeurs[(x,y,z)])"""
        anim = {"name": nom, "samplers": [], "channels": []}
        for nd, chemin, t, vals in pistes:
            at = self._acc(self._vue(b"".join(struct.pack("<f", x) for x in t)), 5126, len(t), "SCALAR", [min(t)], [max(t)])
            av = self._acc(self._vue(b"".join(struct.pack("<3f", *v) for v in vals)), 5126, len(vals), "VEC3")
            anim["samplers"].append({"input": at, "output": av, "interpolation": "LINEAR"})
            anim["channels"].append({"sampler": len(anim["samplers"]) - 1, "target": {"node": nd, "path": chemin}})
        self.j.setdefault("animations", []).append(anim)

    def ecrire(self, chemin, extras):
        self.j["extras"] = extras
        while len(self.bin) % 4: self.bin.append(0)
        self.j["buffers"][0]["byteLength"] = len(self.bin)
        js = json.dumps(self.j, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        while len(js) % 4: js += b" "
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        with open(chemin, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, total))
            f.write(struct.pack("<I4s", len(js), b"JSON")); f.write(js)
            f.write(struct.pack("<I4s", len(self.bin), b"BIN\x00")); f.write(self.bin)

# Couleurs communes (proches de celles du simulateur)
GRIS_BLEU = (0.12, 0.25, 0.38); ACIER = (0.62, 0.68, 0.72); CHROME = (0.82, 0.85, 0.88)
AMBRE = (0.95, 0.71, 0.23); ANTHRACITE = (0.25, 0.29, 0.33); VERT = (0.30, 0.80, 0.50)

# ---------- Convoyeur ----------
# Cotes validées le 19/12/2026 (même pièce que le convoyeur-v2 fait avec Mistral) : une case, marche vers +X,
# dessus de la bande à y = 0,60, passage des caisses de z = -0,30 à 0,30, rien d'autre au-dessus de y = 0,56 dans le passage.
def convoyeur():
    g = Glb("Learn I/O fabrique.py (convoyeur)")
    m_bande = g.matiere("Bande", (0.055, 0.065, 0.075), 0.0, 0.9); m_chassis = g.matiere("Châssis", GRIS_BLEU, 0.4, 0.5)
    m_pieds = g.matiere("Pieds", ANTHRACITE); m_roul = g.matiere("Rouleaux", ACIER, 0.7, 0.3)
    m_mot = g.matiere("Moteur", (0.75, 0.20, 0.08), 0.3, 0.5)
    pieds = fusion(*[boite(x - 0.03, 0.0, z - 0.03, x + 0.03, 0.45, z + 0.03) for x in (-0.44, 0.44) for z in (-0.28, 0.28)],
                   *[boite(x - 0.06, 0.0, z - 0.05, x + 0.06, 0.02, z + 0.05) for x in (-0.44, 0.44) for z in (-0.28, 0.28)])
    g.noeud("Pieds", g.maillage("Pieds", pieds, m_pieds))
    g.noeud("Châssis", g.maillage("Châssis", boite(-0.50, 0.45, -0.33, 0.50, 0.56, 0.33), m_chassis))
    rouleaux = fusion(*[cylindre('z', (x, 0.56), 0.04, -0.30, 0.30, seg=16) for x in (-0.46, 0.46)])
    g.noeud("Rouleaux", g.maillage("Rouleaux", rouleaux, m_roul))
    g.noeud("Bande transporteuse", g.maillage("Bande transporteuse", boite(-0.45, 0.56, -0.30, 0.45, 0.60, 0.30), m_bande),
            extras={"learnio": {"dessus": 0.60, "passage_z": [-0.30, 0.30]}})
    g.noeud("Moteur", g.maillage("Moteur", boite(0.20, 0.40, 0.33, 0.45, 0.55, 0.48), m_mot))
    g.ecrire(os.path.join(SORTIE, "convoyeur.glb"), {"learnio": {
        "piece": "conv", "case": "1 x 1 m, marche vers +X", "dessus_bande": 0.60, "passage_z": "-0,30 à 0,30"}})

# ---------- Vérin ----------
# Posé à côté d'un convoyeur, il pousse vers +X. La caisse est sur la bande (dessus à y = 0,60).
COURSE = 1.15            # course de la tige, comme dans le simulateur (ROD_STROKE)
AXE_Y, AXE_Z = 0.74, 0.0  # hauteur de l'axe : la plaque touche les petites caisses comme les grandes

def verin():
    g = Glb("Learn I/O fabrique.py (vérin)")
    m_corps = g.matiere("Corps", ACIER, 0.6, 0.35); m_sup = g.matiere("Support", ANTHRACITE)
    m_chrome = g.matiere("Tige", CHROME, 0.9, 0.2); m_plaque = g.matiere("Plaque", AMBRE)
    m_capt = g.matiere("Fin de course", VERT, 0.1, 0.5, emission=(0.0, 0.0, 0.0))
    # Support et corps (fixes)
    support = fusion(boite(-0.40, 0.00, -0.18, 0.10, 0.04, 0.18),   # semelle
                     boite(-0.36, 0.04, -0.08, 0.06, AXE_Y - 0.09, 0.08),  # colonne
                     boite(-0.40, AXE_Y - 0.11, -0.10, 0.10, AXE_Y - 0.09, 0.10))  # platine
    corps = fusion(cylindre('x', (AXE_Y, AXE_Z), 0.09, -0.45, 0.20),
                   boite(-0.47, AXE_Y - 0.10, -0.10, -0.43, AXE_Y + 0.10, 0.10),   # fond
                   boite(0.17, AXE_Y - 0.10, -0.10, 0.21, AXE_Y + 0.10, 0.10))     # nez
    k_sup = g.noeud("Support", g.maillage("Support", support, m_sup))
    k_corps = g.noeud("Corps", g.maillage("Corps", corps, m_corps))
    # Deux étages télescopiques : l'étage 1 sort de la moitié de la course, la tige de toute la course.
    et1 = cylindre('x', (AXE_Y, AXE_Z), 0.06, -0.40, 0.25)
    k_et1 = g.noeud("Etage 1", g.maillage("Etage 1", et1, m_chrome), extras={"learnio": {"mouvement": "translation X", "course": COURSE / 2}})
    k_tige_m = g.maillage("Tige", cylindre('x', (AXE_Y, AXE_Z), 0.035, -0.35, 0.40), m_chrome)
    k_plaque_m = g.maillage("Plaque", boite(0.40, 0.63, -0.17, 0.45, 0.85, 0.17), m_plaque)
    k_plaque = g.noeud("Plaque", k_plaque_m, racine=False)
    k_tige = g.noeud("Tige", k_tige_m, enfants=[k_plaque], extras={"learnio": {"mouvement": "translation X", "course": COURSE}})
    # Fins de course : deux petits capteurs sur le dessus du corps (s'allument en vert quand ils détectent)
    k_r = g.noeud("Fin de course rentré", g.maillage("Fin de course rentré", boite(-0.38, AXE_Y + 0.09, -0.03, -0.30, AXE_Y + 0.14, 0.03), m_capt),
                  extras={"learnio": {"signal": "_RENTRE"}})
    k_s = g.noeud("Fin de course sorti", g.maillage("Fin de course sorti", boite(0.06, AXE_Y + 0.09, -0.03, 0.14, AXE_Y + 0.14, 0.03), m_capt),
                  extras={"learnio": {"signal": "_SORTI"}})
    # Animation de démonstration : sortie en 1 s, pause, rentrée en 1 s
    t = [0.0, 1.0, 1.5, 2.5, 3.0]
    g.animation("Sortie et rentrée", [
        (k_et1, "translation", t, [(0, 0, 0), (COURSE / 2, 0, 0), (COURSE / 2, 0, 0), (0, 0, 0), (0, 0, 0)]),
        (k_tige, "translation", t, [(0, 0, 0), (COURSE, 0, 0), (COURSE, 0, 0), (0, 0, 0), (0, 0, 0)])])
    g.ecrire(os.path.join(SORTIE, "verin.glb"), {"learnio": {
        "piece": "push", "case": "1 x 1 m, pousse vers +X", "course": COURSE,
        "animation": "Etage 1 : translation X de 0 à course/2 ; Tige (avec la Plaque) : translation X de 0 à course",
        "plaque": "x 0,40 à 0,45 tige rentrée, y 0,63 à 0,85"}})

# ---------- Citerne ----------
FOND_Y, HAUT_Y, R_CUVE = 0.40, 1.70, 0.38
LIQ_Y0, LIQ_H, R_LIQ = 0.42, 1.24, 0.365  # le liquide plein va de 0,42 à 1,66

def citerne():
    g = Glb("Learn I/O fabrique.py (citerne)")
    m_paroi = g.matiere("Paroi", (0.70, 0.80, 0.88), 0.3, 0.2, alpha=0.30)
    m_cercle = g.matiere("Cerclage", ACIER, 0.7, 0.3); m_pieds = g.matiere("Pieds", ANTHRACITE)
    m_liq = g.matiere("Liquide", (0.18, 0.52, 0.92), 0.0, 0.15, alpha=0.85)
    m_tuyau = g.matiere("Tuyauterie", (0.55, 0.58, 0.62), 0.6, 0.4)
    m_vanne = g.matiere("Vanne", AMBRE, 0.2, 0.5); m_capt = g.matiere("Capteur", VERT, 0.1, 0.5)
    m_radar = g.matiere("Capteur de niveau", GRIS_BLEU, 0.3, 0.5)
    # Pieds et ceintures
    pieds = fusion(*[boite(x - 0.04, 0.0, z - 0.04, x + 0.04, FOND_Y + 0.05, z + 0.04) for x in (-0.30, 0.30) for z in (-0.30, 0.30)],
                   *[boite(x - 0.07, 0.0, z - 0.07, x + 0.07, 0.03, z + 0.07) for x in (-0.30, 0.30) for z in (-0.30, 0.30)])
    cercles = fusion(anneau(R_CUVE - 0.004, R_CUVE + 0.014, FOND_Y - 0.02, FOND_Y + 0.04),
                     anneau(R_CUVE - 0.004, R_CUVE + 0.014, HAUT_Y - 0.04, HAUT_Y + 0.02),
                     anneau(R_CUVE - 0.004, R_CUVE + 0.010, 1.02, 1.06))
    paroi = cylindre('y', (0, 0), R_CUVE, FOND_Y, HAUT_Y, seg=28)
    g.noeud("Pieds", g.maillage("Pieds", pieds, m_pieds))
    g.noeud("Cerclage", g.maillage("Cerclage", cercles, m_cercle))
    # Liquide : origine au fond ; échelle Y de 0 (vide) à 1 (plein) = niveau
    liq = cylindre('y', (0, 0), R_LIQ, 0.0, LIQ_H, seg=28)
    k_liq = g.noeud("Liquide", g.maillage("Liquide", liq, m_liq), translation=(0, LIQ_Y0, 0),
                    extras={"learnio": {"mouvement": "échelle Y = niveau (0 vide, 1 plein)", "hauteur_pleine": LIQ_H}})
    g.noeud("Paroi", g.maillage("Paroi", paroi, m_paroi))  # après le liquide : transparente
    # Remplissage : arrivée par le haut, depuis le bord -X de la case
    tuy_in = fusion(cylindre('y', (-0.18, 0), 0.035, HAUT_Y - 0.02, 1.95),
                    cylindre('x', (1.95, 0), 0.035, -0.50, -0.18),
                    boite(-0.215, 1.915, -0.035, -0.145, 1.985, 0.035))
    g.noeud("Tuyau remplissage", g.maillage("Tuyau remplissage", tuy_in, m_tuyau))
    vanne_in = fusion(boite(-0.42, 1.89, -0.06, -0.30, 2.01, 0.06), cylindre('y', (-0.36, 0), 0.012, 2.01, 2.07),
                      boite(-0.42, 2.07, -0.012, -0.30, 2.09, 0.012))
    g.noeud("Vanne remplissage", g.maillage("Vanne remplissage", vanne_in, m_vanne), extras={"learnio": {"signal": "vanne d'entrée"}})
    # Vidange : sortie sous le fond, vers le bord +X de la case
    tuy_out = fusion(cylindre('y', (0, 0), 0.035, 0.20, FOND_Y + 0.01), cylindre('x', (0.20, 0), 0.035, -0.035, 0.50),
                     boite(-0.035, 0.165, -0.035, 0.035, 0.235, 0.035))
    g.noeud("Tuyau vidange", g.maillage("Tuyau vidange", tuy_out, m_tuyau))
    vanne_out = fusion(boite(0.20, 0.14, -0.06, 0.32, 0.26, 0.06), cylindre('y', (0.26, 0), 0.012, 0.26, 0.32),
                       boite(0.20, 0.32, -0.012, 0.32, 0.34, 0.012))
    g.noeud("Vanne vidange", g.maillage("Vanne vidange", vanne_out, m_vanne), extras={"learnio": {"signal": "vanne de sortie"}})
    # Capteurs : niveau haut et niveau bas (tout ou rien) sur la paroi, côté +Z ; niveau continu (radar) sur le dessus
    for nom, y in (("Capteur niveau haut", 1.50), ("Capteur niveau bas", 0.60)):
        capt = fusion(boite(-0.04, y - 0.04, R_CUVE - 0.005, 0.04, y + 0.04, R_CUVE + 0.05),
                      cylindre('y', (0, R_CUVE + 0.03), 0.015, y + 0.04, y + 0.09))
        g.noeud(nom, g.maillage(nom, capt, m_capt), extras={"learnio": {"signal": "tout ou rien", "hauteur": y}})
    radar = fusion(cylindre('y', (0.16, 0.10), 0.05, HAUT_Y, HAUT_Y + 0.05), cylindre('y', (0.16, 0.10), 0.035, HAUT_Y + 0.05, HAUT_Y + 0.16))
    g.noeud("Capteur de niveau", g.maillage("Capteur de niveau", radar, m_radar), extras={"learnio": {"signal": "analogique, 0 à 27648"}})
    # Animation de démonstration : remplissage en 4 s, vidange en 4 s
    g.animation("Remplissage et vidange", [(k_liq, "scale", [0.0, 4.0, 5.0, 9.0, 10.0],
                                            [(1, 0.001, 1), (1, 1, 1), (1, 1, 1), (1, 0.001, 1), (1, 0.001, 1)])])
    g.ecrire(os.path.join(SORTIE, "citerne.glb"), {"learnio": {
        "piece": "tank", "case": "1 x 1 m, hauteur 2,10 m",
        "niveau": "noeud Liquide : échelle Y de 0 (vide) à 1 (plein), fond du liquide à y = 0,42, plein à y = 1,66",
        "remplissage": "arrivée par le haut, côté -X", "vidange": "sortie sous le fond, côté +X",
        "capteurs": "niveau haut à y = 1,50, niveau bas à y = 0,60, niveau continu sur le dessus"}})

if __name__ == "__main__":
    convoyeur(); verin(); citerne()
    print("convoyeur.glb, verin.glb et citerne.glb écrits dans", SORTIE)
