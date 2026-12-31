# 0.37.0 : écran opérateur et liste d'alarmes : simulation, composition en Édition, noms qui changent, enregistrement, fenêtre détachée.
import sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
ECR="""ecran titre Ligne de tri
ecran voyant rouge H1 Défaut général
ecran valeur DB.N Caisses
ecran reglage DB.CONS 0 100 Consigne (%)
ecran bouton vert DB.CMD Marche
ecran choix DB.MODE Mode = Arrêt | Auto | Pas à pas
alarme defaut DB.AL1 Moteur M1 : pas de retour de marche
alarme avert DB.AL2 Niveau bas
"""
SC="learnio-scene 5\nsol 12 8\nconv 2 3 0 0 M1 long 2\nbtn vert BP\nlamp vert H1\n"+ECR
PR="DATA_BLOCK DB\nVAR\n  N, CONS, MODE : INT;\n  CMD, AL1, AL2 : BOOL;\n  VU : INT;\nEND_VAR\nEND_DATA_BLOCK\nM1 := DB.MODE = 1;\nH1 := DB.AL1;\nIF DB.CMD THEN DB.VU := DB.VU + 1; END_IF;\nDB.N := DB.VU / 4;\nDB.AL1 := BP;\nDB.AL2 := DB.CONS > 50;\n"
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        T=f"{W}: "; doigt=W<500
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=doigt,is_mobile=doigt,service_workers="block"); pg=cx.new_page(); pg.set_default_timeout(30000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        ev=pg.evaluate; att=lambda ms=250: pg.wait_for_timeout(ms)
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); ev("localStorage.clear()"); pg.goto(U); pg.wait_for_selector("#deskBtns .push"); att()
        ok(not pg.locator("#hmi").is_visible(), T+"0. pas d'écran tant que la scène n'en a pas")
        ev("([s,p])=>{localStorage.setItem('learnio.scene.v1',s);localStorage.setItem('learnio.programme.v1',p)}",[SC,PR]); pg.goto(U); pg.wait_for_selector("#deskBtns .push"); att(400)
        def tap(sel, n=0, ms=250):
            l=pg.locator(sel).nth(n); l.scroll_into_view_if_needed(); (l.tap if doigt else l.click)(); att(ms)
        cdp=cx.new_cdp_session(pg)
        def tenir(sel, ms, n=0):  # garder le bouton enfoncé
            pg.locator(sel).nth(n).scroll_into_view_if_needed(); q=pg.locator(sel).nth(n).bounding_box(); x,y=q["x"]+q["width"]/2,q["y"]+q["height"]/2
            if doigt: cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":y}]}); att(ms); cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
            else: pg.mouse.move(x,y); pg.mouse.down(); att(ms); pg.mouse.up()
            att(250)
        scene=lambda: ev("document.getElementById('sceneText').value"); src=lambda: ev("document.getElementById('src').value")
        lignes=lambda: [l for l in scene().split("\n") if l.startswith(("ecran","alarme"))]
        txt=lambda s: " ".join((pg.locator(s).inner_text() or "").split())
        tab=lambda t: (ev("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t), att())

        # 1. commandes
        ok(pg.locator("#hmi").is_visible() and "Ligne de tri" in txt("#hmi"), T+"1. l'écran s'affiche avec son titre")
        tap(".hmi-ch button",1); ok(ev("[...document.querySelectorAll('.hmi-ch button')].map(b=>b.getAttribute('aria-pressed')).join()")=="false,true,false", T+"1b. choix Auto retenu par l'automate")
        for _ in range(3): tap(".hmi-set button",1,120)
        ok(pg.locator(".hmi-set input").input_value()=="15", T+"1c. réglage : trois appuis sur + donnent 15")
        i=pg.locator(".hmi-set input"); i.fill("250"); i.press("Enter"); att(); ok(i.input_value()=="100", T+"1d. valeur tapée trop grande ramenée à 100")
        i.fill("40"); i.press("Enter"); att()
        tenir(".hmi-b",800); n=int(txt(".hmi-n")); ok(n>=8, T+f"1e. bouton tenu : l'automate compte ({n})"); att(400); ok(int(txt(".hmi-n"))-n<=1, T+"1f. relâché : il ne compte plus")

        # 2. alarmes
        ok(not pg.locator("#hmiBan").is_visible(), T+"2. pas d'alarme, pas de bandeau")
        tenir("#deskBtns .push",400); ok(pg.locator("#hmiBan").is_visible() and "Moteur M1" in txt("#hmiBan"), T+"2b. le défaut disparu reste au bandeau tant qu'il n'est pas acquitté")
        tap(".hmi-tabs [data-tab=al]"); ok("Défaut · disparu, à acquitter" in txt("#hmiAl") and txt(".hmi-tabs [data-tab=al]")=="Alarmes (1)", T+"2c. "+txt("#hmiAl"))
        tap("#hmiAl button"); ok("Aucune alarme" in txt("#hmiAl") and not pg.locator("#hmiBan").is_visible(), T+"2d. acquitté : la liste est vide")
        tap(".hmi-tabs [data-tab=cmd]"); i.fill("80"); i.press("Enter"); att(); tap(".hmi-tabs [data-tab=al]"); ok("Avertissement · présent" in txt("#hmiAl"), T+"2e. avertissement présent")
        tap(".hmi-tabs [data-tab=cmd]"); i.fill("10"); i.press("Enter"); att(); tap(".hmi-tabs [data-tab=al]")
        ok("Aucune alarme" in txt("#hmiAl"), T+"2f. l'avertissement s'efface tout seul")
        tap(".hmi-tabs [data-tab=jr]"); j=ev("[...document.querySelectorAll('.hmi-j .hmi-e')].map(x=>x.textContent)"); ok(j==["disparue","apparue","acquittée","disparue","apparue","disparue","apparue"], T+f"2g. journal {j}")
        tap(".hmi-tabs [data-tab=cmd]")

        # 3. programme sans ces variables : dit, et commandes éteintes
        ev("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", "M1 := BP;"); tab("prog"); pg.click("#bLoad"); att(500)
        ok(pg.locator(".hmi-b").is_disabled() and "absente du programme" in txt("#hmi"), T+"3. variable absente : signalée, commande désactivée")
        ev("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", PR); pg.click("#bLoad"); att(500)
        ok(pg.locator(".hmi-b").is_enabled() and "absente" not in txt("#hmi"), T+"3b. remise : tout revient")

        # 4. composition en mode Édition
        pg.click("#mEdit"); att(500); av=scene(); ps=src()
        for k in ("voyant","valeur","reglage","bouton","choix","defaut"): tap(f"#hmiAdd [data-k={k}]",0,150)
        ok(len(lignes())==14 and "DATA_BLOCK DB_ECRAN" in src(), T+"4. six éléments ajoutés, variables créées dans DB_ECRAN")
        ok("contient" not in txt("#edMsg") if pg.locator("#edMsg").count() else True, T+"4b. aucun message d'erreur")
        r=pg.locator('#hmiList [data-row="i8"]'); r.locator("input").first.fill("Départ | cycle = 1"); r.locator("input").first.press("Enter"); r.locator("input").first.blur(); att(300)
        ok(any(l.startswith("ecran bouton blanc DB_ECRAN.CMD1 Départ cycle 1") for l in lignes()), T+f"4c. libellé nettoyé {[l for l in lignes() if 'CMD1' in l]}")
        r=pg.locator('#hmiList [data-row="i9"]'); r.locator(".hmi-ec").fill("Arrêt | Auto | Manuel"); r.locator(".hmi-ec").press("Enter"); r.locator(".hmi-ec").blur(); att(300)
        ok(any(l.endswith("= Arrêt | Auto | Manuel") and "CHOIX1" in l for l in lignes()), T+"4d. possibilités du choix")
        n0=len(lignes()); r=pg.locator('#hmiList [data-row="i9"]'); r.locator(".hmi-ec").fill("Seul"); r.locator(".hmi-ec").press("Enter"); r.locator(".hmi-ec").blur(); att(300)
        ok(any("Arrêt | Auto | Manuel" in l for l in lignes()), T+"4e. une seule possibilité : refusé, l'ancienne liste reste")
        pg.locator('#hmiList [data-row="a2"] .seg button').nth(1).click(); att(300); ok(any(l.startswith("alarme avert DB_ECRAN.AL1") for l in lignes()), T+"4f. défaut changé en avertissement")
        pg.locator('#hmiList [data-row="i9"] button[aria-label^="Monter"]').click(); att(300); ok([l for l in lignes() if "DB_ECRAN" in l][1].startswith("ecran choix"), T+"4g. monter d'une ligne")
        s=pg.locator('#hmiList [data-row="i0"] select').first; s.select_option("+"); att(400); ok(any("ecran voyant rouge DB_ECRAN.VOYANT1" in l for l in lignes()) and "VOYANT1 : BOOL;" in src(), T+"4h. « Nouvelle variable » depuis la liste")
        if doigt:
            pt=ev("[...document.querySelectorAll('#hmiList button, #hmiList input, #hmiList select, #hmiAdd button, #hmiTitle')].filter(e=>{const r=e.getBoundingClientRect(); return r.width<44||r.height<44}).map(e=>e.getAttribute('aria-label')||e.textContent)")
            ok(not pt, T+f"4h2. aucune cible sous 44 px {pt[:3]}")
        k=0
        while scene()!=av and k<20: pg.click("#bUndo"); att(120); k+=1
        ok(scene()==av and src()==ps, T+f"4i. {k} fois Annuler : scène et programme d'avant")

        # 5. noms changés dans l'atelier : l'écran suit au chargement
        pg.click("#mSim"); att(300); tab("prog"); ev("document.getElementById('atOpen2').click()"); att(600)
        tap('#atTree [data-d="dbs:0"]'); l=pg.locator('#atelier input[aria-label="Nom du champ"]').nth(1); l.fill("VITESSE"); l.press("Enter"); l.blur(); att(300)
        l=pg.locator('#atelier input[aria-label="Nom du bloc de données"]'); l.fill("DB_LIGNE"); l.press("Enter"); l.blur(); att(300)
        ok("DB.CONS" in scene(), T+"5. pas encore chargé : l'écran garde l'ancien nom")
        pg.click("#atLoad"); att(600); pg.click("#atClose"); att(300)
        ok("ecran reglage DB_LIGNE.VITESSE 0 100 Consigne (%)" in scene() and "DB_LIGNE.AL2" in scene() and " DB." not in scene(), T+"5b. chargé : l'écran a suivi")
        ok("absente" not in txt("#hmi"), T+"5c. tout reste relié")
        # renommé dans l'atelier, page rechargée avant de charger, puis chargé par l'onglet Programme
        tab("prog"); ev("document.getElementById('atOpen2').click()"); att(600); tap('#atTree [data-d="dbs:0"]')
        l=pg.locator('#atelier input[aria-label="Nom du champ"]').nth(0); l.fill("TOTAL"); l.press("Enter"); l.blur(); att(300)
        pg.reload(); pg.wait_for_selector("#deskBtns .push"); att(500); ok("TOTAL : INT;" in src(), T+"5c1. le brouillon de l'atelier revient après un rechargement de la page"); tab("prog"); pg.click("#bLoad"); att(500)
        ok("ecran valeur DB_LIGNE.TOTAL Caisses" in scene() and "absente" not in txt("#hmi"), T+"5c2. brouillon repris après rechargement de la page : l'écran suit encore")
        # une sortie de l'usine renommée
        tab("vars"); att(300)
        ev("[...document.querySelectorAll('#tab-vars button')].find(b=>/Renommer H1/.test(b.getAttribute('aria-label')||b.title||'')).click()"); att(200)
        q=pg.locator("#tab-vars .renbox input").first; q.fill("H_DEF"); q.press("Enter"); att(500)
        ok("ecran voyant rouge H_DEF" in scene() and "lamp vert H_DEF" in scene(), T+"5d. voyant de l'usine renommé : l'écran suit")
        # références croisées
        pg.locator("#xrName").fill("DB_LIGNE.VITESSE"); pg.locator("#xrName").press("Enter"); att(200); x=txt("#xrBody"); ok("Écran opérateur" in x and "Programme, ligne" in x, T+"5e. références croisées : "+x[:120])

        # 6. enregistrement
        t0=scene(); ok(len([l for l in t0.split(chr(10)) if l.startswith(("ecran","alarme"))])==8, T+"6. l'écran est dans le texte de la scène")
        pg.reload(); pg.wait_for_selector("#deskBtns .push"); att(500); ok(scene()==t0 and pg.locator("#hmi").is_visible(), T+"6b. rechargement : l'écran est gardé")

        # 7. fenêtre détachée (ordinateur) : l'écran reste dans la fenêtre principale
        if not doigt:
            with cx.expect_page() as pi: ev("[...document.querySelectorAll('button')].find(b=>/Détacher dans une fenêtre/.test(b.textContent)).click()")
            dp=pi.value; dp.on("pageerror",lambda e:errs.append("détachée "+str(e))); dp.wait_for_timeout(1200)
            ok(not dp.locator("#hmi").is_visible(), T+"7. pas d'écran dans la fenêtre du programme")
            # un champ renommé deux fois, dont une annulée, dans l'atelier de l'autre fenêtre : l'écran de l'usine suit
            dp.evaluate("document.getElementById('atOpen2').click()"); dp.wait_for_timeout(600); dp.click('#atTree [data-d="dbs:0"]'); dp.wait_for_timeout(300)
            def nom(v):
                l=dp.locator('#atelier input[aria-label="Nom du champ"]').nth(1); l.fill(v); l.press("Enter"); l.blur(); dp.wait_for_timeout(300)
            nom("ESSAI"); dp.click("#atUndo"); dp.wait_for_timeout(300); nom("PROVISOIRE"); nom("CADENCE")
            dp.click("#atLoad"); dp.wait_for_timeout(1200)
            ok("ecran reglage DB_LIGNE.CADENCE 0 100" in scene() and "absente" not in txt("#hmi"), T+"7b. champ renommé dans la fenêtre détachée : l'écran suit "+str([l for l in lignes() if "reglage" in l]))
            dp.close(); att(300)
        ok(ev("document.documentElement.scrollWidth<=innerWidth+1"), T+"8. rien ne déborde en largeur")
        ok(not errs, T+f"aucune erreur JavaScript {errs[:2]}")
        cx.close()
    b.close()
print("ÉCHECS", fails)
sys.exit(1 if fails else 0)
