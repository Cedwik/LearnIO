//! Lecture du XML de TIA Portal (« SimaticML », V13 SP1 à V21) : blocs, types, blocs de données, tables de variables.
//!
//! Lecteur XML volontairement réduit : éléments, attributs et texte. Pas de DTD ni d'entité déclarée (refusées), pas
//! d'appel à l'extérieur, taille, nombre d'éléments et profondeur bornés.

use super::graph::{Graph, Part, Src};
use super::{parse_ty, Block, Body, Db, Idx, Kind, MTy, Member, Net, Opnd, Project, Sec, Seg, Tag, TypeDef};
use std::collections::HashMap;

const MAX_NODES: usize = 600_000;
const MAX_DEPTH: usize = 60;

pub struct El {
    pub name: String,
    pub attrs: Vec<(String, String)>,
    pub kids: Vec<El>,
    pub text: String,
}
impl El {
    pub fn attr(&self, n: &str) -> &str {
        self.attrs.iter().find(|a| a.0 == n).map(|a| a.1.as_str()).unwrap_or("")
    }
    pub fn kid(&self, n: &str) -> Option<&El> {
        self.kids.iter().find(|k| k.name == n)
    }
    /// Texte d'un enfant direct, sans espaces autour.
    fn t(&self, n: &str) -> String {
        self.kid(n).map(|k| k.text.trim().to_string()).unwrap_or_default()
    }
}

fn unescape(s: &str) -> Result<String, String> {
    if !s.contains('&') {
        return Ok(s.to_string());
    }
    let mut o = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(k) = rest.find('&') {
        o.push_str(&rest[..k]);
        let e = rest[k..].find(';').filter(|e| *e <= 12).ok_or("XML : « & » isolé")?;
        let name = &rest[k + 1..k + e];
        match name {
            "lt" => o.push('<'),
            "gt" => o.push('>'),
            "amp" => o.push('&'),
            "quot" => o.push('"'),
            "apos" => o.push('\''),
            _ => {
                let n = if let Some(h) = name.strip_prefix("#x") {
                    u32::from_str_radix(h, 16).ok()
                } else {
                    name.strip_prefix('#').and_then(|d| d.parse().ok())
                };
                o.push(n.and_then(char::from_u32).ok_or("XML : entité inconnue")?);
            }
        }
        rest = &rest[k + e + 1..];
    }
    o.push_str(rest);
    Ok(o)
}

/// Texte XML → arbre. Le préfixe d'espace de noms est retiré (« x:Nom » → « Nom »).
pub fn parse(src: &str) -> Result<El, String> {
    let mut stack: Vec<El> = vec![El { name: String::new(), attrs: Vec::new(), kids: Vec::new(), text: String::new() }];
    let (mut i, mut nodes) = (0usize, 0usize);
    let b = src.as_bytes();
    while i < b.len() {
        if b[i] != b'<' {
            let e = src[i..].find('<').map(|k| i + k).unwrap_or(b.len());
            if stack.len() > 1 {
                let t = unescape(&src[i..e])?;
                stack.last_mut().unwrap().text.push_str(&t);
            }
            i = e;
            continue;
        }
        let rest = &src[i..];
        if rest.starts_with("<!--") {
            i += rest.find("-->").ok_or("XML : commentaire non terminé")? + 3;
            continue;
        }
        if rest.starts_with("<![CDATA[") {
            let e = rest.find("]]>").ok_or("XML : CDATA non terminé")?;
            stack.last_mut().unwrap().text.push_str(&rest[9..e]);
            i += e + 3;
            continue;
        }
        if rest.starts_with("<?") {
            i += rest.find("?>").ok_or("XML : en-tête non terminé")? + 2;
            continue;
        }
        if rest.starts_with("<!") {
            return Err("XML : déclaration DTD refusée".into());
        }
        if rest.starts_with("</") {
            let e = rest.find('>').ok_or("XML : balise non terminée")?;
            let n = rest[2..e].trim();
            let n = n.rsplit(':').next().unwrap_or(n);
            if stack.len() < 2 || stack.last().unwrap().name != n {
                return Err(format!("XML : fermeture inattendue « {} »", n.chars().take(40).collect::<String>()));
            }
            let el = stack.pop().unwrap();
            stack.last_mut().unwrap().kids.push(el);
            i += e + 1;
            continue;
        }
        // Ouverture : nom et attributs (un « > » peut se trouver dans une valeur entre guillemets)
        let mut j = i + 1;
        let mut quote = 0u8;
        while j < b.len() && (quote != 0 || b[j] != b'>') {
            if quote != 0 {
                if b[j] == quote {
                    quote = 0;
                }
            } else if b[j] == b'"' || b[j] == b'\'' {
                quote = b[j];
            }
            j += 1;
        }
        if j >= b.len() {
            return Err("XML : balise non terminée (fichier coupé ?)".into());
        }
        let mut inner = &src[i + 1..j];
        let selfclose = inner.ends_with('/');
        if selfclose {
            inner = &inner[..inner.len() - 1];
        }
        nodes += 1;
        if nodes > MAX_NODES {
            return Err("XML : fichier trop gros".into());
        }
        let ne = inner.find(|c: char| c.is_whitespace()).unwrap_or(inner.len());
        let raw = &inner[..ne];
        let mut el = El { name: raw.rsplit(':').next().unwrap_or(raw).to_string(), attrs: Vec::new(), kids: Vec::new(), text: String::new() };
        let mut a = inner[ne..].trim_start();
        while !a.is_empty() {
            let Some(q) = a.find('=') else { break };
            let key = a[..q].trim().to_string();
            let v = a[q + 1..].trim_start();
            let Some(d) = v.chars().next().filter(|c| *c == '"' || *c == '\'') else { return Err("XML : attribut illisible".into()) };
            let e = v[1..].find(d).ok_or("XML : attribut non terminé")?;
            el.attrs.push((key, unescape(&v[1..1 + e])?));
            a = v[2 + e..].trim_start();
        }
        if selfclose {
            stack.last_mut().unwrap().kids.push(el);
        } else {
            if stack.len() > MAX_DEPTH {
                return Err("XML : trop de niveaux".into());
            }
            stack.push(el);
        }
        i = j + 1;
    }
    if stack.len() != 1 {
        return Err("XML : fichier incomplet".into());
    }
    let mut root = stack.pop().unwrap();
    if root.kids.len() == 1 {
        return Ok(root.kids.pop().unwrap());
    }
    Err("XML : un seul document attendu".into())
}

/// Texte multilingue : le français d'abord, puis l'anglais, puis le premier non vide.
fn ml(items: Vec<(String, String)>) -> String {
    let get = |p: &str| items.iter().find(|(l, t)| l.to_lowercase().starts_with(p) && !t.trim().is_empty());
    get("fr").or_else(|| get("en")).or_else(|| items.iter().find(|(_, t)| !t.trim().is_empty())).map(|(_, t)| t.trim().to_string()).unwrap_or_default()
}
/// Titre ou commentaire d'un bloc ou d'un réseau (« MultilingualText CompositionName=... »).
fn mtext(e: &El, what: &str) -> String {
    let Some(ol) = e.kid("ObjectList") else { return String::new() };
    let Some(m) = ol.kids.iter().find(|k| k.name == "MultilingualText" && k.attr("CompositionName") == what) else { return String::new() };
    let items = m.kid("ObjectList").map(|o| o.kids.iter().filter_map(|i| i.kid("AttributeList").map(|a| (a.t("Culture"), a.t("Text")))).collect()).unwrap_or_default();
    ml(items)
}
/// Commentaire d'un membre d'interface.
fn mcomment(e: &El) -> String {
    let Some(c) = e.kid("Comment") else { return String::new() };
    ml(c.kids.iter().filter(|k| k.name == "MultiLanguageText").map(|k| (k.attr("Lang").to_string(), k.text.clone())).collect())
}

fn member(e: &El, depth: usize) -> Member {
    let ty = e.attr("Datatype");
    let kids: Vec<&El> = e.kids.iter().filter(|k| k.name == "Member").collect();
    let mt = if ty.eq_ignore_ascii_case("struct") && depth < 12 {
        MTy::Struct(kids.iter().map(|k| member(k, depth + 1)).collect())
    } else {
        match parse_ty(ty) {
            // Tableau de structures écrites sur place : la structure est donnée une seule fois
            MTy::Array(a, b, t) if matches!(*t, MTy::Base(ref n) if n == "STRUCT") && depth < 12 => {
                MTy::Array(a, b, Box::new(MTy::Struct(kids.iter().map(|k| member(k, depth + 1)).collect())))
            }
            t => t,
        }
    };
    Member { name: e.attr("Name").to_string(), ty: mt, init: e.t("StartValue"), cmt: mcomment(e) }
}

fn sections(attrs: &El) -> Vec<(Sec, Member)> {
    let mut out = Vec::new();
    let Some(s) = attrs.kid("Interface").and_then(|i| i.kid("Sections")) else { return out };
    for sec in s.kids.iter().filter(|k| k.name == "Section") {
        let k = match sec.attr("Name") {
            "Input" => Sec::In,
            "Output" => Sec::Out,
            "InOut" => Sec::InOut,
            "Static" | "None" => Sec::Stat,
            "Temp" => Sec::Temp,
            "Constant" => Sec::Const,
            "Return" => Sec::Ret,
            _ => continue,
        };
        for m in sec.kids.iter().filter(|m| m.name == "Member") {
            out.push((k, member(m, 0)));
        }
    }
    out
}

/// Opérande : « Access » d'un réseau, ou « Instance » d'une boîte.
fn access(e: &El) -> Opnd {
    match access_any(e) {
        Opnd::Var { path, .. } if path.first().is_none_or(|s| s.name.trim().is_empty()) => Opnd::Bad("une variable sans nom".into()),
        o => o,
    }
}
fn access_any(e: &El) -> Opnd {
    let scope = e.attr("Scope");
    let local = scope.starts_with("Local");
    match scope {
        "LiteralConstant" | "TypedConstant" => {
            return Opnd::Lit(e.kid("Constant").map(|c| c.t("ConstantValue")).unwrap_or_default());
        }
        "LocalConstant" | "GlobalConstant" => {
            if let Some(c) = e.kid("Constant") {
                return Opnd::Const { local, name: c.attr("Name").to_string() };
            }
        }
        "Label" => return Opnd::Bad("une étiquette de saut".into()),
        _ => {}
    }
    if let Some(a) = e.kid("Address").or_else(|| e.kid("AbsoluteAddress")) {
        return address(a);
    }
    if e.name == "Instance" || e.kids.iter().any(|k| k.name == "Component") {
        return Opnd::Var { local, path: components(e), info: None };
    }
    match e.kid("Symbol") {
        Some(s) => {
            // Le type et l'adresse sont souvent donnés à titre d'information : utiles si la table des variables n'est pas fournie
            let info = s.kid("Address").map(|a| {
                let adr = match address(a) {
                    Opnd::Addr(t) => t,
                    _ => String::new(),
                };
                (a.attr("Type").to_string(), adr)
            });
            Opnd::Var { local, path: components(s), info }
        }
        None => Opnd::Bad(format!("un accès de type « {} »", scope)),
    }
}

fn components(s: &El) -> Vec<Seg> {
    let mut path: Vec<Seg> = Vec::new();
    for c in s.kids.iter().filter(|c| c.name == "Component") {
        let mut idx = Vec::new();
        for a in c.kids.iter().filter(|a| a.name == "Access") {
            idx.push(match access(a) {
                Opnd::Lit(v) => v.trim().parse().map(Idx::N).unwrap_or(Idx::Var),
                Opnd::Const { local, name } => Idx::Const(local, name),
                _ => Idx::Var,
            });
        }
        path.push(Seg { name: c.attr("Name").to_string(), idx });
        let slice = c.attr("SliceAccessModifier");
        if !slice.is_empty() && slice != "undef" {
            path.push(Seg { name: format!("%{}", slice), idx: Vec::new() });
        }
    }
    path
}

/// Adresse absolue : %M10.3, %IW64... (zone, type et position en bits)
fn address(a: &El) -> Opnd {
    let z = match a.attr("Area") {
        "Input" => 'I',
        "Output" => 'Q',
        "Memory" => 'M',
        "Timer" => return Opnd::Bad("une temporisation S5 (T...)".into()),
        "Counter" => return Opnd::Bad("un compteur S5 (Z...)".into()),
        o => return Opnd::Bad(format!("une adresse absolue de la zone « {} »", o)),
    };
    let bit: u32 = a.attr("BitOffset").parse().unwrap_or(0);
    let t = a.attr("Type").to_uppercase();
    Opnd::Addr(match t.as_str() {
        "BOOL" => format!("%{}{}.{}", z, bit / 8, bit % 8),
        "BYTE" | "SINT" | "USINT" | "CHAR" => format!("%{}B{}", z, bit / 8),
        "DWORD" | "DINT" | "UDINT" | "REAL" | "TIME" => format!("%{}D{}", z, bit / 8),
        _ => format!("%{}W{}", z, bit / 8),
    })
}

/// Réseau LAD ou FBD : « FlgNet ».
fn flgnet(f: &El) -> Graph {
    let mut g = Graph::default();
    let mut acc: HashMap<&str, Opnd> = HashMap::new();
    let mut at: HashMap<&str, usize> = HashMap::new();
    if f.kid("Labels").is_some_and(|l| !l.kids.is_empty()) {
        g.why = Some("saut vers une étiquette (JMP)".into());
    }
    for p in f.kid("Parts").map(|p| p.kids.as_slice()).unwrap_or(&[]) {
        let uid = p.attr("UId");
        match p.name.as_str() {
            "Access" => {
                acc.insert(uid, access(p));
            }
            "Part" | "Call" => {
                let mut q = Part { name: p.attr("Name").to_string(), ..Part::default() };
                for k in &p.kids {
                    match k.name.as_str() {
                        "Negated" => q.neg.push(k.attr("Name").to_lowercase()),
                        "Instance" => q.inst = Some(access(k)),
                        "TemplateValue" => q.tpl.push((k.attr("Name").to_string(), k.text.trim().to_string())),
                        "Equation" => q.eq = k.text.trim().to_string(),
                        "CallInfo" => {
                            q.name = "Call".into();
                            q.call = Some(k.attr("Name").to_string());
                            q.inst = k.kid("Instance").map(access);
                            q.fb = k.attr("BlockType") == "FB";
                            q.params = k.kids.iter().filter(|x| x.name == "Parameter").map(|x| (x.attr("Name").to_string(), x.attr("Section").to_string(), x.attr("Type").to_string())).collect();
                        }
                        _ => {}
                    }
                }
                at.insert(uid, g.parts.len());
                g.parts.push(q);
            }
            _ => {}
        }
    }
    for w in f.kid("Wires").map(|p| p.kids.as_slice()).unwrap_or(&[]) {
        // Le premier bout d'un fil est sa source, les autres sont ses arrivées
        let mut src = Src::Open;
        for (k, c) in w.kids.iter().enumerate() {
            let uid = c.attr("UId");
            if k == 0 {
                src = match c.name.as_str() {
                    "Powerrail" => Src::Rail,
                    "IdentCon" => Src::Op(acc.get(uid).cloned().unwrap_or(Opnd::Bad("un accès inconnu".into()))),
                    "NameCon" => at.get(uid).map(|p| Src::Out(*p, c.attr("Name").to_lowercase())).unwrap_or(Src::Open),
                    _ => Src::Open,
                };
                continue;
            }
            match c.name.as_str() {
                "NameCon" => {
                    if let Some(p) = at.get(uid) {
                        g.parts[*p].ins.push((c.attr("Name").to_lowercase(), src.clone()));
                    }
                }
                "IdentCon" => {
                    if let (Src::Out(p, pin), Some(o)) = (&src, acc.get(uid)) {
                        g.parts[*p].outs.push((pin.clone(), o.clone()));
                    }
                }
                _ => {}
            }
        }
    }
    g
}

/// Texte SCL d'un réseau ou d'un bloc : « StructuredText » (suite de mots) → texte source ordinaire.
fn stext(e: &El, out: &mut String, depth: usize) {
    if depth > 40 || out.len() > 400_000 {
        return;
    }
    for k in &e.kids {
        let num = k.attr("Num").parse::<usize>().unwrap_or(1).min(200);
        match k.name.as_str() {
            "Token" => out.push_str(k.attr("Text")),
            "Blank" => out.push_str(&" ".repeat(num)),
            "NewLine" => out.push_str(&"\n".repeat(num)),
            "LineComment" => {
                out.push_str("//");
                stext(k, out, depth + 1);
            }
            "Comment" => {
                out.push_str("(*");
                let items: Vec<(String, String)> = k.kids.iter().filter(|m| m.name == "MultiLanguageText").map(|m| (m.attr("Lang").to_string(), m.text.clone())).collect();
                if items.is_empty() {
                    stext(k, out, depth + 1);
                } else {
                    out.push_str(&ml(items).replace("*)", "* )"));
                }
                out.push_str("*)");
            }
            "Text" => out.push_str(&k.text),
            "Access" => sacc(k, out, depth + 1),
            _ => stext(k, out, depth + 1),
        }
    }
}
fn sacc(k: &El, out: &mut String, depth: usize) {
    let local = k.attr("Scope").starts_with("Local");
    match k.attr("Scope") {
        "LiteralConstant" | "TypedConstant" => {
            out.push_str(&k.kid("Constant").map(|c| c.t("ConstantValue")).unwrap_or_default());
            return;
        }
        "LocalConstant" | "GlobalConstant" => {
            if let Some(c) = k.kid("Constant") {
                out.push_str(&format!("{}\"{}\"", if local { "#" } else { "" }, c.attr("Name")));
                return;
            }
        }
        "Call" => {
            if let Some(ci) = k.kid("CallInfo").or_else(|| k.kid("Instruction")) {
                let inst = ci.kid("Instance");
                let nm = ci.attr("Name");
                if let Some(i) = inst {
                    spath(i, i.attr("Scope").starts_with("Local"), out, depth);
                    if ci.name == "Instruction" {
                        out.push('.');
                        out.push_str(nm);
                    }
                } else if ci.name == "Instruction" {
                    out.push_str(nm);
                } else {
                    out.push_str(&format!("\"{}\"", nm));
                }
                for p in &ci.kids {
                    match p.name.as_str() {
                        "Instance" | "TemplateValue" => {}
                        "Token" => out.push_str(p.attr("Text")),
                        "Blank" => out.push(' '),
                        "NewLine" => out.push('\n'),
                        "Parameter" | "NamelessParameter" => {
                            out.push_str(p.attr("Name"));
                            stext(p, out, depth + 1);
                        }
                        _ => stext(p, out, depth + 1),
                    }
                }
                return;
            }
        }
        _ => {}
    }
    if let Some(a) = k.kid("Address").or_else(|| k.kid("AbsoluteAddress")) {
        if let Opnd::Addr(t) = address(a) {
            out.push_str(&t);
        }
        return;
    }
    if let Some(s) = k.kid("Symbol") {
        spath(s, local, out, depth);
    } else {
        stext(k, out, depth + 1);
    }
}
fn spath(s: &El, local: bool, out: &mut String, depth: usize) {
    let mut first = true;
    for c in s.kids.iter().filter(|c| c.name == "Component") {
        if !first {
            out.push('.');
        } else if local {
            out.push('#');
        }
        first = false;
        out.push_str(&format!("\"{}\"", c.attr("Name")));
        if c.kids.iter().any(|a| a.name == "Access") {
            out.push('[');
            let mut n = 0;
            for a in c.kids.iter().filter(|a| a.name == "Access") {
                if n > 0 {
                    out.push(',');
                }
                n += 1;
                sacc(a, out, depth + 1);
            }
            out.push(']');
        }
        let slice = c.attr("SliceAccessModifier");
        if !slice.is_empty() && slice != "undef" {
            out.push_str(&format!(".%{}", slice));
        }
    }
}

fn unit(u: &El, block_lang: &str) -> Net {
    let a = u.kid("AttributeList");
    let lang = a.map(|a| a.t("ProgrammingLanguage")).filter(|l| !l.is_empty()).unwrap_or(block_lang.to_string());
    let body = match a.and_then(|a| a.kid("NetworkSource")).and_then(|n| n.kids.first()) {
        None => Body::Empty,
        Some(n) if n.name == "FlgNet" => Body::Graph(flgnet(n)),
        Some(n) if n.name == "StructuredText" => {
            let mut t = String::new();
            stext(n, &mut t, 0);
            Body::Scl(t)
        }
        Some(_) => Body::Other(match lang.as_str() {
            "STL" | "F_STL" => "réseau en LIST (AWL)".to_string(),
            l => format!("réseau en « {} »", l),
        }),
    };
    Net { title: mtext(u, "Title"), cmt: mtext(u, "Comment"), body }
}

/// Lit un document XML et range ce qu'il contient dans le projet.
pub fn read(src: &str, p: &mut Project) -> Result<usize, String> {
    let doc = parse(src)?;
    if doc.name != "Document" {
        return Err("ce XML ne vient pas d'un export de bloc TIA Portal".into());
    }
    let mut n = 0;
    for e in &doc.kids {
        let Some(a) = e.kid("AttributeList") else { continue };
        let name = a.t("Name");
        match e.name.as_str() {
            "SW.Blocks.OB" | "SW.Blocks.FC" | "SW.Blocks.FB" => {
                let lang = a.t("ProgrammingLanguage");
                let kind = match e.name.as_str() {
                    "SW.Blocks.OB" => Kind::Ob,
                    "SW.Blocks.FC" => Kind::Fc,
                    _ => Kind::Fb,
                };
                let nets = e.kid("ObjectList").map(|o| o.kids.iter().filter(|k| k.name == "SW.Blocks.CompileUnit").map(|u| unit(u, &lang)).collect()).unwrap_or_default();
                p.blocks.push(Block { kind, name, event: a.t("SecondaryType"), number: a.t("Number").parse().unwrap_or(0), lang, title: mtext(e, "Title"), cmt: mtext(e, "Comment"), secs: sections(a), nets });
            }
            "SW.Blocks.GlobalDB" => p.dbs.push(Db { name, of: None, fields: sections(a).into_iter().map(|m| m.1).collect(), sets: Vec::new() }),
            "SW.Blocks.InstanceDB" => p.dbs.push(Db { name, of: Some(a.t("InstanceOfName")), fields: Vec::new(), sets: Vec::new() }),
            "SW.Blocks.ArrayDB" => p.notes.push(format!("« {} » : un bloc de données tableau (ArrayDB) n'est pas encore repris.", name)),
            "SW.Types.PlcStruct" => p.types.push(TypeDef { name, f: sections(a).into_iter().map(|m| m.1).collect() }),
            "SW.Tags.PlcTagTable" => {
                for t in e.kid("ObjectList").map(|o| o.kids.as_slice()).unwrap_or(&[]) {
                    let Some(ta) = t.kid("AttributeList") else { continue };
                    if t.name == "SW.Tags.PlcTag" {
                        p.tags.push(Tag { name: ta.t("Name"), ty: parse_ty(&ta.t("DataTypeName")), addr: ta.t("LogicalAddress"), cmt: mtext(t, "Comment") });
                    } else if t.name == "SW.Tags.PlcUserConstant" {
                        p.consts.push((ta.t("Name"), ta.t("Value")));
                    }
                }
            }
            o if o.starts_with("SW.") => p.notes.push(format!("« {} » ({}) n'est pas repris.", name, o.trim_start_matches("SW."))),
            _ => continue,
        }
        n += 1;
    }
    if n == 0 {
        return Err("ce XML ne contient ni bloc, ni type, ni table de variables de l'automate".into());
    }
    Ok(n)
}
