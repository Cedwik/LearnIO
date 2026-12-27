#!/usr/bin/env python3
"""Fabrique les autres pièces de Learn I/O (fichiers .glb), avec les outils de fabrique.py.

Mêmes règles que fabrique.py : une pièce de 1 x 1 m, origine au centre de la pièce au sol, axe Y vers le haut,
la pièce regarde vers +X. Dessus de la bande à y = 0,60 ; rien au-dessus de y = 0,56 dans le passage des caisses
(z de -0,30 à 0,30) sauf ce qui doit y être (bande, plateau, butée levée, bras d'aiguillage).
Les noeuds qui bougent ou s'allument portent un nom fixe, lu par docs/vue3d.js.

Usage : python3 pieces.py   -> écrit les .glb dans docs/modeles3d/
"""
import math, os
from fabrique import Glb, boite, cylindre, anneau, fusion, SORTIE, GRIS_BLEU, ACIER, CHROME, AMBRE, ANTHRACITE, VERT

def srgb(h):
    """Couleur donnée comme à l'écran (#rrggbb), convertie en valeurs linéaires pour glTF."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(round(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4, 4) for v in c)

JAUNE = srgb("#f2c200"); NOIR = srgb("#16181b"); ROUGE = srgb("#d64541"); BLANC = srgb("#eef0f2")
GRIS = srgb("#8f99a4"); GRIS_CLAIR = srgb("#c3cad4"); BOIS = srgb("#c49a62"); CARTON = srgb("#b98a55")
BLEU = srgb("#3f7fc4"); ORANGE = srgb("#ff7a1a"); CAOUTCHOUC = srgb("#1c1d1f"); VITRE = srgb("#a9c6d8")
BELT = 0.60

def tronc(cx, cz, r0, r1, y0, y1, seg=28):
    """Tronc de cône d'axe Y (r0 en bas, r1 en haut), fermé."""
    p, n, idx = [], [], []
    pente = (r0 - r1) / max(1e-6, (y1 - y0))
    for k in range(seg):
        t0, t1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg; tm = (t0 + t1) / 2
        c0, s0, c1, s1 = math.cos(t0), math.sin(t0), math.cos(t1), math.sin(t1)
        b = len(p)
        p += [(cx + r0 * c0, y0, cz + r0 * s0), (cx + r1 * c0, y1, cz + r1 * s0), (cx + r1 * c1, y1, cz + r1 * s1), (cx + r0 * c1, y0, cz + r0 * s1)]
        l = math.sqrt(1 + pente * pente); n += [(math.cos(tm) / l, pente / l, math.sin(tm) / l)] * 4
        idx += [b, b + 1, b + 2, b, b + 2, b + 3]
        for y, r, s in ((y0, r0, -1), (y1, r1, 1)):
            if r <= 0: continue
            b = len(p); p += [(cx, y, cz), (cx + r * c0, y, cz + r * s0), (cx + r * c1, y, cz + r * s1)]
            n += [(0, s, 0)] * 3; idx += [b, b + 1, b + 2]
    return p, n, idx

def vis(x, y, z, axe='y', r=0.008, h=0.006):
    """Tête de vis (petit cylindre) posée sur une face."""
    return cylindre(axe, (x, z) if axe == 'y' else (y, z) if axe == 'x' else (x, y), r, (y if axe == 'y' else x if axe == 'x' else z), (y if axe == 'y' else x if axe == 'x' else z) + h, seg=10)

def rayures(x0, y0, z0, x1, y1, z1, n, axe='z'):
    """Bandes jaunes et noires alternées le long d'un axe : renvoie (jaunes, noires)."""
    J, N = [], []
    for k in range(n):
        a = k / n; b = (k + 1) / n
        if axe == 'z': f = boite(x0, y0, z0 + (z1 - z0) * a, x1, y1, z0 + (z1 - z0) * b)
        elif axe == 'x': f = boite(x0 + (x1 - x0) * a, y0, z0, x0 + (x1 - x0) * b, y1, z1)
        else: f = boite(x0, y0 + (y1 - y0) * a, z0, x1, y0 + (y1 - y0) * b, z1)
        (J if k % 2 == 0 else N).append(f)
    return fusion(*J), fusion(*N)

def ecrire(g, nom, info):
    g.ecrire(os.path.join(SORTIE, nom + ".glb"), {"learnio": info})

# L'arrivée de caisses et le bac sont fabriqués par blender_pieces.py (Blender) depuis la 0.32.

# L'ascenseur, la table tournante, la palette, la butée et l'aiguillage sont fabriqués par blender_pieces.py depuis la 0.33.

# Le variateur, la porte, la barrière immatérielle, la colonne lumineuse et les capteurs sont fabriqués par
# blender_pieces.py depuis la 0.34.

# ---------- Balance, lecteur de code, capteur de couleur ----------
def portique(g, hauteur, m_p):
    """Potence au bord +Z de la bande : poteau, bras jusqu'au milieu."""
    return fusion(boite(-0.02, 0, 0.43, 0.02, hauteur + 0.04, 0.47), boite(-0.06, 0, 0.39, 0.06, 0.012, 0.51),
                  boite(-0.02, hauteur, 0.0, 0.02, hauteur + 0.04, 0.47), boite(-0.03, hauteur - 0.06, 0.43, 0.03, hauteur, 0.45))

def balance():
    g = Glb("Learn I/O pieces.py (balance)")
    m_pl = g.matiere("Plateau de pesée", (0.70, 0.74, 0.79), 0.8, 0.3); m_c = g.matiere("Cellules", ANTHRACITE, 0.3, 0.6)
    m_p = g.matiere("Poteau", (0.20, 0.22, 0.25), 0.4, 0.5); m_i = g.matiere("Indicateur", (0.12, 0.13, 0.15), 0.2, 0.5)
    m_e = g.matiere("Écran", (0.30, 0.90, 0.55), 0.0, 0.3, emission=(0.1, 0.5, 0.25))
    g.noeud("Cellules", g.maillage("Cellules", fusion(*[boite(x - 0.04, 0, z - 0.04, x + 0.04, 0.012, z + 0.04) for x in (-0.4, 0.4) for z in (-0.4, 0.4)]), m_c))
    g.noeud("Plateau de pesée", g.maillage("Plateau de pesée", fusion(boite(-0.48, 0.012, -0.48, 0.48, 0.032, 0.48), *[boite(-0.46 + k * 0.1, 0.032, -0.46, -0.44 + k * 0.1, 0.035, 0.46) for k in range(10)]), m_pl))
    g.noeud("Poteau", g.maillage("Poteau", fusion(boite(-0.02, 0, 0.46, 0.02, 0.50, 0.50), boite(-0.06, 0, 0.42, 0.06, 0.012, 0.54)), m_p))
    g.noeud("Indicateur", g.maillage("Indicateur", boite(-0.09, 0.50, 0.44, 0.09, 0.62, 0.52), m_i))
    g.noeud("Écran", g.maillage("Écran", boite(-0.07, 0.54, 0.435, 0.07, 0.60, 0.44), m_e))
    ecrire(g, "balance", {"piece": "sens bal", "case": "1 x 1 m, au sol sous la bande", "indicateur": "côté +Z"})

def lecteur(nom, hauteur, couleur):
    g = Glb("Learn I/O pieces.py (" + nom + ")")
    m_p = g.matiere("Potence", (0.20, 0.22, 0.25), 0.4, 0.5); m_h = g.matiere("Tête", couleur, 0.2, 0.5)
    m_f = g.matiere("Fenêtre", VITRE, 0.1, 0.1); m_c = g.matiere("Câble", NOIR, 0.0, 0.8)
    g.noeud("Potence", g.maillage("Potence", portique(g, hauteur, m_p), m_p))
    g.noeud("Tête", g.maillage("Tête", fusion(boite(-0.09, hauteur - 0.12, -0.09, 0.09, hauteur, 0.09), boite(-0.05, hauteur, -0.03, 0.05, hauteur + 0.03, 0.03)), m_h))
    g.noeud("Câble", g.maillage("Câble", boite(-0.008, hauteur - 0.09, 0.09, 0.008, hauteur - 0.07, 0.43), m_c))
    if nom == "couleur":
        g.noeud("Diode", g.maillage("Diode", fusion(boite(-0.04, hauteur - 0.125, -0.04, 0.04, hauteur - 0.12, 0.04)), g.matiere("Diode", BLANC, 0.0, 0.3)))
    else:
        g.noeud("Fenêtre", g.maillage("Fenêtre", boite(-0.06, hauteur - 0.125, -0.06, 0.06, hauteur - 0.12, 0.06), m_f))
    ecrire(g, "capteur-" + nom, {"piece": "sens " + ("col" if nom == "couleur" else "code"), "tete": "au-dessus du milieu de la bande, à y = %.2f" % hauteur})

# ---------- Décor ----------
def barriere():
    g = Glb("Learn I/O pieces.py (barrière)")
    m_p = g.matiere("Poteaux", (0.17, 0.19, 0.22), 0.3, 0.6); m_j = g.matiere("Lisses", JAUNE, 0.2, 0.5)
    g.noeud("Poteaux", g.maillage("Poteaux", fusion(*[boite(0.42, 0, b - 0.03, 0.48, 1.12, b + 0.03) for b in (-0.47, 0, 0.47)],
                                                  *[boite(0.38, 0, b - 0.06, 0.52, 0.015, b + 0.06) for b in (-0.47, 0, 0.47)],
                                                  *[vis(x, 0.015, b + d) for x in (0.40, 0.50) for b in (-0.47, 0, 0.47) for d in (-0.04, 0.04)]), m_p))
    g.noeud("Lisses", g.maillage("Lisses", fusion(*[boite(0.425, h - 0.03, -0.5, 0.475, h + 0.03, 0.5) for h in (0.55, 1.06)]), m_j))
    j, n = rayures(0.435, 0.04, -0.5, 0.465, 0.22, 0.5, 10)
    g.noeud("Plinthe", g.maillage("Plinthe", j, g.matiere("Plinthe", JAUNE, 0.2, 0.5)))
    g.noeud("Plinthe rayures", g.maillage("Plinthe rayures", n, g.matiere("Plinthe rayures", NOIR, 0.2, 0.6)))
    ecrire(g, "barriere", {"piece": "deco barriere", "case": "au bord +X de la pièce"})

def rayonnage():
    g = Glb("Learn I/O pieces.py (rayonnage)")
    m_b = g.matiere("Échelles", BLEU, 0.4, 0.5); m_o = g.matiere("Lisses", ORANGE, 0.3, 0.5)
    m_w = g.matiere("Bois", BOIS, 0.0, 0.85); m_k = g.matiere("Carton", CARTON, 0.0, 0.9)
    ech = fusion(*[boite(a - 0.025, 0, b - 0.025, a + 0.025, 2.6, b + 0.025) for a in (-0.45, -0.05) for b in (-0.46, 0.46)],
                 *[boite(-0.45, h - 0.012, b - 0.012, -0.05, h + 0.012, b + 0.012) for h in (0.6, 1.4, 2.2) for b in (-0.46, 0.46)],
                 *[boite(a - 0.06, 0, b - 0.05, a + 0.06, 0.012, b + 0.05) for a in (-0.45, -0.05) for b in (-0.46, 0.46)])
    g.noeud("Échelles", g.maillage("Échelles", ech, m_b))
    g.noeud("Lisses", g.maillage("Lisses", fusion(*[boite(a - 0.02, h - 0.04, -0.46, a + 0.02, h + 0.04, 0.46) for h in (0.2, 1.05, 1.85, 2.55) for a in (-0.45, -0.05)]), m_o))
    g.noeud("Bois", g.maillage("Bois", fusion(*[boite(-0.46, h + 0.04, -0.46, -0.04, h + 0.06, 0.46) for h in (0.2, 1.05, 1.85, 2.55)]), m_w))
    cartons = []
    for h in (0.2, 1.05, 1.85):
        cartons.append(boite(-0.42, h + 0.06, -0.42, -0.08, h + 0.42, -0.02))
        if h > 1: cartons.append(boite(-0.42, h + 0.06, 0.06, -0.10, h + 0.32, 0.40))
    g.noeud("Carton", g.maillage("Carton", fusion(*cartons), m_k))
    ecrire(g, "rayonnage", {"piece": "deco rayonnage", "case": "moitié -X de la pièce"})

def armoire():
    g = Glb("Learn I/O pieces.py (armoire)")
    m_c = g.matiere("Caisse", (0.78, 0.80, 0.83), 0.3, 0.5); m_s = g.matiere("Socle", (0.17, 0.19, 0.22), 0.3, 0.6)
    m_h = g.matiere("Poignées", (0.17, 0.19, 0.22), 0.4, 0.5); m_d = g.matiere("Pictogramme", JAUNE, 0.0, 0.5)
    m_g = g.matiere("Ouïes", (0.45, 0.48, 0.52), 0.3, 0.5)
    g.noeud("Socle", g.maillage("Socle", boite(-0.40, 0, -0.40, 0.0, 0.10, 0.40), m_s))
    g.noeud("Caisse", g.maillage("Caisse", fusion(boite(-0.40, 0.10, -0.40, -0.01, 2.0, 0.40), boite(-0.01, 0.12, -0.39, 0.0, 1.98, -0.005), boite(-0.01, 0.12, 0.005, 0.0, 1.98, 0.39)), m_c))
    g.noeud("Poignées", g.maillage("Poignées", fusion(*[boite(0.0, 0.95, b - 0.012, 0.03, 1.25, b + 0.012) for b in (-0.05, 0.05)], *[cylindre('x', (1.88, b), 0.012, 0.0, 0.015, seg=10) for b in (-0.3, 0.3)]), m_h))
    g.noeud("Ouïes", g.maillage("Ouïes", fusion(*[boite(0.0, 0.25 + k * 0.035, b - 0.12, 0.008, 0.265 + k * 0.035, b + 0.12) for k in range(5) for b in (-0.2, 0.2)]), m_g))
    g.noeud("Pictogramme", g.maillage("Pictogramme", fusion(boite(0.0, 1.58, 0.17, 0.006, 1.72, 0.31)), m_d))
    ecrire(g, "armoire", {"piece": "deco armoire", "case": "moitié -X de la pièce, portes vers +X"})

def cone():
    g = Glb("Learn I/O pieces.py (cône)")
    m_o = g.matiere("Cône", ORANGE, 0.0, 0.6); m_b = g.matiere("Bandes", BLANC, 0.1, 0.4); m_s = g.matiere("Socle", NOIR, 0.0, 0.8)
    g.noeud("Socle", g.maillage("Socle", fusion(boite(-0.18, 0, -0.18, 0.18, 0.035, 0.18)), m_s))
    g.noeud("Cône", g.maillage("Cône", tronc(0, 0, 0.15, 0.025, 0.035, 0.72), m_o))
    g.noeud("Bandes", g.maillage("Bandes", fusion(tronc(0, 0, 0.1165, 0.1015, 0.28, 0.34), tronc(0, 0, 0.0865, 0.0715, 0.44, 0.50)), m_b))
    ecrire(g, "cone", {"piece": "deco cone"})

if __name__ == "__main__":
    balance(); lecteur("code", 1.18, (0.17, 0.30, 0.42)); lecteur("couleur", 1.03, (0.17, 0.19, 0.22))
    barriere(); rayonnage(); armoire(); cone()
    print("pièces écrites dans", SORTIE)
