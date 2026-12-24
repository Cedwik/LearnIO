# 0.23.1 : les défauts corrigés de la page, à 1280 et à 412 px.
# Cadence réelle et format 5, message à 24 caisses, erreur de marche vue dans l'atelier, exercice réussi annoncé
# onglet fermé, texte de scène refusé gardé, lignes alternées, étiquette lisible en Folio.
from playwright.sync_api import sync_playwright
fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m)
    if not c: fails.append(m)
U = "http://127.0.0.1:8765/index.html"
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
TROIS = ("learnio-scene 5\nsol 14 8\n"
         "src 0.5 1.5 0 0 carton petit cadence 500\nconv 5 1.5 0 0 M1 long 8\nstop 8.9 1.5 0 0 B1\n"
         "src 0.5 3.5 0 0 carton petit cadence 500\nconv 5 3.5 0 0 M2 long 8\nstop 8.9 3.5 0 0 B2\n"
         "src 0.5 5.5 0 0 carton petit cadence 500\nconv 5 5.5 0 0 M3 long 8\nstop 8.9 5.5 0 0 B3\n")
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    for W in (1280, 412):
        cx = b.new_context(viewport={"width": W, "height": 900}, has_touch=W < 500)
        pg = cx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.set_default_timeout(60000)
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(400)
        if pg.get_attribute("#v2d", "aria-pressed") != "true": pg.click("#v2d")
        T = lambda s: pg.inner_text(s)
        tab = lambda t: pg.evaluate("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t)
        def scene(text):
            pg.click("#mEdit"); pg.fill("#sceneText", text); pg.click("#applyText"); pg.wait_for_timeout(300)
        def prog(text):
            pg.click("#mSim"); tab("prog"); pg.fill("#src", text); pg.click("#bLoad"); pg.wait_for_timeout(300)
            if pg.get_attribute("#bRun", "aria-pressed") != "true": pg.click("#bRun")
        def model(m):
            pg.select_option("#model", m); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)

        # --- Format 5 et anciennes cadences
        model("tri")
        st = pg.input_value("#sceneText")
        ok(st.startswith("learnio-scene 5\n") and "carton cadence 2000" in st, f"{W}: modèle Tri écrit au format 5, cadence 2 s (avant : 1 s affichée, 2 s réelles)")
        model("machines")
        pg.click("#mSim"); pg.wait_for_timeout(300)
        chips = pg.evaluate("[...document.querySelectorAll('[data-src=every] button')].map(b=>[b.textContent,b.getAttribute('aria-pressed')])")
        ok(["4 s", "true"] in chips, f"{W}: cadence hors liste (4 s) montrée et cochée {chips}")
        scene("learnio-scene 4\nsol 12 4\nsrc 0.5 1.5 0 0 carton cadence 1000\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\n")
        st = pg.input_value("#sceneText")
        ok(st.startswith("learnio-scene 5\n") and "cadence 2000" in st and "chargée" in T("#textMsg"), f"{W}: texte au format 4 relu, cadence réécrite")

        # --- Texte refusé : gardé, message visible juste dessous
        bad = st + "robot 3 3 0 0 R1\n"
        pg.fill("#sceneText", bad); pg.click("#applyText"); pg.wait_for_timeout(300)
        bb = pg.locator("#textMsg").bounding_box(); vh = pg.viewport_size["height"]
        ok("ligne 6" in T("#textMsg") and "Rien n'a changé" in T("#textMsg") and "err" in pg.get_attribute("#textMsg", "class"), f"{W}: message d'erreur avec la ligne : {T('#textMsg')[:90]}")
        ok(bb and 0 <= bb["y"] and bb["y"] + bb["height"] <= vh, f"{W}: message dans l'écran (y={bb and round(bb['y'])})")
        ok(pg.input_value("#sceneText") == bad, f"{W}: le texte refusé reste dans le champ")
        ok(not pg.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth"), f"{W}: pas de débordement")

        # --- Cadence réelle : 1 s réglée = une caisse par seconde simulée
        scene("learnio-scene 5\nsol 12 4\nsrc 0.5 1.5 0 0 carton cadence 1000\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\n")
        prog("M1 := TRUE;")
        pg.click("#bReset"); pg.wait_for_timeout(200)
        if pg.get_attribute("#bRun", "aria-pressed") != "true": pg.click("#bRun")
        pg.wait_for_timeout(9000)
        r = pg.evaluate("[parseInt(document.getElementById('scan').textContent,10), parseInt(document.querySelector('#srcPanel .srccard, #srcPanel').textContent.match(/(\\d+) sortie/)[1],10)]")
        ok(r[0] > 300 and abs(r[1] - r[0] / 100) <= 1.5, f"{W}: {r[1]} caisses en {r[0]} cycles de 10 ms (cadence 1 s)")

        # --- 24 caisses : la ligne d'état le dit
        scene(TROIS)
        prog("M1 := TRUE; M2 := TRUE; M3 := TRUE; B1 := TRUE; B2 := TRUE; B3 := TRUE;")
        seen = False
        for _ in range(60):
            pg.wait_for_timeout(500)
            if "24 caisses" in T("#story"): seen = True; break
        ok(seen, f"{W}: ligne d'état au maximum de caisses : {T('#story')[:80]}")

        # --- Erreur pendant la marche : visible dans l'atelier
        model("simple")
        prog("VAR\n  nb : INT;\nEND_VAR\nnb := 5 / (nb - nb);\nM1 := BP_MARCHE;")
        pg.wait_for_timeout(600)
        ok(pg.get_attribute("#ledErr", "class").find("on") >= 0, f"{W}: l'automate est en erreur")
        pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(1200)
        ok("Arrêté sur une erreur" in T("#atState") and "bad" in pg.get_attribute("#atState", "class"), f"{W}: atelier, état : {T('#atState')}")
        ok(pg.get_attribute("#atRun", "aria-pressed") == "false" and pg.get_attribute("#atStop", "aria-pressed") == "true", f"{W}: atelier, STOP enfoncé")
        ok("Arrêt pendant la marche" in T("#atErrBar") and "bad" in pg.get_attribute("#atErrBar", "class"), f"{W}: atelier, barre : {T('#atErrBar')[:90]}")
        ok("arrêté pendant la marche" in T("#atInfoList"), f"{W}: atelier, cause dans les informations")
        pg.click("#atClose"); pg.wait_for_timeout(200)
        prog("M1 := BP_MARCHE;")
        pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(1200)
        ok("Aucune erreur" in T("#atErrBar") and "Chargé" in T("#atState") and pg.get_attribute("#atRun", "aria-pressed") == "true", f"{W}: atelier, programme corrigé : {T('#atState')} / {T('#atErrBar')}")
        # étiquette de l'arbre lisible en Folio
        pg.click("#atClose"); pg.select_option("#themeSel", "folio"); pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(400)
        col = pg.evaluate("getComputedStyle(document.querySelector('#atTree .ico.tag')).color")
        ok(col == "rgb(232, 234, 237)", f"{W}: étiquette de l'arbre claire sur fond sombre en Folio ({col})")
        pg.click("#atClose"); pg.select_option("#themeSel", "pupitre")

        # --- Exercice réussi annoncé onglet Exercices fermé
        tab("exo"); pg.wait_for_timeout(150); pg.select_option("#exoSel", "0"); pg.click("#exoStart"); pg.click("#exoStart"); pg.wait_for_timeout(400)
        pg.click("#exoSol"); pg.click("#exoSol"); pg.wait_for_timeout(300)
        tab("prog"); pg.wait_for_timeout(200)
        ok(not pg.is_visible("#exoMsg"), f"{W}: onglet Exercices fermé")
        btn = pg.locator("#deskBtns .push").first; btn.scroll_into_view_if_needed(); btn.dispatch_event("pointerdown")
        won = False
        for _ in range(60):
            pg.wait_for_timeout(500)
            if "Exercice réussi" in T("#story"): won = True; break
        btn.dispatch_event("pointerup")
        ok(won, f"{W}: réussite annoncée dans la ligne d'état : {T('#story')[:70]}")
        pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(900)
        ok("Exercice réussi" in T("#atInfoList"), f"{W}: réussite annoncée dans l'atelier")
        pg.click("#atClose")

        # --- Listes : une ligne sur deux
        z = lambda sel: pg.evaluate("(s)=>[...document.querySelectorAll(s)].slice(0,4).map(e=>getComputedStyle(e).backgroundImage!=='none')", sel)
        tab("vars"); pg.wait_for_timeout(200)
        ok(z("#ins .io")[:2] == [False, True] and z("#outs .io")[:2] == [False, True], f"{W}: Variables, une ligne sur deux {z('#ins .io')} {z('#outs .io')}")
        for n in ("A", "B", "C"):
            pg.fill("#saveName", "essai " + n); pg.click("#saveBtn"); pg.wait_for_timeout(150)
        ok(z("#saveList li")[:3] == [False, True, False], f"{W}: Mes créations, une ligne sur deux {z('#saveList li')}")
        pg.click("#mEdit"); pg.wait_for_timeout(200)
        ok(z("#deskList .row")[:3] == [False, True, False], f"{W}: pupitre en Édition, une ligne sur deux {z('#deskList .row')}")
        ok(not pg.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth"), f"{W}: pas de débordement en Édition")
        ok(not errs, f"{W}: aucune erreur JavaScript {errs[:2]}")
        pg.screenshot(path=f"/tmp/fix1_{W}.png", full_page=False)
        cx.close()
    b.close()
print("ÉCHECS", fails)
