# 0.24.0 : les huit défauts du contrôle des systèmes de programmation, rejoués dans la page.
import json, sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
J=lambda n: json.dumps(n,ensure_ascii=False,separators=(",",":"))
def lad(nets, decl="", v="", body=""):  # sans numéro de version : le schéma fait foi, le texte est refait au chargement
    return (("VAR\n"+decl+"END_VAR\n\n") if decl else "")+"ORGANIZATION_BLOCK MAIN\n// @learnio LAD"+v+"\nBEGIN\n// @reseaux "+J(nets)+"\n"+body+"END_ORGANIZATION_BLOCK\n"
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        T=f"{W}: "
        def page(graf=None):
            cx=b.new_context(viewport={"width":W,"height":900},has_touch=W<500); pg=cx.new_page(); pg.set_default_timeout(60000); pg.errs=[]; pg.on("pageerror",lambda e:pg.errs.append(str(e)))
            if graf is not None: pg.add_init_script("try{localStorage.setItem('learnio.grafcet.v1',"+json.dumps(json.dumps(graf))+")}catch(e){}")
            pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
            pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
            return cx,pg
        tab=lambda pg,t: (pg.evaluate("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t), pg.wait_for_timeout(250))
        def setsrc(pg,t,load=True):
            pg.evaluate("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", t)
            if load: tab(pg,"prog"); pg.click("#bLoad"); pg.wait_for_timeout(400)
        src=lambda pg: pg.evaluate("document.getElementById('src').value")
        infos=lambda pg: pg.inner_text("#atInfoList")
        lang=lambda pg: pg.locator(".at-bhead select").first.input_value()
        state=lambda pg: pg.inner_text("#atState")
        op2=lambda pg: (pg.evaluate("document.getElementById('atOpen2').click()"), pg.wait_for_timeout(900))
        op3=lambda pg: (tab(pg,"lad"), pg.evaluate("document.getElementById('atOpen3').click()"), pg.wait_for_timeout(900))
        run=lambda pg: (pg.evaluate("document.getElementById('bRun').click()"), pg.wait_for_timeout(300))
        def press(pg,i=0):
            bp=pg.locator("#deskBtns .push").nth(i); bp.dispatch_event("pointerdown"); pg.wait_for_timeout(300); bp.dispatch_event("pointerup"); pg.wait_for_timeout(700)
        lamp=lambda pg: pg.evaluate("(()=>{const l=document.querySelector('.lamp.c-jaune'); return l?l.classList.contains('on'):null})()")

        # ---- 1. rien n'est coupé sans le dire
        cx,pg=page()
        setsrc(pg,"".join(f"{['H1','M1','V1'][i%3]} := BP_MARCHE AND NOT BP_ARRET;\n" for i in range(70)))
        op3(pg)
        ok(lang(pg)=="SCL" and "60 au plus" in infos(pg) and src(pg).count(":= BP_MARCHE")==70, T+"1a. 70 instructions : conversion refusée avec la raison, le bloc reste entier en SCL")
        pg.click("#atClose"); pg.wait_for_timeout(200)
        setsrc(pg,"VAR\n"+"".join(f"  M{i} : BOOL;\n" for i in range(10))+"END_VAR\nIF BP_MARCHE THEN\n"+"".join(f"  M{i} := TRUE;\n" for i in range(10))+"END_IF;\n")
        op3(pg)
        ok(lang(pg)=="LAD" and pg.locator("#atBody .net").count()==2 and src(pg).count(":= TRUE;")==10, T+"1b. un IF à 10 sorties : deux réseaux, les 10 sorties gardées")
        pg.click("#atClose"); pg.wait_for_timeout(200)
        setsrc(pg,"H1 := "+" AND ".join(["BP_MARCHE","S1","S2","V1_RENTRE"]*5)[:0]+" AND ".join((["BP_MARCHE","S1","S2","V1_RENTRE"]*5)[:18])+";\n")
        op3(pg)
        ok(lang(pg)=="SCL" and "16 au plus" in infos(pg) and src(pg).count(" AND ")==17, T+"1c. 18 conditions en série : conversion refusée avec la raison, rien n'est perdu")
        cx.close()
        cx,pg=page(); op3(pg)
        net=lambda: pg.locator("#atBody .net").nth(6)
        net().locator(".lad-el").first.click(); pg.wait_for_timeout(200)
        btn=pg.locator("#atInstr button").filter(has_text="Contact").first
        for i in range(17):
            btn.click(); pg.wait_for_timeout(90)
        ok(net().locator(".lad-el").count()==16 and "16 éléments en série au plus" in infos(pg), T+f"1d. l'éditeur refuse le 17e contact et le dit ({net().locator('.lad-el').count()})")
        ok(not pg.errs, T+f"1. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- 2. plusieurs sorties dont une écrit la condition
        cx,pg=page()
        setsrc(pg,"VAR\n  ARME : BOOL;\nEND_VAR\nIF BP_MARCHE THEN ARME := TRUE; END_IF;\nIF ARME THEN\n  ARME := FALSE;\n  H1 := TRUE;\nEND_IF;\nIF BP_ARRET THEN H1 := FALSE; END_IF;\n")
        run(pg); press(pg); a=lamp(pg)
        op3(pg); pg.click("#atLoad"); pg.wait_for_timeout(400); pg.click("#atClose"); pg.wait_for_timeout(300)
        pg.evaluate("document.getElementById('bReset') && document.getElementById('bReset').click()"); pg.wait_for_timeout(300); run(pg); press(pg)
        ok(a is True and lamp(pg) is True and "_RLO := ARME;" in src(pg), T+"2. le « drapeau à un coup » converti en LAD allume toujours H1")
        ok(not pg.errs, T+f"2. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- 3. texte d'un schéma retouché à la main
        cx,pg=page(); op3(pg); pg.click("#atLoad"); pg.wait_for_timeout(400); pg.click("#atClose"); pg.wait_for_timeout(300)
        t=src(pg); ok("// @learnio LAD v2" in t and "H1 := MARCHE;" in t, T+"3. le texte produit porte la version 2 du format")
        setsrc(pg,t.replace("H1 := MARCHE;","H1 := NOT MARCHE;")); run(pg); pg.wait_for_timeout(600)
        tab(pg,"lad"); pg.wait_for_timeout(500)
        ok(pg.locator("#ladNets").is_hidden() and pg.locator("#lad line").count()>10, T+"3a. onglet Ladder : c'est le texte chargé qui est dessiné, plus l'ancien schéma")
        op2(pg)
        ok(lang(pg)=="SCL" and "ne correspond plus à son schéma" in infos(pg), T+"3b. l'atelier ouvre le bloc en SCL et dit pourquoi")
        ok("Chargé" in state(pg), T+f"3c. état : « {state(pg)} »")
        pg.click("#atLoad"); pg.wait_for_timeout(500)
        ok("H1 := NOT MARCHE;" in src(pg) and "Aucune erreur" in pg.inner_text("#atErrBar"), T+"3d. « Charger » garde la retouche")
        ok(not pg.errs, T+f"3. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- 4. NOT dans une branche parallèle : règle du courant, partout
        cx,pg=page()
        nets=[{"t":"NOT dans une branche","c":"","s":[{"k":"no","v":"BP_ARRET"},{"k":"par","br":[[{"k":"no","v":"S1"},{"k":"not"}],[{"k":"no","v":"S2"}]]}],"o":[{"k":"coil","v":"H1"}]}]
        setsrc(pg,lad(nets),load=False); op2(pg); pg.click("#atLoad"); pg.wait_for_timeout(400); pg.click("#atMon"); pg.wait_for_timeout(200); pg.click("#atRun"); pg.wait_for_timeout(1200)
        n0=pg.locator("#atBody .net").first
        on=lambda: "on" in (n0.locator(".lad-out").first.get_attribute("class") or "")
        lm=lambda: n0.locator("circle.lamp.on").count()==1
        ok("H1 := ((NOT (BP_ARRET AND S1)) OR (BP_ARRET AND S2));" in src(pg), T+"4a. texte produit : le NOT inverse le courant qui lui arrive")
        ok(on() and lm() and "Chargé" in state(pg), T+f"4b. LAD en direct : sortie alimentée {on()} = voyant {lm()}")
        pg.locator(".at-bhead select").first.select_option("FBD"); pg.wait_for_timeout(900)
        n0=pg.locator("#atBody .net").first
        ok(n0.locator(".fbd-leaf text.opnd").all_text_contents().count("BP_ARRET")==2 and n0.locator(".fbd-out circle.lamp.on").count()==1 and pg.locator("#atBody .net-svg .w.on").count()>0, T+"4c. LOG : le courant d'avant le groupe est redessiné devant chaque branche ; la visualisation continue, voyant allumé")
        ok(src(pg).count("H1 :=")==1 and "NOT (BP_ARRET AND S1)" in src(pg), T+"4d. LAD et LOG produisent le même texte")
        ok(not pg.errs, T+f"4. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- 5. bloc modifié et pas rechargé : la visualisation se met en pause
        cx,pg=page(); op3(pg); pg.click("#atLoad"); pg.wait_for_timeout(400); pg.click("#atMon"); pg.wait_for_timeout(200); pg.click("#atRun"); pg.wait_for_timeout(900)
        n6=lambda: pg.locator("#atBody .net").nth(6)
        n6().scroll_into_view_if_needed(); n6().locator(".lad-el").first.click(); pg.wait_for_timeout(300)
        pg.locator("#atProps select").first.select_option("nc"); pg.wait_for_timeout(1400)
        ok("Modifié" in state(pg) and "Visualisation en pause" in infos(pg) and pg.locator("#atBody .net-svg .on").count()==0 and pg.locator("#atBody circle.lamp").count()==0, T+"5a. modifié sans recharger : plus aucune couleur en direct, et c'est dit")
        pg.click("#atLoad"); pg.wait_for_timeout(1400)
        ok("Chargé" in state(pg) and "Visualisation reprise" in infos(pg) and "on" in (n6().locator(".lad-out").first.get_attribute("class") or "") and n6().locator("circle.lamp.on").count()==1, T+"5b. après « Charger » : la visualisation reprend, sortie et voyant d'accord")
        ok(not pg.errs, T+f"5. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- 6. front dans une fonction exécutée deux fois
        cx,pg=page()
        fcn=[{"t":"","c":"","s":[{"k":"p","v":"#TOP"}],"o":[{"k":"box","f":"ADD","i":"","p":{"IN1":"#N","IN2":"1","OUT":"#N"},"q":""}]}]
        call=lambda top,n:{"t":"","c":"","s":[],"o":[{"k":"box","f":"CALL","b":"COMPTE","i":"","p":{"TOP":top,"N":n},"q":""}]}
        fc="FUNCTION COMPTE : Void\n// @learnio LAD\nVAR_INPUT\n  TOP : BOOL;\nEND_VAR\nVAR_IN_OUT\n  N : INT;\nEND_VAR\nBEGIN\n// @reseaux "+J(fcn)+"\nEND_FUNCTION\n\n"
        head="VAR\n  N0 : INT;\n  N1 : INT;\nEND_VAR\n\n"
        setsrc(pg,head+fc+lad([call("BP_MARCHE","N0"),call("BP_ARRET","N1")]),load=False); op2(pg); pg.click("#atLoad"); pg.wait_for_timeout(600)
        ok("2 fois par cycle" in infos(pg) and "Rien n'a été chargé" in infos(pg) and "COMPTE" in pg.inner_text("#atErrBar"), T+"6a. FC à front appelée deux fois : chargement refusé, avec la raison et le remède")
        cx.close(); cx,pg=page()
        setsrc(pg,head+fc+lad([call("BP_MARCHE","N0")]),load=False); op2(pg); pg.click("#atLoad"); pg.wait_for_timeout(600)
        ok("Chargé dans l'automate" in infos(pg) and "Aucune erreur" in pg.inner_text("#atErrBar"), T+"6b. la même FC appelée une seule fois se charge")
        ok(not pg.errs, T+f"6. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- 7. renommer une variable utilisée dans un calcul
        cx,pg=page()
        nets=[{"t":"","c":"","s":[{"k":"no","v":"BP_MARCHE"}],"o":[{"k":"box","f":"CALC","i":"","p":{"EXPR":"(N1 + N0) * 2 + N0","OUT":"N2"},"q":""}]}]
        setsrc(pg,lad(nets,"  N0 : INT;\n  N01 : INT;\n  N1 : INT;\n  N2 : INT;\n"),load=False); op2(pg); pg.click("#atLoad"); pg.wait_for_timeout(400)
        pg.locator("#atTree button").filter(has_text="Variables API").first.click(); pg.wait_for_timeout(300)
        nm=pg.locator("#atBody input[aria-label=Nom]").first; nm.fill("COMPTE"); nm.dispatch_event("change"); pg.wait_for_timeout(700)
        pg.locator("#atTree button.tb").first.click(); pg.wait_for_timeout(600)
        ok("N2 := (N1 + COMPTE) * 2 + COMPTE;" in src(pg) and "N01 : INT" in src(pg) and "Aucune erreur" in pg.inner_text("#atErrBar"), T+"7. N0 renommé en COMPTE : le calcul suit partout, le bloc se vérifie")
        ok(not pg.errs, T+f"7. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- 8. GRAFCET
        g={"steps":[{"acts":["H1"],"tr":[{"c":"BP_MARCHE","ms":0,"to":[1],"and":[]}]},{"acts":["M1"],"tr":[{"c":"","ms":300,"to":[1],"and":[]},{"c":"BP_ARRET","ms":0,"to":[0],"and":[]}]}]}
        cx,pg=page(g); tab(pg,"graf")
        ci=pg.locator("#grafEd input.cond").first; ci.fill("S1) OR (S2"); ci.dispatch_event("change"); pg.wait_for_timeout(300)
        ok("Condition refusée" in pg.inner_text("#grafMsg") and ci.input_value()=="BP_MARCHE", T+"8a. condition aux parenthèses mal fermées : refusée, dite, l'ancienne est gardée")
        pg.click("#grafApply"); pg.wait_for_timeout(200); pg.click("#grafApply"); pg.wait_for_timeout(600)
        ok("T1_0(IN := FALSE, PT := T#300ms);" in src(pg) and "appliqué" in pg.inner_text("#grafMsg"), T+"8b. étape qui revient sur elle-même : son délai est relancé")
        ok(not pg.errs, T+f"8. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()

        # ---- anciens programmes (format sans numéro de version) : relus sans perte
        cx,pg=page()
        old=[{"t":"","c":"","s":[{"k":"no","v":"BP_MARCHE"},{"k":"nc","v":"BP_ARRET"}],"o":[{"k":"coil","v":"H1"}]}]
        setsrc(pg,lad(old,v="",body="// Réseau 1\nH1 := BP_MARCHE AND NOT BP_ARRET;\n")); op2(pg)
        ok(lang(pg)=="LAD" and "Chargé" in state(pg) and "version précédente" not in infos(pg), T+f"9a. ancien programme sans défaut : schéma gardé, état « {state(pg)} »")
        pg.click("#atClose"); pg.wait_for_timeout(200)
        old=[{"t":"","c":"","s":[{"k":"no","v":"BP_ARRET"},{"k":"par","br":[[{"k":"no","v":"S1"},{"k":"not"}],[{"k":"no","v":"S2"}]]}],"o":[{"k":"coil","v":"H1"}]}]
        setsrc(pg,lad(old,v="",body="// Réseau 1\nH1 := BP_ARRET AND (NOT (S1) OR S2);\n")); op2(pg)
        ok(lang(pg)=="LAD" and pg.locator("#atBody .lad-el").count()==4 and "Modifié" in state(pg) and "version précédente" in infos(pg), T+f"9b. ancien programme touché par une correction : schéma gardé, état « {state(pg)} », et c'est expliqué")
        pg.click("#atLoad"); pg.wait_for_timeout(600)
        ok("Chargé" in state(pg) and "NOT (BP_ARRET AND S1)" in src(pg) and "// @learnio LAD v2" in src(pg), T+"9c. « Charger » applique le texte corrigé")
        pg.click("#atClose"); pg.wait_for_timeout(200)
        # ---- conversion d'un schéma en SCL : ses résultats intermédiaires sont déclarés
        setsrc(pg,"IF BP_MARCHE AND NOT BP_ARRET THEN H1 := TRUE; M1 := TRUE; END_IF;\n"); op3(pg)
        pg.locator(".at-bhead select").first.select_option("SCL"); pg.wait_for_timeout(900)
        ok("_RLO : BOOL" in src(pg) and "Aucune erreur" in pg.inner_text("#atErrBar"), T+"10. schéma repassé en SCL : la variable _RLO est déclarée, le bloc se vérifie")
        ok(not pg.errs, T+f"9-10. aucune erreur JavaScript {pg.errs[:2]}"); cx.close()
    b.close()
print("ÉCHECS", fails)
raise SystemExit(1 if fails else 0)
