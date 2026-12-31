# 0.30.0 : le prof (cours pas à pas, sans IA), essayé au doigt sur un téléphone simulé, puis leçon par leçon.
#  - onglet Prof : onze leçons (dix et onze depuis la 0.31 : porte verrouillée, barrière immatérielle), notion et consigne, langage du cours, avancement gardé ;
#  - une leçon installe sa scène et son programme de départ dans le langage choisi ;
#  - le prof essaie le programme chargé et explique la première chose qui ne va pas ; il le fait tout seul après « Charger » ;
#  - bandeau du prof dans l'atelier ; indices ; solution (qui ne valide pas la leçon) ; leçon suivante d'un toucher ;
#  - chaque leçon : solution réussie dans les trois langages, pièges expliqués, leçon validée par le chemin normal.
import sys, os, json, re, glob
sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "doigt"))
import commun
commun.U = "http://127.0.0.1:8765/index.html"
from commun import Tel

fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)
ICI = os.path.dirname(os.path.realpath(__file__))
def lecon(n):
    text = open(os.path.join(ICI, "..", "docs", "lecons", "%d.txt" % n), encoding="utf-8").read()
    x = {"titre": text.split("\n")[0][7:].strip(), "pieges": [], "why": {}, "labels": []}
    for part in text.split("\n--- ")[1:]:
        head, _, body = part.partition("\n")
        if head == "solution": x["solution"] = body
        elif head.startswith("piege | "): x["pieges"].append((head[8:].strip(), body))
        elif head == "essai":
            for raw in body.split("\n"):
                f = raw.split(" | ")
                if len(f) >= 3: x["why"][f[1].strip()] = " | ".join(f[2:]).strip(); x["labels"].append(f[1].strip())
    return x
NB = 16
L = {n: lecon(n) for n in range(1, NB + 1)}

t = Tel(); t.boot(); ev = t.ev
cours = lambda: json.loads(ev("localStorage.getItem('learnio.cours.v1')") or "null")
scene = lambda: ev("localStorage.getItem('learnio.scene.v1')") or ""
src = lambda: ev("document.getElementById('src').value")
msg = lambda: ev("document.getElementById('profMsg').textContent")
band = lambda: ev("document.getElementById('atProf').hidden ? '' : document.getElementById('atProfTxt').textContent")
coches = lambda: ev("[...document.querySelectorAll('#profChecks li')].map(l=>l.className||'-').join(' ')")
vis = lambda i: ev("(i)=>{const e=document.getElementById(i); if(!e) return false; for(let x=e;x&&x.nodeType===1;x=x.parentNode){ if(x.hidden||getComputedStyle(x).display==='none') return false; } return true}", i)
def onglet():
    ev("document.querySelector('.tabs button[data-tab=exo]').scrollIntoView({block:'center'})"); t.tap(".tabs button[data-tab=exo]")
def tap_txt(sel, text, wait=350):
    c = ev("([s,x])=>{const b=[...document.querySelectorAll(s)].find(b=>b.textContent.includes(x)); if(!b) return null; b.scrollIntoView({block:'center',inline:'center'}); const r=b.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]}", [sel, text])
    if not c: raise RuntimeError("introuvable : %s « %s »" % (sel, text))
    t.tap_xy(c[0], c[1], wait)
def petits(racine):
    return ev("""(racine)=>{const out=[]; for(const el of document.querySelectorAll(racine+' button, '+racine+' summary')){
      const b=el.getBoundingClientRect(); if(el.disabled||b.width<1||b.height<1) continue;
      let hid=false; for(let e=el;e&&e.nodeType===1;e=e.parentNode){ if(e.hidden||getComputedStyle(e).display==='none'){hid=true;break;} } if(hid) continue;
      if(b.width<43.5||b.height<43.5) out.push((el.getAttribute('aria-label')||el.textContent||'').trim().slice(0,30)+' '+Math.round(b.width)+'x'+Math.round(b.height)); }
      return out}""", racine)

# ---------- A. Au doigt : la leçon 1 de bout en bout, en LAD ----------
T = "A. au doigt, leçon 1 : "
onglet()
ok(ev("document.querySelectorAll('#profList li').length") == NB and "leçon 1" in ev("document.getElementById('profProg').textContent"), T + "1. l'onglet Prof liste les seize leçons et dit par où commencer")
ok(ev("document.querySelector('#profLang button[aria-pressed=true]').dataset.k") == "LAD" and ev("document.querySelector('#profList li.next .pnx').textContent") == "à suivre", T + "2. langage du cours : LAD ; la leçon 1 est « à suivre »")
t.tap("#profList li button", 0)
ok(ev("document.getElementById('profTitle').textContent") == L[1]["titre"] and ev("document.querySelectorAll('#profNotion pre').length") == 2 and "BP_MARCHE" in ev("document.getElementById('profTask').textContent"), T + "3. une leçon montre sa notion (deux petits schémas) et sa consigne")
t.tap("#profStart")
ok("Confirmer" in ev("document.getElementById('profStart').textContent") and "BP_ARRET" in scene(), T + "4. « Commencer » demande une confirmation : la scène et le programme vont être remplacés")
t.tap("#profStart", wait=900)
ok(vis("profPlay") and "BP_ARRET" not in scene() and "H1" in scene() and "// @learnio LAD" in src() and ev("document.getElementById('bRun').getAttribute('aria-pressed')") == "true", T + "5. confirmé : la scène de la leçon, un bloc Main en LAD, l'automate en RUN")
t.tap("#profGo", wait=600)
ok("pas encore" in msg() and L[1]["why"]["M1 tourne quand on appuie sur BP_MARCHE"] in msg() and "à 1,00 s, j'attendais M1 = 1" in msg(), T + "6. « Montrer au prof » sur un programme vide : il dit ce qui manque, et ce qu'il a vu")
ok(coches() == "done miss miss done done", T + "7. ses vérifications se cochent ou se marquent d'une croix (%s)" % coches())
t.tap("#profCode", wait=900)
ok(vis("atProf") and band().startswith("Le prof : ") and ev("document.querySelectorAll('#atBody .net').length") == 1, T + "8. « ⌨ Programmer » ouvre l'atelier, avec le bandeau du prof et un réseau vide")
tap_txt(".at-instr .ins", "Contact"); t.tap("#atProps .at-pick button[data-v=BP_MARCHE]")
tap_txt(".at-instr .ins", "Bobine"); t.tap("#atProps .at-pick button[data-v=M1]")
ev("document.getElementById('atLoad').scrollIntoView({block:'center'})"); t.tap("#atLoad", wait=700)
ok(L[1]["why"]["H1 s'allume en même temps"] in band() and "Le prof : " in ev("document.getElementById('atelier').textContent"), T + "9. « Charger » : le prof essaie aussitôt et dit la suite (« %s… »)" % band()[:44])
ok(ev("(()=>{const e=document.getElementById('atProfTxt'); return e.scrollHeight<=e.clientHeight+1})()"), T + "10. son texte est montré en entier, rien n'est coupé")
tap_txt("#atBody button.net-add", "Ajouter un réseau")
tap_txt(".at-instr .ins", "Contact"); t.tap("#atProps .at-pick button[data-v=BP_MARCHE]")
tap_txt(".at-instr .ins", "Bobine"); t.tap("#atProps .at-pick button[data-v=H1]")
ok(ev("document.getElementById('atProfNext').hidden") == True, T + "11. avant la réussite, pas de « Leçon suivante »")
ev("document.getElementById('atProfGo').scrollIntoView({block:'center'})"); t.tap("#atProfGo", wait=800)
ok("Bravo" in band() and cours()["faites"] == [1] and not ev("document.getElementById('atProfNext').hidden"), T + "12. « Montrer au prof » dans l'atelier charge et essaie : leçon réussie, gardée (« %s »)" % band()[:40])
sm = petits("#atProf"); ok(not sm, T + "13. bandeau du prof : aucune cible sous 44 px %s" % sm[:3])
t.tap("#atProfNext", wait=700)
ok(ev("document.getElementById('atelier').hidden") and vis("profLesson") and ev("document.getElementById('profTitle').textContent") == L[2]["titre"] and "Passer à cette leçon" in ev("document.getElementById('profStart').textContent"), T + "14. « Leçon suivante » : retour à l'onglet Prof, sur la leçon 2")
t.tap("#profBack"); ok(ev("document.querySelector('#profList li.done .pst').textContent") == "✓" and "1 leçon réussie sur %d" % NB in ev("document.getElementById('profProg').textContent") and "en cours" in ev("document.querySelectorAll('#profList li')[0].textContent"), T + "15. la liste coche la leçon 1 et compte l'avancement")
t.tap("#profList li button", 1)
t.tap("#profStart", wait=900)
ok(vis("profPlay") and "BP_GAUCHE" in scene(), T + "16. d'une leçon à l'autre, « Passer à cette leçon » agit d'un seul toucher")

T = "B. au doigt, aides : "
t.tap("#profHint"); t.tap("#profHint")
ok(ev("document.querySelectorAll('#profHints .hint').length") == 2 and ev("document.getElementById('profHint').disabled") and "Plus d'indice" in ev("document.getElementById('profHint').textContent"), T + "1. deux indices, puis le bouton attend")
t.tap("#profSol"); ok("Confirmer" in ev("document.getElementById('profSol').textContent"), T + "2. « Voir la solution » demande une confirmation")
t.tap("#profSol", wait=900)
ok("C'est ma solution" in msg() and cours()["faites"] == [1] and "// @learnio LAD" in src(), T + "3. la solution du prof réussit, mais ne valide pas la leçon ; elle est montrée en LAD")
t.tap("#profCode", wait=900)
ok(ev("document.querySelectorAll('#atBody .net').length") == 1 and ev("document.querySelectorAll('#atBody .net .lad-el').length") == 2, T + "4. dans l'atelier : un réseau, deux contacts en série")
t.tap("#atClose"); onglet() if not vis("profPlay") else None
t.tap("#profRedo"); t.tap("#profRedo", wait=900)
ok(ev("document.getElementById('profMsg').textContent").startswith("Programmez") and "@reseaux [{\"t\":\"\",\"c\":\"\",\"s\":[],\"o\":[]}]" in src(), T + "5. « Recommencer » (confirmé) remet le programme de départ")
t.tap("#profLang button[data-k=SCL]") if vis("profHome") else None
sm = petits("#profBox"); ok(not sm, T + "6. onglet Prof : aucune cible sous 44 px %s" % sm[:3])
t.tap("#profQuit")
ok(vis("profHome") and "Leçon quittée" in ev("document.getElementById('profProg').textContent") and not vis("atProf"), T + "7. « Quitter la leçon » revient à la liste et le dit")
t.tap("#profLang button[data-k=SCL]")
ok(cours()["lang"] == "SCL", T + "8. le langage du cours se change d'un toucher")
t.pg.reload(); t.pg.wait_for_selector("#deskBtns .push"); t.pg.wait_for_timeout(500); onglet()
ok(ev("document.querySelector('#profLang button[aria-pressed=true]').dataset.k") == "SCL" and ev("document.querySelectorAll('#profList li.done').length") == 1, T + "9. page rechargée : langage et avancement sont gardés")
ok(not t.errs, "au doigt : aucune erreur JavaScript %s" % t.errs[:2])

# ---------- C. Chaque leçon, dans les trois langages ----------
def va(n, lang):
    """Ouvre la leçon n dans le langage donné et la commence."""
    if vis("profPlay") or band(): ev("document.getElementById('profQuit').click()"); t.pg.wait_for_timeout(150)   # une leçon est en cours : on la quitte
    if not vis("profHome"): t.tap("#profBack") if vis("profBack") else onglet()
    if ev("document.querySelector('#profLang button[aria-pressed=true]').dataset.k") != lang: t.tap("#profLang button[data-k=%s]" % lang)
    t.tap("#profList li button", n - 1)
    t.tap("#profStart", wait=250)
    if "Confirmer" in ev("document.getElementById('profStart').textContent"): t.tap("#profStart", wait=250)
    t.pg.wait_for_timeout(500)
def charge(prog):
    """Écrit un programme dans l'onglet Programme et le charge (le prof essaie tout seul)."""
    ev("(p)=>{const s=document.getElementById('src'); s.value=p; s.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('bLoad').click();}", prog); t.pg.wait_for_timeout(450)
ev("localStorage.removeItem('learnio.cours.v1')"); t.pg.reload(); t.pg.wait_for_selector("#deskBtns .push"); t.pg.wait_for_timeout(500); onglet()
conv = {}
for n in range(1, NB + 1):
    T = "C. leçon %d : " % n
    for lang in ("LAD", "FBD", "SCL"):
        va(n, lang)
        ev("document.getElementById('profSol').click(); document.getElementById('profSol').click()"); t.pg.wait_for_timeout(600)
        good = "C'est ma solution" in msg()
        tag = ("// @learnio " + lang) in src() if lang != "SCL" else "// @learnio" not in src()
        conv[(n, lang)] = tag
        ok(good and (tag or "reste écrite en SCL" in msg()), T + "solution en %s : réussie%s" % ("LOG" if lang == "FBD" else lang, "" if tag else " (elle reste en SCL, c'est dit)"))
    # les pièges : chacun reçoit l'explication de la vérification annoncée
    va(n, "SCL")
    bons = 0
    for label, prog in L[n]["pieges"]:
        charge(prog)
        if L[n]["why"][label] in msg() and "pas encore" in msg(): bons += 1
        else: print("   piège mal expliqué :", label, "→", msg()[:120])
    ok(bons == len(L[n]["pieges"]), T + "%d erreurs courantes sur %d reçoivent la bonne explication" % (bons, len(L[n]["pieges"])))
    # après avoir vu la solution, un programme refait par l'élève compte (la solution telle quelle, non)
    ev("document.getElementById('profSol').click(); document.getElementById('profSol').click()"); t.pg.wait_for_timeout(500)
    avant = n in (cours() or {"faites": []})["faites"]
    charge(L[n]["solution"] + "// refait par moi\n")
    ok(not avant and "Bravo" in msg() and n in cours()["faites"] and coches().replace("done", "").strip() == "", T + "un bon programme chargé par l'élève : leçon validée, toutes les vérifications cochées")
ok(all(conv[(n, "LAD")] and conv[(n, "FBD")] for n in range(1, NB + 1)), "C. toutes les solutions se montrent en LAD et en LOG %s" % [k for k, v in conv.items() if not v])
ok(cours()["faites"] == list(range(1, NB + 1)) and "Les %d leçons sont réussies" % NB in (t.tap("#profBack") or ev("document.getElementById('profProg').textContent")), "C. toutes les leçons faites : le cours le dit")

# ---------- D. Avancement enregistré : relu avec prudence ----------
T = "D. avancement : "
for bad, attendu in (('{"lang":"XYZ","faites":[1,"a",1,500,2.5,3]}', ("LAD", 2)), ("pas du json", ("LAD", 0)), ('{"lang":"FBD","faites":"tout"}', ("FBD", 0))):
    ev("(v)=>localStorage.setItem('learnio.cours.v1',v)", bad); t.pg.reload(); t.pg.wait_for_selector("#deskBtns .push"); t.pg.wait_for_timeout(400); onglet()
    got = (ev("document.querySelector('#profLang button[aria-pressed=true]').dataset.k"), ev("document.querySelectorAll('#profList li.done').length"))
    ok(got == attendu, T + "un avancement abîmé (%s) est relu sans erreur : %s" % (bad[:28], got))
# une leçon en cours et un exercice ne se mélangent pas ; un modèle chargé arrête la leçon
va(1, "SCL")
ev("document.getElementById('exoStart').scrollIntoView({block:'center'})"); t.tap("#exoStart"); t.tap("#exoStart", wait=700)
ok(not vis("profPlay") and vis("exoPlay"), T + "commencer un exercice arrête la leçon en cours")
va(1, "SCL"); ok(vis("profPlay") and not vis("exoPlay"), T + "commencer une leçon arrête l'exercice en cours")
ok(not t.errs, "aucune erreur JavaScript %s" % t.errs[:2])
t.close()
print(("ÉCHECS : %d" % len(fails)) if fails else "TOUT PASSE")
sys.exit(1 if fails else 0)
