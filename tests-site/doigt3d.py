# 0.28.1 : se déplacer dans la vue 3D au doigt (gestes simulés par le protocole du navigateur).
#  - un doigt glissé déplace la vue ; deux doigts glissés ou pivotant la font tourner ; pincer zoome ;
#  - en Édition : pareil avec « Sélection » et « Déplacer la vue » ; avec un outil de pose, un doigt reste à l'outil ;
#  - à la souris : gauche tourne, droit déplace (hors Édition) ; avec « Déplacer la vue », le clic gauche déplace.
import sys, math
from playwright.sync_api import sync_playwright
fails=[]
def ok(c,m):
    print(("ok " if c else "KO ")+m, flush=True)
    if not c: fails.append(m)
U="http://127.0.0.1:8765/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
STATE="(()=>{const h=document.getElementById('scene3d'); if(!h||!h.learnioPos3d) return null; return [h.learnioPos3d(2,2,0),h.learnioPos3d(6,2,0)]})()"
def diff(a,b):  # déplacement (px), échelle, rotation (degrés) de l'image du sol
    mid=lambda s:((s[0][0]+s[1][0])/2,(s[0][1]+s[1][1])/2)
    d=lambda s:math.hypot(s[1][0]-s[0][0],s[1][1]-s[0][1])
    ang=lambda s:math.degrees(math.atan2(s[1][1]-s[0][1],s[1][0]-s[0][0]))
    ma,mb=mid(a),mid(b); r=ang(b)-ang(a); r=(r+180)%360-180
    return math.hypot(mb[0]-ma[0],mb[1]-ma[1]), d(b)/d(a), r
def calme(pg):  # attend que la vue ne bouge plus (elle glisse encore un instant après un geste) et rend son état
    a=pg.evaluate(STATE)
    for _ in range(40):
        pg.wait_for_timeout(120); c=pg.evaluate(STATE)
        if c==a: return c
        a=c
    return a
lin=lambda p0,p1,n=8:[(p0[0]+(p1[0]-p0[0])*k/n,p0[1]+(p1[1]-p0[1])*k/n) for k in range(n+1)]
def open3d(pg):
    if pg.get_attribute("#v3d","aria-pressed")!="true": pg.evaluate("document.getElementById('v3d').click()")
    for _ in range(60):
        if pg.evaluate(STATE): break
        pg.wait_for_timeout(200)
    pg.wait_for_timeout(600)
    pg.evaluate("document.getElementById('scene3d').scrollIntoView({block:'center'})"); pg.wait_for_timeout(300)
    r=pg.evaluate("(()=>{const r=document.querySelector('#scene3d canvas').getBoundingClientRect(); return [r.left,r.top,r.width,r.height]})()")
    return r[0]+r[2]/2, r[1]+r[3]/2
def tool(pg,t):
    pg.evaluate("(t)=>document.querySelector('#tools button[data-tool=\"'+t+'\"]').click()", t); pg.wait_for_timeout(350)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
    # ================= au doigt (téléphone) =================
    cx=b.new_context(viewport={"width":412,"height":900},has_touch=True,is_mobile=True); pg=cx.new_page(); pg.set_default_timeout(60000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    cdp=cx.new_cdp_session(pg)
    pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(500)
    pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
    def touch(kind, pts): cdp.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[{"x":x,"y":y,"id":i} for i,(x,y) in enumerate(pts)]})
    def gesture(frames):
        s0=calme(pg); y0=pg.evaluate("scrollY")
        touch("touchStart",frames[0]); pg.wait_for_timeout(40)
        for f in frames[1:]: touch("touchMove",f); pg.wait_for_timeout(30)
        touch("touchEnd",[]); s1=calme(pg); r=diff(s0,s1)+(pg.evaluate("scrollY")-y0,)
        pg.evaluate("document.getElementById('vReset').click()"); calme(pg)
        return r
    def gestes(cxm,cym):
        return {
          "un": gesture([[p] for p in lin((cxm-40,cym+60),(cxm+40,cym+60))]),
          "deux": gesture([[a,c] for a,c in zip(lin((cxm-40,cym),(cxm-40,cym+60)),lin((cxm+40,cym),(cxm+40,cym+60)))]),
          "pince": gesture([[a,c] for a,c in zip(lin((cxm-30,cym),(cxm-90,cym)),lin((cxm+30,cym),(cxm+90,cym)))]),
          "pivot": gesture([[(cxm+60*math.cos(t),cym+60*math.sin(t)),(cxm-60*math.cos(t),cym-60*math.sin(t))] for t in [k*0.08 for k in range(9)]]),
        }
    f=lambda r: f"déplacement {r[0]:.0f} px, échelle x{r[1]:.2f}, rotation {r[2]:+.1f}°"
    m=open3d(pg); g=gestes(*m)
    ok("un doigt pour déplacer" in pg.inner_text("#viewHint"), "doigt, vue : l'indication sous la vue dit « un doigt pour déplacer »")
    ok(g["un"][0]>30 and abs(g["un"][2])<3 and abs(g["un"][1]-1)<0.15 and g["un"][3]==0, "doigt, vue : un doigt glissé déplace la vue, sans la tourner ni faire défiler la page ("+f(g["un"])+")")
    ok(abs(g["deux"][2])>5, "doigt, vue : deux doigts glissés ensemble font tourner la vue ("+f(g["deux"])+")")
    ok(g["pince"][1]>1.5, "doigt, vue : pincer zoome ("+f(g["pince"])+")")
    ok(g["pivot"][2]>15, "doigt, vue : deux doigts qui pivotent font tourner la vue dans leur sens ("+f(g["pivot"])+")")
    pg.evaluate("document.getElementById('mEdit').click()"); pg.wait_for_timeout(500); m=open3d(pg)
    tool(pg,"sel"); g=gestes(*m)
    ok("déplace la vue" in pg.inner_text("#viewHint"), "doigt, Édition : l'indication le dit aussi")
    ok(g["un"][0]>30 and abs(g["un"][2])<3 and g["un"][3]==0, "doigt, Édition, « Sélection » : un doigt glissé déplace la vue ("+f(g["un"])+")")
    ok(abs(g["deux"][2])>5 and g["pince"][1]>1.5 and g["pivot"][2]>15, "doigt, Édition : deux doigts tournent, pincer zoome ("+f(g["deux"])+" ; "+f(g["pince"])+")")
    tool(pg,"move"); g1=gesture([[p] for p in lin((m[0]-40,m[1]+60),(m[0]+40,m[1]+60))])
    ok(g1[0]>30 and abs(g1[2])<3, "doigt, Édition, « Déplacer la vue » : l'outil déplace enfin la vue 3D ("+f(g1)+")")
    tool(pg,"conv"); n0=pg.evaluate("document.querySelectorAll('#partsList li, #parts li').length"); g2=gesture([[p] for p in lin((m[0]-40,m[1]+60),(m[0]+40,m[1]+60))])
    ok(g2[0]<2 and abs(g2[2])<0.5 and abs(g2[1]-1)<0.01, "doigt, Édition, outil « Convoyeur » : un doigt reste à l'outil, la vue ne bouge pas ("+f(g2)+")")
    g3=gesture([[a,c] for a,c in zip(lin((m[0]-40,m[1]),(m[0]-40,m[1]+60)),lin((m[0]+40,m[1]),(m[0]+40,m[1]+60)))])
    ok(abs(g3[2])>5, "doigt, Édition, outil de pose : deux doigts font toujours tourner la vue ("+f(g3)+")")
    ok(not errs, f"doigt : aucune erreur JavaScript {errs[:2]}"); cx.close()
    # ================= à la souris (ordinateur) =================
    cx=b.new_context(viewport={"width":1280,"height":900}); pg=cx.new_page(); pg.set_default_timeout(60000); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.goto(U); pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(500)
    pg.select_option("#model","tri"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
    def drag(mx,my,button):
        s0=calme(pg); pg.mouse.move(mx-60,my+70); pg.mouse.down(button=button)
        for k in range(1,9): pg.mouse.move(mx-60+k*15,my+70); pg.wait_for_timeout(25)
        pg.mouse.up(button=button); s1=calme(pg); r=diff(s0,s1)
        pg.evaluate("document.getElementById('vReset').click()"); calme(pg); return r
    m=open3d(pg)
    r=drag(m[0],m[1],"left"); ok(abs(r[2])>5, "souris, vue : le clic gauche glissé fait toujours tourner la vue ("+f(r)+")")
    r=drag(m[0],m[1],"right"); ok(r[0]>30 and abs(r[2])<3, "souris, vue : le clic droit glissé déplace la vue ("+f(r)+")")
    pg.evaluate("document.getElementById('mEdit').click()"); pg.wait_for_timeout(500); m=open3d(pg)
    tool(pg,"move"); r=drag(m[0],m[1],"left"); ok(r[0]>30 and abs(r[2])<3, "souris, Édition, « Déplacer la vue » : le clic gauche glissé déplace la vue ("+f(r)+")")
    r=drag(m[0],m[1],"right"); ok(abs(r[2])>5, "souris, Édition : le clic droit glissé fait tourner la vue ("+f(r)+")")
    tool(pg,"conv"); r=drag(m[0],m[1],"left"); pg.keyboard.press("Control+z"); ok(r[0]<2 and abs(r[2])<0.5, "souris, Édition, outil « Convoyeur » : le clic gauche reste à l'outil ("+f(r)+")")
    vv=[int(x) for x in pg.inner_text("#ver")[1:].split(" ")[0].split(".")]
    ok(vv>=[0,28,1], "version affichée (0.28.1 ou plus) : "+pg.inner_text("#ver"))
    ok(not errs, f"souris : aucune erreur JavaScript {errs[:2]}"); cx.close()
    b.close()
print("\nECHECS :",len(fails)); [print(" -",f) for f in fails]
sys.exit(1 if fails else 0)
