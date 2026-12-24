# Pilote commun : ouvre la copie d'essai et rend la page prête.
import json, sys
from playwright.sync_api import sync_playwright
U="http://127.0.0.1:8770/index.html"  # servi par banc.sh
ARGS=["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]
class Page:
    def __enter__(self):
        self.pw=sync_playwright().start(); self.b=self.pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=ARGS)
        self.cx=self.b.new_context(viewport={"width":1280,"height":900}); self.pg=self.cx.new_page(); self.pg.set_default_timeout(600000)
        self.errs=[]; self.pg.on("pageerror",lambda e:self.errs.append(str(e)))
        self.pg.goto(U); self.pg.wait_for_selector("#deskBtns .push"); self.pg.wait_for_timeout(300)
        assert self.pg.evaluate("window.__A.ready()"), "banc absent"
        r=self.pg.evaluate("window.__A.init()"); assert not r["err"], r
        self.io=r["io"]
        return self
    def ev(self, js, arg=None): return self.pg.evaluate(js, arg)
    def __exit__(self,*a):
        self.b.close(); self.pw.stop()
