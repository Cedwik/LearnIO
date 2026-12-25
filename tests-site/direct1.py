# 0.27.0 : ce qui est choisi dans un réseau se change directement (un toucher, sans supprimer ni refaire) :
# contact, sortie, comparaison, et boîte d'une même famille (TON / TOF / TP, CTU / CTD, R_TRIG / F_TRIG, ADD ... MOD).
import json, sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
J=lambda n: json.dumps(n,ensure_ascii=False,separators=(",",":"))
DECL="  A : BOOL;\n  B : BOOL;\n  Y : BOOL;\n  Z : BOOL;\n  N1 : INT;\n  N2 : INT;\n  N3 : INT;\n  T1 : TON;\n  T9 : TON;\n  C1 : CTU;\n  FR1 : R_TRIG;\n"
def blk(nets, lang="LAD", decl=DECL):  # sans numéro de version : le schéma fait foi, le texte est refait au chargement
    return "VAR\n"+decl+"END_VAR\n\nORGANIZATION_BLOCK MAIN\n// @learnio "+lang+"\nBEGIN\n// @reseaux "+J(nets)+"\nEND_ORGANIZATION_BLOCK\n"
c=lambda v:{"k":"no","v":v}
box=lambda f,i,p,q="":{"k":"box","f":f,"i":i,"p":p,"q":q}
NETS=[
 {"t":"contact et bobine","c":"","s":[c("A")],"o":[{"k":"coil","v":"Y"}]},
 {"t":"temporisation","c":"","s":[c("A")],"o":[box("TON","T1",{"PT":"T#3S","ET":"N3"},"Z")]},
 {"t":"compteur","c":"","s":[c("B")],"o":[box("CTU","C1",{"R":"A","PV":"7","CV":"N1"})]},
 {"t":"calcul","c":"","s":[],"o":[box("ADD","",{"IN1":"N1","IN2":"N2","OUT":"N3"})]},
 {"t":"front","c":"","s":[c("B")],"o":[box("R_TRIG","FR1",{},"Y")]},
 {"t":"même instance, deux boîtes","c":"","s":[c("A")],"o":[box("TON","T9",{"PT":"T#1S"})]},
 {"t":"même instance, deux boîtes (suite)","c":"","s":[c("B")],"o":[box("TON","T9",{"PT":"T#1S"})]},
]
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        for LANG in ("LAD","FBD"):
            T=f"{W} {LANG}: "
            cx=b.new_context(viewport={"width":W,"height":900},has_touch=W<500); pg=cx.new_page(); pg.set_default_timeout(60000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
            pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
            pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
            pg.evaluate("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", blk(NETS,LANG))
            pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(900)
            src=lambda: pg.evaluate("document.getElementById('src').value")
            def code(k):  # lignes du réseau k dans le texte produit
                body=src().split("BEGIN")[-1]; parts=body.split("// Réseau ")
                seg=[p for p in parts if p.startswith(str(k+1)+" ")]
                return [l.strip() for l in seg[0].split("\n")[1:] if l.strip() and not l.strip().startswith("//") and "END_ORGANIZATION" not in l] if seg else None
            decl=lambda n: [l.strip() for l in src().split("END_VAR")[0].split("\n") if l.strip().startswith(n+" ")]
            info1=lambda: " ".join(pg.locator("#atInfoList .at-msg").first.inner_text().split())
            net=lambda k: pg.locator("#atBody .net").nth(k)
            EL=".lad-el" if LANG=="LAD" else ".fbd-leaf"; OUT=".lad-out" if LANG=="LAD" else ".fbd-out"
            def pick(k, sel, n=0, ev="click"):
                net(k).scroll_into_view_if_needed()
                pg.evaluate("([k,s,n,ev])=>{const g=document.querySelectorAll('#atBody .net')[k].querySelectorAll(s)[n]; g.dispatchEvent(new MouseEvent(ev,{bubbles:true,cancelable:true,clientX:160,clientY:300}));}", [k,sel,n,ev]); pg.wait_for_timeout(250)
            def seg(label):  # boutons du groupe « label » : [clé, enfoncé]
                return pg.evaluate("(l)=>{const g=[...document.querySelectorAll('#atProps .at-seg')].find(s=>s.getAttribute('aria-label')===l); return g?[...g.querySelectorAll('button')].map(b=>[b.dataset.k,b.getAttribute('aria-pressed')==='true']):null}", label)
            cur=lambda label: next((k for k,p in (seg(label) or []) if p), None)
            def tap(label,k):
                pg.evaluate("([l,k])=>{const g=[...document.querySelectorAll('#atProps .at-seg')].find(s=>s.getAttribute('aria-label')===l); g.querySelector('button[data-k=\"'+k+'\"]').click();}", [label,k]); pg.wait_for_timeout(300)
            val=lambda label: pg.locator(f"#atProps label:has-text('{label}') input").first.input_value()

            # ---- 1. contact : des boutons à la place de la liste
            pick(0,EL)
            ok([k for k,_ in seg("Type")]==["no","nc","p","n","cmp","not"] and cur("Type")=="no" and pg.locator("#atProps select").count()==0, T+f"1a. type du contact : six boutons, plus de liste ({seg('Type')})")
            sz=pg.evaluate("[...document.querySelectorAll('#atProps .at-seg button')].map(b=>{const r=b.getBoundingClientRect(); return [Math.round(r.width),Math.round(r.height)]})")
            wide=pg.evaluate("(()=>{const p=document.getElementById('atProps'); return p.scrollWidth<=p.clientWidth+1})()")
            ok(all(w>=44 and h>=44 for w,h in sz) and wide, T+f"1b. boutons d'au moins 44 px, barre sans débordement ({sz})")
            tap("Type","nc"); ok(code(0)==["Y := NOT A;"] and cur("Type")=="nc" and val("Opérande")=="A", T+f"1c. un toucher : contact inversé, opérande gardé ({code(0)})")
            tap("Type","p"); ok(code(0)[-1].startswith("Y := _MAIN_F") and "CLK := A" in code(0)[0] and cur("Type")=="p", T+f"1d. front montant ({code(0)})")
            tap("Type","cmp"); tap("Comparaison",">=")
            ok(code(0)==["Y := (A >= ???);"] and cur("Comparaison")==">=" and val("IN1")=="A", T+f"1e. comparaison, opérateur changé d'un toucher ({code(0)})")
            tap("Type","no"); ok(code(0)==["Y := A;"], T+f"1f. retour au contact simple ({code(0)})")
            # ---- 2. sortie
            pick(0,OUT)
            ok([k for k,_ in seg("Type")]==["coil","ncoil","set","reset"] and cur("Type")=="coil", T+"2a. type de la sortie : quatre boutons")
            tap("Type","set"); ok(code(0)==["IF A THEN Y := TRUE; END_IF;"] and cur("Type")=="set" and val("Opérande")=="Y", T+f"2b. mise à 1 ({code(0)})")
            tap("Type","ncoil"); ok(code(0)==["Y := NOT (A);"], T+f"2c. sortie inversée ({code(0)})")
            # ---- 3. temporisation : TON -> TOF -> TP, réglages et instance gardés, type de l'instance suivi
            pick(1,OUT)
            ok([k for k,_ in seg("Boîte")]==["TON","TOF","TP"] and cur("Boîte")=="TON", T+"3a. boîte TON : trois boutons TON / TOF / TP")
            tap("Boîte","TOF")
            ok(code(1)==["T1(IN := A, PT := T#3S);","Z := T1.Q;","N3 := T1.ET;"] and decl("T1")==["T1 : TOF;"] and val("PT")=="T#3S" and val("Instance")=="T1" and "T1" in info1(), T+f"3b. TOF : PT, ET, Q et instance gardés, T1 devient un TOF ({decl('T1')})")
            pg.click("#atUndo"); pg.wait_for_timeout(300); d1=decl("T1"); pg.click("#atRedo"); pg.wait_for_timeout(300)
            ok(d1==["T1 : TON;"] and decl("T1")==["T1 : TOF;"], T+f"3c. Annuler et Rétablir portent aussi sur le type de l'instance ({d1} puis {decl('T1')})")
            # ---- 4. instance partagée par deux boîtes : la boîte changée reçoit une nouvelle instance
            pick(5,OUT); tap("Boîte","TP")
            ni=val("Instance")
            ok(ni!="T9" and decl("T9")==["T9 : TON;"] and decl(ni)==[ni+" : TP;"] and code(5)==[ni+"(IN := A, PT := T#1S);"] and code(6)==["T9(IN := B, PT := T#1S);"], T+f"4. instance appelée ailleurs : nouvelle instance {ni} pour cette boîte, T9 reste un TON")
            # ---- 5. compteur : CTU -> CTD, l'opérande de R passe sur LD
            pick(2,OUT); tap("Boîte","CTD")
            ok(code(2)==["C1(CD := B, LD := A, PV := 7);","N1 := C1.CV;"] and decl("C1")==["C1 : CTD;"] and val("LD")=="A", T+f"5a. CTD : PV et CV gardés, R passe sur LD ({code(2)})")
            tap("Boîte","CTU"); ok(code(2)==["C1(CU := B, R := A, PV := 7);","N1 := C1.CV;"] and decl("C1")==["C1 : CTU;"], T+"5b. retour en CTU")
            # ---- 6. calcul : ADD -> MUL -> MOD
            pick(3,OUT); tap("Boîte","MUL"); c1=code(3); tap("Boîte","MOD")
            c2=code(3); tap("Boîte","SUB")  # (on finit sur une soustraction : N2 vaut 0, un MOD arrêterait l'automate)
            ok(c1==["N3 := N1 * N2;"] and c2==["N3 := N1 MOD N2;"] and code(3)==["N3 := N1 - N2;"] and val("IN1")=="N1", T+f"6. ADD changée en MUL, MOD puis SUB, opérandes gardés ({c1}, {c2}, {code(3)})")
            # ---- 7. front : R_TRIG -> F_TRIG
            pick(4,OUT); tap("Boîte","F_TRIG")
            ok(decl("FR1")==["FR1 : F_TRIG;"] and code(4)==["FR1(CLK := B);","Y := FR1.Q;"], T+f"7. F_TRIG : instance et sortie gardées ({decl('FR1')})")
            # ---- 8. menu du clic droit : « Changer en »
            pick(0,EL,ev="contextmenu")
            acts=[x.strip() for x in pg.locator("#pmenu .pm-acts button").all_text_contents()]
            ok(any("inversé" in a for a in acts), T+f"8a. clic droit sur un contact : {acts[:2]}")
            pg.locator("#pmenu .pm-acts button", has_text="inversé").first.click(); pg.wait_for_timeout(300)
            ok(code(0)==["Y := NOT (NOT A);"], T+f"8b. contact inversé par le menu ({code(0)})")
            pick(1,OUT,ev="contextmenu")
            acts=[x.strip() for x in pg.locator("#pmenu .pm-acts button").all_text_contents()]
            ok(any("TON" in a for a in acts) and any("TP" in a for a in acts) and not any("Changer en TOF" in a for a in acts), T+f"8c. clic droit sur la boîte TOF : {[a for a in acts if 'Changer' in a]}")
            pg.locator("#pmenu .pm-acts button", has_text="Changer en TON").click(); pg.wait_for_timeout(300)
            ok(decl("T1")==["T1 : TON;"] and cur("Boîte")=="TON", T+"8d. boîte changée en TON par le menu")
            # ---- 9. le tout se charge et tourne sans erreur
            pg.click("#atLoad"); pg.wait_for_timeout(600)
            ok("Aucune erreur" in pg.inner_text("#atErrBar"), T+"9. programme chargé sans erreur : "+pg.inner_text("#atErrBar")[:70])
            ok(not errs, T+f"aucune erreur JavaScript {errs[:2]}"); cx.close()
    b.close()
print("\nECHECS :",len(fails)); [print(" -",f) for f in fails]
sys.exit(1 if fails else 0)
