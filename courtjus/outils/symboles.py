#!/usr/bin/env python3
"""Fabrique courtjus/core/src/sym.rs : le catalogue des symboles de Court-Jus.

Les symboles sont redessinés d'après le tableau 2.23 du Livre 1 du RGIE (chapitre 2.13, pages 50 à 57 de la
version 2026). Aucune image n'est reprise : chaque symbole est décrit ici par des traits.
Lancer :  python3 courtjus/outils/symboles.py   (puis recompiler le cœur)

Un dessin est une suite d'ordres séparés par « ; », dans un carré d'environ 24 de côté centré sur (0, 0) :
  p<chemin>      trait (chemin SVG)            g<chemin>   trait fin (hachures)
  f<chemin>      forme pleine                  w<chemin>   forme blanche cernée (cache ce qui est dessous)
  t<x>,<y>,<taille>,<texte>   texte fixe       m<x>,<y>,<taille>   la marque du point (nombre, code…)
  ?<L><chemin>   trait dessiné seulement si la marque contient la lettre L (domotique)
"""
import math, os

def n(v):
    s = ('%.2f' % v).rstrip('0').rstrip('.')
    return '0' if s in ('-0', '') else s
def C(cx, cy, r):  # cercle
    return 'M%s %sa%s %s 0 1 0 %s 0a%s %s 0 1 0 %s 0' % (n(cx - r), n(cy), n(r), n(r), n(2 * r), n(r), n(r), n(-2 * r))
def L(*p):  # ligne brisée
    return 'M' + 'L'.join('%s %s' % (n(p[i]), n(p[i + 1])) for i in range(0, len(p), 2))
def R(x1, y1, x2, y2):  # rectangle
    return 'M%s %sH%sV%sH%sZ' % (n(x1), n(y1), n(x2), n(y2), n(x1))
def X(cx, cy, r):  # croix
    return L(cx - r, cy - r, cx + r, cy + r) + L(cx + r, cy - r, cx - r, cy + r)
def fleche(x1, y1, x2, y2, t=2.6):  # trait terminé par une pointe pleine
    a = math.atan2(y2 - y1, x2 - x1)
    bx, by = x2 - t * 1.6 * math.cos(a), y2 - t * 1.6 * math.sin(a)
    px, py = -math.sin(a) * t * 0.7, math.cos(a) * t * 0.7
    return 'p' + L(x1, y1, bx, by) + ';f' + L(x2, y2, bx + px, by + py, bx - px, by - py) + 'Z'
def bras(x0, y0, x1, y1, crans=0, cote=1):  # tige d'interrupteur, avec ses crans au bout
    d = math.hypot(x1 - x0, y1 - y0); ux, uy = (x1 - x0) / d, (y1 - y0) / d
    px, py = -uy * cote, ux * cote
    s = L(x0, y0, x1, y1)
    for i in range(crans):
        bx, by = x1 - ux * 3 * i, y1 - uy * 3 * i
        s += L(bx, by, bx + px * 4, by + py * 4)
    return s
def hach(xs, haut):  # hachures verticales ; haut(x) donne la demi-hauteur
    return ''.join(L(x, -haut(x), x, haut(x)) for x in xs)
def etoile(cx, cy, r):  # flocon
    return ''.join(L(cx - r * math.cos(a), cy - r * math.sin(a), cx + r * math.cos(a), cy + r * math.sin(a)) for a in (math.pi / 2, math.pi / 6, -math.pi / 6))
def sinus(x, y, l, h):
    return 'M%s %sc%s %s %s %s %s 0s%s %s %s 0' % (n(x), n(y), n(l * .17), n(-h), n(l * .33), n(-h), n(l / 2), n(l * .33), n(h), n(l / 2))
def continu(x, y, l):  # un trait plein au-dessus d'un trait en tirets
    p = l / 5
    return L(x, y, x + l, y) + L(x, y + 2.6, x + p, y + 2.6) + L(x + 2 * p, y + 2.6, x + 3 * p, y + 2.6) + L(x + 4 * p, y + 2.6, x + l, y + 2.6)

ROND = C(-5, 7, 3.2)              # le rond d'un interrupteur
TIGE = (-3.3, 4.3, 5, -9)         # sa tige
DOME = 'M-6 5A6 6 0 0 1 6 5'      # la coupelle d'un socle de prise
PIED = 'M0-10V-1'
BARRE = L(-8, -1, 8, -1)
PATTES = L(-10, 5, -6, 5) + L(6, 5, 10, 5)
CARRE = R(-10, -10, 10, 10)
CADRE = R(-11, -12, 11, 10) + L(-11, 12, 11, 12)   # ce qui est installé dans un tableau
PEIGNE_G = lambda cy: L(-7, cy - 4, -7, cy + 4) + L(-7, cy - 4, -3, cy - 4) + L(-7, cy, -3, cy) + L(-7, cy + 4, -3, cy + 4)
PEIGNE_D = lambda cy: L(3, cy - 4, 3, cy + 4) + L(3, cy - 4, 7, cy - 4) + L(3, cy, 7, cy) + L(3, cy + 4, 7, cy + 4)
ONDUL = R(-11, -11, 11, 11) + L(-11, 11, 11, -11)
DOMO = R(-11, -13, 11, 13) + L(-11, -4, 11, -4)
DOMO_HAUT = ('?L' + C(-7.5, -8.5, 2.6) + C(-7.5, -8.5, 1.1) + ';?S' + C(-3.9, -8.5, .5) + 'M-2.6-10.3a2.6 2.6 0 0 1 0 3.6M-1.2-11.4a4.2 4.2 0 0 1 0 5.8'
             + ';?P' + C(2.8, -8.5, 2.6) + L(2.8, -8.5, 2.8, -10.4) + L(2.8, -8.5, 1.2, -8.5) + ';?DM6.2-10.6a3 3 0 0 1 0 4.2M8.2-11a3.6 3.6 0 0 1 0 5'
             + ';?E' + L(11, -8.5, 14.5, -8.5) + C(17.2, -8.5, 2.7) + C(17.2, -8.5, 1.2))

# (identifiant, groupe, rôle, marque, hors tableau, accroche x, accroche y, libellé, dessin)
# rôles : num (reçoit un numéro), cmd (porte le numéro de ce qu'il commande), boite, amont (avant le tableau), tech (dessin seul)
S = []
def s(i, groupe, role, lib, dessin, gx=-10, gy=0, mq='-', hors=0):
    S.append((i, groupe, role, mq, hors, gx, gy, lib, dessin))

# --- B. Appareillages électriques
s('boite', 'boites', 'boite', 'Boîte (symbole général)', 'p' + C(0, 0, 9), -9)
s('boite_d', 'boites', 'boite', 'Boîte de connexion, de dérivation, de raccordement', 'p' + C(0, 0, 9) + ';f' + C(0, 0, 3.2), -9)
s('coffret', 'amont', 'amont', 'Coffret de branchement', 'p' + R(-12, -4, 12, 4) + L(-15, 0, 15, 0) + ';f' + C(0, 0, 1.8), -15)
s('sect_terre', 'amont', 'amont', 'Sectionneur de terre', 'p' + L(-14, 0, -7, 0) + L(-7, -5, -7, 5) + L(-5, -5, -5, 5) + L(-5, 0, 5, 0) + L(5, -5, 5, 5) + L(7, -5, 7, 5) + L(7, 0, 14, 0), -14)
# --- D. Dispositifs de protection
s('terre', 'amont', 'amont', 'Prise de terre, mise à la terre', 'p' + L(0, -10, 0, 0) + L(-10, 0, 10, 0) + L(-6, 4, 6, 4) + L(-2.5, 8, 2.5, 8), 0, -10)
# --- E. Interrupteurs
s('inter', 'commandes', 'cmd', 'Interrupteur (symbole général)', 'p' + ROND + bras(*TIGE), -8)
s('inter_temoin', 'commandes', 'cmd', 'Interrupteur à lampe témoin', 'p' + C(-5, 7, 3.6) + X(-5, 7, 2.5) + bras(-3, 4, 5, -9), -9)
s('inter_retard', 'commandes', 'cmd', 'Interrupteur unipolaire à ouverture retardée', 'p' + ROND + bras(*TIGE, 1) + ';t10,0,8,t', -8)
s('inter_bi', 'commandes', 'cmd', 'Interrupteur bipolaire', 'p' + ROND + bras(*TIGE, 2), -8)
s('inter_tri', 'commandes', 'cmd', 'Interrupteur tripolaire', 'p' + ROND + bras(*TIGE, 3), -8)
s('inter_double', 'commandes', 'cmd', 'Commutateur unipolaire (double allumage)', 'p' + C(0, 8, 3.2) + bras(-1.6, 5.2, -6, -7, 1, -1) + bras(1.6, 5.2, 6, -7, 1), -10)
s('vv', 'commandes', 'cmd', 'Interrupteur unipolaire va-et-vient (deux directions)', 'p' + C(0, 0, 3.2) + bras(1.7, -2.7, 6, -10, 1) + bras(-1.7, 2.7, -6, 10, 1), -10)
s('vv_bi', 'commandes', 'cmd', 'Interrupteur bipolaire va-et-vient (deux directions)', 'p' + C(0, 0, 3.2) + bras(1.7, -2.7, 6, -10, 2) + bras(-1.7, 2.7, -6, 10, 2), -10)
s('permut', 'commandes', 'cmd', 'Commutateur intermédiaire pour va-et-vient', 'p' + C(0, 0, 3.2) + bras(1.7, -2.7, 6, -10, 1) + bras(-1.7, 2.7, -6, 10, 1) + bras(-1.7, -2.7, -6, -10, 1, -1) + bras(1.7, 2.7, 6, 10, 1, -1), -10)
s('gradateur', 'commandes', 'cmd', 'Gradateur', 'p' + ROND + L(-3.3, 4.3, 3.5, -6.6) + L(3.5, -6.6, 11, -10, 11, -4) + 'Z', -8)
s('tirette', 'commandes', 'cmd', 'Interrupteur unipolaire à tirette', 'p' + ROND + bras(*TIGE, 1) + L(8.4, -6.9, 8.4, -1) + ';f' + L(6.4, -2.2, 8.4, 1.6, 10.4, -2.2) + 'Z', -8)
s('inter_signal', 'commandes', 'cmd', 'Interrupteur unipolaire à lampe de signalisation', 'p' + C(-9, 6, 3.4) + X(-9, 6, 2.4) + L(-5.6, 6, -1.2, 6) + C(2, 6, 3.2) + bras(3.7, 3.3, 9, -8, 1), -12)
s('bp', 'commandes', 'cmd', 'Bouton-poussoir', 'p' + C(0, 0, 9) + C(0, 0, 3), -9)
s('bp_temoin', 'commandes', 'cmd', 'Bouton-poussoir à lampe témoin', 'p' + C(0, 0, 9) + C(0, 0, 3.6) + X(0, 0, 2.5), -9)
s('bp_protege', 'commandes', 'cmd', 'Bouton-poussoir à accès protégé (glace à briser)', 'p' + C(-2, 0, 9) + C(-2, 0, 3) + L(6, -9, 10, -9, 10, 9, 6, 9), -11)
s('minuterie', 'commandes', 'cmd', 'Minuterie', 'p' + R(-13, -6, 13, 6) + ';t0,0,9,t', -13)
s('horaire', 'commandes', 'cmd', 'Interrupteur horaire', 'p' + R(-13, -6, 13, 6) + C(-6.5, 0, 3.6) + L(-6.5, 0, -6.5, -2.6) + L(-6.5, 0, -4.6, 0) + L(-0.5, 1.2, 2.5, 1.2, 7, -1.8) + L(7.5, 1.2, 11, 1.2), -13)
s('telerupteur', 'commandes', 'cmd', 'Télérupteur', 'p' + R(-13, -6, 13, 6) + L(-8, 2, -4, 2, -4, -2) + L(4, -2, 4, 2, 8, 2), -13)
s('thermostat', 'commandes', 'cmd', 'Thermostat', 'p' + R(-13, -6, 13, 6) + C(0, 0, 3.8) + L(-3.8, 0, 3.8, 0), -13)
s('ronde', 'commandes', 'cmd', 'Contrôleur de ronde ou verrouillage électrique par serrure', 'p' + R(-9, -9, 9, 9) + ';f' + C(0, -3, 3) + ';f' + L(-1.5, -1.5, -3.6, 6, 3.6, 6, 1.5, -1.5) + 'Z', -9)
s('detecteur', 'commandes', 'cmd', 'Détecteur de mouvement', 'p' + R(-8, -12, 8, 12) + L(-8, 5, 8, 5) + 'M-3-7.4a5 5 0 0 1 0 7M1-8.6a6.6 6.6 0 0 1 0 9.4;m0,8.6,6', -8, 0, 't')
s('inter_tab', 'commandes', 'cmd', 'Interrupteur installé dans un tableau', 'p' + CADRE + C(-3, 5, 2.6) + bras(-1.6, 2.8, 3, -6, 1), -11)
# --- F. Socles de prise de courant
s('prise', 'prises', 'num', 'Socle de prise de courant (symbole général)', 'p' + PIED + DOME, 0, -10)
s('prise_multi', 'prises', 'num', 'Socle pour plusieurs prises de courant', 'p' + PIED + DOME + L(3, 1.8, 7.4, -2.8) + ';m10.5,-6,9', 0, -10, 'n')
s('prise_etanche', 'prises', 'num', 'Socle de prise de courant semi-étanche, étanche ou hermétique', 'p' + PIED + DOME + ';t10,-3,10,h', 0, -10)
s('prise_t', 'prises', 'num', 'Socle de prise de courant avec contact de protection (terre)', 'p' + PIED + BARRE + DOME, 0, -10)
s('prise_e', 'prises', 'num', 'Socle de prise de courant avec protection « enfant »', 'p' + PIED + DOME + PATTES, 0, -10)
s('prise_te', 'prises', 'num', 'Socle de prise de courant avec terre et protection « enfant »', 'p' + PIED + BARRE + DOME + PATTES, 0, -10)
s('prise_inter', 'prises', 'num', 'Socle de prise de courant avec interrupteur bipolaire', 'p' + PIED + DOME + bras(0, -1, 7, -11, 2), 0, -10)
s('prise_verrou', 'prises', 'num', 'Socle de prise de courant avec interrupteur bipolaire de verrouillage', 'p' + PIED + DOME + bras(0, -1, 7, -11, 2) + ';f' + C(0, -1, 2.2), 0, -10)
s('prise_transfo', 'prises', 'num', 'Socle de prise de courant avec transformateur de séparation (rasoir)', 'p' + L(0, -12, 0, -8) + C(0, -4.4, 3.6) + C(0, 0.4, 3.6) + 'M-6 10A6 6 0 0 1 6 10', 0, -12)
s('prise_data', 'prises', 'num', 'Socle de prise data', 'p' + L(-10, 0, -2, 0) + L(6, -7, -2, -7, -2, 7, 6, 7), -10)
s('prise_tab', 'prises', 'num', 'Socle de prise de courant avec interrupteur, installé dans un tableau', 'p' + CADRE + L(-8, -8, -1, -8, -1, 1) + L(-6, 1, 6, 1) + 'M-4.5 6A4.5 4.5 0 0 1 4.5 6' + L(-7, 6, -4.5, 6) + L(4.5, 6, 7, 6) + bras(-1, 1, 5, -8, 1), -11)
# --- G. Appareils d'utilisation
s('lumiere', 'lumieres', 'num', 'Point lumineux', 'p' + X(0, 0, 7), 0)
s('applique', 'lumieres', 'num', "Point d'attente d'appareil d'éclairage en applique murale", 'p' + X(-4, 0, 6) + L(8, -10, 8, 10), -4)
s('fluo', 'lumieres', 'num', "Appareil d'éclairage à fluorescence", 'p' + L(-11, 0, 11, 0) + L(-11, -5, -11, 5) + L(11, -5, 11, 5), -11)
s('fluo_multi', 'lumieres', 'num', "Appareil d'éclairage à plusieurs tubes fluorescents", 'p' + L(-11, 0, 11, 0) + L(-11, -5, -11, 5) + L(11, -5, 11, 5) + L(-2, 3.5, 2, -3.5) + ';m5,-6.5,8', -11, 0, 'n')
s('projecteur', 'lumieres', 'num', 'Projecteur (symbole général)', 'p' + C(2, 0, 7) + X(2, 0, 4.9) + 'M-3.5-9.5A11 11 0 0 0-3.5 9.5', -9)
s('proj_peu', 'lumieres', 'num', 'Projecteur à faisceau peu divergent', 'p' + C(-3, 0, 6) + X(-3, 0, 4.2) + 'M-7.8-8.2A9.5 9.5 0 0 0-7.8 8.2;' + fleche(5, -3.5, 12, -3.5) + ';' + fleche(5, 3.5, 12, 3.5), -12.5)
s('proj_div', 'lumieres', 'num', 'Projecteur à faisceau divergent', 'p' + C(-3, 0, 6) + X(-3, 0, 4.2) + 'M-7.8-8.2A9.5 9.5 0 0 0-7.8 8.2;' + fleche(4.5, -2.5, 11.5, -9) + ';' + fleche(4.5, 2.5, 11.5, 9), -12.5)
s('lum_inter', 'lumieres', 'num', 'Luminaire avec interrupteur unipolaire incorporé', 'p' + X(0, 0, 7) + L(7, -7, 10.5, -3.5), 0)
s('lum_secu', 'lumieres', 'num', "Appareil d'éclairage de sécurité sur circuit de sécurité", 'p' + X(0, 0, 7) + ';f' + C(0, 0, 2.6), 0)
s('bloc_auto', 'lumieres', 'num', "Bloc autonome d'éclairage de sécurité", 'p' + R(-11, -11, 11, 11) + X(0, 0, 8) + ';f' + C(0, 0, 2.6), -11)
s('aux_decharge', 'lumieres', 'num', 'Appareil auxiliaire pour lampe à décharge', 'p' + R(-12, -6, 12, 6) + R(-8, -2.5, 8, 2.5), -12)
s('sonnerie', 'appareils', 'num', 'Sonnerie', 'pM-2-8V8A8 8 0 0 0-2-8Z', -2)
s('vibreur', 'appareils', 'num', 'Vibreur, trembleur', 'pM4-8V8A8 8 0 0 1 4-8Z', -4)
s('trompe', 'appareils', 'num', 'Trompe, corne', 'p' + R(-8, -5, 2, 5) + L(2, 0, 11, -4, 11, 4) + 'Z', -8)
s('sirene', 'appareils', 'num', 'Sirène', 'p' + L(-4, -7, -4, 7, 9, 0) + 'Z', -4)
s('horloge', 'appareils', 'num', 'Horloge', 'p' + C(0, 0, 9) + L(0, 0, 0, -7) + L(0, 0, -6, 0) + ';f' + C(0, 0, 1.4), -9)
s('horloge_mere', 'appareils', 'num', 'Horloge mère', 'p' + C(0, 0, 10.5) + C(0, 0, 7.5) + L(0, 0, 0, -5.5) + L(0, 0, -4.5, 0) + ';f' + C(0, 0, 1.4), -10.5)
s('gache', 'appareils', 'num', 'Gâche électrique (ouverture et fermeture de porte)', 'p' + R(-11, -5, 5, 7) + L(5, -5, 11, 7, 5, 7) + L(-11, 1, -9, 1) + 'M-9 1c0-4.5 3-4.5 3 0c0-4.5 3-4.5 3 0c0-4.5 3-4.5 3 0c0-4.5 3-4.5 3 0' + L(3, 1, 5, 1) + L(-3, -10, -3, -5), -11)
s('ventilateur', 'appareils', 'num', 'Ventilateur', 'p' + R(-9, -9, 9, 9) + C(-3.6, 0, 3.4) + C(3.6, 0, 3.4), -9)
s('chauffage', 'appareils', 'num', 'Appareil de chauffage', 'p' + R(-9, -9, 9, 9) + ';g' + hach((-6, -3, 0, 3, 6), lambda x: 9), -9)
s('chauffage_acc', 'appareils', 'num', 'Appareil de chauffage à accumulation', 'p' + R(-12, -9, 12, 9) + R(-8, -5.5, 8, 5.5) + ';g' + hach((-5.3, -2.7, 0, 2.7, 5.3), lambda x: 5.5), -12)
s('chauffage_acc_v', 'appareils', 'num', 'Appareil de chauffage à accumulation avec ventilateur incorporé', 'p' + R(-13, -7, 13, 7) + R(-10, -3.5, -1, 3.5) + C(3.8, 0, 2.6) + C(9, 0, 2.6) + ';g' + L(-7.8, -3.5, -7.8, 3.5) + L(-5.5, -3.5, -5.5, 3.5) + L(-3.2, -3.5, -3.2, 3.5), -13)
s('chauffe_eau', 'appareils', 'num', 'Chauffe-eau électrique', 'p' + C(0, 0, 10) + ';g' + hach((-6, -3, 0, 3, 6), lambda x: math.sqrt(100 - x * x)), -10)
s('chauffe_eau_acc', 'appareils', 'num', 'Chauffe-eau à accumulation', 'p' + C(0, 0, 11) + C(0, 0, 7) + ';g' + hach((-4, -2, 0, 2, 4), lambda x: math.sqrt(49 - x * x)), -11)
s('appareil', 'appareils', 'num', 'Appareil électrodomestique fixe (symbole général)', 'p' + R(-9, -9, 9, 9), -9)
s('cuisiniere', 'appareils', 'num', 'Cuisinière électrique, taque de cuisson', 'p' + CARRE + ';f' + C(-4.5, -4.5, 2.3) + C(4.5, -4.5, 2.3) + C(4.5, 4.5, 2.3))
s('micro_ondes', 'appareils', 'num', 'Four à micro-ondes', 'p' + CARRE + sinus(-5, -5, 10, 3) + sinus(-5, 0, 10, 3) + sinus(-5, 5, 10, 3))
s('four', 'appareils', 'num', 'Four électrique', 'p' + CARRE + L(-10, -6, 10, -6) + ';f' + C(0, 2.5, 2.3))
s('lave_linge', 'appareils', 'num', 'Lave-linge', 'p' + CARRE + C(0, 0, 6.5) + ';f' + C(0, 0, 2.3))
s('seche_linge', 'appareils', 'num', 'Sèche-linge', 'p' + CARRE + C(-2.6, -4, 2.4) + C(2.6, -4, 2.4) + ';f' + C(0, 4.5, 2.3))
s('lave_vaisselle', 'appareils', 'num', 'Lave-vaisselle', 'p' + CARRE + L(-10, -10, 10, 10) + L(10, -10, -10, 10) + ';w' + C(0, 0, 3.6))
s('frigo', 'appareils', 'num', 'Frigo', 'p' + CARRE + etoile(0, 0, 6.5))
s('congelateur', 'appareils', 'num', 'Congélateur, surgélateur', 'p' + R(-14, -7, 14, 7) + etoile(-8.5, 0, 3.4) + etoile(0, 0, 3.4) + etoile(8.5, 0, 3.4), -14)
s('moteur', 'appareils', 'num', 'Moteur', 'p' + C(0, 0, 10) + ';t0,0.5,11,M')
s('borne', 'appareils', 'num', 'Borne de charge pour véhicules électriques', 'p' + R(-8, -11, 3, 9) + R(-10, 9, 5, 12) + R(-6, -9, 1, -4.5) + L(-2.5, -2.5, -2.5, 8) + L(8, -6, 8, 8, 5, 8) + ';f' + R(7, -11, 9, -6) + ';t-5.3,0.5,4.5,V;t0.3,0.5,4.5,E;t-5.3,5.5,4.5,E;t0.3,5.5,4.5,V', -10)
s('compteur', 'amont', 'amont', 'Compteur kWh', 'p' + CARRE + L(-10, -7, 10, -7) + ';t0,2.5,7,kWh')
# --- H. Sources
s('transfo', 'sources', 'num', 'Transformateur', 'p' + C(-4, 0, 7) + C(4, 0, 7) + L(-14, 0, -11, 0) + L(11, 0, 14, 0), -14)
s('pv', 'sources', 'num', 'Panneau solaire', 'p' + CARRE + L(-10, 2, 10, 2) + ';' + fleche(-5, -8, -0.5, -3.5, 2) + ';' + fleche(-0.5, -8, 4, -3.5, 2))
s('pv2', 'sources', 'num', 'Panneau solaire (autre figuré)', 'p' + R(-9, -11, 9, 11) + L(-9, -11, 0, 0, 9, -11), -9)
s('onduleur_bi', 'sources', 'num', 'Redresseur / onduleur (alternatif et continu, dans les deux sens)', 'p' + ONDUL + sinus(-9, -6, 9, 2.6) + continu(2, 3, 7.5) + ';' + fleche(-4.5, 8.5, -0.8, 8.5, 1.6) + ';' + fleche(-4.5, 8.5, -8.6, 8.5, 1.6), -11)
s('onduleur', 'sources', 'num', 'Onduleur (du continu vers l\'alternatif)', 'p' + ONDUL + continu(-9, -8, 7.5) + sinus(1, 6.5, 9, 2.6), -11)
s('hacheur', 'sources', 'num', 'Hacheur (du continu vers le continu)', 'p' + ONDUL + continu(-9, -8, 7.5) + continu(2, 5, 7.5), -11)
# --- J. Domotique
s('domo_i', 'commandes', 'cmd', 'Unité de commande domotique : interrupteur', 'p' + DOMO + C(-4, 8, 2.8) + bras(-2.5, 5.6, 3, -1.5, 1) + ';' + DOMO_HAUT, -11, 0, 'd')
s('domo_p', 'prises', 'num', 'Unité de commande domotique : socle de prise avec interrupteur', 'p' + DOMO + L(0, -2, 0, 3.5) + L(-5.5, 3.5, 5.5, 3.5) + 'M-4.2 8.5A4.2 4.2 0 0 1 4.2 8.5' + bras(0, 3.5, 5, -2, 1) + ';' + DOMO_HAUT, -11, 0, 'd')
# --- Hors du tableau 2.23 : permis s'ils sont expliqués dans la légende (sous-section 3.1.2.1)
s('batterie', 'sources', 'num', 'Batterie', 'p' + L(-12, 0, -5, 0) + L(-5, -7, -5, 7) + L(1, -7, 1, 7) + L(7, 0, 12, 0) + ';f' + R(-2.6, -3.8, -1.2, 3.8) + R(3.6, -3.8, 5, 3.8) + ';p' + L(-1.2, 0, 1, 0) + L(5, 0, 7, 0), -12, 0, '-', 1)
s('autre', 'appareils', 'num', 'Autre symbole (à décrire dans la légende)', 'p' + R(-11, -8, 11, 8) + ';m0,0.5,8', -11, 0, 'c', 1)
# --- Dessins du schéma unifilaire (jamais posés sur le plan)
CONTACT = L(0, -14, 0, -6) + L(0, 14, 0, 6, -6, -6.5) + ';f' + L(-6, -6.5, -8.4, -5.2, -7.1, -2.9, -4.7, -4.2) + 'Z'
s('disj', 'tech', 'tech', 'Disjoncteur', 'p' + CONTACT, 0)
s('fus', 'tech', 'tech', 'Coupe-circuit à fusible', 'p' + L(0, -14, 0, 14) + R(-4, -8, 4, 8), 0)
s('pose_encastre', 'tech', 'tech', 'Canalisation encastrée dans une paroi', 'p' + PEIGNE_G(-8) + PEIGNE_G(8), 0)
s('pose_apparent', 'tech', 'tech', 'Canalisation apparente posée sur une paroi', 'p' + PEIGNE_D(-8) + PEIGNE_D(8), 0)
s('pose_conduit', 'tech', 'tech', 'Canalisation dans un conduit', 'p' + C(-6.5, 0, 3), 0)
s('pose_conduit_encastre', 'tech', 'tech', 'Canalisation dans un conduit encastré dans une paroi', 'p' + PEIGNE_G(-7) + C(-6.5, 7, 3), 0)
s('pose_souterrain', 'tech', 'tech', 'Canalisation souterraine', 'p' + L(-4, -6, -4, 6) + L(-7, -4, -7, 4) + L(-10, -1.5, -10, 1.5), 0)
s('pose_aerien', 'tech', 'tech', 'Canalisation aérienne', 'w' + C(0, 0, 3.2), 0)
s('ca1', 'tech', 'tech', 'Courant alternatif monophasé', 'p' + sinus(-6, 0, 16, 7) + ';t-10.5,-3,10,1', 0)
s('ca3', 'tech', 'tech', 'Courant alternatif triphasé', 'p' + sinus(-6, 0, 16, 7) + ';t-10.5,-3,10,3', 0)
s('cc', 'tech', 'tech', 'Courant continu', 'p' + L(-9, 0, 9, 0), 0)

ids = [x[0] for x in S]
assert len(ids) == len(set(ids)), 'identifiant en double'
ok = set('0123456789MmLlHhVvAaCcSsZz .-,')
for x in S:
    for o in x[8].split(';'):
        assert o and o[0] in 'pgfwtm?', (x[0], o)
        if o[0] in 'pgfw': assert set(o[1:]) <= ok, (x[0], o)
        if o[0] == '?': assert o[1] in 'LSPDE' and set(o[2:]) <= ok, (x[0], o)
    assert '\t' not in x[7] and '"' not in x[7] and '\\' not in x[8]

rs = ['//! Le catalogue des symboles : ceux du tableau 2.23 du Livre 1 du RGIE (chapitre 2.13), redessinés trait par trait,',
      '//! plus deux symboles hors tableau (à expliquer dans la légende) et les dessins propres au schéma unifilaire.',
      '//! Fichier fabriqué par `courtjus/outils/symboles.py` : ne pas le modifier à la main.', '',
      '#[derive(Clone, Copy, Debug, PartialEq)]', 'pub enum Role {',
      '    /// Reçoit un numéro dans son circuit (prise, point lumineux, appareil, source).', '    Num,',
      "    /// Porte le numéro de ce qu'il commande (interrupteur, bouton, unité de commande).", '    Cmd,',
      '    /// Boîte de connexion ou de dérivation : la lettre du circuit seulement.', '    Boite,',
      "    /// Avant le tableau (compteur, coffret, terre) : n'appartient à aucun circuit.", '    Amont,',
      '    /// Dessin du schéma unifilaire, jamais posé sur le plan.', '    Tech,', '}', '',
      'pub struct Sym {', '    pub id: &\'static str,', '    pub groupe: &\'static str,', '    pub role: Role,',
      "    /// Ce que la marque du point veut dire : '-' rien, 'n' un nombre, 't' une technologie, 'd' la domotique, 'c' un code libre.",
      '    pub marque: char,', '    /// Hors du tableau 2.23 : doit figurer dans la légende.', '    pub hors: bool,',
      "    /// Où le trait du circuit arrive sur le symbole, par rapport à son centre.", '    pub gx: f32,', '    pub gy: f32,',
      '    pub nom: &\'static str,', '    pub dessin: &\'static str,', '}', '', 'pub const SYMBOLES: &[Sym] = &[']
ROLE = {'num': 'Num', 'cmd': 'Cmd', 'boite': 'Boite', 'amont': 'Amont', 'tech': 'Tech'}
for (i, groupe, role, mq, hors, gx, gy, lib, dessin) in S:
    rs.append('    Sym { id: "%s", groupe: "%s", role: Role::%s, marque: \'%s\', hors: %s, gx: %s, gy: %s, nom: "%s", dessin: "%s" },'
              % (i, groupe, ROLE[role], mq, 'true' if hors else 'false', ('%.1f' % gx), ('%.1f' % gy), lib, dessin))
rs += ['];', '', 'impl PartialEq for Sym {', '    fn eq(&self, o: &Sym) -> bool {', '        self.id == o.id', '    }', '}', '',
       'impl std::fmt::Debug for Sym {', '    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {', '        f.write_str(self.id)', '    }', '}', '',
       'pub fn trouve(id: &str) -> Option<&\'static Sym> {', '    SYMBOLES.iter().find(|s| s.id == id)', '}', '',
       '/// Le catalogue pour le site : une ligne par symbole, champs séparés par des tabulations.',
       '///   identifiant groupe rôle marque hors accroche-x accroche-y nom dessin',
       'pub fn catalogue() -> String {', '    let mut o = String::new();', '    for s in SYMBOLES {',
       '        let role = match s.role {', '            Role::Num => "num",', '            Role::Cmd => "cmd",', '            Role::Boite => "boite",', '            Role::Amont => "amont",', '            Role::Tech => "tech",', '        };',
       '        o.push_str(&format!("{}\\t{}\\t{}\\t{}\\t{}\\t{}\\t{}\\t{}\\t{}\\n", s.id, s.groupe, role, s.marque, s.hors as u8, s.gx, s.gy, s.nom, s.dessin));',
       '    }', '    o', '}', '']
ici = os.path.dirname(os.path.abspath(__file__))
open(os.path.join(ici, '..', 'core', 'src', 'sym.rs'), 'w', encoding='utf-8').write('\n'.join(rs))
print(len(S), 'symboles écrits dans core/src/sym.rs')
