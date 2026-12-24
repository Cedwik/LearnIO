# 0.23.2 : ordre de départ des cadres, usine gardée en vue sur grand écran, message « Plateau retenu ».
import json
from playwright.sync_api import sync_playwright
fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m)
    if not c: fails.append(m)
U = "http://127.0.0.1:8765/index.html"
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
LIFT = "learnio-scene 1\ngrid 10 4\nsrc 0 1 E carton grand max 1\nconv 1 1 E M1\nconv 2 1 E\nlift 3 1 E L1\nsens 3 1 opt S_L\nconv 4 1 E M2 haut\nconv 5 1 E haut\nbin 6 1\n"
# Le convoyeur d'amenée s'arrête dès que la cellule du plateau voit la grande caisse : elle dépasse encore de 10 cm
BLOQUE = "VAR m : BOOL; END_VAR\nM1 := NOT S_L; M2 := TRUE;\nIF S_L AND L1_BAS THEN m := TRUE; END_IF;\nL1_MONTE := m; L1_M := L1_BAS AND NOT S_L;"
LIBRE = "VAR m : BOOL; t : TON; END_VAR\nM1 := TRUE; M2 := TRUE;\nIF S_L AND L1_BAS THEN m := TRUE; END_IF;\nt(IN := L1_HAUT AND NOT S_L, PT := T#600ms);\nIF t.Q THEN m := FALSE; END_IF;\nL1_MONTE := m; L1_M := (L1_BAS AND NOT S_L) OR L1_HAUT;"
ORDER = "['plcCard','modCard','progHead','creaCard'].map(i=>[i,Math.round(document.getElementById(i).getBoundingClientRect().top+scrollY)]).sort((a,b)=>a[1]-b[1]).map(x=>x[0])"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    for W in (1280, 412):
        def page(store=None):
            cx = b.new_context(viewport={"width": W, "height": 800}, has_touch=W < 500)
            pg = cx.new_page(); pg.set_default_timeout(60000)
            if store: pg.add_init_script("if(!sessionStorage.getItem('z')){sessionStorage.setItem('z','1');localStorage.setItem('learnio.panneau.ordre'," + json.dumps(json.dumps(store)) + ");}")
            pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(400)
            if pg.get_attribute("#v2d", "aria-pressed") != "true": pg.click("#v2d")
            return cx, pg
        # --- Ordre de départ, et ordres déjà choisis
        cx, pg = page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        o = pg.evaluate(ORDER); ok(o == ["plcCard", "modCard", "progHead", "creaCard"], f"{W}: ordre de départ : Automate, Modèles, Programme, Mes créations {o}")
        T = lambda s: pg.inner_text(s)
        tab = lambda t: pg.evaluate("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t)
        if W == 1280:
            # En Simulation, l'usine reste en vue quand on fait défiler jusqu'au programme
            tab("prog"); pg.evaluate("document.getElementById('src').scrollIntoView({block:'center'})"); pg.wait_for_timeout(300)
            st = pg.locator("#stage").bounding_box(); sr = pg.locator("#src").bounding_box()
            ok(pg.evaluate("scrollY") > 100 and st["y"] >= 0 and st["y"] + st["height"] <= 800 + 1 and sr["y"] < 800, f"{W}: usine et programme visibles ensemble (défilement {pg.evaluate('scrollY')}, usine y={round(st['y'])}, programme y={round(sr['y'])})")
            pg.screenshot(path="/tmp/plat1_ensemble.png")
            pg.evaluate("scrollTo(0,0)"); pg.click("#mEdit"); pg.wait_for_timeout(200)
            pg.evaluate("scrollTo(0,600)"); pg.wait_for_timeout(200)
            ok(pg.locator("#stage").bounding_box()["y"] < -300, f"{W}: en Édition, la page défile comme avant")
            pg.evaluate("scrollTo(0,0)"); pg.click("#mSim")
        else:
            d = pg.locator("#desk").bounding_box(); r = pg.locator("#bRun").bounding_box()
            ok(0 < r["y"] - (d["y"] + d["height"]) < 420, f"{W}: RUN à {round(r['y'] - d['y'] - d['height'])} px sous le pupitre")
        # --- Plateau retenu : la ligne d'état le dit, puis la caisse est dégagée
        pg.click("#mEdit"); pg.fill("#sceneText", LIFT); pg.click("#applyText"); pg.wait_for_timeout(300)
        ok("chargée" in T("#textMsg"), f"{W}: usine à ascenseur chargée")
        pg.click("#mSim"); tab("prog"); pg.fill("#src", BLOQUE); pg.click("#bLoad"); pg.wait_for_timeout(300)
        if pg.get_attribute("#bRun", "aria-pressed") != "true": pg.click("#bRun")
        seen = False
        for _ in range(50):
            pg.wait_for_timeout(400)
            if "Plateau retenu" in T("#story"): seen = True; break
        ok(seen, f"{W}: « Plateau retenu » dans la ligne d'état : {T('#story')[:70]}")
        pg.fill("#src", LIBRE); pg.click("#bLoad"); pg.wait_for_timeout(300)
        if pg.get_attribute("#bRun", "aria-pressed") != "true": pg.click("#bRun")
        done = False
        for _ in range(60):
            pg.wait_for_timeout(400)
            if "Plateau retenu" not in T("#story") and pg.evaluate("[...document.querySelectorAll('#counts .count b, .counts b')].some(e=>e.textContent.trim()==='1')"): done = True; break
        ok("Plateau retenu" not in T("#story"), f"{W}: convoyeur relancé, le plateau part : {T('#story')[:60]}")
        ok(not pg.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth"), f"{W}: pas de débordement")
        ok(not errs, f"{W}: aucune erreur JavaScript {errs[:2]}")
        cx.close()
        # --- Ancien ordre de départ enregistré (un cadre avait été replié) : le nouvel ordre s'applique
        cx, pg = page(["mod", "crea", "plc", "prog"]); o = pg.evaluate(ORDER)
        ok(o == ["plcCard", "modCard", "progHead", "creaCard"], f"{W}: ancien ordre de départ remplacé {o}"); cx.close()
        # --- Ordre choisi par l'utilisateur : gardé
        cx, pg = page(["crea", "prog", "mod", "plc"]); o = pg.evaluate(ORDER)
        ok(o == ["creaCard", "progHead", "modCard", "plcCard"], f"{W}: ordre choisi gardé {o}")
        # un changement s'enregistre sous la nouvelle clé et tient au rechargement
        pg.evaluate("document.querySelector('#plcCard .mv.up').click()"); pg.wait_for_timeout(150)
        pg.reload(); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300); o = pg.evaluate(ORDER)
        ok(o == ["creaCard", "progHead", "plcCard", "modCard"], f"{W}: nouvel ordre gardé au rechargement {o}"); cx.close()
    b.close()
print("ÉCHECS", fails)
