import json
from drv import Page
CASES={
 "drapeau à un coup (IF M0 THEN M0 := FALSE; L1 := TRUE)": "IF B0 THEN M0 := TRUE; END_IF;\nIF M0 THEN\n  M0 := FALSE;\n  L1 := TRUE;\nEND_IF;\nIF B1 THEN L1 := FALSE; END_IF;\n",
 "drapeau à un coup avec calcul": "IF B0 AND NOT M1 THEN M0 := TRUE; END_IF;\nM1 := B0;\nIF M0 THEN\n  M0 := FALSE;\n  N0 := N0 + 1;\nEND_IF;\n",
 "trois sorties, la deuxième écrit la condition": "IF B0 THEN M0 := TRUE; END_IF;\nIF M0 THEN\n  L1 := TRUE;\n  M0 := FALSE;\n  L2 := TRUE;\nEND_IF;\nIF B1 THEN L1 := FALSE; L2 := FALSE; END_IF;\n",
 "bascule": "M0 := NOT M0;\nL0 := M0;\n",
 "ELSIF / ELSE": "IF B0 THEN L0 := TRUE; ELSIF B1 THEN L1 := TRUE; ELSE L2 := TRUE; END_IF;\nIF B2 THEN L0 := FALSE; L1 := FALSE; L2 := FALSE; END_IF;\n",
 "IF imbriqués et affectation": "IF B0 THEN\n  IF B1 THEN L0 := B2 OR B3; ELSE L1 := NOT B2; END_IF;\nELSE\n  L2 := B4 AND B5;\nEND_IF;\n",
 "temporisation et son résultat": "T1(IN := B0 AND NOT B1, PT := T#50MS);\nL0 := T1.Q;\nIF T1.Q THEN N0 := N0 + 1; END_IF;\n",
 "compteur": "C1(CU := B0, R := B7, PV := 3);\nL0 := C1.Q;\nN0 := C1.CV;\n",
 "marche / arrêt du modèle Tri": "IF B0 THEN M0 := TRUE; END_IF;\nIF B1 THEN M0 := FALSE; END_IF;\nIF B2 AND B3 AND M0 THEN M1 := TRUE; END_IF;\nIF B4 THEN M1 := FALSE; END_IF;\nL0 := M1;\nL1 := M0 AND NOT M1 AND B3;\nL2 := M0;\n",
 "condition simple, sortie = condition (IF L0 THEN L0 := FALSE; M2 := TRUE)": "L0 := B0;\nIF L0 THEN\n  L0 := FALSE;\n  M2 := TRUE;\nEND_IF;\nL3 := M2;\n",
}
# OU exclusif : converti en logigramme (porte X) ; refusé, avec la raison, vers le schéma à contacts
XCASES={
 "OU exclusif simple": "L0 := B0 XOR B1;\n",
 "OU exclusif à trois entrées": "L0 := B0 XOR B1 XOR B2;\n",
 "priorités : OR, XOR, AND": "L0 := B0 OR B1 XOR B2 AND B3;\nL1 := (B0 OR B1) XOR (B2 AND NOT B3);\n",
 "NOT d'un OU exclusif": "L0 := NOT (B0 XOR B1);\nL1 := NOT (B0 AND B1 XOR B2);\n",
 "OU exclusif dans un IF / ELSE": "IF B0 XOR B1 THEN L0 := TRUE; ELSE L0 := FALSE; L1 := B2; END_IF;\n",
 "OU exclusif en entrée d'une temporisation": "T1(IN := B0 XOR B1, PT := T#50MS);\nL0 := T1.Q;\n",
 "va-et-vient": "IF B0 XOR B1 XOR M0 THEN L0 := TRUE; END_IF;\nIF B2 THEN L0 := FALSE; END_IF;\nM0 := B3;\n",
}
bad=0
with Page() as P:
    decl=P.ev("()=>__A.SCL_DECL")
    for name,body in XCASES.items():
        r=P.ev("([t])=>__A.caseScl(5,150,t,'FBD')",[decl+body])
        if r.get("skip") or r.get("bad"): bad+=1; print("DÉFAUT : non converti en LOG :",name,r.get("skip") or r.get("bad")); continue
        if r["findings"] or not r.get("xors"): bad+=1; print("DÉFAUT (LOG) :",name,json.dumps(r["findings"][:1],ensure_ascii=False)[:300],"portes X :",r.get("xors"))
        else: print("identique en LOG, portes X :",r["xors"],":",name)
        r=P.ev("([t])=>__A.caseScl(5,150,t,'LAD')",[decl+body])
        why=" ".join(r.get("bad") or [])
        if "XOR (OU exclusif) n'existe pas en schéma à contacts" not in why: bad+=1; print("DÉFAUT : XOR non refusé vers le LAD :",name,why[:200])
    for name,body in CASES.items():
        r=P.ev("([t])=>__A.caseScl(5,150,t)",[decl+body])
        if r.get("skip"): print("??",name,r["skip"]); continue
        if r.get("bad"): print("refusé (reste en SCL) :",name,"→",r["bad"][:2]); continue
        if r["findings"]:
            bad+=1; print("DÉFAUT :",name); print("   ",json.dumps(r["findings"][0],ensure_ascii=False)[:300]); print("    texte produit :"); print("      "+"\n      ".join(l for l in r["p2"].split("BEGIN")[1].split("\n") if l and not l.startswith("// @")))
        else: print("identique :",name)
raise SystemExit(1 if bad else 0)
