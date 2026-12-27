# 0.31.0 : sécurité machine, essayée au doigt sur un téléphone simulé, puis à la souris.
#  - porte à verrou : « Porte verrouillée » sur le pupitre, l'appui est refusé et dit pourquoi ; déverrouillée par NOM_DEV, elle s'ouvre ;
#    ouverte, elle se referme toujours ; arrêt d'urgence enfoncé, le verrou la retient même si la sortie est à 1 ;
#  - barrière immatérielle : « Barrière libre » / « Barrière franchie », franchie elle coupe la puissance ;
#  - Édition : la barrière se pose depuis le catalogue (famille Sécurité) ; la fiche change le genre d'un toucher (porte, porte à verrou, barrière) ;
#  - le texte de scène garde l'option ; une scène d'avant (porte sans option) se relit telle quelle ; variables, pannes et câblage connaissent les nouveautés ;
#  - vue 3D : rien ne tombe, la porte à verrou et la barrière s'y dessinent.
import sys, os, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "doigt"))
import commun
commun.U = "http://127.0.0.1:8765/index.html"
from commun import Tel

fails = []
def ok(c, m):
    print(("ok " if c else "KO ") + m, flush=True)
    if not c: fails.append(m)

SC = """learnio-scene 1
grid 12 8
src 0 3 E carton cadence 2500
conv 1 3 E M1
conv 2 3 E
conv 3 3 E
bin 4 3
door 1 2 S PORTE verrou
door 3 2 S BI1 immat
door 5 2 S LIBRE
btn vert BP_DEV
btn rouge BP_VER
lamp vert H_M
aru AU
"""
PROG = """VAR
  DEV : BOOL;
END_VAR
IF BP_DEV THEN DEV := TRUE; END_IF;
IF BP_VER THEN DEV := FALSE; END_IF;
PORTE_DEV := DEV;
M1 := PORTE AND BI1 AND LIBRE;
H_M := M1;
"""
ANCIEN = "learnio-scene 5\nsol 12 8\nconv 1.5 3.5 0 0 M1 long 1\ndoor 2.5 2.5 0 90 PORTE\nbtn vert BP\n"

def essai(t, nom):
    ev = t.ev; T = nom + " : "
    def ouvre(i):
        ev("(i)=>{for(let e=document.getElementById(i);e;e=e.parentElement){ if(e.tagName==='DETAILS') e.open=true; }}", i)
    def scene_txt(txt):
        t.tap("#mEdit"); ouvre("sceneText"); t.pg.fill("#sceneText", txt); t.tap("#applyText"); t.pg.wait_for_timeout(300)
    def prog(txt):
        t.tap("#mSim"); ev("document.querySelector('.tabs button[data-tab=prog]').scrollIntoView({block:'center'})"); t.tap(".tabs button[data-tab=prog]")
        t.src(txt); t.tap("#bLoad"); t.pg.wait_for_timeout(400)
    desk = lambda: ev("[...document.querySelectorAll('#deskBtns .pb')].map(b=>{const u=b.querySelector('button'); return [b.querySelector('.mono').textContent, u.textContent, u.className]})")
    def btn(name):
        return [d for d in desk() if d[0] == name][0]
    def touche(name, wait=450):
        c = ev("(n)=>{const b=[...document.querySelectorAll('#deskBtns .pb')].find(b=>b.querySelector('.mono').textContent===n).querySelector('button'); b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2,r.width,r.height]}", name)
        t.tap_xy(c[0], c[1], wait); return c
    lampe = lambda: ev("document.querySelector('#deskLamps .lamp, #deskLamps [class*=lamp]') ? document.querySelector('#deskLamps .on') !== null : null")
    say = lambda: ev("(()=>{const s=document.getElementById('deskSay'); return s.hidden ? '' : s.textContent})()")
    stored = lambda: ev("localStorage.getItem('learnio.scene.v1')") or ""

    scene_txt(SC)
    ok("verrou" in stored() and "BI1 immat" in stored() and re.search(r"door [\d. ]+ LIBRE\n", stored()) is not None, T + "1. le texte de scène garde « verrou » et « immat », la porte simple reste sans option")
    prog(PROG)
    ok([d[1] for d in desk()[:3]] == ["Porte verrouillée", "Barrière libre", "Porte fermée"] and "locked" in btn("PORTE")[2], T + "2. pupitre : « Porte verrouillée », « Barrière libre », « Porte fermée »")
    ok(lampe() is True, T + "3. tout fermé : M1 tourne (voyant H_M allumé)")
    c = touche("PORTE")
    ok(c[2] >= 44 and c[3] >= 44 and btn("PORTE")[1] == "Porte verrouillée" and "down" not in btn("PORTE")[2] and lampe() is True, T + "4. toucher la porte verrouillée : elle reste fermée, M1 tourne toujours")
    ok("PORTE est verrouillée" in say() and "PORTE_DEV à 1" in say(), T + "5. le pupitre dit pourquoi (« %s »)" % say()[:50])
    touche("BP_DEV", 600)
    ok(btn("PORTE")[1] == "Porte fermée" and "locked" not in btn("PORTE")[2], T + "6. PORTE_DEV à 1 : la porte est déverrouillée (« Porte fermée »)")
    touche("PORTE")
    ok(btn("PORTE")[1] == "Porte ouverte" and "down" in btn("PORTE")[2] and lampe() is False and say() == "", T + "7. elle s'ouvre : M1 s'arrête, le message s'efface")
    touche("BP_VER", 600); touche("PORTE")
    ok(btn("PORTE")[1] == "Porte verrouillée" and lampe() is True, T + "8. verrou retombé, la porte ouverte se referme quand même, puis se verrouille ; M1 repart")
    touche("BP_DEV", 600); touche("AU")
    ok(btn("PORTE")[1] == "Porte verrouillée" and "locked" in btn("PORTE")[2], T + "9. arrêt d'urgence enfoncé : le verrou retient la porte, même sortie à 1")
    touche("PORTE"); ok("down" not in btn("PORTE")[2] and "verrouillée" in say(), T + "10. et l'appui est refusé")
    touche("AU"); ok(btn("PORTE")[1] == "Porte fermée", T + "11. arrêt d'urgence relâché : la porte est de nouveau libre")
    touche("BP_VER", 600)
    c = touche("BI1")
    ok(c[2] >= 44 and c[3] >= 44 and btn("BI1")[1] == "Barrière franchie" and lampe() is False, T + "12. barrière franchie : M1 s'arrête")
    touche("BI1"); ok(btn("BI1")[1] == "Barrière libre" and lampe() is True, T + "13. barrière libérée : M1 repart (ce programme n'a pas de réarmement)")
    touche("LIBRE"); ok(btn("LIBRE")[1] == "Porte ouverte", T + "14. la porte sans verrou s'ouvre comme avant")
    touche("LIBRE")
    # Variables, pannes, câblage
    ev("document.querySelector('.tabs button[data-tab=vars]').scrollIntoView({block:'center'})"); t.tap(".tabs button[data-tab=vars]")
    vt = ev("document.getElementById('tab-vars').textContent")
    ok("PORTE_DEV" in vt and "Déverrouiller la porte" in vt and "Barrière immatérielle (1 libre, 0 franchie)" in vt, T + "15. table des variables : PORTE_DEV et la barrière y sont décrites")
    ft = ev("[...document.querySelectorAll('#tab-fault option, #faultSel option')].map(o=>o.textContent).join(' | ')")
    ok("PORTE_DEV" in ft and "BI1" in ft, T + "16. dépannage : le verrou et la barrière peuvent tomber en panne (%d choix)" % ft.count("|"))
    # Édition : poser une barrière depuis le catalogue, changer le genre dans la fiche
    t.tap("#mEdit"); t.tap("#v2d"); t.pg.wait_for_timeout(300)
    n0 = stored().count("\ndoor ")
    c = ev("(()=>{const b=document.querySelector('#tools button[data-tool=immat]'); if(!b) return null; b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2,r.width,r.height,b.textContent, b.previousElementSibling ? 1 : 0]})()")
    ok(c is not None and "Barrière immatérielle" in c[4] and c[3] >= 43.5, T + "17. catalogue : « Barrière immatérielle » (%s)" % (c and "%dx%d" % (c[2], c[3])))
    grp = ev("(()=>{const b=document.querySelector('#tools button[data-tool=immat]'); let e=b; while(e && e.tagName!=='H3') e=e.previousElementSibling; return e ? e.textContent : ''})()")
    ok(grp == "Sécurité", T + "18. rangée dans la famille « %s », avec la porte" % grp)
    t.tap_xy(c[0], c[1])
    q = ev("(()=>{const cv=document.getElementById('scene'); cv.scrollIntoView({block:'center'}); return cv.learnioPos(8.5,5.5,0)})()")
    t.tap_xy(q[0], q[1], 600)
    s1 = stored()
    ok(s1.count("\ndoor ") == n0 + 1 and re.search(r"door 8\.5 5\.5 0 \d+ BI\d* immat", s1) is not None, T + "19. toucher le sol la pose (« %s »)" % (re.findall(r"door 8\.5[^\n]*", s1) or ["?"])[0])
    t.tap("#tools button[data-tool=sel]"); q = ev("(()=>{const cv=document.getElementById('scene'); cv.scrollIntoView({block:'center'}); return cv.learnioPos(8.5,5.5,0)})()")
    t.tap_xy(q[0], q[1], 500)
    insp = lambda: ev("(()=>{const e=document.getElementById('insp'); return e&&!e.hidden?e.textContent.replace(/\\s+/g,' '):''})()")
    ok("Barrière immatérielle BI" in insp() and "1 barrière libre, 0 franchie" in insp(), T + "20. sa fiche : « %s… »" % insp()[:40])
    def genre(txt):
        c2 = ev("(x)=>{const b=[...document.querySelectorAll('#inspKind button')].find(b=>b.textContent===x); if(!b) return null; b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2,r.width,r.height]}", txt)
        if not c2: return None
        t.tap_xy(c2[0], c2[1], 500); return c2
    c2 = genre("Porte à verrou")
    s2 = stored()
    ok(c2 is not None and c2[3] >= 43.5 and re.search(r"door 8\.5 5\.5 0 \d+ BI\d* verrou", s2) is not None and "_DEV" in insp(), T + "21. un toucher sur « Porte à verrou » change le genre sur place")
    genre("Porte"); s3 = stored()
    ok(re.search(r"door 8\.5 5\.5 0 \d+ BI\d*\n", s3 + "\n") is not None and ev("document.querySelector('#inspKind button[aria-pressed=true]').textContent") == "Porte", T + "22. puis « Porte » : plus d'option dans la scène")
    t.tap("#bUndo"); t.tap("#bUndo"); ok(stored() == s1, T + "23. « Annuler » deux fois : la barrière revient")
    # Une scène d'avant la 0.31
    scene_txt(ANCIEN)
    ok(re.search(r"door 2\.5 2\.5 0 90 PORTE\n", stored()) is not None, T + "24. une scène d'avant (porte sans option) se relit telle quelle")
    t.tap("#mSim"); ok(desk()[0][1] == "Porte fermée", T + "25. et sa porte s'ouvre sans verrou")
    # Vue 3D
    scene_txt(SC); prog(PROG); t.trois_d(); t.pg.wait_for_timeout(1500)
    t.pg.evaluate("document.getElementById('scene3d').scrollIntoView({block:'start'})"); t.pg.wait_for_timeout(400)
    t.pg.screenshot(path="/tmp/s31/%s-3d.png" % nom)
    ok(not t.errs and ev("!!document.querySelector('#scene3d canvas')"), T + "26. vue 3D : rien ne tombe %s" % t.errs[:2])
    touche("BI1"); t.pg.evaluate("document.getElementById('scene3d').scrollIntoView({block:'start'})"); t.pg.wait_for_timeout(500); t.pg.screenshot(path="/tmp/s31/%s-3d-franchie.png" % nom)
    ok(btn("BI1")[1] == "Barrière franchie" and not t.errs, T + "27. en 3D aussi, le pupitre franchit la barrière")
    touche("BI1"); t.tap("#v2d")
    ok(not t.errs and not t.dialogs, T + "28. aucune erreur de page %s %s" % (t.errs[:2], t.dialogs[:2]))

t = Tel(); t.boot(); essai(t, "téléphone"); t.close()
t = Tel(1300, 900); t.boot(); essai(t, "grand écran au doigt"); t.close()
print("TOUT PASSE" if not fails else "ÉCHECS :\n  " + "\n  ".join(fails))
sys.exit(1 if fails else 0)
