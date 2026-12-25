# 0.28.0 : programmer en moins de gestes.
#  - une liste de choix sous les champs (les variables qui conviennent), ouverte dès qu'un élément est posé ;
#  - une instruction se pose en touchant un fil (point d'insertion) ;
#  - un réseau se copie d'un toucher ;
#  - la page reste où l'on était après une pose.
import json, sys
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
J=lambda n: json.dumps(n,ensure_ascii=False,separators=(",",":"))
DECL="  A : BOOL;\n  B : BOOL;\n  C : BOOL;\n  Y : BOOL;\n  N1 : INT;\n  N2 : INT;\n  DUREE : TIME;\n  T1 : TON;\n"
def blk(nets, lang="LAD"):  # sans numéro de version : le schéma fait foi, le texte est refait au chargement
    return "VAR\n"+DECL+"END_VAR\n\nORGANIZATION_BLOCK MAIN\n// @learnio "+lang+"\nBEGIN\n// @reseaux "+J(nets)+"\nEND_ORGANIZATION_BLOCK\n"
c=lambda v:{"k":"no","v":v}
net=lambda s,o=None,t="":{"t":t,"c":"","s":s,"o":o if o is not None else [{"k":"coil","v":"Y"}]}
WIDTHS=[int(a) for a in sys.argv[1:]] or [1280,412]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in WIDTHS:
        MOB=W<500; T=f"{W}: "
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=MOB,is_mobile=MOB); pg=cx.new_page(); pg.set_default_timeout(60000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
        pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        def start(nets, lang="LAD"):
            pg.evaluate("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", blk(nets,lang))
            pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(900)
        close=lambda: (pg.evaluate("document.getElementById('atClose').click()"), pg.wait_for_timeout(250))
        src=lambda: pg.evaluate("document.getElementById('src').value")
        def code(k):
            parts=src().split("BEGIN")[-1].split("// Réseau "); seg=[p for p in parts if p.startswith(str(k+1)+" ") or p.startswith(str(k+1)+"\n")]
            return [l.strip() for l in seg[0].split("\n")[1:] if l.strip() and not l.strip().startswith("//") and "END_ORGANIZATION" not in l] if seg else None
        decl=lambda n: [l.strip() for l in src().split("END_VAR")[0].split("\n") if l.strip().startswith(n+" ")]
        info1=lambda: " ".join(pg.locator("#atInfoList .at-msg").first.inner_text().split())
        nnets=lambda: pg.locator("#atBody .net").count()
        def click(k, sel, n=0, ev="click"):
            pg.evaluate("([k,s,n,ev])=>{const g=document.querySelectorAll('#atBody .net')[k].querySelectorAll(s)[n]; g.dispatchEvent(new MouseEvent(ev,{bubbles:true,cancelable:true,clientX:160,clientY:300}));}", [k,sel,n,ev]); pg.wait_for_timeout(250)
        def ins(label):
            pg.evaluate("(l)=>{[...document.querySelectorAll('.at-instr .ins')].find(b=>b.textContent.includes(l)).click();}", label); pg.wait_for_timeout(350)
        chips=lambda: pg.evaluate("[...document.querySelectorAll('#atProps .at-pick button')].map(b=>b.dataset.v)")
        groups=lambda: pg.evaluate("[...document.querySelectorAll('#atProps .at-pick .at-pg')].map(b=>b.textContent)")
        def chip(v):
            pg.evaluate("(v)=>{const b=[...document.querySelectorAll('#atProps .at-pick button')].find(b=>b.dataset.v===v); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); b.click();}", v); pg.wait_for_timeout(350)
        active=lambda: pg.evaluate("(()=>{const a=document.activeElement; return a&&a.closest('#atProps')?(a.closest('label').querySelector('span').textContent):a.tagName})()")
        field=lambda label: pg.locator(f"#atProps label:has-text('{label}') input").first
        zones=lambda k: pg.evaluate("(k)=>[...document.querySelectorAll('#atBody .net')[k].querySelectorAll('.ins-hit')].map(r=>[r.dataset.at,+r.getAttribute('width'),+r.getAttribute('height')])", k)
        def zone(k, at):
            pg.evaluate("([k,at])=>{const r=[...document.querySelectorAll('#atBody .net')[k].querySelectorAll('.ins-hit')].find(r=>r.dataset.at===at); r.dispatchEvent(new MouseEvent('click',{bubbles:true}));}", [k,at]); pg.wait_for_timeout(250)
        marks=lambda k: pg.evaluate("(k)=>document.querySelectorAll('#atBody .net')[k].querySelectorAll('.ins-mark').length", k)

        # ================= A. la liste de choix =================
        start([net([c("A")])])
        click(0,".lad-el"); ins("Contact")
        ch=chips(); g=groups()
        ok("S1" in ch and "BP_MARCHE" in ch and "A" in ch and "H1" in ch and "T1.Q" in ch and "N1" not in ch and g[0]=="Entrées", T+f"A1. contact posé : la liste s'ouvre toute seule, entrées d'abord ({g}, {len(ch)} choix)")
        ok((active()!="Opérande") if MOB else (active()=="Opérande"), T+f"A2. le curseur {'ne va pas dans le champ au doigt (pas de clavier qui s’ouvre)' if MOB else 'va dans le champ à la souris'} : {active()}")
        sz=pg.evaluate("[...document.querySelectorAll('#atProps .at-pick button')].map(b=>{const r=b.getBoundingClientRect(); return [Math.round(r.width),Math.round(r.height)]})")
        ok(all(w>=44 and h>=44 for w,h in sz), T+f"A3. choix d'au moins 44 px ({min(w for w,h in sz)} x {min(h for w,h in sz)} au plus petit)")
        chip("S2")
        ok(code(0)==["Y := A AND S2;"] and chips()==[], T+f"A4. un toucher sur S2 : l'opérande est mis, la liste se referme ({code(0)})")
        # sortie : seulement ce qui s'écrit
        ins("Bobine"); ch=chips()
        ok("H1" in ch and "Y" in ch and "S1" not in ch and "BP_MARCHE" not in ch and groups()[0]=="Sorties", T+f"A5. bobine posée : sorties et variables, pas les entrées ({groups()})")
        chip("H1"); ok(code(0)==["_RLO := A AND S2;","Y := _RLO;","H1 := _RLO;"] or code(0)[-1]=="H1 := A AND S2;" or "H1 :=" in code(0)[-1], T+f"A6. sortie choisie dans la liste ({code(0)})")
        # comparaison : nombres, puis valeurs
        click(0,".lad-el",1); ins("CMP")
        ch=chips(); ok("N1" in ch and "N2" in ch and "S1" not in ch and pg.locator("#atProps label.pick").first.inner_text().startswith("IN1"), T+f"A7. comparaison posée : la liste propose des nombres pour IN1 ({ch[:6]})")
        chip("N1"); ch=chips()
        ok(pg.locator("#atProps label.pick").first.inner_text().startswith("IN2") and ch[:5]==["1","2","3","5","10"], T+f"A8. IN1 choisi : la liste passe toute seule à IN2, avec des valeurs ({ch[:6]})")
        chip("3"); ok("(N1 = 3)" in " ".join(code(0)) and chips()==[], T+f"A9. comparaison complète en deux touchers ({code(0)[0]})")
        # champ facultatif : la liste s'ouvre quand on y entre ; durées toutes prêtes
        start([net([c("A")],[{"k":"box","f":"TON","i":"T1","p":{"PT":"T#1S"},"q":""}])])
        click(0,".lad-out"); ok(chips()==[], T+"A10. boîte déjà réglée : pas de liste ouverte d'office")
        field("PT").focus(); pg.wait_for_timeout(200); ch=chips()
        ok(ch[:3]==["T#500MS","T#1S","T#2S"] and "DUREE" in ch, T+f"A11. entrer dans PT ouvre des durées toutes prêtes ({ch})")
        chip("T#5S"); ok(code(0)==["T1(IN := A, PT := T#5S);"], T+f"A12. durée choisie ({code(0)})")
        field("Q →").focus(); pg.wait_for_timeout(200); chip("H1"); ok(code(0)[-1]=="H1 := T1.Q;", T+f"A13. sortie de Q choisie dans la liste ({code(0)})")
        field("Instance").focus(); pg.wait_for_timeout(200); ok(chips()==["T1"], T+f"A14. Instance : seulement les instances du bon type ({chips()})")
        # taper filtre la liste, et la saisie au clavier marche comme avant
        click(0,".lad-el"); f=field("Opérande"); f.focus(); f.fill("V1"); pg.wait_for_timeout(250); ch=chips()
        ok(len(ch)>0 and all("V1" in x for x in ch), T+f"A15. taper filtre la liste ({ch})")
        f.fill("B"); f.press("Enter"); pg.wait_for_timeout(300)
        ok(code(0)[0]=="T1(IN := B, PT := T#5S);", T+f"A16. la saisie au clavier marche toujours ({code(0)[0]})")
        if not MOB:
            ins("Contact"); n0=pg.evaluate("document.querySelectorAll('#atBody .net')[0].querySelectorAll('.lad-el').length")
            pg.keyboard.press("Control+z"); pg.wait_for_timeout(300); n1=pg.evaluate("document.querySelectorAll('#atBody .net')[0].querySelectorAll('.lad-el').length")
            ok(active()=="BODY" and n0==2 and n1==1, T+f"A17. dans le champ encore vide, Ctrl+Z annule la pose ({n0} puis {n1} contacts)")
            click(0,".lad-el"); ins("Contact"); pg.keyboard.press("Delete"); pg.wait_for_timeout(300)
            ok(pg.evaluate("document.querySelectorAll('#atBody .net')[0].querySelectorAll('.lad-el').length")==1, T+"A18. dans le champ encore vide, Suppr enlève l'élément posé")
            click(0,".lad-el"); ins("Contact"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
            ok(active()=="BODY" and chips()==[], T+"A19. Échap quitte le champ et referme la liste"); pg.click("#atUndo"); pg.wait_for_timeout(300)
        close()

        # ================= B. poser en touchant un fil =================
        start([net([c("A"),c("B")]), net([c("A"),{"k":"par","br":[[c("B")],[c("C")]]}],[{"k":"coil","v":"Y"}])])
        z=zones(0)
        ok([q[0] for q in z]==["|0","|1","|2"] and all(q[1]>=24 and q[2]>=44 for q in z) and z[1][1]>=44, T+f"B1. LAD : trois fils touchables (début, entre, bout) ({z})")
        zone(0,"|0")
        ok(marks(0)==1 and "Point d'insertion" in pg.inner_text("#atProps"), T+"B2. toucher le fil pose un repère et le dit")
        ins("Contact inversé"); chip("C")
        ok(code(0)==["Y := NOT C AND A AND B;"], T+f"B3. l'instruction se place au début du réseau ({code(0)})")
        zone(0,"|2"); ins("Contact"); chip("S1")
        ok(code(0)==["Y := NOT C AND A AND S1 AND B;"], T+f"B4. entre deux contacts ({code(0)})")
        zone(0,"|4"); ins("Contact"); chip("S2")
        ok(code(0)==["Y := NOT C AND A AND S1 AND B AND S2;"], T+f"B5. au bout du réseau ({code(0)})")
        z1=[q[0] for q in zones(1)]
        ok("1,1|0" in z1 and "1,0|0" in z1, T+f"B6. début de chaque branche parallèle touchable ({z1})")
        zone(1,"1,1|0"); ins("Contact"); chip("S1")
        ok(code(1)==["Y := A AND (B OR (S1 AND C));"], T+f"B7. posé au début de la deuxième branche ({code(1)})")
        zone(1,"|1"); n0=nnets(); pg.keyboard.press("Delete"); pg.wait_for_timeout(300)
        ok(nnets()==n0 and marks(1)==0 and code(1)==["Y := A AND (B OR (S1 AND C));"], T+"B8. Suppr sur un point d'insertion ne supprime rien")
        zone(1,"|1"); ins("Branche parallèle"); pg.wait_for_timeout(200)
        ok(code(1)[0].startswith("Y := (A OR ???) AND"), T+f"B9. branche parallèle posée sur l'élément d'avant le point ({code(1)})")
        pg.click("#atUndo"); pg.wait_for_timeout(300)
        # logigramme
        pg.locator(".at-bhead select").first.select_option("FBD"); pg.wait_for_timeout(400)
        zf=[q[0] for q in zones(1)]
        ok("|2" in zf and len(zf)>=2, T+f"B10. LOG : fils touchables après une porte et avant les sorties ({zf})")
        zone(1,"|2"); ins("Entrée"); chip("S2")
        ok(code(1)==["Y := A AND (B OR (S1 AND C)) AND S2;"] and marks(1)==0, T+f"B11. LOG : posé sur le fil de sortie de la porte ({code(1)})")
        pg.locator(".at-bhead select").first.select_option("LAD"); pg.wait_for_timeout(400)
        pg.click("#atLoad"); pg.wait_for_timeout(500); close()
        pg.evaluate("document.querySelector('.tabs button[data-tab=lad]').click()"); pg.wait_for_timeout(500)
        ok(pg.locator("#ladNets .net-svg").count()>=2 and pg.locator("#ladNets .ins-hit").count()==0, T+"B12. onglet Ladder (lecture seule) : pas de fils touchables")

        # ================= C. copier un réseau =================
        start([net([c("A")],[{"k":"box","f":"TON","i":"T1","p":{"PT":"T#3S"},"q":"Y"}],"Tempo"), net([c("B")])])
        hd=pg.evaluate("(()=>{const h=document.querySelector('#atBody .net .net-h').getBoundingClientRect(); const x=[...document.querySelectorAll('#atBody .net')[0].querySelectorAll('.net-h button')].map(b=>{const r=b.getBoundingClientRect(); return Math.round(r.right-h.right)}); return x})()")
        ok(len(hd)==4 and all(d<=0 for d in hd), T+f"C1. en-tête du réseau : quatre boutons, tous dans la carte ({hd})")
        pg.evaluate("document.querySelector('#atBody .net button[data-dup=\"0\"]').click()"); pg.wait_for_timeout(400)
        ok(nnets()==3 and code(0)==["T1(IN := A, PT := T#3S);","Y := T1.Q;"] and code(1)==["T2(IN := A, PT := T#3S);","Y := T2.Q;"] and decl("T2")==["T2 : TON;"] and code(2)==["Y := B;"], T+f"C2. réseau copié juste après, avec sa propre temporisation ({code(1)})")
        ok("copié" in info1() and "cur" in (pg.locator("#atBody .net").nth(1).get_attribute("class") or "") and pg.locator("#atBody .net").nth(1).locator(".net-h input").input_value()=="Tempo", T+"C3. la copie est choisie, titre gardé : "+info1()[:70])
        pg.click("#atUndo"); pg.wait_for_timeout(300); ok(nnets()==2 and decl("T2")==[], T+"C4. Annuler retire la copie et son instance")
        click(1,".net-svg",0,"contextmenu")
        acts=[x.strip() for x in pg.locator("#pmenu .pm-acts button").all_text_contents()]
        ok(any("Dupliquer" in a for a in acts), T+f"C5. clic droit sur un réseau : {acts}")
        pg.locator("#pmenu .pm-acts button", has_text="Dupliquer").click(); pg.wait_for_timeout(300)
        ok(nnets()==3 and code(2)==["Y := B;"], T+"C6. copie par le menu")
        close()

        # ================= D. la page reste où l'on était =================
        start([net([c("A"),c("B")],None,f"R{k}") for k in range(7)])
        pg.evaluate("document.querySelectorAll('#atBody .net')[5].scrollIntoView({block:'center'})"); pg.wait_for_timeout(200)
        click(5,".lad-el"); ins("Contact")
        r=pg.evaluate("(()=>{const r=document.querySelectorAll('#atBody .net')[5].getBoundingClientRect(); return [Math.round(r.top),Math.round(r.bottom),innerHeight]})()")
        ok(r[1]>0 and r[0]<r[2], T+f"D. après une pose dans le réseau 6, il est toujours à l'écran ({r})")
        close()
        pg.evaluate("document.querySelector('.tabs button[data-tab=help]').click()"); pg.wait_for_timeout(250); h=pg.inner_text("#tab-help")
        ok("touchez un fil" in h.lower() and "liste" in h and "Dupliquer" in h, T+"aide : fil, liste de choix et copie d'un réseau expliqués")
        vv=[int(x) for x in pg.inner_text("#ver")[1:].split(" ")[0].split(".")]
        ok(vv>=[0,28,0], T+"version affichée (0.28.0 ou plus) : "+pg.inner_text("#ver"))
        ok(not errs, T+f"aucune erreur JavaScript {errs[:2]}"); cx.close()
    b.close()
print("\nECHECS :",len(fails)); [print(" -",f) for f in fails]
sys.exit(1 if fails else 0)
