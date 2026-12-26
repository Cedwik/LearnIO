# 0.30.2 : un programme ne doit jamais bloquer le site.
#  A. Une formule de plusieurs milliers de termes (A OR A OR A…) faisait tomber le cœur pendant le calcul : la page se
#     figeait, et restait bloquée sur « Chargement du simulateur… » à chaque rechargement. Elle est maintenant refusée
#     avec un message clair ; un programme ainsi enregistré par une ancienne version ne bloque plus le démarrage.
#  B. Garde-fou général : si le cœur tombe quand même (erreur inconnue, ici provoquée exprès), le site retire le
#     programme, se relance et le dit ; s'il retombe sans qu'on ait rien touché, l'usine est mise de côté dans
#     « Mes créations » ; à la troisième fois il s'arrête et le dit. Jamais de relance sans fin, rien d'effacé.
#  C. Données d'une instance de FB (CA.CV) : pas de crayon « Renommer » sans effet, lecture et écriture dans la table.
#  D. Atelier : les adresses automatiques ne se recouvrent plus (un DINT prend quatre octets), une adresse tapée qui
#     en recouvre une autre est refusée, et un ancien programme qui en contient se charge avec un avertissement.
import os, sys, json
from playwright.sync_api import sync_playwright
fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)
U = os.environ.get("LEARNIO_URL", "http://127.0.0.1:8765/index.html")
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
K_PROG, K_SCENE, K_SAVES, K_FALL, K_HIST = "learnio.programme.v1", "learnio.scene.v1", "learnio.creations.v1", "learnio.secours.v1", "learnio.historique.v1"
LONG = "M1 := " + " OR\n".join(["S1"] * 7000) + ";\n"
LIMITE = "M1 := " + " OR ".join(["S1"] * 501) + ";\n"
BON = "M1 := BP_MARCHE;\n"

# Le cœur tombe sur commande : « POISON » dans le programme ou la scène chargés (à la marche), « TRAPLOAD » dans un
# programme (dès le chargement), ou toujours si le stockage le demande. Le vrai cœur fait tout le reste.
TOMBE = r"""(() => {
  const real = WebAssembly.instantiate.bind(WebAssembly), dec = new TextDecoder();
  WebAssembly.instantiate = async (buf, imp) => {
    const r = await real(buf, imp), E = r.instance.exports, W = {};
    let prog = false, scene = false;
    const text = (n) => { const p = E.in_ptr(); return dec.decode(new Uint8Array(E.memory.buffer, p, n)); };
    for (const k of Object.keys(E)) W[k] = E[k];
    const boom = () => { throw new WebAssembly.RuntimeError('unreachable'); };
    W.load = (n) => { const t = text(n); if (t.indexOf('TRAPLOAD') >= 0) boom(); const c = E.load(n); if (c === 0) prog = t.indexOf('POISON') >= 0; return c; };
    W.load_scene = (n) => { const t = text(n); const c = E.load_scene(n); if (c === 0) scene = t.indexOf('POISON') >= 0; return c; };
    W.step = (dt) => { let all = false; try { all = localStorage.getItem('test.tombe') === 'toujours'; } catch (e) { all = false; } if (prog || scene || all) boom(); return E.step(dt); };
    return { module: r.module, instance: { exports: W } };
  };
})()"""
SANS_STOCKAGE = "Storage.prototype.setItem = function () { throw new DOMException('plein', 'QuotaExceededError'); };"

def ouvre(b, scripts=(), tel=False, url=None):
    cx = b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True) if tel else b.new_context(viewport={"width": 1280, "height": 900})
    pg = cx.new_page(); pg.set_default_timeout(60000)
    pg.errs, pg.loads = [], []
    pg.on("pageerror", lambda e: pg.errs.append(str(e)[:160]))
    # Chaque chargement de la page compte, même si elle est relancée avant d'avoir fini de s'afficher
    pg.on("framenavigated", lambda f: pg.loads.append(1) if f == pg.main_frame else None)
    for s in scripts: pg.add_init_script(s)
    pg.goto(url or U)
    return pg
def pret(pg, attente=700):
    pg.wait_for_selector("#deskBtns .push"); pg.wait_for_timeout(attente)
ls = lambda pg, k: pg.evaluate("k => localStorage.getItem(k)", k)
def pose(pg, d):
    pg.evaluate("d => { for (const k in d) { if (d[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, d[k]); } }", d)
story = lambda pg: pg.inner_text("#story")
def vivant(pg):
    a = int(pg.inner_text("#scan") or 0); pg.wait_for_timeout(600); return int(pg.inner_text("#scan") or 0) > a
def onglet(pg, nom):
    pg.evaluate("n => document.querySelector('button[data-tab=' + n + ']').click()", nom); pg.wait_for_timeout(250)
def charge(pg, prog, tel=False):
    onglet(pg, "prog")
    pg.evaluate("t => { document.getElementById('src').value = t; }", prog)
    pg.locator("#bLoad").scroll_into_view_if_needed()
    (pg.tap if tel else pg.click)("#bLoad")
def attends(pg, cond, ms=15000):
    """Attend qu'une condition lue dans la page devienne vraie, même à travers une relance de la page."""
    t = 0
    while t < ms:
        try:
            if cond(): return True
        except Exception:
            pass
        pg.wait_for_timeout(200); t += 200
    return False
def relance(pg):
    """Recharge la page sans attendre la fin : si le cœur tombe au démarrage, le site se relance lui-même avant."""
    try: pg.reload(wait_until="commit")
    except Exception: pass
creations = lambda pg: [c.get("nom") for c in json.loads(ls(pg, K_SAVES) or "[]")]
def cree(pg, nom):
    pg.evaluate("n => { document.getElementById('saveName').value = n; document.getElementById('saveBtn').click(); }", nom); pg.wait_for_timeout(300)

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)

    # ---------- A. La formule trop longue ----------
    for tel in (False, True):
        T = "A (%s). " % ("téléphone, au doigt" if tel else "ordinateur")
        pg = ouvre(b, tel=tel); pret(pg)
        charge(pg, BON, tel); pg.wait_for_timeout(300)
        avant = ls(pg, K_PROG)
        charge(pg, LONG, tel); pg.wait_for_timeout(600)
        m = pg.inner_text("#loadMsg")
        ok("formule trop longue" in m and "500" in m and "Ligne 501" in m, T + "1. sept mille termes : refusé, avec la ligne et quoi faire (« %s… »)" % m[:70])
        ok(pg.get_attribute("#loadMsg", "class") == "err", T + "2. le refus est affiché comme une erreur")
        ok(ls(pg, K_PROG) == avant and avant == BON, T + "3. rien n'est enregistré : le programme précédent reste celui du site")
        ok(not pg.errs, T + "4. aucune erreur dans la page %s" % pg.errs[:1])
        pg.reload(); pret(pg)
        ok("Chargement" not in story(pg) and vivant(pg), T + "5. au rechargement, le site démarre et l'usine tourne (« %s »)" % story(pg)[:50])
        # Ce qu'une version d'avant a pu laisser : le long programme enregistré comme programme en cours
        cree(pg, "Ma ligne")
        pose(pg, {K_PROG: LONG}); pg.reload(); pret(pg)
        ok("Chargement" not in story(pg) and "Programme" in story(pg), T + "6. ancien programme piégé enregistré : le site démarre et dit de voir l'onglet Programme (« %s »)" % story(pg)[:60])
        onglet(pg, "prog")
        ok("formule trop longue" in pg.inner_text("#loadMsg") and len(pg.input_value("#src")) == len(LONG), T + "7. l'onglet Programme montre le texte et la raison du refus")
        ok("Ma ligne" in creations(pg) and pg.locator("#saveList li", has_text="Ma ligne").count() == 1, T + "8. les créations sont intactes")
        charge(pg, BON, tel); pg.wait_for_timeout(500)
        ok(vivant(pg), T + "8 bis. un bon programme chargé, la simulation tourne : rien n'est resté bloqué")
        charge(pg, LIMITE, tel); pg.wait_for_timeout(500)
        ok("Programme chargé" in pg.inner_text("#loadMsg"), T + "9. une formule de 500 opérations est acceptée (« %s »)" % pg.inner_text("#loadMsg")[:50])
        onglet(pg, "lad"); pg.wait_for_timeout(900)
        ok(vivant(pg) and not pg.errs and pg.evaluate("() => document.getElementById('tab-lad').querySelectorAll('*').length") > 500, T + "10. elle tourne et se dessine dans l'onglet Ladder %s" % pg.errs[:1])
        pg.context.close()

    # ---------- B. Le cœur tombe quand même ----------
    T = "B1. programme en cause : "
    pg = ouvre(b, [TOMBE]); pret(pg)
    cree(pg, "Ma ligne"); scene0 = ls(pg, K_SCENE)
    POISON = "M1 := BP_MARCHE; // POISON\n"
    n0 = len(pg.loads)
    charge(pg, POISON)
    ok(attends(pg, lambda: len(pg.loads) == n0 + 1 and "fait tomber" in story(pg)), T + "1. la page se relance seule et le dit (« %s »)" % story(pg)[:90])
    pret(pg, 300)
    ok("retiré" in story(pg) and "Historique" in story(pg), T + "2. le message dit où retrouver le programme")
    ok("POISON" not in (ls(pg, K_PROG) or ""), T + "3. le programme en cause n'est plus celui que le site recharge")
    h = json.loads(ls(pg, K_HIST) or "[]")
    ok(any(x.get("t") == POISON for x in h), T + "4. son texte est dans l'historique : rien n'est perdu")
    ok(ls(pg, K_SCENE) == scene0 and creations(pg) == ["Ma ligne"], T + "5. l'usine et les créations ne sont pas touchées")
    ok(vivant(pg), T + "6. la simulation tourne de nouveau")
    onglet(pg, "prog"); ok("fait tomber" in pg.inner_text("#loadMsg"), T + "7. le même mot est dans l'onglet Programme")
    pg.wait_for_timeout(1500); ok(len(pg.loads) == n0 + 1, T + "8. une seule relance")
    pg.reload(); pret(pg)
    ok("fait tomber" not in story(pg) and vivant(pg), T + "9. au rechargement suivant, le mot n'est plus répété")
    # L'utilisateur reprend le programme en cause dans l'historique : il a agi, ce n'est pas l'usine qui est accusée
    n0 = len(pg.loads)
    onglet(pg, "prog"); pg.click("#histBtn"); pg.wait_for_timeout(300)
    back = pg.locator("#histBox button", has_text="Revenir à cette version")
    k = [i for i in range(back.count()) if "POISON" in pg.locator("#histBox li").nth(i).inner_text()] if pg.locator("#histBox li").count() else []
    cible = back.nth(k[0]) if k else back.first
    cible.click(); pg.wait_for_timeout(200); cible.click(); pg.wait_for_timeout(300)
    if "POISON" not in (ls(pg, K_PROG) or "") and len(pg.loads) == n0: charge(pg, POISON)
    ok(attends(pg, lambda: len(pg.loads) == n0 + 1 and "fait tomber" in story(pg)), T + "10. repris à la main : même traitement, une relance")
    pret(pg, 300)
    ok(ls(pg, K_SCENE) == scene0 and "Usine mise de côté" not in creations(pg), T + "11. l'usine reste en place (rien n'est mis de côté à tort)")
    charge(pg, BON); pg.wait_for_timeout(700)
    ok("fait tomber" not in story(pg) and vivant(pg), T + "12. un bon programme chargé à la main : le mot s'en va (« %s »)" % story(pg)[:50])
    ok(not [e for e in pg.errs if "unreachable" not in e], T + "13. pas d'autre erreur dans la page %s" % [e for e in pg.errs if "unreachable" not in e][:1])
    pg.context.close()

    T = "B2. usine en cause : "
    pg = ouvre(b, [TOMBE]); pret(pg)
    cree(pg, "Ma ligne")
    mauvaise = pg.evaluate("async () => (await (await fetch('modeles/tri.scene.txt')).text()).replace(/BP_MARCHE/g, 'BP_POISON')")
    pose(pg, {K_SCENE: mauvaise, K_PROG: "M1 := BP_POISON;\n"})
    n0 = len(pg.loads); relance(pg)
    ok(attends(pg, lambda: "mise de côté" in story(pg), 25000), T + "1. le site finit par démarrer et le dit (« %s »)" % story(pg)[:110])
    pret(pg, 300)
    ok(len(pg.loads) == n0 + 3, T + "2. deux relances seulement : le programme d'abord, puis l'usine (%d chargements)" % (len(pg.loads) - n0))
    ok("Mes créations" in story(pg) and "Usine mise de côté" in story(pg), T + "3. le message dit où retrouver l'usine")
    sv = json.loads(ls(pg, K_SAVES) or "[]")
    # Le site réécrit la scène à sa façon : on compare les pièces, pas le texte à la lettre.
    pieces = lambda t: sorted(l.strip() for l in t.splitlines() if l.strip() and not l.startswith("learnio-scene"))
    ok([c["nom"] for c in sv] == ["Usine mise de côté", "Ma ligne"] and "BP_POISON" in sv[0]["scene"] and len(pieces(sv[0]["scene"])) == len(pieces(mauvaise)), T + "4. l'usine est gardée entière dans « Mes créations » (%d pièces), l'autre création est intacte" % len(pieces(sv[0]["scene"])))
    ok(pg.locator("#saveList li", has_text="Usine mise de côté").count() == 1, T + "5. elle est dans la liste affichée")
    ok(any(x.get("t") == "M1 := BP_POISON;\n" for x in json.loads(ls(pg, K_HIST) or "[]")), T + "6. le programme est dans l'historique")
    ok("POISON" not in (ls(pg, K_SCENE) or "") and vivant(pg), T + "7. le site tourne sur l'usine de départ")
    pg.wait_for_timeout(1500); ok(len(pg.loads) == n0 + 3, T + "8. plus aucune relance ensuite")
    pg.context.close()

    T = "B3. le cœur tombe toujours : "
    pg = ouvre(b, [TOMBE]); pret(pg)
    cree(pg, "Ma ligne")
    metal = pg.evaluate("async () => await (await fetch('modeles/metal.scene.txt')).text()")
    # Dès que le stockage le demande, le cœur tombe à chaque pas : la page ouverte tombe d'elle-même, sans qu'on la recharge.
    n0 = len(pg.loads)
    pose(pg, {K_SCENE: metal, K_PROG: "// rien\n", "test.tombe": "toujours"})
    ok(attends(pg, lambda: "trois fois de suite" in story(pg), 25000), T + "1. à la troisième chute, le site s'arrête et le dit (« %s »)" % story(pg)[:100])
    pg.wait_for_timeout(2500)
    ok(len(pg.loads) == n0 + 2, T + "2. pas de relance sans fin (%d relances, puis plus rien)" % (len(pg.loads) - n0))
    ok("créations" in story(pg) and "Rechargez" in story(pg), T + "3. le message dit quoi faire")
    sv = json.loads(ls(pg, K_SAVES) or "[]")
    gardee = [c for c in sv if c["nom"] == "Usine mise de côté"]
    ok("Ma ligne" in [c["nom"] for c in sv] and len(gardee) == 1 and len(pieces(gardee[0]["scene"])) == len(pieces(metal)), T + "4. rien n'est perdu : l'usine en cours est dans « Mes créations », l'autre création aussi")
    pose(pg, {"test.tombe": None}); pg.reload(); pret(pg)
    ok(vivant(pg) and "Chargement" not in story(pg), T + "5. la cause partie, un rechargement suffit : le site tourne")
    pg.context.close()

    T = "B4. stockage refusé par le navigateur : "
    pg = ouvre(b, [TOMBE, SANS_STOCKAGE]); pret(pg)
    n0 = len(pg.loads); charge(pg, POISON); pg.wait_for_timeout(2500)
    ok("Rechargez la page" in story(pg) and len(pg.loads) == n0, T + "le site ne se relance pas (rien ne dirait au retour ce qui s'est passé) et demande de recharger (« %s »)" % story(pg)[:70])
    pg.context.close()

    T = "B5. fenêtre de programmation détachée : "
    pg = ouvre(b, [TOMBE], url=U + "?fenetre=programme&lien=abcdefghijkl"); pg.wait_for_timeout(1500)
    n0 = len(pg.loads)
    pg.evaluate("t => { document.getElementById('src').value = t; document.getElementById('bLoad').click(); }", "M1 := BP_MARCHE; // TRAPLOAD\n"); pg.wait_for_timeout(1500)
    ok("Fermez-la" in story(pg) and len(pg.loads) == n0 and ls(pg, K_FALL) is None, T + "elle dit de la fermer, sans relance ni rien retirer à la fenêtre principale (« %s »)" % story(pg)[:60])
    pg.context.close()

    # ---------- C. Données d'une instance de FB ----------
    BLOCS = """VAR
  ca : "Cumul";
  n1 : INT;
END_VAR
FUNCTION_BLOCK "Cumul"
VAR_INPUT pas : INT; END_VAR
VAR_OUTPUT total : INT; END_VAR
VAR cv : INT; END_VAR
BEGIN
  #cv := #cv + #pas;
  #total := #cv;
END_FUNCTION_BLOCK
ORGANIZATION_BLOCK "Main"
VAR_TEMP tmp : INT; END_VAR
BEGIN
  #tmp := 0;
  ca(pas := #tmp, total => n1);
END_ORGANIZATION_BLOCK
"""
    for tel in (False, True):
        T = "C (%s). " % ("téléphone" if tel else "ordinateur")
        touche = (lambda pg, s: pg.tap(s)) if tel else (lambda pg, s: pg.click(s))
        pg = ouvre(b, tel=tel); pret(pg)
        charge(pg, BLOCS, tel); pg.wait_for_timeout(400)
        ok("Programme chargé" in pg.inner_text("#loadMsg"), T + "0. le programme à blocs est chargé")
        onglet(pg, "vars"); pg.wait_for_timeout(500)
        rows = pg.evaluate("() => Array.from(document.querySelectorAll('#mems .io')).map(r => [r.querySelector('b').textContent, !!r.querySelector('button.ren')])")
        d = dict(rows)
        ok(d.get("N1") is True, T + "1. une variable ordinaire garde son crayon « Renommer »")
        ok(d.get("CA.CV") is False and d.get("CA.TOTAL") is False and d.get("MAIN#.TMP") is False, T + "2. plus de crayon sans effet sur les données d'instance et les variables temporaires %s" % rows)
        onglet(pg, "watch")
        for nom in ("CA.CV", "ca.total", "N1"):
            pg.fill("#wAdd", nom); touche(pg, "#wAddBtn"); pg.wait_for_timeout(250)
        noms = pg.evaluate("() => Array.from(document.querySelectorAll('#wBody tr .xrlink')).map(x => x.textContent)")
        ok(noms == ["CA.CV", "CA.TOTAL", "N1"], T + "3. la table accepte les données d'instance %s" % noms)
        ligne = pg.locator("#wBody tr").nth(0)
        ligne.locator("input").fill("50"); btn = ligne.locator("button", has_text="Modifier"); btn.scroll_into_view_if_needed()
        (btn.tap if tel else btn.click)(); pg.wait_for_timeout(500)
        vals = pg.evaluate("() => Array.from(document.querySelectorAll('#wBody tr .wval')).map(x => x.textContent)")
        ok("CA.CV modifié une fois : 50." in pg.inner_text("#wMsg") and vals == ["50", "50", "50"], T + "4. « Modifier » écrit dans la donnée d'instance, et la sortie suit %s (« %s »)" % (vals, pg.inner_text("#wMsg")[:40]))
        btn = ligne.locator("button", has_text="Maintenir")
        if btn.count():
            ligne.locator("input").fill("7"); btn.scroll_into_view_if_needed(); (btn.tap if tel else btn.click)(); pg.wait_for_timeout(500)
            ok("maintenu" in pg.inner_text("#wMsg") and not ligne.locator(".wf").is_hidden(), T + "5. « Maintenir » aussi, avec le repère F")
        pg.fill("#wAdd", "MAIN#.TMP"); touche(pg, "#wAddBtn"); pg.wait_for_timeout(250)
        ok("n'est pas un nom valable" in pg.inner_text("#wMsg") and pg.locator("#wBody tr").count() == 3, T + "6. une variable temporaire n'entre pas dans la table (elle repart de zéro à chaque cycle)")
        ok(not pg.errs, T + "7. aucune erreur dans la page %s" % pg.errs[:1])
        pg.context.close()

    # ---------- D. Adresses qui se recouvrent ----------
    T = "D. atelier : "
    pg = ouvre(b); pret(pg)
    pg.click("#atOpen2"); pg.wait_for_timeout(300)
    pg.locator("#atTree .tb").filter(has_text="Variables API").click(); pg.wait_for_timeout(200)
    plus = ".at-sec:has-text('Variables globales') .mini >> nth=0"
    rows = lambda: pg.locator(".at-row.tag:not(.at-cols)")
    adr = lambda k: rows().nth(k).locator("input.mono").nth(1).input_value()
    def typ(k, t): rows().nth(k).locator("select").select_option(t); pg.wait_for_timeout(250)
    def tape(k, a): f = rows().nth(k).locator("input.mono").nth(1); f.fill(a); f.press("Enter"); pg.wait_for_timeout(250)
    n = rows().count()
    for _ in range(4): pg.click(plus); pg.wait_for_timeout(150)
    a, bb, c, d2 = n, n + 1, n + 2, n + 3
    typ(a, "DINT"); typ(bb, "INT"); typ(c, "TIME"); typ(d2, "INT")
    A = [adr(k) for k in (a, bb, c, d2)]
    w = [int(x[3:]) for x in A]
    ok(all(x.startswith("%MW") for x in A) and w[1] >= w[0] + 4 and w[2] >= w[1] + 2 and w[3] >= w[2] + 4, T + "1. adresses automatiques : un DINT ou une durée réserve quatre octets, un INT deux %s" % A)
    tape(d2, "MW%d" % (w[0] + 2))
    info = pg.inner_text("#atInfoList")
    ok("occupe les mêmes octets que " + A[0] in info and "Prenez une adresse libre" in info and adr(d2) == A[3], T + "2. taper une adresse à cheval sur un DINT : refusé avec la raison, l'adresse reste (« %s… »)" % info.split("\n")[1][:80])
    pg.click(plus); pg.wait_for_timeout(150); e = d2 + 1
    tape(e, "M%d.3" % (w[0] + 3))
    ok("occupe les mêmes octets que " + A[0] in pg.inner_text("#atInfoList") and not adr(e).startswith("%%M%d." % (w[0] + 3)), T + "3. un bit placé dans un DINT : refusé aussi")
    tape(e, "M%d.3" % (w[0] + 4 if w[1] != w[0] + 4 else 20))
    ok(adr(e).startswith("%M") and "." in adr(e), T + "4. un bit libre est accepté (%s)" % adr(e))
    typ(bb, "DINT")
    apres = adr(bb)
    libre = int(apres[3:]) != w[1] if w[2] < w[1] + 4 else True
    ok(libre and "passe de" in pg.inner_text("#atInfoList") if w[2] < w[1] + 4 else True, T + "5. un INT changé en DINT qui déborderait sur son voisin change d'adresse, et c'est dit (%s → %s)" % (A[1], apres))
    spans = pg.evaluate("""() => { const o = []; document.querySelectorAll('.at-row.tag:not(.at-cols)').forEach(r => { const a = r.querySelectorAll('input.mono')[1].value, t = r.querySelector('select').value; let m = /^%MW(\\d+)$/.exec(a); if (m) o.push([m[1] * 8, m[1] * 8 + (t === 'DINT' || t === 'TIME' ? 31 : 15)]); m = /^%M(\\d+)\\.(\\d)$/.exec(a); if (m) o.push([m[1] * 8 + +m[2], m[1] * 8 + +m[2]]); }); let n = 0; for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) if (o[i][0] <= o[j][1] && o[j][0] <= o[i][1]) n++; return [o.length, n]; }""")
    ok(spans[0] >= 5 and spans[1] == 0, T + "6. au bout du compte, aucune adresse de la table n'en recouvre une autre (%d adresses, %d recouvrements)" % (spans[0], spans[1]))
    ok(not pg.errs, T + "7. aucune erreur dans la page %s" % pg.errs[:1])
    pg.context.close()

    T = "D. ancien programme : "
    pg = ouvre(b); pret(pg)
    charge(pg, "VAR\n d AT %MW100 : DINT;\n e AT %MW102 : INT;\n a AT %M10.0 : BOOL;\nEND_VAR\ne := 5;\nM1 := a;\n"); pg.wait_for_timeout(500)
    m = pg.inner_text("#loadMsg")
    ok("Programme chargé" in m and "Attention" in m and "%MW100 (D) et %MW102 (E)" in m and "vrai automate" in m, T + "8. il se charge toujours, avec l'avertissement (« %s… »)" % m[:120])
    ok(vivant(pg) and pg.get_attribute("#loadMsg", "class") == "okmsg", T + "9. et il tourne")
    pg.context.close()
    b.close()
print("\n%d échec(s)" % len(fails))
for f in fails: print("  KO " + f)
sys.exit(1 if fails else 0)
