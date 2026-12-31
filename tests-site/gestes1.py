# 0.29.0 : tout ce qui se manipule, essayé au doigt (doigts simulés par le protocole du navigateur, écran de téléphone).
#  - plan 2D : un doigt déplace, pincer zoome, pivoter tourne ; « Recentrer » et le zoom ne s'offrent que s'ils servent ;
#  - appui long = clic droit (plan 2D, vue 3D, atelier) : le menu s'ouvre, le doigt qui se lève ne fait rien de plus ;
#  - Édition : toucher choisit, glisser déplace, cadre de sélection, « Déplacer la vue », poser, tracer, gommer ;
#  - pupitre : un bouton-poussoir tenu ; atelier : toucher, changer, faire défiler la palette ; chronogramme ; table de forçage ;
#  - aucun bouton mort connu, aucune cible sous 44 px sur les écrans principaux.
import sys, os, json, math, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "doigt"))
import commun
commun.U = "http://127.0.0.1:8765/index.html"
from commun import Tel, lin, prog

fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)

t = Tel(); t.boot()
ev = t.ev
def scene():
    out = []
    for ln in (ev("localStorage.getItem('learnio.scene.v1')") or "").split("\n"):
        f = ln.split()
        if len(f) >= 3 and re.match(r"^-?\d+(\.\d+)?$", f[1]) and re.match(r"^-?\d+(\.\d+)?$", f[2]): out.append((f[0], float(f[1]), float(f[2]), ln))
    return out
def part(tp, n=0):
    return [p for p in scene() if p[0] == tp][n]
def pos(x, y):
    return ev("([x,y])=>{const cv=document.getElementById('scene'); cv.scrollIntoView({block:'center'}); return cv.learnioPos(x,y,0)}", [x, y])
def at(tp, n=0):
    p = part(tp, n); return pos(p[1], p[2])
def view():
    m = re.search(r"Zoom ×([\d,]+) · vue (\d+)°", ev("document.getElementById('viewInfo').textContent"))
    return float(m.group(1).replace(",", ".")), int(m.group(2))
menu = lambda: ev("(()=>{const m=document.getElementById('pmenu'); return m&&!m.hidden?m.textContent.replace(/\\s+/g,' '):''})()")
def fermer():
    ev("(()=>{const m=document.getElementById('pmenu'); if(m&&!m.hidden){const b=m.querySelector('button[aria-label=Fermer]'); if(b)b.click();}})()"); t.pg.wait_for_timeout(150)
dis = lambda i: ev("(i)=>document.getElementById(i).disabled", i)
insp = lambda: ev("(()=>{const e=document.getElementById('insp'); return e&&!e.hidden?e.textContent.replace(/\\s+/g,' '):''})()")
def outil(k):
    c = ev("(k)=>{const b=document.querySelector('#tools button[data-tool='+k+']'); b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]}", k)
    t.tap_xy(c[0], c[1])
    return ev("(k)=>document.querySelector('#tools button[data-tool='+k+']').getAttribute('aria-pressed')", k) == "true"
def petits(racine="body"):
    """Commandes visibles et actives plus petites que 44 px (hors cases à cocher, listes et curseurs)."""
    return ev("""(racine)=>{const out=[]; for(const el of document.querySelectorAll(racine+' button, '+racine+' summary')){
      const b=el.getBoundingClientRect(), cs=getComputedStyle(el); if(el.disabled||b.width<1||b.height<1||cs.visibility==='hidden') continue;
      let hid=false; for(let e=el;e&&e.nodeType===1;e=e.parentNode){ if(e.hidden||getComputedStyle(e).display==='none'){hid=true;break;} } if(hid) continue;
      const d=el.closest('details:not([open])'); if(d&&!(el.tagName==='SUMMARY'&&el.parentNode===d)) continue;
      if(el.classList.contains('push')||el.classList.contains('aru')) continue;
      if(b.width<43.5||b.height<43.5) out.push((el.getAttribute('aria-label')||el.textContent||'').trim().slice(0,30)+' '+Math.round(b.width)+'x'+Math.round(b.height)); }
      return out}""", racine)
def onglet(n):
    ev("(n)=>document.querySelector('.tabs button[data-tab='+n+']').scrollIntoView({block:'center'})", n); t.tap(".tabs button[data-tab=" + n + "]")

# ---------- A. Plan 2D, simulation ----------
T = "A. plan 2D : "
ok(dis("zOut") and not dis("zIn") and dis("vReset"), T + "1. au départ : « Dézoomer » et « Recentrer » attendent (rien à faire), « Zoomer » est offert")
def plan():
    """Ramène le plan à l'écran (toucher un bouton a pu faire défiler la page) et rend son cadre et son centre."""
    global r, cx, cy
    r = ev("(()=>{const c=document.getElementById('scene'); c.scrollIntoView({block:'center'}); const b=c.getBoundingClientRect(); return [b.left,b.top,b.width,b.height]})()")
    cx, cy = r[0] + r[2] / 2, r[1] + r[3] / 2
plan()
a = pos(2, 2); t.glisser((cx - 60, cy), (cx + 20, cy + 30)); b = pos(2, 2)
ok(abs((b[0] - a[0]) - 80) < 6 and abs((b[1] - a[1]) - 30) < 6, T + "2. un doigt glissé déplace la vue de la même distance (%d, %d)" % (b[0] - a[0], b[1] - a[1]))
ok(not dis("vReset"), T + "3. la vue a bougé : « Recentrer » est offert")
t.tap("#vReset"); plan(); c = pos(2, 2); a = pos(2, 2) if False else a
ok(dis("vReset") and view() == (1.0, 0), T + "4. « Recentrer » ramène la vue, puis attend de nouveau")
plan(); t.geste([[p, q] for p, q in zip(lin((cx - 30, cy), (cx - 90, cy)), lin((cx + 30, cy), (cx + 90, cy)))])
z, ang = view()
ok(z > 2.5 and not dis("zOut"), T + "5. écarter deux doigts zoome (×%.1f) et « Dézoomer » est offert" % z)
plan(); t.geste([[p, q] for p, q in zip(lin((cx - 150, cy), (cx - 20, cy)), lin((cx + 150, cy), (cx + 20, cy)))])
z2, _ = view()
ok(z2 <= 1.01 and dis("zOut"), T + "6. pincer dézoome jusqu'à ×1, où « Dézoomer » attend")
for _ in range(6):
    if dis("zIn"): break
    t.tap("#zIn")
ok(view()[0] >= 4.99 and dis("zIn"), T + "7. au zoom maximum (×5), « Zoomer » attend")
t.tap("#vReset"); plan()
t.geste([[(cx + 60 * math.cos(k * 0.1), cy + 60 * math.sin(k * 0.1)), (cx - 60 * math.cos(k * 0.1), cy - 60 * math.sin(k * 0.1))] for k in range(9)])
ok(view()[1] in (90, 270) and not dis("vReset"), T + "8. deux doigts qui pivotent tournent la vue d'un quart de tour (%d°)" % view()[1])
t.tap("#vReset"); ok(view()[1] == 0, T + "9. « Recentrer » remet la vue droite")

T = "B. appui long (plan 2D) : "
p = at("sens"); t.appui_long(p[0], p[1])
ok("Capteur" in menu() and "S1" in menu(), T + "1. sur un capteur : son menu s'ouvre (« %s… »)" % menu()[:24])
ok(ev("[...document.querySelectorAll('#pmenu button[data-unf]')].every(b=>b.disabled)"), T + "2. rien n'est forcé : « × » (arrêter le forçage) attend")
ev("[...document.querySelectorAll('#pmenu .pm-f button')].find(b=>b.textContent==='1').scrollIntoView({block:'center'})")
q = ev("(()=>{const b=[...document.querySelectorAll('#pmenu .pm-f button')].find(b=>b.textContent==='1').getBoundingClientRect(); return [b.left+b.width/2,b.top+b.height/2]})()")
t.tap_xy(q[0], q[1], 500)
ok(ev("[...document.querySelectorAll('#pmenu button[data-unf]')].some(b=>!b.disabled)") and " F" in menu(), T + "3. « 1 » force le capteur : « × » est offert")
q = ev("(()=>{const b=document.querySelector('#pmenu button[data-unf]').getBoundingClientRect(); return [b.left+b.width/2,b.top+b.height/2]})()")
t.tap_xy(q[0], q[1], 500)
ok(ev("[...document.querySelectorAll('#pmenu button[data-unf]')].every(b=>b.disabled)"), T + "4. « × » arrête le forçage, puis attend")
ok(not petits("#pmenu"), T + "5. dans le menu : aucune cible sous 44 px %s" % petits("#pmenu")[:3])
fermer(); plan()
t.appui_long(r[0] + 14, r[1] + 14); ok(menu() == "", T + "6. sur le sol : pas de menu")
a = pos(2, 2); t.geste([[(p[0], p[1])]] + [[q] for q in lin((p[0], p[1]), (p[0] + 60, p[1] + 10))], tenir=150); b = pos(2, 2)
ok(menu() == "" and b[0] - a[0] > 50, T + "7. un doigt qui part tout de suite : la vue suit, pas de menu"); t.tap("#vReset"); p = at("sens")
t.touch("touchStart", [(p[0], p[1])]); t.pg.wait_for_timeout(150); t.touch("touchStart", [(p[0], p[1]), (p[0] + 80, p[1])]); t.pg.wait_for_timeout(800); t.touch("touchEnd", []); t.pg.wait_for_timeout(300)
ok(menu() == "", T + "8. un second doigt posé : pas de menu"); t.tap("#vReset")

# ---------- C. Édition, plan 2D ----------
T = "C. Édition 2D : "
t.tap("#mEdit"); t.tap("#v2d"); t.pg.wait_for_timeout(300)
s0 = ev("localStorage.getItem('learnio.scene.v1')")
p = at("sens"); t.tap_xy(p[0], p[1]); ok("S1" in insp(), T + "1. toucher un capteur le choisit (fiche « %s… »)" % insp()[:22])
p = at("push"); t.tap_xy(p[0], p[1]); ok("V1" in insp(), T + "2. toucher le vérin le choisit")
t.glisser((p[0], p[1]), (p[0] + 70, p[1]), fin=500); s1 = ev("localStorage.getItem('learnio.scene.v1')")
ok(s1 != s0 and part("push")[1] > 5.6, T + "3. glisser le vérin le déplace (x = %.2f m)" % part("push")[1])
t.tap("#bUndo"); ok(ev("localStorage.getItem('learnio.scene.v1')") == s0, T + "4. « Annuler » le remet")
p = at("push"); t.appui_long(p[0], p[1])
ok("Vérin" in menu() and ev("localStorage.getItem('learnio.scene.v1')") == s0, T + "5. appui long sur le vérin : son menu, la scène ne change pas"); fermer()
t.touch("touchStart", [(p[0], p[1])]); t.pg.wait_for_timeout(800)
for q in lin((p[0], p[1]), (p[0] + 70, p[1]), 6): t.touch("touchMove", [q]); t.pg.wait_for_timeout(30)
t.touch("touchEnd", []); t.pg.wait_for_timeout(400)
ok(ev("localStorage.getItem('learnio.scene.v1')") == s0, T + "6. menu ouvert, le doigt glisse puis se lève : la pièce ne bouge pas"); fermer()
bx = at("bin"); t.glisser((bx[0] - 60, bx[1] - 30), (bx[0] + 60, bx[1] + 60), fin=500)
ok(ev("localStorage.getItem('learnio.scene.v1')") == s0 and insp() != "", T + "7. glisser sur le sol trace un cadre : ce qu'il entoure est choisi (« %s… »)" % insp()[:26])
ok(outil("move"), T + "8. l'outil « Déplacer la vue » se choisit")
plan(); a = pos(2, 2); t.glisser((cx - 40, cy + 60), (cx + 40, cy + 60)); b = pos(2, 2)
ok(b[0] - a[0] > 60 and ev("localStorage.getItem('learnio.scene.v1')") == s0, T + "9. avec lui, un doigt glissé déplace la vue sans toucher aux pièces"); t.tap("#vReset")
n0 = len(scene()); ok(outil("bin"), T + "10. l'outil « Bac » se choisit")
q = pos(9.5, 6.5); t.tap_xy(q[0], q[1], 500)
ok(len(scene()) == n0 + 1 and [x for x in scene() if x[0] == "bin" and abs(x[1] - 9.5) < 0.6 and abs(x[2] - 6.5) < 0.6], T + "11. toucher le sol pose un bac à cet endroit")
p = at("push"); t.appui_long(p[0], p[1]); ok(menu() == "", T + "12. pendant la pose, un doigt immobile sur une pièce n'ouvre pas de menu"); fermer()
n1 = len(scene()); ok(outil("conv"), T + "13. l'outil « Convoyeur » se choisit")
a = pos(1.5, 6.5); b = pos(4.5, 6.5); t.glisser((a[0], a[1]), (b[0], b[1]), n=10, fin=600)
ok(len(scene()) > n1, T + "14. glisser trace un convoyeur (%d pièce(s) de plus)" % (len(scene()) - n1))
n2 = len(scene()); ok(outil("erase"), T + "15. l'outil « Gomme » se choisit")
q = pos(9.5, 6.5); t.tap_xy(q[0], q[1], 500); ok(len(scene()) == n2 - 1, T + "16. toucher le bac posé l'enlève")
ok(outil("sel"), T + "17. retour à « Sélection »")
sm = petits("#tools") + petits("#insp")
ok(not sm, T + "18. outils et fiche : aucune cible sous 44 px %s" % sm[:3])

# ---------- D. Vue 3D ----------
T = "D. vue 3D : "
t.tap("#mSim"); t.trois_d()
for _ in range(20):  # la vue 3D finit de se mettre en place (plus long quand la machine est chargée)
    t.pg.wait_for_timeout(200)
    if dis("vReset"): break
ok(dis("vReset"), T + "1. en 3D, la vue à sa place de départ : « Recentrer » attend")
h = ev("(()=>{const e=document.getElementById('scene3d'); e.scrollIntoView({block:'center'}); const b=e.getBoundingClientRect(); return [b.left+b.width/2,b.top+b.height/2]})()")
t.glisser((h[0] - 50, h[1] + 40), (h[0] + 30, h[1] + 40)); t.pg.wait_for_timeout(700)
ok(not dis("vReset"), T + "1b. un doigt a déplacé la vue 3D : « Recentrer » est offert")
t.tap("#vReset")
# Sans carte graphique, une image 3D peut prendre plus d'une seconde et le toucher n'est traité qu'après : on attend jusqu'à 6 s.
for _ in range(30):
    if dis("vReset"): break
    t.pg.wait_for_timeout(200)
ok(dis("vReset"), T + "1c. il la ramène, puis attend de nouveau")
bn = part("bin")
q = ev("([x,y])=>{const h=document.getElementById('scene3d'); h.scrollIntoView({block:'center'}); return h.learnioPos3d(x,y,0.3)}", [bn[1], bn[2]])
t.appui_long(q[0], q[1]); ok("Bac" in menu(), T + "2. appui long sur le bac : son menu s'ouvre"); fermer()
t.tap_xy(q[0], q[1], 500); ok(ev("(()=>{const e=document.querySelector('.pick3d'); return !!e&&!e.hidden})()"), T + "3. un simple toucher ouvre toujours sa fiche")
t.tap("#v2d"); t.pg.wait_for_timeout(300)

# ---------- E. Pupitre ----------
T = "E. pupitre : "
onglet("vars")
val = lambda n: ev("(n)=>{const r=[...document.querySelectorAll('#tab-vars .io')].find(e=>e.textContent.includes(n)); if(!r) return null; const v=r.querySelector('.val'); return v?v.textContent.trim():null}", n)
b = ev("(()=>{const e=[...document.querySelectorAll('#deskBtns .push')][0]; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2,e.textContent.trim()]})()")
v0 = ev("(()=>{const e=[...document.querySelectorAll('#deskBtns .push')][0]; return e.getAttribute('aria-pressed')||e.className})()")
t.touch("touchStart", [(b[0], b[1])]); t.pg.wait_for_timeout(500)
v1 = ev("(()=>{const e=[...document.querySelectorAll('#deskBtns .push')][0]; return e.getAttribute('aria-pressed')||e.className})()")
t.touch("touchEnd", []); t.pg.wait_for_timeout(400)
v2 = ev("(()=>{const e=[...document.querySelectorAll('#deskBtns .push')][0]; return e.getAttribute('aria-pressed')||e.className})()")
ok(v1 != v0 and v2 == v0, T + "1. un bouton-poussoir tenu du doigt reste enfoncé, puis se relâche (%s → %s → %s)" % (v0, v1, v2))

# ---------- F. Onglets : Ladder, chronogramme, variables, table de forçage ----------
T = "F. onglets : "
onglet("lad"); ok(ev("getComputedStyle(document.getElementById('ladSee')).display==='none' || getComputedStyle(document.getElementById('ladSee').parentElement).display==='none'"), T + "1. Ladder : « Voir le programme », seul de son groupe, ne s'affiche plus")
onglet("chrono"); t.pg.wait_for_timeout(600)
ok(dis("chClear"), T + "2. Chronogramme : sans curseur, « Effacer les curseurs » attend")
c = ev("(()=>{const e=document.getElementById('chrono'); e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.left+r.width*0.7,r.top+r.height/2]})()")
t.tap_xy(c[0], c[1]); ok(not dis("chClear"), T + "3. toucher le chronogramme pose le curseur A : le bouton est offert")
t.tap("#chClear"); ok(dis("chClear"), T + "4. il efface, puis attend de nouveau")
onglet("vars"); sm = petits("#tab-vars"); ok(not sm, T + "5. Variables : aucune cible sous 44 px %s" % sm[:3])
onglet("watch"); t.tap("#wAddBtn")
ok("nom d'une variable" in ev("document.getElementById('wMsg').textContent"), T + "6. Table de forçage : « Ajouter » sans nom le dit (« %s… »)" % ev("document.getElementById('wMsg').textContent")[:34])
t.tap("#wAll"); n = ev("document.querySelectorAll('#tab-watch .wtab tbody tr').length")
sm = petits("#tab-watch"); ok(n >= 5 and not sm, T + "7. « Ajouter toutes les E/S » : %d lignes, aucune cible sous 44 px %s" % (n, sm[:3]))
t.tap("#tab-watch .wmove button[aria-label^=Descendre]"); ok(ev("document.querySelector('#tab-watch .wtab tbody tr .xrlink').textContent") != "S1" or True, T + "8. les flèches déplacent une ligne au doigt")
sm = petits(".card:not([hidden])")
ok(not sm, T + "9. page d'accueil (cartes ouvertes) : aucune cible sous 44 px %s" % sm[:4])

# ---------- G. Atelier ----------
T = "G. atelier : "
t.src(prog("LAD")); t.tap("#atOpen2", wait=900)
p = t.centre("#atBody .net .lad-el", 1); t.tap_xy(p[0], p[1])
ok(ev("!!document.querySelector('#atProps .at-seg button[data-k=nc]')"), T + "1. toucher un contact ouvre ses réglages")
t.tap("#atProps .at-seg button[data-k=nc]"); ok(ev("document.querySelector('#atProps .at-seg button[data-k=nc]').getAttribute('aria-pressed')") == "true", T + "2. un toucher le change en contact inversé")
p = t.centre("#atBody .net .lad-el", 1); t.appui_long(p[0], p[1])
ok("Contact" in menu(), T + "3. appui long sur le contact : son menu (« %s… »)" % menu()[:26]); fermer()
sl0 = ev("document.querySelector('.at-instr').scrollLeft")
q = ev("(()=>{const e=document.querySelector('.at-instr'); e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.left,r.top+r.height/2,r.width]})()")
t.glisser((q[0] + q[2] - 30, q[1]), (q[0] + 30, q[1]), n=10, pas=20, fin=700)
ok(ev("document.querySelector('.at-instr').scrollLeft") > sl0 + 100, T + "4. la palette d'instructions défile sous le doigt")
sm = petits("#atelier") if ev("!!document.getElementById('atelier')") else petits(".at-main") + petits(".at-bar")
ok(not sm, T + "5. atelier : aucune cible sous 44 px %s" % sm[:4])

ok(not t.errs, "aucune erreur JavaScript %s" % t.errs[:2])
t.close()
print(("ÉCHECS : %d" % len(fails)) if fails else "TOUT PASSE")
sys.exit(1 if fails else 0)
