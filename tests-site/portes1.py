# 0.26.0 : dans le logigramme (LOG), une porte se change directement : & (ET), >=1 (OU), X (OU exclusif).
import json, sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
J=lambda n: json.dumps(n,ensure_ascii=False,separators=(",",":"))
DECL="  A : BOOL;\n  B : BOOL;\n  C : BOOL;\n  Y : BOOL;\n  Z : BOOL;\n"
def blk(nets, lang="FBD"):  # sans numéro de version : le schéma fait foi, le texte est refait au chargement
    return "VAR\n"+DECL+"END_VAR\n\nORGANIZATION_BLOCK MAIN\n// @learnio "+lang+"\nBEGIN\n// @reseaux "+J(nets)+"\nEND_ORGANIZATION_BLOCK\n"
c=lambda v:{"k":"no","v":v}
net=lambda s,o="Y":{"t":"","c":"","s":s,"o":[{"k":"coil","v":o}]}
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        T=f"{W}: "
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=W<500); pg=cx.new_page(); pg.set_default_timeout(60000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
        pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        tab=lambda t: (pg.evaluate("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t), pg.wait_for_timeout(250))
        def setsrc(t, load=True):
            pg.evaluate("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", t)
            if load: tab("prog"); pg.click("#bLoad"); pg.wait_for_timeout(400)
        src=lambda: pg.evaluate("document.getElementById('src').value")
        code=lambda: [l.strip() for l in src().split("BEGIN")[-1].split("\n") if l.strip() and not l.strip().startswith("//") and "END_ORGANIZATION" not in l]
        infos=lambda: pg.inner_text("#atInfoList")
        info1=lambda: " ".join(pg.locator("#atInfoList .at-msg").first.inner_text().split())  # le dernier message
        lang=lambda: pg.locator(".at-bhead select").first.input_value()
        op2=lambda: (pg.evaluate("document.getElementById('atOpen2').click()"), pg.wait_for_timeout(900))
        close=lambda: (pg.click("#atClose"), pg.wait_for_timeout(250))
        # titres des boîtes du réseau k, de gauche à droite, et clic sur la n-ième boîte de ce titre
        titles=lambda k=0: pg.evaluate("(k)=>[...document.querySelectorAll('#atBody .net')[k].querySelectorAll('.fbd-box')].map(g=>[+g.querySelector('rect.box').getAttribute('x'),g.querySelector('text.op').textContent]).sort((a,b)=>a[0]-b[0]).map(x=>x[1])", k)
        def box(title, k=0, n=0, ev="click"):
            pg.evaluate("([k,t,n,ev])=>{const g=[...document.querySelectorAll('#atBody .net')[k].querySelectorAll('.fbd-box')].filter(g=>g.querySelector('text.op').textContent===t)[n]; g.dispatchEvent(new MouseEvent(ev,{bubbles:true,cancelable:true,clientX:200,clientY:300}));}", [k,title,n,ev]); pg.wait_for_timeout(250)
        pressed=lambda: pg.evaluate("(()=>{const b=document.querySelector('#atProps .at-seg button[aria-pressed=true]'); return b?b.dataset.k:null})()")
        def gate(kind):
            pg.click(f"#atProps .at-seg button[data-k={kind}]"); pg.wait_for_timeout(300)
        selbox=lambda k=0: pg.evaluate("(k)=>[...document.querySelectorAll('#atBody .net')[k].querySelectorAll('.fbd-box.sel')].map(g=>g.querySelector('text.op').textContent)", k)

        # ---- 1. une porte & à trois entrées : la choisir, la changer en >=1 puis en X
        setsrc(blk([net([c("A"),c("B"),c("C")])])); op2()
        ok(lang()=="FBD" and titles()==["&"], T+f"1a. départ : une porte & ({titles()})")
        box("&")
        sz=pg.evaluate("[...document.querySelectorAll('#atProps .at-seg button')].map(b=>{const r=b.getBoundingClientRect(); return [Math.round(r.width),Math.round(r.height),b.textContent]})")
        ok(pressed()=="and" and selbox()==["&"] and len(sz)==3, T+f"1b. toucher la porte & la choisit : trois boutons, & enfoncé ({sz})")
        ok(all(w>=44 and h>=44 for w,h,_ in sz), T+f"1c. boutons d'au moins 44 px ({[(w,h) for w,h,_ in sz]})")
        gate("or")
        ok(titles()==[">=1"] and code()==["Y := (A OR B OR C);"] and pressed()=="or" and selbox()==[">=1"], T+f"1d. & changée en >=1, entrées gardées, porte encore choisie ({titles()}, {code()})")
        gate("xor")
        ok(titles()==["X"] and code()==["Y := (A XOR B XOR C);"] and pressed()=="xor" and selbox()==["X"], T+f"1e. >=1 changée en X ({titles()}, {code()})")
        pg.click("#atUndo"); pg.wait_for_timeout(300); t1=titles(); pg.click("#atRedo"); pg.wait_for_timeout(300)
        ok(t1==[">=1"] and titles()==["X"], T+f"1f. Annuler puis Rétablir ({t1} puis {titles()})")

        # ---- 2. la porte X s'exécute comme elle est dessinée (nombre impair d'entrées à 1)
        pg.click("#atLoad"); pg.wait_for_timeout(500)
        ok("✓" in pg.inner_text("#atErrBar") or "Aucune erreur" in pg.inner_text("#atErrBar"), T+"2a. le programme avec une porte X se charge : "+pg.inner_text("#atErrBar")[:60])
        close(); pg.evaluate("document.getElementById('bRun').click()"); pg.wait_for_timeout(300); tab("watch")
        for n in ["A","B","C","Y"]:
            pg.fill("#wAdd",n); pg.click("#wAddBtn"); pg.wait_for_timeout(120)
        val=lambda n: pg.evaluate("(n)=>{for(const tr of document.querySelectorAll('#wBody tr')){const b=tr.querySelector('.wnm button'); if(b&&b.textContent===n) return tr.querySelector('.wval').textContent;} return null}", n)
        def write(n,v):
            r=pg.evaluate_handle("(n)=>{for(const tr of document.querySelectorAll('#wBody tr')){const b=tr.querySelector('.wnm button'); if(b&&b.textContent===n) return tr;} return null}", n).as_element()
            r.query_selector("input").fill(v)
            for bt in r.query_selector_all("button"):
                if bt.inner_text().strip()=="Modifier": bt.click(); break
            pg.wait_for_timeout(300)
        got=[]
        for n in ["A","B","C"]:
            write(n,"TRUE"); got.append(val("Y"))
        write("A","FALSE"); got.append(val("Y"))
        ok(got==["TRUE","FALSE","TRUE","FALSE"], T+f"2b. Y suit le OU exclusif de A, B, C : {got}")

        # ---- 3. un bloc avec une porte X ne passe pas en LAD ; après retour à &, il y passe
        op2()
        pg.locator(".at-bhead select").first.select_option("LAD"); pg.wait_for_timeout(400)
        ok(lang()=="FBD" and "porte X" in infos() and titles()==["X"], T+"3a. passage en LAD refusé avec la raison : "+info1()[:120])
        # menu du clic droit : changer directement
        box("X", ev="contextmenu")
        acts=[x.strip() for x in pg.locator("#pmenu .pm-acts button").all_text_contents()]
        ok(any("& (ET)" in a for a in acts) and any(">=1 (OU)" in a for a in acts) and not any("X (OU exclusif)" in a for a in acts), T+f"3b. clic droit sur la porte : {acts}")
        pg.locator("#pmenu .pm-acts button", has_text="& (ET)").click(); pg.wait_for_timeout(300)
        ok(titles()==["&"] and code()==["Y := A AND B AND C;"] and pressed()=="and", T+f"3c. X changée en & par le menu ({titles()}, {code()})")
        pg.locator(".at-bhead select").first.select_option("LAD"); pg.wait_for_timeout(400); l1=lang()
        pg.locator(".at-bhead select").first.select_option("FBD"); pg.wait_for_timeout(400)
        ok(l1=="LAD" and lang()=="FBD", T+"3d. sans porte X, le bloc passe en LAD et revient en LOG")
        close()

        # ---- 4. portes imbriquées : seule la porte touchée change
        setsrc(blk([net([{"k":"par","br":[[c("A")],[c("B")]]},c("C")])])); op2()
        ok(titles()==[">=1","&"], T+f"4a. départ : >=1 dans un & ({titles()})")
        box("&"); gate("xor")
        ok(titles()==[">=1","X"] and code()==["Y := ((A OR B) XOR C);"], T+f"4b. le & devient X, le >=1 reste ({titles()}, {code()})")
        box(">=1"); gate("and")
        ok(titles()==["&","X"] and code()==["Y := ((A AND B) XOR C);"] and pressed()=="and", T+f"4c. le >=1 devient &, le X reste ({titles()}, {code()})")
        # « Entrée en OU » avec une porte X choisie lui ajoute une entrée (elle reste une porte X)
        box("X"); pg.locator(".at-instr .ins", has_text="Entrée en OU").first.click(); pg.wait_for_timeout(300)
        ok(titles()==["&","X"] and code()==["Y := ((A AND B) XOR C XOR ???);"], T+f"4d. une entrée de plus sur la porte X ({code()})")
        pg.click("#atUndo"); pg.wait_for_timeout(300)
        box("X"); gate("and")
        ok(titles()==["&"] and code()==["Y := A AND B AND C;"], T+f"4e. X changée en & : une seule porte & à trois entrées ({titles()}, {code()})")
        close()

        # ---- 5. entrées inversées gardées ; refus expliqué quand un NOT serait déplacé
        setsrc(blk([net([{"k":"nc","v":"A"},c("B")]), net([c("A"),{"k":"par","br":[[c("B"),{"k":"not"}],[c("C")]]}],"Z")])); op2()
        box("&",0); gate("or")
        ok(code()[0]=="Y := (NOT A OR B);" and pg.evaluate("document.querySelectorAll('#atBody .net')[0].querySelectorAll('.neg').length")==1, T+f"5a. l'entrée inversée reste inversée ({code()[0]})")
        before=code()[1:]; t5=titles(1); box(">=1",1); gate("and")
        ok(code()[1:]==before and titles(1)==t5 and "n'a pas été changée" in info1() and "NOT" in info1(), T+"5b. changement refusé, rien n'est modifié : "+info1()[:150])
        box("&",1)
        ok("ne se change pas directement" in pg.inner_text("#atProps") and pg.locator("#atProps .at-seg").count()==0, T+"5c. porte alimentée par le courant d'avant le groupe : dit, sans boutons")
        close()

        # ---- 6. Suppr sur une porte & enlève la porte et ses entrées, pas le réseau
        setsrc(blk([net([c("A"),c("B")]), net([c("C")],"Z")])); op2()
        box("&"); pg.keyboard.press("Delete"); pg.wait_for_timeout(300)
        ok(pg.locator("#atBody .net").count()==2 and code()==["Y := TRUE;","Z := C;"], T+f"6a. Suppr : la porte part, les deux réseaux restent ({code()})")
        pg.click("#atUndo"); pg.wait_for_timeout(300)
        ok(code()==["Y := A AND B;","Z := C;"], T+"6b. Annuler la remet")
        # une instruction choisie avec la porte & devient une entrée de cette porte
        box("&"); pg.locator(".at-instr .ins", has_text="Entrée inversée").first.click(); pg.wait_for_timeout(300)
        ok(code()[0]=="Y := A AND B AND NOT ???;" and len(pg.evaluate("[...document.querySelectorAll('#atBody .net')[0].querySelectorAll('.fbd-leaf')].map(x=>1)"))==3, T+f"6c. instruction ajoutée comme troisième entrée de la porte ({code()[0]})")
        close()

        # ---- 7. SCL avec XOR : converti en LOG (porte X), refusé vers le LAD avec la raison
        setsrc("VAR\n"+DECL+"END_VAR\nY := A XOR B;\nZ := NOT (A XOR B) AND C;\n"); op2()
        pg.locator(".at-bhead select").first.select_option("LAD"); pg.wait_for_timeout(500)
        ok(lang()=="SCL" and "XOR (OU exclusif) n'existe pas en schéma à contacts" in infos(), T+"7a. SCL avec XOR : conversion en LAD refusée avec la raison")
        pg.locator(".at-bhead select").first.select_option("FBD"); pg.wait_for_timeout(500)
        ok(lang()=="FBD" and titles(0)==["X"] and titles(1)==["X","&"], T+f"7b. le même SCL se convertit en LOG avec ses portes X ({titles(0)}, {titles(1)})")
        pg.click("#atLoad"); pg.wait_for_timeout(500); close()
        # ---- 8. le programme enregistré garde ses portes X après rechargement de la page
        pg.reload(); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(600)
        s=src()
        ok('"x":1' in s and "// @learnio FBD v2" in s and "XOR" in s, T+"8a. après rechargement de la page : portes X et texte XOR toujours là")
        op2()
        ok(lang()=="FBD" and titles(0)==["X"], T+f"8b. l'atelier rouvre le bloc en LOG avec sa porte X ({titles(0)})")
        # un bloc noté LAD qui contient une porte X s'ouvre en LOG (jamais dessiné en parallèle, qui voudrait dire OU)
        close(); setsrc(blk([net([{"k":"par","x":1,"br":[[c("A")],[c("B")]]}])], "LAD")); op2()
        l8=lang(); t8=titles(); pg.click("#atLoad"); pg.wait_for_timeout(500)
        ok(l8=="FBD" and t8==["X"] and code()==["Y := (A XOR B);"] and "// @learnio FBD v2" in src(), T+f"8c. bloc « LAD » avec une porte X : ouvert en LOG ({l8}, {t8}, {code()})")
        close()
        tab("help"); h=pg.inner_text("#tab-help")
        ok("OU exclusif" in h and "porte" in h.lower() and "Changer directement" in h, T+"aide : le changement de porte et la porte X sont expliqués")
        vv=[int(x) for x in pg.inner_text("#ver")[1:].split(" ")[0].split(".")]
        ok(vv>=[0,26,0], T+"version affichée (0.26.0 ou plus) : "+pg.inner_text("#ver"))
        ok(not errs, T+f"aucune erreur JavaScript {errs[:2]}"); cx.close()
    b.close()
print("\nECHECS :",len(fails)); [print(" -",f) for f in fails]
sys.exit(1 if fails else 0)
