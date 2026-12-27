# 0.36.0 : style des convoyeurs dans la vue 3D, essayé au doigt sur un téléphone simulé, puis sur un grand écran.
#  - la rangée « Convoyeurs » n'existe qu'en 3D (aucun bouton mort en 2D) ; quatre boutons d'au moins 44 px, « Tôle » choisi au départ ;
#  - les quatre modèles sont chargés (les trois autres après l'ouverture, pour que le changement soit immédiat et marche hors connexion) ;
#  - un toucher change le style : bouton coloré, réglage gardé, usine redessinée, images du catalogue refaites, aucune erreur ;
#  - le réglage survit au rechargement de la page ; une valeur abîmée dans le stockage revient au style de départ ;
#  - un modèle qui ne se charge pas (hors connexion) : le site le dit et garde le style en cours.
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "doigt"))
import commun
commun.U = "http://127.0.0.1:8765/index.html"
from commun import Tel

fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)

BTN = "[...document.querySelectorAll('#cvSeg button')].map(b=>{const r=b.getBoundingClientRect(); return [b.dataset.style, b.getAttribute('aria-pressed'), Math.round(r.width*10)/10, Math.round(r.height*10)/10, b.textContent]})"

def essai(t, nom):
    ev = t.ev; T = nom + " : "; vus = []
    t.pg.on("response", lambda r: vus.append(r.url.split("/")[-1].split("?")[0]) if "/modeles3d/convoyeur" in r.url and r.status == 200 else None)
    choisi = lambda: [b[0] for b in ev(BTN) if b[1] == "true"]
    garde = lambda: ev("localStorage.getItem('learnio.convoyeur')")
    image = lambda: (t.pg.evaluate("document.getElementById('scene3d').scrollIntoView({block:'start'})"), t.pg.wait_for_timeout(900), t.pg.locator("#scene3d").screenshot())[2]
    style = lambda s, w=1600: t.tap("#cvSeg button[data-style=%s]" % s, wait=w)

    # 1. En 2D : pas de rangée
    t.tap("#v2d"); t.pg.wait_for_timeout(300)
    ok(ev("document.getElementById('cvWrap').hidden") is True, T + "1. en 2D, la rangée « Convoyeurs » n'est pas affichée")
    # 2. En 3D : quatre boutons, « Tôle » choisi
    t.trois_d(); t.pg.wait_for_timeout(2500); b = ev(BTN)
    ok(ev("document.getElementById('cvWrap').hidden") is False and [x[0] for x in b] == ["tole", "tube", "atelier", "classique"], T + "2. en 3D, quatre styles proposés %s" % [x[4] for x in b])
    ok(all(x[2] >= 44 and x[3] >= 43.5 for x in b), T + "3. boutons d'au moins 44 px %s" % [(x[2], x[3]) for x in b])
    ok(choisi() == ["tole"] and garde() is None, T + "4. « Tôle » est le style de départ")
    for _ in range(40):
        if len(set(vus)) >= 4: break
        t.pg.wait_for_timeout(250)
    ok(set(vus) == {"convoyeur.glb", "convoyeur-tube.glb", "convoyeur-atelier.glb", "convoyeur-classique.glb"}, T + "5. les quatre modèles sont chargés %s" % sorted(set(vus)))
    # 3. Changer de style au doigt
    a = image(); style("tube"); c = image()
    ok(choisi() == ["tube"] and garde() == "tube", T + "6. toucher « Tube » : choisi et gardé")
    ok(a != c, T + "7. l'usine est redessinée")
    style("classique"); d = image(); ok(choisi() == ["classique"] and garde() == "classique" and d != c, T + "8. puis « Classique »")
    style("atelier"); style("tole"); e = image()
    ok(choisi() == ["tole"] and garde() == "tole" and e != d, T + "9. « Atelier », puis retour à « Tôle »")
    ok("pu être chargé" not in ev("document.getElementById('viewHint').textContent"), T + "10. aucun message d'échec")
    # 4. Catalogue : les images des convoyeurs suivent le style
    t.tap("#mEdit"); t.pg.wait_for_timeout(600)
    n0 = ev("(()=>{const c=document.querySelector('#tools button[data-tool=conv] canvas.thumb'); if(!c) return 0; c.dataset.avant='1'; return document.querySelectorAll('#tools canvas.thumb').length})()")
    style("tube")
    ok(n0 > 10 and ev("(()=>{const c=document.querySelector('#tools button[data-tool=conv] canvas.thumb'); return !!c && !c.dataset.avant})()")
       and ev("document.querySelectorAll('#tools canvas.thumb').length") == n0, T + "11. catalogue : l'image du convoyeur est refaite, les autres restent (%s images)" % n0)
    t.tap("#mSim")
    # 5. Le réglage survit au rechargement
    t.boot(clear=False); t.trois_d(); t.pg.wait_for_timeout(1500)
    ok(choisi() == ["tube"] and garde() == "tube", T + "12. après rechargement, « Tube » est toujours choisi")
    t.tap("#v2d"); ok(ev("document.getElementById('cvWrap').hidden") is True, T + "13. retour en 2D : la rangée disparaît")
    # 6. Valeur abîmée dans le stockage
    ev("localStorage.setItem('learnio.convoyeur', '<img src=x onerror=alert(1)>')"); t.boot(clear=False); t.trois_d(); t.pg.wait_for_timeout(1200)
    ok(choisi() == ["tole"] and not t.dialogs, T + "14. une valeur abîmée revient à « Tôle »")
    ok(not t.errs, T + "15. aucune erreur de page %s" % t.errs[:2])

def panne(nom):
    """Un modèle qui ne se charge pas : le site le dit et garde le style en cours."""
    t = Tel(service_workers="block"); T = nom + " : "   # sans gardien hors connexion : c'est lui, sinon, qui irait chercher le fichier
    t.pg.route("**/modeles3d/convoyeur-atelier.glb*", lambda r: r.abort())
    t.boot(); t.trois_d(); t.pg.wait_for_timeout(2500)
    t.tap("#cvSeg button[data-style=atelier]", wait=1500)
    dit = t.ev("document.getElementById('viewHint').textContent")
    ok("pu être chargé" in dit and t.ev("document.querySelector('#cvSeg button[aria-pressed=true]').dataset.style") == "tole" and t.ev("localStorage.getItem('learnio.convoyeur')") is None,
       T + "16. modèle introuvable : le site le dit (« %s… ») et garde « Tôle »" % dit[:44])
    t.tap("#cvSeg button[data-style=tube]", wait=1500)
    ok(t.ev("document.querySelector('#cvSeg button[aria-pressed=true]').dataset.style") == "tube" and "pu être chargé" not in t.ev("document.getElementById('viewHint').textContent"),
       T + "17. un autre style se choisit ensuite, et le message s'efface")
    ok(not t.errs, T + "18. aucune erreur de page %s" % t.errs[:2])
    t.close()

t = Tel(); t.boot(); essai(t, "téléphone"); t.close()
t = Tel(1300, 900); t.boot(); essai(t, "grand écran au doigt"); t.close()
panne("téléphone, hors connexion")
print("TOUT PASSE" if not fails else "ÉCHECS :\n  " + "\n  ".join(fails))
sys.exit(1 if fails else 0)
