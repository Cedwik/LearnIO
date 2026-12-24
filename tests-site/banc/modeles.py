import json
from drv import Page
MODELS=[("tri","tri"),("tri","simple"),("tri","compteur"),("metal","metal"),("variateur","variateur"),("hauteur","hauteur"),("citerne","citerne"),("machines","machines"),("securite","securite")]
bad=0
with Page() as P:
    for sc,ex in MODELS:
        r=P.ev("([s,e])=>__A.modelCase(s,e,6000)",[sc,ex])
        if r.get("skip"): print(ex,"→ sauté :",r["skip"][:120]); continue
        if r.get("bad"): print(f"{ex:10s} déterministe={r['deterministe']} → conversion refusée ({len(r['bad'])} lignes) :", r["bad"][:3]); continue
        bad+=1 if r["findings"] else 0
        print(f"{ex:10s} déterministe={r['deterministe']} réseaux={r['nets']} →", "IDENTIQUE sur 60 s" if not r["findings"] else json.dumps(r["findings"],ensure_ascii=False)[:400])
    print("erreurs page:",P.errs[:3])
raise SystemExit(1 if bad else 0)
