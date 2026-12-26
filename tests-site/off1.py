# 0.23.1 : hors connexion dès la deuxième ouverture. Un serveur à part est lancé pour une première visite,
# puis vraiment arrêté : la page doit se rouvrir, démarrer le simulateur, charger un modèle et la vue 3D.
import os, subprocess, sys, time
from playwright.sync_api import sync_playwright
fails = []
# Le dossier publié, à côté de ce fichier quel que soit l'endroit où le dépôt est copié
DOCS = os.path.join(os.path.dirname(os.path.dirname(os.path.realpath(__file__))), "docs")
def ok(c, m):
    print(("ok " if c else "KO ") + m)
    if not c: fails.append(m)
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8766", "--bind", "127.0.0.1"], cwd=DOCS, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)
U = "http://127.0.0.1:8766/index.html"
def until(pg, expr, sec=40):
    # la page interdit d'évaluer du texte comme du code dans une attente : on regarde à intervalles
    for _ in range(int(sec * 4)):
        try:
            if pg.evaluate(expr): return True
        except Exception: pass
        pg.wait_for_timeout(250)
    return False
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
        cx = b.new_context(viewport={"width": 1280, "height": 900}); pg = cx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.set_default_timeout(60000)
        pg.goto(U); pg.wait_for_selector("#deskBtns .push")
        ver = pg.evaluate("document.querySelector('script[src^=\"app.js\"]').src.split('?v=')[1]")
        pg.click("#v3d"); ok(until(pg, "typeof document.getElementById('scene3d').learnioPos3d === 'function'"), "première visite : la vue 3D s'ouvre")
        ok(until(pg, "navigator.serviceWorker.controller !== null"), "première visite : le gardien hors connexion prend la page")
        pg.wait_for_timeout(13000)  # la seconde reprise des fichiers a lieu 10 s après
        keys = pg.evaluate("async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) out.push(r.url.replace(location.origin + '/', '')); } return out; }")
        ok("learnio_core.wasm?v=" + ver in keys, f"le cœur est gardé sous le nom que la page demande (version {ver})")
        ok(any(k.startswith("modeles/tri.scene.txt") for k in keys) and any(k.startswith("exercices/1.txt") for k in keys), "modèles et exercices gardés")
        ok(any(k.startswith("vue3d.js") for k in keys) and any("three.module.js" in k for k in keys) and any(".glb" in k for k in keys), f"vue 3D gardée ({len(keys)} fichiers en tout)")
        srv.terminate(); srv.wait(); time.sleep(0.5)
        import urllib.request
        try: urllib.request.urlopen(U, timeout=2); down = False
        except Exception: down = True
        ok(down, "le serveur est bien arrêté")
        pg.reload(); pg.wait_for_selector("#deskBtns .push")
        ok("pas pu démarrer" not in pg.inner_text("body"), "la page se rouvre et le simulateur démarre sans réseau")
        ok(pg.locator("#model option").count() >= 8, "la liste des modèles est là")
        pg.select_option("#model", "tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        ok("push 5.5 2.5 0 90 V1" in pg.input_value("#sceneText"), "un modèle se charge sans réseau")
        s0 = int(pg.inner_text("#scan")); pg.wait_for_timeout(700); ok(int(pg.inner_text("#scan")) > s0, "l'automate tourne")
        pg.click("#v3d")
        v3 = until(pg, "typeof document.getElementById('scene3d').learnioPos3d === 'function' && document.getElementById('scene3d').learnioPos3d(5.5, 3.5, 0.6) !== null", 30)
        ok(v3, "la vue 3D s'ouvre sans réseau")
        ok(not errs, f"aucune erreur JavaScript {errs[:2]}")
        b.close()
finally:
    if srv.poll() is None: srv.terminate()
print("ÉCHECS", fails)
