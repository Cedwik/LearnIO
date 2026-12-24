# 0.23.1 : « Modifier en LAD dans l'atelier » (onglet Ladder) ouvre Main en CONT, même s'il était en LOG ou en SCL.
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in (1280,412):
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=W<500); pg=cx.new_page(); pg.set_default_timeout(90000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
        pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        tab=lambda t: pg.evaluate("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t)
        lang=lambda: pg.locator(".at-bhead select").first
        kinds=lambda: pg.evaluate("[document.querySelectorAll('#atBody .lad-el').length, document.querySelectorAll('#atBody .fbd-box, #atBody .fbd-leaf').length]")
        # Main en SCL au départ
        tab("lad"); pg.wait_for_timeout(200); pg.evaluate("document.getElementById('atOpen3').click()"); pg.wait_for_timeout(900)
        k=kinds(); ok(lang().input_value()=="LAD" and k[0]>0 and k[1]==0, f"{W}: depuis le SCL, Main s'ouvre en CONT {k}")
        # on le met en LOG, on charge, on ferme
        lang().select_option("FBD"); pg.wait_for_timeout(700); k=kinds(); ok(k[0]==0 and k[1]>0, f"{W}: bloc passé en LOG {k}")
        pg.click("#atLoad"); pg.wait_for_timeout(500); pg.click("#atClose"); pg.wait_for_timeout(300)
        tab("lad"); pg.wait_for_timeout(200); pg.evaluate("document.getElementById('atOpen3').click()"); pg.wait_for_timeout(900)
        k=kinds(); ok(lang().input_value()=="LAD" and k[0]>0 and k[1]==0, f"{W}: depuis le LOG, « Modifier en LAD » ouvre Main en CONT {k}")
        ok(pg.locator("#atBody .net").count()==7, f"{W}: les sept réseaux sont là")
        pg.click("#atUndo"); pg.wait_for_timeout(500); k=kinds(); ok(lang().input_value()=="FBD" and k[1]>0, f"{W}: Annuler revient au LOG {k}")
        ok(not errs, f"{W}: aucune erreur JavaScript {errs[:2]}")
        cx.close()
    b.close()
print("ÉCHECS", fails)
