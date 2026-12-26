# Court-Jus 0.2 : les deux schémas comme le RGIE les demande (Livre 1, section 3.1.2 et tableau 2.23) :
# repères officiels, symboles du tableau, canalisations, différentiels, cartouche, légende, contrôle du dossier.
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
    points: () => q('#plan g[data-t=pt]').map((g) => { const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform')); return { rep: (Array.from(g.children).filter((c) => c.tagName === 'text').pop() || { textContent: '' }).textContent, x: +m[1], y: +m[2], d: g.querySelector('path').getAttribute('d'), on: !!g.querySelector('rect.cadre') && g.querySelector('rect.cadre').getAttribute('fill') !== 'none', fort: !!g.querySelector('rect.cadre') && Math.abs(g.querySelector('rect.cadre').getAttribute('stroke-width') / g.querySelector('rect.cadre').getAttribute('rx') - 0.5) < 0.01 }; }),
    centre: (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; },
    pieces: () => q('#plan rect[data-t=pc][stroke-width]').filter((r) => r.getAttribute('fill') !== 'transparent' && r.getAttribute('stroke') !== 'transparent').map((r) => ({ x: +r.getAttribute('x'), y: +r.getAttribute('y'), l: +r.getAttribute('width'), h: +r.getAttribute('height') })),
    noms: () => q('#plan text[data-t=pc]').map((t) => t.textContent),
    baies: () => q('#plan g[data-t=bz]').length,
    murs: () => { const l = q('#plan line[style*="stroke-linecap"]').map((e) => parseFloat(/stroke-width:([\d.]+)/.exec(e.getAttribute('style'))[1])); return [l.length, l.filter((w) => w === Math.max.apply(null, l)).length]; },
    circuits: () => q('#rangee button:not(.plus)').map((b) => b.querySelector('.l').textContent + ' ' + b.querySelector('.a').textContent + (b.getAttribute('aria-pressed') === 'true' ? ' *' : '')),
    uni: () => q('#uni text').map((t) => t.textContent),
    petits: () => q('button, input[type=text], a').filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.textContent.trim().slice(0, 20), Math.round(r.width), Math.round(r.height), (r.right > innerWidth + 1 || r.left < -1) && !e.closest('#rangee')]; }).filter((a) => a[1] < 44 || a[2] < 44 || a[3])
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
    # Le doigt s'arrête avant de se lever : sans cela Chrome y voit un lancer, et avale le toucher suivant pour l'arrêter.
    pg.wait_for_timeout(160); pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(250)
def pincer(pg, cx, cy, d0, d1, n=8):
    """Deux doigts qui s'écartent (d1 > d0) ou se rapprochent autour d'un point."""
    pts = lambda d: [{"x": cx - d / 2, "y": cy, "id": 1}, {"x": cx + d / 2, "y": cy, "id": 2}]
    pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pts(d0)})
    for i in range(1, n + 1): pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pts(d0 + (d1 - d0) * i / n)}); pg.wait_for_timeout(16)
    pg.wait_for_timeout(160); pg.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(300)
P = lambda pg: ev(pg, "() => T.points()")
reps = lambda pg: [p["rep"] for p in P(pg)]
ligne = lambda pg: pg.inner_text("#ligneTxt")
def plan(pg, x, y): return ev(pg, "([x, y]) => T.ecran(x, y)", [x, y])
def bouton(pg, texte): return pg.locator("#fiche button", has_text=re.compile("^" + re.escape(texte) + "$"))


def grp(pg, groupe, texte): return pg.locator('#fiche div[role=group][aria-label="%s"] button' % groupe, has_text=re.compile("^" + re.escape(texte) + "$"))
def presses(pg, groupe): return pg.locator('#fiche div[role=group][aria-label="%s"] button[aria-pressed=true]' % groupe).all_inner_texts()
def champ(pg, etiquette, valeur):
    f = pg.locator("#fiche label", has_text=etiquette).locator("input"); f.fill(valeur); f.press("Enter"); pg.wait_for_timeout(200)
def ferme(pg, tel):
    f = pg.locator("#fiche button.primaire"); (f.tap if tel else f.click)(); pg.wait_for_timeout(200)
EX_REP = ["A1", "A1", "A2", "A2", "B1", "B2", "B3", "C1", "C2", "D1", "E1", "E1", "E2"]

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)

    # ================= Téléphone, au doigt =================
    T = "téléphone. "
    pg = ouvre(b, True)
    ok(pg.inner_text("#sousTitre") == "Maison d'exemple" and reps(pg) == EX_REP, T + "1. la maison d'exemple : un interrupteur porte le numéro de sa lampe (%s)" % reps(pg))
    ok(ev(pg, "() => T.circuits()") == ["A C16 *", "B C20", "C C20", "D C20", "E C16"], T + "2. la rangée de circuits écrit la protection comme le RGIE (C16, C20) : %s" % ev(pg, "() => T.circuits()"))
    pet = [x for x in ev(pg, "() => T.petits()") if x[1] < 44 or x[2] < 44 or x[3]]
    ok(not pet, T + "3. aucune commande sous 44 px ni hors de l'écran %s" % pet[:4])
    ok("C16" in ligne(pg) and "DIFF 1" in ligne(pg) and "XVB Cca 3G1,5" in ligne(pg), T + "4. la ligne du circuit : « %s »" % ligne(pg))

    # Le plan : murs extérieurs et cloisons, portes et fenêtres
    garde = lambda: ev(pg, "(k) => localStorage.getItem(k)", K) or ""
    m = ev(pg, "() => T.murs()")
    ok(ev(pg, "() => T.baies()") == 8 and m[0] > m[1] > 0, T + "M1. la maison d'exemple a ses 8 portes et fenêtres ; %d murs dont %d extérieurs, plus épais" % (m[0], m[1]))
    pg.tap("[data-outil=porte]"); pg.wait_for_timeout(150)
    ok("mur" in ligne(pg), T + "M2. « Porte » : « %s »" % ligne(pg))
    toucher(pg, *plan(pg, 240, 200))
    ok(ev(pg, "() => T.baies()") == 8 and "mur" in ligne(pg), T + "M3. loin d'un mur, rien n'est posé et la ligne le dit : « %s »" % ligne(pg))
    x, y = plan(pg, 120, 0); toucher(pg, x, y + 9)
    ok(ev(pg, "() => T.baies()") == 9 and "baie porte h 120 0 80" in garde(), T + "M4. près d'un mur, la porte s'y accroche (80 cm) : « %s »" % ligne(pg))
    pg.tap("[data-outil=porte]"); pg.wait_for_timeout(150)
    toucher(pg, *plan(pg, 120, 0))
    ok(pg.locator("#selBar").is_visible() and pg.inner_text("#selBar .nom") == "Porte" and pg.locator("#selBar .lettres button[aria-pressed=true]").inner_text() == "80", T + "M5. la toucher la choisit : sa largeur se règle d'un toucher")
    pg.locator("#selBar .lettres button", has_text=re.compile("^120$")).tap(); pg.wait_for_timeout(250)
    ok("baie porte h 120 0 120" in garde(), T + "M6. 120 cm d'un toucher")
    x1, y1 = plan(pg, 120, 0); x2, y2 = plan(pg, 320, 0); glisser(pg, x1, y1, x2, y2 + 6)
    ok("baie porte h 320 0 120" in garde(), T + "M7. glissée le long du mur, elle y reste accrochée")
    glisser(pg, x2, y2, x2 - 30, y2 + 120)
    ok("baie porte h 320 0 120" in garde() and "mur" in ligne(pg), T + "M8. lâchée loin de tout mur, elle revient à sa place : « %s »" % ligne(pg))
    toucher(pg, *plan(pg, 320, 0)); pg.locator("#selBar button.danger").tap(); pg.wait_for_timeout(250)
    ok(ev(pg, "() => T.baies()") == 8, T + "M9. « Supprimer » la retire")
    pg.tap("[data-outil=fenetre]"); toucher(pg, *plan(pg, 0, 700)); pg.tap("[data-outil=fenetre]"); pg.wait_for_timeout(150)
    ok("baie fenetre v 0 700 120" in garde(), T + "M10. une fenêtre de 120 cm sur le mur de gauche")
    pet = [x for x in ev(pg, "() => T.petits()") if x[1] < 44 or x[2] < 44 or x[3]]
    ok(not pet, T + "M11. aucune commande sous 44 px %s" % pet[:4])

    # Agrandir le plan agrandit tout : murs, symboles, repères et noms de pièces
    mes = "() => { const g = document.querySelector('#plan g[data-t=pt]'), s = g.querySelector('path').getBoundingClientRect(), t = Array.from(g.children).filter((c) => c.tagName === 'text').pop().getBoundingClientRect(), n = document.querySelector('#plan text[data-t=pc]').getBoundingClientRect(), z = g.querySelector('rect').getBoundingClientRect(), c = g.querySelector('rect.cadre').getBoundingClientRect(); return [s.width, t.height, n.height, z.width, c.width]; }"
    a = ev(pg, mes); pg.tap("#pzPlus"); pg.wait_for_timeout(250); b2 = ev(pg, mes)
    ok(all(1.3 < b2[i] / a[i] < 1.5 for i in (0, 1, 2, 4)), T + "Z1. « + » agrandit de 1,4 le symbole (%.0f -> %.0f px), son repère, son cadre (%.0f -> %.0f px) et le nom de la pièce, comme le plan" % (a[0], b2[0], a[4], b2[4]))
    pg.tap("#pzMoins"); pg.wait_for_timeout(200); pg.tap("#pzMoins"); pg.wait_for_timeout(200); pg.tap("#pzMoins"); pg.wait_for_timeout(250); c2 = ev(pg, mes)
    ok(c2[0] < a[0] * 0.55 and c2[4] < a[4] * 0.55 and c2[3] >= 43.5, T + "Z2. réduit, le symbole (%.0f px) et son cadre (%.0f px) rétrécissent ; la zone à toucher, invisible, garde %.0f px" % (c2[0], c2[4], c2[3]))
    pg.tap("#pzTout"); pg.wait_for_timeout(250); d2 = ev(pg, mes)
    ok(abs(d2[0] - a[0]) < 0.5 and d2[1] >= 8, T + "Z3. « Voir tout » rend la vue de départ ; le repère y fait %.1f px de haut" % d2[1])

    # Poser une prise sur le circuit B
    pg.locator("#rangee button", has_text="B").first.tap(); pg.wait_for_timeout(150)
    pg.tap("[data-fam=prises]"); pg.wait_for_timeout(150)
    ok("terre" in ligne(pg) and "enfant" in ligne(pg) and "circuit B" in ligne(pg), T + "5. « Prise » arme le socle avec terre et protection enfant : « %s »" % ligne(pg))
    toucher(pg, *plan(pg, 300, 700))
    ok(reps(pg)[-1] == "B4" and len(P(pg)) == 14, T + "6. la prise posée reçoit le numéro suivant (%s)" % reps(pg)[-1])
    pg.tap("[data-fam=prises]"); pg.wait_for_timeout(150)

    # Une lampe puis son interrupteur : il se relie tout seul
    pg.locator("#rangee button", has_text="A").first.tap(); pg.wait_for_timeout(150)
    pg.tap("[data-fam=lumieres]"); toucher(pg, *plan(pg, 100, 200))
    ok(reps(pg)[-1] == "A3", T + "7. une troisième lampe sur A : %s" % reps(pg)[-1])
    pg.tap("[data-fam=commandes]"); toucher(pg, *plan(pg, 100, 320))
    ok(reps(pg)[-1] == "A3" and len(P(pg)) == 16, T + "8. l'interrupteur posé ensuite porte le numéro de cette lampe, sans autre geste (%s)" % reps(pg)[-1])
    toucher(pg, *plan(pg, 100, 440))
    ok(reps(pg)[-1] == "A?" and "commande" in ligne(pg), T + "9. un interrupteur de plus n'a plus rien à commander : « A? », et la ligne le dit (« %s »)" % ligne(pg))
    pg.tap("[data-fam=commandes]"); pg.wait_for_timeout(150)

    # Dire ce qu'il commande : un numéro, puis deux
    toucher(pg, *plan(pg, 100, 440)); pg.locator("#selBar button", has_text="Modifier").tap(); pg.wait_for_timeout(250)
    ok(pg.inner_text("#ficheTitre") == "Point A?" and presses(pg, "Commande (un ou deux numéros)") == [], T + "10. sa fiche s'ouvre, rien n'est encore commandé")
    grp(pg, "Commande (un ou deux numéros)", "A1").tap(); pg.wait_for_timeout(250)
    ok(reps(pg)[-1] == "A1" and presses(pg, "Commande (un ou deux numéros)") == ["A1"], T + "11. un toucher sur A1 : il devient A1")
    grp(pg, "Commande (un ou deux numéros)", "A3").tap(); pg.wait_for_timeout(250)
    ok(reps(pg)[-1] == "A1+3", T + "12. un deuxième numéro (double allumage) : %s" % reps(pg)[-1])
    grp(pg, "Commande (un ou deux numéros)", "A1").tap(); pg.wait_for_timeout(250)
    ok(reps(pg)[-1] == "A3", T + "13. retoucher A1 le retire : %s" % reps(pg)[-1])
    # Changer de symbole sans le supprimer : un va-et-vient
    pg.locator("#fiche button", has_text="Changer de symbole").tap(); pg.wait_for_timeout(250)
    n_sym = pg.locator("#fiche .cat button").count()
    ok(n_sym == 84 and pg.locator("#fiche h3").all_inner_texts() == ["Prises", "Éclairage", "Interrupteurs et commandes", "Appareils", "Sources", "Boîtes", "Avant le tableau"], T + "14. la fiche des symboles en propose %d, rangés par famille" % n_sym)
    ok(pg.locator("#fiche .cat button[aria-pressed=true]").get_attribute("data-sym") == "inter", T + "15. le symbole en place y est marqué")
    pg.locator("#fiche .cat button[data-sym=vv]").tap(); pg.wait_for_timeout(250)
    ok("va-et-vient" in pg.inner_text("#fiche .symb") and reps(pg)[-1] == "A3", T + "16. il devient un va-et-vient et garde ce qu'il commande")
    ferme(pg, True)

    # Deux lampes commandées ensemble : le même repère
    toucher(pg, *plan(pg, 100, 200)); pg.locator("#selBar button", has_text="Modifier").tap(); pg.wait_for_timeout(250)
    grp(pg, "Même repère qu'un autre point (commandés ensemble)", "A1").tap(); pg.wait_for_timeout(250)
    r = reps(pg)
    ok(r[14] == "A1" and r[15] == "A?" and r[16] == "A?", T + "17. la lampe prend le repère A1 ; les interrupteurs de l'ancien A3 sont à relier (%s)" % r[14:])
    ferme(pg, True)
    pg.locator("button[data-vue=uni]").tap(); pg.wait_for_timeout(400)
    u = ev(pg, "() => T.uni()")
    ok("x2" in u and u.count("?") == 2, T + "18. l'unifilaire écrit « x2 » pour les deux lampes A1, et « ? » pour les deux commandes à relier")
    pg.locator("button[data-vue=plan]").tap(); pg.wait_for_timeout(300)

    # Une boîte de dérivation, un symbole hors tableau, un compteur
    pg.tap("#bSymboles"); pg.wait_for_timeout(250); pg.locator("#fiche .cat button[data-sym=boite_d]").tap(); pg.wait_for_timeout(250)
    ok(pg.get_attribute("#bSymboles", "aria-pressed") == "true" and "Boîte de connexion" in ligne(pg), T + "19. « Tous… » arme la boîte de dérivation : « %s »" % ligne(pg))
    toucher(pg, *plan(pg, 300, 300))
    ok(reps(pg)[-1] == "A", T + "20. une boîte ne porte que la lettre du circuit")
    pg.tap("#bSymboles"); pg.wait_for_timeout(250); pg.locator("#fiche .cat button[data-sym=autre]").tap(); pg.wait_for_timeout(250)
    toucher(pg, *plan(pg, 300, 420))
    ok(reps(pg)[-1] == "A3", T + "21. un symbole hors tableau est numéroté comme un appareil (%s)" % reps(pg)[-1])
    pg.tap("#bSymboles"); pg.wait_for_timeout(250); pg.locator("#fiche .cat button[data-sym=compteur]").tap(); pg.wait_for_timeout(250)
    toucher(pg, *plan(pg, 760, 560))
    ok(reps(pg)[-1] == "" and len(P(pg)) == 20, T + "22. le compteur, avant le tableau, ne porte aucun repère")
    pg.tap("#bSymboles"); pg.wait_for_timeout(250); pg.locator("#fiche .cat button[data-sym=compteur]").tap(); pg.wait_for_timeout(250)
    ok(pg.get_attribute("#bSymboles", "aria-pressed") == "true", T + "23. rechoisir le même symbole le laisse armé")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    # Le symbole hors tableau : son code et sa description, pour la légende
    toucher(pg, *plan(pg, 300, 420)); pg.locator("#selBar button", has_text="Modifier").tap(); pg.wait_for_timeout(250)
    champ(pg, "Code écrit dans le symbole", "V.MC"); champ(pg, "Description, pour la légende", "Ventilation mécanique")
    ok(pg.input_value("#fiche label:has-text('Code écrit') input") == "VMC", T + "24. le code ne garde que lettres et chiffres : « %s »" % pg.input_value("#fiche label:has-text('Code écrit') input"))
    ferme(pg, True)
    # La boîte : avant quel élément
    toucher(pg, *plan(pg, 300, 300)); pg.locator("#selBar button", has_text="Modifier").tap(); pg.wait_for_timeout(250)
    ok(presses(pg, "Placée sur le circuit") == ["En fin de circuit"], T + "25. la boîte est d'abord en fin de circuit")
    grp(pg, "Placée sur le circuit", "Avant A2").tap(); pg.wait_for_timeout(250)
    ok(presses(pg, "Placée sur le circuit") == ["Avant A2"], T + "26. un toucher la place avant A2")
    ferme(pg, True)

    # La fiche du circuit : protection, câble, pose, partie ancienne, ordre des numéros
    pg.locator("#rangee button[aria-pressed=true]").tap(); pg.wait_for_timeout(250)
    ok(pg.inner_text("#ficheTitre") == "Circuit A" and presses(pg, "Mode de pose") == ["Encastré"] and presses(pg, "Nombre de conducteurs") == ["3"], T + "27. la fiche du circuit A : encastré, 3 conducteurs")
    grp(pg, "Protection", "Fusible").tap(); pg.wait_for_timeout(250)
    grp(pg, "Mode de pose", "Apparent").tap(); pg.wait_for_timeout(250)
    grp(pg, "Câbles courants (XVB Cca)", "5G2,5").tap(); pg.wait_for_timeout(250)
    ok(presses(pg, "Nombre de conducteurs") == ["5"] and presses(pg, "Type du fusible") == ["gG"], T + "28. le câble 5G2,5 règle les conducteurs à 5 ; le fusible est un gG")
    grp(pg, "Partie ancienne (commencée avant le 1/10/1981)", "Oui").tap(); pg.wait_for_timeout(250)
    rangs = pg.locator("#fiche .rangs div").all_inner_texts()
    ok(len(rangs) == 3 and rangs[0].startswith("A1") and "(x2)" in rangs[0], T + "29. l'ordre des numéros : %s" % [x.replace("\n", " ") for x in rangs])
    pg.locator('#fiche .rangs button[aria-label="Descendre A1"]').tap(); pg.wait_for_timeout(300)
    r = reps(pg)
    ok(r[0] == "A2" and r[1] == "A2" and r[2] == "A1" and r[3] == "A1" and r[14] == "A2", T + "30. descendre A1 l'échange avec A2, interrupteurs compris (%s)" % r[:4])
    ferme(pg, True)
    ok(ev(pg, "() => T.circuits()")[0] == "A gG 16A *", T + "31. la rangée montre le fusible : %s" % ev(pg, "() => T.circuits()")[0])

    # L'unifilaire
    pg.locator("button[data-vue=uni]").tap(); pg.wait_for_timeout(400)
    u = ev(pg, "() => T.uni()")
    for mot in ["230 V", "DIFF 1", "40/0.3A", "type A", "DIFF 2", "40/0.03A", "gG 16A", "C20", "XVB Cca 5G2,5", "partie ancienne", "5", "Ventilation mécanique", "XVB Cca 3G10"]:
        ok(mot in u, T + "32. l'unifilaire écrit « %s »" % mot)
    v0 = ev(pg, "() => T.vb('uni')"); c = ev(pg, "() => T.centre('#uniBox')")
    pincer(pg, c[0], c[1], 80, 220); v1 = ev(pg, "() => T.vb('uni')")
    ok(v1[2] < v0[2] * 0.7, T + "33. écarter deux doigts agrandit le schéma (%s -> %s)" % (v0[2], v1[2]))
    glisser(pg, c[0] + 60, c[1], c[0] - 100, c[1])
    ok(pg.get_attribute("button[data-vue=uni]", "aria-pressed") == "true" and ev(pg, "() => T.vb('uni')")[0] > v1[0], T + "34. glisser sur le schéma le déplace, sans changer d'onglet")

    # Alimentation et différentiels
    pg.tap("#bAlim"); pg.wait_for_timeout(250)
    ok(pg.inner_text("#ficheTitre") == "Alimentation et différentiels" and pg.locator("#fiche h3").count() == 2, T + "35. la fiche de l'alimentation liste les deux différentiels")
    grp(pg, "Nature du courant", "Alternatif triphasé").tap(); pg.wait_for_timeout(250)
    champ(pg, "Tension", "3x400 V + N")
    pg.locator("#fiche button", has_text="Ajouter un différentiel").tap(); pg.wait_for_timeout(250)
    ok(pg.locator("#fiche h3").all_inner_texts()[-1] == "DIFF 3 · 40/0.03A type A", T + "36. un différentiel ajouté : %s" % pg.locator("#fiche h3").all_inner_texts()[-1])
    pg.locator('#fiche div[role=group][aria-label="Type"] button', has_text=re.compile("^B$")).last.tap(); pg.wait_for_timeout(250)
    pg.locator('#fiche div[role=group][aria-label="Placé"] button', has_text="Sur l'alimentation").last.tap(); pg.wait_for_timeout(250)
    ferme(pg, True)
    u = ev(pg, "() => T.uni()")
    ok("DIFF 3" in u and "type B" in u and "3x400 V + N" in u, T + "37. il est dessiné, avec son type B et la nouvelle tension")
    pg.tap("#bAlim"); pg.wait_for_timeout(250)
    pg.locator("#fiche button", has_text="Supprimer DIFF 3").tap(); pg.wait_for_timeout(250)
    ok(pg.locator("#fiche h3").count() == 2 and pg.locator("#fiche button", has_text="Supprimer DIFF").count() == 0, T + "38. il se supprime ; ceux qui protègent des circuits ne le peuvent pas")
    ferme(pg, True)

    # Imprimer : les mentions du RGIE, ce qui manque, et où le corriger
    pg.locator("button[data-vue=imp]").tap(); pg.wait_for_timeout(300)
    m = pg.locator("#manques li").all_inner_texts()
    ok(len(m) == 8 and any("commande" in x for x in m) and any("adresse" in x for x in m), T + "39. « À compléter » : %d manques (%s…)" % (len(m), m[0]))
    pet = [x for x in ev(pg, "() => T.petits()") if x[1] < 44 or x[2] < 44 or x[3]]
    ok(not pet, T + "40. aucune commande sous 44 px dans l'onglet Imprimer %s" % pet[:4])
    for i, v in [("fAdresse", "Rue du Test 1, 4000 Liège"), ("fResp", "Jean Dupont"), ("fQualite", "Électricien"), ("fTva", "BE 0123.456.789"), ("fNumero", "2026-01"), ("fVersion", "2"), ("fDate", "26/12/2026")]:
        pg.fill("#" + i, v); pg.press("#" + i, "Enter"); pg.wait_for_timeout(150)
    m = pg.locator("#manques li").all_inner_texts()
    ok(len(m) == 2 and all("commande" in x for x in m), T + "41. le cartouche rempli, il ne reste que les deux commandes à relier : %s" % m)
    pg.locator("#manques li button").first.tap(); pg.wait_for_timeout(300)
    ok(pg.get_attribute("button[data-vue=plan]", "aria-pressed") == "true" and pg.inner_text("#ficheTitre") == "Point A?", T + "42. toucher un manque ouvre la fiche à corriger")
    grp(pg, "Commande (un ou deux numéros)", "A2").tap(); pg.wait_for_timeout(250); ferme(pg, True)
    pg.locator("button[data-vue=imp]").tap(); pg.wait_for_timeout(300)
    pg.locator("#manques li button").first.tap(); pg.wait_for_timeout(300)
    grp(pg, "Commande (un ou deux numéros)", "A2").tap(); pg.wait_for_timeout(250); ferme(pg, True)
    pg.locator("button[data-vue=imp]").tap(); pg.wait_for_timeout(300)
    ok(pg.locator("#manques").is_hidden() and "toutes les mentions" in pg.inner_text("#impTxt"), T + "43. plus rien à compléter : « %s »" % pg.inner_text("#impTxt"))
    ev(pg, "() => { window.print = () => { window.imprime = (window.imprime || 0) + 1; }; }")
    pg.tap("#bImprimer"); pg.wait_for_timeout(300)
    pages = pg.locator("#print .page").count()
    ok(ev(pg, "() => window.imprime") == 1 and pages == 2, T + "44. « Imprimer » prépare 2 pages : plan de position et schéma unifilaire")
    c1 = pg.locator("#print .page").nth(0).locator(".cart").inner_text(); c2 = pg.locator("#print .page").nth(1).locator(".cart").inner_text() if pages > 1 else ""
    for mot in ["Plan de position", "Numéro, version et date de la version", "2026-01 · version 2 · 26/12/2026", "Adresse du lieu où est placée l'installation électrique", "Rue du Test 1, 4000 Liège", "3x400 V + N", "Alternatif triphasé",
                "Le responsable de l'exécution du travail", "Jean Dupont · Électricien · TVA BE 0123.456.789", "Le délégué de l'organisme agréé", "signature et date", "1 / 2"]:
        ok(mot in c1.replace("\n", " "), T + "45. le cartouche du plan porte « %s »" % mot)
    ok("Schéma unifilaire" in c2 and "2 / 2" in c2, T + "46. celui de l'unifilaire aussi")
    leg = pg.locator("#print .page .leg").all_inner_texts()
    ok(len(leg) == 2 and all("Ventilation mécanique" in x for x in leg) and pg.locator("#print .page .leg svg").count() == 2, T + "47. la légende du symbole hors tableau est imprimée sur les deux pages : %s" % leg[:1])
    ok(pg.locator("#print .page").nth(0).locator("svg g[data-t=bz]").count() == 9, T + "47b. le plan imprimé montre les 9 portes et fenêtres")
    labels = pg.locator("#print .page").nth(0).locator("svg text").all_text_contents()
    ok("A1+2" not in labels and labels.count("A2") >= 3 and "TD" in labels, T + "48. le plan imprimé porte les repères (%d textes)" % len(labels))

    # Annuler, rétablir, glisser d'un onglet à l'autre
    pg.locator("button[data-vue=plan]").tap(); pg.wait_for_timeout(300)
    n = len(P(pg)); pg.tap("#bAnnuler"); pg.wait_for_timeout(250); pg.tap("#bAnnuler"); pg.wait_for_timeout(250)
    r = reps(pg); pg.tap("#bRetablir"); pg.wait_for_timeout(250); pg.tap("#bRetablir"); pg.wait_for_timeout(250)
    ok(r.count("A?") == 2 and reps(pg).count("A?") == 0 and len(P(pg)) == n, T + "49. « Annuler » deux fois défait les deux liaisons, « Rétablir » les refait")
    c = ev(pg, "() => T.centre('#onglets')"); glisser(pg, c[0] + 100, c[1], c[0] - 100, c[1])
    ok(pg.get_attribute("button[data-vue=uni]", "aria-pressed") == "true", T + "50. glisser sur les onglets passe à l'unifilaire")
    garde = ev(pg, "(k) => localStorage.getItem(k)", K)
    ok(garde.startswith("courtjus 2\n") and "point A 2 vv - " in garde and "point - 0 compteur - " in garde and "autre VMC" in garde, T + "51. le schéma est gardé dans le navigateur, au format 2")
    ok(not pg.errs, T + "52. aucune erreur dans la page %s" % pg.errs[:2])
    pg.context.close()

    # ================= Ordinateur : anciens schémas, fichiers, grands schémas =================
    T = "ordinateur. "
    V1 = "courtjus 1\ntitre Chez moi\narrivee 230 V monophasé\ngeneral 300 63\npiece 0 0 400 400 Salon\ncircuit A 10 300 XVB 3G1,5 | Éclairage\ncircuit B 16 30 XVB 3G2,5 | Bain\npoint A lumiere 100 100\npoint A inter 200 200\npoint A lumiere 300 100\npoint B prise 300 300 Rasoir\ntableau 50 350\n"
    pg = ouvre(b, False, V1)
    ok(pg.inner_text("#sousTitre") == "Chez moi" and reps(pg) == ["A1", "A?", "A2", "B1"], T + "53. un schéma de la version 0.1 est repris : lampes et prise numérotées, interrupteur à relier (%s)" % reps(pg))
    ok("format du RGIE" in ligne(pg), T + "54. la page le dit : « %s »" % ligne(pg))
    ok(ev(pg, "() => T.circuits()") == ["A C10 *", "B C16"], T + "55. ses circuits : %s" % ev(pg, "() => T.circuits()"))
    pg.click("button[data-vue=uni]"); pg.wait_for_timeout(300); u = ev(pg, "() => T.uni()")
    ok("40/0.03A" in u and "63/0.3A" in u and "Rasoir" in u and "?" in u, T + "56. son unifilaire : différentiel général 63/0.3A, 30 mA derrière lui, texte gardé")
    pg.click("button[data-vue=imp]"); pg.wait_for_timeout(300); m = pg.locator("#manques li").all_inner_texts()
    ok(any("mode de pose" in x for x in m) and any("commande" in x for x in m), T + "57. « À compléter » dit ce que l'ancien format ne savait pas (%d lignes)" % len(m))
    pg.locator("#manques li button", has_text="Circuit A : le mode de pose").click(); pg.wait_for_timeout(300)
    ok(pg.inner_text("#ficheTitre") == "Circuit A" and presses(pg, "Mode de pose") == ["À préciser"], T + "58. un clic sur ce manque ouvre le circuit A, pose « à préciser »")
    grp(pg, "Mode de pose", "Encastré").click(); pg.wait_for_timeout(250); ferme(pg, False)
    ok(not pg.errs, T + "59. aucune erreur %s" % pg.errs[:2])
    pg.context.close()

    # L'ancienne maison d'exemple, restée enregistrée chez qui n'avait rien dessiné : la nouvelle la remplace
    EX1 = "courtjus 1\ntitre Maison d'exemple\narrivee 230 V monophasé\ngeneral 300 40\npiece 0 0 480 890 Séjour\npiece 480 0 370 380 Cuisine\npiece 480 380 370 220 Hall\npiece 480 600 370 290 Salle de bain\ncircuit A 10 300 XVB 3G1,5 | Éclairage\ncircuit B 20 300 XVB 3G2,5 | Prises séjour\ncircuit C 20 300 XVB 3G2,5 | Prises cuisine\ncircuit D 20 300 XVB 3G2,5 | Four\ncircuit E 16 30 XVB 3G2,5 | Salle de bain\npoint A lumiere 240 400\npoint A inter 430 500\npoint A lumiere 660 180\npoint A inter 700 330\npoint B prise 30 150\npoint B prise 30 620\npoint B prise 250 30\npoint C prise 640 30\npoint C prise 820 200\npoint D appareil 530 30 Four\npoint E lumiere 660 740\npoint E prise 820 790\ntableau 800 490\n"
    pg = ouvre(b, False, EX1)
    ok(reps(pg) == EX_REP, T + "60. l'ancienne maison d'exemple laisse la place à la nouvelle, déjà conforme")
    pg.context.close()
    # Un stockage trafiqué
    for mauvais in ["<img src=x onerror=alert(1)>", "courtjus 2\npoint A 0 prise - 1 1\n", "courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 autre <b> 1 1\n"]:
        pg = ouvre(b, False, mauvais)
        ok(reps(pg) == EX_REP and "n'a pas pu être relu" in ligne(pg) and not pg.errs and pg.locator("img, #plan b").count() == 0, T + "61. un schéma enregistré faux est écarté : « %s »" % ligne(pg))
        pg.context.close()

    # Fichiers, clavier, grand schéma
    pg = ouvre(b, False)
    pg.click("#bRegl"); pg.wait_for_timeout(250)
    with pg.expect_download() as dl: bouton(pg, "Enregistrer dans un fichier").click()
    chemin = dl.value.path(); texte = open(chemin, encoding="utf-8").read()
    ok(dl.value.suggested_filename == "Court-Jus_Maison_dexemple.txt" and texte.startswith("courtjus 2\n") and "point A 1 inter - 430 500" in texte, T + "62. « Enregistrer dans un fichier » donne %s, au format 2" % dl.value.suggested_filename)
    open("/tmp/cj-faux.txt", "w", encoding="utf-8").write("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 soucoupe - 1 1\n")
    pg.set_input_files("#fiche input[type=file]", "/tmp/cj-faux.txt"); pg.wait_for_timeout(400)
    ok("Ligne 3" in pg.inner_text("#fiche [role=status]") and reps(pg) == EX_REP, T + "63. un fichier faux est refusé avec sa ligne, le schéma reste : « %s »" % pg.inner_text("#fiche [role=status]"))
    gros = "courtjus 2\ntitre Grande maison\ndiff 1 63 300 A 0\ndiff 2 40 30 A 1\ndiff 3 40 30 B 0\n" + "".join("circuit %s disj C 16 %d 3 encastre 0 XVB Cca 3G2,5 | n%d\npoint %s 1 prise_te - %d %d\npoint %s 2 lumiere - %d %d\npoint %s 2 inter - %d %d\n" % (chr(65 + i), 2 if i >= 12 else 1, i, chr(65 + i), 50 + i * 40, 50, chr(65 + i), 50 + i * 40, 150, chr(65 + i), 50 + i * 40, 250) for i in range(20))
    open("/tmp/cj-gros.txt", "w", encoding="utf-8").write(gros)
    pg.set_input_files("#fiche input[type=file]", "/tmp/cj-gros.txt"); pg.wait_for_timeout(500)
    ok(pg.inner_text("#sousTitre") == "Grande maison" and len(P(pg)) == 60 and pg.locator("#voile").is_hidden(), T + "64. un fichier de 20 circuits est repris (%d points)" % len(P(pg)))
    pg.click("button[data-vue=uni]"); pg.wait_for_timeout(400); u = ev(pg, "() => T.uni()")
    ok(u.count("suite page suivante") >= 2 and "suite de DIFF 1" in u and "suite de l'alimentation" in u and "DIFF 3" in u, T + "65. l'unifilaire tient sur plusieurs rangées, et dit ce qui se poursuit")
    pg.click("button[data-vue=imp]"); pg.wait_for_timeout(300)
    ok("3 pages" in pg.inner_text("#impTxt") or "4 pages" in pg.inner_text("#impTxt"), T + "66. l'onglet Imprimer annonce le nombre de pages : « %s »" % pg.inner_text("#impTxt"))
    ev(pg, "() => { window.print = () => {}; }"); pg.click("#bImprimer"); pg.wait_for_timeout(300)
    pages = pg.locator("#print .page").count(); pdf = pg.pdf(prefer_css_page_size=True)
    ok(len(re.findall(rb"/Type\s*/Page\b", pdf)) == pages and pages >= 4, T + "67. le PDF produit a bien %d pages" % pages)
    open("/tmp/courtjus-essai.pdf", "wb").write(pdf)
    # Clavier : supprimer, annuler
    pg.click("button[data-vue=plan]"); pg.wait_for_timeout(300)
    pg.mouse.click(*plan(pg, 50, 250)); pg.wait_for_timeout(200)
    ok(pg.locator("#selBar").is_visible() and pg.inner_text("#selBar .nom") == "A2", T + "68. un clic choisit l'interrupteur A2 (barre : « %s », ligne : « %s »)" % (pg.inner_text("#selBar") if pg.locator("#selBar").is_visible() else "cachée", ligne(pg)))
    pg.keyboard.press("Delete"); pg.wait_for_timeout(250)
    ok(len(P(pg)) == 59, T + "69. « Suppr » le retire")
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(250)
    ok(len(P(pg)) == 60, T + "70. Ctrl+Z le fait revenir")
    # Supprimer la lampe : l'interrupteur qui la commandait redevient « à relier »
    pg.mouse.click(*plan(pg, 50, 150)); pg.wait_for_timeout(200); pg.keyboard.press("Delete"); pg.wait_for_timeout(250)
    r = reps(pg)
    ok(r[0] == "A1" and r[1] == "A?" and len(r) == 59, T + "71. la lampe supprimée, son interrupteur est à relier (%s)" % r[:2])
    # Une porte qui n'est plus sur un mur est signalée ; une pièce supprimée emporte les siennes
    open("/tmp/cj-murs.txt", "w", encoding="utf-8").write("courtjus 2\ntitre Murs\npiece 0 0 300 300 Salon\npiece 300 0 200 300 Bureau\nbaie porte v 300 150 80\nbaie fenetre h 400 0 100\nbaie porte h 150 500 80\n")
    pg.click("#bRegl"); pg.wait_for_timeout(250); pg.set_input_files("#fiche input[type=file]", "/tmp/cj-murs.txt"); pg.wait_for_timeout(500)
    m = ev(pg, "() => T.murs()")
    ok(pg.inner_text("#sousTitre") == "Murs" and ev(pg, "() => T.baies()") == 3 and m == [7, 6], T + "71b. deux pièces accolées : 6 murs extérieurs et 1 cloison (%s)" % m)
    pg.click("button[data-vue=imp]"); pg.wait_for_timeout(300)
    mq = pg.locator("#manques li", has_text="n'est plus sur un mur")
    ok(mq.count() == 1, T + "71c. la porte hors de tout mur est signalée dans « À compléter »")
    mq.locator("button").click(); pg.wait_for_timeout(300)
    ok(pg.get_attribute("button[data-vue=plan]", "aria-pressed") == "true" and pg.inner_text("#selBar .nom") == "Porte", T + "71d. un clic la choisit sur le plan")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    pg.mouse.click(*plan(pg, 400, 285)); pg.wait_for_timeout(200)
    ok(pg.locator("#selBar input").count() == 1 and pg.input_value("#selBar input") == "Bureau", T + "71e. un clic sur son nom choisit la pièce « Bureau »")
    pg.locator("#selBar button.danger").click(); pg.wait_for_timeout(300)
    g = ev(pg, "(k) => localStorage.getItem(k)", K)
    ok("baie fenetre" not in g and "baie porte v 300 150 80" in g and "Bureau" not in g, T + "71f. la pièce supprimée emporte sa fenêtre ; la porte du mur commun reste sur le salon")
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(250)
    ok(ev(pg, "() => T.baies()") == 3 and "Bureau" in ev(pg, "() => T.noms()"), T + "71g. un seul Ctrl+Z fait tout revenir")
    pet = [x for x in ev(pg, "() => T.petits()") if x[1] < 44 or x[2] < 44 or x[3]]
    ok(not pet, T + "72. aucune commande sous 44 px à l'ordinateur %s" % pet[:4])
    ok(not pg.errs, T + "73. aucune erreur dans la page %s" % pg.errs[:2])
    pg.context.close()
    b.close()

print("\n%d échec(s)" % len(fails))
for f in fails: print("  KO " + f)
sys.exit(1 if fails else 0)
