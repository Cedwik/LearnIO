#!/usr/bin/env python3
"""Outils de la fabrique Blender de Learn I/O : des formes simples, puis ce que Blender sait bien faire
(arêtes chanfreinées, surfaces lissées, tubes cintrés, textures à l'échelle) et l'écriture du fichier .glb.

Blender sert ici d'outil de fabrication, piloté par script, sans fenêtre : il n'est pas livré avec le site.
Version fixée : pip install bpy==5.3.1 (Python 3.13).

Repère du projet : une pièce de 1 x 1 m, origine au centre de la pièce au sol, axe Y vers le haut, la pièce
regarde vers +X. Toutes les cotes de ce fichier et de blender_pieces.py sont données dans ce repère, en mètres ;
P() les traduit pour Blender (Z vers le haut) et l'export glTF remet Y en haut.
"""
import math, os, warnings
import bpy, bmesh
from mathutils import Vector

warnings.filterwarnings("ignore", category=DeprecationWarning)
ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.dirname(ICI)                      # docs/modeles3d/
P = lambda x, y, z: Vector((x, -z, y))            # repère du projet -> repère de Blender


def srgb(h):
    """Couleur donnée comme à l'écran (#rrggbb), convertie en valeurs linéaires pour glTF."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


GRIS_BLEU = (0.12, 0.25, 0.38); ACIER = (0.62, 0.68, 0.72); CHROME = (0.82, 0.85, 0.88)
AMBRE = (0.95, 0.71, 0.23); ANTHRACITE = (0.25, 0.29, 0.33); VERT = (0.30, 0.80, 0.50)
JAUNE = srgb("#f2c200"); NOIR = srgb("#16181b"); ROUGE = srgb("#d64541"); BLANC = srgb("#eef0f2")
GRIS = srgb("#8f99a4"); CAOUTCHOUC = srgb("#1c1d1f"); LAITON = srgb("#b9953f"); BLEU_TUYAU = srgb("#2f6fd0")
BOIS = srgb("#b98a54"); ORANGE_MOTEUR = (0.75, 0.20, 0.08); TOLE_CLAIRE = (0.62, 0.66, 0.70)
VITRE = srgb("#a9c6d8"); GRIS_SOMBRE = (0.17, 0.19, 0.22)
BLEU = srgb("#3f7fc4"); ORANGE = srgb("#ff7a1a"); CARTON = srgb("#b98a55")


# ---------- Formes : chacune s'ajoute à un maillage en construction (bmesh) ----------
def _axe(axe, c):
    """Place un point (a le long de l'axe, u et v dans le plan perpendiculaire). c = centre dans ce plan :
    axe 'x' -> (y, z) ; axe 'y' -> (x, z) ; axe 'z' -> (x, y)."""
    if axe == 'x': return lambda a, u, v: P(a, c[0] + u, c[1] + v)
    if axe == 'y': return lambda a, u, v: P(c[0] + u, a, c[1] + v)
    return lambda a, u, v: P(c[0] + u, c[1] + v, a)


def boite(bm, x0, y0, z0, x1, y1, z1):
    v = [bm.verts.new(P(x, y, z)) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
        bm.faces.new([v[i] for i in q])


def cylindre(bm, axe, c, r, a0, a1, seg=24, r1=None):
    """Cylindre fermé (ou tronc de cône si r1 est donné : rayon au bout a1)."""
    pt = _axe(axe, c); rb = r if r1 is None else r1
    A = [bm.verts.new(pt(a0, r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg))) for k in range(seg)]
    B = [bm.verts.new(pt(a1, rb * math.cos(2 * math.pi * k / seg), rb * math.sin(2 * math.pi * k / seg))) for k in range(seg)]
    for k in range(seg):
        j = (k + 1) % seg; bm.faces.new((A[k], A[j], B[j], B[k]))
    bm.faces.new(A); bm.faces.new(list(reversed(B)))


def profil(bm, pts, axe, a0, a1, c=(0, 0)):
    """Prisme : le polygone pts (dans le plan perpendiculaire à l'axe) tiré de a0 à a1."""
    pt = _axe(axe, c)
    A = [bm.verts.new(pt(a0, u, v)) for (u, v) in pts]; B = [bm.verts.new(pt(a1, u, v)) for (u, v) in pts]
    for k in range(len(pts)):
        j = (k + 1) % len(pts); bm.faces.new((A[k], A[j], B[j], B[k]))
    bm.faces.new(A); bm.faces.new(list(reversed(B)))


def contour(l, p, r, n=6, cx=0.0, cz=0.0):
    """Rectangle de l (en X) par p (en Z) aux coins arrondis de rayon r, vu de dessus : liste de (x, z)."""
    pts = []
    for sx, sz, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cx + sx * (l / 2 - r) + r * math.cos(a), cz + sz * (p / 2 - r) + r * math.sin(a)))
    return pts


def cercle(r, n=32, cx=0.0, cz=0.0):
    """Cercle vu de dessus : liste de (x, z), utilisable comme un contour."""
    return [(cx + r * math.cos(2 * math.pi * k / n), cz + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def paroi(bm, ext0, int0, y0, y1, ext1=None, int1=None):
    """Paroi fermée entre un contour extérieur et un contour intérieur, de y0 à y1.
    Avec ext1 et int1, le haut suit d'autres contours (trémie évasée)."""
    ext1 = ext1 or ext0; int1 = int1 or int0; n = len(ext0)
    eb = [bm.verts.new(P(x, y0, z)) for (x, z) in ext0]; eh = [bm.verts.new(P(x, y1, z)) for (x, z) in ext1]
    ib = [bm.verts.new(P(x, y0, z)) for (x, z) in int0]; ih = [bm.verts.new(P(x, y1, z)) for (x, z) in int1]
    for k in range(n):
        j = (k + 1) % n
        bm.faces.new((eb[k], eb[j], eh[j], eh[k])); bm.faces.new((ib[j], ib[k], ih[k], ih[j]))
        bm.faces.new((eh[k], eh[j], ih[j], ih[k])); bm.faces.new((eb[j], eb[k], ib[k], ib[j]))


def arrondi(pts, r, n=4):
    """Adoucit les angles d'une ligne brisée (points x, y, z) : chaque coin devient une courbe de rayon r environ."""
    out = [Vector(pts[0])]
    for i in range(1, len(pts) - 1):
        a, b, c = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[i + 1])
        d = min(r, (a - b).length / 2, (c - b).length / 2)
        p0, p1 = b + (a - b).normalized() * d, b + (c - b).normalized() * d
        for k in range(n + 1):
            t = k / n; out.append((1 - t) ** 2 * p0 + 2 * t * (1 - t) * b + t ** 2 * p1)
    out.append(Vector(pts[-1]))
    return [tuple(q) for q in out]


def tube(bm, pts, rayon, ferme=False, seg=8):
    """Tube rond qui suit une ligne de points (x, y, z) ; Blender calcule les coudes."""
    cu = bpy.data.curves.new("tube", "CURVE"); cu.dimensions = "3D"
    cu.bevel_depth = rayon; cu.bevel_resolution = max(0, round(seg / 4 - 1)); cu.use_fill_caps = not ferme   # 4, 8 ou 12 pans
    s = cu.splines.new("POLY"); s.points.add(len(pts) - 1); s.use_cyclic_u = ferme
    for q, p in zip(s.points, pts): q.co = (*P(*p), 1)
    o = bpy.data.objects.new("tube", cu); bpy.context.collection.objects.link(o)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bm.from_mesh(me)
    bpy.data.objects.remove(o); bpy.data.curves.remove(cu); bpy.data.meshes.remove(me)


def boulon(bm, axe, c, a, sens=1, r=0.011, h=0.008):
    """Tête de vis à six pans posée sur une face (à la cote a le long de l'axe, vers `sens`)."""
    cylindre(bm, axe, c, r, a, a + sens * h, seg=6)


# ---------- Une pièce : ses matières, ses objets nommés, son fichier ----------
class Piece:
    def __init__(self, fichier):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.fichier = fichier

    def matiere(self, nom, rgb, metal=0.1, rugosite=0.7, emission=None, alpha=1.0):
        m = bpy.data.materials.get(nom)
        if m: return m
        m = bpy.data.materials.new(nom); m.use_nodes = True; m.use_backface_culling = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = rugosite
        if emission is not None:
            b.inputs["Emission Color"].default_value = (*emission, 1); b.inputs["Emission Strength"].default_value = 1.0
        if alpha < 1.0:        # matière translucide : la vue 3D peut alors régler son opacité
            b.inputs["Alpha"].default_value = alpha; m.surface_render_method = "BLENDED"
        return m

    def objet(self, nom, formes, mat, parent=None, lisse=38, uv=1.0, uv_fn=None, position=None):
        """Crée un objet nommé (le nom est lu par docs/vue3d.js).
        formes : un maillage, ou une liste de (maillage, chanfrein en mètres, segments du chanfrein) : chaque
        maillage est fini à part, puis tout est réuni. lisse : angle au-dessus duquel une arête reste vive.
        uv : nombre de répétitions d'une texture par mètre (projection en boîte).
        uv_fn : pour une texture qui ne se répète pas (planche d'images), une fonction (x, y, z, axe de la face)
        -> (u, v), v compté depuis le haut de l'image. Une forme peut porter la sienne en quatrième valeur.
        position : place le noeud ailleurs qu'à l'origine ; ses formes se dessinent alors depuis ce point
        (pour un noeud que la vue 3D étire, comme le liquide de la citerne)."""
        if isinstance(formes, bmesh.types.BMesh): formes = [(formes, 0, 0)]
        tout = bmesh.new(); visees = []
        for forme in formes:
            bm, chanfrein, segments = forme[:3]
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            if chanfrein:
                ar = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(40)]
                bmesh.ops.bevel(bm, geom=ar, offset=chanfrein, segments=segments, profile=0.5 if segments == 1 else 0.62,
                                affect="EDGES", clamp_overlap=True)
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            for f in bm.faces: f.smooth = True
            for e in bm.edges: e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(lisse))
            tmp = bpy.data.meshes.new("tmp"); bm.to_mesh(tmp); bm.free(); tout.from_mesh(tmp); bpy.data.meshes.remove(tmp)
            visees += [forme[3] if len(forme) > 3 else uv_fn] * (len(tout.faces) - len(visees))
        couche = tout.loops.layers.uv.new("UVMap")
        for f, visee in zip(tout.faces, visees):
            n = f.normal; a = max(range(3), key=lambda i: abs(n[i]))
            for l in f.loops:
                c = l.vert.co * uv
                l[couche].uv = (c[1], c[2]) if a == 0 else (c[0], c[2]) if a == 1 else (c[0], c[1])
                if visee:
                    q = l.vert.co; l[couche].uv = visee(q[0], q[2], -q[1], 'xzy'[a])
        bmesh.ops.triangulate(tout, faces=tout.faces)
        me = bpy.data.meshes.new(nom); tout.to_mesh(me); tout.free(); me.materials.append(mat)
        o = bpy.data.objects.new(nom, me); bpy.context.collection.objects.link(o)
        if parent is not None: o.parent = parent
        if position is not None: o.location = P(*position)
        return o

    def vide(self, nom, position=(0.0, 0.0, 0.0), parent=None):
        """Noeud sans forme, placé à `position` : la vue 3D le déplace ou le fait tourner, ses enfants suivent.
        Les enfants se dessinent dans son repère (cotes comptées depuis ce point)."""
        o = bpy.data.objects.new(nom, None); o.location = P(*position); bpy.context.collection.objects.link(o)
        if parent is not None: o.parent = parent
        return o

    def ecrire(self):
        chemin = os.path.join(SORTIE, self.fichier + ".glb")
        bpy.ops.export_scene.gltf(filepath=chemin, export_format="GLB", export_apply=False, export_yup=True,
                                  export_texcoords=True, export_normals=True, export_materials="EXPORT",
                                  export_extras=False, export_cameras=False, export_lights=False, export_animations=False)
        tri = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
        print("%-16s %6d triangles  %4d Ko  %d objets" % (self.fichier + ".glb", tri, os.path.getsize(chemin) // 1024,
                                                        sum(1 for o in bpy.data.objects if o.type == "MESH")))
