#!/usr/bin/env python3
"""Pièces de Learn I/O refaites avec Blender (voir blender_outils.py) : bac, convoyeur, vérin, arrivée de caisses,
ascenseur, table tournante, palette, butée, aiguillage, variateur, porte de sécurité, barrière immatérielle,
colonne lumineuse, capteurs.

Mêmes cotes et mêmes noms de noeuds que les anciens modèles : docs/vue3d.js les retrouve sans changement.
Dessus de la bande à y = 0,60 ; rien au-dessus de y = 0,60 dans le passage des caisses (z de -0,30 à 0,30)
ni sur les longerons du convoyeur, qu'une caisse poussée de côté doit pouvoir franchir.

Usage : python3 blender_pieces.py            -> écrit toutes ces pièces dans docs/modeles3d/
        python3 blender_pieces.py bac verin  -> seulement celles-là
"""
import math, sys
import bpy          # avant bmesh : c'est Blender qui l'apporte
import bmesh
from blender_outils import (Piece, boite, cylindre, profil, contour, cercle, paroi, arrondi, tube, boulon,
                            GRIS_BLEU, ACIER, CHROME, AMBRE, ANTHRACITE, VERT, JAUNE, NOIR, BLANC, GRIS, CAOUTCHOUC, LAITON, BLEU_TUYAU,
                            BOIS, ORANGE_MOTEUR, TOLE_CLAIRE, VITRE, GRIS_SOMBRE, ROUGE)

BELT = 0.60


def motoreducteur(bm, ronds, x, y, z, axe, sens=1):
    """Motoréducteur : un réducteur (cube de 13 cm centré en x, y, z) et un moteur à ailettes qui part le long de l'axe.
    bm reçoit ce qui se chanfreine en rond (le réducteur), ronds les cylindres."""
    g = 0.065; boite(bm, x - g, y - g, z - g, x + g, y + g, z + g)
    c = {'x': (y, z), 'y': (x, z), 'z': (x, y)}[axe]; a = {'x': x, 'y': y, 'z': z}[axe]
    A = lambda d: a + sens * d
    cylindre(ronds, axe, c, 0.050, A(0.065), A(0.25), seg=16)
    for i in range(5): cylindre(ronds, axe, c, 0.060, A(0.085 + i * 0.033), A(0.093 + i * 0.033), seg=16)
    cylindre(ronds, axe, c, 0.058, A(0.25), A(0.295), seg=16)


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


# ---------- Ascenseur ----------
def ascenseur():
    p = Piece("ascenseur")
    m_mont = p.matiere("Montants", GRIS_BLEU, 0.4, 0.5); m_noir = p.matiere("Socle", ANTHRACITE, 0.3, 0.6)
    m_plat = p.matiere("Plateau", TOLE_CLAIRE, 0.6, 0.4); m_bande = p.matiere("Bande", (0.055, 0.065, 0.075), 0.0, 0.9)
    m_garde = p.matiere("Garde-corps", JAUNE, 0.2, 0.5); m_mot = p.matiere("Moteur", ORANGE_MOTEUR, 0.3, 0.5)
    m_chaine = p.matiere("Chaîne", (0.25, 0.27, 0.30), 0.8, 0.4)
    # Socle : deux semelles, quatre platines sous les montants, boulons d'ancrage
    bm = bmesh.new(); vis = bmesh.new()
    for s in (-1, 1):
        boite(bm, -0.49, 0, s * 0.44 - 0.05, 0.49, 0.03, s * 0.44 + 0.05)
        for x in (-0.45, 0.45): boite(bm, x - 0.049, 0, s * 0.45 - 0.049, x + 0.049, 0.036, s * 0.45 + 0.049)   # dans le mètre de la pièce
        for x in (-0.25, 0.0, 0.25): boulon(vis, 'y', (x, s * 0.44), 0.03, 1, 0.013, 0.009)
    p.objet("Socle", [(bm, 0.005, 1), (vis, 0, 0)], m_noir)
    # Montants et chaînes d'un mètre : la vue 3D les étire à la hauteur de l'ascenseur (échelle Y), d'où des formes droites
    bm = bmesh.new()
    for x in (-0.45, 0.45):
        for z in (-0.45, 0.45): boite(bm, x - 0.03, 0, z - 0.03, x + 0.03, 1.0, z + 0.03)
    p.objet("Montants", [(bm, 0.006, 1)], m_mont)
    bm = bmesh.new()
    for x in (-0.41, 0.41):
        for z in (-0.45, 0.45):
            for d in (-0.0065, 0.0065): boite(bm, x + d - 0.0025, 0, z - 0.007, x + d + 0.0025, 1.0, z + 0.007)
    p.objet("Chaînes", bm, m_chaine)
    # Traverse d'étage (reprise à chaque étage par la vue 3D) : deux lisses et leurs goussets
    bm = bmesh.new()
    for z in (-0.45, 0.45):
        boite(bm, -0.42, -0.025, z - 0.02, 0.42, 0.025, z + 0.02)
        for s in (-1, 1): profil(bm, [(s * 0.42, -0.025), (s * 0.42, -0.12), (s * 0.33, -0.025)], 'z', z - 0.006, z + 0.006)
    p.objet("Traverse", [(bm, 0.004, 1)], m_mont)
    # Tête (posée en haut par la vue 3D) : cadre ouvert, aucun plafond au-dessus des caisses ; roues de chaîne, arbre, paliers
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, -0.48, 0, -0.48, 0.48, 0.06, -0.40); boite(bm, -0.48, 0, 0.40, 0.48, 0.06, 0.48)
    boite(bm, -0.48, 0, -0.40, -0.40, 0.06, 0.40); boite(bm, 0.40, 0, -0.40, 0.48, 0.06, 0.40)
    for x in (-0.41, 0.41):
        for s in (-1, 1):
            cylindre(ronds, 'z', (x, -0.03), 0.05, s * 0.435, s * 0.465, seg=12); cylindre(ronds, 'z', (x, -0.03), 0.022, s * 0.42, s * 0.48, seg=10)
            boite(bm, x - 0.03, -0.055, s * 0.40 - 0.012, x + 0.03, 0.0, s * 0.40 + 0.012)
    for x in (-0.41, 0.41): cylindre(ronds, 'z', (x, -0.03), 0.013, -0.47, 0.47, seg=8)
    p.objet("Tête", [(bm, 0.005, 1), (ronds, 0, 0)], m_mont)
    # Motoréducteur sur le bord du cadre, hors du passage des caisses (posé en haut par la vue 3D)
    bm = bmesh.new(); ronds = bmesh.new(); motoreducteur(bm, ronds, 0.40, 0.125, 0.0, 'z', 1)
    boite(bm, 0.36, 0.19, 0.10, 0.44, 0.225, 0.19)
    p.objet("Moteur", [(bm, 0.006, 2), (ronds, 0.003, 1)], m_mot)
    # Plateau (monte et descend) : châssis, petite bande, garde-corps. Son repère : dessus de la bande moins 0,04.
    plateau = p.vide("Plateau", (0, BELT - 0.04, 0))
    bm = bmesh.new()
    boite(bm, -0.42, -0.08, -0.40, 0.42, 0.0, 0.40); boite(bm, -0.44, -0.10, -0.42, 0.44, -0.08, 0.42)
    for x in (-0.41, 0.41):
        for s in (-1, 1): boite(bm, x - 0.012, -0.10, s * 0.42, x + 0.012, 0.03, s * 0.462)          # attaches des chaînes
    p.objet("Châssis du plateau", [(bm, 0.004, 1)], m_plat, parent=plateau, uv=8)
    boucle = [(0.37 + 0.04 * math.cos(math.radians(a)), 0.04 * math.sin(math.radians(a))) for a in range(-90, 91, 18)] + \
             [(-0.37 + 0.04 * math.cos(math.radians(a)), 0.04 * math.sin(math.radians(a))) for a in range(90, 271, 18)]
    bm = bmesh.new(); profil(bm, boucle, 'z', -0.30, 0.30)
    p.objet("Bande du plateau", bm, m_bande, parent=plateau, lisse=30)
    bm = bmesh.new(); tu = bmesh.new()
    for s in (-1, 1):
        boite(bm, -0.41, 0.0, s * 0.362, 0.41, 0.06, s * 0.37)
        tube(tu, arrondi([(-0.40, 0.0, s * 0.385), (-0.40, 0.095, s * 0.385), (0.40, 0.095, s * 0.385), (0.40, 0.0, s * 0.385)], 0.035), 0.011)
        for x in (-0.135, 0.135): cylindre(tu, 'y', (x, s * 0.385), 0.008, 0.0, 0.095, seg=6)
    p.objet("Garde-corps", [(bm, 0.002, 1), (tu, 0, 0)], m_garde, parent=plateau)
    p.ecrire()


# ---------- Table tournante ----------
def table():
    p = Piece("table")
    m_socle = p.matiere("Socle", ANTHRACITE, 0.3, 0.6); m_jupe = p.matiere("Jupe", GRIS_BLEU, 0.4, 0.5)
    m_plat = p.matiere("Plateau", TOLE_CLAIRE, 0.6, 0.4); m_roul = p.matiere("Rouleaux", ACIER, 0.7, 0.3)
    m_fl = p.matiere("Flèche", BLANC, 0.0, 0.5); m_mot = p.matiere("Moteur", ORANGE_MOTEUR, 0.3, 0.5)
    # Socle : bride boulonnée au sol, fût, couronne, quatre goussets
    ronds = bmesh.new(); bm = bmesh.new(); vis = bmesh.new()
    cylindre(ronds, 'y', (0, 0), 0.44, 0.0, 0.025, seg=32); cylindre(ronds, 'y', (0, 0), 0.30, 0.025, 0.40, seg=32)
    cylindre(ronds, 'y', (0, 0), 0.34, 0.40, 0.44, seg=32)
    for s in (-1, 1):
        profil(bm, [(s * 0.30, 0.025), (s * 0.42, 0.025), (s * 0.30, 0.22)], 'z', -0.008, 0.008)
        profil(bm, [(0.025, s * 0.30), (0.025, s * 0.42), (0.22, s * 0.30)], 'x', -0.008, 0.008)
    for k in range(8):
        a = math.radians(22.5 + 45 * k); boulon(vis, 'y', (0.385 * math.cos(a), 0.385 * math.sin(a)), 0.025, 1, 0.014, 0.01)
    p.objet("Socle", [(ronds, 0.004, 1), (bm, 0.002, 1), (vis, 0, 0)], m_socle)
    # Jupe : couronne fixe sous le plateau, et ses vis
    bm = bmesh.new(); vis = bmesh.new(); paroi(bm, cercle(0.42, 36), cercle(0.36, 36), 0.40, 0.48)
    for k in range(8):
        a = math.radians(45 * k); boulon(vis, 'y', (0.39 * math.cos(a), 0.39 * math.sin(a)), 0.48, 1, 0.011, 0.007)
    p.objet("Jupe", [(bm, 0.004, 1), (vis, 0, 0)], m_jupe)
    # Motoréducteur au pied du fût, et son renvoi
    bm = bmesh.new(); ronds = bmesh.new(); motoreducteur(bm, ronds, 0.25, 0.11, -0.40, 'x', -1)
    boite(bm, 0.20, 0.07, -0.34, 0.30, 0.15, -0.27)
    p.objet("Moteur", [(bm, 0.006, 2), (ronds, 0.003, 1)], m_mot)
    # Plateau tournant : carré à rouleaux ; son repère est au centre, à y = 0,56
    plateau = p.vide("Plateau", (0, BELT - 0.04, 0))
    bm = bmesh.new(); profil(bm, contour(0.90, 0.90, 0.02, 2), 'y', -0.08, -0.03)
    for s in (-1, 1):
        profil(bm, [(-0.03, s * 0.45), (0.038, s * 0.45), (0.038, s * 0.385), (0.026, s * 0.385), (0.026, s * 0.438), (-0.03, s * 0.438)], 'x', -0.45, 0.45)
    p.objet("Plateau tournant", [(bm, 0.004, 1)], m_plat, parent=plateau, uv=8)
    bm = bmesh.new()
    for k in range(9):
        x = -0.40 + k * 0.1; cylindre(bm, 'z', (x, 0.0), 0.035, -0.37, 0.37, seg=14); cylindre(bm, 'z', (x, 0.0), 0.008, -0.386, 0.386, seg=6)
    p.objet("Rouleaux du plateau", bm, m_roul, parent=plateau)
    # Flèches sur les deux rives : elles montrent le sens du plateau
    bm = bmesh.new()
    for s in (-1, 1):
        z = s * 0.4175
        profil(bm, [(-0.12, z - 0.008), (0.04, z - 0.008), (0.04, z - 0.022), (0.12, z), (0.04, z + 0.022), (0.04, z + 0.008), (-0.12, z + 0.008)], 'y', 0.038, 0.041)
    p.objet("Flèche", bm, m_fl, parent=plateau)
    p.ecrire()


# ---------- Palette (palettiseur) ----------
def palette():
    p = Piece("palette")
    m_bois = p.matiere("Bois", BOIS, 0.0, 0.85)
    bm = bmesh.new()
    for z in (-0.38, 0, 0.38): boite(bm, -0.44, 0, z - 0.05, 0.44, 0.025, z + 0.05)                       # semelles
    for x in (-0.38, 0, 0.38):
        for z in (-0.38, 0, 0.38): boite(bm, x - 0.06, 0.025, z - 0.05, x + 0.06, 0.103, z + 0.05)       # dés
        boite(bm, x - 0.06, 0.103, -0.44, x + 0.06, 0.126, 0.44)                                        # traverses
    for z, l in ((-0.38, 0.07), (-0.19, 0.05), (0, 0.07), (0.19, 0.05), (0.38, 0.07)):
        boite(bm, -0.45, 0.126, z - l, 0.45, 0.15, z + l)                                               # planches du dessus
    # La texture de bois de la vue 3D est une planche d'images, pas un motif qui se répète : on vise sa bande de
    # planche unie (colonnes 0,53 à 0,93, lignes 0,288 à 0,323). Le fil court le long de X ; la teinte varie d'une planche à l'autre.
    def bois(x, y, z, axe):
        le_long = z if axe == 'x' else x
        en_travers = y if axe == 'z' else z if axe == 'y' else y
        k = (en_travers / 0.15) if axe != 'y' else (en_travers + 0.45) / 0.9
        return (0.53 + (le_long + 0.45) / 0.9 * 0.40, 0.288 + min(1.0, max(0.0, k)) * 0.035)
    p.objet("Palette", [(bm, 0.004, 1)], m_bois, uv_fn=bois)
    p.ecrire()


# ---------- Butée ----------
def butee():
    p = Piece("butee")
    m_p = p.matiere("Supports", ANTHRACITE, 0.3, 0.6); m_v = p.matiere("Vérins", ACIER, 0.7, 0.35)
    m_j = p.matiere("Lame", JAUNE, 0.2, 0.5); m_n = p.matiere("Lame rayures", NOIR, 0.2, 0.6); m_c = p.matiere("Tiges", CHROME, 0.9, 0.2)
    # Supports : deux poteaux sur platines boulonnées, de part et d'autre de la bande, avec leurs goussets
    bm = bmesh.new(); vis = bmesh.new()
    for s in (-1, 1):
        z = s * 0.37
        boite(bm, -0.03, 0.012, z - 0.03, 0.03, 0.62, z + 0.03); boite(bm, -0.09, 0, z - 0.06, 0.09, 0.014, z + 0.06)
        for k in (-1, 1):
            profil(bm, [(k * 0.03, 0.014), (k * 0.085, 0.014), (k * 0.03, 0.14)], 'z', z - 0.005, z + 0.005)
            boulon(vis, 'y', (k * 0.068, z + s * 0.035), 0.014, 1, 0.011, 0.008)
    p.objet("Supports", [(bm, 0.004, 1), (vis, 0, 0)], m_p)
    # Vérins : un petit vérin pneumatique sur la face de chaque poteau
    ronds = bmesh.new(); bm = bmesh.new()
    for s in (-1, 1):
        z = s * 0.37
        cylindre(ronds, 'y', (0.058, z), 0.026, 0.30, 0.49, seg=14)
        boite(bm, 0.03, 0.285, z - 0.03, 0.088, 0.305, z + 0.03); boite(bm, 0.03, 0.485, z - 0.03, 0.088, 0.505, z + 0.03)
    p.objet("Vérins", [(ronds, 0, 0), (bm, 0.003, 1)], m_v)
    # Lame (monte de 0,50 à 0,72) : huit bandes jaunes et noires, ses deux équerres et les tiges des vérins
    lame = p.vide("Lame", (0, 0.50, 0))
    j = bmesh.new(); n = bmesh.new(); pas = 0.66 / 8
    for k in range(8): boite(j if k % 2 == 0 else n, -0.02, -0.06, -0.33 + k * pas, 0.02, 0.06, -0.33 + (k + 1) * pas)
    for s in (-1, 1): boite(j, -0.025, -0.065, s * 0.33, 0.085, -0.02, s * 0.33 + s * 0.012)
    p.objet("Lame jaune", j, m_j, parent=lame); p.objet("Lame noire", n, m_n, parent=lame)
    bm = bmesh.new()
    for s in (-1, 1): cylindre(bm, 'y', (0.058, s * 0.37), 0.011, -0.215, -0.02, seg=8); boite(bm, 0.04, -0.045, s * 0.342, 0.076, -0.02, s * 0.395)
    p.objet("Tiges de lame", bm, m_c, parent=lame)
    p.ecrire()


# ---------- Aiguillage ----------
def aiguillage():
    p = Piece("aiguillage")
    PX, PZ = -0.42, -0.42            # pivot au coin d'entrée, côté droit ; la vue 3D retourne le modèle pour un aiguillage à gauche
    m_p = p.matiere("Poteau", ANTHRACITE, 0.3, 0.6); m_mot = p.matiere("Moteur", ORANGE_MOTEUR, 0.3, 0.5)
    m_b = p.matiere("Bras", JAUNE, 0.2, 0.5); m_c = p.matiere("Bord caoutchouc", CAOUTCHOUC, 0.0, 0.8)
    # Poteau : bride boulonnée, fût, palier sous le bras
    ronds = bmesh.new(); vis = bmesh.new()
    cylindre(ronds, 'y', (PX, PZ), 0.078, 0.0, 0.018, seg=20); cylindre(ronds, 'y', (PX, PZ), 0.045, 0.018, BELT + 0.02, seg=20)
    cylindre(ronds, 'y', (PX, PZ), 0.058, BELT - 0.04, BELT + 0.022, seg=20)
    for k in range(4):
        a = math.radians(45 + 90 * k); boulon(vis, 'y', (PX + 0.06 * math.cos(a), PZ + 0.06 * math.sin(a)), 0.018, 1, 0.011, 0.008)
    p.objet("Poteau", [(ronds, 0.003, 1), (vis, 0, 0)], m_p)
    # Motoréducteur vertical au-dessus du pivot
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, PX - 0.065, BELT + 0.12, PZ - 0.065, PX + 0.065, BELT + 0.185, PZ + 0.065)
    cylindre(ronds, 'y', (PX, PZ), 0.028, BELT + 0.022, BELT + 0.12, seg=12)
    cylindre(ronds, 'y', (PX, PZ), 0.048, BELT + 0.185, BELT + 0.30, seg=16)
    for i in range(4): cylindre(ronds, 'y', (PX, PZ), 0.057, BELT + 0.20 + i * 0.024, BELT + 0.207 + i * 0.024, seg=16)
    cylindre(ronds, 'y', (PX, PZ), 0.055, BELT + 0.30, BELT + 0.325, seg=16)
    p.objet("Moteur", [(bm, 0.006, 2), (ronds, 0.003, 1)], m_mot)
    # Bras (pivote de 0 à -45°) : moyeu, palette raidie, bord en caoutchouc du côté des caisses
    bras = p.vide("Bras", (PX, BELT + 0.07, PZ))
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, 0.0, -0.045, -0.018, 0.79, 0.045, 0.018); boite(bm, 0.03, -0.012, -0.03, 0.70, 0.012, -0.018)
    cylindre(ronds, 'y', (0, 0), 0.05, -0.05, 0.05, seg=18); cylindre(ronds, 'y', (0.79, 0), 0.018, -0.045, 0.045, seg=10)
    p.objet("Palette du bras", [(bm, 0.004, 1), (ronds, 0.003, 1)], m_b, parent=bras)
    bm = bmesh.new(); boite(bm, 0.05, -0.04, 0.018, 0.79, 0.04, 0.034)
    p.objet("Bord du bras", [(bm, 0.004, 2)], m_c, parent=bras)
    p.ecrire()


# ---------- Variateur ----------
def variateur():
    p = Piece("variateur")
    Z = 0.43                                    # à côté de la bande, face avant vers la bande (-Z)
    m_p = p.matiere("Poteau", ANTHRACITE, 0.3, 0.6); m_b = p.matiere("Boîtier", AMBRE, 0.2, 0.5)
    m_n = p.matiere("Face", NOIR, 0.1, 0.6); m_e = p.matiere("Afficheur", (0.25, 0.85, 0.55), 0.0, 0.3, emission=(0.1, 0.5, 0.25))
    m_a = p.matiere("Radiateur", ACIER, 0.7, 0.35); m_d = p.matiere("Pictogramme", JAUNE, 0.0, 0.5)
    # Poteau sur platine boulonnée, et les câbles qui descendent au sol
    bm = bmesh.new(); vis = bmesh.new()
    boite(bm, -0.02, 0.012, Z - 0.02, 0.02, 0.56, Z + 0.02); boite(bm, -0.065, 0, Z - 0.065, 0.065, 0.014, Z + 0.065)
    for a in (-0.045, 0.045):
        for b in (-0.045, 0.045): boulon(vis, 'y', (a, Z + b), 0.014, 1, 0.009, 0.007)
    p.objet("Poteau", [(bm, 0.004, 1), (vis, 0, 0)], m_p)
    # Boîtier (sa couleur dit l'état du variateur) : coffret aux arêtes adoucies, capot du haut ajouré
    bm = bmesh.new(); fentes = bmesh.new()
    boite(bm, -0.15, 0.55, Z - 0.06, 0.15, 1.05, Z + 0.06)
    for k in range(7): boite(fentes, -0.105 + k * 0.035, 1.05, Z - 0.04, -0.085 + k * 0.035, 1.056, Z + 0.04)
    p.objet("Boîtier", [(bm, 0.008, 2), (fentes, 0, 0)], m_b)
    # Face avant : pupitre noir, six touches, bouton de réglage
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, -0.11, 0.70, Z - 0.066, 0.11, 0.98, Z - 0.06)
    for c in range(3):
        for r in range(2): boite(bm, -0.085 + c * 0.045, 0.725 + r * 0.045, Z - 0.073, -0.05 + c * 0.045, 0.76 + r * 0.045, Z - 0.066)
    cylindre(ronds, 'z', (0.075, 0.765), 0.022, Z - 0.066, Z - 0.082, seg=14)
    p.objet("Face", [(bm, 0.002, 1), (ronds, 0.003, 1)], m_n)
    bm = bmesh.new(); boite(bm, -0.085, 0.855, Z - 0.0685, 0.085, 0.945, Z - 0.066); p.objet("Afficheur", bm, m_e)
    # Radiateur à ailettes au dos, pictogramme d'avertissement, presse-étoupes et câbles
    bm = bmesh.new()
    for k in range(9): boite(bm, -0.13 + k * 0.032, 0.58, Z + 0.06, -0.12 + k * 0.032, 1.02, Z + 0.068)   # le dos reste dans le mètre de la pièce
    p.objet("Radiateur", bm, m_a)
    bm = bmesh.new(); profil(bm, [(0.06, 0.995), (0.12, 0.995), (0.09, 1.04)], 'z', Z - 0.064, Z - 0.06); p.objet("Pictogramme", bm, m_d)
    bm = bmesh.new(); tu = bmesh.new()
    for x in (-0.08, 0.0, 0.08):
        cylindre(bm, 'y', (x, Z), 0.015, 0.515, 0.55, seg=6)
        if x: tube(tu, arrondi([(x, 0.515, Z), (x, 0.30, Z), (x * 0.45, 0.10, Z - 0.035), (x * 0.45, 0.014, Z - 0.035)], 0.06), 0.008, seg=6)
    p.objet("Presse-étoupes", [(bm, 0, 0), (tu, 0, 0)], m_n)
    p.ecrire()


# ---------- Porte de sécurité ----------
def porte():
    p = Piece("porte")
    m_c = p.matiere("Cadre", GRIS_SOMBRE, 0.3, 0.6); m_j = p.matiere("Battant", JAUNE, 0.2, 0.5)
    m_g = p.matiere("Grillage", (0.60, 0.64, 0.70), 0.5, 0.5, alpha=0.55); m_s = p.matiere("Interrupteur", ROUGE, 0.2, 0.5)
    m_v = p.matiere("Verrou", (0.13, 0.17, 0.24), 0.4, 0.45); m_pe = p.matiere("Pêne", CHROME, 0.9, 0.25)
    m_l = p.matiere("Voyant verrou", ROUGE, 0.0, 0.35)
    # Cadre : deux montants sur platines boulonnées, linteau, deux charnières côté -Z
    bm = bmesh.new(); ronds = bmesh.new()
    for s in (-1, 1):                                   # montants de z = 0,45 à 0,50 : tout reste dans le mètre de la pièce
        boite(bm, 0.42, 0.012, s * 0.475 - 0.025, 0.48, 1.65, s * 0.475 + 0.025)
        boite(bm, 0.385, 0, min(s * 0.415, s * 0.499), 0.499, 0.014, max(s * 0.415, s * 0.499))
        boulon(ronds, 'y', (0.402, s * 0.475), 0.014, 1, 0.009, 0.007); boulon(ronds, 'y', (0.45, s * 0.432), 0.014, 1, 0.009, 0.007)
    boite(bm, 0.42, 1.60, -0.50, 0.48, 1.66, 0.50)
    for y in (0.30, 1.20): cylindre(ronds, 'y', (0.45, -0.45), 0.02, y - 0.05, y + 0.05, seg=10)
    p.objet("Cadre", [(bm, 0.005, 1), (ronds, 0, 0)], m_c)
    # Interrupteur de sécurité : boîtier rouge sous le linteau, dans le plan de la porte (rien ne dépasse de la pièce) ;
    # il reçoit par-dessous la languette du battant
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, 0.424, 1.475, 0.335, 0.476, 1.60, 0.445)
    cylindre(ronds, 'z', (0.45, 1.54), 0.011, 0.445, 0.462, seg=8)
    p.objet("Interrupteur", [(bm, 0.004, 2), (ronds, 0, 0)], m_s)
    # Battant : charnière en (0,45 ; -0,45), il s'ouvre de -90° vers l'intérieur. Cadre en tube, lisse, poignée.
    battant = p.vide("Battant", (0.45, 0, -0.45))
    bm = bmesh.new(); tu = bmesh.new()
    boite(bm, -0.018, 0.08, 0.0, 0.018, 0.12, 0.90); boite(bm, -0.018, 1.38, 0.0, 0.018, 1.42, 0.90)
    boite(bm, -0.018, 0.12, 0.0, 0.018, 1.38, 0.04); boite(bm, -0.018, 0.12, 0.86, 0.018, 1.38, 0.90)
    boite(bm, -0.014, 0.70, 0.04, 0.014, 0.74, 0.86)
    tube(tu, arrondi([(-0.018, 0.96, 0.80), (-0.06, 0.96, 0.80), (-0.06, 1.12, 0.80), (-0.018, 1.12, 0.80)], 0.02), 0.009, seg=6)
    boite(bm, -0.006, 1.42, 0.83, 0.006, 1.49, 0.86)                                   # languette de l'interrupteur
    p.objet("Cadre du battant", [(bm, 0.005, 1), (tu, 0, 0)], m_j, parent=battant)
    bm = bmesh.new(); boite(bm, -0.004, 0.12, 0.04, 0.004, 1.38, 0.86)
    for k in range(10): boite(bm, -0.008, 0.12, 0.04 + k * 0.0911, 0.008, 1.38, 0.046 + k * 0.0911)
    for k in range(13): boite(bm, -0.008, 0.12 + k * 0.105, 0.04, 0.008, 0.126 + k * 0.105, 0.86)
    p.objet("Grillage", bm, m_g, parent=battant)
    # Verrou (porte à verrou seulement, caché sinon) : boîtier à électroaimant sous le linteau, à côté de l'interrupteur ;
    # son pêne descend dans le haut du battant ; voyant sur la face extérieure
    verrou = p.vide("Verrou")
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, 0.42, 1.465, 0.16, 0.48, 1.60, 0.31); cylindre(ronds, 'x', (1.535, 0.235), 0.021, 0.48, 0.484, seg=14)
    for z in (0.18, 0.29): boulon(ronds, 'x', (1.575, z), 0.48, 1, 0.007, 0.004)
    p.objet("Boîtier du verrou", [(bm, 0.005, 2), (ronds, 0, 0)], m_v, parent=verrou)
    bm = bmesh.new(); boite(bm, 0.438, 1.395, 0.218, 0.462, 1.47, 0.252); p.objet("Pêne", [(bm, 0.003, 1)], m_pe, parent=verrou)
    bm = bmesh.new(); cylindre(bm, 'x', (1.535, 0.235), 0.015, 0.484, 0.49, seg=14); p.objet("Voyant verrou", bm, m_l, parent=verrou)
    p.ecrire()


# ---------- Barrière immatérielle ----------
def immaterielle():
    """Deux colonnes au bord +X de la pièce (émetteur côté -Z, récepteur côté +Z) et leurs faisceaux."""
    p = Piece("immaterielle")
    m_c = p.matiere("Colonne", GRIS_SOMBRE, 0.3, 0.6); m_s = p.matiere("Platine", ACIER, 0.7, 0.35)
    m_j = p.matiere("Boîtier", JAUNE, 0.2, 0.5); m_n = p.matiere("Embouts", NOIR, 0.2, 0.6)
    m_f = p.matiere("Fenêtre", (0.03, 0.04, 0.05), 0.1, 0.15); m_k = p.matiere("Câble", CAOUTCHOUC, 0.0, 0.8)
    m_voy = p.matiere("Voyant barrière", VERT, 0.0, 0.35); m_fx = p.matiere("Faisceaux", (1.0, 0.25, 0.20), 0.0, 0.4, alpha=0.45)
    X, Y0, Y1 = 0.45, 0.16, 1.54
    col, plat, vis, boi, emb, fen, cab, voy = (bmesh.new() for _ in range(8))
    for sz in (-1, 1):
        z = 0.455 * sz; zi = z - sz * 0.02          # axe de la colonne ; sa face tournée vers l'autre colonne
        boite(col, X - 0.02, 0.012, z - 0.02, X + 0.02, 1.62, z + 0.02); boite(col, X - 0.025, 1.62, z - 0.025, X + 0.025, 1.634, z + 0.025)
        boite(plat, X - 0.07, 0, min(z - sz * 0.07, z + sz * 0.044), X + 0.049, 0.012, max(z - sz * 0.07, z + sz * 0.044))   # dans le mètre de la pièce
        for a in (-0.052, 0.034):
            for b in (-0.052, 0.03): boulon(vis, 'y', (X + a, z + sz * b), 0.012, 1, 0.008, 0.006)
        for y in (0.22, 0.83, 1.45): boite(plat, X - 0.03, y, min(zi, zi - sz * 0.012), X + 0.03, y + 0.03, max(zi, zi - sz * 0.012))
        za, zb = sorted((zi - sz * 0.012, zi - sz * 0.052)); zc = (za + zb) / 2
        boite(boi, X - 0.022, Y0, za, X + 0.022, Y1, zb)
        boite(emb, X - 0.024, Y0 - 0.03, za - 0.002, X + 0.024, Y0, zb + 0.002); boite(emb, X - 0.024, Y1, za - 0.002, X + 0.024, Y1 + 0.03, zb + 0.002)
        cylindre(emb, 'y', (X, zc), 0.011, Y0 - 0.055, Y0 - 0.03, seg=8)
        zf = zi - sz * 0.052
        boite(fen, X - 0.013, Y0 + 0.02, min(zf, zf - sz * 0.003), X + 0.013, Y1 - 0.02, max(zf, zf - sz * 0.003))
        tube(cab, arrondi([(X, Y0 - 0.055, zc), (X, 0.06, zc), (X - 0.05, 0.02, zc), (X - 0.05, 0.012, z)], 0.03), 0.006, seg=6)
        for k in range(2 if sz > 0 else 1): cylindre(voy, 'x', (Y1 - 0.05 - k * 0.035, zf + sz * 0.02), 0.008, X + 0.022, X + 0.027, seg=10)
    p.objet("Colonnes", [(col, 0.004, 1)], m_c); p.objet("Platines", [(plat, 0.003, 1), (vis, 0, 0)], m_s)
    p.objet("Boîtiers", [(boi, 0.005, 2)], m_j); p.objet("Embouts", [(emb, 0.003, 1)], m_n)
    p.objet("Fenêtres", fen, m_f); p.objet("Câbles", cab, m_k)
    # Voyants d'état et faisceaux (un tous les 8 cm) : la vue 3D les fait changer par leur matière
    p.objet("Voyant barrière", voy, m_voy)
    bm = bmesh.new()
    for k in range(17): cylindre(bm, 'z', (X, Y0 + 0.06 + k * 0.08), 0.004, -0.40, 0.40, seg=6)
    p.objet("Faisceaux", bm, m_fx)
    p.ecrire()


# ---------- Colonne lumineuse ----------
def colonne():
    p = Piece("colonne")
    m_n = p.matiere("Socle", NOIR, 0.2, 0.6); m_a = p.matiere("Mât", CHROME, 0.9, 0.25); m_s = p.matiere("Séparations", (0.20, 0.22, 0.25), 0.3, 0.5)
    # Socle : platine aux coins arrondis, quatre vis, embase du mât
    bm = bmesh.new(); ronds = bmesh.new(); vis = bmesh.new()
    profil(bm, contour(0.30, 0.30, 0.04, 3), 'y', 0, 0.03)
    cylindre(ronds, 'y', (0, 0), 0.055, 0.03, 0.10, seg=20, r1=0.04)
    for a in (-0.105, 0.105):
        for b in (-0.105, 0.105): boulon(vis, 'y', (a, b), 0.03, 1, 0.011, 0.007)
    p.objet("Socle", [(bm, 0.004, 1), (ronds, 0.003, 1), (vis, 0, 0)], m_n)
    bm = bmesh.new(); cylindre(bm, 'y', (0, 0), 0.022, 0.10, 1.34, seg=14); cylindre(bm, 'y', (0, 0), 0.034, 1.30, 1.335, seg=14)
    p.objet("Mât", [(bm, 0.003, 1)], m_a)
    # Trois feux et la sonnerie, séparés par des bagues ; chapeau bombé
    bm = bmesh.new()
    for y in (1.33, 1.50, 1.67, 1.84): cylindre(bm, 'y', (0, 0), 0.08, y, y + 0.012, seg=18)
    cylindre(bm, 'y', (0, 0), 0.08, 2.02, 2.05, seg=18, r1=0.055)
    p.objet("Séparations", [(bm, 0.003, 1)], m_s)
    for nom, rgb, y in (("Feu vert", (0.30, 0.80, 0.50), 1.342), ("Feu orange", (0.95, 0.64, 0.23), 1.512), ("Feu rouge", (1.0, 0.42, 0.37), 1.682)):
        bm = bmesh.new(); cylindre(bm, 'y', (0, 0), 0.074, y, y + 0.158, seg=18)
        for k in range(2): cylindre(bm, 'y', (0, 0), 0.0765, y + 0.045 + k * 0.06, y + 0.053 + k * 0.06, seg=18)   # stries de la lentille
        p.objet(nom, bm, p.matiere(nom, rgb, 0.0, 0.35, alpha=0.9))
    bm = bmesh.new(); cylindre(bm, 'y', (0, 0), 0.074, 1.852, 2.02, seg=18)
    for k in range(5): cylindre(bm, 'y', (0, 0), 0.078, 1.87 + k * 0.03, 1.88 + k * 0.03, seg=18)
    p.objet("Sonnerie", bm, p.matiere("Sonnerie", GRIS_SOMBRE, 0.3, 0.6))
    p.ecrire()


# ---------- Capteurs (éléments repris un à un par la vue 3D) ----------
def capteurs():
    p = Piece("capteurs")
    m_p = p.matiere("Poteau", (0.20, 0.22, 0.25), 0.4, 0.5); m_s = p.matiere("Support", ACIER, 0.7, 0.35)
    m_h = p.matiere("Boîtier capteur", (0.23, 0.26, 0.30), 0.2, 0.5); m_l = p.matiere("Lentille", VITRE, 0.1, 0.1)
    m_i = p.matiere("Tête inductive", (0.55, 0.60, 0.66), 0.8, 0.3); m_ib = p.matiere("Bout inductif", (0.30, 0.55, 0.95), 0.1, 0.4)
    m_r = p.matiere("Réflecteur", (0.85, 0.20, 0.15), 0.1, 0.3); m_las = p.matiere("Boîtier laser", JAUNE, 0.2, 0.5); m_n = p.matiere("Cadre noir", NOIR, 0.2, 0.6)
    # Poteau d'un mètre (la vue 3D l'étire à la hauteur voulue : forme droite) et son pied boulonné
    bm = bmesh.new(); boite(bm, -0.02, 0, -0.02, 0.02, 1.0, 0.02); p.objet("Poteau", [(bm, 0.004, 1)], m_p)
    bm = bmesh.new(); vis = bmesh.new(); boite(bm, -0.05, 0, -0.05, 0.05, 0.012, 0.05)
    for a in (-0.035, 0.035):
        for b in (-0.035, 0.035): boulon(vis, 'y', (a, b), 0.012, 1, 0.008, 0.006)
    p.objet("Pied", [(bm, 0.003, 1), (vis, 0, 0)], m_s)
    # Têtes : origine au point de fixation sur le poteau ; elles regardent vers -Z (vers la bande)
    bm = bmesh.new(); vis = bmesh.new()
    boite(bm, -0.025, -0.03, -0.045, 0.025, 0.03, -0.02); boite(bm, -0.025, -0.03, -0.025, 0.025, -0.022, 0.02)
    boulon(vis, 'y', (0, 0.0), -0.022, 1, 0.007, 0.005)
    p.objet("Équerre", [(bm, 0.002, 1), (vis, 0, 0)], m_s)
    tete = p.vide("Tête optique")
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, -0.025, -0.04, -0.095, 0.025, 0.04, -0.045)
    cylindre(ronds, 'z', (0, 0.005), 0.019, -0.095, -0.099, seg=14); cylindre(ronds, 'y', (0, -0.07), 0.008, -0.04, -0.058, seg=6)
    p.objet("Boîtier optique", [(bm, 0.006, 2), (ronds, 0, 0)], m_h, parent=tete)
    bm = bmesh.new(); cylindre(bm, 'z', (0, 0.005), 0.014, -0.099, -0.103, seg=14); p.objet("Lentille optique", bm, m_l, parent=tete)
    refl = p.vide("Réflecteur")
    bm = bmesh.new(); boite(bm, -0.034, -0.039, -0.052, 0.034, 0.039, -0.045); p.objet("Cadre du réflecteur", [(bm, 0.003, 1)], m_n, parent=refl)
    bm = bmesh.new(); boite(bm, -0.028, -0.033, -0.057, 0.028, 0.033, -0.052); p.objet("Face du réflecteur", [(bm, 0.002, 1)], m_r, parent=refl)
    tete = p.vide("Tête inductive")
    bm = bmesh.new(); cylindre(bm, 'z', (0, 0), 0.018, -0.12, -0.02, seg=16)
    for z in (-0.05, -0.032): cylindre(bm, 'z', (0, 0), 0.027, z, z + 0.009, seg=6)
    p.objet("Corps inductif", bm, m_i, parent=tete)
    bm = bmesh.new(); cylindre(bm, 'z', (0, 0), 0.0175, -0.135, -0.12, seg=16); p.objet("Bout inductif", [(bm, 0.002, 1)], m_ib, parent=tete)
    tete = p.vide("Tête laser")
    bm = bmesh.new(); ronds = bmesh.new()
    boite(bm, -0.05, -0.04, -0.035, 0.03, 0.05, 0.035); cylindre(ronds, 'y', (0.0, 0.0), 0.008, -0.04, -0.058, seg=6)
    p.objet("Boîtier laser", [(bm, 0.006, 2), (ronds, 0, 0)], m_las, parent=tete)
    bm = bmesh.new(); boite(bm, -0.056, -0.02, -0.02, -0.05, 0.03, 0.02); p.objet("Fenêtre laser", bm, m_l, parent=tete)
    p.ecrire()


PIECES = {"bac": bac, "convoyeur": convoyeur, "verin": verin, "arrivee": arrivee,
          "ascenseur": ascenseur, "table": table, "palette": palette, "butee": butee, "aiguillage": aiguillage,
          "variateur": variateur, "porte": porte, "immaterielle": immaterielle, "colonne": colonne, "capteurs": capteurs}

if __name__ == "__main__":
    noms = [a for a in sys.argv[1:] if a in PIECES] or list(PIECES)
    for n in noms: PIECES[n]()
