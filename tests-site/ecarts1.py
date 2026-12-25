# 0.25.0 : les quatre écarts avec TIA corrigés dans le cœur, rejoués dans la page.
import json, sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
import re
def ms(t):  # « T#2s330ms » ou « 2330 » -> millisecondes
    t=str(t or "")
    if not t.startswith("T#"): return int(t) if re.fullmatch(r"-?\d+",t) else -1
    return sum(int(n)*(1000 if u=="s" else 1) for n,u in re.findall(r"(\d+)(ms|s)",t[2:]))
P1="""VAR
  a : INT; b : INT; e : DINT; g : DINT; t : TIME; tempo : TON;
END_VAR
b := a + a;
e := a + a;
tempo(IN := BP_MARCHE, PT := T#1m30s);
H1 := tempo.Q;
"""
BLOCS="""VAR
  n0 : INT; n1 : INT; r0 : INT; r1 : INT;
  ca : "Cumul";
END_VAR

FUNCTION "Double" : Void
VAR_INPUT a : INT; END_VAR
VAR_OUTPUT r : INT; END_VAR
VAR_TEMP t : INT; vu : BOOL; END_VAR
BEGIN
  IF NOT #vu THEN #t := #t + #a; END_IF;
  #vu := TRUE;
  #r := #t * 2;
END_FUNCTION

FUNCTION_BLOCK "Cumul"
VAR_OUTPUT total : INT; END_VAR
VAR cv : INT; END_VAR
VAR_TEMP pas : INT; END_VAR
BEGIN
  #pas := #pas + 1;
  #cv := #cv + #pas;
  #total := #cv;
END_FUNCTION_BLOCK

ORGANIZATION_BLOCK "Main"
VAR_TEMP tmp : INT; END_VAR
BEGIN
  #tmp := #tmp + 5;
  n0 := #tmp;
  "Double"(a := 3, r => r0);
  "Double"(a := 4, r => r1);
  ca(total => n1);
END_ORGANIZATION_BLOCK
"""
DEUX="""VAR
  t : TON; u : TON;
END_VAR
t(IN := BP_MARCHE, PT := T#2s);
t(IN := BP_MARCHE, PT := T#2s);
u(IN := BP_MARCHE, PT := T#2s);
"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        T=f"{W}: "
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=W<500); pg=cx.new_page(); pg.set_default_timeout(60000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
        pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        tab=lambda t: (pg.evaluate("(t)=>document.querySelector('.tabs button[data-tab='+t+']').click()", t), pg.wait_for_timeout(250))
        def setsrc(t):
            pg.evaluate("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", t)
            tab("prog"); pg.click("#bLoad"); pg.wait_for_timeout(400)
            return pg.inner_text("#loadMsg")
        run=lambda: (pg.evaluate("document.getElementById('bRun').click()"), pg.wait_for_timeout(300))
        def add(n):
            pg.fill("#wAdd",n); pg.click("#wAddBtn"); pg.wait_for_timeout(150)
        row=lambda n: pg.locator("#wBody tr").filter(has=pg.locator(".wnm button", has_text=n)).first
        def val(n):
            return pg.evaluate("(n)=>{for(const tr of document.querySelectorAll('#wBody tr')){const b=tr.querySelector('.wnm button'); if(b&&b.textContent===n) return tr.querySelector('.wval').textContent;} return null}", n)
        def write(n,v):
            r=pg.evaluate_handle("(n)=>{for(const tr of document.querySelectorAll('#wBody tr')){const b=tr.querySelector('.wnm button'); if(b&&b.textContent===n) return tr;} return null}", n).as_element()
            r.query_selector("input").fill(v)
            for bt in r.query_selector_all("button"):
                if bt.inner_text().strip()=="Modifier": bt.click(); break
            pg.wait_for_timeout(350)
            return pg.inner_text("#wMsg")

        # ---- 9. un INT tient sur 16 bits, un DINT et un TIME sur 32
        m=setsrc(P1); ok("erreur" not in m.lower() and "Ligne" not in m, T+f"9a. programme avec INT, DINT, TIME et T#1m30s accepté ({m[:60]})")
        run(); tab("watch")
        for n in ["A","B","E","G","T","TEMPO.Q","TEMPO.ET"]: add(n)
        write("A","30000")
        ok(val("B")=="-5536", T+f"9b. 30000 + 30000 rangé dans un INT fait le tour : {val('B')}")
        ok(val("E")=="60000", T+f"9c. le même calcul rangé dans un DINT est entier : {val('E')}")
        m=write("A","100000"); ok("Valeur attendue" in m and val("A")=="30000", T+f"9d. 100000 refusé pour un INT, avec la raison ({m[:70]})")
        m=write("G","100000"); ok(val("G")=="100000", T+f"9e. 100000 accepté pour un DINT : {val('G')} ({m[:40]})")
        write("G","16#FFFFFFFF"); ok(val("G")=="-1", T+f"9f. 16#FFFFFFFF dans un DINT vaut -1 : {val('G')}")
        write("T","T#40s"); ok(val("T")=="40000", T+f"9g. une durée tapée pour un TIME : {val('T')} ms")
        m=write("G","abc"); ok("DINT" in m, T+f"9h. valeur refusée pour un DINT, avec la raison ({m[:70]})")
        # ---- 12. durée composée : 1 min 30 s, pas 1 ms ni 30 s
        bp=pg.locator("#deskBtns .push").first; bp.dispatch_event("pointerdown"); pg.wait_for_timeout(2500)
        et=ms(val("TEMPO.ET")); q=val("TEMPO.Q"); bp.dispatch_event("pointerup")
        ok(1200<=et<=4000 and q=="FALSE", T+f"12a. T#1m30s : après 2,5 s tenu, ET = {et} ms et Q = {q}")
        for txt,exp in [("VAR i : INT; END_VAR\nFOR i := 1 TO 3 DO H1 := TRUE; END_FOR;\n","pas de boucle"),
                        ("VAR i : INT; END_VAR\nCASE i OF 1: H1 := TRUE; END_CASE;\n","ELSIF"),
                        ("VAR t : TON; END_VAR\nt(IN := S1, PT := T#5x);\n","unité de durée inconnue"),
                        ("VAR t : TON; END_VAR\nt(IN := S1, PT := T#2h);\n","maximum 1 heure")]:
            m=setsrc(txt); ok(exp in m, T+f"12b. message clair « {exp} » : {m[:90]}")
        # ---- 10. les variables temporaires repartent de zéro
        m=setsrc(BLOCS); ok("Ligne" not in m, T+f"10a. programme à blocs accepté ({m[:60]})")
        run(); tab("watch")
        for n in ["N0","R0","R1","N1"]: add(n)
        pg.wait_for_timeout(600)
        n1a=int(val("N1")); pg.wait_for_timeout(500); n1b=int(val("N1"))
        ok(val("N0")=="5" and val("R0")=="6" and val("R1")=="8", T+f"10b. Temp du Main et du FC remises à zéro à chaque appel : N0={val('N0')} R0={val('R0')} R1={val('R1')}")
        ok(n1b>n1a>0, T+f"10c. la statique du FB, elle, garde sa valeur : {n1a} puis {n1b}")
        # ---- 11. une temporisation appelée deux fois ne va pas deux fois plus vite
        m=setsrc(DEUX); run(); tab("watch")
        for n in ["T.ET","U.ET","T.Q"]: add(n)
        bp=pg.locator("#deskBtns .push").first; bp.dispatch_event("pointerdown"); pg.wait_for_timeout(1000)
        r=pg.evaluate("(()=>{const g=(n)=>{for(const tr of document.querySelectorAll('#wBody tr')){const b=tr.querySelector('.wnm button'); if(b&&b.textContent===n) return tr.querySelector('.wval').textContent;} return null}; return [g('T.ET'),g('U.ET'),g('T.Q')]})()")
        bp.dispatch_event("pointerup")
        te,ue=ms(r[0]),ms(r[1])
        ok(300<=te<2000 and abs(te-ue)<=20 and r[2]=="FALSE", T+f"11. appelée deux fois, T avance comme U appelée une fois : T.ET={te} U.ET={ue} Q={r[2]}")
        # ---- atelier : une durée composée dans une boîte TON, lue par la conversion et gardée
        m=setsrc("VAR\n  t1 : TON;\nEND_VAR\nt1(IN := BP_MARCHE, PT := T#1m30s);\nH1 := t1.Q;\n")
        tab("lad"); pg.evaluate("document.getElementById('atOpen3').click()"); pg.wait_for_timeout(900)
        lang=pg.locator(".at-bhead select").first.input_value()
        src=pg.evaluate("document.getElementById('src').value")
        svg=" ".join(pg.locator("#atBody .net svg text").all_text_contents())
        ok(lang=="LAD" and "T#1M30S" in src.upper() and "T#1M30S" in svg.upper(), T+f"12c. atelier : T#1m30s converti en LAD, gardé dans le texte et dessiné ({lang})")
        pg.click("#atClose"); pg.wait_for_timeout(200)
        # ---- modèle Citernes : la réserve suit la consigne (le modèle comptait sur un INT de 32 bits)
        pg.select_option("#model","citerne"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(600)
        s=pg.evaluate("document.getElementById('src').value"); ok("ouverture : DINT" in s, T+"9i. modèle Citernes : ouverture est un DINT")
        tab("help"); h=pg.inner_text("#tab-help")
        ok("16 bits" in h and "T#1m30s" in h and "repart de zéro" in h and "Pas de boucle" in h, T+"aide : INT 16 bits, durées, Temp et boucles expliqués")
        vv=[int(x) for x in pg.inner_text("#ver")[1:].split(" ")[0].split(".")]
        ok(vv>=[0,25,0], T+"version affichée (0.25.0 ou plus) : "+pg.inner_text("#ver"))
        ok(not errs, T+f"aucune erreur JavaScript {errs[:2]}"); cx.close()
    b.close()
print("\nECHECS :",len(fails)); [print(" -",f) for f in fails]
sys.exit(1 if fails else 0)
