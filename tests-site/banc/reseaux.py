import json, sys, collections
from drv import Page
N=int(sys.argv[1]) if len(sys.argv)>1 else 60
mode=sys.argv[2] if len(sys.argv)>2 else 'disp'
with Page() as P:
    cnt=collections.Counter(); ex={}; nib=0; pfbad=0
    for seed in range(1,N+1):
        r=P.ev("([s,m])=>{const o=__A.caseNets(s,m,60); return {f:o.findings, nib:o.notInBranch||0, badPF:o.badPF, nets:o.nets, text:o.text};}",[seed,mode])
        nib+=r["nib"]; pfbad+= 1 if r["badPF"] else 0
        for f in r["f"]:
            cnt[f["t"]]+=1
            if f["t"] not in ex: ex[f["t"]]=(seed,f,r["nets"],r["text"])
    print("cas:",N,"mode:",mode,"| réseaux avec NOT en branche (information):",nib)
    for k,v in cnt.most_common(): print(f"  {v:4d}  {k}")
    for k,(seed,f,nets,text) in ex.items():
        print("\n=== exemple:",k,"| graine",seed); print(json.dumps(f,ensure_ascii=False)[:600])
        nk=f.get("net")
        if nk is not None: print("réseau:",json.dumps(nets[nk],ensure_ascii=False)[:700])
        else: print(text[:1500])
    print("erreurs page:",P.errs[:3])
    raise SystemExit(1 if cnt or P.errs else 0)
