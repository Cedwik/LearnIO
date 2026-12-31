# Commun aux essais au doigt : téléphone simulé (écran étroit, doigts), copie du site montée par monter.sh.
import json, math
from playwright.sync_api import sync_playwright
U="http://127.0.0.1:8771/index.html"
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
J=lambda n: json.dumps(n,ensure_ascii=False,separators=(",",":"))
c=lambda v:{"k":"no","v":v}
LAD=[{"t":"Marche","c":"","s":[{"k":"par","br":[[c("BP_MARCHE")],[c("MARCHE")]]},{"k":"nc","v":"BP_ARRET"}],"o":[{"k":"coil","v":"MARCHE"}]},
     {"t":"Tempo","c":"","s":[c("S1"),{"k":"cmp","op":">=","a":"COMPTE","b":"3"}],"o":[{"k":"box","f":"TON","i":"T1","p":{"PT":"T#2S"},"q":"H1"}]},
     {"t":"Moteur","c":"","s":[c("MARCHE")],"o":[{"k":"coil","v":"M1"}]}]
def prog(lang="LAD", nets=LAD):
    return "VAR\n  MARCHE : BOOL;\n  COMPTE : INT;\n  T1 : TON;\nEND_VAR\n\nORGANIZATION_BLOCK MAIN\n// @learnio "+lang+"\nBEGIN\n// @reseaux "+J(nets)+"\nEND_ORGANIZATION_BLOCK\n"
SCL="VAR\n  MARCHE : BOOL;\nEND_VAR\nIF BP_MARCHE THEN MARCHE := TRUE; END_IF;\nIF NOT BP_ARRET THEN MARCHE := FALSE; END_IF;\nM1 := MARCHE;\n"
class Tel:
    """Un téléphone simulé : doigts, écran de 412 x 915."""
    def __init__(self, w=412, h=915, **contexte):
        # contexte : réglages du navigateur en plus (service_workers="block" pour qu'une panne de réseau simulée soit bien vue par la page)
        self.pw=sync_playwright().start()
        self.b=self.pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
        self.cx=self.b.new_context(viewport={"width":w,"height":h},has_touch=True,is_mobile=True,**contexte)
        self.pg=self.cx.new_page(); self.pg.set_default_timeout(60000)
        self.errs=[]; self.dialogs=[]
        self.pg.on("pageerror",lambda e:self.errs.append(str(e)))
        self.pg.on("dialog",lambda d:(self.dialogs.append(d.type+" : "+d.message[:80]), d.dismiss()))
        self.pg.on("filechooser",lambda c:self.dialogs.append("choix de fichiers"))
        self.cdp=self.cx.new_cdp_session(self.pg)
    def close(self):
        self.b.close(); self.pw.stop()
    def boot(self, clear=True):
        pg=self.pg
        pg.goto(U)
        if clear:
            pg.evaluate("localStorage.clear()"); pg.goto(U)
        pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(600)
    def ev(self, js, arg=None):
        return self.pg.evaluate(js, arg) if arg is not None else self.pg.evaluate(js)
    def centre(self, sel, n=0):
        return self.pg.evaluate("([s,n])=>{const e=document.querySelectorAll(s)[n]; if(!e) return null; e.scrollIntoView({block:'center',inline:'center'}); const b=e.getBoundingClientRect(); return [b.left+b.width/2,b.top+b.height/2]}", [sel,n])
    def tap(self, sel, n=0, wait=300):
        p=self.centre(sel,n)
        if not p: raise RuntimeError("introuvable : "+sel)
        self.pg.touchscreen.tap(p[0],p[1]); self.pg.wait_for_timeout(wait)
    def tap_xy(self, x, y, wait=300):
        self.pg.touchscreen.tap(x,y); self.pg.wait_for_timeout(wait)
    # gestes : frames = liste de listes de points (un point par doigt)
    def touch(self, kind, pts):
        self.cdp.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[{"x":x,"y":y,"id":i} for i,(x,y) in enumerate(pts)]})
    def geste(self, frames, pas=30, tenir=0, fin=350):
        self.touch("touchStart",frames[0]); self.pg.wait_for_timeout(40+tenir)
        for f in frames[1:]:
            self.touch("touchMove",f); self.pg.wait_for_timeout(pas)
        self.touch("touchEnd",[]); self.pg.wait_for_timeout(fin)
    def glisser(self, p0, p1, n=8, **kw):
        self.geste([[p] for p in lin(p0,p1,n)], **kw)
    def appui_long(self, x, y, ms=900):
        self.touch("touchStart",[(x,y)]); self.pg.wait_for_timeout(ms); self.touch("touchEnd",[]); self.pg.wait_for_timeout(350)
    def src(self, text):
        self.pg.evaluate("(t)=>{const s=document.getElementById('src'); s.value=t; s.dispatchEvent(new Event('input',{bubbles:true}));}", text)
    def trois_d(self):
        pg=self.pg
        if pg.get_attribute("#v3d","aria-pressed")!="true": self.tap("#v3d")
        for _ in range(80):
            if pg.evaluate("(()=>{const h=document.getElementById('scene3d'); return !!(h&&h.learnioPos3d&&h.querySelector('canvas'))})()"): break
            pg.wait_for_timeout(200)
        pg.wait_for_timeout(700)
    def fp(self):
        return self.pg.evaluate("__FP()")
lin=lambda p0,p1,n=8:[(p0[0]+(p1[0]-p0[0])*k/n,p0[1]+(p1[1]-p0[1])*k/n) for k in range(n+1)]
def ecarts(a,b,masque=()):
    """Clés dont la valeur a changé entre deux empreintes (hors clés masquées et hors simple curseur)."""
    return [k for k in set(a)|set(b) if k not in masque and k!="~actif" and a.get(k)!=b.get(k)]
