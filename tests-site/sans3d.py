# 0.30.1 : un appareil sans WebGL 2 (vieux navigateur, vieille carte graphique). La vue 3D ne peut pas s'ouvrir :
#  - le site le vérifie avant de charger la 3D, et l'explique en français (plus de message brut de la bibliothèque) ;
#  - le plan 2D reste en place et tout le reste marche ; « 2D » retire le message ;
#  - au chargement (la 3D s'ouvre d'office), un mot suffit ; aucune erreur dans la page.
import sys
from playwright.sync_api import sync_playwright
fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)
U = "http://127.0.0.1:8765/index.html"
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
SANS = "(()=>{const g=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){ if(/webgl/i.test(String(t))) return null; return g.call(this,t,...a); };})()"
UNE_FOIS = "(()=>{const g=HTMLCanvasElement.prototype.getContext; let n=0; HTMLCanvasElement.prototype.getContext=function(t,...a){ if(/webgl/i.test(String(t)) && n++>0) return null; return g.call(this,t,...a); };})()"
HUMAIN = "Object.defineProperty(Navigator.prototype,'webdriver',{get:()=>false})"
def page(b, scripts, tel=False):
    cx = b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True) if tel else b.new_context(viewport={"width": 1280, "height": 900})
    pg = cx.new_page(); pg.set_default_timeout(60000)
    errs, cons, reqs = [], [], []
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: cons.append(m.text) if m.type == "error" else None); pg.on("request", lambda r: reqs.append(r.url))
    for s in scripts: pg.add_init_script(s)
    pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(700)
    return pg, errs, cons, reqs
hint = lambda pg: pg.inner_text("#viewHint")
etat = lambda pg: (pg.get_attribute("#v2d", "aria-pressed"), pg.get_attribute("#v3d", "aria-pressed"), pg.is_visible("#scene"), pg.is_visible("#scene3d"))
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    T = "A. sans WebGL 2, à la souris : "
    pg, errs, cons, reqs = page(b, [SANS])
    h0 = hint(pg)
    pg.click("#v3d"); pg.wait_for_timeout(600)
    ok("WebGL 2" in hint(pg) and "plan 2D" in hint(pg) and "navigateur à jour" in hint(pg), T + "1. « 3D » : le site explique pourquoi, et quoi essayer (« %s… »)" % hint(pg)[:60])
    ok(etat(pg) == ("true", "false", True, False), T + "2. le plan 2D reste affiché, « 2D » reste enfoncé")
    ok(not errs and not [c for c in cons if "THREE" in c or "WebGL" in c], T + "3. aucune erreur dans la page, plus de message brut de la bibliothèque %s" % (errs + cons)[:2])
    ok(not [u for u in reqs if "three" in u or "vue3d" in u], T + "4. la 3D n'est même pas téléchargée")
    ok(not pg.is_disabled("#v3d") and pg.inner_text("#v3d") == "3D", T + "5. le bouton « 3D » reste utilisable (il redit le message)")
    pg.click("#v2d"); pg.wait_for_timeout(300)
    ok(hint(pg) == h0, T + "6. « 2D » retire le message et rend l'aide du plan")
    pg.click("#mEdit"); pg.wait_for_timeout(400); n = pg.locator("#tools button[data-tool]").count()
    pg.click("#tools button[data-tool=bin]"); pg.wait_for_timeout(200)
    ok(n > 10 and pg.get_attribute("#tools button[data-tool=bin]", "aria-pressed") == "true" and not errs, T + "7. l'Édition marche en 2D (%d outils, sans leurs images 3D)" % n)
    pg.context.close()

    T = "B. sans WebGL 2, au chargement : "
    pg, errs, cons, reqs = page(b, [SANS, HUMAIN])
    ok("Vue 3D indisponible" in hint(pg) and etat(pg) == ("true", "false", True, False), T + "1. la 3D s'ouvre d'office : ici un mot suffit, et le plan 2D est là (« %s »)" % hint(pg)[:70])
    ok(not errs and not [c for c in cons if "THREE" in c], T + "2. aucune erreur")
    pg.click("#v3d"); pg.wait_for_timeout(400)
    ok("navigateur à jour" in hint(pg), T + "3. « 3D » donne l'explication complète")
    pg.context.close()

    T = "C. WebGL 2 annoncé mais refusé à la 3D : "
    pg, errs, cons, reqs = page(b, [UNE_FOIS])
    pg.click("#v3d"); pg.wait_for_timeout(2500)
    ok("WebGL 2" in hint(pg) and etat(pg) == ("true", "false", True, False) and not errs, T + "1. la bibliothèque échoue : même explication, retour au plan 2D, la page tient (« %s… »)" % hint(pg)[:50])
    ok(not pg.is_disabled("#v3d") and pg.inner_text("#v3d") == "3D", T + "2. le bouton « 3D » est rendu")
    pg.context.close()

    T = "D. sans WebGL 2, au doigt : "
    pg, errs, cons, reqs = page(b, [SANS], tel=True)
    c = pg.evaluate("(()=>{const e=document.getElementById('v3d'); e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]})()")
    pg.touchscreen.tap(c[0], c[1]); pg.wait_for_timeout(600)
    ok("WebGL 2" in hint(pg) and etat(pg)[:2] == ("true", "false") and not errs, T + "1. toucher « 3D » : la même explication")
    ok(pg.evaluate("(()=>{const e=document.getElementById('viewHint'); return e.scrollWidth<=e.clientWidth+1})()"), T + "2. le message tient dans la largeur du téléphone")
    pg.context.close()

    T = "E. avec WebGL 2 : "
    pg, errs, cons, reqs = page(b, [])
    pg.click("#v3d")
    for _ in range(80):
        if pg.get_attribute("#v3d", "aria-pressed") == "true": break
        pg.wait_for_timeout(200)
    ok(etat(pg) == ("false", "true", False, True) and not errs, T + "1. la vue 3D s'ouvre comme avant")
    b.close()
print(("ÉCHECS : %d" % len(fails)) if fails else "TOUT PASSE")
sys.exit(1 if fails else 0)
