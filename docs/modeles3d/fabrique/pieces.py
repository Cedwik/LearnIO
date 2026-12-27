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

# ---------- Arrivée de caisses ----------
def arrivee():
    g = Glb("Learn I/O pieces.py (arrivée)")
    m_corps = g.matiere("Caisson", GRIS_BLEU, 0.4, 0.5); m_pied = g.matiere("Pieds", ANTHRACITE)
    m_noir = g.matiere("Ouverture", NOIR, 0.0, 0.9); m_lam = g.matiere("Lanières", CAOUTCHOUC, 0.0, 0.8)
    m_acier = g.matiere("Acier", ACIER, 0.7, 0.35); m_ambre = g.matiere("Voyant", AMBRE, 0.1, 0.4, emission=(0.6, 0.35, 0.05))
    m_plaque = g.matiere("Plaque", BLANC, 0.1, 0.5)
    pieds = fusion(*[boite(x - 0.03, 0, z - 0.03, x + 0.03, 0.46, z + 0.03) for x in (-0.36, 0.36) for z in (-0.36, 0.36)],
                   *[boite(x - 0.06, 0, z - 0.06, x + 0.06, 0.015, z + 0.06) for x in (-0.36, 0.36) for z in (-0.36, 0.36)],
                   boite(-0.36, 0.20, -0.37, 0.36, 0.23, -0.35), boite(-0.36, 0.20, 0.35, 0.36, 0.23, 0.37))  # entretoises
    g.noeud("Pieds", g.maillage("Pieds", pieds, m_pied))
    # Caisson avec trémie au-dessus (les caisses y tombent), arêtes renforcées
    caisson = fusion(boite(-0.40, 0.46, -0.40, 0.38, 1.12, 0.40), boite(-0.42, 0.44, -0.42, 0.40, 0.48, 0.42),
                     boite(-0.44, 1.12, -0.44, 0.40, 1.16, 0.44),
                     *[boite(-0.44, 1.16, z0, 0.40, 1.42, z1) for z0, z1 in ((-0.44, -0.40), (0.40, 0.44))],
                     boite(-0.44, 1.16, -0.44, -0.40, 1.42, 0.44), boite(0.36, 1.16, -0.44, 0.40, 1.30, 0.44))
    g.noeud("Caisson", g.maillage("Caisson", caisson, m_corps))
    # Bouche de sortie vers +X, au niveau de la bande, avec lanières souples
    g.noeud("Ouverture", g.maillage("Ouverture", boite(0.38, 0.56, -0.31, 0.40, 1.02, 0.31), m_noir))
    lan = fusion(*[boite(0.40, 0.62, -0.30 + k * 0.1 + 0.005, 0.41, 1.00, -0.30 + (k + 1) * 0.1 - 0.005) for k in range(6)])
    g.noeud("Lanières", g.maillage("Lanières", lan, m_lam))
    cadre = fusion(boite(0.38, 1.00, -0.34, 0.42, 1.05, 0.34), boite(0.38, 0.52, -0.34, 0.42, 0.56, 0.34),
                   boite(0.38, 0.52, -0.34, 0.42, 1.05, -0.31), boite(0.38, 0.52, 0.31, 0.42, 1.05, 0.34),
                   *[vis(0.42, y, z, 'x') for y in (0.54, 1.03) for z in (-0.32, 0.0, 0.32)])
    g.noeud("Cadre de sortie", g.maillage("Cadre de sortie", cadre, m_acier))
    # Trappe de visite côté +Z, voyant de marche et plaque
    trappe = fusion(boite(-0.30, 0.60, 0.40, 0.20, 1.00, 0.41), boite(0.10, 0.78, 0.41, 0.13, 0.84, 0.43),
                    *[vis(x, y, 0.41, 'z') for x in (-0.28, 0.18) for y in (0.62, 0.98)])
    g.noeud("Trappe", g.maillage("Trappe", trappe, m_acier))
    g.noeud("Voyant", g.maillage("Voyant", cylindre('x', (1.20, 0.30), 0.025, 0.36, 0.40, seg=16), m_ambre))
    g.noeud("Plaque", g.maillage("Plaque", boite(-0.25, 0.90, -0.41, 0.05, 1.02, -0.40), m_plaque))
    ecrire(g, "arrivee", {"piece": "src", "case": "1 x 1 m", "sortie": "bouche vers +X, au niveau de la bande (y 0,56 à 1,02)"})

# ---------- Bac ----------
def bac():
    g = Glb("Learn I/O pieces.py (bac)")
    m_tole = g.matiere("Tôle", GRIS, 0.6, 0.45); m_rebord = g.matiere("Rebord", JAUNE, 0.2, 0.5)
    m_pat = g.matiere("Patins", ANTHRACITE); m_et = g.matiere("Étiquette", BLANC, 0.0, 0.6)
    g.noeud("Fond", g.maillage("Fond", boite(-0.45, 0.06, -0.45, 0.45, 0.09, 0.45), m_tole))
    parois = fusion(boite(-0.45, 0.06, -0.45, 0.45, 0.42, -0.42), boite(-0.45, 0.06, 0.42, 0.45, 0.42, 0.45),
                    boite(-0.45, 0.06, -0.42, -0.42, 0.42, 0.42), boite(0.42, 0.06, -0.42, 0.45, 0.42, 0.42),
                    *[boite(x - 0.025, 0.06, z - 0.025, x + 0.025, 0.42, z + 0.025) for x in (-0.44, 0.44) for z in (-0.44, 0.44)])
    g.noeud("Parois", g.maillage("Parois", parois, m_tole))
    rebord = fusion(boite(-0.47, 0.42, -0.47, 0.47, 0.45, -0.42), boite(-0.47, 0.42, 0.42, 0.47, 0.45, 0.47),
                    boite(-0.47, 0.42, -0.42, -0.42, 0.45, 0.42), boite(0.42, 0.42, -0.42, 0.47, 0.45, 0.42))
    g.noeud("Rebord", g.maillage("Rebord", rebord, m_rebord))
    # Patins pour la fourche d'un chariot
    g.noeud("Patins", g.maillage("Patins", fusion(*[boite(-0.45, 0, z - 0.05, 0.45, 0.06, z + 0.05) for z in (-0.34, 0, 0.34)]), m_pat))
    g.noeud("Étiquette", g.maillage("Étiquette", boite(-0.15, 0.22, -0.455, 0.15, 0.34, -0.45), m_et))
    ecrire(g, "bac", {"piece": "bin", "case": "1 x 1 m", "hauteur": 0.45})

# ---------- Ascenseur ----------
def ascenseur():
    g = Glb("Learn I/O pieces.py (ascenseur)")
    m_mont = g.matiere("Montants", GRIS_BLEU, 0.4, 0.5); m_noir = g.matiere("Socle", ANTHRACITE)
    m_plat = g.matiere("Plateau", (0.62, 0.66, 0.70), 0.6, 0.4); m_bande = g.matiere("Bande", (0.055, 0.065, 0.075), 0.0, 0.9)
    m_garde = g.matiere("Garde-corps", JAUNE, 0.2, 0.5); m_mot = g.matiere("Moteur", (0.75, 0.20, 0.08), 0.3, 0.5)
    m_chaine = g.matiere("Chaîne", (0.25, 0.27, 0.30), 0.8, 0.4)
    g.noeud("Socle", g.maillage("Socle", fusion(boite(-0.49, 0, -0.49, 0.49, 0.03, -0.39), boite(-0.49, 0, 0.39, 0.49, 0.03, 0.49),
                                                *[boite(x - 0.06, 0, z - 0.06, x + 0.06, 0.035, z + 0.06) for x in (-0.45, 0.45) for z in (-0.45, 0.45)]), m_noir))
    # Montants d'un mètre : la vue 3D les étire à la hauteur de l'ascenseur (échelle Y)
    mont = fusion(*[boite(x - 0.03, 0, z - 0.03, x + 0.03, 1.0, z + 0.03) for x in (-0.45, 0.45) for z in (-0.45, 0.45)])
    g.noeud("Montants", g.maillage("Montants", mont, m_mont), extras={"learnio": {"mouvement": "échelle Y = hauteur"}})
    chaine = fusion(*[boite(x - 0.008, 0, z - 0.008, x + 0.008, 1.0, z + 0.008) for x in (-0.41, 0.41) for z in (-0.45, 0.45)])
    g.noeud("Chaînes", g.maillage("Chaînes", chaine, m_chaine), extras={"learnio": {"mouvement": "échelle Y = hauteur"}})
    # Traverse d'étage (reprise à chaque étage par la vue 3D)
    g.noeud("Traverse", g.maillage("Traverse", fusion(*[boite(-0.45, -0.02, z - 0.02, 0.45, 0.02, z + 0.02) for z in (-0.45, 0.45)]), m_mont))
    # Tête : cadre ouvert (aucun plafond au-dessus des caisses), roues de chaîne aux coins (posée en haut par la vue 3D,
    # assez haut pour laisser passer la plus grande caisse)
    tete = fusion(boite(-0.48, 0, -0.48, 0.48, 0.06, -0.40), boite(-0.48, 0, 0.40, 0.48, 0.06, 0.48),
                  boite(-0.48, 0, -0.40, -0.40, 0.06, 0.40), boite(0.40, 0, -0.40, 0.48, 0.06, 0.40),
                  *[cylindre('z', (x, -0.03), 0.05, -0.47, -0.43) for x in (-0.41, 0.41)],
                  *[cylindre('z', (x, -0.03), 0.05, 0.43, 0.47) for x in (-0.41, 0.41)],
                  cylindre('z', (0.41, -0.03), 0.015, -0.47, 0.47))
    g.noeud("Tête", g.maillage("Tête", tete, m_mont))
    # Motoréducteur posé sur le côté du cadre, hors du passage des caisses
    g.noeud("Moteur", g.maillage("Moteur", fusion(boite(0.30, 0.06, -0.34, 0.48, 0.20, 0.34), cylindre('z', (0.39, 0.13), 0.07, 0.34, 0.50)), m_mot))
    # Plateau : une petite bande entre deux garde-corps ; origine au dessus de la bande moins 0,04 (comme avant)
    plat = fusion(boite(-0.42, -0.08, -0.40, 0.42, 0.00, 0.40), boite(-0.44, -0.10, -0.42, 0.44, -0.08, 0.42))
    k_pm = g.maillage("Châssis du plateau", plat, m_plat)
    k_bm = g.maillage("Bande du plateau", boite(-0.40, 0.0, -0.30, 0.40, 0.04, 0.30), m_bande)
    k_gm = g.maillage("Garde-corps", fusion(boite(-0.42, 0.0, -0.40, 0.42, 0.10, -0.36), boite(-0.42, 0.0, 0.36, 0.42, 0.10, 0.40)), m_garde)
    k1 = g.noeud("Châssis du plateau", k_pm, racine=False); k2 = g.noeud("Bande du plateau", k_bm, racine=False); k3 = g.noeud("Garde-corps", k_gm, racine=False)
    g.noeud("Plateau", None, translation=(0, BELT - 0.04, 0), enfants=[k1, k2, k3], extras={"learnio": {"mouvement": "translation Y"}})
    ecrire(g, "ascenseur", {"piece": "lift", "case": "1 x 1 m", "plateau": "noeud Plateau, y = 0,56 au rez-de-chaussée"})

# ---------- Table tournante ----------
def table():
    g = Glb("Learn I/O pieces.py (table tournante)")
    m_socle = g.matiere("Socle", ANTHRACITE, 0.3, 0.6); m_jupe = g.matiere("Jupe", GRIS_BLEU, 0.4, 0.5)
    m_plat = g.matiere("Plateau", (0.62, 0.66, 0.70), 0.6, 0.4); m_roul = g.matiere("Rouleaux", ACIER, 0.7, 0.3)
    m_fl = g.matiere("Flèche", BLANC, 0.0, 0.5); m_mot = g.matiere("Moteur", (0.75, 0.20, 0.08), 0.3, 0.5)
    g.noeud("Socle", g.maillage("Socle", fusion(tronc(0, 0, 0.45, 0.40, 0, 0.06), cylindre('y', (0, 0), 0.34, 0.06, 0.44, seg=32)), m_socle))
    g.noeud("Jupe", g.maillage("Jupe", fusion(anneau(0.36, 0.42, 0.40, 0.48, seg=36), *[vis(0.39 * math.cos(a), 0.48, 0.39 * math.sin(a)) for a in [k * math.pi / 4 for k in range(8)]]), m_jupe))
    g.noeud("Moteur", g.maillage("Moteur", fusion(boite(0.18, 0.06, -0.38, 0.38, 0.22, -0.24), cylindre('z', (0.28, 0.14), 0.06, -0.24, -0.16)), m_mot))
    # Plateau tournant : carré à rouleaux ; origine au centre, y = 0,56
    k_pm = g.maillage("Plateau tournant", fusion(boite(-0.45, -0.08, -0.45, 0.45, -0.02, 0.45), boite(-0.45, -0.02, -0.45, 0.45, 0.04, -0.38), boite(-0.45, -0.02, 0.38, 0.45, 0.04, 0.45)), m_plat)
    k_rm = g.maillage("Rouleaux du plateau", fusion(*[cylindre('z', (x, 0.0), 0.035, -0.37, 0.37, seg=14) for x in [-0.40 + k * 0.1 for k in range(9)]]), m_roul)
    k_fm = g.maillage("Flèche", fusion(boite(0.10, 0.04, -0.012, 0.30, 0.046, 0.012), boite(0.26, 0.04, -0.05, 0.30, 0.046, 0.05)), m_fl)
    ks = [g.noeud(n, m, racine=False) for n, m in (("Plateau tournant", k_pm), ("Rouleaux du plateau", k_rm), ("Flèche", k_fm))]
    g.noeud("Plateau", None, translation=(0, BELT - 0.04, 0), enfants=ks, extras={"learnio": {"mouvement": "rotation Y"}})
    ecrire(g, "table", {"piece": "turn", "case": "1 x 1 m", "plateau": "noeud Plateau, y = 0,56, tourne autour de Y"})

# ---------- Palette (palettiseur) ----------
def palette():
    g = Glb("Learn I/O pieces.py (palette)")
    m_bois = g.matiere("Bois", BOIS, 0.0, 0.85)
    blocs = fusion(*[boite(x - 0.05, 0.03, z - 0.05, x + 0.05, 0.12, z + 0.05) for x in (-0.38, 0, 0.38) for z in (-0.38, 0, 0.38)])
    semelles = fusion(*[boite(-0.43, 0, z - 0.05, 0.43, 0.03, z + 0.05) for z in (-0.38, 0, 0.38)])
    dessus = fusion(*[boite(x - 0.05, 0.12, -0.45, x + 0.05, 0.15, 0.45) for x in (-0.38, -0.19, 0, 0.19, 0.38)],
                    *[boite(-0.43, 0.12, z - 0.05, 0.43, 0.13, z + 0.05) for z in (-0.38, 0.38)])
    g.noeud("Palette", g.maillage("Palette", fusion(blocs, semelles, dessus), m_bois))
    ecrire(g, "palette", {"piece": "pal", "case": "0,9 x 0,9 m", "dessus": 0.15})

# ---------- Butée ----------
def butee():
    g = Glb("Learn I/O pieces.py (butée)")
    m_p = g.matiere("Supports", ANTHRACITE, 0.3, 0.6); m_v = g.matiere("Vérins", ACIER, 0.7, 0.35)
    supports = fusion(*[boite(-0.03, 0, s * 0.36 - 0.03, 0.03, 0.62, s * 0.36 + 0.03) for s in (-1, 1)],
                      *[boite(-0.07, 0, s * 0.36 - 0.07, 0.07, 0.015, s * 0.36 + 0.07) for s in (-1, 1)])
    g.noeud("Supports", g.maillage("Supports", supports, m_p))
    g.noeud("Vérins", g.maillage("Vérins", fusion(*[cylindre('y', (0, s * 0.36), 0.035, 0.30, 0.48, seg=16) for s in (-1, 1)]), m_v))
    j, n = rayures(-0.025, -0.06, -0.33, 0.025, 0.06, 0.33, 8)
    k_j = g.noeud("Lame jaune", g.maillage("Lame jaune", j, g.matiere("Lame", JAUNE, 0.2, 0.5)), racine=False)
    k_n = g.noeud("Lame noire", g.maillage("Lame noire", n, g.matiere("Lame rayures", NOIR, 0.2, 0.6)), racine=False)
    g.noeud("Lame", None, translation=(0, 0.50, 0), enfants=[k_j, k_n], extras={"learnio": {"mouvement": "translation Y : 0,50 baissée, 0,72 levée"}})
    ecrire(g, "butee", {"piece": "stop", "case": "posée en travers de la bande"})

# ---------- Variateur ----------
def variateur():
    g = Glb("Learn I/O pieces.py (variateur)")
    Z = 0.43  # à côté de la bande, face avant vers la bande (-Z)
    m_p = g.matiere("Poteau", ANTHRACITE, 0.3, 0.6); m_b = g.matiere("Boîtier", AMBRE, 0.2, 0.5)
    m_n = g.matiere("Face", NOIR, 0.1, 0.6); m_e = g.matiere("Afficheur", (0.25, 0.85, 0.55), 0.0, 0.3, emission=(0.1, 0.5, 0.25))
    m_a = g.matiere("Radiateur", ACIER, 0.7, 0.35); m_d = g.matiere("Pictogramme", JAUNE, 0.0, 0.5)
    g.noeud("Poteau", g.maillage("Poteau", fusion(boite(-0.02, 0, Z - 0.02, 0.02, 0.56, Z + 0.02), boite(-0.06, 0, Z - 0.06, 0.06, 0.012, Z + 0.06)), m_p))
    g.noeud("Boîtier", g.maillage("Boîtier", boite(-0.15, 0.55, Z - 0.06, 0.15, 1.05, Z + 0.06), m_b))
    face = fusion(boite(-0.11, 0.70, Z - 0.065, 0.11, 0.98, Z - 0.06), *[boite(-0.08 + c * 0.06, 0.73 + r * 0.04, Z - 0.072, -0.05 + c * 0.06, 0.76 + r * 0.04, Z - 0.065) for c in range(3) for r in range(2)])
    g.noeud("Face", g.maillage("Face", face, m_n))
    g.noeud("Afficheur", g.maillage("Afficheur", boite(-0.08, 0.86, Z - 0.068, 0.08, 0.94, Z - 0.064), m_e))
    g.noeud("Radiateur", g.maillage("Radiateur", fusion(*[boite(-0.13 + k * 0.032, 0.58, Z + 0.06, -0.12 + k * 0.032, 1.02, Z + 0.09) for k in range(9)]), m_a))
    g.noeud("Pictogramme", g.maillage("Pictogramme", boite(0.06, 1.00, Z - 0.064, 0.12, 1.03, Z - 0.06), m_d))
    g.noeud("Presse-étoupes", g.maillage("Presse-étoupes", fusion(*[cylindre('y', (x, Z), 0.014, 0.52, 0.55, seg=12) for x in (-0.08, 0, 0.08)]), m_n))
    ecrire(g, "variateur", {"piece": "vfd", "case": "posé au bord de la bande (z = 0,43)", "couleur": "matière Boîtier"})

# ---------- Aiguillage ----------
def aiguillage():
    g = Glb("Learn I/O pieces.py (aiguillage)")
    PX, PZ = -0.42, -0.42  # pivot au coin d'entrée, côté droit ; la vue 3D le retourne pour un aiguillage à gauche
    m_p = g.matiere("Poteau", ANTHRACITE, 0.3, 0.6); m_mot = g.matiere("Moteur", (0.75, 0.20, 0.08), 0.3, 0.5)
    m_b = g.matiere("Bras", JAUNE, 0.2, 0.5); m_c = g.matiere("Bord caoutchouc", CAOUTCHOUC, 0.0, 0.8)
    g.noeud("Poteau", g.maillage("Poteau", fusion(cylindre('y', (PX, PZ), 0.05, 0, BELT + 0.04, seg=20), boite(PX - 0.09, 0, PZ - 0.09, PX + 0.09, 0.02, PZ + 0.09)), m_p))
    g.noeud("Moteur", g.maillage("Moteur", fusion(boite(PX - 0.07, BELT + 0.12, PZ - 0.07, PX + 0.07, BELT + 0.24, PZ + 0.07), cylindre('y', (PX, PZ), 0.03, BELT + 0.04, BELT + 0.12, seg=14)), m_mot))
    k_b = g.noeud("Palette du bras", g.maillage("Palette du bras", fusion(boite(0.0, -0.045, -0.02, 0.80, 0.045, 0.02), cylindre('y', (0, 0), 0.045, -0.05, 0.05, seg=16)), m_b), racine=False)
    k_c = g.noeud("Bord du bras", g.maillage("Bord du bras", boite(0.04, -0.04, 0.02, 0.80, 0.04, 0.035), m_c), racine=False)
    g.noeud("Bras", None, translation=(PX, BELT + 0.07, PZ), enfants=[k_b, k_c], extras={"learnio": {"mouvement": "rotation Y : 0 au repos, -45° pivoté"}})
    ecrire(g, "aiguillage", {"piece": "div", "case": "pivot au coin d'entrée, côté droit"})

# ---------- Porte de sécurité ----------
def porte():
    g = Glb("Learn I/O pieces.py (porte)")
    m_c = g.matiere("Cadre", (0.17, 0.19, 0.22), 0.3, 0.6); m_j = g.matiere("Battant", JAUNE, 0.2, 0.5)
    m_g = g.matiere("Grillage", (0.60, 0.64, 0.70), 0.5, 0.5, alpha=0.55); m_s = g.matiere("Interrupteur", ROUGE, 0.2, 0.5)
    cadre = fusion(*[boite(0.42, 0, b - 0.03, 0.48, 1.65, b + 0.03) for b in (-0.48, 0.48)], boite(0.42, 1.60, -0.48, 0.48, 1.66, 0.48),
                   *[boite(0.38, 0, b - 0.06, 0.52, 0.015, b + 0.06) for b in (-0.48, 0.48)])
    g.noeud("Cadre", g.maillage("Cadre", cadre, m_c))
    g.noeud("Interrupteur", g.maillage("Interrupteur", fusion(boite(0.48, 1.00, 0.36, 0.53, 1.12, 0.45), cylindre('x', (1.06, 0.40), 0.012, 0.53, 0.56, seg=10)), m_s))
    # Battant : charnière en (0,45 ; -0,45), il s'ouvre de -90° vers l'intérieur
    bat = fusion(boite(-0.018, 0.08, 0.0, 0.018, 0.12, 0.90), boite(-0.018, 1.38, 0.0, 0.018, 1.42, 0.90),
                 boite(-0.018, 0.08, 0.0, 0.018, 1.42, 0.04), boite(-0.018, 0.08, 0.86, 0.018, 1.42, 0.90),
                 boite(-0.018, 0.70, 0.0, 0.018, 0.74, 0.90), boite(-0.05, 0.98, 0.80, -0.018, 1.10, 0.83))
    k_b = g.noeud("Cadre du battant", g.maillage("Cadre du battant", bat, m_j), racine=False)
    grille = fusion(boite(-0.004, 0.12, 0.04, 0.004, 1.38, 0.86), *[boite(-0.008, 0.12, 0.04 + k * 0.0911, 0.008, 1.38, 0.046 + k * 0.0911) for k in range(10)],
                    *[boite(-0.008, 0.12 + k * 0.105, 0.04, 0.008, 0.126 + k * 0.105, 0.86) for k in range(13)])
    k_g = g.noeud("Grillage", g.maillage("Grillage", grille, m_g), racine=False)
    g.noeud("Battant", None, translation=(0.45, 0, -0.45), enfants=[k_b, k_g], extras={"learnio": {"mouvement": "rotation Y : 0 fermée, -90° ouverte"}})
    # Verrou (porte à verrou seulement, caché sinon) : boîtier à électroaimant au-dessus de l'interrupteur, pêne vers le battant, voyant
    m_v = g.matiere("Verrou", (0.13, 0.17, 0.24), 0.4, 0.45); m_pe = g.matiere("Pêne", CHROME, 0.9, 0.25)
    verrou = fusion(boite(0.48, 1.15, 0.31, 0.488, 1.38, 0.51), boite(0.488, 1.17, 0.33, 0.545, 1.36, 0.46), boite(0.545, 1.19, 0.35, 0.552, 1.34, 0.44),
                    *[vis(0.488, y, 0.485, 'x', 0.007, 0.005) for y in (1.18, 1.35)],
                    cylindre('y', (0.512, 0.395), 0.014, 1.36, 1.39, seg=12), cylindre('y', (0.512, 0.395), 0.007, 1.39, 1.60, seg=8),
                    *[vis(0.552, y, z, 'x', 0.006, 0.004) for y in (1.205, 1.325) for z in (0.365, 0.425)])
    k_v = g.noeud("Boîtier du verrou", g.maillage("Boîtier du verrou", verrou, m_v), racine=False)
    k_p = g.noeud("Pêne", g.maillage("Pêne", boite(0.425, 1.235, 0.372, 0.48, 1.295, 0.40), m_pe), racine=False)
    k_l = g.noeud("Voyant verrou", g.maillage("Voyant verrou", fusion(cylindre('x', (1.265, 0.395), 0.016, 0.552, 0.562, seg=16)), g.matiere("Voyant verrou", ROUGE, 0.0, 0.35)), racine=False)
    g.noeud("Verrou", None, enfants=[k_v, k_p, k_l], extras={"learnio": {"etat": "voyant rouge : porte retenue ; vert : déverrouillée (s'allume par sa matière)"}})
    ecrire(g, "porte", {"piece": "door", "case": "posée au bord +X de la pièce", "verrou": "noeud Verrou, à cacher pour une porte sans verrou"})

# ---------- Barrière immatérielle ----------
def immaterielle():
    """Deux colonnes au bord +X de la pièce (émetteur côté -Z, récepteur côté +Z) et leurs faisceaux."""
    g = Glb("Learn I/O pieces.py (barrière immatérielle)")
    m_c = g.matiere("Colonne", (0.17, 0.19, 0.22), 0.3, 0.6); m_s = g.matiere("Platine", ACIER, 0.7, 0.35)
    m_j = g.matiere("Boîtier", JAUNE, 0.2, 0.5); m_n = g.matiere("Embouts", NOIR, 0.2, 0.6)
    m_f = g.matiere("Fenêtre", (0.03, 0.04, 0.05), 0.1, 0.15); m_k = g.matiere("Câble", CAOUTCHOUC, 0.0, 0.8)
    X, Y0, Y1 = 0.45, 0.16, 1.54
    col, plat, boi, emb, fen, cab = [], [], [], [], [], []
    for sz in (-1, 1):
        z = 0.455 * sz                       # axe de la colonne ; le boîtier est sur sa face tournée vers l'autre colonne
        zi = z - sz * 0.02                    # face intérieure de la colonne
        col += [boite(X - 0.02, 0.012, z - 0.02, X + 0.02, 1.62, z + 0.02), boite(X - 0.024, 1.62, z - 0.024, X + 0.024, 1.632, z + 0.024)]
        plat += [boite(X - 0.07, 0, z - 0.07, X + 0.07, 0.012, z + 0.07), *[vis(X + a, 0.012, z + b) for a in (-0.052, 0.052) for b in (-0.052, 0.052)],
                 *[boite(X - 0.03, y, min(zi, zi - sz * 0.012), X + 0.03, y + 0.03, max(zi, zi - sz * 0.012)) for y in (0.22, 0.83, 1.45)]]
        za, zb = sorted((zi - sz * 0.012, zi - sz * 0.052))
        boi.append(boite(X - 0.022, Y0, za, X + 0.022, Y1, zb))
        emb += [boite(X - 0.024, Y0 - 0.03, za - 0.002, X + 0.024, Y0, zb + 0.002), boite(X - 0.024, Y1, za - 0.002, X + 0.024, Y1 + 0.03, zb + 0.002),
                cylindre('y', (X, (za + zb) / 2), 0.011, Y0 - 0.055, Y0 - 0.03, seg=10)]
        zf = zi - sz * 0.052
        fen.append(boite(X - 0.013, Y0 + 0.02, min(zf, zf - sz * 0.003), X + 0.013, Y1 - 0.02, max(zf, zf - sz * 0.003)))
        cab += [cylindre('y', (X, (za + zb) / 2), 0.006, 0.012, Y0 - 0.055, seg=8)]
    g.noeud("Colonnes", g.maillage("Colonnes", fusion(*col), m_c))
    g.noeud("Platines", g.maillage("Platines", fusion(*plat), m_s))
    g.noeud("Boîtiers", g.maillage("Boîtiers", fusion(*boi), m_j))
    g.noeud("Embouts", g.maillage("Embouts", fusion(*emb), m_n))
    g.noeud("Fenêtres", g.maillage("Fenêtres", fusion(*fen), m_f))
    g.noeud("Câbles", g.maillage("Câbles", fusion(*cab), m_k))
    # Voyants d'état sur la face avant des deux boîtiers, et faisceaux (un tous les 8 cm) : ils changent par leur matière
    voy = fusion(*[cylindre('x', (Y1 - 0.05 - k * 0.035, 0.455 * sz - sz * 0.052), 0.008, X + 0.022, X + 0.027, seg=10) for sz in (-1, 1) for k in range(2 if sz > 0 else 1)])
    g.noeud("Voyant barrière", g.maillage("Voyant barrière", voy, g.matiere("Voyant barrière", VERT, 0.0, 0.35)))
    fais = fusion(*[cylindre('z', (X, Y0 + 0.06 + k * 0.08), 0.004, -0.40, 0.40, seg=6) for k in range(17)])
    g.noeud("Faisceaux", g.maillage("Faisceaux", fais, g.matiere("Faisceaux", (1.0, 0.25, 0.20), 0.0, 0.4, alpha=0.45)),
            extras={"learnio": {"etat": "discrets quand la barrière est libre, vifs quand elle est franchie (par leur matière)"}})
    ecrire(g, "immaterielle", {"piece": "door immat", "case": "posée au bord +X de la pièce, comme la porte"})

# ---------- Colonne lumineuse ----------
def colonne():
    g = Glb("Learn I/O pieces.py (colonne)")
    m_n = g.matiere("Socle", NOIR, 0.2, 0.6); m_a = g.matiere("Mât", CHROME, 0.9, 0.25); m_s = g.matiere("Séparations", (0.20, 0.22, 0.25), 0.3, 0.5)
    g.noeud("Socle", g.maillage("Socle", fusion(boite(-0.15, 0, -0.15, 0.15, 0.05, 0.15), cylindre('y', (0, 0), 0.05, 0.05, 0.10, seg=20)), m_n))
    g.noeud("Mât", g.maillage("Mât", cylindre('y', (0, 0), 0.022, 0.10, 1.34, seg=16), m_a))
    g.noeud("Séparations", g.maillage("Séparations", fusion(*[cylindre('y', (0, 0), 0.08, y, y + 0.012, seg=28) for y in (1.33, 1.50, 1.67, 1.84)], tronc(0, 0, 0.08, 0.06, 2.02, 2.05)), m_s))
    for nom, rgb, y in (("Feu vert", (0.30, 0.80, 0.50), 1.342), ("Feu orange", (0.95, 0.64, 0.23), 1.512), ("Feu rouge", (1.0, 0.42, 0.37), 1.682)):
        g.noeud(nom, g.maillage(nom, cylindre('y', (0, 0), 0.074, y, y + 0.158, seg=28), g.matiere(nom, rgb, 0.0, 0.35, alpha=0.9)))
    g.noeud("Sonnerie", g.maillage("Sonnerie", fusion(cylindre('y', (0, 0), 0.074, 1.852, 2.02, seg=28), *[anneau(0.074, 0.078, 1.87 + k * 0.03, 1.88 + k * 0.03) for k in range(5)]), g.matiere("Sonnerie", (0.17, 0.19, 0.22), 0.3, 0.6)))
    ecrire(g, "colonne", {"piece": "light", "feux": "noeuds Feu vert, Feu orange, Feu rouge et Sonnerie (s'allument par leur matière)"})

# ---------- Capteurs (éléments repris par la vue 3D) ----------
def capteurs():
    g = Glb("Learn I/O pieces.py (capteurs)")
    m_p = g.matiere("Poteau", (0.20, 0.22, 0.25), 0.4, 0.5); m_s = g.matiere("Support", ACIER, 0.7, 0.35)
    m_h = g.matiere("Boîtier capteur", (0.23, 0.26, 0.30), 0.2, 0.5); m_l = g.matiere("Lentille", VITRE, 0.1, 0.1)
    m_i = g.matiere("Tête inductive", (0.55, 0.60, 0.66), 0.8, 0.3); m_ib = g.matiere("Bout inductif", (0.30, 0.55, 0.95), 0.1, 0.4)
    m_r = g.matiere("Réflecteur", (0.85, 0.20, 0.15), 0.1, 0.3); m_las = g.matiere("Boîtier laser", JAUNE, 0.2, 0.5)
    # Poteau d'un mètre (échelle Y = hauteur) et son pied
    g.noeud("Poteau", g.maillage("Poteau", boite(-0.02, 0, -0.02, 0.02, 1.0, 0.02), m_p))
    g.noeud("Pied", g.maillage("Pied", fusion(boite(-0.05, 0, -0.05, 0.05, 0.012, 0.05), *[vis(x, 0.012, z) for x in (-0.035, 0.035) for z in (-0.035, 0.035)]), m_s))
    # Têtes : origine au point de fixation sur le poteau ; elles regardent vers -Z (vers la bande)
    g.noeud("Équerre", g.maillage("Équerre", fusion(boite(-0.025, -0.03, -0.045, 0.025, 0.03, -0.02), boite(-0.025, -0.03, -0.025, 0.025, -0.022, 0.02)), m_s))
    k1 = g.noeud("Boîtier optique", g.maillage("Boîtier optique", boite(-0.025, -0.04, -0.095, 0.025, 0.04, -0.045), m_h), racine=False)
    k2 = g.noeud("Lentille optique", g.maillage("Lentille optique", cylindre('z', (0, 0), 0.014, -0.1, -0.094, seg=16), m_l), racine=False)
    g.noeud("Tête optique", None, enfants=[k1, k2])
    g.noeud("Réflecteur", g.maillage("Réflecteur", fusion(boite(-0.03, -0.035, -0.055, 0.03, 0.035, -0.045)), m_r))
    k3 = g.noeud("Corps inductif", g.maillage("Corps inductif", fusion(cylindre('z', (0, 0), 0.018, -0.12, -0.02, seg=18), *[cylindre('z', (0, 0), 0.026, z, z + 0.008, seg=6) for z in (-0.045, -0.03)]), m_i), racine=False)
    k4 = g.noeud("Bout inductif", g.maillage("Bout inductif", cylindre('z', (0, 0), 0.0175, -0.135, -0.12, seg=18), m_ib), racine=False)
    g.noeud("Tête inductive", None, enfants=[k3, k4])
    k5 = g.noeud("Boîtier laser", g.maillage("Boîtier laser", boite(-0.05, -0.04, -0.035, 0.03, 0.05, 0.035), m_las), racine=False)
    k6 = g.noeud("Fenêtre laser", g.maillage("Fenêtre laser", boite(-0.055, -0.02, -0.02, -0.05, 0.03, 0.02), m_l), racine=False)
    g.noeud("Tête laser", None, enfants=[k5, k6])
    ecrire(g, "capteurs", {"pieces": "éléments de capteurs (poteau d'un mètre, pied, têtes) assemblés par la vue 3D"})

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
    arrivee(); bac(); ascenseur(); table(); palette(); butee(); variateur(); aiguillage(); porte(); immaterielle(); colonne(); capteurs()
    balance(); lecteur("code", 1.18, (0.17, 0.30, 0.42)); lecteur("couleur", 1.03, (0.17, 0.19, 0.22))
    barriere(); rayonnage(); armoire(); cone()
    print("pièces écrites dans", SORTIE)
