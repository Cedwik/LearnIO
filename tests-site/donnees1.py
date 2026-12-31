# 0.37.0 : blocs de données et types de données (structures) dans l'atelier : tableau, noms, listes de choix, conversion, valeurs.
import sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
PR="""// Ligne de tri
TYPE MOTEUR
STRUCT
  VITESSE : INT := 60; // en %
  MARCHE : BOOL;
END_STRUCT;
END_TYPE

DATA_BLOCK DB_LIGNE
VAR
  CONSIGNE : INT := 5; // caisses par palette
  M : MOTEUR;
  TEMPO : TIME := T#2S;
END_VAR
BEGIN
END_DATA_BLOCK

DATA_BLOCK DB_BRUT
STRUCT
  A : STRUCT
    B : INT;
  END_STRUCT;
END_STRUCT;
BEGIN
  A.B := 4;
END_DATA_BLOCK

VAR
  MARCHE : BOOL;
  M2 : MOTEUR;
  T1 : TON;
END_VAR

IF S1 AND NOT DB_LIGNE.M.MARCHE AND DB_LIGNE.CONSIGNE > 2 THEN DB_LIGNE.M.MARCHE := TRUE; END_IF;
T1(IN := DB_LIGNE.M.MARCHE, PT := DB_LIGNE.TEMPO);
M1 := T1.Q AND M2.VITESSE > 10;
DB_BRUT.A.B := DB_LIGNE.CONSIGNE;
"""
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        T=f"{W}: "; doigt=W<500
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=doigt,is_mobile=doigt,service_workers="block"); pg=cx.new_page(); pg.set_default_timeout(30000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.evaluate("localStorage.clear()"); pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
        ev=pg.evaluate; att=lambda ms=250: pg.wait_for_timeout(ms)
        src=lambda: ev("document.getElementById('src').value")
        tab=lambda t: (ev("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t), att())
        def setsrc(t):
            ev("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", t); tab("prog"); pg.click("#bLoad"); att(400)
        def tap(sel, n=0, ms=250):  # au doigt sur téléphone, à la souris sinon
            l=pg.locator(sel).nth(n); l.scroll_into_view_if_needed(); (l.tap if doigt else l.click)(); att(ms)
        infos=lambda: pg.inner_text("#atInfoList")
        info1=lambda: " ".join(pg.locator("#atInfoList .at-msg").first.inner_text().split())
        ouvre=lambda: (tab("prog"), ev("document.getElementById('atOpen2').click()"), att(700))
        def champ(label, v, n=0):  # remplir un champ du tableau comme on le tape
            l=pg.locator(f'#atMain input[aria-label="{label}"], #atHead input[aria-label="{label}"], #atelier input[aria-label="{label}"]').nth(n)
            l.scroll_into_view_if_needed(); l.fill(v); l.press("Enter"); l.blur() if l.count() else None; att(300)
        noms=lambda: ev("[...document.querySelectorAll('#atelier .at-row.dat:not(.ro) input[aria-label=\"Nom du champ\"]')].map(x=>x.value)")
        barre=lambda: " ".join((pg.locator("#atErrBar").inner_text() or "").split())
        charge=lambda: (pg.click("#atLoad"), att(500))

        # 1. ouvrir et recharger sans rien toucher : rien de perdu
        setsrc(PR); ouvre()
        ok(ev("[...document.querySelectorAll('#atTree .tb')].map(b=>b.textContent).join('|')").count("DB_LIGNE")==1 and pg.locator('#atTree [data-d="types:0"]').count()==1, T+"1. l'arbre montre les blocs de données et les types")
        tap('#atTree [data-d="dbs:0"]')
        ok(noms()==["CONSIGNE","M","TEMPO"], T+f"1b. les champs du bloc {noms()}")
        now=ev("[...document.querySelectorAll('#atelier .at-now')].map(x=>x.textContent)")
        ok(now[:2]==["5","60"] and now[-1]=="2000", T+f"1c. valeurs actuelles {now}")
        tap('#atTree .tb', 0); charge()
        t=src(); ok(all(x in t for x in ("CONSIGNE : INT := 5; // caisses par palette","VITESSE : INT := 60; // en %","A.B := 4;","  A : STRUCT","// Ligne de tri","TEMPO : TIME := T#2S;")), T+"1d. chargé sans modification : types, valeurs de départ, commentaires et texte libre gardés")
        ok("Aucune erreur" in barre(), T+"1e. "+barre())

        # 2. renommer un champ, un champ de structure, le bloc, le type : le programme suit
        tap('#atTree [data-d="dbs:0"]'); champ("Nom du champ","NB_CAISSES")
        tap('#atTree [data-d="types:0"]'); champ("Nom du champ","VIT")
        champ("Nom du type","T_MOT"); champ("Nom du champ","EN_ROUTE",1)
        tap('#atTree [data-d="dbs:0"]'); champ("Nom du bloc de données","DB_TRI")
        ok(pg.locator("#atelier h2").first.inner_text().startswith("DB_TRI"), T+"2. le bloc renommé reste ouvert")
        charge(); t=src()
        ok("DB_BRUT.A.B := DB_TRI.NB_CAISSES;" in t and "M2.VIT > 10" in t and "DB_TRI.M.EN_ROUTE := TRUE" in t and "M : T_MOT;" in t and "TYPE T_MOT" in t and "Aucune erreur" in barre(), T+"2b. noms changés partout, sans erreur ("+barre()+")")
        ok("CONSIGNE" not in t and "MOTEUR" not in t and "DB_LIGNE" not in t, T+"2c. aucun ancien nom ne reste")

        # 3. valeurs de départ contrôlées
        champ("Valeur de départ de NB_CAISSES","99999"); ok("ne convient pas" in info1() and pg.locator('#atelier input[aria-label="Valeur de départ de NB_CAISSES"]').input_value()=="5", T+"3. valeur trop grande refusée et expliquée")
        champ("Valeur de départ de NB_CAISSES","12"); champ("Valeur de départ de TEMPO","abc"); ok("durée" in info1(), T+"3b. "+info1()[:90])
        champ("Nom du champ","M"); ok("déjà pris" in info1(), T+"3c. nom déjà pris refusé")

        # 4. ajouter un champ, puis un bloc et un type
        tap('#atelier button[aria-label="Ajouter un champ"]'); ok(len(noms())==4, T+"4. un champ de plus")
        n=noms()[-1]; pg.locator(f'#atelier select[aria-label="Type de {n}"]').select_option("BOOL"); att(300)
        tap(f'#atelier .at-bool'); ok(ev("document.querySelector('#atelier .at-bool').textContent")=="TRUE", T+"4b. BOOL : la valeur de départ change d'un geste")
        champ("Nom du champ","PRET",3)
        tap('#atTree [data-add="dbs"]'); ok(pg.locator("#atelier h2").first.inner_text().startswith("DB_"), T+"4c. nouveau bloc de données ouvert")
        tap('#atTree [data-add="types"]'); tap('#atTree [data-d="types:1"]')
        charge(); t=src(); ok("PRET : BOOL := TRUE;" in t and "DATA_BLOCK DB_1" in t and "TYPE TYPE_1" in t and "Aucune erreur" in barre(), T+"4d. chargés dans l'automate ("+barre()+")")
        ok(ev("(()=>{const r=[...document.querySelectorAll('#atelier .at-row.dat')]; return r.length>0})()"), T+"4e. tableau du type")

        # 5. l'erreur ramène au bon endroit
        tap('#atTree [data-d="dbs:0"]'); tap('#atelier button[aria-label="Supprimer NB_CAISSES"]'); att(400)
        ok("NB_CAISSES" in barre(), T+"5. champ supprimé : "+barre()[:110])
        tap("#atUndo"); ok("NB_CAISSES" in noms() and "Aucune erreur" in barre(), T+"5b. Annuler le remet")

        # 6. programme en SCL converti en LAD, et retour
        tap('#atTree .tb',0); pg.locator(".at-bhead select").first.select_option("LAD"); att(700)
        ok(pg.locator("#atBody .net").count()>=3, T+f"6. le bloc qui lit des DB se dessine en LAD ({pg.locator('#atBody .net').count()} réseaux) "+info1()[:80])
        ok("DB_TRI.M.EN_ROUTE" in ev("[...document.querySelectorAll('#atBody svg')].map(s=>[...s.querySelectorAll('title,text')].map(x=>x.textContent).join(' ')).join(' ')"), T+"6b. le nom complet se lit sur le schéma")
        # les noms longs ne se recouvrent pas, en LAD comme en LOG
        LAPS="(()=>{let n=0; document.querySelectorAll('#atBody .net-svg').forEach(s=>{const B=[...s.querySelectorAll('.opnd,.pv')].filter(t=>t.textContent).map(t=>t.getBoundingClientRect()); B.forEach((a,i)=>B.slice(i+1).forEach(b=>{if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1) n++;}));}); return n})()"
        ok(ev(LAPS)==0, T+f"6b2. aucun nom n'en recouvre un autre en LAD ({ev(LAPS)})")
        pg.locator(".at-bhead select").first.select_option("FBD"); att(600); ok(ev(LAPS)==0, T+f"6b3. ni en LOG ({ev(LAPS)})")
        pg.locator(".at-bhead select").first.select_option("LAD"); att(600)
        # un contact neuf : la liste propose les champs
        tap("#atBody .net .lad-el",0); ev("[...document.querySelectorAll('.at-instr .ins')].find(x=>x.textContent.indexOf('Contact')>=0).click()"); att(400)
        ch=ev("[...document.querySelectorAll('#atProps .at-pick button')].map(b=>b.dataset.v)")
        ok("DB_TRI.PRET" in ch and "M2.EN_ROUTE" in ch and "DB_TRI.M.VIT" not in ch, T+f"6c. la liste du contact propose les BOOL des blocs de données {[x for x in ch if '.' in x]}")
        tap('#atProps .at-pick button[data-v="DB_TRI.PRET"]'); charge(); ok("DB_TRI.PRET" in src().split("BEGIN")[-1] and "Aucune erreur" in barre(), T+"6d. contact posé et chargé ("+barre()+")")
        # renommer un champ suit aussi dans les schémas
        tap('#atTree [data-d="dbs:0"]'); champ("Nom du champ","PRETE",3); charge(); t=src()
        ok("DB_TRI.PRETE" in t and "DB_TRI.PRET " not in t.replace("PRETE","") and '"DB_TRI.PRET"' not in t, T+"6e. renommé dans les réseaux aussi")

        tap('#atTree .tb',0)
        if pg.get_attribute("#atMon","aria-pressed")!="true": tap("#atMon")
        att(900); ok(ev("[...document.querySelectorAll('#atBody .lad-el')].some(g=>/M2\\.VIT/.test(g.textContent) && /60/.test(g.textContent))"), T+"6f. la valeur d'un champ se lit sur le schéma en visualisation")
        tap('#atTree [data-d="dbs:0"]')

        # 7. un bloc de données ne peut pas prendre un nom existant ; un bloc de programme non plus
        champ("Nom du bloc de données","MARCHE"); ok("déjà pris" in info1(), T+"7. "+info1()[:80])

        # 8. SCL : complétion
        pg.click("#atClose"); att(300)
        setsrc(PR); ouvre(); tap('#atTree .tb',0); ta=pg.locator("#atBody textarea").first; ta.click(); ta.press("Control+End"); ta.type("M1 := DB_LIGNE.CO"); att(400)
        li=ev("[...document.querySelectorAll('.scl-pop .opt')].map(x=>x.textContent)")
        ok(any("DB_LIGNE.CONSIGNE" in x for x in li), T+f"8. complétion d'un champ {li[:4]}")
        ok(ev("document.activeElement.tagName")=="TEXTAREA", T+"8a. la visualisation en pause ne retire pas le champ pendant la frappe")
        ta.press("Enter"); ta.type(" > 3;"); att(1000); ok(ta.input_value().rstrip().endswith("M1 := DB_LIGNE.CONSIGNE > 3;"), T+"8b. "+ta.input_value().rstrip()[-34:])
        ok("Aucune erreur" in barre(), T+"8c. "+barre())
        ta.press("Escape"); pg.click("#atClose"); att(200)
        # 9. valeurs de départ dans l'interface d'un FB : gardées, affichées, modifiables ; dans la table des variables : signalées
        FB="VAR\n  REG1 : REGUL;\n  N : INT := 7;\nEND_VAR\nFUNCTION_BLOCK REGUL\nVAR_INPUT\n  CONS : INT := 50; // consigne\nEND_VAR\nVAR_OUTPUT\n  SORTIE : INT;\nEND_VAR\nVAR\n  PRET : BOOL := TRUE;\n  TEMPO : TIME := T#2S;\nEND_VAR\nBEGIN\nIF PRET THEN SORTIE := CONS; END_IF;\nEND_FUNCTION_BLOCK\nORGANIZATION_BLOCK MAIN\nBEGIN\nREG1();\nM1 := REG1.SORTIE = 50;\nEND_ORGANIZATION_BLOCK\n"
        ev("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", FB); ouvre(); att(500)
        ok("bloc de données" in barre(), T+"9. valeur de départ dans la table des variables : "+barre()[:120])
        ev("[...document.querySelectorAll('#atTree .tb')].find(b=>/Variables API/.test(b.textContent)).click()"); att(300)
        ev("[...document.querySelectorAll('#atelier button')].find(b=>/Retirer la valeur de départ 7/.test(b.textContent)).click()"); att(500)
        tap('#atTree [data-b="0"]'); att(400); ok("Aucune erreur" in barre(), T+"9b. retirée d'un geste ("+barre()+")"); ev("document.getElementById('atIfaceBox').open=true"); att(200)
        ok(pg.locator('#atelier input[aria-label="Valeur de départ de CONS"]').input_value()=="50" and ev("document.querySelector('#atIfaceBox .at-bool').textContent")!="", T+"9c. l'interface du FB montre les valeurs de départ")
        champ("Valeur de départ de CONS","60"); charge(); t=src()
        ok("CONS : INT := 60; // consigne" in t and "PRET : BOOL := TRUE;" in t and "TEMPO : TIME := T#2S;" in t and "Aucune erreur" in barre(), T+"9d. rechargé sans rien perdre ("+barre()+")")
        pg.click("#atClose"); att(200)
        # 10. des types qui se multiplient (40 champs sur 7 niveaux) : refusés par le cœur, et l'atelier ne se fige pas
        p="TYPE T0\nSTRUCT\n  A : INT;\nEND_STRUCT;\nEND_TYPE\n"+"".join("TYPE T%d\nSTRUCT\n%sEND_STRUCT;\nEND_TYPE\n"%(k,"".join("  F%d : T%d;\n"%(j,k-1) for j in range(40))) for k in range(1,8))+"DATA_BLOCK DB_G T7\nBEGIN\nEND_DATA_BLOCK\nM1 := TRUE;\n"
        ev("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", p)
        ms=ev("()=>{const t=performance.now(); document.getElementById('atOpen2').click(); document.querySelector('#atTree [data-d=\"dbs:0\"]').click(); document.querySelector('#atTree [data-d=\"types:0\"]').click(); return performance.now()-t}")
        champ("Nom du champ","B"); att(500); ok(ms<3000 and "trop grosse" in barre(), T+f"10. types en cascade : l'atelier répond ({ms:.0f} ms) et donne l'erreur : "+barre()[:90])
        pg.click("#atClose"); att(200)
        ok(not errs, T+f"aucune erreur JavaScript {errs[:2]}")
        cx.close()
    b.close()
print("ÉCHECS", fails)
sys.exit(1 if fails else 0)
