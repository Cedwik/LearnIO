//! Projet TIA lu → programme de Learn I/O : noms, types, blocs de données, variables, blocs, et compte rendu.

use super::graph::{self, JNet, Part, Src};
use super::names::{self, key, Val};
use super::{parse_ty, Block, Body, Idx, Kind, MTy, Member, Opnd, Project, Sec, Seg};
use std::collections::{HashMap, HashSet};

/// Au-delà, seuls les éléments d'un tableau qui servent sont créés.
const ARR_FULL: i32 = 32;
/// Nombre de variables au-delà duquel les champs inutilisés des blocs de données ne sont pas repris (le cœur en accepte 4000).
pub(super) const VARS_FULL: usize = 3_000;
const MAX_BLOCKS: usize = 300;

/// Ce que l'on attend d'un opérande.
#[derive(Clone, PartialEq, Debug)]
pub enum Want {
    Bool,
    /// Nombre ou durée (type TIA, vide s'il n'est pas connu)
    Num(String),
    St(usize),
    /// Instance d'une temporisation, d'un compteur, d'un front
    Inst(&'static str),
    InstFb(usize),
}
/// Type d'une donnée, une fois traduit.
#[derive(Clone, PartialEq, Debug)]
pub(super) enum Nt {
    S(&'static str),
    St(usize),
    Fb(usize),
    /// IEC_TIMER ou IEC_COUNTER : la boîte qui l'utilise dira lequel
    Auto(usize),
    Lost(String),
}
pub(super) struct Fd {
    pub(super) new: String,
    pub(super) ty: Nt,
    pub(super) init: String,
    pub(super) cmt: String,
    pub(super) used: bool,
}
/// Structure : type de données, contenu d'un bloc de données, ou tableau (un champ par élément).
#[derive(Default)]
pub(super) struct St {
    pub(super) name: String,
    pub(super) f: Vec<Fd>,
    pub(super) idx: HashMap<String, usize>,
    pub(super) names: HashSet<String>,
    pub(super) arr: Option<(i32, i32)>,
    /// Type des éléments d'un tableau créé à la demande
    pub(super) el: Option<Nt>,
    /// Structure dont le fichier n'est pas fourni : ses champs se devinent à l'usage
    pub(super) open: bool,
    pub(super) used: bool,
}
#[derive(PartialEq, Clone, Copy)]
pub(super) enum Gk {
    Tag,
    Db,
}
pub(super) struct Glob {
    pub(super) orig: String,
    pub(super) new: String,
    pub(super) ty: Nt,
    pub(super) kind: Gk,
    pub(super) addr: String,
    pub(super) cmt: String,
    pub(super) used: bool,
    pub(super) missing: bool,
    /// Entrée ou sortie déjà présente dans l'usine sous le même nom
    pub(super) linked: bool,
    /// Le programme y écrit (sinon, une variable non fournie est sans doute une entrée)
    pub(super) written: bool,
    pub(super) read: bool,
    /// Mémento système ou de cadence de TIA
    pub(super) system: bool,
}
pub(super) struct Loc {
    pub(super) orig: String,
    pub(super) new: String,
    pub(super) ty: Nt,
    pub(super) sec: Sec,
    pub(super) init: String,
    pub(super) cmt: String,
}
pub(super) struct Ob {
    pub(super) name: String,
    pub(super) orig: String,
    pub(super) kind: Kind,
    /// Bloc appelé dont le fichier n'est pas fourni
    pub(super) stub: bool,
    pub(super) lang: &'static str,
    pub(super) title: String,
    pub(super) loc: HashMap<String, Loc>,
    pub(super) order: Vec<String>,
    pub(super) consts: HashMap<String, String>,
    pub(super) tmps: usize,
    pub(super) tmp_pre: String,
    /// Réseaux, déjà écrits en JSON
    pub(super) nets: Vec<String>,
    pub(super) body: String,
    pub(super) total: usize,
    pub(super) bad: Vec<(usize, usize, String, String)>,
    pub(super) scl: Vec<(usize, String)>,
    pub(super) called: bool,
    /// Peut être exécuté plusieurs fois par cycle : ses fronts gardent la mémoire donnée dans TIA
    pub(super) multi: bool,
}
pub struct Target {
    pub name: String,
    pub inst: String,
    /// (nom TIA en majuscules, nom ici, section, ce qui est attendu)
    pub params: Vec<(String, String, Sec, Want)>,
    /// Paramètres d'un type non repris
    pub lost: Vec<String>,
}

pub struct Build {
    pub(super) io: Vec<(String, bool, bool)>,
    pub(super) names: HashSet<String>,
    pub(super) globs: HashMap<String, Glob>,
    pub(super) order: Vec<String>,
    pub(super) by_addr: HashMap<String, String>,
    pub(super) sts: Vec<St>,
    pub(super) tyidx: HashMap<String, usize>,
    pub(super) autos: Vec<Option<&'static str>>,
    pub(super) blkidx: HashMap<String, usize>,
    pub(super) blocks: Vec<Ob>,
    pub(super) consts: HashMap<String, String>,
    pub(super) notes: Vec<String>,
    pub(super) lost: Vec<(String, String)>,
    pub(super) skipped: Vec<(String, String)>,
    pub(super) first: bool,
    /// Variables ajoutées par l'ouverture : (nom, type, commentaire)
    pub(super) extra: Vec<(String, String, String)>,
}

fn base_ty(b: &str) -> Option<Nt> {
    Some(Nt::S(match b {
        "BOOL" => "BOOL",
        "INT" | "SINT" | "USINT" | "BYTE" => "INT",
        "DINT" | "UINT" | "WORD" | "UDINT" | "DWORD" => "DINT",
        "TIME" | "S5TIME" => "TIME",
        "TON" | "TON_TIME" => "TON",
        "TOF" | "TOF_TIME" => "TOF",
        "TP" | "TP_TIME" => "TP",
        "R_TRIG" => "R_TRIG",
        "F_TRIG" => "F_TRIG",
        "CTU" | "CTU_INT" | "CTU_SINT" | "CTU_DINT" | "CTU_UINT" | "CTU_USINT" | "CTU_UDINT" => "CTU",
        "CTD" | "CTD_INT" | "CTD_SINT" | "CTD_DINT" | "CTD_UINT" | "CTD_USINT" | "CTD_UDINT" => "CTD",
        _ => return None,
    }))
}
pub(super) fn is_inst(t: &Nt) -> bool {
    matches!(t, Nt::Auto(_) | Nt::Fb(_)) || matches!(t, Nt::S(k) if matches!(*k, "TON" | "TOF" | "TP" | "CTU" | "CTD" | "R_TRIG" | "F_TRIG"))
}
fn iec_auto(b: &str) -> bool {
    matches!(b, "IEC_TIMER" | "IEC_COUNTER" | "IEC_SCOUNTER" | "IEC_DCOUNTER" | "IEC_UCOUNTER" | "IEC_USCOUNTER" | "IEC_UDCOUNTER")
}
fn why_ty(b: &str) -> String {
    match b {
        "REAL" | "LREAL" => "REAL (nombre à virgule)".into(),
        "TONR" | "TONR_TIME" => "TONR (temporisation à cumul)".into(),
        b if b.starts_with("CTUD") => "CTUD (compteur dans les deux sens)".into(),
        b => b.to_string(),
    }
}
/// Texte d'un commentaire : une ligne, sans rien qui puisse fermer ou ouvrir un commentaire.
pub(super) fn one(s: &str, max: usize) -> String {
    s.chars().map(|c| if c.is_control() || c == '\u{2028}' || c == '\u{2029}' { ' ' } else { c }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ").replace("*)", "* )").replace("(*", "( *").replace("//", "/ /").replace("@auto", "auto").chars().take(max).collect()
}

impl Build {
    fn ty(&mut self, t: &MTy, hint: &str, d: usize) -> Nt {
        if d > 10 {
            return Nt::Lost("structure trop imbriquée".into());
        }
        match t {
            MTy::Base(b) => {
                if let Some(t) = base_ty(b) {
                    return t;
                }
                if iec_auto(b) {
                    self.autos.push(None);
                    return Nt::Auto(self.autos.len() - 1);
                }
                match self.named(b) {
                    Some(t) => t,
                    None => Nt::Lost(why_ty(b)),
                }
            }
            MTy::Named(n) => match self.named(n) {
                Some(t) => t,
                None => {
                    let k = key(n);
                    if iec_auto(&k) || base_ty(&k).is_some() {
                        return self.ty(&MTy::Base(k), hint, d + 1);
                    }
                    Nt::Lost(format!("type « {} », dont le fichier n'est pas fourni", n))
                }
            },
            MTy::Array(a, b, el) => {
                let e = self.ty(el, hint, d + 1);
                if let Nt::Lost(w) = e {
                    return Nt::Lost(w);
                }
                self.arr(*a, *b, e, hint)
            }
            MTy::Struct(f) => {
                let s = self.new_st(hint);
                self.fill(s, f, hint, d + 1);
                if self.sts[s].f.is_empty() {
                    return Nt::Lost("structure sans donnée reprise".into());
                }
                Nt::St(s)
            }
        }
    }
    fn named(&self, n: &str) -> Option<Nt> {
        let k = key(n);
        if let Some(s) = self.tyidx.get(&k) {
            return Some(Nt::St(*s));
        }
        self.blkidx.get(&k).filter(|b| self.blocks[**b].kind == Kind::Fb).map(|b| Nt::Fb(*b))
    }
    fn new_st(&mut self, hint: &str) -> usize {
        let name = names::take(&format!("T_{}", hint), &mut self.names);
        self.sts.push(St { name, ..St::default() });
        self.sts.len() - 1
    }
    fn arr(&mut self, a: i32, b: i32, e: Nt, hint: &str) -> Nt {
        // Deux tableaux de même taille et de même type partagent leur type
        if !matches!(e, Nt::Auto(_)) {
            if let Some(k) = self.sts.iter().position(|s| s.arr == Some((a, b)) && s.el.as_ref() == Some(&e)) {
                return Nt::St(k);
            }
        }
        let s = match &e {
            Nt::S(t) => {
                let n = format!("TAB{}_{}", b as i64 - a as i64 + 1, t);
                let name = names::take(&n, &mut self.names);
                self.sts.push(St { name, ..St::default() });
                self.sts.len() - 1
            }
            _ => self.new_st(hint),
        };
        self.sts[s].arr = Some((a, b));
        self.sts[s].el = Some(e);
        if (b as i64) - (a as i64) < ARR_FULL as i64 {
            for k in a..=b {
                self.elem(s, k);
            }
        }
        Nt::St(s)
    }
    /// Champ d'un élément de tableau : TAB[3] devient TAB.E3
    fn elem(&mut self, s: usize, k: i32) -> usize {
        let n = if k < 0 { format!("EM{}", -(k as i64)) } else { format!("E{}", k) };
        if let Some(i) = self.sts[s].idx.get(&n) {
            return *i;
        }
        let ty = match self.sts[s].el.clone() {
            Some(Nt::Auto(_)) => {
                self.autos.push(None);
                Nt::Auto(self.autos.len() - 1)
            }
            Some(t) => t,
            None => Nt::Lost("type inconnu".into()),
        };
        self.add_fd(s, &n, ty, String::new(), String::new())
    }
    fn add_fd(&mut self, s: usize, orig: &str, ty: Nt, init: String, cmt: String) -> usize {
        let st = &mut self.sts[s];
        let new = names::take(orig, &mut st.names);
        st.idx.insert(key(orig), st.f.len());
        st.f.push(Fd { new, ty, init, cmt, used: false });
        st.f.len() - 1
    }
    fn fill(&mut self, s: usize, f: &[Member], at: &str, d: usize) {
        for m in f.iter().take(4000) {
            if self.sts[s].idx.contains_key(&key(&m.name)) {
                continue;
            }
            let mut t = self.ty(&m.ty, &m.name, d);
            if matches!(t, Nt::Fb(_)) {
                t = Nt::Lost("instance de FB dans un bloc de données".into());
            }
            if let Nt::Lost(w) = &t {
                self.lost.push((format!("{}.{}", at, m.name), w.clone()));
            }
            let init = self.init(&t, &m.init);
            let cmt = self.cmt(&m.name, &m.cmt);
            self.add_fd(s, &m.name, t, init, cmt);
        }
    }
    /// Commentaire d'une donnée ; sans commentaire, son nom TIA s'il a dû changer.
    fn cmt(&self, orig: &str, c: &str) -> String {
        let c = one(c, 80);
        if c.is_empty() && names::clean(orig) != key(orig) {
            return one(orig, 80);
        }
        c
    }
    fn init(&self, t: &Nt, raw: &str) -> String {
        let Nt::S(k) = t else { return String::new() };
        let raw = raw.trim();
        let raw = self.consts.get(&key(raw.trim_matches('"'))).map(|s| s.as_str()).unwrap_or(raw);
        match (*k, names::value(raw)) {
            ("BOOL", Ok(Val::B(true))) | ("BOOL", Ok(Val::I(1))) => "TRUE".into(),
            ("INT", Ok(Val::I(n))) if n != 0 && (-32768..=32767).contains(&n) => n.to_string(),
            ("DINT", Ok(Val::I(n))) if n != 0 => n.to_string(),
            ("TIME", Ok(Val::T(n))) if n > 0 => names::show_dur(n),
            _ => String::new(),
        }
    }
    fn add_glob(&mut self, orig: &str, new: String, ty: Nt, kind: Gk, missing: bool) -> &mut Glob {
        let k = key(orig);
        self.order.push(k.clone());
        let cmt = self.cmt(orig, "");
        self.globs.entry(k).or_insert(Glob { orig: orig.into(), new, ty, kind, addr: String::new(), cmt, used: false, missing, linked: false, written: false, read: false, system: false })
    }
    /// Variable de la table : son nom ; si l'usine a déjà la même entrée ou la même sortie, elles sont reliées.
    fn add_tag(&mut self, name: &str, t: &MTy, addr: &str, cmt: &str, missing: bool) {
        if self.globs.contains_key(&key(name)) || name.trim().is_empty() {
            return;
        }
        let ty = self.ty(t, name, 0);
        let a = if addr.is_empty() { String::new() } else { names::addr(addr) };
        let zone = names::span(&a).map(|s| s.0);
        let io_tag = matches!(zone, Some('I' | 'Q'));
        let n = names::clean(name);
        let linked = match (zone, &ty) {
            (Some(z @ ('I' | 'Q')), Nt::S(k)) => self.io.iter().any(|d| d.0 == n && d.1 == (z == 'I') && d.2 == (*k != "BOOL")),
            _ => false,
        } && !self.globs.values().any(|g| g.linked && g.new == n);
        // Une entrée ou une sortie peut devenir une pièce de l'usine, dont le nom a 20 caractères au plus
        let new = if linked { n } else if io_tag { names::take(&n[..n.len().min(20)], &mut self.names) } else { names::take(name, &mut self.names) };
        let c = self.cmt(name, cmt);
        let g = self.add_glob(name, new, ty, Gk::Tag, missing);
        g.linked = linked;
        g.cmt = c;
        g.addr = a.clone();
        if !a.is_empty() {
            let k = key(name);
            self.by_addr.entry(a).or_insert(k);
        }
    }

    // ---------- Recherche d'un nom ----------
    fn ty_of_want(&mut self, w: &Want) -> Nt {
        match w {
            Want::Bool => Nt::S("BOOL"),
            Want::Num(t) if t.is_empty() => Nt::S("INT"),
            Want::Num(t) => base_ty(t).unwrap_or(Nt::S("INT")),
            Want::St(s) => Nt::St(*s),
            Want::Inst(k) => Nt::S(k),
            Want::InstFb(b) => Nt::Fb(*b),
        }
    }
    fn number(&self, blk: usize, local: bool, n: &str) -> Option<String> {
        let k = key(n);
        self.blocks.get(blk).and_then(|b| b.consts.get(&k)).or_else(|| if local { None } else { self.consts.get(&k) }).cloned()
    }
    fn index(&self, blk: usize, i: &Idx) -> Result<i32, String> {
        match i {
            Idx::N(n) => Ok(*n),
            Idx::Const(l, n) => self.number(blk, *l, n).and_then(|v| v.trim().parse().ok()).ok_or_else(|| "un tableau lu avec un indice variable".to_string()),
            Idx::Var => Err("un tableau lu avec un indice variable".into()),
        }
    }
    /// Descend dans une structure, un tableau, une instance : segment après segment.
    fn walk(&mut self, blk: usize, mut name: String, mut ty: Nt, path: &[Seg], w: &Want, info: &str) -> Result<(String, Nt), String> {
        for (k, seg) in path.iter().enumerate() {
            let last = k + 1 == path.len();
            if k > 0 {
                let up = key(&seg.name);
                match ty.clone() {
                    Nt::St(s) => {
                        let i = match self.sts[s].idx.get(&up) {
                            Some(i) => *i,
                            None if self.sts[s].open => {
                                let t = if !seg.idx.is_empty() || !last { self.open_st(&seg.name, !seg.idx.is_empty()) } else { self.leaf(w, info) };
                                self.add_fd(s, &seg.name, t, String::new(), String::new())
                            }
                            None => return Err(format!("« {} » n'a pas de champ « {} »", path[0].name, seg.name)),
                        };
                        self.sts[s].f[i].used = true;
                        name = format!("{}.{}", name, self.sts[s].f[i].new);
                        ty = self.sts[s].f[i].ty.clone();
                    }
                    Nt::Fb(b) => {
                        let Some(l) = self.blocks[b].loc.get(&up).filter(|l| l.sec != Sec::Temp && l.sec != Sec::InOut) else {
                            return Err(format!("« {} » n'a pas de donnée « {} »", path[0].name, seg.name));
                        };
                        name = format!("{}.{}", name, l.new);
                        ty = l.ty.clone();
                    }
                    Nt::S("INT" | "DINT") if up.starts_with("%X") => {
                        name = format!("{}.{}", name, up);
                        ty = Nt::S("BOOL");
                    }
                    t if is_inst(&t) => {
                        let (n, t) = match up.as_str() {
                            "Q" | "QU" | "QD" => ("Q", "BOOL"),
                            "ET" => ("ET", "TIME"),
                            "CV" => ("CV", "INT"),
                            _ => return Err(format!("la donnée {} d'une temporisation ou d'un compteur", seg.name)),
                        };
                        name = format!("{}.{}", name, n);
                        ty = Nt::S(t);
                    }
                    Nt::Lost(r) => return Err(r),
                    _ if up.starts_with('%') => return Err(format!("l'accès {} à une partie d'une variable", seg.name)),
                    _ => return Err(format!("« {} » n'a pas de champ « {} »", path[0].name, seg.name)),
                }
            }
            for (j, i) in seg.idx.iter().enumerate() {
                let n = self.index(blk, i)?;
                let end = last && j + 1 == seg.idx.len();
                let Nt::St(s) = ty else { return Err(match ty { Nt::Lost(r) => r, _ => format!("« {} » n'est pas un tableau", seg.name) }) };
                let Some((a, b)) = self.sts[s].arr else { return Err(format!("« {} » n'est pas un tableau", seg.name)) };
                if n < a || n > b {
                    return Err(format!("« {}[{}] » est en dehors du tableau", seg.name, n));
                }
                if self.sts[s].el.is_none() {
                    let t = if end { self.leaf(w, info) } else { self.open_st(&seg.name, j + 1 < seg.idx.len()) };
                    self.sts[s].el = Some(t);
                }
                let f = self.elem(s, n);
                self.sts[s].f[f].used = true;
                name = format!("{}.{}", name, self.sts[s].f[f].new);
                ty = self.sts[s].f[f].ty.clone();
            }
        }
        if name.len() > crate::MAX_NAME {
            return Err(format!("nom trop long : {}", name));
        }
        Ok((name, ty))
    }
    fn open_st(&mut self, hint: &str, arr: bool) -> Nt {
        let s = self.new_st(hint);
        if arr {
            self.sts[s].arr = Some((-1000, 30_000));
        } else {
            self.sts[s].open = true;
        }
        Nt::St(s)
    }
    /// Type d'une variable non déclarée : celui que donne le fichier, sinon celui que l'on attend.
    fn leaf(&mut self, w: &Want, info: &str) -> Nt {
        if !info.is_empty() && !matches!(w, Want::Inst(_) | Want::InstFb(_)) {
            let t = self.ty(&parse_ty(info), "X", 0);
            if !matches!(t, Nt::Lost(_)) || base_ty(&key(info)).is_some() || matches!(key(info).as_str(), "REAL" | "LREAL") {
                return t;
            }
        }
        self.ty_of_want(w)
    }
    fn find(&mut self, blk: usize, o: &Opnd, w: &Want) -> Result<(String, Nt), String> {
        match o {
            Opnd::Addr(a) => {
                let a = names::addr(a);
                let k = match self.by_addr.get(&a) {
                    Some(k) => k.clone(),
                    None => {
                        let Some((z, bits, _)) = names::span(&a) else { return Err(format!("l'adresse {}", a)) };
                        let t = match (bits, w) {
                            (1, _) => MTy::Base("BOOL".into()),
                            (_, Want::Num(t)) if base_ty(t).is_some() => MTy::Base(t.clone()),
                            (32, _) => MTy::Base("DINT".into()),
                            _ => MTy::Base("INT".into()),
                        };
                        let n = format!("{}{}", match z { 'I' => "E", 'Q' => "A", _ => "M" }, a[2..].replace('.', "_"));
                        self.add_tag(&n, &t, &a, &a, true);
                        key(&n)
                    }
                };
                let g = self.globs.get_mut(&k).ok_or("adresse inconnue")?;
                g.used = true;
                Ok((g.new.clone(), g.ty.clone()))
            }
            Opnd::Var { local: true, path, .. } => {
                let k = key(&path[0].name);
                let b = &self.blocks[blk];
                if b.kind == Kind::Ob && k == "INITIAL_CALL" {
                    self.first = true;
                    return Ok(("PREMIER_CYCLE".into(), Nt::S("BOOL")));
                }
                let l = match b.loc.get(&k) {
                    Some(l) => l,
                    // La valeur de retour d'une fonction s'écrit sous le nom de la fonction
                    None if k == key(&b.orig) => b.loc.get("RET_VAL").ok_or("valeur de retour")?,
                    None => return Err(format!("« #{} » n'est pas déclaré dans ce bloc", path[0].name)),
                };
                let (n, t) = (l.new.clone(), l.ty.clone());
                self.walk(blk, n, t, path, w, "")
            }
            Opnd::Var { local: false, path, info } => {
                let k = key(&path[0].name);
                let (ity, iad) = info.clone().unwrap_or_default();
                if !self.globs.contains_key(&k) {
                    if self.blkidx.contains_key(&k) || self.tyidx.contains_key(&k) {
                        return Err(format!("« {} » est un bloc, pas une variable", path[0].name));
                    }
                    if path.len() > 1 || !path[0].idx.is_empty() || matches!(w, Want::InstFb(_)) {
                        let t = if let Want::InstFb(b) = w { Nt::Fb(*b) } else { self.open_st(&path[0].name, !path[0].idx.is_empty()) };
                        let n = names::take(&path[0].name, &mut self.names);
                        self.add_glob(&path[0].name, n, t, Gk::Db, true);
                    } else {
                        let t = self.leaf(w, &ity);
                        self.add_tag(&path[0].name, &MTy::Base("BOOL".into()), &iad, "", true);
                        let g = self.globs.get_mut(&k).ok_or("nom vide")?;
                        g.ty = t;
                        if !matches!(g.ty, Nt::S(_)) {
                            g.addr.clear();
                        }
                    }
                }
                let g = self.globs.get_mut(&k).ok_or("nom vide")?;
                g.used = true;
                let (n, t) = (g.new.clone(), g.ty.clone());
                self.walk(blk, n, t, path, w, &ity)
            }
            Opnd::Bad(w) => Err(w.clone()),
            Opnd::Lit(_) | Opnd::Const { .. } => Err("une constante".into()),
        }
    }
    fn fits(&self, n: &str, t: &Nt, w: &Want) -> Result<(), String> {
        let num = matches!(t, Nt::S("INT" | "DINT" | "TIME"));
        match (t, w) {
            (Nt::Lost(r), _) => Err(r.clone()),
            (Nt::S("BOOL"), Want::Bool) => Ok(()),
            (_, Want::Bool) => Err(format!("« {} » n'est pas une variable BOOL", n)),
            (_, Want::Num(k)) if num || (k.is_empty() && !is_inst(t)) || (k == "BOOL" && *t == Nt::S("BOOL")) => Ok(()),
            (Nt::St(_), Want::Num(k)) if base_ty(k).is_none() => Ok(()), // MOVE d'une structure entière
            (_, Want::Num(_)) => Err(format!("« {} » n'est pas un nombre", n)),
            (Nt::St(a), Want::St(b)) if a == b => Ok(()),
            (_, Want::St(_)) => Err(format!("« {} » n'a pas le type attendu", n)),
            _ => Ok(()),
        }
    }
    fn lit(&self, raw: &str, w: &Want) -> Result<String, String> {
        Ok(match (names::value(raw)?, w) {
            (Val::B(b), _) => if b { "TRUE" } else { "FALSE" }.into(),
            (Val::I(n), Want::Bool) if n == 0 || n == 1 => if n == 1 { "TRUE" } else { "FALSE" }.into(),
            (_, Want::Bool) => return Err(format!("la valeur « {} » à la place d'un BOOL", raw)),
            (Val::I(n), _) => n.to_string(),
            (Val::T(n), _) if n < 0 => return Err("une durée négative".into()),
            (Val::T(n), _) => names::show_dur(n),
        })
    }
    /// Une temporisation gardée dans un IEC_TIMER prend le type de la boîte qui l'utilise.
    fn settle(&mut self, n: &str, t: &Nt, k: &'static str) -> Result<(), String> {
        match t {
            Nt::S(x) if *x == k => Ok(()),
            Nt::Auto(a) => match self.autos[*a] {
                None => {
                    self.autos[*a] = Some(k);
                    Ok(())
                }
                Some(x) if x == k => Ok(()),
                Some(x) => Err(format!("« {} » sert à la fois de {} et de {}", n, x, k)),
            },
            Nt::Lost(r) => Err(r.clone()),
            _ => Err(format!("« {} » n'est pas une instance de {}", n, k)),
        }
    }
    pub(super) fn ty_name(&self, t: &Nt) -> Option<String> {
        Some(match t {
            Nt::S(k) => k.to_string(),
            Nt::St(s) => self.sts[*s].name.clone(),
            Nt::Fb(b) => self.blocks[*b].name.clone(),
            Nt::Auto(a) => self.autos[*a].unwrap_or("TON").into(),
            Nt::Lost(_) => return None,
        })
    }
}

/// Le bloc en cours de conversion.
pub struct Cx<'b> {
    b: &'b mut Build,
    pub blk: usize,
    pub fbd: bool,
    n: usize,
}

fn kind_static(k: &str) -> &'static str {
    ["TON", "TOF", "TP", "CTU", "CTD", "R_TRIG", "F_TRIG"].into_iter().find(|x| *x == k).unwrap_or("TON")
}

impl Cx<'_> {
    pub fn tmp_reset(&mut self) {
        self.n = 0;
    }
    pub fn tmp(&mut self) -> String {
        self.n += 1;
        let b = &mut self.b.blocks[self.blk];
        b.tmps = b.tmps.max(self.n);
        format!("{}{}", b.tmp_pre, self.n)
    }
    /// Les fronts de ce bloc doivent-ils garder leur propre mémoire (FC exécuté plusieurs fois par cycle) ?
    pub fn own_edges(&self) -> bool {
        let x = &self.b.blocks[self.blk];
        x.multi && x.kind == Kind::Fc
    }
    /// Mémoire BOOL ajoutée pour ce bloc : statique dans un FB, globale ailleurs.
    pub fn mem(&mut self, hint: &str) -> String {
        let hint = format!("{}_MEM", hint.replace('.', "_"));
        if self.b.blocks[self.blk].kind == Kind::Fb {
            let k = format!("@{}", hint);
            let o = &self.b.blocks[self.blk];
            if let Some(l) = o.loc.get(&k) {
                return l.new.clone();
            }
            let new = names::free(&hint, &|x| o.loc.values().any(|l| l.new == x) || self.b.names.contains(x));
            let o = &mut self.b.blocks[self.blk];
            o.order.push(k.clone());
            o.loc.insert(k, Loc { orig: new.clone(), new: new.clone(), ty: Nt::S("BOOL"), sec: Sec::Stat, init: String::new(), cmt: "mémoire ajoutée à l'ouverture".into() });
            return new;
        }
        let c = format!("mémoire ajoutée à l'ouverture ({})", hint);
        if let Some(e) = self.b.extra.iter().find(|e| e.2 == c) {
            return e.0.clone();
        }
        let new = names::take(&hint, &mut self.b.names);
        self.b.extra.push((new.clone(), "BOOL".into(), c));
        new
    }
    pub fn opnd(&mut self, o: &Opnd, w: &Want) -> Result<String, String> {
        match o {
            Opnd::Lit(v) => self.b.lit(v, w),
            Opnd::Const { local, name } => match self.b.number(self.blk, *local, name) {
                Some(v) => self.b.lit(&v, w),
                None => Err(format!("la constante « {} », dont la valeur n'est pas fournie", name)),
            },
            Opnd::Var { local, path, .. } if path.len() == 1 && path[0].idx.is_empty() && !(if *local { self.b.blocks[self.blk].loc.contains_key(&key(&path[0].name)) } else { self.b.globs.contains_key(&key(&path[0].name)) }) && self.b.number(self.blk, *local, &path[0].name).is_some() => {
                let v = self.b.number(self.blk, *local, &path[0].name).unwrap_or_default();
                self.b.lit(&v, w)
            }
            _ => {
                let (n, t) = self.b.find(self.blk, o, w)?;
                self.b.fits(&n, &t, w)?;
                if let Some(g) = self.glob(o) {
                    g.read = true;
                }
                Ok(n)
            }
        }
    }
    /// Variable globale que désigne un opérande.
    fn glob(&mut self, o: &Opnd) -> Option<&mut Glob> {
        let k = match o {
            Opnd::Var { local: false, path, .. } => key(&path[0].name),
            Opnd::Addr(a) => self.b.by_addr.get(&names::addr(a))?.clone(),
            _ => return None,
        };
        self.b.globs.get_mut(&k)
    }
    /// Variable dans laquelle on écrit.
    pub fn dest(&mut self, o: &Opnd, w: &Want) -> Result<String, String> {
        let (n, t) = self.b.find(self.blk, o, w)?;
        self.b.fits(&n, &t, w)?;
        self.wrote(o);
        Ok(n)
    }
    pub fn wrote(&mut self, o: &Opnd) {
        if let Some(g) = self.glob(o) {
            g.written = true;
        }
    }
    pub fn inst(&mut self, o: &Opnd, k: &str) -> Result<String, String> {
        let k = kind_static(k);
        let (n, t) = self.b.find(self.blk, o, &Want::Inst(k))?;
        self.b.settle(&n, &t, k)?;
        Ok(n)
    }
    pub fn known_ty(&self, t: &str) -> Result<(), String> {
        let k = key(t.trim_matches('"'));
        if k.is_empty() || base_ty(&k).is_some() || self.b.named(&k).is_some() || matches!(k.as_str(), "VARIANT" | "VOID" | "STRUCT") {
            return Ok(());
        }
        Err(format!("un calcul en {}", why_ty(&k)))
    }
    pub fn skipped(&mut self, blk: &str, pin: &str) {
        let x = (blk.to_string(), pin.to_uppercase());
        if !self.b.skipped.contains(&x) {
            self.b.skipped.push(x);
        }
    }
    /// Bloc appelé par une boîte.
    pub fn target(&mut self, p: &Part) -> Result<Target, String> {
        let mut fb = p.call.as_ref().and_then(|n| self.b.blkidx.get(&key(n)).copied());
        let mut inst = String::new();
        if let (None, Some(o)) = (&p.call, &p.inst) {
            // Texte SIMATIC SD : « "Nom"( ... ) » est un FC, ou l'instance d'un FB
            let Opnd::Var { local, path, .. } = o else { return Err("un appel sans nom de bloc".into()) };
            if !*local && path.len() == 1 {
                fb = self.b.blkidx.get(&key(&path[0].name)).copied();
            }
            if fb.is_none() {
                if !*local && path.len() == 1 && !self.b.globs.contains_key(&key(&path[0].name)) {
                    return Err(format!("le bloc « {} » n'est pas fourni", path[0].name));
                }
                match self.b.find(self.blk, o, &Want::InstFb(0))? {
                    (n, Nt::Fb(k)) => {
                        fb = Some(k);
                        inst = n;
                    }
                    (_, Nt::Lost(r)) => return Err(r),
                    (n, _) => return Err(format!("« {} » n'est pas l'instance d'un FB", n)),
                }
            }
        }
        let Some(k) = fb else { return Err(format!("le bloc « {} » n'est pas fourni", p.call.clone().unwrap_or_default())) };
        if self.b.blocks[k].kind == Kind::Ob {
            return Err("l'appel d'un OB".into());
        }
        if self.b.blocks[k].kind == Kind::Fb && inst.is_empty() {
            let Some(o) = &p.inst else { return Err(format!("« {} » sans instance", self.b.blocks[k].orig)) };
            match self.b.find(self.blk, o, &Want::InstFb(k))? {
                (n, Nt::Fb(j)) if j == k => inst = n,
                (_, Nt::Lost(r)) => return Err(r),
                (n, _) => return Err(format!("« {} » n'est pas une instance de « {} »", n, self.b.blocks[k].orig)),
            }
        }
        let b = &mut self.b.blocks[k];
        b.called = true;
        let mut t = Target { name: b.name.clone(), inst, params: Vec::new(), lost: Vec::new() };
        for n in &b.order {
            let l = &b.loc[n];
            if !matches!(l.sec, Sec::In | Sec::Out | Sec::InOut) {
                continue;
            }
            let w = match &l.ty {
                Nt::S("BOOL") => Want::Bool,
                Nt::S(k @ ("INT" | "DINT" | "TIME")) => Want::Num(k.to_string()),
                Nt::St(s) => Want::St(*s),
                _ => {
                    t.lost.push(n.clone());
                    continue;
                }
            };
            t.params.push((n.clone(), l.new.clone(), l.sec, w));
        }
        Ok(t)
    }
    /// Opérande tel qu'écrit dans TIA, pour le compte rendu.
    pub fn show(&self, o: &Opnd) -> String {
        match o {
            Opnd::Lit(v) => v.clone(),
            Opnd::Const { name, .. } => name.clone(),
            Opnd::Addr(a) => a.clone(),
            Opnd::Bad(b) => format!("({})", b),
            Opnd::Var { path, .. } => path
                .iter()
                .map(|s| {
                    let i: Vec<String> = s.idx.iter().map(|i| match i { Idx::N(n) => n.to_string(), Idx::Const(_, n) => n.clone(), Idx::Var => "…".into() }).collect();
                    if i.is_empty() { s.name.clone() } else { format!("{}[{}]", s.name, i.join(",")) }
                })
                .collect::<Vec<_>>()
                .join("."),
        }
    }
    // Pour la réécriture du SCL
    /// Nom et type d'une variable ; `w` : ce que l'on attend d'elle, si elle n'est déclarée nulle part.
    pub fn path(&mut self, o: &Opnd, read: bool, w: &Want) -> Result<(String, Want), String> {
        let (n, t) = self.b.find(self.blk, o, w)?;
        if let Some(g) = self.glob(o) {
            g.read |= read;
        }
        let w = match t {
            Nt::Lost(r) => return Err(r),
            Nt::S("BOOL") => Want::Bool,
            Nt::S(k @ ("INT" | "DINT" | "TIME")) => Want::Num(k.into()),
            Nt::St(s) => Want::St(s),
            _ => Want::Num(String::new()),
        };
        Ok((n, w))
    }
    /// Type d'une variable déjà connue ; ne crée rien.
    pub fn known(&mut self, o: &Opnd) -> Option<Want> {
        match o {
            // Un bloc de données non fourni se remplit à l'usage : le lire ici fixerait un type au hasard
            Opnd::Var { local: false, path, .. } if self.b.globs.get(&key(&path[0].name)).is_none_or(|g| g.missing && path.len() > 1) => None,
            _ => self.path(o, true, &Want::Num(String::new())).ok().map(|x| x.1),
        }
    }
    pub fn constant(&self, local: bool, n: &str) -> Option<String> {
        let k = key(n);
        if (local && self.b.blocks[self.blk].loc.contains_key(&k)) || (!local && self.b.globs.contains_key(&k)) {
            return None;
        }
        self.b.number(self.blk, local, n)
    }
    pub fn is_local(&self, n: &str) -> bool {
        self.b.blocks[self.blk].loc.contains_key(&key(n))
    }
    /// Sorte d'une instance déjà connue (TON, CTU...), sinon rien.
    pub fn inst_kind(&mut self, o: &Opnd) -> Option<&'static str> {
        if let Opnd::Var { local: false, path, .. } = o {
            if !self.b.globs.contains_key(&key(&path[0].name)) {
                return None;
            }
        }
        match self.b.find(self.blk, o, &Want::Num(String::new())) {
            Ok((_, Nt::S(k))) if is_inst(&Nt::S(k)) => Some(k),
            Ok((_, Nt::Auto(a))) => Some(self.b.autos[a].unwrap_or("TON")),
            _ => None,
        }
    }
    pub fn block_named(&mut self, n: &str) -> Option<String> {
        let k = *self.b.blkidx.get(&key(n))?;
        self.b.blocks[k].called = true;
        Some(self.b.blocks[k].name.clone())
    }
}

/// Noms globaux cités par un réseau (pour qu'aucune variable locale ne porte le même nom ici).
fn cited(b: &Block, out: &mut Vec<Opnd>) {
    for n in &b.nets {
        match &n.body {
            Body::Graph(g) => {
                for p in &g.parts {
                    out.extend(p.inst.iter().cloned());
                    out.extend(p.outs.iter().map(|x| x.1.clone()));
                    out.extend(p.ins.iter().filter_map(|x| if let Src::Op(o) = &x.1 { Some(o.clone()) } else { None }));
                    if let Some(c) = &p.call {
                        out.push(Opnd::Var { local: false, path: vec![Seg { name: c.clone(), idx: Vec::new() }], info: None });
                    }
                }
            }
            Body::Scl(t) => super::scl::cited(t, out),
            _ => {}
        }
    }
}

/// Repère les blocs exécutés plusieurs fois par cycle : appelés à plusieurs endroits, ou depuis un tel bloc.
fn many_calls(b: &mut Build, src: &[Block]) {
    let mut calls: Vec<Vec<usize>> = vec![Vec::new(); b.blocks.len()]; // appelants de chaque bloc
    for (k, x) in src.iter().enumerate() {
        let of = |b: &Build, o: &Opnd| -> Option<usize> {
            let Opnd::Var { local, path, .. } = o else { return None };
            let n = key(&path[0].name);
            if !*local {
                if let Some(f) = b.blkidx.get(&n) {
                    return Some(*f);
                }
            }
            match if *local { b.blocks[k].loc.get(&n).map(|l| &l.ty) } else { b.globs.get(&n).map(|g| &g.ty) } {
                Some(Nt::Fb(f)) => Some(*f),
                _ => None,
            }
        };
        for n in &x.nets {
            match &n.body {
                Body::Graph(g) => {
                    for q in g.parts.iter().filter(|q| q.name == "Call") {
                        let f = q.call.as_ref().and_then(|c| b.blkidx.get(&key(c)).copied()).or_else(|| q.inst.as_ref().and_then(|o| of(b, o)));
                        if let Some(f) = f {
                            calls[f].push(k);
                        }
                    }
                }
                Body::Scl(t) => {
                    let mut c = Vec::new();
                    super::scl::cited(t, &mut c);
                    for f in c.iter().filter_map(|o| of(b, o)) {
                        calls[f].push(k);
                    }
                }
                _ => {}
            }
        }
    }
    for k in 0..calls.len() {
        b.blocks[k].multi = calls[k].len() > 1;
    }
    loop {
        let more: Vec<usize> = (0..calls.len()).filter(|k| !b.blocks[*k].multi && calls[*k].iter().any(|c| b.blocks[*c].multi)).collect();
        if more.is_empty() {
            return;
        }
        more.iter().for_each(|k| b.blocks[*k].multi = true);
    }
}

/// Rôle d'un OB dans TIA.
#[derive(PartialEq, Clone, Copy)]
pub(super) enum Role {
    Main,
    Start,
    Cyclic,
    Other,
}
fn role(b: &Block) -> Role {
    let e = b.event.to_uppercase();
    let n = b.name.to_uppercase();
    // Le format SIMATIC SD n'écrit pas la sorte d'un OB : son numéro ou, à défaut, son nom la donne
    let by_name = e.is_empty() && (b.number == 0 || b.number >= 123);
    if e.contains("STARTUP") || b.number == 100 || (by_name && ["STARTUP", "ANLAUF", "DEMARRAGE", "DÉMARRAGE"].iter().any(|w| n.contains(w))) {
        Role::Start
    } else if by_name && n.contains("CYCLIC") {
        Role::Cyclic
    } else if by_name && (n.contains("INTERRUPT") || n.contains("ERROR")) {
        Role::Other
    } else if e.contains("PROGRAMCYCLE") || (e.is_empty() && (b.number <= 1 || b.number >= 123)) {
        Role::Main
    } else if e.contains("CYCLICINTERRUPT") || (30..=38).contains(&b.number) {
        Role::Cyclic
    } else {
        Role::Other
    }
}

/// Mémentos de cadence de TIA : demi-période en millisecondes.
pub(super) fn clock_ms(n: &str) -> Option<i64> {
    let k = key(n);
    Some(match k.strip_prefix("CLOCK_")?.strip_suffix("HZ")? {
        "10" => 50,
        "5" => 100,
        "2.5" => 200,
        "2" => 250,
        "1.25" => 400,
        "1" => 500,
        "0.625" => 800,
        "0.5" => 1000,
        _ => return None,
    })
}

pub fn build(mut p: Project, files: Vec<(String, Result<usize, String>)>, io: &[(String, bool, bool)]) -> Result<String, String> {
    let mut b = Build {
        io: io.to_vec(),
        names: io.iter().map(|d| d.0.clone()).collect(),
        globs: HashMap::new(),
        order: Vec::new(),
        by_addr: HashMap::new(),
        sts: Vec::new(),
        tyidx: HashMap::new(),
        autos: Vec::new(),
        blkidx: HashMap::new(),
        blocks: Vec::new(),
        consts: p.consts.iter().map(|c| (key(&c.0), c.1.clone())).collect(),
        notes: std::mem::take(&mut p.notes),
        lost: Vec::new(),
        skipped: Vec::new(),
        first: false,
        extra: Vec::new(),
    };
    b.names.extend(["PREMIER_CYCLE".to_string(), "CYCLE_FAIT".to_string()]);
    // Un bloc donné deux fois (en XML et en texte, par exemple) n'est pris qu'une fois
    let mut seen = HashSet::new();
    let n0 = p.blocks.len();
    p.blocks.retain(|x| seen.insert(key(&x.name)));
    if p.blocks.len() < n0 {
        b.notes.push(format!("{} blocs sont dans plusieurs fichiers : le premier de chaque est gardé.", n0 - p.blocks.len()));
    }
    p.dbs.retain(|x| seen.insert(key(&x.name)));
    if p.blocks.is_empty() && p.dbs.is_empty() && p.types.is_empty() {
        let e: Vec<String> = files.iter().filter_map(|f| f.1.as_ref().err().map(|e| format!("{} : {}", f.0, e))).take(4).collect();
        return Err(if e.is_empty() { "Aucun bloc de programme dans ces fichiers.".into() } else { e.join("\n") });
    }
    if p.blocks.len() > MAX_BLOCKS {
        return Err(format!("{} blocs : ouvrez-en {} au plus à la fois.", p.blocks.len(), MAX_BLOCKS));
    }

    // ---- 1. Blocs ----
    let mut main: Option<usize> = None;
    let mut roles: Vec<(usize, Role)> = Vec::new();
    for x in &p.blocks {
        let k = b.blocks.len();
        let mut kind = x.kind;
        let mut name = String::new();
        if x.kind == Kind::Ob {
            let r = role(x);
            if r == Role::Main && main.is_none() {
                main = Some(k);
                name = "MAIN".into();
                b.names.insert(name.clone());
            } else {
                kind = Kind::Fc; // appelé depuis MAIN
                roles.push((k, r));
            }
        }
        if name.is_empty() {
            name = names::take(&x.name, &mut b.names);
        }
        let lang = match x.lang.to_uppercase().as_str() {
            "LAD" | "F_LAD" => "LAD",
            "FBD" | "F_FBD" => "FBD",
            _ if x.nets.iter().any(|n| matches!(n.body, Body::Graph(_))) => "LAD",
            _ => "SCL",
        };
        let title = one(&if x.title.is_empty() { x.name.clone() } else { x.title.clone() }, 120);
        b.blkidx.insert(key(&x.name), k);
        b.blocks.push(Ob { name, orig: x.name.clone(), kind, stub: false, lang, title, loc: HashMap::new(), order: Vec::new(), consts: HashMap::new(), tmps: 0, tmp_pre: "TMP_".into(), nets: Vec::new(), body: String::new(), total: x.nets.len(), bad: Vec::new(), scl: Vec::new(), called: false, multi: false });
    }
    // Blocs appelés mais non fournis (le XML donne leurs paramètres) : un bloc vide garde l'appel visible
    let mut stubs: Vec<(usize, Vec<(Sec, Member)>)> = Vec::new();
    for x in &p.blocks {
        for n in &x.nets {
            let Body::Graph(g) = &n.body else { continue };
            for q in &g.parts {
                let Some(c) = &q.call else { continue };
                if b.blkidx.contains_key(&key(c)) || b.blocks.len() >= MAX_BLOCKS {
                    continue;
                }
                let secs = q
                    .params
                    .iter()
                    .filter_map(|(n, s, t)| {
                        let s = match s.as_str() {
                            "Input" => Sec::In,
                            "Output" => Sec::Out,
                            "InOut" => Sec::InOut,
                            "Return" => Sec::Ret,
                            _ => return None,
                        };
                        Some((s, Member { name: n.clone(), ty: parse_ty(t), init: String::new(), cmt: String::new() }))
                    })
                    .collect();
                let name = names::take(c, &mut b.names);
                stubs.push((b.blocks.len(), secs));
                b.blkidx.insert(key(c), b.blocks.len());
                b.blocks.push(Ob { name, orig: c.clone(), kind: if q.fb { Kind::Fb } else { Kind::Fc }, stub: true, lang: "SCL", title: one(&format!("{} (bloc non fourni)", c), 120), loc: HashMap::new(), order: Vec::new(), consts: HashMap::new(), tmps: 0, tmp_pre: "TMP_".into(), nets: Vec::new(), body: String::new(), total: 0, bad: Vec::new(), scl: Vec::new(), called: false, multi: false });
            }
        }
    }

    // ---- 2. Types, blocs de données, variables ----
    for t in &p.types {
        let k = key(&t.name);
        if b.tyidx.contains_key(&k) || b.blkidx.contains_key(&k) {
            continue;
        }
        let name = names::take(&t.name, &mut b.names);
        b.tyidx.insert(k, b.sts.len());
        b.sts.push(St { name, ..St::default() });
    }
    for t in &p.types {
        if let Some(s) = b.tyidx.get(&key(&t.name)).copied() {
            if b.sts[s].f.is_empty() {
                b.fill(s, &t.f, &t.name, 0);
            }
        }
    }
    for d in &p.dbs {
        if b.globs.contains_key(&key(&d.name)) || b.blkidx.contains_key(&key(&d.name)) {
            continue;
        }
        let new = names::take(&d.name, &mut b.names);
        let ty = match &d.of {
            Some(o) => b.ty(&MTy::Named(o.clone()), &d.name, 0),
            None => {
                b.sts.push(St::default());
                let s = b.sts.len() - 1;
                b.fill(s, &d.fields, &d.name, 0);
                for (path, v) in &d.sets {
                    // Valeurs de départ d'une source (.db) ; seulement les champs simples
                    let mut at = s;
                    for (k, seg) in path.iter().enumerate() {
                        let Some(i) = b.sts[at].idx.get(&key(&seg.name)).copied() else { break };
                        if k + 1 == path.len() && seg.idx.is_empty() && at == s {
                            let t = b.sts[at].f[i].ty.clone();
                            b.sts[at].f[i].init = b.init(&t, v);
                        } else if let Nt::St(x) = b.sts[at].f[i].ty {
                            at = x;
                        } else {
                            break;
                        }
                    }
                }
                Nt::St(s)
            }
        };
        let kind = if matches!(ty, Nt::St(_) | Nt::Fb(_)) { Gk::Db } else { Gk::Tag };
        b.add_glob(&d.name, new, ty, kind, false);
    }
    for t in &p.tags {
        b.add_tag(&t.name, &t.ty, &t.addr, &t.cmt, false);
    }

    // ---- 3. Interfaces ----
    let mut all: Vec<(usize, Vec<(Sec, Member)>)> = p.blocks.iter_mut().enumerate().map(|(k, x)| (k, std::mem::take(&mut x.secs))).collect();
    all.extend(stubs);
    // Une entrée ou une sortie peut devenir une pièce de l'usine, dont aucune variable locale ne peut porter le nom : celles
    // de l'usine, celles des tables, et les variables qui ne sont déclarées nulle part
    let mut pieces: HashSet<String> = b.io.iter().map(|d| d.0.clone()).collect();
    pieces.extend(["PREMIER_CYCLE".to_string(), "CYCLE_FAIT".to_string()]);
    pieces.extend(b.globs.values().filter(|g| matches!(names::span(&g.addr), Some(('I' | 'Q', _, _)))).map(|g| g.new.clone()));
    let mut c = Vec::new();
    p.blocks.iter().for_each(|x| cited(x, &mut c));
    for o in &c {
        if let Opnd::Var { local: false, path, .. } = o {
            let k = key(&path[0].name);
            if path.len() == 1 && !b.globs.contains_key(&k) && !b.blkidx.contains_key(&k) {
                pieces.insert(names::clean(&path[0].name));
            }
        }
    }
    for (k, secs) in &all {
        // Noms globaux que ce bloc utilise : ses variables locales ne doivent pas les cacher
        let mut taken = pieces.clone();
        if let Some(x) = p.blocks.get(*k) {
            let mut c = Vec::new();
            cited(x, &mut c);
            for o in c {
                if let Opnd::Var { local: false, path, .. } = &o {
                    let g = key(&path[0].name);
                    let n = b.globs.get(&g).map(|g| g.new.clone()).or_else(|| b.blkidx.get(&g).map(|k| b.blocks[*k].name.clone())).unwrap_or_else(|| names::clean(&path[0].name));
                    taken.insert(n);
                }
            }
        }
        while taken.iter().any(|n| n.starts_with(&b.blocks[*k].tmp_pre)) || secs.iter().any(|s| names::clean(&s.1.name).starts_with(&b.blocks[*k].tmp_pre)) {
            b.blocks[*k].tmp_pre = format!("X{}", b.blocks[*k].tmp_pre);
            if b.blocks[*k].tmp_pre.len() > 12 {
                break;
            }
        }
        for (sec, m) in secs {
            if *sec == Sec::Const {
                b.blocks[*k].consts.insert(key(&m.name), m.init.clone());
                continue;
            }
            if m.ty == MTy::Base("VOID".into()) || b.blocks[*k].loc.contains_key(&key(&m.name)) {
                continue;
            }
            let (mut sec, name) = if *sec == Sec::Ret { (Sec::Out, "Ret_Val") } else { (*sec, m.name.as_str()) };
            let kind = b.blocks[*k].kind;
            let from_ob = p.blocks.get(*k).is_some_and(|x| x.kind == Kind::Ob);
            if from_ob {
                sec = Sec::Temp; // un OB n'a que des variables temporaires
            }
            let mut ty = b.ty(&m.ty, name, 0);
            if is_inst(&ty) && (kind != Kind::Fb || sec != Sec::Stat) {
                ty = Nt::Lost("instance passée en paramètre".into());
            }
            if let Nt::St(s) = ty {
                b.sts[s].used = true;
            }
            if let Nt::Lost(w) = &ty {
                b.lost.push((format!("{}.{}", b.blocks[*k].orig, name), w.clone()));
            }
            let init = if kind == Kind::Fb && !matches!(sec, Sec::InOut | Sec::Temp) { b.init(&ty, &m.init) } else { String::new() };
            // Nom déjà pris par une variable globale : « START » devient « START_LOC » dans le bloc
            let new = if taken.contains(&names::clean(name)) { let n = names::clean(name); names::take(&format!("{}_LOC", &n[..n.len().min(names::MAX_LEN - 4)]), &mut taken) } else { names::take(name, &mut taken) };
            let cmt = b.cmt(name, &m.cmt);
            let o = &mut b.blocks[*k];
            o.order.push(key(name));
            o.loc.insert(key(name), Loc { orig: name.to_string(), new, ty, sec, init, cmt });
        }
    }

    many_calls(&mut b, &p.blocks);

    // ---- 4. Réseaux, programme principal, texte ----
    let n_src = p.blocks.len();
    for k in 0..n_src {
        let nets = std::mem::take(&mut p.blocks[k].nets);
        block_nets(&mut b, k, nets);
    }
    let main = super::out::main(&mut b, main, &roles);
    Ok(super::out::write(b, main, files))
}

/// Convertit les réseaux d'un bloc.
fn block_nets(b: &mut Build, k: usize, nets: Vec<super::Net>) {
    let lang = b.blocks[k].lang;
    let mut out: Vec<JNet> = Vec::new();
    let mut bad = Vec::new();
    let mut scl = Vec::new();
    let mut body = String::new();
    {
        let mut cx = Cx { b, blk: k, fbd: lang == "FBD", n: 0 };
        for (i, n) in nets.into_iter().enumerate() {
            let (t, c) = (one(&n.title, 80), one(&n.cmt, 300));
            if lang == "SCL" {
                if let Body::Scl(src) = &n.body {
                    match super::scl::rewrite(src, &mut cx) {
                        Ok(s) => body.push_str(&s),
                        Err(w) => {
                            body.push_str(&format!("// Non repris : {}\n", one(&w, 200)));
                            body.push_str(&super::scl::comment(src));
                            bad.push((i, 0, t, w));
                        }
                    }
                } else if let Body::Other(w) = n.body {
                    bad.push((i, 0, t, w));
                }
                continue;
            }
            let mut fail = |out: &mut Vec<JNet>, w: String, text: String| {
                let c2 = one(&format!("Non repris : {}. {}", w, text), 300);
                bad.push((i, out.len(), t.clone(), w));
                out.push(JNet::note(&one(&format!("À refaire : {}", if t.is_empty() { format!("réseau {} de TIA", i + 1) } else { t.clone() }), 80), &c2));
            };
            match n.body {
                Body::Empty => out.push(JNet::note(&t, &c)),
                Body::Other(w) => fail(&mut out, w, String::new()),
                Body::Graph(g) => match graph::convert(&g, &mut cx, &t, &c) {
                    Ok(v) => out.extend(v),
                    Err(w) => {
                        let d = graph::describe(&g, &cx);
                        fail(&mut out, w, d);
                    }
                },
                Body::Scl(src) => match super::scl::rewrite(&src, &mut cx) {
                    // Réseau SCL dans un bloc en schéma : l'atelier sait le convertir
                    Ok(s) => {
                        scl.push((out.len(), s));
                        out.push(JNet::note(&t, &c));
                    }
                    Err(w) => fail(&mut out, w, one(&src, 200)),
                },
            }
        }
    }
    // Un bloc de l'atelier compte 400 réseaux au plus (AT_MAX) ; MAIN en reçoit quelques-uns de plus
    if out.len() > 360 {
        let n = out.len() - 359;
        out.truncate(359);
        let w = format!("bloc trop long : ses {} derniers réseaux ne sont pas repris", n);
        bad.push((360, 359, String::new(), w.clone()));
        out.push(JNet::note("À refaire : suite du bloc", &w));
    }
    let o = &mut b.blocks[k];
    o.nets = out.iter().map(|n| n.json()).collect();
    o.bad = bad;
    o.scl = scl;
    o.body = body;
}
