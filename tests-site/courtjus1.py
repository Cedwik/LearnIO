# Court-Jus 0.1 : le schéma de position, le schéma unifilaire qui en sort, l'impression et les fichiers.
# Au téléphone, tout est fait avec de vrais gestes de doigt (toucher, glisser, pincer) ; puis à la souris et au clavier.
import os, re, sys, json
from playwright.sync_api import sync_playwright
fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)
U = os.environ.get("COURTJUS_URL", "http://127.0.0.1:8765/courtjus/index.html")
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
K = "courtjus.schema.v1"

JS = r"""() => {
  const q = (s) => Array.from(document.querySelectorAll(s));
  window.T = {
    // un endroit du plan (en centimètres) vers l'écran
    ecran: (x, y) => { const s = document.getElementById('plan'), v = s.viewBox.baseVal, r = s.getBoundingClientRect(); return [r.left + (x - v.x) * r.width / v.width, r.top + (y - v.y) * r.height / v.height]; },
    vb: (id) => { const v = document.getElementById(id).viewBox.baseVal; return [v.x, v.y, v.width, v.height].map((n) => Math.round(n * 100) / 100); },
    points: () => q('#plan g[data-t=pt]').map((g) => { const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform')); return { rep: g.querySelector('text').textContent, x: +m[1], y: +m[2], d: g.querySelector('path').getAttribute('d'), on: g.querySelector('rect').getAttribute('fill') !== 'transparent', fort: g.querySelector('rect').getAttribute('stroke-width') * 1 > 0 && g.querySelector('rect').getAttribute('stroke') !== 'none' && !!g.querySelector('rect[stroke-width]') && Math.abs(g.querySelector('rect').getAttribute('stroke-width') / g.querySelector('rect').getAttribute('rx') - 0.5) < 0.01 }; }),
    centre: (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; },
    pieces: () => q('#plan rect[data-t=pc][stroke-width]').filter((r) => r.getAttribute('fill') !== 'transparent' && r.getAttribute('stroke') !== 'transparent').map((r) => ({ x: +r.getAttribute('x'), y: +r.getAttribute('y'), l: +r.getAttribute('width'), h: +r.getAttribute('height') })),
    noms: () => q('#plan text[data-t=pc]').map((t) => t.textContent),
    circuits: () => q('#rangee button:not(.plus)').map((b) => b.querySelector('.l').textContent + ' ' + b.querySelector('.a').textContent + (b.getAttribute('aria-pressed') === 'true' ? ' *' : '')),
    uni: () => q('#uni text').map((t) => t.textContent),
    petits: () => q('button, input[type=text], a').filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.textContent.trim().slice(0, 20), Math.round(r.width), Math.round(r.height), r.right > innerWidth + 1 || r.left < -1]; }).filter((a) => a[1] < 44 || a[2] < 44 || a[3])
  };
}"""

def ouvre(b, tel, garde=None):
    cx = b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True, accept_downloads=True) if tel else b.new_context(viewport={"width": 1280, "height": 860}, accept_downloads=True)
    pg = cx.new_page(); pg.set_default_timeout(20000); pg.errs = []
    pg.on("pageerror", lambda e: pg.errs.append(str(e)[:160])); pg.on("console", lambda m: pg.errs.append("console : " + m.text[:160]) if m.type == "error" else None)
    if garde is not None: pg.add_init_script("try { if (!sessionStorage.getItem('pose')) { sessionStorage.setItem('pose', '1'); localStorage.setItem('%s', %s); } } catch (e) {}" % (K, json.dumps(garde)))
    pg.goto(U)
    try: pg.wait_for_function("() => document.getElementById('sousTitre').textContent !== 'Chargement…'")
    except Exception:
        print("   (la page ne démarre pas : « %s », erreurs %s)" % (pg.inner_text("#sousTitre"), pg.errs), flush=True); raise
    pg.wait_for_timeout(300); pg.evaluate(JS)
    pg.cdp = cx.new_cdp_session(pg)
    return pg
ev = lambda pg, s, *a: pg.evaluate(s, *a)
def toucher(pg, x, y): pg.touchscreen.tap(x, y); pg.wait_for_timeout(160)
def glisser(pg, x0, y0, x1, y1, n=8):
    """Un doigt posé, glissé, relevé."""
    pt = lambda x, y: [{"x": x, "y": y, "id": 1}]
    pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pt(x0, y0)})
    for i in range(1, n + 1): pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pt(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)}); pg.wait_for_timeout(16)
    pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(200)
def pincer(pg, cx, cy, d0, d1, n=8):
    """Deux doigts qui s'écartent (d1 > d0) ou se rapprochent autour d'un point."""
    pts = lambda d: [{"x": cx - d / 2, "y": cy, "id": 1}, {"x": cx + d / 2, "y": cy, "id": 2}]
    pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pts(d0)})
    for i in range(1, n + 1): pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pts(d0 + (d1 - d0) * i / n)}); pg.wait_for_timeout(16)
    pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(250)
P = lambda pg: ev(pg, "() => T.points()")
reps = lambda pg: [p["rep"] for p in P(pg)]
ligne = lambda pg: pg.inner_text("#ligneTxt")
def plan(pg, x, y): return ev(pg, "([x, y]) => T.ecran(x, y)", [x, y])
def bouton(pg, texte): return pg.locator("#fiche button", has_text=re.compile("^" + re.escape(texte) + "$"))

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)

    # ================= Au téléphone, au doigt =================
    pg = ouvre(b, True); T = "tél. "
    ok(pg.inner_text("#sousTitre") == "Maison d'exemple" and len(P(pg)) == 12 and len(ev(pg, "() => T.pieces()")) == 4, T + "1. première visite : la maison d'exemple, 4 pièces et 12 points")
    ok(ev(pg, "() => T.circuits()") == ["A 10 A *", "B 20 A", "C 20 A", "D 20 A", "E 16 A"] and pg.locator("#rangee .plus").count() == 1, T + "2. la rangée de circuits, le premier armé, et le bouton +")
    ok(reps(pg) == ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "C1", "C2", "D1", "E1", "E2"], T + "3. les repères viennent du cœur")
    pg.tap("#rangee button:nth-child(2)"); pg.wait_for_timeout(150)
    ok([p["rep"] for p in P(pg) if p["on"]] == ["B1", "B2", "B3"] and ligne(pg) == "B · Prises séjour · 20 A · XVB 3G2,5 · 3 points", T + "4. toucher B : ses points sont encadrés, la ligne le décrit (« %s »)" % ligne(pg))
    pg.tap("button[data-outil=prise]"); pg.wait_for_timeout(120)
    ok(pg.get_attribute("button[data-outil=prise]", "aria-pressed") == "true" and "poser : prise, circuit B" in ligne(pg), T + "5. « + Prise » s'arme et dit quoi faire")
    toucher(pg, *plan(pg, 303, 698))
    p = P(pg)
    ok(len(p) == 13 and p[-1]["rep"] == "B4" and (p[-1]["x"], p[-1]["y"]) == (300, 700) and "B4 posé" in ligne(pg), T + "6. toucher le plan pose B4, calé de 10 en 10 cm (%s, %s)" % (p[-1]["x"], p[-1]["y"]))
    toucher(pg, *plan(pg, 150, 760))
    ok(reps(pg)[-2:] == ["B4", "B5"] and pg.get_attribute("button[data-outil=prise]", "aria-pressed") == "true", T + "7. l'outil reste armé : un second toucher pose B5")
    pg.tap("button[data-outil=prise]"); pg.wait_for_timeout(120)
    ok(pg.get_attribute("button[data-outil=prise]", "aria-pressed") == "false" and ligne(pg).startswith("B · Prises séjour") and ligne(pg).endswith("5 points"), T + "8. retoucher le bouton l'arrête ; le circuit compte 5 points")
    sauve = ev(pg, "k => localStorage.getItem(k)", K)
    ok(sauve.startswith("courtjus 1\n") and "point B prise 300 700" in sauve, T + "9. le schéma est enregistré dans le navigateur, sous sa forme vérifiée")
    # --- l'unifilaire suit
    pg.tap("button[data-vue=uni]"); pg.wait_for_timeout(300)
    u = ev(pg, "() => T.uni()")
    ok("B4" in u and "B5" in u and "14 points, 5 circuits" in pg.inner_text("#uniTxt"), T + "10. l'onglet Unifilaire s'est complété tout seul (« %s »)" % pg.inner_text("#uniTxt"))
    ok(all(x in u for x in ["Arrivée : 230 V monophasé", "300 mA", "30 mA", "Prises séjour", "XVB 3G1,5", "Four"]), T + "11. arrivée, différentiels, câbles et noms y figurent")
    ok(ev(pg, "() => document.getElementById('uni').getBoundingClientRect().width / T.vb('uni')[2]") >= 0.74, T + "12. il s'ouvre à une taille lisible sur téléphone")
    v0 = ev(pg, "() => T.vb('uni')"); c = ev(pg, "() => T.centre('#uniBox')")
    glisser(pg, c[0] + 60, c[1], c[0] - 80, c[1] + 40); v1 = ev(pg, "() => T.vb('uni')")
    ok(v1[0] > v0[0] + 50 and v1[2] == v0[2], T + "13. un doigt déplace le schéma")
    pincer(pg, c[0], c[1], 80, 220); v2 = ev(pg, "() => T.vb('uni')")
    ok(v2[2] < v1[2] * 0.7, T + "14. deux doigts l'agrandissent")
    pg.tap("#uzTout"); pg.wait_for_timeout(150)
    ok(pg.is_disabled("#uzTout") and ev(pg, "() => T.vb('uni')")[2] > v1[2], T + "15. « Voir tout » le recadre, puis attend")
    # --- choisir, déplacer, modifier, supprimer un point
    pg.tap("button[data-vue=plan]"); pg.wait_for_timeout(250)
    b4 = [p for p in P(pg) if p["rep"] == "B4"][0]
    toucher(pg, *plan(pg, b4["x"], b4["y"]))
    ok(not pg.is_hidden("#selBar") and pg.inner_text("#selBar .nom") == "B4" and "Prise" in pg.inner_text("#selBar"), T + "16. toucher B4 le choisit : repère, genre, Modifier, Supprimer")
    glisser(pg, *plan(pg, 300, 700), *plan(pg, 402, 548))
    b4 = [p for p in P(pg) if p["rep"] == "B4"][0]
    ok((b4["x"], b4["y"]) == (400, 550), T + "17. glisser un point le déplace (%s, %s)" % (b4["x"], b4["y"]))
    pg.tap("#bAnnuler"); pg.wait_for_timeout(150); a = [p for p in P(pg) if p["rep"] == "B4"][0]
    pg.tap("#bRetablir"); pg.wait_for_timeout(150); r = [p for p in P(pg) if p["rep"] == "B4"][0]
    ok((a["x"], a["y"]) == (300, 700) and (r["x"], r["y"]) == (400, 550), T + "18. Annuler et Rétablir")
    toucher(pg, *plan(pg, 400, 550)); pg.tap("#selBar button:has-text('Modifier')"); pg.wait_for_timeout(200)
    ok(pg.inner_text("#ficheTitre") == "Point B4", T + "19. « Modifier » ouvre la fiche du point")
    avant = b4["d"]; bouton(pg, "Interrupteur").tap(); pg.wait_for_timeout(200)
    q = [p for p in P(pg) if p["rep"] == "B4"][0]
    ok(q["d"] != avant and bouton(pg, "Interrupteur").get_attribute("aria-pressed") == "true", T + "20. le genre se change d'un toucher, sans refaire le point")
    bouton(pg, "A").tap(); pg.wait_for_timeout(200)
    ok(pg.inner_text("#ficheTitre") == "Point A5" and "A5" in reps(pg) and reps(pg).count("B4") == 1 and ev(pg, "() => T.circuits()")[0] == "A 10 A *", T + "21. le circuit aussi : le point devient A5, B5 devient B4, et A est armé")
    pg.fill("#fiche input[type=text]", "Va-et-vient"); bouton(pg, "Fermer").tap(); pg.wait_for_timeout(250)
    ok(pg.is_hidden("#voile") and "Va-et-vient" in pg.inner_text("#selBar") and "point A inter 400 550 Va-et-vient" in ev(pg, "k => localStorage.getItem(k)", K), T + "22. un texte tapé puis « Fermer » aussitôt : le texte est gardé (aucun geste perdu)")
    pg.tap("#selBar button.danger"); pg.wait_for_timeout(200)
    ok(len(P(pg)) == 13 and "A5" not in reps(pg) and pg.is_hidden("#selBar") and "A5 supprimé" in ligne(pg), T + "23. Supprimer retire le point et le dit")
    # --- circuits
    pg.tap("#rangee .plus"); pg.wait_for_timeout(250)
    ok(pg.inner_text("#ficheTitre") == "Circuit F" and ev(pg, "() => T.circuits()")[-1] == "F 20 A *", T + "24. « + » crée le circuit F et ouvre sa fiche")
    pg.fill("#fiche label:has-text('Nom') input", "Garage"); bouton(pg, "16").tap(); pg.wait_for_timeout(250)
    ok(ev(pg, "() => T.circuits()")[-1] == "F 16 A *" and "Garage" in ev(pg, "k => localStorage.getItem(k)", K), T + "25. taper le nom puis toucher « 16 » aussitôt : les deux sont pris")
    bouton(pg, "3G1,5").tap(); pg.wait_for_timeout(200); bouton(pg, "30 mA").tap(); pg.wait_for_timeout(200)
    ok(pg.locator("#fiche button.danger", has_text="Supprimer ce circuit").count() == 1, T + "26. un circuit sans point peut être supprimé")
    bouton(pg, "Fermer").tap(); pg.wait_for_timeout(200)
    ok(ligne(pg) == "F · Garage · 16 A · XVB 3G1,5 · différentiel 30 mA · 0 point", T + "27. la ligne décrit le circuit (« %s »)" % ligne(pg))
    pg.tap("#rangee button[aria-pressed=true]"); pg.wait_for_timeout(200)
    ok(pg.inner_text("#ficheTitre") == "Circuit F", T + "28. retoucher le circuit armé rouvre sa fiche")
    pg.locator("#fiche button.danger").tap(); pg.wait_for_timeout(250)
    ok(len(ev(pg, "() => T.circuits()")) == 5 and pg.is_hidden("#voile") and "Circuit F supprimé" in ligne(pg), T + "29. le circuit vide se supprime")
    pg.tap("#bModif"); pg.wait_for_timeout(200)
    ok(pg.locator("#fiche button.danger").count() == 0 and "pour le supprimer, retirez-les" in pg.inner_text("#fiche"), T + "30. un circuit qui a des points explique comment le supprimer, sans bouton trompeur")
    c = ev(pg, "() => { const r = document.getElementById('voile').getBoundingClientRect(); return [r.left + 20, r.top + 20]; }"); toucher(pg, *c)
    ok(pg.is_hidden("#voile"), T + "31. toucher hors de la fiche la ferme")
    # --- pièces
    pg.tap("#pzMoins"); pg.tap("#pzMoins"); pg.wait_for_timeout(200)   # on recule pour voir la place libre à droite
    pg.tap("button[data-outil=piece]"); pg.wait_for_timeout(120)
    ok("Glissez le doigt" in ligne(pg), T + "32. « + Pièce » dit de glisser le doigt")
    glisser(pg, *plan(pg, 898, 2), *plan(pg, 1302, 398))
    pcs = ev(pg, "() => T.pieces()")
    ok(len(pcs) == 5 and pcs[-1] == {"x": 900, "y": 0, "l": 400, "h": 400}, T + "33. glisser trace la pièce, calée de 10 en 10 cm %s" % pcs[-1])
    ok(ev(pg, "() => document.activeElement && document.activeElement.getAttribute('aria-label')") == "Nom de la pièce" and pg.get_attribute("button[data-outil=piece]", "aria-pressed") == "false", T + "34. le champ du nom est prêt, l'outil est rendu")
    pg.keyboard.type("Garage"); pg.keyboard.press("Enter"); pg.wait_for_timeout(250)
    ok("Garage" in ev(pg, "() => T.noms()"), T + "35. le nom s'écrit sur le plan")
    pg.tap("#pzTout"); pg.wait_for_timeout(200)
    pg.tap("button[data-outil=lumiere]"); toucher(pg, *plan(pg, 1100, 200)); pg.tap("button[data-outil=lumiere]"); pg.wait_for_timeout(150)
    toucher(pg, *plan(pg, 980, 380))   # le nom de la pièce
    ok(pg.input_value("#selBar input") == "Garage", T + "36. toucher le nom d'une pièce la choisit")
    glisser(pg, *plan(pg, 1200, 300), *plan(pg, 1300, 500))
    pc = ev(pg, "() => T.pieces()")[-1]; lum = [p for p in P(pg) if p["d"].startswith("M-6-6")][-1]
    ok((pc["x"], pc["y"]) == (1000, 200) and (lum["x"], lum["y"]) == (1200, 400), T + "37. la pièce choisie se déplace avec ce qu'elle contient (pièce %s,%s ; son point %s,%s)" % (pc["x"], pc["y"], lum["x"], lum["y"]))
    ok(not pg.is_disabled("#pzTout"), T + "37 bis. le dessin a grandi : « Voir tout » est de nouveau offert")
    pg.tap("#pzTout"); pg.wait_for_timeout(200)
    glisser(pg, *plan(pg, 1400, 600), *plan(pg, 1500, 500))
    pc = ev(pg, "() => T.pieces()")[-1]
    ok((pc["l"], pc["h"]) == (500, 300), T + "38. la poignée du coin change sa taille (%s × %s)" % (pc["l"], pc["h"]))
    toucher(pg, *plan(pg, 240, 300))
    ok(pg.is_hidden("#selBar"), T + "39. toucher l'intérieur d'une autre pièce ne choisit rien : on peut y travailler")
    toucher(pg, *plan(pg, 1003, 350))  # le mur gauche du garage (fin de 2 points d'écran : c'est la bande invisible qui répond)
    ok(not pg.is_hidden("#selBar"), T + "40. toucher un mur choisit la pièce")
    pg.tap("#selBar button.danger"); pg.wait_for_timeout(200)
    ok(len(ev(pg, "() => T.pieces()")) == 4 and "Ses points restent" in ligne(pg), T + "41. supprimer une pièce laisse ses points")
    # --- tableau, vue
    pg.tap("button[data-outil=tableau]"); toucher(pg, *plan(pg, 600, 480))
    ok("tableau 600 480" in ev(pg, "k => localStorage.getItem(k)", K) and pg.get_attribute("button[data-outil=tableau]", "aria-pressed") == "false", T + "42. « Tableau » puis un toucher : le tableau est là")
    toucher(pg, *plan(pg, 40, 900)); v0 = ev(pg, "() => T.vb('plan')"); c = ev(pg, "() => T.centre('#planBox')")
    glisser(pg, c[0], c[1] + 100, c[0] - 90, c[1] + 60); v1 = ev(pg, "() => T.vb('plan')")
    ok(v1[0] > v0[0] + 50 and abs(v1[2] - v0[2]) < 0.5 and not pg.is_disabled("#pzTout"), T + "43. un doigt sur le vide déplace le plan")
    pincer(pg, c[0], c[1] + 100, 60, 200); v2 = ev(pg, "() => T.vb('plan')")
    ok(v2[2] < v1[2] * 0.6, T + "44. deux doigts l'agrandissent")
    tailles = ev(pg, "() => Array.from(document.querySelectorAll('#plan g[data-t=pt]')).slice(0, 3).map(g => Math.round(g.getBoundingClientRect().width))")
    ok(all(43 <= t <= 46 for t in tailles), T + "45. les points gardent une cible de 44 px quel que soit l'agrandissement %s" % tailles)
    pg.tap("#pzTout"); pg.wait_for_timeout(200)
    ok(pg.is_disabled("#pzTout"), T + "46. « Voir tout » recadre, puis attend")
    # --- imprimer
    pg.tap("button[data-vue=imp]"); pg.wait_for_timeout(200)
    pg.fill("#fTitre", "Maison de test"); pg.fill("#fAdresse", "Rue de l'Essai 1, 4000 Liège"); pg.fill("#fResp", "A. Testeur"); pg.fill("#fDate", "26/12/2026"); pg.tap("#impTxt"); pg.wait_for_timeout(250)
    s = ev(pg, "k => localStorage.getItem(k)", K)
    ok("titre Maison de test\n" in s and "adresse Rue de l'Essai 1, 4000 Liège\n" in s and "responsable A. Testeur\n" in s and "date 26/12/2026\n" in s and pg.inner_text("#sousTitre") == "Maison de test", T + "47. le cartouche se remplit et s'enregistre")
    ok("schéma de position (1 page) et le schéma unifilaire (1 page)" in pg.inner_text("#impTxt"), T + "48. l'onglet dit ce qui sera imprimé")
    ev(pg, "() => { window.print = () => { window.imprime = (window.imprime || 0) + 1; }; }")
    pg.tap("#bImprimer"); pg.wait_for_timeout(300)
    pages = ev(pg, "() => Array.from(document.querySelectorAll('#print .page')).map(p => [p.querySelector('svg').querySelectorAll('*').length, p.querySelector('.cart').innerText.replace(/\\s+/g, ' ')])")
    ok(ev(pg, "() => window.imprime") == 1 and len(pages) == 2 and all(n > 20 for n, _ in pages), T + "49. « Imprimer » prépare deux pages et appelle l'impression du navigateur")
    ok("Maison de test" in pages[0][1] and "Schéma de position" in pages[0][1] and "1 / 2" in pages[0][1] and "Rue de l'Essai 1" in pages[0][1] and "A. Testeur" in pages[0][1] and "26/12/2026" in pages[0][1] and "Signature" in pages[0][1] and "Schéma unifilaire" in pages[1][1] and "2 / 2" in pages[1][1], T + "50. le même cartouche sur les deux pages : titre, document, adresse, responsable, date, signature, page")
    ok(ev(pg, "() => getComputedStyle(document.getElementById('print')).display") == "none", T + "51. rien de l'impression ne se voit à l'écran")
    # glisser le doigt change d'onglet
    c = ev(pg, "() => T.centre('#impTxt')"); glisser(pg, c[0] + 60, c[1], c[0] + 200, c[1])
    ok(not pg.is_hidden("#vUni"), T + "52. glisser le doigt vers la droite revient à l'onglet précédent")
    glisser(pg, 300, 80, 120, 80)
    ok(not pg.is_hidden("#vImp"), T + "53. et vers la gauche passe au suivant")
    # --- taille des cibles, largeur
    for vue in ("plan", "uni", "imp"):
        pg.tap("button[data-vue=%s]" % vue); pg.wait_for_timeout(200)
        pet = ev(pg, "() => T.petits()")
        ok(not pet and ev(pg, "() => document.documentElement.scrollWidth <= innerWidth"), T + "54. onglet %s : toutes les commandes font 44 px au moins et tiennent dans l'écran %s" % (vue, pet[:3]))
    pg.tap("#bRegl"); pg.wait_for_timeout(200)
    ok(not ev(pg, "() => T.petits()"), T + "55. la fiche des réglages aussi %s" % ev(pg, "() => T.petits()")[:3])
    # --- réglages et fichiers
    bouton(pg, "100").first.tap(); pg.wait_for_timeout(200)
    ok("general 100 40" in ev(pg, "k => localStorage.getItem(k)", K), T + "56. le différentiel général se règle d'un toucher")
    with pg.expect_download() as dl: bouton(pg, "Enregistrer dans un fichier").tap()
    chemin = dl.value.path(); texte = open(chemin, encoding="utf-8").read()
    ok(dl.value.suggested_filename == "Court-Jus_Maison_de_test.txt" and texte == ev(pg, "k => localStorage.getItem(k)", K), T + "57. « Enregistrer dans un fichier » donne le schéma (%s)" % dl.value.suggested_filename)
    open("/tmp/cj_mauvais.txt", "w", encoding="utf-8").write("courtjus 1\npoint Z prise 0 0\n")
    pg.set_input_files("#fiche input[type=file]", "/tmp/cj_mauvais.txt"); pg.wait_for_timeout(300)
    ok("Fichier refusé. Ligne 2 : le circuit « Z » n'existe pas" in pg.inner_text("#fiche") and len(P(pg)) == 14, T + "58. un fichier faux est refusé avec sa ligne, et rien ne change")
    open("/tmp/cj_piege.txt", "w", encoding="utf-8").write("courtjus 1\ntitre <img src=x onerror=alert(1)>\npiece 0 0 300 300 <b>Cave</b>\ncircuit A 16 300 <i>x</i> | <script>x()</script>\npoint A appareil 100 100 <svg onload=alert(3)>\n")
    pg.set_input_files("#fiche input[type=file]", "/tmp/cj_piege.txt"); pg.wait_for_timeout(400)
    ok(pg.inner_text("#sousTitre") == "<img src=x onerror=alert(1)>" and ev(pg, "() => document.querySelectorAll('img, script:not([src]), i, header b, main b, #fiche b, #plan svg').length") == 0 and "<b>Cave</b>" in ev(pg, "() => T.noms()"), T + "59. un fichier rempli de balises : elles s'affichent comme du texte, rien n'est exécuté")
    pg.tap("button[data-vue=uni]"); pg.wait_for_timeout(200)
    ok("<script>x()</script>" in ev(pg, "() => T.uni()") and ev(pg, "() => document.querySelectorAll('#uni script, #uni svg').length") == 0, T + "60. dans l'unifilaire aussi")
    pg.tap("button[data-vue=plan]"); pg.tap("#bAnnuler"); pg.wait_for_timeout(200)
    ok(pg.inner_text("#sousTitre") == "Maison de test" and len(P(pg)) == 14, T + "61. « Annuler » fait revenir le schéma d'avant le fichier")
    pg.tap("#bRegl"); pg.wait_for_timeout(150)
    nv = bouton(pg, "Nouveau schéma vide"); nv.tap(); pg.wait_for_timeout(150)
    ok(len(P(pg)) == 14 and pg.locator("#fiche button", has_text="Touchez encore pour tout effacer").count() == 1, T + "62. « Nouveau schéma vide » demande un second toucher")
    pg.locator("#fiche button", has_text="Touchez encore pour tout effacer").tap(); pg.wait_for_timeout(300)
    ok(len(P(pg)) == 0 and ev(pg, "() => T.circuits()") == [] and pg.inner_text("#sousTitre") == "Schéma sans titre", T + "63. le schéma est vide")
    pg.wait_for_timeout(3700)
    ok("Aucun circuit" in ligne(pg) and pg.is_hidden("#bModif"), T + "64. sans circuit, la ligne dit par où commencer et « Modifier » n'est pas montré")
    pg.tap("button[data-outil=prise]"); pg.wait_for_timeout(120)
    ok("Créez d'abord un circuit" in ligne(pg) and pg.get_attribute("button[data-outil=prise]", "aria-pressed") == "false", T + "65. « + Prise » sans circuit dit quoi faire au lieu de ne rien faire")
    pg.tap("button[data-vue=uni]"); pg.wait_for_timeout(200)
    ok("Aucun circuit pour l'instant." in ev(pg, "() => T.uni()"), T + "66. l'unifilaire d'un schéma vide le dit")
    pg.tap("button[data-vue=plan]"); pg.tap("#bAnnuler"); pg.wait_for_timeout(200)
    ok(len(P(pg)) == 14, T + "67. « Annuler » rend le schéma effacé")
    etat = (reps(pg), ev(pg, "() => T.pieces()"), ev(pg, "() => T.circuits()"))
    pg.reload(); pg.wait_for_function("() => document.getElementById('sousTitre').textContent !== 'Chargement…'"); pg.wait_for_timeout(300); pg.evaluate(JS)
    ok((reps(pg), ev(pg, "() => T.pieces()"), ev(pg, "() => T.circuits()")[1:]) == (etat[0], etat[1], etat[2][1:]) and pg.inner_text("#sousTitre") == "Maison de test", T + "68. au rechargement, tout est retrouvé")
    ok(not pg.errs, T + "69. aucune erreur dans la page %s" % pg.errs[:2])
    pg.context.close()

    # ================= Beaucoup de circuits : plusieurs rangées, plusieurs pages =================
    gros = "courtjus 1\ntitre Grande maison\n" + "".join("circuit %s 16 %s XVB 3G2,5 | Circuit %d\n" % (chr(65 + i), 30 if i >= 14 else 300, i + 1) for i in range(20)) + "".join("point %s prise %d %d\n" % (chr(65 + i), 100 + 40 * i, 100 + 30 * k) for i in range(20) for k in range(i % 5))
    pg = ouvre(b, False, gros); T = "ordi. "
    ok(pg.inner_text("#sousTitre") == "Grande maison" and len(ev(pg, "() => T.circuits()")) == 20, T + "70. un schéma enregistré de 20 circuits est relu")
    pg.click("button[data-vue=imp]"); pg.wait_for_timeout(200)
    ok("schéma unifilaire (3 pages)" in pg.inner_text("#impTxt"), T + "71. l'onglet annonce trois pages d'unifilaire")
    ev(pg, "() => { window.print = () => {}; }"); pg.click("#bImprimer"); pg.wait_for_timeout(300)
    pg.emulate_media(media="print")
    pages = ev(pg, "() => Array.from(document.querySelectorAll('#print .page')).map(p => { const r = p.getBoundingClientRect(), s = p.querySelector('svg').getBoundingClientRect(), c = p.querySelector('.cart').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(s.height), c.bottom <= r.bottom + 1, p.querySelector('.cart').innerText.replace(/\\s+/g, ' ')]; })")
    ok(len(pages) == 4 and all(abs(p[0] - 1062) < 4 and abs(p[1] - 726) < 4 for p in pages), T + "72. à l'impression : 4 pages au format A4 couché %s" % [p[:2] for p in pages])
    ok(all(p[2] > 400 and p[3] for p in pages), T + "73. sur chaque page le dessin a sa place et le cartouche tient en entier %s" % [p[2] for p in pages])
    ok([re.search(r"(\d) / 4", p[4]).group(1) for p in pages] == ["1", "2", "3", "4"], T + "74. les pages sont numérotées 1 / 4 à 4 / 4")
    ok(ev(pg, "() => Array.from(document.body.children).filter(e => e.id !== 'print' && getComputedStyle(e).display !== 'none').length") == 0, T + "75. à l'impression, seul le document est montré")
    pdf = pg.pdf(prefer_css_page_size=True)
    ok(len(re.findall(rb"/Type\s*/Page\b", pdf)) == 4, T + "76. le PDF produit a bien 4 pages")
    open("/tmp/courtjus-essai.pdf", "wb").write(pdf)
    pg.emulate_media(media="screen")
    # ================= Souris et clavier =================
    pg.click("button[data-vue=plan]"); pg.wait_for_timeout(200)
    v0 = ev(pg, "() => T.vb('plan')"); c = ev(pg, "() => T.centre('#planBox')")
    pg.mouse.move(*c); pg.mouse.wheel(0, -300); pg.wait_for_timeout(250); v1 = ev(pg, "() => T.vb('plan')")
    ok(v1[2] < v0[2], T + "77. la molette agrandit le plan")
    pg.click("#pzTout"); pg.wait_for_timeout(200)
    p0 = P(pg)[0]; x, y = plan(pg, p0["x"], p0["y"])
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 30, y + 10, steps=4); pg.mouse.move(x + 80, y + 60, steps=6); pg.mouse.up(); pg.wait_for_timeout(250)
    p1 = P(pg)[0]
    ok(p1["x"] > p0["x"] and p1["y"] > p0["y"] and not pg.is_hidden("#selBar"), T + "78. la souris déplace un point et le choisit")
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(200)
    ok((P(pg)[0]["x"], P(pg)[0]["y"]) == (p0["x"], p0["y"]), T + "79. Ctrl+Z annule")
    n = len(P(pg)); x, y = plan(pg, p0["x"], p0["y"]); pg.mouse.click(x, y); pg.wait_for_timeout(150); pg.keyboard.press("Delete"); pg.wait_for_timeout(200)
    ok(len(P(pg)) == n - 1, T + "80. Suppr retire le point choisi")
    pg.click("button[data-outil=prise]"); pg.keyboard.press("Escape"); pg.wait_for_timeout(120)
    ok(pg.get_attribute("button[data-outil=prise]", "aria-pressed") == "false", T + "81. Échap rend l'outil")
    pg.click("#bRegl"); pg.keyboard.press("Escape"); pg.wait_for_timeout(120)
    ok(pg.is_hidden("#voile") and ev(pg, "() => document.activeElement.id") == "bRegl", T + "82. Échap ferme la fiche et rend la main au bouton d'où l'on venait")
    ok(not pg.errs, T + "83. aucune erreur dans la page %s" % pg.errs[:2])
    pg.context.close()

    # ================= Ce qui est enregistré est revérifié =================
    for nom, garde, attendu in [("du texte quelconque", "n'importe quoi <script>", True), ("un schéma d'une version inconnue", "courtjus 9\n", True), ("un texte énorme", "courtjus 1\n" + "titre x\n" * 20000, True), ("rien", "", False)]:
        pg = ouvre(b, True, garde)
        ok(pg.inner_text("#sousTitre") == "Maison d'exemple" and len(P(pg)) == 12 and (("n'a pas pu être relu" in ligne(pg)) == attendu) and not pg.errs, "stockage. 84. %s dans le stockage : la maison d'exemple s'ouvre%s" % (nom, ", et c'est dit" if attendu else ""))
        pg.context.close()
    b.close()
print("\n%d échec(s)" % len(fails))
for f in fails: print("  KO " + f)
sys.exit(1 if fails else 0)
