# Banc de l'ouverture TIA : le programme obtenu fait-il la même chose que dans TIA Portal ?
#
# Des réseaux LAD et LOG sont tirés au hasard, écrits comme TIA les exporte (LAD en XML SimaticML et en texte SIMATIC SD, LOG en XML), puis
# ouverts par le site. Un évaluateur de référence, écrit ici d'après la règle de TIA (un réseau est exécuté dans l'ordre : le
# courant d'un nœud est calculé une fois, une sortie écrite est vue par ce qui est évalué ensuite), donne la valeur attendue
# de chaque variable à chaque cycle. Les deux doivent être égales, cycle après cycle.
#
# Usage : tests-site/banc/tia.py [nombre de programmes, 120 par défaut] [graine]
import json, random, sys
from playwright.sync_api import sync_playwright

N = int(sys.argv[1]) if len(sys.argv) > 1 else 120
SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 20261231
U = "http://127.0.0.1:8770/index.html"
ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]

BOOLS = ["A", "B", "C", "D", "X", "Y", "Z", "W"]          # A à D : lues ; X à W : écrites et relues
NUMS = ["N1", "N2", "N3"]

class Reseau:
    """Un réseau : éléments dans l'ordre d'exécution. Chaque élément rend un « fil »."""
    def __init__(self, r, k):
        self.r, self.k, self.el, self.t = r, k, [], 0
    def add(self, kind, **a):
        self.el.append(dict(kind=kind, **a)); return len(self.el) - 1

def tirer(r, k):
    n = Reseau(r, k)
    RAIL = -1
    def serie(src, m, deep):
        for _ in range(m):
            q = r.random()
            if q < .55: src = n.add("contact", i=src, v=r.choice(BOOLS), neg=r.random() < .35)
            elif q < .63: src = n.add("not", i=src)
            elif q < .72: src = n.add("cmp", i=src, op=r.choice(["Eq", "Ne", "Gt", "Ge", "Lt", "Le"]), a=r.choice(NUMS), b=r.choice(NUMS + ["3", "0", "-2"]))
            elif q < .77: src = n.add("pcontact", i=src, v=r.choice(BOOLS[:4]), up=r.random() < .5, m=mem())
            elif q < .80: src = n.add("pbox", i=src, up=r.random() < .5, m=mem())
            elif deep < 2:
                br = [serie(src, r.randint(1, 3), deep + 1) for _ in range(r.randint(2, 3))]
                src = n.add("or", br=br)
            else: src = n.add("contact", i=src, v=r.choice(BOOLS), neg=False)
        return src
    def mem():
        n.t += 1; return "MEM_%d_%d" % (k, n.t)
    def sortie(src):
        q = r.random()
        if q < .38: return n.add("coil", i=src, v=r.choice(BOOLS[4:]), neg=r.random() < .15)
        if q < .52: return n.add("set", i=src, v=r.choice(BOOLS[4:]))
        if q < .66: return n.add("reset", i=src, v=r.choice(BOOLS[4:]))
        if q < .76: return n.add("move", i=src, a=r.choice(NUMS + ["7", "0"]), o=r.choice(NUMS))
        if q < .88: return n.add("math", i=src, op=r.choice(["Add", "Sub"]), a=r.choice(NUMS), b=r.choice(NUMS + ["1", "2"]), o=r.choice(NUMS))
        if q < .94:
            n.t += 1; return n.add("sr", i=src, j=serie(RAIL, r.randint(1, 2), 2), v=r.choice(BOOLS[4:]), rs=r.random() < .5)
        n.t += 1; return n.add("ctu", i=src, r=r.choice(BOOLS[:4]), pv=str(r.randint(1, 4)), inst="CPT_%d_%d" % (k, n.t), q=r.choice(BOOLS[4:]))
    nodes = []
    src = serie(RAIL, r.randint(1, 4), 0); nodes.append(src)
    sortie(src)
    for _ in range(r.randint(0, 3)):  # d'autres branches, à partir d'un nœud déjà évalué
        q = r.random()
        s0 = r.choice(nodes) if q < .85 else RAIL
        if q < .3:
            o = sortie(s0)
            if r.random() < .5: nodes.append(o)  # le courant continue après la sortie (bobine au milieu, ENO, Q)
            continue
        s1 = serie(s0, r.randint(1, 2), 1); nodes.append(s1); sortie(s1)
    return n

# ---- Référence : exécution d'un réseau comme dans TIA ----
def executer(n, V, S):
    val = {-1: True}
    num = lambda x: V[x] if x in V else int(x)
    wrap = lambda x: (x + 32768) % 65536 - 32768
    for i, e in enumerate(n.el):
        k = e["kind"]; en = val[e["i"]] if "i" in e else None
        if k == "contact": v = en and (bool(V[e["v"]]) != e["neg"])
        elif k == "not": v = not en
        elif k == "cmp":
            a, b = num(e["a"]), num(e["b"]); v = en and {"Eq": a == b, "Ne": a != b, "Gt": a > b, "Ge": a >= b, "Lt": a < b, "Le": a <= b}[e["op"]]
        elif k in ("pcontact", "pbox"):
            x = bool(V[e["v"]]) if k == "pcontact" else en; m = S.get(e["m"], False)
            f = (x and not m) if e["up"] else (m and not x); S[e["m"]] = x; v = (en and f) if k == "pcontact" else f
        elif k == "or": v = any(val[b] for b in e["br"])
        else:
            v = en
            if k == "coil": V[e["v"]] = en != e["neg"]
            elif k == "set": V[e["v"]] = True if en else V[e["v"]]
            elif k == "reset": V[e["v"]] = False if en else V[e["v"]]
            elif k == "move":
                if en: V[e["o"]] = num(e["a"])
            elif k == "math":
                if en: V[e["o"]] = wrap(num(e["a"]) + (num(e["b"]) if e["op"] == "Add" else -num(e["b"])))
            elif k == "sr":
                j = val[e["j"]]
                if e["rs"]: V[e["v"]] = True if j else (False if en else V[e["v"]])
                else: V[e["v"]] = False if j else (True if en else V[e["v"]])
                v = V[e["v"]]
            elif k == "ctu":
                c = S.setdefault(e["inst"], [False, 0])
                if en and not c[0]: c[1] += 1
                c[0] = en
                if V[e["r"]]: c[1] = 0
                V[e["q"]] = c[1] >= int(e["pv"]); v = V[e["q"]]
        val[i] = v

# ---- Écriture en XML SimaticML ----
def esc(s): return s.replace("&", "&amp;").replace("<", "&lt;")
def xml(nets, lang="LAD"):
    out = []
    for n in nets:
        P, W, u = [], [], [100]
        def nu(): u[0] += 1; return u[0]
        def acc(v):
            i = nu()
            if v.lstrip("-").isdigit(): P.append('<Access Scope="LiteralConstant" UId="%d"><Constant><ConstantType>Int</ConstantType><ConstantValue>%s</ConstantValue></Constant></Access>' % (i, v))
            else: P.append('<Access Scope="GlobalVariable" UId="%d"><Symbol><Component Name="%s" /></Symbol></Access>' % (i, v))
            return i
        pins, uid = {}, {}
        def wire(src, dst): pins.setdefault(src, []).append(dst)
        ids = []
        def lit(v, part, pin): ids.append((acc(v), part, pin))
        outs = []
        for i, e in enumerate(n.el):
            p = nu(); uid[i] = p; k = e["kind"]; neg = '<Negated Name="operand" />' if e.get("neg") else ''
            if k == "contact": P.append('<Part Name="Contact" UId="%d">%s</Part>' % (p, neg)); wire(e["i"], (p, "in")); lit(e["v"], p, "operand")
            elif k == "not": P.append('<Part Name="Not" UId="%d" />' % p); wire(e["i"], (p, "in"))
            elif k == "cmp": P.append('<Part Name="%s" UId="%d"><TemplateValue Name="SrcType" Type="Type">Int</TemplateValue></Part>' % (e["op"], p)); wire(e["i"], (p, "pre")); lit(e["a"], p, "in1"); lit(e["b"], p, "in2")
            elif k == "pcontact": P.append('<Part Name="%s" UId="%d" />' % ("PContact" if e["up"] else "NContact", p)); wire(e["i"], (p, "in")); lit(e["v"], p, "operand"); lit(e["m"], p, "bit")
            elif k == "pbox": P.append('<Part Name="%s" UId="%d" />' % ("PBox" if e["up"] else "NBox", p)); wire(e["i"], (p, "in")); lit(e["m"], p, "bit")
            elif k == "or":
                P.append('<Part Name="O" UId="%d"><TemplateValue Name="Card" Type="Cardinality">%d</TemplateValue></Part>' % (p, len(e["br"])))
                for j, b in enumerate(e["br"]): wire(b, (p, "in%d" % (j + 1)))
            elif k == "coil": P.append('<Part Name="Coil" UId="%d">%s</Part>' % (p, neg)); wire(e["i"], (p, "in")); lit(e["v"], p, "operand")
            elif k in ("set", "reset"): P.append('<Part Name="%s" UId="%d" />' % ("SCoil" if k == "set" else "RCoil", p)); wire(e["i"], (p, "in")); lit(e["v"], p, "operand")
            elif k == "move": P.append('<Part Name="Move" UId="%d" DisabledENO="true"><TemplateValue Name="Card" Type="Cardinality">1</TemplateValue></Part>' % p); wire(e["i"], (p, "en")); lit(e["a"], p, "in"); outs.append((p, "out1", acc(e["o"])))
            elif k == "math": P.append('<Part Name="%s" UId="%d"><TemplateValue Name="Card" Type="Cardinality">2</TemplateValue><TemplateValue Name="SrcType" Type="Type">Int</TemplateValue></Part>' % (e["op"], p)); wire(e["i"], (p, "en")); lit(e["a"], p, "in1"); lit(e["b"], p, "in2"); outs.append((p, "out", acc(e["o"])))
            elif k == "sr": P.append('<Part Name="%s" UId="%d" />' % ("Rs" if e["rs"] else "Sr", p)); wire(e["i"], (p, "r" if e["rs"] else "s")); wire(e["j"], (p, "s1" if e["rs"] else "r1")); lit(e["v"], p, "operand")
            elif k == "ctu": P.append('<Part Name="CTU" Version="1.0" UId="%d"><Instance Scope="GlobalVariable" UId="%d"><Component Name="%s" /></Instance><TemplateValue Name="value_type" Type="Type">Int</TemplateValue></Part>' % (p, nu(), e["inst"])); wire(e["i"], (p, "cu")); lit(e["r"], p, "R"); lit(e["pv"], p, "PV"); outs.append((p, "Q", acc(e["q"])))
        PO = {"move": "eno", "math": "eno", "sr": "q", "ctu": "Q"}
        for s, ds in pins.items():
            a = "<Powerrail />" if s == -1 else '<NameCon UId="%d" Name="%s" />' % (uid[s], PO.get(n.el[s]["kind"], "out"))
            W.append('<Wire UId="%d">%s%s</Wire>' % (nu(), a, "".join('<NameCon UId="%d" Name="%s" />' % d for d in ds)))
        for a, p, pin in ids: W.append('<Wire UId="%d"><IdentCon UId="%d" /><NameCon UId="%d" Name="%s" /></Wire>' % (nu(), a, p, pin))
        for p, pin, a in outs: W.append('<Wire UId="%d"><NameCon UId="%d" Name="%s" /><IdentCon UId="%d" /></Wire>' % (nu(), p, pin, a))
        out.append('<SW.Blocks.CompileUnit ID="%x" CompositionName="CompileUnits"><AttributeList><NetworkSource><FlgNet xmlns="http://www.siemens.com/automation/Openness/SW/NetworkSource/FlgNet/v4"><Parts>%s</Parts><Wires>%s</Wires></FlgNet></NetworkSource><ProgrammingLanguage>%s</ProgrammingLanguage></AttributeList></SW.Blocks.CompileUnit>' % (n.k + 10, "".join(P), "".join(W), lang))
    return '<?xml version="1.0" encoding="utf-8"?><Document><Engineering version="V18" /><SW.Blocks.OB ID="0"><AttributeList><Interface><Sections xmlns="http://www.siemens.com/automation/Openness/SW/Interface/v5"><Section Name="Temp" /></Sections></Interface><Name>Main</Name><Number>1</Number><ProgrammingLanguage>%s</ProgrammingLanguage><SecondaryType>ProgramCycle</SecondaryType></AttributeList><ObjectList>%s</ObjectList></SW.Blocks.OB></Document>' % (lang, "".join(out))

def fbd(nets):
    """Les mêmes réseaux dessinés en logigramme : contacts et comparaisons deviennent des portes &, un NOT inverse la broche qu'il alimente."""
    out = []
    for n in nets:
        P, W, u = [], [], [100]
        def nu(): u[0] += 1; return u[0]
        def acc(v):
            i = nu()
            if v.lstrip("-").isdigit(): P.append('<Access Scope="LiteralConstant" UId="%d"><Constant><ConstantType>Int</ConstantType><ConstantValue>%s</ConstantValue></Constant></Access>' % (i, v))
            else: P.append('<Access Scope="GlobalVariable" UId="%d"><Symbol><Component Name="%s" /></Symbol></Access>' % (i, v))
            return i
        pins, ids, outs, uid = {}, [], [], {}
        def amont(i):  # source réelle et inversion, à travers les NOT
            neg = False
            while i != -1 and n.el[i]["kind"] == "not": neg = not neg; i = n.el[i]["i"]
            return i, neg
        def rail(): return acc("ALWAYS")
        def relier(i, p, pin, negs):
            s, neg = amont(i)
            if neg: negs.append(pin)
            if s == -1: ids.append((rail(), p, pin))
            else: pins.setdefault(s, []).append((p, pin))
        for i, e in enumerate(n.el):
            k = e["kind"]
            if k == "not": continue
            p = nu(); uid[i] = p; negs = []; body = ""
            neg = lambda: "".join('<Negated Name="%s" />' % x for x in negs)
            def porte(entrees):  # & : le courant d'avant, et ce qui s'ajoute
                P.append('<Part Name="A" UId="%d"><TemplateValue Name="Card" Type="Cardinality">%d</TemplateValue>%s</Part>' % (p, entrees, neg()))
            if k == "contact":
                relier(e["i"], p, "in1", negs); ids.append((acc(e["v"]), p, "in2"))
                if e["neg"]: negs.append("in2")
                porte(2)
            elif k == "cmp":
                c = nu(); P.append('<Part Name="%s" UId="%d"><TemplateValue Name="SrcType" Type="Type">Int</TemplateValue></Part>' % (e["op"], c)); ids.append((acc(e["a"]), c, "in1")); ids.append((acc(e["b"]), c, "in2"))
                relier(e["i"], p, "in1", negs); W.append('<Wire UId="%d"><NameCon UId="%d" Name="out" /><NameCon UId="%d" Name="in2" /></Wire>' % (nu(), c, p)); porte(2)
            elif k == "pcontact":
                c = nu(); P.append('<Part Name="%s" UId="%d" />' % ("PBox" if e["up"] else "NBox", c)); ids.append((acc(e["v"]), c, "in")); ids.append((acc(e["m"]), c, "bit"))
                relier(e["i"], p, "in1", negs); W.append('<Wire UId="%d"><NameCon UId="%d" Name="out" /><NameCon UId="%d" Name="in2" /></Wire>' % (nu(), c, p)); porte(2)
            elif k == "pbox": relier(e["i"], p, "in", negs); ids.append((acc(e["m"]), p, "bit")); P.append('<Part Name="%s" UId="%d">%s</Part>' % ("PBox" if e["up"] else "NBox", p, neg()))
            elif k == "or":
                for j, b in enumerate(e["br"]): relier(b, p, "in%d" % (j + 1), negs)
                P.append('<Part Name="O" UId="%d"><TemplateValue Name="Card" Type="Cardinality">%d</TemplateValue>%s</Part>' % (p, len(e["br"]), neg()))
            else:
                nom, broche = {"coil": ("Coil", "in"), "set": ("SCoil", "in"), "reset": ("RCoil", "in"), "move": ("Move", "en"), "math": (e.get("op"), "en"), "sr": ("Rs" if e.get("rs") else "Sr", "r" if e.get("rs") else "s"), "ctu": ("CTU", "CU")}[k]
                relier(e["i"], p, broche, negs)
                if k in ("coil", "set", "reset", "sr"): ids.append((acc(e["v"]), p, "operand"))
                if k == "coil" and e["neg"]: negs.append("operand")
                if k == "sr": relier(e["j"], p, "s1" if e["rs"] else "r1", negs)
                if k == "move": ids.append((acc(e["a"]), p, "in")); outs.append((p, "out1", acc(e["o"])))
                if k == "math": ids.append((acc(e["a"]), p, "in1")); ids.append((acc(e["b"]), p, "in2")); outs.append((p, "out", acc(e["o"])))
                if k == "ctu": ids.append((acc(e["r"]), p, "R")); ids.append((acc(e["pv"]), p, "PV")); outs.append((p, "Q", acc(e["q"]))); body = '<Instance Scope="GlobalVariable" UId="%d"><Component Name="%s" /></Instance>' % (nu(), e["inst"])
                P.append('<Part Name="%s" UId="%d">%s%s</Part>' % (nom, p, body, neg()))
        PO = {"move": "eno", "math": "eno", "sr": "q", "ctu": "Q"}
        for s, ds in pins.items(): W.append('<Wire UId="%d"><NameCon UId="%d" Name="%s" />%s</Wire>' % (nu(), uid[s], PO.get(n.el[s]["kind"], "out"), "".join('<NameCon UId="%d" Name="%s" />' % d for d in ds)))
        for a, p, pin in ids: W.append('<Wire UId="%d"><IdentCon UId="%d" /><NameCon UId="%d" Name="%s" /></Wire>' % (nu(), a, p, pin))
        for p, pin, a in outs: W.append('<Wire UId="%d"><NameCon UId="%d" Name="%s" /><IdentCon UId="%d" /></Wire>' % (nu(), p, pin, a))
        out.append("<Parts>%s</Parts><Wires>%s</Wires>" % ("".join(P), "".join(W)))
    x = xml([Reseau(None, n.k) for n in nets], "FBD")
    for o in out: x = x.replace("<Parts></Parts><Wires></Wires>", o, 1)
    return x.replace('<Component Name="ALWAYS" />', '<Component Name="AlwaysTRUE" />')

# ---- Écriture en SIMATIC SD ----
def sd(nets):
    o = ['{ S7_PreferredLanguage := "LAD"; S7_Version := "0.1" }', 'ORGANIZATION_BLOCK "Main"']
    for n in nets:
        o += ['    { S7_Language := "LAD" }', '    NETWORK']
        w = lambda i: "wire#powerrail" if i == -1 else "wire#w%d" % i
        for i, e in enumerate(n.el):
            k = e["kind"]; v = lambda x: x if x.lstrip("-").isdigit() else '"%s"' % x
            if k == "or":
                for b in e["br"]: o.append('        RUNG %s\n        END_RUNG wire#w%d' % (w(b), i))
                continue
            t = {"contact": lambda: ('I_Contact( %s )' if e.get("neg") else 'Contact( %s )') % v(e["v"]), "not": lambda: "Not()",
                 "cmp": lambda: '{ S7_Templates := "SrcType := Int" }\n %s_Contact( in1 := %s, in2 := %s )' % (e["op"].upper(), v(e["a"]), v(e["b"])),
                 "pcontact": lambda: '%s_Contact( operand := %s, bit := %s )' % ("P" if e["up"] else "N", v(e["v"]), v(e["m"])),
                 "pbox": lambda: '%s_Trig( %s )' % ("P" if e["up"] else "N", v(e["m"])),
                 "coil": lambda: ('I_Coil( %s )' if e.get("neg") else 'Coil( %s )') % v(e["v"]), "set": lambda: 'S_Coil( %s )' % v(e["v"]), "reset": lambda: 'R_Coil( %s )' % v(e["v"]),
                 "move": lambda: 'Move( in := %s, out1 => %s )' % (v(e["a"]), v(e["o"])), "math": lambda: '{ S7_Templates := "SrcType := Int" } %s( in1 := %s, in2 := %s, out => %s )' % (e["op"], v(e["a"]), v(e["b"]), v(e["o"])),
                 "sr": lambda: '%s( operand := %s, %s := %s )' % ("Rs" if e["rs"] else "Sr", v(e["v"]), "s1" if e["rs"] else "r1", w(e["j"])),
                 "ctu": lambda: '"%s".CTU( r := %s, pv := %s, q => %s, cv => )' % (e["inst"], v(e["r"]), e["pv"], v(e["q"]))}[k]()
            last = k in ("coil", "set", "reset", "move", "math", "sr", "ctu")
            used = any(x.get("i") == i or x.get("j") == i or i in x.get("br", []) for x in n.el)
            o.append('        RUNG %s\n            %s\n        END_RUNG%s' % (w(e["i"]), t, "" if last and not used else " wire#w%d" % i))
        o.append('    END_NETWORK')
    return "\n".join(o + ['END_ORGANIZATION_BLOCK', ''])

TAGS = "<?xml version='1.0'?><Tagtable name='T'>" + "".join("<Tag type='Bool' addr='%%M%d.%d'>%s</Tag>" % (20 + i // 8, i % 8, b) for i, b in enumerate(BOOLS)) + "".join("<Tag type='Int' addr='%%MW%d'>%s</Tag>" % (40 + 2 * i, b) for i, b in enumerate(NUMS)) + "</Tagtable>"

OUVRE = """async ([nom, txt, tags]) => {
  const L = window.__L, enc = new TextEncoder();
  L.X.tia_begin();
  if (!L.tiaPut(nom, enc.encode(txt)) || !L.tiaPut('tags.xml', enc.encode(tags))) return { err: 'lecture' };
  if (L.X.tia_open(0) !== 0) return { err: L.out() };
  const r = L.tiaClean(L.out()); L.tiaR(r); const todo = [], p = L.tiaBuild(todo), t = L.atBuild(p).text;
  const [ok, msg] = L.send(L.X.load, t);
  return { ok, msg: ok ? '' : msg, bad: r.blocks.flatMap((b) => b.bad.map((x) => x.w)), nets: p.blocks.find((b) => b.kind === 'OB').nets.length, text: t };
}"""
TOURNE = """(tours) => {
  const L = window.__L, res = []; L.X.set_run(1);
  const lire = () => { L.X.vars_dump(); const v = {}; L.out().split('\\n').forEach((l) => { const f = l.split('\\t'); if (f.length > 2) v[f[0]] = f[2]; }); return v; };
  for (const w of tours) { for (const n in w) { const [ok, m] = L.send((k) => L.X.var_write(k, 0), n + '=' + w[n]); if (!ok) return { err: n + ' : ' + m }; } L.X.step(10); res.push(lire()); }
  return { res };
}"""

def main():
    r = random.Random(SEED); ecarts = 0; refus = 0; nn = 0; nout = 0
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
        pg = b.new_context(service_workers="block").new_page(); pg.set_default_timeout(60000)
        pg.goto(sys.argv[3] if len(sys.argv) > 3 else U); pg.wait_for_function("window.__L"); pg.evaluate("window.__L.pause(true)")
        for t in range(N):
            nets = [tirer(r, k) for k in range(r.randint(1, 5))]
            tours = [{**{v: int(r.random() < .5) for v in BOOLS[:4]}, **({r.choice(NUMS): r.randint(-3, 9)} if r.random() < .4 else {})} for _ in range(12)]
            for nom, txt in (("Main.xml", xml(nets)), ("Main.s7dcl", sd(nets)), ("Main-FBD.xml", fbd(nets))):
                o = pg.evaluate(OUVRE, [nom, txt, TAGS]); nn += len(nets)
                if o.get("err") or not o.get("ok") or o["bad"]:
                    refus += 1; print("REFUS", t, nom, o.get("err") or o.get("msg") or o["bad"])
                    if refus < 3: open("/tmp/learnio-banc/refus-%d-%s" % (t, nom), "w").write(txt)
                    continue
                nout += o["nets"]
                # Référence : seules les variables du programme obtenu existent (les autres ne servent pas)
                V = {v: False for v in BOOLS}; V.update({v: 0 for v in NUMS}); S = {}
                decl = [v for v in BOOLS + NUMS if ("  %s AT" % v) in o["text"] or ("  %s :" % v) in o["text"]]
                att, ecr = [], []
                for w in tours:
                    w2 = {k: v for k, v in w.items() if k in decl}; ecr.append(w2)
                    for k, v in w2.items(): V[k] = v if k in NUMS else bool(v)
                    for n in nets: executer(n, V, S)
                    att.append({k: int(V[k]) for k in decl})
                x = pg.evaluate(TOURNE, ecr)
                if x.get("err"): ecarts += 1; print("ESSAI", t, nom, x["err"]); continue
                for c, (a, got) in enumerate(zip(att, x["res"])):
                    d = {k: (a[k], got.get(k)) for k in a if str(a[k]) != str(got.get(k))}
                    if d:
                        ecarts += 1; print("ECART", t, nom, "cycle", c, d)
                        if ecarts < 4: open("/tmp/learnio-banc/ecart-%d-%s" % (t, nom), "w").write(txt + "\n\n" + o["text"] + "\n" + json.dumps([n.el for n in nets], indent=1))
                        break
        b.close()
    print("tia : %d programmes, %d réseaux TIA -> %d réseaux ; %d écarts, %d refus" % (N * 3, nn, nout, ecarts, refus))
    sys.exit(1 if ecarts or refus else 0)

main()
