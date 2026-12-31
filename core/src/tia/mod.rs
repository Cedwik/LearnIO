//! Ouverture des programmes de TIA Portal.
//!
//! Entrée : les fichiers que TIA sait exporter, choisis par l'utilisateur (donc non fiables) :
//!   - XML « SimaticML » (Openness depuis la V13 SP1, espace de travail « Version control » depuis la V16) : `xml.rs` ;
//!   - texte « SIMATIC SD » (.s7dcl et .s7res, depuis la V20) et sources externes (.scl, .db, .udt) : `sd.rs` ;
//!   - table de variables exportée depuis TIA (.xlsx, .xml, .sdf) : `tags.rs` ;
//!   - une archive .zip de tout cela : `zip.rs`.
//! Sortie : le texte d'un programme de Learn I/O (blocs LAD et FBD avec leurs réseaux), et la liste de ce qui n'a pas
//! pu être repris, réseau par réseau, avec la raison. Rien n'est laissé de côté sans être dit.
//!
//! Tout est borné : taille des fichiers, nombre d'éléments, profondeur, taille des réseaux.

mod build;
mod graph;
mod lex;
mod names;
mod out;
mod scl;
mod sd;
mod tags;
mod xml;
mod zip;

use graph::Graph;

/// Taille d'un fichier, de l'ensemble, et nombre de fichiers.
pub const MAX_FILE: usize = 8_000_000;
pub const MAX_ALL: usize = 24_000_000;
pub const MAX_FILES: usize = 400;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Ob,
    Fc,
    Fb,
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Sec {
    In,
    Out,
    InOut,
    Stat,
    Temp,
    Const,
    Ret,
}
/// Type d'une donnée, tel qu'écrit dans TIA.
#[derive(Clone, PartialEq, Debug)]
pub enum MTy {
    /// Type de base, en majuscules : BOOL, INT, REAL, TON_TIME, STRUCT...
    Base(String),
    /// Type de données ou FB : "UDT_Moteur"
    Named(String),
    Array(i32, i32, Box<MTy>),
    Struct(Vec<Member>),
}
#[derive(Clone, PartialEq, Debug)]
pub struct Member {
    pub name: String,
    pub ty: MTy,
    pub init: String,
    pub cmt: String,
}
#[derive(Clone, PartialEq, Debug)]
pub enum Idx {
    N(i32),
    Const(bool, String),
    Var,
}
#[derive(Clone, PartialEq, Debug)]
pub struct Seg {
    pub name: String,
    pub idx: Vec<Idx>,
}
/// Opérande d'une instruction.
#[derive(Clone, PartialEq, Debug)]
pub enum Opnd {
    /// `info` : type et adresse donnés par le fichier, pour une variable dont la table n'est pas fournie
    Var { local: bool, path: Vec<Seg>, info: Option<(String, String)> },
    Lit(String),
    Const { local: bool, name: String },
    Addr(String),
    Bad(String),
}
pub enum Body {
    Empty,
    Graph(Graph),
    Scl(String),
    Other(String),
}
pub struct Net {
    pub title: String,
    pub cmt: String,
    pub body: Body,
}
pub struct Block {
    pub kind: Kind,
    pub name: String,
    pub event: String,
    pub number: u32,
    pub lang: String,
    pub title: String,
    pub cmt: String,
    pub secs: Vec<(Sec, Member)>,
    pub nets: Vec<Net>,
}
pub struct Db {
    pub name: String,
    /// Bloc de données d'instance (d'un FB, d'une temporisation) ou d'un type
    pub of: Option<String>,
    pub fields: Vec<Member>,
    /// Valeurs de départ données après BEGIN : (chemin, valeur)
    pub sets: Vec<(Vec<Seg>, String)>,
}
pub struct TypeDef {
    pub name: String,
    pub f: Vec<Member>,
}
pub struct Tag {
    pub name: String,
    pub ty: MTy,
    pub addr: String,
    pub cmt: String,
}
#[derive(Default)]
pub struct Project {
    pub blocks: Vec<Block>,
    pub dbs: Vec<Db>,
    pub types: Vec<TypeDef>,
    pub tags: Vec<Tag>,
    pub consts: Vec<(String, String)>,
    pub notes: Vec<String>,
}

/// Type écrit en texte : `Bool`, `"UDT"`, `Array[0..9] of Int`, `String[20]`...
pub fn parse_ty(s: &str) -> MTy {
    fn at(s: &str, depth: usize) -> MTy {
        let s = s.trim();
        if let Some(q) = s.strip_prefix('"') {
            return MTy::Named(q.split('"').next().unwrap_or("").to_string());
        }
        let up = s.to_uppercase();
        if up.starts_with("ARRAY") && depth < 6 {
            if let (Some(a), Some(b)) = (s.find('['), s.find(']')) {
                let of = s.get(b + 1..).unwrap_or("").trim_start();
                let of = if of.get(..2).is_some_and(|x| x.eq_ignore_ascii_case("of")) { &of[2..] } else { of };
                let mut t = at(of, depth + 1);
                if a < b {
                    for d in s[a + 1..b].split(',').rev() {
                        let mut it = d.split("..").map(|x| x.trim().parse::<i32>());
                        match (it.next(), it.next()) {
                            (Some(Ok(x)), Some(Ok(y))) if y >= x => t = MTy::Array(x, y, Box::new(t)),
                            _ => return MTy::Base(format!("ARRAY[{}]", &s[a + 1..b])),
                        }
                    }
                    return t;
                }
            }
        }
        MTy::Base(up.split(['[', ' ']).next().unwrap_or("").to_string())
    }
    at(s, 0)
}

/// Un fichier : son nom et son contenu.
pub struct File {
    pub name: String,
    pub data: Vec<u8>,
}

fn text_of(data: &[u8]) -> Result<String, String> {
    // TIA écrit en UTF-8 (avec ou sans marque) ; les anciennes sources peuvent être en UTF-16 ou en Windows-1252
    if data.starts_with(&[0xff, 0xfe]) || data.starts_with(&[0xfe, 0xff]) {
        let be = data[0] == 0xfe;
        let u: Vec<u16> = data[2..].chunks_exact(2).map(|c| if be { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) }).collect();
        return Ok(String::from_utf16_lossy(&u));
    }
    if data.iter().take(4000).any(|b| *b == 0) {
        return Err("ce n'est pas un fichier texte".into());
    }
    match std::str::from_utf8(data) {
        Ok(s) => Ok(s.trim_start_matches('\u{feff}').to_string()),
        Err(_) => Ok(data.iter().map(|b| *b as char).collect()),
    }
}

/// Ouvre les fichiers. `io` : entrées et sorties de l'usine (nom, entrée ?, nombre ?).
/// Rend le résultat en JSON : `{ "text": programme, "io": [...], "names": [...], "blocks": [...], "notes": [...], "files": [...] }`.
pub fn import(files: &[File], io: &[(String, bool, bool)]) -> Result<String, String> {
    if files.is_empty() {
        return Err("Aucun fichier.".into());
    }
    let ext = |n: &str| n.rsplit('.').next().unwrap_or("").to_lowercase();
    // Une archive .zip est remplacée par ce qu'elle contient
    let mut rep: Vec<(String, Result<usize, String>)> = Vec::new();
    let mut inside: Vec<File> = Vec::new();
    for f in files.iter().filter(|f| ext(&f.name) == "zip") {
        let useful = |n: &str| !matches!(ext(n).as_str(), "zip" | "md" | "txt" | "exe" | "dll" | "pdf" | "png" | "jpg" | "log" | "json" | "html");
        match zip::files(&f.data, &useful, MAX_ALL) {
            Ok(v) if v.is_empty() => rep.push((f.name.clone(), Err("aucun export de TIA dans cette archive".into()))),
            Ok(v) => inside.extend(v.into_iter().map(|(name, data)| File { name, data })),
            Err(e) => rep.push((f.name.clone(), Err(e))),
        }
    }
    let files: Vec<&File> = files.iter().filter(|f| ext(&f.name) != "zip").chain(inside.iter()).collect();
    if files.len() > MAX_FILES || files.iter().map(|f| f.data.len()).sum::<usize>() > MAX_ALL {
        return Err(format!("Trop de fichiers à la fois : {} fichiers et {} Mo au plus. Ouvrez-les en plusieurs fois.", MAX_FILES, MAX_ALL / 1_000_000));
    }
    let mut p = Project::default();
    // Les textes (.s7res) d'abord : les blocs s'y réfèrent
    let mut texts = std::collections::HashMap::new();
    for f in files.iter().filter(|f| ext(&f.name) == "s7res" && f.data.len() <= MAX_FILE) {
        if let Ok(t) = text_of(&f.data) {
            sd::texts(&t, base(&f.name), &mut texts);
        }
    }
    for f in &files {
        let e = ext(&f.name);
        if e == "s7res" {
            continue;
        }
        let r = if f.data.len() > MAX_FILE {
            Err(format!("fichier trop gros ({} Mo au plus)", MAX_FILE / 1_000_000))
        } else if e.starts_with("zap") || (e.starts_with("ap") && e[2..].parse::<u32>().is_ok()) {
            Err("c'est un projet TIA complet, dans un format fermé : exportez ses blocs depuis TIA (voir l'aide)".into())
        } else if e == "xlsx" {
            tags::read_xlsx(&f.data, &mut p)
        } else {
            text_of(&f.data).and_then(|t| {
                let s = t.trim_start();
                if s.starts_with('<') {
                    if s.contains("<Tagtable") || s.contains("<TagTable") {
                        tags::read_xml(s, &mut p)
                    } else {
                        xml::read(s, &mut p)
                    }
                } else if e == "sdf" || (s.starts_with('"') && s.lines().next().is_some_and(|l| l.contains(",\"%"))) {
                    tags::read_sdf(s, &mut p)
                } else {
                    sd::read(&t, base(&f.name), &texts, &mut p)
                }
            })
        };
        rep.push((f.name.clone(), r));
    }
    build::build(p, rep, io)
}

/// Nom sans dossier ni extension : « Bloc.s7dcl » et « Bloc.s7res » vont ensemble.
fn base(n: &str) -> &str {
    let n = n.rsplit(['/', '\\']).next().unwrap_or(n);
    n.rsplit_once('.').map(|x| x.0).unwrap_or(n)
}

pub(crate) fn js(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    o.push('"');
    for c in s.chars() {
        match c {
            '"' | '\\' => {
                o.push('\\');
                o.push(c);
            }
            '\n' => o.push_str("\\n"),
            '\t' => o.push_str("    "),
            c if (c as u32) < 0x20 || c == '\u{7f}' || c == '\u{2028}' || c == '\u{2029}' => o.push(' '),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}
