# 0.23.3 : dessin LOG (FBD) refait à la façon de STEP 7 / TIA Portal : fils droits, inversions visibles, noms entiers.
import json
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
nets=[
 {"t":"Un seul signal","c":"","s":[{"k":"no","v":"BP_MARCHE"}],"o":[{"k":"set","v":"MARCHE"}]},
 {"t":"ET à trois entrées","c":"","s":[{"k":"no","v":"S2"},{"k":"no","v":"V1_RENTRE"},{"k":"no","v":"MARCHE"}],"o":[{"k":"set","v":"POUSSE"}]},
 {"t":"ET avec une entrée inversée","c":"","s":[{"k":"no","v":"MARCHE"},{"k":"nc","v":"POUSSE"},{"k":"no","v":"V1_RENTRE"}],"o":[{"k":"coil","v":"M1"}]},
 {"t":"Auto-maintien, deux sorties","c":"","s":[{"k":"par","br":[[{"k":"no","v":"BP_MARCHE"}],[{"k":"no","v":"MARCHE"}]]},{"k":"nc","v":"BP_ARRET"}],"o":[{"k":"coil","v":"MARCHE"},{"k":"coil","v":"H1"}]},
 {"t":"Front montant","c":"","s":[{"k":"p","v":"S1"},{"k":"no","v":"MARCHE"}],"o":[{"k":"set","v":"POUSSE"}]},
 {"t":"Une seule entrée inversée","c":"","s":[{"k":"nc","v":"BP_ARRET"}],"o":[{"k":"coil","v":"H1"}]},
 {"t":"OU dans un ET, comparaison, NOT final","c":"","s":[{"k":"no","v":"S1"},{"k":"par","br":[[{"k":"no","v":"S2"},{"k":"nc","v":"MARCHE"}],[{"k":"cmp","op":">=","a":"COMPTE","b":"3"}]]},{"k":"not"}],"o":[{"k":"ncoil","v":"H1"},{"k":"reset","v":"POUSSE"}]},
 {"t":"Temporisation puis affectation","c":"","s":[{"k":"no","v":"MARCHE"},{"k":"nc","v":"POUSSE"}],"o":[{"k":"box","f":"TON","i":"T1","p":{"PT":"T#2S"},"q":"H1"},{"k":"coil","v":"M1"}]},
 {"t":"Noms longs","c":"","s":[{"k":"no","v":"UNE_ENTREE_TRES_LONGUE_1"},{"k":"nc","v":"UNE_AUTRE_ENTREE_LONGUE"}],"o":[{"k":"coil","v":"UNE_SORTIE_TRES_LONGUE_2"},{"k":"set","v":"POUSSE"}]},
 {"t":"Réseau vide","c":"","s":[],"o":[]},
]
src="""VAR
  MARCHE : BOOL;
  POUSSE : BOOL;
  COMPTE : INT;
  T1 : TON;
  UNE_ENTREE_TRES_LONGUE_1 : BOOL;
  UNE_AUTRE_ENTREE_LONGUE : BOOL;
  UNE_SORTIE_TRES_LONGUE_2 : BOOL;
END_VAR

ORGANIZATION_BLOCK MAIN
// @learnio FBD
BEGIN
// @reseaux NETS
END_ORGANIZATION_BLOCK
""".replace("NETS",json.dumps(nets,ensure_ascii=False,separators=(",",":")))
GEO="""(k)=>{const sv=document.querySelectorAll('#atBody .net')[k].querySelector('.net-svg'), W=+sv.getAttribute('width');
  const L=[...sv.querySelectorAll('line.w')].map(l=>[+l.getAttribute('x1'),+l.getAttribute('y1'),+l.getAttribute('x2'),+l.getAttribute('y2')]);
  const T=[...sv.querySelectorAll('text')].map(t=>{const b=t.getBBox();return [t.textContent,b.x,b.y,b.width,b.height]});
  return {W, card:sv.parentNode.clientWidth, poly:sv.querySelectorAll('polyline').length, biais:L.filter(l=>l[0]!==l[2]&&l[1]!==l[3]).length, vert:L.filter(l=>l[0]===l[2]&&l[1]!==l[3]).length,
    neg:sv.querySelectorAll('.neg').length, dots:sv.querySelectorAll('.dot').length, textes:T, hors:T.filter(t=>t[1]<0||t[1]+t[3]>W+0.5).map(t=>t[0]),
    feuilles:[...sv.querySelectorAll('.fbd-leaf .hit')].map(r=>[+r.getAttribute('width'),+r.getAttribute('height')]), sorties:[...sv.querySelectorAll('.fbd-out .hit')].map(r=>[+r.getAttribute('width'),+r.getAttribute('height')])}}"""
def touche(a,b): return not (a[1]+a[3]<=b[1] or b[1]+b[3]<=a[1] or a[2]+a[4]<=b[2] or b[2]+b[4]<=a[2])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    for W in (1280,412):
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=W<500); pg=cx.new_page(); pg.set_default_timeout(90000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
        pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        pg.evaluate("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", src)
        pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(900)
        ok(pg.locator("#atBody .net").count()==10 and pg.locator(".at-bhead select").first.input_value()=="FBD", f"{W}: dix réseaux en LOG")
        G=[pg.evaluate(GEO,k) for k in range(10)]
        ok(all(g["poly"]==0 and g["biais"]==0 for g in G), f"{W}: aucun fil en escalier ni de biais")
        ok(all(G[k]["vert"]==0 for k in (0,1,2,4,5)), f"{W}: une seule sortie : tous les fils sont horizontaux")
        ok(all(G[k]["vert"]==1 and G[k]["dots"]==1 for k in (3,6,7,8)), f"{W}: deux sorties : un seul départ vertical, avec son point")
        ok(G[5]["neg"]==1, f"{W}: une seule entrée inversée : le rond est dessiné ({G[5]['neg']})")
        ok(G[6]["neg"]==3 and any(t[0]=="/=" for t in G[6]["textes"]), f"{W}: NOT final visible sur les deux sorties, affectation inversée notée /= ({G[6]['neg']})")
        cmp=[t for t in G[6]["textes"] if t[0]=="CMP >="]; in1=[t for t in G[6]["textes"] if t[0]=="IN1"]
        ok(len(cmp)==1 and len(in1)==1 and not touche(cmp[0],in1[0]), f"{W}: le titre de la comparaison ne recouvre plus IN1")
        ok(all(not g["hors"] for g in G), f"{W}: aucun texte coupé au bord {[g['hors'] for g in G if g['hors']]}")
        T=G[8]["textes"]; ok(not any(touche(T[i],T[j]) for i in range(len(T)) for j in range(i)), f"{W}: noms longs : aucun texte sur un autre")
        ok(len(G[9]["textes"])==1, f"{W}: réseau vide : une seule phrase ({[t[0] for t in G[9]['textes']]})")
        ok(all(w>=44 and h>=44 for g in G for (w,h) in g["feuilles"]+g["sorties"]), f"{W}: entrées et sorties d'au moins 44 px au doigt")
        if W==412: ok(G[1]["W"]<=G[1]["card"], f"{W}: un ET à trois entrées tient dans l'écran ({G[1]['W']:.0f} ≤ {G[1]['card']})")
        # le NOT final se choisit et se supprime depuis son rond
        net=pg.locator("#atBody .net").nth(6); net.scroll_into_view_if_needed(); pg.wait_for_timeout(100)
        net.locator(".fbd-not:not([pointer-events])").first.click(); pg.wait_for_timeout(200)
        ok(pg.inner_text("#atProps").startswith("NOT"), f"{W}: toucher le rond choisit le NOT")
        pg.locator("#atProps button.danger").click(); pg.wait_for_timeout(300)
        ok(pg.evaluate(GEO,6)["neg"]==1, f"{W}: NOT supprimé, il reste le rond de l'entrée inversée")
        pg.click("#atUndo"); pg.wait_for_timeout(300); ok(pg.evaluate(GEO,6)["neg"]==3, f"{W}: Annuler remet le NOT")
        # une entrée et une sortie se choisissent toujours
        net.locator(".fbd-leaf").nth(1).click(); pg.wait_for_timeout(150); ok(pg.locator("#atProps input").first.input_value()=="S2", f"{W}: une entrée se choisit")
        net.locator(".fbd-out").first.click(); pg.wait_for_timeout(150); ok(pg.locator("#atProps .at-seg button[aria-pressed=true]").first.get_attribute("data-k")=="ncoil", f"{W}: une sortie se choisit")
        # le CONT n'a pas bougé
        pg.locator(".at-bhead select").first.select_option("LAD"); pg.wait_for_timeout(600)
        ok(pg.locator("#atBody .lad-el").count()>0 and pg.locator("#atBody .fbd-box").count()==0, f"{W}: le même bloc repasse en CONT")
        ok(not errs, f"{W}: aucune erreur JavaScript {errs[:2]}")
        cx.close()
        # en direct, sur le modèle Tri
        cx=b.new_context(viewport={"width":W,"height":900},has_touch=W<500); pg=cx.new_page(); pg.set_default_timeout(90000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(300)
        pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        pg.evaluate("document.querySelector('.tabs button[data-tab=lad]').click()"); pg.wait_for_timeout(200)
        pg.evaluate("document.getElementById('atOpen3').click()"); pg.wait_for_timeout(900)
        pg.locator(".at-bhead select").first.select_option("FBD"); pg.wait_for_timeout(600)
        pg.click("#atLoad"); pg.wait_for_timeout(500); pg.click("#atClose"); pg.wait_for_timeout(300)
        pg.evaluate("document.getElementById('bRun').click()"); pg.wait_for_timeout(300)
        bp=pg.locator("#deskBtns .push").first; bp.dispatch_event("pointerdown"); pg.wait_for_timeout(250); bp.dispatch_event("pointerup"); pg.wait_for_timeout(1500)
        pg.evaluate("document.querySelector('.tabs button[data-tab=lad]').click()"); pg.wait_for_timeout(400)
        ok(pg.locator(".ladnets .net-svg").count()==7 and pg.locator(".ladnets .net-svg .w.on").count()>0, f"{W}: onglet Ladder : le LOG s'affiche en direct")
        pg.evaluate("document.getElementById('atOpen2').click()"); pg.wait_for_timeout(800); pg.click("#atMon"); pg.wait_for_timeout(900)
        ok(pg.locator("#atBody .net-svg .w.on").count()>0 and pg.locator("#atBody .net-svg .lamp.on").count()>0, f"{W}: atelier : fils et voyants allumés en visualisation")
        ok(not errs, f"{W}: aucune erreur JavaScript en direct {errs[:2]}")
        cx.close()
    b.close()
print("ÉCHECS", fails)
raise SystemExit(1 if fails else 0)
