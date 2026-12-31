# 0.38.0 : ouvrir un programme TIA Portal, au bureau et au doigt : fichiers, compte rendu, entrées et sorties, marche, annulation.
import os, sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
ICI=os.path.dirname(os.path.realpath(__file__)); EX=os.path.join(ICI,"..","core","tests","tia")
MOTEUR=os.path.join(EX,"moteur.xml")
def fichier(n,t): return {"name":n,"mimeType":"text/plain","buffer":t.encode()}
TABLE=fichier("Table.xml","""<?xml version='1.0' encoding='utf-8'?>
<Tagtable name='Table standard'>
 <Tag type='Bool' remark='bouton vert en façade' addr='%I0.0'>BP_Départ</Tag>
 <Tag type='Bool' remark='' addr='%I0.1'>BP_Arrêt</Tag>
 <Tag type='Bool' remark='' addr='%I0.2'>AU_Machine</Tag>
 <Tag type='Bool' remark='' addr='%Q0.0'>KM1_Convoyeur</Tag>
 <Tag type='Bool' remark='' addr='%Q0.1'>Voyant_Défaut</Tag>
 <Tag type='Int' remark='' addr='%IW64'>Niveau</Tag>
</Tagtable>""")
MAIN=fichier("Main.s7dcl","""{ S7_PreferredLanguage := "LAD"; S7_Version := "0.1" }
ORGANIZATION_BLOCK "Main"
    { S7_Language := "LAD"; S7_NetworkTitle := "Convoyeur" }
    NETWORK
        RUNG wire#powerrail
            Contact( "AU_Machine" )
            "Moteur_DB"( "Départ" := "BP_Départ", "Arrêt" := "BP_Arrêt", Moteur => "KM1_Convoyeur" )
        END_RUNG
    END_NETWORK
    { S7_Language := "LAD"; S7_NetworkTitle := "Clignotant" }
    NETWORK
        RUNG wire#powerrail
            Contact( "Clock_1Hz" )
            { S7_Templates := "SrcType := Int" }
            GT_Contact( in1 := "Niveau", in2 := 100 )
            Coil( "Voyant_Défaut" )
        END_RUNG
    END_NETWORK
    { S7_Language := "SCL"; S7_NetworkTitle := "Calcul" }
    NETWORK
        IF "BP_Arrêt" THEN "Compte" := 0; END_IF;
        "Double" := "Compte" + 2;
    END_NETWORK
END_ORGANIZATION_BLOCK
DATA_BLOCK "Moteur_DB"
"Moteur convoyeur"
BEGIN
END_DATA_BLOCK
""")
xml=lambda: {"name":"Moteur.xml","mimeType":"text/xml","buffer":open(MOTEUR,"rb").read()}
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        T=f"{W}: "; doigt=W<500
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=doigt,is_mobile=doigt,service_workers="block"); pg=cx.new_page(); pg.set_default_timeout(8000)
        errs=[]; pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m: errs.append(m.text) if m.type=="error" else None)
        reseau=[]; pg.on("request",lambda r: reseau.append(r.url))
        ev=pg.evaluate; att=lambda ms=250: pg.wait_for_timeout(ms)
        def tap(sel,ms=250):
            l=pg.locator(sel).first; l.scroll_into_view_if_needed(); (l.tap if doigt else l.click)(); att(ms)
        src=lambda: ev("document.getElementById('src').value"); vis=lambda s: pg.locator(s).first.is_visible()
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); ev("localStorage.clear()"); pg.goto(U); pg.wait_for_selector("#deskBtns .push"); att()
        avant=src()
        tap("button[data-tab=prog]"); tap("#tiaIn")
        ok(vis("#tiaWin") and vis("#tiaFiles") and vis("[data-how='16']") and not vis("[data-how='13']"), T+"1. la fenêtre s'ouvre, avec le mode d'emploi")
        tap("#tiaVer button[data-v='13']"); ok(vis("[data-how='13']") and not vis("[data-how='16']"), T+"2. mode d'emploi des anciennes versions")
        ok(vis("#tiaDir")!=doigt, T+"3. « Choisir un dossier » seulement à la souris")
        pg.set_input_files("#tiaInp",[fichier("Machine.ap18","x")]); att(); ok("projet TIA complet" in pg.inner_text("#tiaSay"), T+"4. un projet complet est refusé avec la marche à suivre")
        pg.set_input_files("#tiaInp",[fichier("page.xml","<html><body/></html>")]); att(); ok("ne vient pas d'un export" in pg.inner_text("#tiaSay") and not vis("#tiaGo"), T+"5. un autre fichier est refusé")
        pg.set_input_files("#tiaInp",[fichier("m.xml","<Document><SW.Blocks.FB ID=\"0\"><AttributeList><Name>&lt;img src=x onerror=alert(1)&gt;</Name><ProgrammingLanguage>LAD</ProgrammingLanguage></AttributeList><ObjectList><SW.Blocks.CompileUnit ID=\"1\"><AttributeList/></SW.Blocks.CompileUnit></ObjectList></SW.Blocks.FB></Document>")]); att()
        ok(ev("document.querySelectorAll('#tiaRes img').length")==0 and "<img" in pg.inner_text("#tiaRes"), T+"6. un nom piégé s'affiche comme du texte")
        tap("#tiaBack"); reseau.clear()
        pg.set_input_files("#tiaInp",[xml(),MAIN,TABLE]); att(500)
        ok("2 blocs : 1 repris en entier, 1 à compléter." in pg.inner_text(".tia-sum"), T+"7. compte rendu : "+pg.inner_text(".tia-sum"))
        ok("Réseau 3 : un calcul en REAL" in pg.inner_text("#tiaRes"), T+"8. la raison du réseau non repris est donnée")
        def val(n): return pg.locator(f"#tiaRes select[aria-label='Relier {n}']").input_value()
        ok([val("BP_Départ"),val("AU_Machine"),val("KM1_Convoyeur"),val("Niveau")]==["+btn","+aru","+lamp",""], T+"9. pièces proposées : bouton, arrêt d'urgence, voyant, table")
        ok(pg.locator("#tiaRes .seg button[aria-pressed=true]").inner_text()=="Usine vide, avec un pupitre", T+"10. usine vide par défaut")
        ok(pg.locator("#tiaRes select[aria-label='Relier Clock_1Hz']").count()==0, T+"11. un mémento de cadence n'est pas une entrée")
        ok(ev("document.documentElement.scrollWidth<=innerWidth+1 && document.getElementById('tiaRes').scrollWidth<=document.getElementById('tiaRes').clientWidth+1"), T+"12. rien ne dépasse de l'écran")
        ok(not reseau, T+"13. aucun envoi sur le réseau : "+str(reseau[:2]))
        # Dans l'usine actuelle, relié à une pièce existante, puis retour à l'usine vide
        tap("#tiaRes .seg button:nth-child(2)"); ok(vis("#tiaRes") and "BP_ARRET" in pg.inner_text("#tiaRes"), T+"14. usine actuelle : BP_Arrêt retrouve son bouton")
        pg.select_option("#tiaRes select[aria-label='Relier KM1_Convoyeur']","M1"); att(100)
        ok(pg.locator("#tiaRes select[aria-label='Relier Voyant_Défaut'] option[value=M1]").count()==0, T+"15. une pièce déjà reliée n'est plus proposée ailleurs")
        tap("#tiaGo",700); ok(not vis("#tiaWin") and vis("#atelier"), T+"16. l'atelier s'ouvre")
        ok("MOTEUR => M1" in src() and "KM1_CONVOYEUR" not in src() and "BP_DEPART" in ev("document.getElementById('sceneText').value"), T+"17. la sortie est reliée au moteur M1, le bouton est créé")
        tap("#atClose"); att()
        tap("#mEdit"); tap("#bUndo",500); ok(src()==avant, T+"18. « Annuler » rend l'usine et le programme d'avant"); tap("#mSim")
        # Usine vide
        tap("button[data-tab=prog]"); tap("#tiaIn"); pg.set_input_files("#tiaInp",[xml(),MAIN,TABLE]); att(500); tap("#tiaGo",700)
        ok("Chargé" in pg.inner_text("#atState"), T+"19. chargé dans l'automate")
        ok("réseau 5 à refaire" in pg.inner_text("#atInfoList"), T+"20. la liste de ce qui reste à refaire")
        t=src(); ok("COMPTE := 0" in t and "DOUBLE := COMPTE + 2" in t and "// @learnio LAD v2" in t, T+"21. le réseau SCL est converti en contacts")
        pg.locator("#atInfoList button.err").first.click(); att(300); ok("MOTEUR_CONVOYEUR" in pg.inner_text("#atHead") and "À refaire" in ev("[...document.querySelectorAll('#atBody .net-h input')].map((i)=>i.value).join('|')"), T+"22. un toucher mène au réseau à refaire")
        ok("Gt(IN1=Vitesse" in ev("[...document.querySelectorAll('#atBody .net input, #atBody .net textarea')].map((i)=>i.value).join('|')"), T+"23. son contenu d'origine est en commentaire")
        tap("#atClose"); att()
        noms=pg.inner_text("#deskBtns")+" "+pg.inner_text("#desk") if pg.locator("#desk").count() else pg.inner_text("#deskBtns")
        ok("BP_DEPART" in noms and "AU_MACHINE" in noms, T+"24. le pupitre porte les noms du programme")
        # La table de forçage, depuis l'atelier ; puis la marche : arrêt d'urgence à 1 au repos, bouton de marche, auto-maintien, arrêt
        tap("#atOpen2"); pg.locator("#atTree button",has_text="Table de forçage").click(); att(400)
        ok(vis("#tab-watch") and pg.locator("#wTable option:checked").inner_text()=="TIA", T+"25. « Table de forçage » de l'atelier ouvre la table « TIA »")
        def lit(n): return ev("(n)=>{const r=[...document.querySelectorAll('#wBody tr')].find(x=>[...x.querySelectorAll('input')].some(i=>i.value===n)||x.innerText.includes(n)); return r?r.innerText.replace(/\\s+/g,' '):null}",n)
        ok(all(lit(n) is not None for n in ("BP_DEPART","BP_ARRET","AU_MACHINE","KM1_CONVOYEUR","VOYANT_DEFAUT","NIVEAU")), T+"26. elle contient les entrées et les sorties")
        cdp=cx.new_cdp_session(pg)
        def appui(n,ms=500):
            l=pg.locator(f"#deskBtns [aria-label*='{n}']").first; l.scroll_into_view_if_needed(); q=l.bounding_box(); x,y=q["x"]+q["width"]/2,q["y"]+min(q["height"]/2,30)
            if doigt: cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":y}]}); att(ms); cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
            else: pg.mouse.move(x,y); pg.mouse.down(); att(ms); pg.mouse.up()
            att(400)
        def lampe(n): return ev("(n)=>{const l=document.querySelector('[data-lamp=\"'+n+'\"]')||[...document.querySelectorAll('#desk .lampw, #deskLamps > *, .desk *')].find(x=>x.children.length<6&&x.innerText&&x.innerText.trim().startsWith(n)); return l?l.outerHTML.slice(0,300):null}",n)
        v0=lit("KM1_CONVOYEUR"); appui("BP_DEPART"); v1=lit("KM1_CONVOYEUR"); appui("BP_ARRET"); v2=lit("KM1_CONVOYEUR")
        ok(v0==v2 and v1!=v0, T+f"27. le programme TIA tourne : repos « {v0} », après le bouton « {v1} », après l'arrêt « {v2} »")
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); att(400); ok("MOTEUR_CONVOYEUR" in src(), T+"28. le programme est encore là après rechargement de la page")
        # Fermer : Échap, bouton, et l'arbre de l'atelier
        tap("#atOpen2"); pg.locator("#atTree button",has_text="Ouvrir un programme TIA").click(); att(); ok(vis("#tiaWin"), T+"29. aussi depuis l'arbre de l'atelier")
        pg.keyboard.press("Escape"); att(); ok(not vis("#tiaWin") and vis("#atelier"), T+"30. Échap ferme la fenêtre, pas l'atelier")
        ok(not errs, T+"31. aucune erreur JS : "+str(errs[:3]))
        cx.close()
    b.close()
print("ÉCHECS :",fails if fails else "aucun"); sys.exit(1 if fails else 0)
