import json, sys, collections
from drv import Page
N=int(sys.argv[1]) if len(sys.argv)>1 else 100
LANG=sys.argv[3] if len(sys.argv)>3 else 'LAD'  # FBD : programmes avec des XOR, convertis en logigramme
with Page() as P:
    cnt=collections.Counter(); bad=collections.Counter(); ex=[]; skip=collections.Counter(); conv=0; xors=0
    for seed in range(1,N+1):
        r=P.ev("([s,l])=>__A.caseScl(s,120,null,l)",[seed,LANG])
        if r.get("skip"): skip[r["skip"][:70]]+=1; continue
        if r.get("bad"):
            for w in set(r["bad"]): bad[w[:60]]+=1
            continue
        conv+=1; xors+=r.get("xors",0)
        for f in r["findings"]:
            cnt[f["t"]]+=1
            if len(ex)<int(sys.argv[2]) if len(sys.argv)>2 else len(ex)<4: ex.append((seed,f,r["p1"],r.get("p2","")))
    print("programmes:",N,"| convertis:",conv,"| refusés à la conversion:",sum(1 for _ in [0])*0+ (N-conv-sum(skip.values())),"| origine invalide:",sum(skip.values()))
    for k,v in skip.most_common(6): print("   origine refusée:",v,k)
    for k,v in bad.most_common(12): print(f"   refus {v:4d}  {k}")
    print("DÉFAUTS:")
    for k,v in cnt.most_common(): print(f"  {v:4d}  {k}")
    for seed,f,p1,p2 in ex:
        print("\n=== graine",seed,json.dumps(f,ensure_ascii=False)[:400]); print("--- origine"); print(p1.split("END_VAR")[1].strip()[:900]); print("--- converti"); print(p2.split("BEGIN")[1][:1600] if "BEGIN" in p2 else p2[:900])
    if LANG=='FBD': print("portes X dans les programmes convertis :",xors)
    for k in bad:
        if k.startswith("DÉFAUT"): cnt[k]+=bad[k]
    print("erreurs page:",P.errs[:3])
    raise SystemExit(1 if cnt or P.errs or (LANG=='FBD' and xors<N//4) else 0)
