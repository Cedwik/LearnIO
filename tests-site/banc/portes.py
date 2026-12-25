# Changement direct d'une porte du logigramme : & (ET), >=1 (OU), X (OU exclusif).
# Pour chaque réseau tiré au hasard, une porte est changée ; le dessin d'avant (boîte renommée à la main), le dessin
# d'après et le modèle d'après doivent avoir la même table de vérité. Un refus n'est admis que si un NOT est en jeu.
import json, sys, collections
from drv import Page
N=int(sys.argv[1]) if len(sys.argv)>1 else 150
with Page() as P:
    cnt=collections.Counter(); ex={}; done=0; refused=collections.Counter(); skipped=0; pairs=collections.Counter(); wrong=0; wrongSeen=0; refNot=0
    for seed in range(1,4*N+1):
        r=P.ev("(s)=>__A.caseGate(s)",seed)
        if r.get("skip"): skipped+=1; continue
        for f in r["findings"]:
            cnt[f["t"]]+=1
            if f["t"] not in ex: ex[f["t"]]=(seed,f,r.get("net"),r.get("from"),r.get("to"))
        if r.get("refused"):
            refused[r["refused"][:70]]+=1
            continue
        if "wrongSeen" in r:
            done+=1; pairs[r["from"]+" → "+r["to"]]+=1; wrong+=1; wrongSeen+= 1 if r["wrongSeen"] else 0
    print("réseaux:",4*N,"| sans porte:",skipped,"| portes changées:",done,"| refus:",sum(refused.values()))
    print("  changements:", ", ".join(f"{k} {v}" for k,v in sorted(pairs.items())))
    for k,v in refused.most_common(): print(f"  refus {v:4d} : {k}")
    print("  sensibilité : une autre porte que celle demandée est vue",wrongSeen,"fois sur",wrong)
    for k,v in cnt.most_common(): print(f"  {v:4d}  {k}")
    for k,(seed,f,net,a,b) in ex.items():
        print("\n=== exemple:",k,"| graine",seed,"|",a,"→",b); print(json.dumps(f,ensure_ascii=False)[:500]); print("réseau:",json.dumps(net,ensure_ascii=False)[:700])
    print("erreurs page:",P.errs[:3])
    ok = not cnt and not P.errs and done>=N and len(pairs)==6 and wrongSeen>=0.9*wrong
    raise SystemExit(0 if ok else 1)
