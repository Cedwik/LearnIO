# Balayage au doigt : dans chaque écran et chaque mode, toucher chaque commande visible et relever
#  - celles qui ne font rien (boutons morts),
#  - celles qu'on ne peut pas atteindre (hors écran, recouvertes),
#  - celles qui sont trop petites pour le doigt (moins de 44 px).
# Usage : python3 balayage.py [partie/nombre de parties] [mot]   ex. « 1/2 » puis « 2/2 », l'une après l'autre ; « 1/1 TIA » pour les seuls écrans dont le nom contient TIA
import sys, os, json, collections
from commun import *
PART,NPART=(int(x) for x in (sys.argv[1] if len(sys.argv)>1 else "1/1").split("/"))

def part_xy(t, i=None):
    """Centre à l'écran d'une pièce posée du plan 2D (un capteur, sinon la première)."""
    return t.ev("(()=>{const sc=JSON.parse(__D.scene()); const p=sc.parts.find(q=>q.x!=null&&q.t==='sens')||sc.parts.find(q=>q.x!=null); const cv=document.getElementById('scene'); cv.scrollIntoView({block:'center'}); const s=cv.learnioPos(p.x,p.y,0); return [s[0],s[1]]})()")
def part3d_xy(t):
    return t.ev("(()=>{const sc=JSON.parse(__D.scene()); const p=sc.parts.find(q=>q.x!=null&&q.t==='bin')||sc.parts.find(q=>q.x!=null); const h=document.getElementById('scene3d'); h.scrollIntoView({block:'center'}); const s=h.learnioPos3d(p.x,p.y,0.3); return [s[0],s[1]]})()")
def onglet(name):
    def f(t): t.tap(f".tabs button[data-tab={name}]")
    return f
def edition2d(t): t.tap("#mEdit"); t.tap("#v2d")
def edition2d_piece(t): edition2d(t); p=part_xy(t); t.tap_xy(p[0],p[1])
def edition3d(t): t.tap("#mEdit"); t.trois_d()
def edition3d_piece(t): edition3d(t); p=part3d_xy(t); t.tap_xy(p[0],p[1],500)
def forcage(t):
    onglet("watch")(t)
    for n in ("S1","M1"):
        t.pg.fill("#wAdd",n); t.tap("#wAddBtn")
def grafcet(t):
    onglet("graf")(t); t.tap("#grafAdd"); t.tap("#grafAdd")
def exercice(t): onglet("exo")(t); t.tap("#exoStart")
def atelier(lang, pick=None, n=0):
    def f(t):
        t.src(prog(lang)); t.tap("#atOpen2",wait=900)
        if pick: t.tap("#atBody .net "+pick, n)
    return f
def atelier_scl(t): t.src(SCL); t.tap("#atOpen2",wait=900)
def atelier_tags(t): atelier("LAD")(t); t.ev("(()=>{const b=[...document.querySelectorAll('#atTree button, .at-tree button')].find(x=>x.textContent.includes('Variables API')); b.click();})()"); t.pg.wait_for_timeout(400)
def atelier_nouveau(t): atelier("LAD")(t); t.ev("(()=>{const b=[...document.querySelectorAll('#atTree button, .at-tree button')].find(x=>x.textContent.includes('Ajouter un nouveau bloc')); b.click();})()"); t.pg.wait_for_timeout(400)
def atelier_iface(t): atelier("LAD")(t); t.tap("#atIface summary")
def agrandi(t): t.tap("#fsPanel")
def prof_lecon(t): onglet("exo")(t); t.tap("#profList li button", 0)
def prof_cours(t): prof_lecon(t); t.tap("#profStart"); t.tap("#profStart", wait=900)
def prof_avis(t): prof_cours(t); t.tap("#profGo", wait=600)
def prof_atelier(t): prof_cours(t); t.tap("#profCode", wait=900)
def menu_piece(t):
    p=part_xy(t); t.appui_long(p[0],p[1])   # au doigt : appui long
def arrivees(t): t.tap(".srcpanel summary")
def grafcet_ouvert(t): grafcet(t); t.tap("#grafTr0_0 input.cond"); t.tap(".gr-pick:not([hidden]) button[data-v=S1]"); t.tap(".gr-pick:not([hidden]) button[data-v=S2]")
def menu_element(t):
    atelier("LAD")(t); t.ev("(()=>{const g=document.querySelector('#atBody .net .lad-el'); const b=g.getBoundingClientRect(); g.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:b.left+20,clientY:b.top+20}));})()"); t.pg.wait_for_timeout(400)

def modes(t):  # l'usine « Modes de marche » : écran opérateur, alarmes, blocs de données
    t.ev("(()=>{const m=document.getElementById('model'); m.value='modes'; const l=document.getElementById('loadModel'); l.click(); l.click();})()"); t.pg.wait_for_timeout(700)
def ecran_alarme(page):
    def f(t):
        modes(t); t.ev("(()=>{const b=[...document.querySelectorAll('#desk button')].find(b=>/ARU/.test((b.getAttribute('aria-label')||'')+b.parentNode.textContent)); b.click();})()"); t.pg.wait_for_timeout(400)
        t.tap(".hmi-tabs [data-tab=%s]"%page)
    return f
def ecran_edition(t): modes(t); t.tap("#mEdit"); t.tap("#v2d")
def atelier_donnees(sel):
    def f(t): modes(t); t.tap("#atOpen2",wait=900); t.ev("(s)=>document.querySelector('#atTree [data-d=\""+sel+"\"]').click()",""); t.pg.wait_for_timeout(400)
    return f

def tia(t): onglet("prog")(t); t.tap("#tiaIn")
def tia_rapport(t):  # un bloc d'exemple et une table de variables : compte rendu, choix des entrées et des sorties
    ex=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","core","tests","tia")
    tia(t); t.pg.set_input_files("#tiaInp",[os.path.join(ex,"ligne.scl"),os.path.join(ex,"variables.xml"),os.path.join(ex,"moteur.xml")]); t.pg.wait_for_timeout(700)

CONTEXTES=[
 ("Accueil (simulation, plan 2D)", lambda t: None),
 ("Vue 3D (simulation)", lambda t: t.trois_d()),
 ("Édition, plan 2D", edition2d),
 ("Édition, plan 2D, une pièce choisie", edition2d_piece),
 ("Édition, vue 3D", edition3d),
 ("Édition, vue 3D, une pièce choisie", edition3d_piece),
 ("Onglet Ladder", onglet("lad")),
 ("Onglet GRAFCET, trois étapes", grafcet),
 ("Onglet GRAFCET, une condition ouverte", grafcet_ouvert),
 ("Arrivées de caisses dépliées", arrivees),
 ("Onglet Chronogramme", onglet("chrono")),
 ("Onglet Variables", onglet("vars")),
 ("Onglet Table de forçage, deux lignes", forcage),
 ("Onglet Dépannage", onglet("fault")),
 ("Onglet Prof : les leçons et les exercices", onglet("exo")),
 ("Prof, une leçon ouverte", prof_lecon),
 ("Prof, leçon en cours", prof_cours),
 ("Prof, leçon en cours, avec son avis", prof_avis),
 ("Atelier pendant une leçon", prof_atelier),
 ("Exercice en cours", exercice),
 ("Onglet Câblage", onglet("wire")),
 ("Onglet Aide", onglet("help")),
 ("Programme agrandi", agrandi),
 ("Menu d'une pièce", menu_piece),
 ("Atelier, bloc LAD", atelier("LAD")),
 ("Atelier, LAD, un contact choisi", atelier("LAD",".lad-el",1)),
 ("Atelier, LAD, une comparaison choisie", atelier("LAD",".lad-el",3)),
 ("Atelier, LAD, une bobine choisie", atelier("LAD",".lad-out",0)),
 ("Atelier, LAD, une temporisation choisie", atelier("LAD",".lad-out",1)),
 ("Atelier, LAD, un fil choisi", atelier("LAD",".ins-hit",1)),
 ("Atelier, bloc LOG", atelier("FBD")),
 ("Atelier, LOG, une porte choisie", atelier("FBD",".fbd-box",0)),
 ("Atelier, bloc SCL", atelier_scl),
 ("Atelier, variables API", atelier_tags),
 ("Atelier, nouveau bloc", atelier_nouveau),
 ("Atelier, interface du bloc", atelier_iface),
 ("Atelier, menu d'un élément", menu_element),
 ("Écran opérateur, commandes", modes),
 ("Écran opérateur, alarmes", ecran_alarme("al")),
 ("Écran opérateur, journal", ecran_alarme("jr")),
 ("Édition, écran opérateur", ecran_edition),
 ("Atelier, bloc de données", atelier_donnees("dbs:1")),
 ("Atelier, type de données", atelier_donnees("types:0")),
 ("Ouvrir un programme TIA", tia),
 ("Ouvrir un programme TIA, compte rendu", tia_rapport),
]
SAUTER=lambda c: (c["tag"]=="A") or ("push" in c.get("cls","")) or ("hmi-b" in c.get("cls","")) # liens vers l'extérieur ; boutons-poussoirs (essayés à part, tenus)
sig=lambda c: c["k"]+"|"+c["txt"]
t=Tel(); vus=set(); morts=[]; actuels=[]; caches=[]; petits=[]; total=0; defauts_ctx=[]
def prepare(setup):
    t.dialogs.clear(); t.boot(); setup(t); t.pg.wait_for_timeout(250)
SEULS=sys.argv[2] if len(sys.argv)>2 else ""  # pour n'essayer que les écrans dont le nom contient ce mot
if SEULS:  # les commandes de la page, sous la fenêtre essayée, ne comptent pas
    prepare(onglet("prog"))
    vus.update(sig(x) for x in t.ev("__CTL(['body'])"))
for ci,(nom,setup) in enumerate(CONTEXTES):
    if SEULS and SEULS not in nom: continue
    try: prepare(setup)
    except Exception as e:
        defauts_ctx.append((nom,str(e)[:160])); print(f"\n### {nom} : IMPOSSIBLE À OUVRIR : {str(e)[:160]}",flush=True); continue
    ctl=t.ev("__CTL(['body'])")
    for x in ctl: x["cls"]=t.ev("(k)=>{const e=__AT(k); return e?e.className.toString():''}",x["k"])
    nouveaux=[x for x in ctl if sig(x) not in vus]
    for x in nouveaux: vus.add(sig(x))
    if ci % NPART != PART-1: continue
    print(f"\n### {nom} : {len(nouveaux)} commandes nouvelles",flush=True)
    sale=False
    for x in nouveaux:
        if SAUTER(x): continue
        total+=1
        if sale:
            try: prepare(setup)
            except Exception as e: print("   (écran impossible à rouvrir :",str(e)[:100],")"); break
            sale=False
        aim=t.ev("__AIM",x["k"])
        lib=f"« {x['txt']} » [{x['w']}x{x['h']}]"
        if aim.get("gone"): caches.append((nom,lib,"a disparu en rouvrant l'écran")); continue
        if aim.get("off"): caches.append((nom,lib,"reste hors de l'écran")); print("   HORS ÉCRAN",lib,flush=True); continue
        if aim.get("cover"): caches.append((nom,lib,"recouvert par "+aim["cover"])); print("   RECOUVERT",lib,"par",aim["cover"],flush=True); continue
        if x["tag"]!="SELECT" and x["type"] not in ("checkbox","radio","range") and (aim["w"]<44 or aim["h"]<44): petits.append((nom,lib))
        a=t.fp(); t.pg.wait_for_timeout(350); b2=t.fp(); t.pg.wait_for_timeout(350); b3=t.fp()
        masque=set(ecarts(a,b2))|set(ecarts(b2,b3))
        nd=len(t.dialogs)
        if x["tag"]=="SELECT":
            t.ev("(k)=>{const e=__AT(k); const o=[...e.options].find(o=>!o.disabled&&o.value!==e.value); if(o){e.value=o.value; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));}}",x["k"])
        elif x["type"]=="range":
            t.ev("(k)=>{const e=__AT(k); e.value=(Number(e.value)===Number(e.max))?e.min:e.max; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));}",x["k"])
        else:
            t.tap_xy(aim["x"],aim["y"],wait=0)
        t.pg.wait_for_timeout(550)
        try: c2=t.fp()
        except Exception as e:
            sale=True; continue   # la page a changé d'adresse ou s'est rechargée : c'est un effet
        ch=ecarts(b3,c2,masque)
        if len(t.dialogs)>nd: ch.append("dialogue")
        if not ch and x.get("cur"): actuels.append((nom,lib))   # le choix déjà en place d'un groupe : normal
        elif not ch:
            morts.append((nom,lib,x["k"])); print("   SANS EFFET",lib,x["k"],flush=True)
        else: sale=True
print("\n==================== BILAN (partie %d/%d) ===================="%(PART,NPART))
print("commandes touchées :",total)
print("choix déjà en place (normal) :",len(actuels))
print("sans effet :",len(morts)); [print("  -",n,"|",l,"|",k) for n,l,k in morts]
print("inatteignables :",len(caches)); [print("  -",n,"|",l,"|",w) for n,l,w in caches]
print("plus petites que 44 px :",len(petits)); [print("  -",n,"|",l) for n,l in petits]
print("écrans impossibles à ouvrir :",len(defauts_ctx)); [print("  -",n,"|",e) for n,e in defauts_ctx]
print("erreurs JavaScript :",len(t.errs),t.errs[:5])
json.dump({"morts":morts,"actuels":actuels,"caches":caches,"petits":petits,"ctx":defauts_ctx,"errs":t.errs[:20],"total":total},open(f"/tmp/balayage-{PART}.json","w"),ensure_ascii=False)
t.close()
sys.exit(1 if (morts or caches or petits or defauts_ctx or t.errs) else 0)
