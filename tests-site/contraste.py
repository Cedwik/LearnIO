# Contraste des textes visibles, par thème : couleur du texte contre le fond réel (premier ancêtre peint).
import sys, json
from playwright.sync_api import sync_playwright
JS = r"""
() => {
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const parse = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat([1]);
  const bgOf = (el) => { let stack = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); const c = parse(cs.backgroundColor); if (cs.backgroundImage !== 'none' && !/learnio-skip/.test(e.className)) { const g = /rgba?\([^)]+\)/g; const all = cs.backgroundImage.match(g); if (all) { stack.push(parse(all[all.length - 1])); if (stack[stack.length - 1][3] === 1) break; } } if (c && c[3] > 0) { stack.push(c); if (c[3] === 1) break; } } let b = [255, 255, 255, 1]; const root = parse(getComputedStyle(document.body).backgroundColor); if (root) b = root; for (let i = stack.length - 1; i >= 0; i--) b = over(stack[i], b); return b; };
  const out = {};
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent.trim(); if (t.length < 2) continue;
    const el = n.parentElement; if (!el || el.closest('svg,canvas,script,style,option,#help,.help')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.5) continue;
    if (!el.offsetParent && cs.position !== 'fixed') continue;
    if (el.disabled || el.closest('button:disabled')) continue;
    let fg = parse(cs.color); if (!fg) continue; const bg = bgOf(el); fg = over(fg, bg);
    const L1 = lum(fg), L2 = lum(bg), cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.5 && +cs.fontWeight >= 700);
    if (cr < (big ? 3 : 4.5)) { const k = (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + String(el.className).split(' ').join('.')) + ' < ' + (el.parentElement.id ? '#' + el.parentElement.id : String(el.parentElement.className).split(' ')[0]); if (!out[k] || out[k][0] > cr) out[k] = [Math.round(cr * 100) / 100, t.slice(0, 28), cs.color, 'rgb(' + bg.slice(0, 3).map(Math.round).join(',') + ')']; }
  }
  return out;
}
"""
themes = sys.argv[1:] or ["pupitre", "folio", "atelier"]
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    for th in themes:
        pg = b.new_page(viewport={"width": 1280, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("http://127.0.0.1:8765/index.html"); pg.wait_for_selector("#deskBtns .push"); pg.select_option("#themeSel", th); pg.wait_for_timeout(300)
        pg.select_option("#model", "securite"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        if pg.get_attribute("#bRun", "aria-pressed") != "true": pg.click("#bRun")
        bad = {}
        def scan(where):
            for k, v in pg.evaluate(JS).items(): bad.setdefault(k, v + [where])
        scan("accueil")
        for t in pg.locator(".tabs button[data-tab]").all():
            t.click(); pg.wait_for_timeout(250); scan("onglet " + (t.get_attribute("data-tab") or ""))
        pg.click("#v3d"); pg.wait_for_selector("#scene3d canvas"); pg.wait_for_timeout(2500); scan("3D")
        c = pg.evaluate("document.getElementById('scene3d').learnioPos3d(1.5,3.5,0.6)"); pg.mouse.click(c[0], c[1], button="right"); pg.wait_for_timeout(300); scan("menu pièce"); pg.keyboard.press("Escape")
        pg.click("#v2d"); pg.click("#mEdit"); pg.wait_for_timeout(600); scan("édition")
        pg.evaluate("document.getElementById('stage').scrollIntoView({block:'start'})"); c = pg.evaluate("document.getElementById('scene').learnioPos(1.5,3.5,0.6)"); pg.mouse.click(c[0], c[1]); pg.wait_for_timeout(300); scan("fiche pièce")
        pg.fill("#sceneText", "nimporte"); pg.click("#applyText"); pg.wait_for_timeout(200); scan("erreur de scène")
        pg.click("#mSim"); pg.click("#atOpen2"); pg.wait_for_timeout(600); scan("atelier SCL")
        pg.locator("#atTree .tb", has_text="Variables API").click(); pg.wait_for_timeout(300); scan("atelier variables")
        pg.locator("#atTree .tb.add").first.click(); pg.wait_for_timeout(300); scan("atelier nouveau bloc")
        # 0.37.0 : bloc de données et type de données, puis l'écran opérateur avec une alarme, et sa composition en Édition
        pg.click("#atClose"); pg.select_option("#model", "modes"); pg.click("#loadModel"); pg.click("#loadModel"); pg.wait_for_timeout(500)
        pg.click("#atOpen2"); pg.wait_for_timeout(500)
        for d in ("dbs:1", "types:0"): pg.click('#atTree [data-d="%s"]' % d); pg.wait_for_timeout(300); scan("atelier " + d)
        pg.click("#atClose"); scan("écran, commandes")
        pg.evaluate("[...document.querySelectorAll('#desk button')].find(b=>/ARU/.test((b.getAttribute('aria-label')||'')+b.parentNode.textContent)).click()"); pg.wait_for_timeout(400)
        for d in ("al", "jr"): pg.click(".hmi-tabs [data-tab=%s]" % d); pg.wait_for_timeout(300); scan("écran, " + d)
        pg.click("#mEdit"); pg.wait_for_timeout(500); scan("édition, écran opérateur")
        print("==", th, "erreurs", errs, "-", len(bad), "textes peu lisibles")
        for k, v in sorted(bad.items(), key=lambda x: x[1][0])[:40]: print("  %.2f  %-58s %-26s %s sur %s  [%s]" % (v[0], k[:58], v[1], v[2], v[3], v[4]))
        pg.close()
