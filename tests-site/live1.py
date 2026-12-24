# Visualisation de l'atelier : les réseaux ne sont plus reconstruits en continu, les clics ne se perdent pas.
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m)
    if not c: fails.append(m)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"])
    for W in (1280,412):
        pg=b.new_page(viewport={"width":W,"height":900}); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto("http://127.0.0.1:8765/index.html"); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(500)
        pg.click("#bRun"); pg.click(".tabs button[data-tab=lad]"); pg.click("#atOpen3"); pg.wait_for_timeout(700)
        if pg.get_attribute("#atMon","aria-pressed")!="true": pg.click("#atMon")
        pg.wait_for_timeout(600)
        n=pg.locator("#atBody .net").count(); ok(n>=3, f"{W}: {n} réseaux")
        # marque chaque carte et chaque dessin : après 3 s à l'arrêt, rien n'a été reconstruit
        pg.evaluate("document.querySelectorAll('#atBody .net').forEach((e,i)=>{e.dataset.z='c'+i; e.querySelector('svg').dataset.z='s'+i;})")
        pg.wait_for_timeout(3000)
        kept=pg.evaluate("[document.querySelectorAll('#atBody .net[data-z]').length, document.querySelectorAll('#atBody .net svg[data-z]').length]")
        ok(kept==[n,n], f"{W}: rien n'est redessiné quand rien ne change {kept}")
        # on appuie sur MARCHE (bouton du pupitre) : le réseau concerné change, les cartes restent
        pg.evaluate("document.querySelector('#deskBtns .push').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))"); pg.wait_for_timeout(900)
        kept2=pg.evaluate("[document.querySelectorAll('#atBody .net[data-z]').length, document.querySelectorAll('#atBody .net svg[data-z]').length]")
        ok(kept2[0]==n and kept2[1]<n, f"{W}: seuls les réseaux qui changent sont redessinés {kept2}")
        ok(pg.locator("#atBody .lad-el.on, #atBody .w.on").count()>0, f"{W}: le courant s'affiche")
        pg.evaluate("document.querySelector('#deskBtns .push').dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))")
        # 30 clics sur des éléments pendant que l'usine tourne : chacun sélectionne bien son élément
        good=0
        for i in range(30):
            els=pg.locator("#atBody .lad-el"); k=i%els.count()
            els.nth(k).click(); pg.wait_for_timeout(60)
            if pg.locator("#atBody .lad-el.sel").count()==1: good+=1
        ok(good==30, f"{W}: {good}/30 clics pris en compte pendant la visualisation")
        ok(not errs, f"{W}: erreurs {errs}"); pg.close()
    print("ÉCHECS", fails)
