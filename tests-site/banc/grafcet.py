import json, sys, collections
from drv import Page
N=int(sys.argv[1]) if len(sys.argv)>1 else 200
with Page() as P:
    cnt=collections.Counter(); ex={}; skip=collections.Counter()
    for seed in range(1,N+1):
        r=P.ev("(s)=>__A.caseGraf(s,150)",seed)
        if r.get("skip"): skip[r["skip"][:60]]+=1; continue
        for f in r["findings"]:
            cnt[f["t"]]+=1; ex.setdefault(f["t"],(seed,f,r["graf"],r.get("text","")))
    print("GRAFCET au hasard:",N,"| sautés:",dict(skip))
    for k,v in cnt.most_common(): print(f"  {v:4d}  {k}")
    for k,(seed,f,g,text) in ex.items(): print("\n===",k,"graine",seed,json.dumps(f,ensure_ascii=False)[:500]); print(json.dumps(g,ensure_ascii=False)[:700]); print(text[:1200])
    print("erreurs page:",P.errs[:3])
    raise SystemExit(1 if cnt or P.errs else 0)
