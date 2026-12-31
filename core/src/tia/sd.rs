//! Lecture des textes de TIA Portal : « SIMATIC SD » (.s7dcl, avec ses textes .s7res) et sources externes (.scl, .db, .udt).

use super::graph::{Graph, Part, Src};
use super::lex::{lex, K, T};
use super::{Block, Body, Db, Idx, Kind, MTy, Member, Net, Opnd, Project, Sec, Seg, TypeDef};
use std::collections::HashMap;

/// Textes d'un .s7res (YAML très simple) : identifiant → texte, le français d'abord, puis l'anglais, puis le premier.
pub fn texts(src: &str, base: &str, out: &mut HashMap<(String, String), String>) {
    let (mut id, mut rank) = (String::new(), 0);
    for l in src.lines().take(100_000) {
        let t = l.trim();
        if let Some(v) = t.strip_prefix("- id:").or_else(|| t.strip_prefix("id:")) {
            id = v.trim().trim_matches(['"', '\'']).to_string();
            rank = 0;
            continue;
        }
        let Some((k, v)) = t.split_once(':') else { continue };
        let k = k.trim_start_matches('-').trim();
        if id.is_empty() || k.len() < 2 || k.len() > 6 || !k.chars().all(|c| c.is_ascii_alphabetic() || c == '-') {
            continue;
        }
        let v = v.trim();
        let v = if v.len() > 1 && (v.starts_with('"') && v.ends_with('"') || v.starts_with('\'') && v.ends_with('\'')) { &v[1..v.len() - 1] } else { v };
        let r = if k.to_lowercase().starts_with("fr") { 3 } else if k.to_lowercase().starts_with("en") { 2 } else { 1 };
        if r > rank && !v.is_empty() {
            out.insert((base.to_string(), id.clone()), v.replace("\\n", " ").replace("\\\"", "\""));
            rank = r;
        }
    }
}

struct S<'a> {
    src: &'a str,
    t: Vec<T>,
    i: usize,
    base: &'a str,
    texts: &'a HashMap<(String, String), String>,
    notes: Vec<String>,
}
type Attrs = Vec<(String, String)>;

fn get<'b>(a: &'b Attrs, k: &str) -> &'b str {
    a.iter().find(|x| x.0.eq_ignore_ascii_case(k)).map(|x| x.1.as_str()).unwrap_or("")
}

pub fn read(src: &str, base: &str, texts: &HashMap<(String, String), String>, p: &mut Project) -> Result<usize, String> {
    let mut s = S { src, t: lex(src)?, i: 0, base, texts, notes: Vec::new() };
    let mut n = 0;
    let mut at: Attrs = Vec::new();
    loop {
        match s.k().clone() {
            K::Eof => break,
            K::P("{") => at = s.pragma(),
            K::Id(w) => {
                match w.to_uppercase().as_str() {
                    "FUNCTION" => p.blocks.push(s.block(Kind::Fc, &at)?),
                    "FUNCTION_BLOCK" => p.blocks.push(s.block(Kind::Fb, &at)?),
                    "ORGANIZATION_BLOCK" => p.blocks.push(s.block(Kind::Ob, &at)?),
                    "DATA_BLOCK" => p.dbs.push(s.db()?),
                    "TYPE" => p.types.push(s.ty_def()?),
                    _ => {
                        s.i += 1;
                        continue;
                    }
                }
                n += 1;
                at = Vec::new();
            }
            _ => s.i += 1,
        }
    }
    p.notes.append(&mut s.notes);
    if n == 0 {
        return Err("aucun bloc reconnu : ce fichier ne vient pas d'un export de TIA Portal".into());
    }
    Ok(n)
}

impl S<'_> {
    fn k(&self) -> &K {
        &self.t[self.i.min(self.t.len() - 1)].k
    }
    fn ka(&self, n: usize) -> &K {
        &self.t[(self.i + n).min(self.t.len() - 1)].k
    }
    fn is(&self, p: &str) -> bool {
        matches!(self.k(), K::P(x) if *x == p)
    }
    fn eat(&mut self, p: &str) -> bool {
        let r = self.is(p);
        if r {
            self.i += 1;
        }
        r
    }
    fn kw(&self, w: &str) -> bool {
        matches!(self.k(), K::Id(x) if x.eq_ignore_ascii_case(w))
    }
    fn eat_kw(&mut self, w: &str) -> bool {
        let r = self.kw(w);
        if r {
            self.i += 1;
        }
        r
    }
    fn err<X>(&self, m: &str) -> Result<X, String> {
        Err(format!("ligne {} : {}", self.t[self.i.min(self.t.len() - 1)].line, m))
    }
    fn name(&mut self) -> Result<String, String> {
        match self.k().clone() {
            K::Id(n) | K::Quo(n) if !n.is_empty() => {
                self.i += 1;
                Ok(n)
            }
            _ => self.err("nom attendu"),
        }
    }
    /// `{ Cle := "valeur"; Cle2 := 'valeur' }`
    fn pragma(&mut self) -> Attrs {
        let mut out = Vec::new();
        self.i += 1;
        while !self.is("}") && *self.k() != K::Eof {
            let key = match self.k() {
                K::Id(n) | K::Quo(n) => n.clone(),
                _ => {
                    self.i += 1;
                    continue;
                }
            };
            self.i += 1;
            if self.eat(":=") {
                let v = match self.k() {
                    K::Id(v) | K::Quo(v) => v.clone(),
                    K::Lit(v) => v.trim_matches('\'').to_string(),
                    _ => String::new(),
                };
                if !self.is("}") {
                    self.i += 1;
                }
                out.push((key, v));
            }
        }
        self.eat("}");
        out
    }
    fn text(&self, id: &str) -> String {
        self.texts.get(&(self.base.to_string(), id.to_string())).cloned().unwrap_or_else(|| if id.starts_with("MLC_") { String::new() } else { id.to_string() })
    }
    /// En-tête d'une source : TITLE = ..., VERSION : 0.1, AUTHOR : x, attributs, NON_RETAIN. Rend le titre.
    fn head(&mut self) -> String {
        let mut title = String::new();
        loop {
            if self.is("{") {
                let from = self.i;
                let a = self.pragma();
                if a.iter().any(|x| x.0.eq_ignore_ascii_case("S7_Language") || x.0.to_uppercase().starts_with("S7_NETWORK")) {
                    self.i = from; // l'en-tête du premier réseau, dans un bloc sans variable
                    return title;
                }
                continue;
            }
            let K::Id(w) = self.k().clone() else { return title };
            match w.to_uppercase().as_str() {
                "TITLE" => {
                    let l = self.t[self.i].line;
                    let a = self.t[self.i].end;
                    let e = self.src[a..].find('\n').map(|k| a + k).unwrap_or(self.src.len());
                    title = self.src[a..e].trim().trim_start_matches('=').trim().trim_matches(['"', '\'']).to_string();
                    while self.t[self.i].line == l && *self.k() != K::Eof {
                        self.i += 1;
                    }
                }
                "VERSION" | "AUTHOR" | "FAMILY" | "NAME" if matches!(self.ka(1), K::P(":")) => {
                    self.i += 2;
                    let l = self.t[self.i.min(self.t.len() - 1)].line;
                    while self.t[self.i].line == l && !matches!(self.k(), K::Eof | K::P("{") | K::P(";")) && !self.section() && !self.kw("BEGIN") && !self.kw("STRUCT") {
                        self.i += 1;
                    }
                    self.eat(";");
                }
                "NON_RETAIN" | "RETAIN" | "KNOW_HOW_PROTECT" | "STANDARD" | "UNLINKED" | "READ_ONLY" => self.i += 1,
                _ => return title,
            }
        }
    }
    fn section(&self) -> bool {
        matches!(self.k(), K::Id(w) if matches!(w.to_uppercase().as_str(), "VAR" | "VAR_INPUT" | "VAR_OUTPUT" | "VAR_IN_OUT" | "VAR_TEMP" | "VAR_CONSTANT" | "CONST"))
    }
    /// Commentaire « // ... » en bout de ligne, après la position `a` du texte.
    fn tail(&self, a: usize) -> String {
        let l = self.src[a..].lines().next().unwrap_or("");
        l.find("//").map(|k| l[k + 2..].trim().to_string()).unwrap_or_default()
    }
    fn members(&mut self, end: &str, depth: usize) -> Result<Vec<Member>, String> {
        if depth > 12 {
            return self.err("structures imbriquées trop profondément");
        }
        let mut out = Vec::new();
        while !self.kw(end) {
            if *self.k() == K::Eof {
                return self.err(&format!("« {} » manquant", end));
            }
            if self.is(";") {
                self.i += 1;
                continue;
            }
            if self.is("{") {
                self.pragma();
                continue;
            }
            let mut names = vec![self.name()?];
            loop {
                if self.is("{") {
                    self.pragma();
                } else if self.eat(",") {
                    names.push(self.name()?);
                } else {
                    break;
                }
            }
            let view = self.eat_kw("AT");
            if view {
                self.name()?;
            }
            if !self.eat(":") {
                return self.err("« : » attendu dans une déclaration");
            }
            let ty = self.ty(depth)?;
            if self.is("{") {
                self.pragma();
            }
            let mut init = String::new();
            if self.eat(":=") {
                let a = self.t[self.i].at;
                while !self.is(";") && *self.k() != K::Eof {
                    self.i += 1;
                }
                init = self.src[a..self.t[self.i].at].trim().to_string();
            }
            let e = self.t[self.i].end;
            self.eat(";");
            let cmt = self.tail(e);
            if view {
                self.notes.push(format!("« {} » : une vue AT sur une autre variable n'est pas reprise.", names[0]));
                continue;
            }
            for name in names {
                out.push(Member { name, ty: ty.clone(), init: init.clone(), cmt: cmt.clone() });
            }
        }
        self.i += 1;
        self.eat(";");
        Ok(out)
    }
    fn ty(&mut self, depth: usize) -> Result<MTy, String> {
        if self.is("{") {
            self.pragma();
        }
        match self.k().clone() {
            K::Quo(n) => {
                self.i += 1;
                Ok(MTy::Named(n))
            }
            K::Id(w) => {
                self.i += 1;
                let u = w.to_uppercase();
                if u == "STRUCT" {
                    return Ok(MTy::Struct(self.members("END_STRUCT", depth + 1)?));
                }
                if u == "ARRAY" && self.eat("[") {
                    let a = self.t[self.i].at;
                    while !self.is("]") && *self.k() != K::Eof {
                        self.i += 1;
                    }
                    let dims = self.src[a..self.t[self.i].at].to_string();
                    self.eat("]");
                    self.eat_kw("OF");
                    let mut t = self.ty(depth + 1)?;
                    for d in dims.split(',').rev() {
                        let mut it = d.split("..").map(|x| x.trim().parse::<i32>());
                        match (it.next(), it.next()) {
                            (Some(Ok(x)), Some(Ok(y))) if y >= x => t = MTy::Array(x, y, Box::new(t)),
                            _ => return Ok(MTy::Base(format!("ARRAY[{}]", dims))),
                        }
                    }
                    return Ok(t);
                }
                if self.eat("[") {
                    while !self.eat("]") && *self.k() != K::Eof {
                        self.i += 1;
                    }
                }
                Ok(MTy::Base(u))
            }
            _ => self.err("type attendu"),
        }
    }
    fn ty_def(&mut self) -> Result<TypeDef, String> {
        self.i += 1;
        let name = self.name()?;
        self.eat(":");
        self.head();
        if !self.eat_kw("STRUCT") {
            return self.err("« STRUCT » attendu dans ce type de données");
        }
        let f = self.members("END_STRUCT", 1)?;
        self.eat_kw("END_TYPE");
        Ok(TypeDef { name, f })
    }
    fn db(&mut self) -> Result<Db, String> {
        self.i += 1;
        let mut d = Db { name: self.name()?, of: None, fields: Vec::new(), sets: Vec::new() };
        loop {
            self.head();
            if self.section() {
                self.i += 1;
                while self.eat_kw("RETAIN") || self.eat_kw("NON_RETAIN") || self.eat_kw("DB_SPECIFIC") {}
                d.fields.extend(self.members("END_VAR", 1)?);
            } else if self.eat_kw("STRUCT") {
                d.fields.extend(self.members("END_STRUCT", 1)?);
            } else {
                break;
            }
        }
        if !self.kw("BEGIN") && !self.kw("END_DATA_BLOCK") && matches!(self.k(), K::Id(_) | K::Quo(_)) {
            d.of = Some(self.name()?);
            self.eat(";");
        }
        self.eat_kw("BEGIN");
        while !self.kw("END_DATA_BLOCK") {
            if *self.k() == K::Eof {
                return self.err("« END_DATA_BLOCK » manquant");
            }
            if matches!(self.k(), K::Id(_) | K::Quo(_)) {
                if let Opnd::Var { path, .. } = self.path(false)? {
                    if self.eat(":=") {
                        let a = self.t[self.i].at;
                        while !self.is(";") && *self.k() != K::Eof {
                            self.i += 1;
                        }
                        d.sets.push((path, self.src[a..self.t[self.i].at].trim().to_string()));
                    }
                }
                continue;
            }
            self.i += 1;
        }
        self.i += 1;
        Ok(d)
    }
    fn block(&mut self, kind: Kind, at: &Attrs) -> Result<Block, String> {
        self.i += 1;
        let name = self.name()?;
        let end = match kind {
            Kind::Fc => "END_FUNCTION",
            Kind::Fb => "END_FUNCTION_BLOCK",
            Kind::Ob => "END_ORGANIZATION_BLOCK",
        };
        let mut secs = Vec::new();
        if self.eat(":") {
            let t = self.ty(0)?;
            if t != MTy::Base("VOID".into()) {
                secs.push((Sec::Ret, Member { name: "Ret_Val".into(), ty: t, init: String::new(), cmt: String::new() }));
            }
        }
        // Les attributs d'une source sont après le nom ; ceux du SIMATIC SD avant le bloc
        let t2 = self.head();
        while self.section() {
            let K::Id(w) = self.k().clone() else { break };
            self.i += 1;
            let mut s = match w.to_uppercase().as_str() {
                "VAR_INPUT" => Sec::In,
                "VAR_OUTPUT" => Sec::Out,
                "VAR_IN_OUT" => Sec::InOut,
                "VAR_TEMP" => Sec::Temp,
                "VAR_CONSTANT" | "CONST" => Sec::Const,
                _ => Sec::Stat,
            };
            loop {
                if self.eat_kw("CONSTANT") {
                    s = Sec::Const;
                } else if !(self.eat_kw("RETAIN") || self.eat_kw("NON_RETAIN") || self.eat_kw("DB_SPECIFIC")) {
                    break;
                }
            }
            for m in self.members("END_VAR", 1)? {
                secs.push((s, m));
            }
        }
        let lang = get(at, "S7_PreferredLanguage").to_string();
        let mut b = Block {
            kind,
            name,
            event: get(at, "S7_EventClass").to_string(),
            number: get(at, "S7_BlockNumber").parse().unwrap_or(0),
            title: if t2.is_empty() { self.text(get(at, "S7_BlockTitle")) } else { t2 },
            cmt: self.text(get(at, "S7_BlockComment")),
            lang: if lang.is_empty() { "SCL".into() } else { lang },
            secs,
            nets: Vec::new(),
        };
        self.eat_kw("BEGIN");
        let mut na: Attrs = Vec::new();
        while !self.kw(end) {
            if *self.k() == K::Eof {
                return self.err(&format!("« {} » manquant pour le bloc « {} »", end, b.name));
            }
            if self.is("{") {
                na = self.pragma();
                continue;
            }
            if self.eat_kw("NETWORK") {
                let l = get(&na, "S7_Language");
                if l.is_empty() && get(at, "S7_PreferredLanguage").is_empty() {
                    // « NETWORK » sans langage : une source en liste d'instructions (.awl)
                    self.raw("NETWORK");
                    b.lang = "STL".into();
                    b.nets.push(Net { title: String::new(), cmt: String::new(), body: Body::Other("réseau en LIST (AWL)".into()) });
                    self.awl_end(end);
                    continue;
                }
                let l = if l.is_empty() { b.lang.clone() } else { l.to_string() };
                if get(at, "S7_PreferredLanguage").is_empty() && !l.eq_ignore_ascii_case("SCL") {
                    b.lang = l.clone(); // langage du bloc non donné : celui de ses réseaux
                }
                let mut net = Net { title: self.text(get(&na, "S7_NetworkTitle")), cmt: self.text(get(&na, "S7_NetworkComment")), body: Body::Empty };
                if l.eq_ignore_ascii_case("SCL") {
                    let t = self.raw("END_NETWORK");
                    if !t.trim().is_empty() {
                        net.body = Body::Scl(t);
                    }
                } else {
                    let from = self.i;
                    match self.ladder() {
                        Ok(g) if g.parts.is_empty() && g.why.is_none() => {}
                        Ok(g) => net.body = Body::Graph(g),
                        Err(e) => {
                            // Le réseau n'est pas lisible : il est signalé, et la lecture reprend au suivant
                            self.i = from;
                            self.raw("END_NETWORK");
                            net.body = Body::Other(e);
                        }
                    }
                }
                self.eat_kw("END_NETWORK");
                b.nets.push(net);
                na = Vec::new();
                continue;
            }
            // Bloc SCL : tout le corps d'un coup
            let t = self.raw(end);
            b.nets.push(Net { title: String::new(), cmt: String::new(), body: Body::Scl(t) });
        }
        self.i += 1;
        self.eat(";");
        Ok(b)
    }
    /// Source en LIST : les réseaux n'ont pas de mot de fin ; si l'on est allé trop loin, on revient à la fin du bloc.
    fn awl_end(&mut self, end: &str) {
        let mut k = self.i.min(self.t.len() - 1);
        while k > 0 {
            k -= 1;
            match &self.t[k].k {
                K::Id(w) if w.eq_ignore_ascii_case(end) => self.i = k,
                K::Id(w) if w.eq_ignore_ascii_case("NETWORK") => return,
                _ => {}
            }
        }
    }
    /// Texte tel quel jusqu'au mot `end` (non compris).
    fn raw(&mut self, end: &str) -> String {
        let a = if self.i == 0 { 0 } else { self.t[self.i - 1].end };
        while !self.kw(end) && *self.k() != K::Eof {
            self.i += 1;
        }
        self.src[a..self.t[self.i].at].to_string()
    }

    fn path(&mut self, local: bool) -> Result<Opnd, String> {
        path(&self.t, &mut self.i, local)
    }
    fn operand(&mut self) -> Result<Opnd, String> {
        match self.k().clone() {
            K::Lit(v) => {
                self.i += 1;
                Ok(Opnd::Lit(v))
            }
            K::Addr(a) => {
                self.i += 1;
                Ok(Opnd::Addr(a))
            }
            K::P("-") | K::P("+") => {
                let neg = self.is("-");
                self.i += 1;
                match self.k().clone() {
                    K::Lit(v) => {
                        self.i += 1;
                        Ok(Opnd::Lit(if neg { format!("-{}", v) } else { v }))
                    }
                    _ => self.err("nombre attendu"),
                }
            }
            K::P("#") => {
                self.i += 1;
                self.path(true)
            }
            K::Id(w) if w.eq_ignore_ascii_case("true") || w.eq_ignore_ascii_case("false") => {
                self.i += 1;
                Ok(Opnd::Lit(w.to_uppercase()))
            }
            K::Id(_) | K::Quo(_) => self.path(false),
            _ => self.err("opérande attendu"),
        }
    }

    /// Réseau LAD ou FBD : RUNG ... END_RUNG, jusqu'à END_NETWORK (non compris).
    fn ladder(&mut self) -> Result<Graph, String> {
        let mut g = Graph::default();
        let mut nodes: HashMap<String, usize> = HashMap::new();
        fn node(g: &mut Graph, nodes: &mut HashMap<String, usize>, w: &str) -> usize {
            *nodes.entry(w.to_string()).or_insert_with(|| {
                g.parts.push(Part { name: "@node".into(), ..Part::default() });
                g.parts.len() - 1
            })
        }
        while !self.kw("END_NETWORK") {
            if *self.k() == K::Eof {
                return self.err("« END_NETWORK » manquant");
            }
            if self.is("{") {
                self.pragma();
                continue;
            }
            if !self.eat_kw("RUNG") {
                return self.err("écriture non reconnue dans ce réseau (« RUNG » attendu)");
            }
            let mut cur = Src::Open;
            let mut first = true;
            let mut tpl: Attrs = Vec::new();
            let mut last: Option<usize> = None;
            while !self.kw("END_RUNG") {
                match self.k().clone() {
                    K::Eof => return self.err("« END_RUNG » manquant"),
                    K::P("{") => {
                        // Gabarits (type des données) : avant l'instruction, ou juste après elle
                        let a = templates(self.pragma());
                        if a.is_empty() {
                            continue;
                        }
                        match last {
                            Some(k) if g.parts[k].tpl.is_empty() && (self.kw("END_RUNG") || matches!(self.k(), K::Wire(_))) => g.parts[k].tpl = a,
                            _ => tpl = a,
                        }
                        continue;
                    }
                    K::Wire(w) => {
                        self.i += 1;
                        if w == "powerrail" {
                            cur = Src::Rail;
                        } else {
                            let n = node(&mut g, &mut nodes, &w);
                            if !first {
                                g.parts[n].ins.push(("in".into(), cur));
                            }
                            cur = Src::Out(n, "out".into());
                        }
                    }
                    K::Id(w) if w.eq_ignore_ascii_case("not") && !matches!(self.ka(1), K::P("(")) => {
                        self.i += 1;
                        if first {
                            let o = self.operand()?;
                            cur = Src::Op(o);
                        }
                        g.parts.push(Part { name: "Not".into(), ins: vec![("in".into(), cur)], ..Part::default() });
                        cur = Src::Out(g.parts.len() - 1, "out".into());
                    }
                    K::P(";") => self.i += 1,
                    _ => {
                        // Instruction : NOM( ... ), instance.NOM( ... ), "Bloc"( ... ), #instance( ... ) ; ou une variable seule (FBD)
                        let direct = matches!(self.k(), K::Id(_)) && matches!(self.ka(1), K::P("("));
                        let (mut name, mut inst) = (String::new(), None);
                        if direct {
                            name = self.name()?;
                        } else {
                            let o = self.operand()?;
                            if self.is(".") {
                                self.i += 1;
                                name = self.name()?;
                                inst = Some(o);
                            } else if self.is("(") {
                                inst = Some(o);
                            } else if first {
                                cur = Src::Op(o);
                                first = false;
                                continue;
                            } else {
                                return self.err("écriture non reconnue dans ce réseau");
                            }
                        }
                        let (mut part, pin, pout) = shape(&name);
                        part.inst = inst;
                        part.tpl = std::mem::take(&mut tpl);
                        self.eat("(");
                        let me = g.parts.len();
                        if !matches!(cur, Src::Open) {
                            part.ins.push((pin.into(), cur));
                        }
                        g.parts.push(part);
                        while !self.eat(")") {
                            if self.eat(",") || self.eat(";") {
                                continue;
                            }
                            if self.is("{") {
                                let a = templates(self.pragma());
                                g.parts[me].tpl.extend(a);
                                continue;
                            }
                            let named = matches!(self.k(), K::Id(_) | K::Quo(_)) && matches!(self.ka(1), K::P(":=") | K::P("=>"));
                            let (mut key, mut out) = ("operand".to_string(), false);
                            if named {
                                key = self.name()?.to_lowercase();
                                out = self.is("=>");
                                self.i += 1;
                                if self.is(",") || self.is(")") {
                                    continue; // paramètre laissé vide
                                }
                            } else if g.parts[me].name.ends_with("Box") {
                                key = "bit".into(); // P_Trig( #memoire )
                            }
                            let neg = self.eat_kw("NOT");
                            if let K::Wire(w) = self.k().clone() {
                                self.i += 1;
                                let mut s = if w == "powerrail" { Src::Rail } else { Src::Out(node(&mut g, &mut nodes, &w), "out".into()) };
                                if out {
                                    if let Src::Out(n, _) = s {
                                        g.parts[n].ins.push(("in".into(), Src::Out(me, key)));
                                    }
                                    continue;
                                }
                                if neg {
                                    g.parts.push(Part { name: "Not".into(), ins: vec![("in".into(), s)], ..Part::default() });
                                    s = Src::Out(g.parts.len() - 1, "out".into());
                                }
                                g.parts[me].ins.push((key, s));
                                continue;
                            }
                            let o = self.operand()?;
                            if out {
                                g.parts[me].outs.push((key, o));
                            } else {
                                if neg {
                                    g.parts[me].neg.push(key.clone());
                                }
                                g.parts[me].ins.push((key, Src::Op(o)));
                            }
                        }
                        cur = Src::Out(me, pout.into());
                        last = Some(me);
                    }
                }
                first = false;
            }
            self.i += 1;
            if let K::Wire(w) = self.k().clone() {
                self.i += 1;
                let n = node(&mut g, &mut nodes, &w);
                g.parts[n].ins.push(("in".into(), cur));
            }
            if g.parts.len() > super::graph::MAX_PARTS {
                return self.err("réseau trop grand");
            }
        }
        Ok(g)
    }
}

/// « S7_Templates := "SrcType := Int, DestType := Real" », ou les gabarits écrits directement.
fn templates(a: Attrs) -> Attrs {
    let mut out = Vec::new();
    for (k, v) in a {
        if k.eq_ignore_ascii_case("S7_Templates") {
            for x in v.split([',', ';']) {
                if let Some((n, t)) = x.split_once(":=") {
                    out.push((n.trim().to_string(), t.trim().to_string()));
                }
            }
        } else if !k.to_uppercase().starts_with("S7_") {
            out.push((k, v));
        }
    }
    out
}

/// Nom d'une instruction du texte → même modèle que le XML : (élément, broche d'arrivée du courant, broche de départ)
fn shape(name: &str) -> (Part, &'static str, &'static str) {
    let u = name.to_uppercase();
    let mut p = Part::default();
    let (n, a, b): (&str, &str, &str) = match u.as_str() {
        "" => ("Call", "en", "eno"),
        "CONTACT" => ("Contact", "in", "out"),
        "I_CONTACT" => {
            p.neg.push("operand".into());
            ("Contact", "in", "out")
        }
        "COIL" => ("Coil", "in", "out"),
        "I_COIL" => {
            p.neg.push("operand".into());
            ("Coil", "in", "out")
        }
        "S_COIL" => ("SCoil", "in", "out"),
        "R_COIL" => ("RCoil", "in", "out"),
        "P_COIL" => ("PCoil", "in", "out"),
        "N_COIL" => ("NCoil", "in", "out"),
        "NOT" => ("Not", "in", "out"),
        "P_TRIG" => ("PBox", "in", "out"),
        "N_TRIG" => ("NBox", "in", "out"),
        "P_CONTACT" => ("PContact", "in", "out"),
        "N_CONTACT" => ("NContact", "in", "out"),
        "EQ_CONTACT" | "EQ" => ("Eq", "pre", "out"),
        "NE_CONTACT" | "NE" => ("Ne", "pre", "out"),
        "GT_CONTACT" | "GT" => ("Gt", "pre", "out"),
        "GE_CONTACT" | "GE" => ("Ge", "pre", "out"),
        "LT_CONTACT" | "LT" => ("Lt", "pre", "out"),
        "LE_CONTACT" | "LE" => ("Le", "pre", "out"),
        "INRANGE" | "IN_RANGE" => ("InRange", "pre", "out"),
        "OUTRANGE" | "OUT_RANGE" => ("OutRange", "pre", "out"),
        "A" | "AND" => ("A", "in1", "out"),
        "O" | "OR" => ("O", "in1", "out"),
        "X" | "XOR" => ("X", "in1", "out"),
        "SR" => ("Sr", "s", "q"),
        "RS" => ("Rs", "r", "q"),
        "TON" | "TOF" | "TP" | "TONR" => (u.as_str(), "in", "q"),
        "CTU" => ("CTU", "cu", "q"),
        "CTD" => ("CTD", "cd", "q"),
        "CTUD" => ("CTUD", "cu", "qu"),
        _ => (name, "en", "eno"),
    };
    p.name = n.to_string();
    // Les broches rendues sont des constantes : celles des noms venus du texte sont toujours « en » / « eno »
    let stat = |x: &str| -> &'static str {
        ["in", "out", "en", "eno", "pre", "in1", "s", "r", "q", "cu", "cd", "qu"].into_iter().find(|y| *y == x).unwrap_or("en")
    };
    (p, stat(a), stat(b))
}

/// Variable : nom{[indice]}{.nom{[indice]}}, à partir du mot `i`. S'arrête avant « .NOM( », qui est une instruction de l'instance.
pub fn path(t: &[T], i: &mut usize, local: bool) -> Result<Opnd, String> {
    let k = |n: usize| &t[n.min(t.len() - 1)].k;
    let err = |n: usize, m: &str| Err(format!("ligne {} : {}", t[n.min(t.len() - 1)].line, m));
    let name = |n: usize| match k(n) {
        K::Id(x) | K::Quo(x) if !x.is_empty() => Some(x.clone()),
        _ => None,
    };
    let Some(n0) = name(*i) else { return err(*i, "nom attendu") };
    *i += 1;
    let mut path = vec![Seg { name: n0, idx: Vec::new() }];
    loop {
        match k(*i) {
            K::P("[") => {
                *i += 1;
                let mut idx = Vec::new();
                loop {
                    let loc = *k(*i) == K::P("#");
                    let neg = *k(*i) == K::P("-");
                    if loc || neg {
                        *i += 1;
                    }
                    let mut v = match k(*i) {
                        K::Lit(v) => v.parse::<i32>().map(|n| Idx::N(if neg { -n } else { n })).unwrap_or(Idx::Var),
                        K::Id(n) | K::Quo(n) => Idx::Const(loc, n.clone()),
                        _ => Idx::Var,
                    };
                    *i += 1;
                    while !matches!(k(*i), K::P("]") | K::P(",")) {
                        if *k(*i) == K::Eof {
                            return err(*i, "« ] » manquant");
                        }
                        v = Idx::Var; // indice calculé
                        *i += 1;
                    }
                    idx.push(v);
                    *i += 1;
                    if *k(*i - 1) == K::P("]") {
                        break;
                    }
                }
                path.last_mut().unwrap().idx.extend(idx);
            }
            K::P(".") if !matches!(k(*i + 2), K::P("(")) => {
                match k(*i + 1) {
                    K::Id(n) | K::Quo(n) | K::Addr(n) => path.push(Seg { name: n.clone(), idx: Vec::new() }),
                    _ => return err(*i, "nom de champ attendu après le point"),
                }
                *i += 2;
            }
            // "Entree":P : accès direct à la périphérie
            K::P(":") if matches!(k(*i + 1), K::Id(p) if p.eq_ignore_ascii_case("P")) => *i += 2,
            _ => return Ok(Opnd::Var { local, path, info: None }),
        }
    }
}
