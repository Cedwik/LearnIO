#!/usr/bin/env python3
"""Pièces de Learn I/O refaites avec Blender (voir blender_outils.py) : bac, convoyeur, vérin, arrivée de caisses.

Mêmes cotes et mêmes noms de noeuds que les anciens modèles : docs/vue3d.js les retrouve sans changement.
Dessus de la bande à y = 0,60 ; rien au-dessus de y = 0,60 dans le passage des caisses (z de -0,30 à 0,30)
ni sur les longerons du convoyeur, qu'une caisse poussée de côté doit pouvoir franchir.

Usage : python3 blender_pieces.py            -> écrit toutes ces pièces dans docs/modeles3d/
        python3 blender_pieces.py bac verin  -> seulement celles-là
"""
import math, sys
import bpy          # avant bmesh : c'est Blender qui l'apporte
import bmesh
from blender_outils import (Piece, boite, cylindre, profil, contour, paroi, arrondi, tube, boulon,
                            GRIS_BLEU, ACIER, CHROME, AMBRE, ANTHRACITE, VERT, JAUNE, NOIR, BLANC, GRIS, CAOUTCHOUC, LAITON, BLEU_TUYAU)

BELT = 0.60


# ---------- Bac ----------
def bac():
    p = Piece("bac")
    tole = p.matiere("Tôle", GRIS, 0.6, 0.45); jaune = p.matiere("Rebord", JAUNE, 0.2, 0.5)
    noir = p.matiere("Patins", ANTHRACITE, 0.1, 0.7); blanc = p.matiere("Étiquette", BLANC, 0.0, 0.6)
    acier = p.matiere("Acier", ACIER, 0.8, 0.35)
    # Fond en tôle larmée (la vue 3D lui donne sa texture) : huit motifs par mètre
    bm = bmesh.new(); profil(bm, contour(0.895, 0.895, 0.058, 4), 'y', 0.06, 0.082)
    p.objet("Fond", [(bm, 0.003, 1)], tole, uv=8)
    # Parois : tôle pliée aux coins arrondis, nervures embouties sur les quatre faces, bandeau de renfort en haut
    bm = bmesh.new(); paroi(bm, contour(0.90, 0.90, 0.06, 4), contour(0.872, 0.872, 0.046, 4), 0.075, 0.425)
    paroi(bm, contour(0.912, 0.912, 0.066, 4), contour(0.896, 0.896, 0.058, 4), 0.385, 0.425)
    nerv = bmesh.new()
    for s in (-1, 1):
        for u in (-0.27, -0.09, 0.09, 0.27):
            boite(nerv, u - 0.028, 0.125, s * 0.449 - 0.011, u + 0.028, 0.365, s * 0.449 + 0.011)
            boite(nerv, s * 0.449 - 0.011, 0.125, u - 0.028, s * 0.449 + 0.011, 0.365, u + 0.028)
    p.objet("Parois", [(bm, 0.004, 2), (nerv, 0.005, 1)], tole)
    # Rebord : tube roulé jaune
    bm = bmesh.new(); tube(bm, [(x, 0.432, z) for (x, z) in contour(0.918, 0.918, 0.07, 6)], 0.019, ferme=True, seg=8)
    p.objet("Rebord", bm, jaune)
    # Patins pour la fourche d'un chariot : trois longerons et deux traverses
    bm = bmesh.new()
    for z in (-0.34, 0, 0.34): boite(bm, -0.45, 0, z - 0.05, 0.45, 0.06, z + 0.05)
    for x in (-0.36, 0.36): boite(bm, x - 0.035, 0.012, -0.39, x + 0.035, 0.06, 0.39)
    p.objet("Patins", [(bm, 0.007, 2)], noir)
    # Porte-étiquette sur la face d'entrée (-Z), et poignées en étrier sur les côtés
    bm = bmesh.new(); boite(bm, -0.15, 0.225, -0.4635, 0.15, 0.335, -0.4605); p.objet("Étiquette", bm, blanc)
    bm = bmesh.new()
    for (x0, y0, x1, y1) in ((-0.165, 0.21, 0.165, 0.225), (-0.165, 0.21, -0.15, 0.35), (0.15, 0.21, 0.165, 0.35)):
        boite(bm, x0, y0, -0.468, x1, y1, -0.459)
    tubes = bmesh.new()
    for s in (-1, 1):
        x = s * 0.455; e = s * 0.034          # la poignée reste dans le mètre de la pièce
        tube(tubes, arrondi([(x, 0.30, -0.11), (x + e, 0.30, -0.11), (x + e, 0.30, 0.11), (x, 0.30, 0.11)], 0.02), 0.009)
    p.objet("Ferrures", [(bm, 0.002, 1), (tubes, 0, 0)], acier)
    p.ecrire()


# ---------- Convoyeur (module d'un mètre, répété et un peu étiré en X par la vue 3D) ----------
def convoyeur():
    p = Piece("convoyeur")
    m_ch = p.matiere("Châssis", GRIS_BLEU, 0.4, 0.5); m_pi = p.matiere("Pieds", ANTHRACITE, 0.3, 0.6)
    m_ro = p.matiere("Rouleaux", ACIER, 0.7, 0.3); m_ba = p.matiere("Bande", (0.055, 0.065, 0.075), 0.0, 0.9)
    m_mo = p.matiere("Moteur", (0.75, 0.20, 0.08), 0.3, 0.5)
    # Châssis : deux longerons en U (âme dehors, ailes vers la bande), la sole sous la toile, deux traverses.
    # Tirés de -0,5 à 0,5 : deux modules se suivent sans jour. Le dessus des longerons affleure la toile.
    bm = bmesh.new()
    for s in (-1, 1):
        profil(bm, [(0.44, s * 0.335), (0.598, s * 0.335), (0.598, s * 0.302), (0.586, s * 0.302), (0.586, s * 0.323),
                    (0.452, s * 0.323), (0.452, s * 0.25), (0.44, s * 0.25)], 'x', -0.5, 0.5)
    boite(bm, -0.5, 0.50, -0.302, 0.5, 0.56, 0.302)
    for x in (-0.30, 0.30): boite(bm, x - 0.025, 0.452, -0.323, x + 0.025, 0.50, 0.323)
    vis = bmesh.new()
    for s in (-1, 1):
        for x in (-0.30, 0.30): boulon(vis, 'z', (x, 0.52), s * 0.335, s, 0.013)
    p.objet("Châssis", [(bm, 0.003, 1), (vis, 0, 0)], m_ch)
    # Pieds : un piétement en T renversé par mètre (deux montants sur semelles, patins de mise à niveau, entretoise,
    # traverse). Un seul par module : la ligne reste légère à dessiner, même longue.
    bm = bmesh.new(); ronds = bmesh.new()
    for z in (-0.27, 0.27):
        boite(bm, -0.025, 0.05, z - 0.025, 0.025, 0.44, z + 0.025)
        boite(bm, -0.21, 0.018, z - 0.028, 0.21, 0.052, z + 0.028)
        for x in (-0.17, 0.17): cylindre(ronds, 'y', (x, z), 0.036, 0.0, 0.018, seg=8)
    boite(bm, -0.018, 0.17, -0.245, 0.018, 0.21, 0.245)
    boite(bm, -0.03, 0.41, -0.30, 0.03, 0.44, 0.30)
    p.objet("Pieds", [(bm, 0.004, 1), (ronds, 0, 0)], m_pi, uv=2)
    # Tambours d'extrémité et leurs axes (cachés dans l'usine, où la toile continue d'un module à l'autre)
    bm = bmesh.new()
    for x in (-0.456, 0.456):
        cylindre(bm, 'z', (x, 0.556), 0.040, -0.298, 0.298, seg=20); cylindre(bm, 'z', (x, 0.556), 0.012, -0.345, 0.345, seg=10)
    p.objet("Rouleaux", [(bm, 0.003, 1)], m_ro)
    # Bande : une boucle autour des deux tambours (montrée dans le catalogue ; dans l'usine, la toile la remplace)
    boucle = [(0.456 + 0.044 * math.cos(math.radians(a)), 0.556 + 0.044 * math.sin(math.radians(a))) for a in range(-90, 91, 15)] + \
             [(-0.456 + 0.044 * math.cos(math.radians(a)), 0.556 + 0.044 * math.sin(math.radians(a))) for a in range(90, 271, 15)]
    bm = bmesh.new(); profil(bm, boucle, 'z', -0.30, 0.30)
    p.objet("Bande transporteuse", bm, m_ba, lisse=30)
    # Motoréducteur sur le côté +Z : un seul objet, sa couleur passe au vert quand le moteur tourne
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, 0.34, 0.41, 0.335, 0.47, 0.575, 0.455)                          # réducteur
    boite(bm, 0.19, 0.545, 0.36, 0.28, 0.585, 0.43)                           # boîte à bornes
    cylindre(ronds, 'x', (0.492, 0.395), 0.056, 0.13, 0.34, seg=16)           # carcasse
    for k in range(6): cylindre(ronds, 'x', (0.492, 0.395), 0.066, 0.152 + k * 0.032, 0.160 + k * 0.032, seg=16)   # ailettes
    cylindre(ronds, 'x', (0.492, 0.395), 0.064, 0.085, 0.13, seg=16)          # capot du ventilateur
    cylindre(ronds, 'z', (0.235, 0.565), 0.011, 0.43, 0.452, seg=8)           # presse-étoupe
    cylindre(ronds, 'z', (0.405, 0.492), 0.03, 0.455, 0.47, seg=16)           # palier de sortie
    p.objet("Moteur", [(bm, 0.006, 2), (ronds, 0.003, 1)], m_mo)
    p.ecrire()


# ---------- Vérin ----------
# Posé à côté d'un convoyeur, il pousse vers +X. La caisse est sur la bande (dessus à y = 0,60).
COURSE = 1.15              # course de la tige, comme dans le simulateur (ROD_STROKE)
AY, AZ = 0.74, 0.0         # axe du vérin : la plaque touche les petites caisses comme les grandes

def verin():
    p = Piece("verin")
    m_corps = p.matiere("Corps", ACIER, 0.6, 0.35); m_sup = p.matiere("Support", ANTHRACITE, 0.3, 0.6)
    m_chrome = p.matiere("Tige", CHROME, 0.9, 0.2); m_plaque = p.matiere("Plaque", AMBRE, 0.2, 0.5)
    m_capt = p.matiere("Fin de course", VERT, 0.1, 0.5, emission=(0, 0, 0))
    m_vis = p.matiere("Visserie", ACIER, 0.8, 0.3); m_lai = p.matiere("Raccords", LAITON, 0.8, 0.35); m_tuy = p.matiere("Tuyaux", BLEU_TUYAU, 0.0, 0.5)
    # Support : semelle boulonnée, colonne en caisson, goussets, selle
    bm = bmesh.new()
    boite(bm, -0.40, 0.00, -0.18, 0.10, 0.03, 0.18)
    boite(bm, -0.33, 0.03, -0.07, 0.03, 0.62, 0.07)
    boite(bm, -0.42, 0.62, -0.11, 0.12, 0.64, 0.11)
    for s in (-1, 1):
        profil(bm, [(-0.33, 0.03), (-0.33, 0.30), (-0.39, 0.03)], 'z', s * 0.055, s * 0.067)
        profil(bm, [(0.03, 0.03), (0.09, 0.03), (0.03, 0.30)], 'z', s * 0.055, s * 0.067)
    p.objet("Support", [(bm, 0.005, 2)], m_sup)
    # Corps : tube, deux flasques carrés, nez de guidage, bossages des orifices
    bm = bmesh.new(); ronds = bmesh.new()
    cylindre(ronds, 'x', (AY, AZ), 0.080, -0.43, 0.16, seg=28)
    boite(bm, -0.48, AY - 0.10, -0.10, -0.43, AY + 0.10, 0.10); boite(bm, 0.16, AY - 0.10, -0.10, 0.21, AY + 0.10, 0.10)
    cylindre(ronds, 'x', (AY, AZ), 0.070, 0.21, 0.235, seg=28)
    for x in (-0.455, 0.185): cylindre(ronds, 'y', (x, 0.045), 0.016, AY + 0.10, AY + 0.112, seg=12)
    p.objet("Corps", [(bm, 0.008, 2), (ronds, 0.003, 1)], m_corps)
    # Visserie : quatre tirants et leurs écrous, quatre boulons d'ancrage
    bm = bmesh.new()
    for dy in (-0.078, 0.078):
        for dz in (-0.078, 0.078):
            cylindre(bm, 'x', (AY + dy, AZ + dz), 0.007, -0.48, 0.21, seg=8)
            boulon(bm, 'x', (AY + dy, AZ + dz), -0.48, -1, 0.013, 0.012); boulon(bm, 'x', (AY + dy, AZ + dz), 0.21, 1, 0.013, 0.012)
    for x in (-0.36, 0.06):
        for z in (-0.145, 0.145): boulon(bm, 'y', (x, z), 0.03, 1, 0.014, 0.010)
    p.objet("Visserie", bm, m_vis)
    # Raccords coudés et tuyaux d'air, des deux orifices jusqu'au pied de la colonne
    bm = bmesh.new(); tu = bmesh.new()
    for x, zf in ((-0.455, -0.012), (0.185, 0.012)):
        cylindre(bm, 'y', (x, 0.045), 0.011, AY + 0.112, AY + 0.14, seg=10); boulon(bm, 'y', (x, 0.045), AY + 0.112, 1, 0.015, 0.008)
        cylindre(bm, 'z', (x, AY + 0.14), 0.011, 0.035, 0.075, seg=10)
        tube(tu, arrondi([(x, AY + 0.14, 0.075), (x, AY + 0.14, 0.15), (x, 0.60, 0.15), (-0.15 + zf * 2, 0.50, 0.09), (-0.15 + zf * 2, 0.06, 0.082)], 0.05, 4), 0.0065, seg=6)
    p.objet("Raccords", [(bm, 0.0015, 1)], m_lai); p.objet("Tuyaux", tu, m_tuy)
    # Deux étages télescopiques : l'étage 1 sort de la moitié de la course, la tige de toute la course
    bm = bmesh.new(); cylindre(bm, 'x', (AY, AZ), 0.058, -0.40, 0.25, seg=24); cylindre(bm, 'x', (AY, AZ), 0.066, 0.235, 0.25, seg=24)
    p.objet("Etage 1", [(bm, 0.003, 1)], m_chrome)
    bm = bmesh.new(); cylindre(bm, 'x', (AY, AZ), 0.034, -0.35, 0.40, seg=20); boulon(bm, 'x', (AY, AZ), 0.37, 1, 0.052, 0.03)
    tige = p.objet("Tige", [(bm, 0.003, 1)], m_chrome)
    # Plaque de poussée (elle suit la tige) : tôle épaisse, deux raidisseurs derrière
    bm = bmesh.new(); boite(bm, 0.415, 0.63, -0.17, 0.45, 0.85, 0.17)
    for s in (-1, 1): profil(bm, [(0.33, AY - 0.012), (0.415, AY - 0.012), (0.415, AY + 0.012), (0.33, AY + 0.012)], 'z', s * 0.05, s * 0.14)
    p.objet("Plaque", [(bm, 0.006, 2)], m_plaque, parent=tige)
    # Fins de course : deux détecteurs sur le dessus du corps, avec leur départ de câble (s'allument en vert)
    for nom, x0 in (("Fin de course rentré", -0.38), ("Fin de course sorti", 0.06)):
        bm = bmesh.new(); boite(bm, x0, AY + 0.078, -0.022, x0 + 0.08, AY + 0.118, 0.022)
        cylindre(bm, 'x', (AY + 0.098, 0.0), 0.007, x0 - 0.03, x0, seg=8)
        p.objet(nom, [(bm, 0.004, 1)], m_capt)
    p.ecrire()


# ---------- Arrivée de caisses ----------
def arrivee():
    p = Piece("arrivee")
    m_corps = p.matiere("Caisson", GRIS_BLEU, 0.4, 0.5); m_pied = p.matiere("Pieds", ANTHRACITE, 0.3, 0.6)
    m_noir = p.matiere("Ouverture", NOIR, 0.0, 0.9); m_lam = p.matiere("Lanières", CAOUTCHOUC, 0.0, 0.8)
    m_acier = p.matiere("Acier", ACIER, 0.7, 0.35); m_ambre = p.matiere("Voyant", AMBRE, 0.1, 0.4, emission=(0.6, 0.35, 0.05))
    m_plaque = p.matiere("Plaque", BLANC, 0.1, 0.5)
    CX = -0.01                                                  # le caisson va de x = -0,40 à 0,38
    # Pieds : quatre montants, platines et vérins de mise à niveau, ceinture d'entretoises
    bm = bmesh.new(); ronds = bmesh.new()
    for x in (-0.345, 0.325):
        for z in (-0.345, 0.345):
            boite(bm, x - 0.03, 0.047, z - 0.03, x + 0.03, 0.46, z + 0.03); boite(bm, x - 0.06, 0.035, z - 0.06, x + 0.06, 0.047, z + 0.06)
            cylindre(ronds, 'y', (x, z), 0.012, 0.010, 0.035, seg=6); cylindre(ronds, 'y', (x, z), 0.045, 0.0, 0.012, seg=12)
    for z in (-0.345, 0.345): boite(bm, -0.345, 0.20, z - 0.015, 0.325, 0.24, z + 0.015)
    for x in (-0.345, 0.325): boite(bm, x - 0.015, 0.20, -0.345, x + 0.015, 0.24, 0.345)
    p.objet("Pieds", [(bm, 0.004, 1), (ronds, 0, 0)], m_pied)
    # Caisson aux coins arrondis, socle et ceinture, trémie évasée au-dessus (les caisses y tombent), ouïes d'aération
    bm = bmesh.new()
    profil(bm, contour(0.78, 0.80, 0.045, 4, cx=CX), 'y', 0.46, 1.12)
    profil(bm, contour(0.82, 0.84, 0.06, 4, cx=CX), 'y', 0.44, 0.48)
    profil(bm, contour(0.82, 0.84, 0.06, 4, cx=CX), 'y', 1.10, 1.16)
    paroi(bm, contour(0.80, 0.82, 0.05, 4, cx=CX), contour(0.76, 0.78, 0.035, 4, cx=CX), 1.16, 1.40,
          contour(0.90, 0.94, 0.07, 4, cx=-0.03), contour(0.868, 0.908, 0.056, 4, cx=-0.03))
    for k in range(6): boite(bm, -0.30, 0.56 + k * 0.035, -0.404, -0.08, 0.572 + k * 0.035, -0.396)
    bord = bmesh.new(); tube(bord, [(x, 1.405, z) for (x, z) in contour(0.89, 0.93, 0.07, 5, cx=-0.03)], 0.014, ferme=True, seg=8)
    p.objet("Caisson", [(bm, 0.006, 1), (bord, 0, 0)], m_corps)
    # Bouche de sortie vers +X, au niveau de la bande : fond noir, cadre vissé, lanières souples
    bm = bmesh.new(); boite(bm, 0.378, 0.56, -0.31, 0.386, 1.02, 0.31); p.objet("Ouverture", bm, m_noir)
    bm = bmesh.new()
    for k in range(6):
        z0 = -0.30 + k * 0.1; d = 0.004 if k % 2 else 0.0
        boite(bm, 0.392 + d, 0.615 + (k % 3) * 0.004, z0 + 0.004, 0.396 + d, 1.00, z0 + 0.096)
    p.objet("Lanières", [(bm, 0.0015, 1)], m_lam)
    bm = bmesh.new(); vis = bmesh.new()
    boite(bm, 0.38, 1.00, -0.345, 0.42, 1.055, 0.345); boite(bm, 0.38, 0.515, -0.345, 0.42, 0.56, 0.345)
    boite(bm, 0.38, 0.515, -0.345, 0.42, 1.055, -0.31); boite(bm, 0.38, 0.515, 0.31, 0.42, 1.055, 0.345)
    for y in (0.5375, 1.0275):
        for z in (-0.32, -0.11, 0.11, 0.32): boulon(vis, 'x', (y, z), 0.42, 1, 0.011, 0.007)
    cylindre(vis, 'x', (1.20, 0.30), 0.036, 0.378, 0.392, seg=18)                # collerette du voyant
    p.objet("Cadre de sortie", [(bm, 0.004, 1), (vis, 0, 0)], m_acier)
    # Trappe de visite côté +Z : panneau, charnières, poignée
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, -0.30, 0.58, 0.398, 0.22, 1.02, 0.412)
    for y in (0.66, 0.94): cylindre(ronds, 'y', (-0.30, 0.412), 0.012, y - 0.04, y + 0.04, seg=10)
    tube(ronds, arrondi([(0.15, 0.74, 0.412), (0.15, 0.74, 0.445), (0.15, 0.86, 0.445), (0.15, 0.86, 0.412)], 0.015), 0.008)
    for x in (-0.27, 0.19):
        for y in (0.61, 0.99): boulon(ronds, 'z', (x, y), 0.412, 1, 0.009, 0.005)
    p.objet("Trappe", [(bm, 0.004, 2), (ronds, 0, 0)], m_acier)
    # Voyant de marche (lentille bombée) et plaque signalétique
    bm = bmesh.new(); cylindre(bm, 'x', (1.20, 0.30), 0.028, 0.385, 0.408, seg=18, r1=0.02)
    p.objet("Voyant", [(bm, 0.004, 2)], m_ambre)
    bm = bmesh.new(); boite(bm, -0.25, 0.90, -0.4045, 0.05, 1.02, -0.3995); p.objet("Plaque", bm, m_plaque)
    p.ecrire()


PIECES = {"bac": bac, "convoyeur": convoyeur, "verin": verin, "arrivee": arrivee}

if __name__ == "__main__":
    noms = [a for a in sys.argv[1:] if a in PIECES] or list(PIECES)
    for n in noms: PIECES[n]()
