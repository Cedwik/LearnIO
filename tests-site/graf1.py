# 0.29.0 : le GRAFCET aussi simple que l'atelier, essayé au doigt (téléphone simulé) puis à la souris et au clavier.
#  - « + Étape » relie la nouvelle étape ; une condition se compose en touchant des choix, sans clavier ;
#  - un mot de la condition se change en le touchant (AND ↔ OR, NOT, remplacer, enlever) ; un délai se choisit d'un toucher ;
#  - « + étape ici » glisse une étape dans une transition ; supprimer une étape garde la chaîne ; tout s'annule ;
#  - « vers » change d'un toucher ; le dessin se touche ; « Appliquer » d'un toucher quand il n'y a rien à perdre ;
#  - au clavier (bureau) : la saisie et les choix se combinent, rien n'est perdu.
import sys, os, json, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "doigt"))
import commun
commun.U = "http://127.0.0.1:8765/index.html"
from commun import Tel, ARGS
from playwright.sync_api import sync_playwright

fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)
HEAD = "// Programme généré par l'éditeur GRAFCET de Learn I/O."

# ==================== Au doigt ====================
t = Tel(); t.boot(); ev = t.ev
G = lambda: json.loads(ev("localStorage.getItem('learnio.grafcet.v1')"))["steps"]
R = lambda: [(s.get("acts"), [(q["c"], q["ms"], q["to"], q["and"]) for q in s["tr"]]) for s in G()]
msg = lambda: ev("document.getElementById('grafMsg').textContent")
note = lambda: ev("document.getElementById('grafNote').textContent")
src = lambda: ev("document.getElementById('src').value")
ouvert = lambda: ev("(document.querySelector('#grafEd .trans.cur')||{}).id") or ""
P = "#grafEd .gr-pick:not([hidden]) "
gestes = 0
def tap(sel, n=0, wait=300):
    global gestes
    gestes += 1; t.tap(sel, n, wait)
def petits(racine):
    return ev("""(racine)=>{const out=[]; for(const el of document.querySelectorAll(racine+' button, '+racine+' summary')){
      const b=el.getBoundingClientRect(); if(el.disabled||b.width<1||b.height<1) continue;
      let hid=false; for(let e=el;e&&e.nodeType===1;e=e.parentNode){ if(e.hidden||getComputedStyle(e).display==='none'){hid=true;break;} } if(hid) continue;
      if(b.width<43.5||b.height<43.5) out.push((el.getAttribute('aria-label')||el.textContent||'').trim().slice(0,30)+' '+Math.round(b.width)+'x'+Math.round(b.height)); }
      return out}""", racine)
ev("document.querySelector('.tabs button[data-tab=graf]').scrollIntoView({block:'center'})"); t.tap(".tabs button[data-tab=graf]")

T = "A. au doigt, construire : "
ok(ev("document.getElementById('grafUndo').disabled && document.getElementById('grafRedo').disabled"), T + "1. rien à annuler au départ : ↶ et ↷ attendent")
tap("#grafAdd")
ok(R() == [([], [("", 0, [1], [])]), ([], [])] and "reliée à E0" in msg(), T + "2. « + Étape » ajoute E1 et la relie à E0 (« %s »)" % msg()[:44])
ok(ouvert() == "grafTr0_0" and ev("document.querySelector('#grafTr0_0 input.cond').inputMode") == "none" and ev("document.activeElement.tagName") != "INPUT", T + "3. les choix de la transition s'ouvrent seuls, sans clavier")
tap(P + "button[data-v=BP_MARCHE]"); ok(G()[0]["tr"][0]["c"] == "BP_MARCHE", T + "4. toucher BP_MARCHE : c'est la condition")
tap("#grafStep1 .acts button.chip", 0); ok(G()[1]["acts"] == ["M1"], T + "5. toucher M1 : sortie à 1 dans E1")
tap("#grafStep1 button.add:not([data-ins])"); ok(G()[1]["tr"] == [{"c": "", "ms": 0, "to": [0], "and": []}] and ouvert() == "grafTr1_0", T + "6. « + transition » : elle revient à E0, ses choix s'ouvrent")
tap(P + "button[data-v=S1]"); ok(G()[1]["tr"][0]["c"] == "S1", T + "7. toucher S1 : c'est la condition")
tap("#grafApply")
ok("Confirmer" in ev("document.getElementById('grafApply').textContent") and HEAD not in src(), T + "8. « Appliquer » sur un programme écrit à la main : une confirmation")
tap("#grafApply", wait=700)
ok(src().startswith(HEAD) and "F0_0 := X0 AND (BP_MARCHE);" in src() and "F1_0 := X1 AND (S1);" in src() and "appliqué" in msg(), T + "9. confirmé : le programme est celui du GRAFCET")
ok(gestes <= 8, T + "10. le tout en %d touchers, sans clavier (17 à 20 gestes avant)" % gestes)
ok("étapes actives" in note(), T + "11. le dessin est le programme qui tourne (« %s »)" % note()[:36])
ok("E0" in ev("document.getElementById('grafDesk').textContent"), T + "12. sur le pupitre : E0 active (« %s »)" % ev("document.getElementById('grafDesk').textContent"))
b = ev("(()=>{const e=[...document.querySelectorAll('#deskBtns .push')].find(x=>/MARCHE/.test(x.textContent+x.getAttribute('aria-label')))||document.querySelector('#deskBtns .push'); e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]})()")
t.touch("touchStart", [(b[0], b[1])]); t.pg.wait_for_timeout(600); tenu = ev("document.getElementById('grafDesk').textContent"); t.touch("touchEnd", []); t.pg.wait_for_timeout(300)
ok("E1" in tenu, T + "13. bouton MARCHE tenu du doigt : E1 devient active (« %s »)" % tenu)

T = "B. au doigt, changer directement : "
tap("#grafTr0_0 input.cond"); ok(ouvert() == "grafTr0_0" and ev("document.querySelector('#grafTr0_0 input.cond').inputMode") == "none", T + "1. toucher une condition ouvre ses choix (pas le clavier)")
c = lambda: G()[0]["tr"][0]["c"]
tap(P + "button[data-v=S2]"); ok(c() == "BP_MARCHE AND S2", T + "2. un signal de plus s'ajoute avec AND (« %s »)" % c())
tap(P + ".gr-toks button[data-tok='1']"); ok(c() == "BP_MARCHE OR S2", T + "3. toucher AND le change en OR")
tap(P + ".gr-toks button[data-tok='2']"); ok(ev("document.querySelector('" + P + ".gr-toks button[data-tok=\"2\"]').getAttribute('aria-pressed')") == "true", T + "4. toucher S2 le choisit")
tap(P + "button[data-g=NOT]"); ok(c() == "BP_MARCHE OR NOT S2", T + "5. NOT se place devant le mot choisi")
tap(P + ".gr-toks button[data-tok='3']"); tap(P + "button[data-v=BP_ARRET]"); ok(c() == "BP_MARCHE OR NOT BP_ARRET", T + "6. un mot choisi puis un signal : il est remplacé")
tap(P + ".gr-toks button[data-tok='2']"); ok(c() == "BP_MARCHE OR BP_ARRET", T + "7. toucher NOT l'enlève")
tap(P + ".gr-toks button[data-tok='2']"); tap(P + "button[data-g=DEL]"); ok(c() == "BP_MARCHE", T + "8. un mot choisi puis ⌫ : il part avec son opérateur")
tap(P + "button[data-g=AND]"); ok(c() == "BP_MARCHE AND", T + "9. AND s'ajoute à la fin")
tap(P + "button[data-g=OR]"); ok(c() == "BP_MARCHE OR", T + "10. OR remplace l'opérateur de fin")
tap(P + "button[data-g=NOT]"); tap(P + "button[data-v=S2]"); ok(c() == "BP_MARCHE OR NOT S2", T + "11. NOT puis un signal : « %s »" % c())
tap(P + "button[data-g=DEL]"); tap(P + "button[data-g=DEL]"); ok(c() == "BP_MARCHE OR", T + "12. ⌫ enlève le dernier mot, un à la fois")
tap("#grafApply", wait=600)
ok("incomplète" in msg() and "il manque un nom après « OR »" in msg(), T + "13. condition inachevée : « Appliquer » le dit (« %s »)" % msg()[:60])
tap(P + "button[data-g=DEL]"); ok(c() == "BP_MARCHE", T + "14. corrigée d'un toucher")
tap(P + ".at-seg button[data-k='2000']")
ok(G()[0]["tr"][0]["ms"] == 2000 and ev("document.querySelector('#grafTr0_0 input.ms').value") == "2000" and "2 s écoulées" in ev("document.getElementById('grafSvg').textContent"), T + "15. délai : 2 s d'un toucher (champ et dessin suivent)")
ok("a changé" in note() and ev("document.getElementById('grafDesk').hidden"), T + "16. le dessin n'est plus le programme qui tourne : c'est dit (« %s… »)" % note()[:40])
tap("#grafApply", wait=700)
ok("PT := T#2000ms" in src() and "appliqué" in msg() and "Confirmer" not in ev("document.getElementById('grafApply').textContent"), T + "17. « Appliquer » d'un seul toucher : il remplace son propre programme")
ok("étapes actives" in note(), T + "18. le dessin est de nouveau le programme qui tourne")
tap(P + ".at-seg button[data-k='0']"); ok(G()[0]["tr"][0]["ms"] == 0, T + "19. délai « aucun » d'un toucher")

T = "C. au doigt, étapes : "
avant = R()
tap("#grafStep0 .acts.to button[data-ins]")
ok(R() == [([], [("BP_MARCHE", 0, [1], [])]), ([], [("", 0, [2], [])]), (["M1"], [("S1", 0, [0], [])])] and ouvert() == "grafTr1_0" and "insérée" in msg(), T + "1. « + étape ici » glisse E1 entre E0 et la suite, ses choix ouverts")
tap("#grafUndo"); ok(R() == avant and "annulée" in msg(), T + "2. ↶ l'enlève")
tap("#grafRedo"); ok(len(G()) == 3, T + "3. ↷ la remet")
tap(P + "button[data-v=S2]") if ouvert() else (tap("#grafTr1_0 input.cond"), tap(P + "button[data-v=S2]"))
ok(G()[1]["tr"][0]["c"] == "S2", T + "4. sa condition se choisit")
tap("#grafStep1 button[aria-label^='Supprimer l']")
ok(R() == [([], [("BP_MARCHE", 0, [1], [])]), (["M1"], [("S1", 0, [0], [])])] and "la chaîne est gardée" in msg(), T + "5. supprimer E1 garde la chaîne : E0 mène à la suite (« %s »)" % msg()[:50])
tap("#grafUndo"); ok(len(G()) == 3 and G()[1]["tr"][0]["c"] == "S2", T + "6. ↶ la retrouve, avec sa condition")
tap("#grafStep1 .acts.to button.chip", 0); ok(G()[1]["tr"][0]["to"] == [0], T + "7. « vers » : toucher E0 change l'étape suivante d'un toucher")
ok(ev("document.querySelector('#grafStep1 .acts.to button[data-multi]').getAttribute('aria-pressed')") == "false", T + "8. « plusieurs » est relâché")
tap("#grafStep1 .acts.to button[data-multi]"); tap("#grafStep1 .acts.to button.chip", 2); ok(G()[1]["tr"][0]["to"] == [0, 2], T + "9. « plusieurs » puis E2 : les deux démarrent ensemble")
tap("#grafStep1 .acts.to button[data-multi]"); ok(G()[1]["tr"][0]["to"] == [0] and "Une seule" in msg(), T + "10. « plusieurs » relâché : une seule est gardée, c'est dit")
tap("#grafStep1 .acts.to button.chip", 2)
tap("#grafStep0 .acts.and button.chip", 0); ok(G()[0]["tr"][0]["and"] == [1], T + "11. « attendre aussi » : E1 d'un toucher")
tap("#grafStep0 .acts.and button.chip", 0); ok(G()[0]["tr"][0]["and"] == [], T + "12. un second toucher l'enlève")
z = ev("(()=>{const h=document.querySelector('#grafSvg [data-t=\"2:0\"]'); h.scrollIntoView({block:'center'}); const b=h.getBoundingClientRect(); return [b.left+70,b.top+b.height/2,b.height]})()")
t.tap_xy(z[0], z[1])
ok(z[2] >= 43.5 and ouvert() == "grafTr2_0" and ev("(()=>{const b=document.getElementById('grafTr2_0').getBoundingClientRect(); return b.top>=0&&b.top<innerHeight})()"), T + "13. toucher une transition du dessin (zone de %d px) : ses choix s'ouvrent, à l'écran" % z[2])
z = ev("(()=>{const h=document.querySelector('#grafSvg [data-s=\"1\"]'); h.scrollIntoView({block:'center'}); const b=h.getBoundingClientRect(); return [b.left+40,b.top+b.height/2]})()")
t.tap_xy(z[0], z[1]); ok(ev("(document.querySelector('#grafEd .rung.cur')||{}).id") == "grafStep1", T + "14. toucher une étape du dessin : sa fiche arrive, marquée")
sm = petits("#tab-graf"); ok(not sm, T + "15. aucune cible sous 44 px %s" % sm[:4])

T = "D. au doigt, clavier à la demande : "
tap("#grafTr0_0 input.cond"); tap(P + "button[data-g=KB]")
ok(ev("document.querySelector('#grafTr0_0 input.cond').inputMode") == "text" and ev("document.activeElement===document.querySelector('#grafTr0_0 input.cond')"), T + "1. ⌨ : le champ prend le curseur et le clavier")
t.pg.keyboard.type(" AND (S2 OR S1)"); t.pg.wait_for_timeout(250)
ok(ev("document.querySelectorAll('" + P + ".gr-toks button').length") == 0 and "au clavier" in ev("(document.querySelector('" + P + ".gr-add .sub')||{}).textContent||''"), T + "2. parenthèses : la condition se lit au clavier, c'est dit")
tap(P + "button[data-v=V1_RENTRE]"); ok(c() == "BP_MARCHE AND (S2 OR S1) AND V1_RENTRE", T + "3. un choix touché juste après la saisie : les deux sont gardés (« %s »)" % c())
tap(P + "button[data-g=CLR]"); ok(c() == "", T + "4. « Effacer » vide la condition")
tap(P + "button[data-v=BP_MARCHE]"); tap(P + "button[data-g=KB]"); ok(ev("document.querySelector('#grafTr0_0 input.cond').inputMode") == "none", T + "5. ⌨ relâché : de nouveau sans clavier")
n = len(G()); tap("#grafClear"); ok(len(G()) == 1 and "vidé" in msg(), T + "6. « Tout vider » d'un toucher")
tap("#grafUndo"); ok(len(G()) == n, T + "7. ↶ rend tout")
ok(not t.errs, "au doigt : aucune erreur JavaScript %s" % t.errs[:2])
t.close()

# ==================== À la souris et au clavier ====================
old = {"steps": [{"nm": "Attente", "acts": [], "tr": [{"c": "BP_MARCHE", "ms": 300, "to": 1, "and": 2}]}, {"acts": ["M1", "PAS_UNE_SORTIE"], "tr": [{"c": "S1", "ms": 0, "to": [2, 0]}]}, {"nm": "Fin", "acts": ["V1"], "tr": [{"c": "V1_SORTI", "ms": 0, "to": [0], "and": []}]}]}
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    cx = b.new_context(viewport={"width": 1280, "height": 900}); pg = cx.new_page(); pg.set_default_timeout(60000)
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(commun.U); pg.evaluate("localStorage.clear()")
    pg.evaluate("(g)=>localStorage.setItem('learnio.grafcet.v1',g)", json.dumps(old)); pg.goto(commun.U)
    pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(500)
    pg.click(".tabs button[data-tab=graf]"); pg.wait_for_timeout(300)
    T = "E. souris et clavier : "
    Gd = lambda: json.loads(pg.evaluate("localStorage.getItem('learnio.grafcet.v1')"))["steps"]
    shown = pg.evaluate("[...document.querySelectorAll('#grafEd input.cond')].map(e=>e.value)")
    ok(shown == ["BP_MARCHE", "S1", "V1_SORTI"] and pg.input_value("#grafTr0_0 input.ms") == "300" and pg.input_value("#grafStep0 input.ltitle") == "Attente", T + "1. un GRAFCET enregistré avant (étapes suivantes écrites en nombre) se relit sans perte")
    ok(pg.evaluate("document.querySelector('#grafStep1 .acts.to button[data-multi]').getAttribute('aria-pressed')") == "true" and pg.evaluate("[...document.querySelectorAll('#grafStep1 .acts.to button.chip[aria-pressed=true]')].map(b=>b.textContent).join(',')") == "E0,E2,plusieurs", T + "2. deux étapes suivantes : « plusieurs » est enfoncé de lui-même")
    pg.click("#grafTr1_0 input.cond"); pg.wait_for_timeout(200)
    ok(pg.evaluate("(document.querySelector('#grafEd .trans.cur')||{}).id") == "grafTr1_0" and pg.evaluate("document.querySelector('#grafTr1_0 input.cond').inputMode") != "none", T + "3. cliquer une condition : ses choix s'ouvrent, le clavier reste libre")
    pg.keyboard.type(" and not s2"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.querySelectorAll('#grafEd .gr-pick:not([hidden]) .gr-toks button').length") == 4, T + "4. la saisie se lit mot par mot pendant la frappe")
    pg.click("#grafEd .gr-pick:not([hidden]) button[data-v=BP_ARRET]"); pg.wait_for_timeout(300)
    ok(Gd()[1]["tr"][0]["c"] == "S1 AND NOT s2 AND BP_ARRET", T + "5. un choix cliqué pendant la saisie : saisie et choix gardés (« %s »)" % Gd()[1]["tr"][0]["c"])
    ok(pg.evaluate("document.activeElement===document.querySelector('#grafTr1_0 input.cond')"), T + "6. le curseur reste dans le champ")
    pg.click("#grafEd .gr-pick:not([hidden]) .gr-toks button[data-tok='1']"); pg.wait_for_timeout(300)
    ok(Gd()[1]["tr"][0]["c"] == "S1 OR NOT s2 AND BP_ARRET", T + "7. cliquer AND le change en OR")
    ci = pg.locator("#grafTr1_0 input.cond"); ci.fill("S1) OR (S2"); ci.press("Enter"); pg.wait_for_timeout(300)
    ok("Condition refusée" in pg.inner_text("#grafMsg") and ci.input_value() == "S1 OR NOT s2 AND BP_ARRET", T + "8. parenthèses mal fermées : refusée, dite, l'ancienne est gardée")
    ci = pg.locator("#grafTr1_0 input.cond"); ci.fill("S1"); ci.press("Enter"); pg.wait_for_timeout(200)
    nm = pg.locator("#grafStep1 input.ltitle"); nm.fill("Avance"); nm.press("Tab"); pg.wait_for_timeout(250)
    ok(Gd()[1]["nm"] == "Avance" and "Avance" in pg.evaluate("document.getElementById('grafSvg').textContent") and pg.evaluate("document.activeElement.tagName") != "BODY", T + "9. un nom tapé puis Tab : enregistré, dessiné, le curseur passe au champ suivant")
    ms = pg.locator("#grafTr1_0 input.ms"); ms.fill("750"); ms.press("Tab"); pg.wait_for_timeout(250)
    ok(Gd()[1]["tr"][0]["ms"] == 750, T + "10. un délai tapé (750 ms) est gardé")
    pg.click("#grafTr1_0 input.cond"); pg.wait_for_timeout(200)
    ok(pg.evaluate("[...document.querySelectorAll('#grafEd .gr-pick:not([hidden]) .at-seg button[aria-pressed=true]')].length") == 0, T + "11. 750 ms n'est pas un délai courant : aucun bouton enfoncé")
    pg.click("#grafEd .gr-pick:not([hidden]) .at-seg button[data-k='1000']"); pg.wait_for_timeout(250)
    ok(Gd()[1]["tr"][0]["ms"] == 1000 and pg.input_value("#grafTr1_0 input.ms") == "1000", T + "12. « 1 s » cliqué : le champ suit")
    pg.click("#grafUndo"); pg.wait_for_timeout(200); ok(Gd()[1]["tr"][0]["ms"] == 750, T + "13. ↶ annule aussi une saisie")
    pg.evaluate("document.querySelector('#grafSvg [data-t=\"2:0\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))"); pg.wait_for_timeout(250)
    ok(pg.evaluate("(document.querySelector('#grafEd .trans.cur')||{}).id") == "grafTr2_0", T + "14. cliquer une transition du dessin ouvre ses choix")
    ok(pg.evaluate("getComputedStyle(document.querySelector('#grafSvg .gr-hit')).cursor") == "pointer", T + "15. le dessin montre qu'il se clique")
    # appliquer : la sortie inconnue est dite, rien n'est coupé en silence
    pg.click("#grafApply"); pg.wait_for_timeout(200)
    if "Confirmer" in pg.inner_text("#grafApply"): pg.click("#grafApply")
    pg.wait_for_timeout(500)
    ok("PAS_UNE_SORTIE" in pg.inner_text("#grafMsg"), T + "16. une sortie qui n'existe pas dans la scène : « Appliquer » le dit (« %s »)" % pg.inner_text("#grafMsg")[:50])
    ok(pg.evaluate("!!document.querySelector('#grafStep1 .acts button.chip.gone')"), T + "17. cette sortie est montrée dans la fiche, barrée")
    pg.click("#grafStep1 .acts button.chip.gone"); pg.wait_for_timeout(250)
    ok(Gd()[1]["acts"] == ["M1"] and "retirée" in pg.inner_text("#grafMsg"), T + "18. un clic la retire")
    pg.click("#grafApply"); pg.wait_for_timeout(200)
    if "Confirmer" in pg.inner_text("#grafApply"): pg.click("#grafApply")
    pg.wait_for_timeout(600)
    ok("appliqué" in pg.inner_text("#grafMsg") and pg.input_value("#src").startswith(HEAD), T + "19. « Appliquer » passe alors")
    ok(not errs, "souris et clavier : aucune erreur JavaScript %s" % errs[:2])
    b.close()

print(("ÉCHECS : %d" % len(fails)) if fails else "TOUT PASSE")
sys.exit(1 if fails else 0)
