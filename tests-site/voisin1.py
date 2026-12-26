# 0.30.3 : en bas de Learn I/O, un bouton mène à Court-Jus (schémas électriques), logé dans un dossier du site
# en attendant son propre dépôt. Le gardien hors connexion de Learn I/O ne doit rien garder de Court-Jus :
# sinon la page de Court-Jus remplacerait la copie hors connexion de Learn I/O.
import os, sys
from playwright.sync_api import sync_playwright
fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)
U = os.environ.get("LEARNIO_URL", "http://127.0.0.1:8765/index.html")
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
CACHE = r"""async () => { const o = { index: '', cj: 0 }; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) { if (r.url.indexOf('/courtjus/') >= 0) o.cj++; }
  const i = await c.match(new URL('../index.html', location.href).href); if (i) o.index = (/<title>[^<]*<\/title>/.exec(await i.text()) || [''])[0]; } return o; }"""
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    for tel in (False, True):
        T = "téléphone. " if tel else "ordinateur. "
        cx = b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True) if tel else b.new_context(viewport={"width": 1280, "height": 860})
        pg = cx.new_page(); pg.set_default_timeout(30000); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(1500)
        lien = pg.locator("#lienCourtJus"); lien.scroll_into_view_if_needed()
        bx = lien.bounding_box()
        ok(lien.is_visible() and bx["height"] >= 44 and bx["x"] >= 0 and bx["x"] + bx["width"] <= pg.viewport_size["width"] and "Court-Jus" in lien.inner_text(), T + "1. en bas de Learn I/O, le bouton « %s » (%d × %d)" % (lien.inner_text(), bx["width"], bx["height"]))
        ok("Learn I/O, logiciel libre" in pg.inner_text("footer"), T + "2. la phrase du bas de page est toujours là")
        ok(pg.evaluate("() => !!navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true)"), T + "3. le gardien hors connexion de Learn I/O est en place")
        (lien.tap if tel else lien.click)()
        pg.wait_for_function("() => location.pathname.indexOf('/courtjus/') >= 0 && document.getElementById('sousTitre') && document.getElementById('sousTitre').textContent === \"Maison d'exemple\"")
        ok(pg.inner_text("h1") == "Court-Jus" and pg.locator("#plan g[data-t=pt]").count() == 12, T + "4. le bouton ouvre Court-Jus, qui démarre sur sa maison d'exemple")
        pg.wait_for_timeout(800)
        c = pg.evaluate(CACHE)
        ok(c["cj"] == 0 and "<title>Learn I/O" in c["index"], T + "5. rien de Court-Jus n'est gardé par Learn I/O, dont la page hors connexion reste la sienne (%d fichier de Court-Jus gardé, page gardée : %s)" % (c["cj"], c["index"][:60]))
        (pg.tap if tel else pg.click)("#bRegl"); pg.wait_for_timeout(200)
        retour = pg.locator("#fiche a", has_text="Retour à Learn I/O")
        ok(retour.count() == 1 and retour.bounding_box()["height"] >= 44, T + "6. dans les réglages de Court-Jus, « Retour à Learn I/O »")
        (retour.tap if tel else retour.click)()
        pg.wait_for_selector("#deskBtns .push")
        ok(pg.evaluate("() => location.pathname.indexOf('/courtjus/')") < 0 and "Learn I/O" in pg.title(), T + "7. qui ramène à Learn I/O")
        ok(not errs, T + "8. aucune erreur dans les pages %s" % errs[:1])
        cx.close()
    # Le cas d'un visiteur qui avait déjà Learn I/O 0.30.2 : son ancien gardien tient encore la page, le nouveau attend.
    # Toucher le bouton doit activer le nouveau avant de partir, sinon l'ancien garderait la page de Court-Jus à la place de celle de Learn I/O.
    import shutil, subprocess, tempfile, time
    ici = os.path.dirname(os.path.abspath(__file__)); docs = os.path.join(ici, "..", "docs")
    tmp = tempfile.mkdtemp(prefix="voisin-")
    for n in os.listdir(docs):
        if n != "sw.js": os.symlink(os.path.join(docs, n), os.path.join(tmp, n))
    vieux = subprocess.run(["git", "-C", os.path.join(ici, ".."), "show", "e0fc5b4:docs/sw.js"], capture_output=True, text=True).stdout
    ok("0.30.2" in vieux and "courtjus" not in vieux, "ancien gardien. 1. le gardien de la 0.30.2 est retrouvé dans l'historique")
    open(os.path.join(tmp, "sw.js"), "w").write(vieux)
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "8766", "--bind", "127.0.0.1"], cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(1.0)
        cx = b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True)
        pg = cx.new_page(); pg.set_default_timeout(30000)
        pg.goto("http://127.0.0.1:8766/index.html"); pg.wait_for_selector("#deskBtns .push")
        pg.wait_for_function("() => navigator.serviceWorker.ready.then(() => true)"); pg.wait_for_timeout(800)
        pg.reload(); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(800)
        ok(pg.evaluate("() => !!navigator.serviceWorker.controller"), "ancien gardien. 2. il tient la page")
        shutil.copyfile(os.path.join(docs, "sw.js"), os.path.join(tmp, "sw.js"))
        pg.evaluate("() => navigator.serviceWorker.getRegistration().then((r) => r.update())")
        pg.wait_for_function("() => navigator.serviceWorker.getRegistration().then((r) => !!r.waiting)")
        ok(True, "ancien gardien. 3. le nouveau gardien attend son tour")
        lien = pg.locator("#lienCourtJus"); lien.scroll_into_view_if_needed(); lien.tap()
        pg.wait_for_function("() => location.pathname.indexOf('/courtjus/') >= 0 && document.getElementById('sousTitre') && document.getElementById('sousTitre').textContent === \"Maison d'exemple\"")
        pg.wait_for_timeout(1000)
        c = pg.evaluate(CACHE)
        ok(c["cj"] == 0 and "<title>Learn I/O" in c["index"], "ancien gardien. 4. le bouton active le nouveau gardien avant de partir : rien de Court-Jus n'est gardé (%d), la page gardée reste « %s »" % (c["cj"], c["index"][:40]))
        ok(pg.evaluate("() => caches.keys()") == ["learnio-" + pg.evaluate("() => fetch('../sw.js').then((r) => r.text()).then((t) => /VERSION = '([^']+)'/.exec(t)[1])")], "ancien gardien. 5. l'ancienne copie hors connexion est effacée, il ne reste que la nouvelle")
        cx.close()
    finally:
        srv.terminate(); shutil.rmtree(tmp, ignore_errors=True)
    b.close()
print("\n%d échec(s)" % len(fails))
for f in fails: print("  KO " + f)
sys.exit(1 if fails else 0)
