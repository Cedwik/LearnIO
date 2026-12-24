# Thèmes : choix, mémoire, valeur refusée, autre fenêtre, cartouche, plan 2D et vue 3D, téléphone.
import io
from playwright.sync_api import sync_playwright
from PIL import Image
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
def px(pg,sel,fx,fy):
    bb=pg.locator(sel).bounding_box(); im=Image.open(io.BytesIO(pg.screenshot(clip={"x":bb["x"]+bb["width"]*fx-2,"y":bb["y"]+bb["height"]*fy-2,"width":4,"height":4}))).convert("RGB"); return im.getpixel((2,2))
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"])
    for W in (1280,412):
        cx=b.new_context(viewport={"width":W,"height":900}); pg=cx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(400)
        th=lambda p=pg: p.evaluate("document.documentElement.dataset.theme")
        ok(th()=="pupitre" and pg.input_value("#themeSel")=="pupitre", f"{W}: thème de départ Pupitre")
        if pg.get_attribute("#v2d","aria-pressed")!="true": pg.click("#v2d")
        seen={}; floor={}
        for t in ("folio","atelier","pupitre"):
            pg.select_option("#themeSel",t); pg.wait_for_timeout(350)
            seen[t]=pg.evaluate("getComputedStyle(document.body).backgroundColor"); pg.evaluate("document.getElementById('stage').scrollIntoView({block:'start'})"); pg.wait_for_timeout(150)
            c=pg.evaluate("document.getElementById('scene').learnioPos(10.5,6.5,0)"); im=Image.open(io.BytesIO(pg.screenshot(clip={"x":c[0]-2,"y":c[1]-2,"width":4,"height":4}))).convert("RGB"); floor[t]=im.getpixel((2,2))
            ok(th()==t, f"{W}: thème {t} appliqué")
            ok(pg.locator("#cartouche").is_visible()==(t=="folio"), f"{W}: cartouche {'visible' if t=='folio' else 'caché'} en {t}")
            ok(not pg.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth"), f"{W}: pas de débordement en {t}")
            r=pg.evaluate("[...document.querySelectorAll('#deskBtns .push')].every(e=>getComputedStyle(e).borderRadius.startsWith('50%'))"); ok(r, f"{W}: boutons du pupitre ronds en {t}")
        ok(len(set(seen.values()))==3, f"{W}: trois fonds de page différents {sorted(seen.values())}")
        ok(len(set(floor.values()))==3 and sum(floor["folio"])>700 and sum(floor["pupitre"])<200, f"{W}: le sol du plan 2D suit le thème {floor}")
        pg.select_option("#themeSel","folio"); pg.wait_for_timeout(200)
        ct=pg.inner_text("#cartouche"); ver=pg.evaluate("document.querySelector('script[src^=\"app.js\"]').src.split('?v=')[1]"); ok("12 × 8 m" in ct and ver in ct and "Learn I/O" in ct, f"{W}: cartouche rempli")
        # mémoire : le thème est là avant même que l'application démarre
        pg.goto(U); early=th(); pg.wait_for_selector("#deskBtns .push"); ok(early=="folio" and pg.input_value("#themeSel")=="folio", f"{W}: thème gardé au rechargement, mis avant le démarrage")
        # autre fenêtre du site : elle suit
        p2=cx.new_page(); p2.goto(U); p2.wait_for_selector("#deskBtns .push"); pg.select_option("#themeSel","atelier"); p2.wait_for_timeout(500)
        ok(th(p2)=="atelier", f"{W}: l'autre fenêtre suit le changement"); p2.close()
        # valeur abîmée dans le stockage : thème par défaut
        pg.evaluate("localStorage.setItem('learnio.theme.v1','<img src=x onerror=alert(1)>')"); pg.goto(U); pg.wait_for_selector("#deskBtns .push")
        ok(th()=="pupitre" and pg.input_value("#themeSel")=="pupitre", f"{W}: valeur refusée, retour au thème Pupitre")
        # vue 3D : le fond suit le thème
        bg={}
        pg.click("#v3d"); pg.wait_for_selector("#scene3d canvas"); pg.wait_for_timeout(3500)
        for t in ("pupitre","folio","atelier"):
            pg.select_option("#themeSel",t); pg.wait_for_timeout(1800); pg.evaluate("document.getElementById('scene3d').scrollIntoView({block:'start'})"); pg.wait_for_timeout(200); bg[t]=px(pg,"#scene3d canvas",0.5,0.03)
        ok(sum(bg["pupitre"])<160 and sum(bg["folio"])>690 and bg["atelier"][2]>bg["atelier"][0]+15, f"{W}: fond de la vue 3D selon le thème {bg}")
        ok(not errs, f"{W}: erreurs {errs}"); cx.close()
    print("ÉCHECS", fails)
