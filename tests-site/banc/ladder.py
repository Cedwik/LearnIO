import json, sys, collections
from drv import Page
N=int(sys.argv[1]) if len(sys.argv)>1 else 100
with Page() as P:
    P.ev("()=>{document.querySelector('.tabs button[data-tab=lad]').click()}")
    cnt=collections.Counter(); ex={}; skip=0; drawbad=0; drawn=0
    for seed in range(1,N+1):
        r=P.ev("(s)=>__A.caseLadView(s,40)",seed)
        if r.get("skip"): skip+=1; continue
        d=r.get("draw")
        if d:
            drawn+=1
            if d["negs"]!=d["diag"]: drawbad+=1; ex.setdefault("dessin",(seed,d,r["text"]))
        for f in r["findings"]:
            cnt[f["t"]]+=1; ex.setdefault(f["t"],(seed,f,r["text"]))
    print("programmes:",N,"| sautés:",skip,"| dessins vérifiés:",drawn,"| barres obliques ≠ contacts inversés:",drawbad)
    for k,v in cnt.most_common(): print(f"  {v:4d}  {k}")
    for k,(seed,f,text) in ex.items(): print("\n===",k,"graine",seed,json.dumps(f,ensure_ascii=False)[:300]); print(text.split("END_VAR")[1][:500])
    print("erreurs page:",P.errs[:3])
    raise SystemExit(1 if cnt or drawbad or P.errs else 0)
