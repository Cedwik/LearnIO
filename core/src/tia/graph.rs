//! Réseau LAD ou FBD de TIA (éléments et fils) → réseaux de l'atelier de Learn I/O (série, parallèle, sorties).
//!
//! TIA évalue un réseau dans l'ordre : le courant d'un nœud est calculé une fois, puis chaque sortie est écrite. Ici un
//! réseau ne porte qu'une condition et ses sorties : un réseau de TIA à plusieurs branches en donne donc plusieurs. Si une
//! sortie écrite entre-temps change une condition déjà évaluée, la valeur du nœud est d'abord gardée dans une variable
//! temporaire : le programme garde exactement le même sens.

use super::build::{Cx, Want};
use super::{js, Opnd, Sec};
use std::collections::{BTreeSet, HashMap};

pub const MAX_PARTS: usize = 600;
const MAX_DEEP: usize = 100;
const MAX_ELEMS: usize = 60_000;
// Limites d'un réseau de l'atelier (AT_MAX dans site/app/21-atelier-modele.js)
const SER: usize = 16;
const BR: usize = 8;
const DEPTH: usize = 6;
const OUTS: usize = 8;

/// D'où vient le courant (ou la valeur) d'une broche.
#[derive(Clone, PartialEq, Debug)]
pub enum Src {
    Rail,
    Op(Opnd),
    Out(usize, String),
    Open,
}
#[derive(Clone, Default, Debug)]
pub struct Part {
    pub name: String,
    /// Broches inversées
    pub neg: Vec<String>,
    pub inst: Option<Opnd>,
    pub tpl: Vec<(String, String)>,
    /// Formule d'une boîte CALCULATE
    pub eq: String,
    /// Appel d'un FC ou d'un FB : nom du bloc, et ses paramètres quand le fichier les donne (nom, section, type)
    pub call: Option<String>,
    pub fb: bool,
    pub params: Vec<(String, String, String)>,
    pub ins: Vec<(String, Src)>,
    pub outs: Vec<(String, Opnd)>,
}
#[derive(Default, Clone)]
pub struct Graph {
    pub parts: Vec<Part>,
    /// Raison pour laquelle ce réseau ne peut pas être repris
    pub why: Option<String>,
}

/// Élément d'un réseau ; le nombre est l'élément de TIA dont il vient (pour reconnaître un tronc commun).
#[derive(Clone, PartialEq, Debug)]
enum E {
    No(String, usize),
    Nc(String, usize),
    P(String, usize),
    N(String, usize),
    Not(usize),
    Cmp(&'static str, String, String, usize),
    Par(bool, Vec<Vec<E>>, usize),
}
enum O {
    Coil(&'static str, String),
    Box { f: String, i: String, p: Vec<(String, String)>, q: String, b: String },
}
pub struct JNet {
    t: String,
    c: String,
    s: Vec<E>,
    o: Vec<O>,
}

impl JNet {
    /// Réseau vide avec un titre et un commentaire : ce qui n'est pas repris reste visible à sa place.
    pub fn note(t: &str, c: &str) -> JNet {
        JNet { t: t.into(), c: c.into(), s: Vec::new(), o: Vec::new() }
    }
    pub fn json(&self) -> String {
        let o: Vec<String> = self
            .o
            .iter()
            .map(|o| match o {
                O::Coil(k, v) => format!("{{\"k\":\"{}\",\"v\":{}}}", k, js(v)),
                O::Box { f, i, p, q, b } => {
                    let p: Vec<String> = p.iter().map(|(k, v)| format!("{}:{}", js(k), js(v))).collect();
                    let b = if b.is_empty() { String::new() } else { format!(",\"b\":{}", js(b)) };
                    format!("{{\"k\":\"box\",\"f\":{},\"i\":{},\"p\":{{{}}},\"q\":{}{}}}", js(f), js(i), p.join(","), js(q), b)
                }
            })
            .collect();
        format!("{{\"t\":{},\"c\":{},\"s\":{},\"o\":[{}]}}", js(&self.t), js(&self.c), jl(&self.s), o.join(","))
    }
}
fn jl(l: &[E]) -> String {
    let v: Vec<String> = l
        .iter()
        .map(|e| match e {
            E::No(v, _) => format!("{{\"k\":\"no\",\"v\":{}}}", js(v)),
            E::Nc(v, _) => format!("{{\"k\":\"nc\",\"v\":{}}}", js(v)),
            E::P(v, _) => format!("{{\"k\":\"p\",\"v\":{}}}", js(v)),
            E::N(v, _) => format!("{{\"k\":\"n\",\"v\":{}}}", js(v)),
            E::Not(_) => "{\"k\":\"not\"}".to_string(),
            E::Cmp(op, a, b, _) => format!("{{\"k\":\"cmp\",\"op\":\"{}\",\"a\":{},\"b\":{}}}", op, js(a), js(b)),
            E::Par(x, br, _) => format!("{{\"k\":\"par\",{}\"br\":[{}]}}", if *x { "\"x\":1," } else { "" }, br.iter().map(|b| jl(b)).collect::<Vec<_>>().join(",")),
        })
        .collect();
    format!("[{}]", v.join(","))
}

fn has_not(l: &[E]) -> bool {
    l.iter().any(|e| match e {
        E::Not(_) => true,
        E::Par(_, br, _) => br.iter().any(|b| has_not(b)),
        _ => false,
    })
}
fn has_x(l: &[E]) -> bool {
    l.iter().any(|e| matches!(e, E::Par(x, br, _) if *x || br.iter().any(|b| has_x(b))))
}
fn count(l: &[E]) -> usize {
    l.iter().map(|e| if let E::Par(_, br, _) = e { 1 + br.iter().map(|b| count(b)).sum::<usize>() } else { 1 }).sum()
}
fn depth(l: &[E]) -> usize {
    l.iter().map(|e| if let E::Par(_, br, _) = e { 1 + br.iter().map(|b| depth(b)).max().unwrap_or(0) } else { 0 }).max().unwrap_or(0)
}
fn reads<'a>(l: &'a [E], out: &mut Vec<&'a str>) {
    for e in l {
        match e {
            E::No(v, _) | E::Nc(v, _) | E::P(v, _) | E::N(v, _) => out.push(v),
            E::Cmp(_, a, b, _) => {
                out.push(a);
                out.push(b);
            }
            E::Par(_, br, _) => br.iter().for_each(|b| reads(b, out)),
            E::Not(_) => {}
        }
    }
}
/// Contraire d'une série sans NOT (De Morgan). Un front n'a pas de contraire simple : None.
fn negate(l: &[E]) -> Option<Vec<E>> {
    if l.len() != 1 {
        if l.is_empty() {
            return Some(vec![never(usize::MAX)]);
        }
        let br: Option<Vec<Vec<E>>> = l.iter().map(|e| negate(std::slice::from_ref(e))).collect();
        return Some(vec![E::Par(false, br?, usize::MAX)]);
    }
    Some(match &l[0] {
        E::No(v, k) => vec![E::Nc(v.clone(), *k)],
        E::Nc(v, k) => vec![E::No(v.clone(), *k)],
        E::Cmp(op, a, b, k) => {
            let n = match *op {
                "==" => "<>",
                "<>" => "==",
                "<" => ">=",
                "<=" => ">",
                ">" => "<=",
                _ => "<",
            };
            vec![E::Cmp(n, a.clone(), b.clone(), *k)]
        }
        E::Par(true, br, k) => {
            let mut br = br.clone();
            br[0] = negate(&br[0])?;
            vec![E::Par(true, br, *k)]
        }
        E::Par(false, br, _) => {
            let mut out = Vec::new();
            for b in br {
                out.extend(negate(b)?);
            }
            out
        }
        _ => return None,
    })
}
/// Toujours faux : l'atelier n'a pas de contact « FALSE ».
fn never(k: usize) -> E {
    E::Cmp("==", "1".into(), "0".into(), k)
}

enum Stop {
    /// Le nœud doit être gardé dans une variable temporaire : on recommence le réseau
    Again(Key),
    Why(String),
}
impl From<String> for Stop {
    fn from(s: String) -> Self {
        Stop::Why(s)
    }
}
impl From<&str> for Stop {
    fn from(s: &str) -> Self {
        Stop::Why(s.into())
    }
}
type R<X> = Result<X, Stop>;
type Key = (usize, String);

struct Em<'a, 'b> {
    g: &'a Graph,
    cx: &'a mut Cx<'b>,
    nets: Vec<JNet>,
    state: Vec<u8>,
    seen: HashMap<Key, u32>,
    need: &'a BTreeSet<Key>,
    snap: HashMap<Key, String>,
    wrote: Vec<(String, u32)>,
    wall: u32,
    clock: u32,
    budget: usize,
    outv: HashMap<Key, String>,
    last: Option<Src>,
    users: HashMap<Key, Vec<usize>>,
}

/// Convertit un réseau. Rend les réseaux obtenus, ou la raison pour laquelle il ne peut pas l'être.
pub fn convert(g: &Graph, cx: &mut Cx, title: &str, cmt: &str) -> Result<Vec<JNet>, String> {
    if let Some(w) = &g.why {
        return Err(w.clone());
    }
    if g.parts.len() > MAX_PARTS {
        return Err("réseau trop grand".into());
    }
    let g = &plain(g);
    let mut users: HashMap<Key, Vec<usize>> = HashMap::new();
    for (k, p) in g.parts.iter().enumerate() {
        for (_, s) in &p.ins {
            if let Src::Out(q, pin) = s {
                if *q >= g.parts.len() {
                    return Err("réseau incohérent".into());
                }
                users.entry((*q, pin.clone())).or_default().push(k);
            }
        }
    }
    let mut need: BTreeSet<Key> = BTreeSet::new();
    for _ in 0..40 {
        cx.tmp_reset();
        let mut e = Em {
            g,
            cx,
            nets: Vec::new(),
            state: vec![0; g.parts.len()],
            seen: HashMap::new(),
            need: &need,
            snap: HashMap::new(),
            wrote: Vec::new(),
            wall: 0,
            clock: 1,
            budget: 0,
            outv: HashMap::new(),
            last: None,
            users: users.clone(),
        };
        let r = (0..g.parts.len()).try_for_each(|k| e.touch(k, 0));
        let mut nets = std::mem::take(&mut e.nets);
        match r {
            Ok(()) => {
                for (k, n) in nets.iter_mut().enumerate() {
                    n.t = if k == 0 { title.to_string() } else if title.is_empty() { "(suite)".into() } else { format!("{} (suite)", title.chars().take(70).collect::<String>()) };
                    if k == 0 {
                        n.c = cmt.to_string();
                    }
                    if !e.cx.fbd && has_x(&n.s) {
                        return Err("OU exclusif (XOR)".into());
                    }
                }
                if nets.is_empty() {
                    return Err("aucune sortie dans ce réseau".into());
                }
                return Ok(nets);
            }
            Err(Stop::Why(w)) => return Err(w),
            Err(Stop::Again(k)) => {
                if !need.insert(k) {
                    return Err("réseau trop entremêlé".into());
                }
            }
        }
    }
    Err("réseau trop entremêlé".into())
}

/// Une broche inversée (petit rond du logigramme) devient un NOT sur son fil. Restent telles quelles celles que la
/// conversion lit directement : la variable d'un contact ou d'une bobine, les entrées d'une porte.
fn plain(g: &Graph) -> Graph {
    let mut o = g.clone();
    for k in 0..g.parts.len() {
        let p = &g.parts[k];
        if matches!(p.name.as_str(), "O" | "A" | "X") {
            continue;
        }
        for pin in p.neg.iter().filter(|n| *n != "operand") {
            if let Some(j) = p.ins.iter().position(|x| x.0 == *pin) {
                let src = o.parts[k].ins[j].1.clone();
                o.parts.push(Part { name: "Not".into(), ins: vec![("in".into(), src)], ..Part::default() });
                o.parts[k].ins[j].1 = Src::Out(o.parts.len() - 1, "out".into());
            }
        }
        o.parts[k].neg.retain(|n| n == "operand");
    }
    o
}

/// Texte court d'un réseau qui n'est pas repris : ce qu'il contenait, pour pouvoir le refaire.
pub fn describe(g: &Graph, cx: &Cx) -> String {
    let mut out: Vec<String> = Vec::new();
    for p in &g.parts {
        if p.name == "@node" || p.name == "O" || p.name == "Not" {
            continue;
        }
        let mut a: Vec<String> = Vec::new();
        for (pin, s) in &p.ins {
            if let Src::Op(o) = s {
                let v = cx.show(o);
                a.push(if pin == "operand" { format!("{}{}", if p.neg.contains(pin) { "/" } else { "" }, v) } else { format!("{}={}", pin.to_uppercase(), v) });
            }
        }
        for (pin, o) in &p.outs {
            a.push(format!("{}→{}", pin.to_uppercase(), cx.show(o)));
        }
        let n = p.call.clone().unwrap_or_else(|| p.name.clone());
        out.push(match n.as_str() {
            "Contact" => a.join(" "),
            "Coil" => format!("( {} )", a.join(" ")),
            "SCoil" => format!("(S {})", a.join(" ")),
            "RCoil" => format!("(R {})", a.join(" ")),
            _ => format!("{}({})", n, a.join(", ")),
        });
    }
    out.join(" · ")
}

/// Broche de sortie qui laisse simplement passer le courant d'une broche d'entrée.
fn through(p: &Part, pin: &str) -> Option<&'static str> {
    match (p.name.as_str(), pin) {
        ("Coil" | "SCoil" | "RCoil" | "SetCoil" | "ResetCoil" | "PCoil" | "NCoil", "out") => Some("in"),
        (_, "eno") => Some("en"),
        _ => None,
    }
}
/// Éléments qui ne font que conduire le courant (les autres écrivent quelque chose).
fn passive(n: &str) -> bool {
    matches!(n, "@node" | "Contact" | "Not" | "O" | "A" | "X" | "PContact" | "NContact" | "PBox" | "NBox" | "Eq" | "Ne" | "Gt" | "Ge" | "Lt" | "Le" | "InRange" | "OutRange")
}

impl Em<'_, '_> {
    fn pin(&self, p: usize, n: &str) -> Src {
        self.g.parts[p].ins.iter().find(|x| x.0 == n).map(|x| x.1.clone()).unwrap_or(Src::Open)
    }
    fn neg(&self, p: usize, n: &str) -> bool {
        self.g.parts[p].neg.iter().any(|x| x == n)
    }
    /// Vraie source d'un courant : à travers les bobines, les EN/ENO et les nœuds à une seule arrivée.
    fn canon(&self, s: &Src) -> Src {
        let mut s = s.clone();
        for _ in 0..MAX_PARTS {
            let Src::Out(p, pin) = &s else { return s };
            let part = &self.g.parts[*p];
            let next = if part.name == "@node" && part.ins.len() == 1 {
                part.ins[0].1.clone()
            } else if let Some(i) = through(part, pin) {
                match self.pin(*p, i) {
                    Src::Open if i == "en" => Src::Rail, // EN non relié : toujours exécuté
                    x => x,
                }
            } else {
                return s;
            };
            s = next;
        }
        Src::Open
    }
    fn touch(&mut self, k: usize, d: usize) -> R<()> {
        match self.state[k] {
            2 => return Ok(()),
            1 => return Err("un fil de ce réseau revient en arrière".into()),
            _ => {}
        }
        if d > MAX_DEEP {
            return Err("réseau trop profond".into());
        }
        self.state[k] = 1;
        let g = self.g;
        for (_, s) in &g.parts[k].ins {
            if let Src::Out(q, _) = s {
                self.touch(*q, d + 1)?;
            }
        }
        if self.state[k] == 2 {
            return Ok(()); // bobine déjà réunie à la boîte qui la commande
        }
        if !passive(&self.g.parts[k].name) {
            self.act(k)?;
        }
        self.state[k] = 2;
        Ok(())
    }

    // ---- Conditions ----
    fn op_elem(&mut self, o: &Opnd, nc: bool, k: usize) -> R<Vec<E>> {
        let v = self.cx.opnd(o, &Want::Bool)?;
        Ok(match (v.as_str(), nc) {
            ("TRUE", false) | ("FALSE", true) => Vec::new(),
            ("FALSE", false) | ("TRUE", true) => vec![never(k)],
            (_, false) => vec![E::No(v, k)],
            _ => vec![E::Nc(v, k)],
        })
    }
    fn eval(&mut self, s: &Src, d: usize) -> R<Vec<E>> {
        if d > MAX_DEEP {
            return Err("réseau trop profond".into());
        }
        let s = self.canon(s);
        let key: Key = match s {
            Src::Rail => return Ok(Vec::new()),
            Src::Open => return Err("une broche n'est pas reliée".into()),
            Src::Op(o) => return self.op_elem(&o, false, usize::MAX),
            Src::Out(p, pin) => (p, pin),
        };
        if let Some(t) = self.snap.get(&key) {
            return Ok(vec![E::No(t.clone(), key.0)]);
        }
        if let Some(v) = self.outv.get(&key) {
            if self.g.parts[key.0].name.len() == 2 && self.seen.get(&key).is_some_and(|t| self.touched(v, *t)) && !self.need.contains(&key) {
                return Err(Stop::Again(key)); // sortie Q d'une bascule, dont la variable a changé depuis
            }
            return Ok(vec![E::No(v.clone(), key.0)]);
        }
        let e = self.raw(&key, d)?;
        self.budget += count(&e);
        if self.budget > MAX_ELEMS {
            return Err("réseau trop grand".into());
        }
        if self.need.contains(&key) {
            let t = self.tmp_of(e)?;
            self.snap.insert(key.clone(), t.clone());
            return Ok(vec![E::No(t, key.0)]);
        }
        match self.seen.get(&key) {
            Some(t) => {
                let mut r = Vec::new();
                reads(&e, &mut r);
                if r.iter().any(|v| self.touched(v, *t)) {
                    return Err(Stop::Again(key));
                }
            }
            None => {
                self.seen.insert(key, self.clock);
            }
        }
        Ok(e)
    }
    /// La variable `v` a-t-elle été écrite depuis l'instant `t` ?
    fn touched(&self, v: &str, t: u32) -> bool {
        if v.starts_with(|c: char| c.is_ascii_digit() || c == '-') || v.starts_with("T#") || v == "TRUE" || v == "FALSE" {
            return false;
        }
        let inside = |a: &str, b: &str| a.len() > b.len() && a.starts_with(b) && a.as_bytes()[b.len()] == b'.';
        self.wall > t || self.wrote.iter().any(|(w, k)| *k > t && (w == v || inside(v, w) || inside(w, v)))
    }
    fn raw(&mut self, key: &Key, d: usize) -> R<Vec<E>> {
        let p = key.0;
        let g = self.g;
        let part = &g.parts[p];
        let n = part.name.as_str();
        match n {
            "Contact" => {
                let mut e = self.eval(&self.pin(p, "in"), d + 1)?;
                let Src::Op(o) = self.pin(p, "operand") else { return Err("un contact sans variable".into()) };
                e.extend(self.op_elem(&o, self.neg(p, "operand"), p)?);
                Ok(e)
            }
            "Not" => {
                let mut e = self.eval(&self.pin(p, "in"), d + 1)?;
                e.push(E::Not(p));
                Ok(e)
            }
            "PContact" | "NContact" => {
                let s = if self.pin(p, "in") != Src::Open { self.pin(p, "in") } else { self.pin(p, "pre") };
                let mut e = if s == Src::Open { Vec::new() } else { self.eval(&s, d + 1)? };
                let Src::Op(o) = self.pin(p, "operand") else { return Err("un front sans variable".into()) };
                let v = self.cx.opnd(&o, &Want::Bool)?;
                e.push(self.edge(p, n == "PContact", v)?);
                Ok(e)
            }
            "PBox" | "NBox" => {
                // Front du courant : sur une seule variable, directement ; sinon le courant est d'abord gardé
                let e = self.eval(&self.pin(p, "in"), d + 1)?;
                let v = match e.as_slice() {
                    [E::No(v, _)] => v.clone(),
                    _ => self.tmp_of(e)?,
                };
                Ok(vec![self.edge(p, n == "PBox", v)?])
            }
            "Eq" | "Ne" | "Gt" | "Ge" | "Lt" | "Le" => {
                let mut e = self.pre(p, d)?;
                let w = self.num_ty(p)?;
                let (a, b) = (self.val(p, "in1", &w)?, self.val(p, "in2", &w)?);
                let op = match n {
                    "Eq" => "==",
                    "Ne" => "<>",
                    "Gt" => ">",
                    "Ge" => ">=",
                    "Lt" => "<",
                    _ => "<=",
                };
                e.push(E::Cmp(op, a, b, p));
                Ok(e)
            }
            "InRange" | "OutRange" => {
                let mut e = self.pre(p, d)?;
                let w = self.num_ty(p)?;
                let (lo, v, hi) = (self.val(p, "min", &w)?, self.val(p, "in", &w)?, self.val(p, "max", &w)?);
                if n == "InRange" {
                    e.push(E::Cmp(">=", v.clone(), lo, p));
                    e.push(E::Cmp("<=", v, hi, p));
                } else {
                    e.push(E::Par(false, vec![vec![E::Cmp("<", v.clone(), lo, p)], vec![E::Cmp(">", v, hi, p)]], p));
                }
                Ok(e)
            }
            "@node" | "O" | "X" => {
                let mut br = Vec::new();
                for (pin, s) in &part.ins {
                    let mut e = self.eval(s, d + 1)?;
                    if self.neg(p, pin) {
                        e = self.inverse(e)?;
                    }
                    br.push(e);
                }
                self.par(n == "X", br, p)
            }
            "A" => {
                let mut out: Vec<E> = Vec::new();
                for (pin, s) in &part.ins {
                    let mut e = self.eval(s, d + 1)?;
                    if self.neg(p, pin) {
                        e = self.inverse(e)?;
                    }
                    if !out.is_empty() && has_not(&e) {
                        e = vec![E::No(self.tmp_of(e)?, p)]; // un NOT inverserait aussi ce qui précède
                    }
                    out.extend(e);
                }
                Ok(out)
            }
            _ => Err(format!("la sortie {} de « {} »", key.1.to_uppercase(), n).into()),
        }
    }
    /// Front de `v`. Le site garde lui-même la mémoire d'un front, une par réseau ; dans un FC exécuté plusieurs fois par
    /// cycle, chaque appel a la sienne dans TIA : le front est alors écrit avec cette mémoire.
    fn edge(&mut self, p: usize, up: bool, v: String) -> R<E> {
        if !self.cx.own_edges() {
            return Ok(if up { E::P(v, p) } else { E::N(v, p) });
        }
        let Src::Op(m) = self.pin(p, "bit") else { return Err("un front sans mémoire, dans un FC appelé plusieurs fois".into()) };
        let m = self.cx.dest(&m, &Want::Bool)?;
        let t = self.tmp_of(if up { vec![E::No(v.clone(), p), E::Nc(m.clone(), p)] } else { vec![E::Nc(v.clone(), p), E::No(m.clone(), p)] })?;
        self.nets.push(JNet { t: String::new(), c: String::new(), s: vec![E::No(v, p)], o: vec![O::Coil("coil", m.clone())] });
        self.clock += 1;
        self.wrote(&m);
        self.snap.insert((p, "out".into()), t.clone());
        Ok(E::No(t, p))
    }
    /// Courant qui arrive à une comparaison ; en FBD, elle peut ne pas en avoir.
    fn pre(&mut self, p: usize, d: usize) -> R<Vec<E>> {
        match self.pin(p, "pre") {
            Src::Open => Ok(Vec::new()),
            s => self.eval(&s, d + 1),
        }
    }
    fn inverse(&mut self, e: Vec<E>) -> R<Vec<E>> {
        if !has_not(&e) {
            if let Some(n) = negate(&e) {
                return Ok(n);
            }
        }
        Ok(vec![E::Nc(self.tmp_of(e)?, usize::MAX)])
    }
    /// Branches en parallèle, écrites depuis la barre : le tronc commun est mis en facteur.
    fn par(&mut self, x: bool, mut br: Vec<Vec<E>>, p: usize) -> R<Vec<E>> {
        if br.is_empty() {
            return Err("un nœud sans arrivée".into());
        }
        let mut pre = Vec::new();
        if x {
            for b in br.iter_mut() {
                if b.is_empty() {
                    return Err("OU exclusif avec un fil direct".into());
                }
            }
        } else {
            while br.iter().all(|b| !b.is_empty() && b[0] == br[0][0]) {
                pre.push(br[0][0].clone());
                br.iter_mut().for_each(|b| {
                    b.remove(0);
                });
            }
            if br.iter().any(|b| b.is_empty()) {
                if br.iter().any(|b| has_not(b)) {
                    return Err("un NOT en parallèle d'un fil direct".into());
                }
                return Ok(pre);
            }
            // Un groupe en parallèle placé seul dans une branche se confond avec ce groupe-ci
            br = br
                .into_iter()
                .flat_map(|b| match b.as_slice() {
                    [E::Par(false, inner, _)] => inner.clone(),
                    _ => vec![b],
                })
                .collect();
        }
        if br.len() == 1 {
            pre.extend(br.pop().unwrap());
        } else {
            pre.push(E::Par(x, br, p));
        }
        Ok(pre)
    }
    /// Garde une condition dans une variable temporaire ; rend son nom.
    fn tmp_of(&mut self, e: Vec<E>) -> R<String> {
        let t = self.cx.tmp();
        let e = self.fit(e, 0)?;
        self.nets.push(JNet { t: String::new(), c: String::new(), s: e, o: vec![O::Coil("coil", t.clone())] });
        self.clock += 1;
        self.last = None;
        Ok(t)
    }
    /// Met une condition aux dimensions d'un réseau de l'atelier.
    fn fit(&mut self, mut e: Vec<E>, d: usize) -> R<Vec<E>> {
        for x in e.iter_mut() {
            if let E::Par(ex, br, k) = x {
                let deep = d + 1 + br.iter().map(|b| depth(b)).max().unwrap_or(0);
                if deep > DEPTH && d + 1 >= DEPTH - 1 {
                    if br.iter().any(|b| has_not(b)) {
                        return Err("réseau trop imbriqué".into());
                    }
                    let t = self.tmp_of(vec![E::Par(*ex, br.clone(), *k)])?;
                    *x = E::No(t, *k);
                    continue;
                }
                let mut nb = Vec::new();
                for b in br.iter() {
                    nb.push(self.fit(b.clone(), d + 1)?);
                }
                if nb.len() > BR {
                    if nb.iter().any(|b| has_not(b)) {
                        return Err("trop de branches en parallèle".into());
                    }
                    let mut keep = Vec::new();
                    for c in nb.chunks(BR) {
                        if c.len() == 1 {
                            keep.push(c[0].clone());
                        } else {
                            keep.push(vec![E::No(self.tmp_of(vec![E::Par(*ex, c.to_vec(), *k)])?, *k)]);
                        }
                    }
                    if keep.len() > BR {
                        return Err("trop de branches en parallèle".into());
                    }
                    nb = keep;
                }
                *br = nb;
            }
        }
        while e.len() > SER {
            if d > 0 && has_not(&e[..SER]) {
                return Err("trop de conditions en série".into());
            }
            let rest = e.split_off(SER);
            let t = self.tmp_of(e)?;
            e = vec![E::No(t, usize::MAX)];
            e.extend(rest);
        }
        Ok(e)
    }

    // ---- Valeurs ----
    /// Type des données d'une boîte (gabarit « SrcType »).
    fn num_ty(&self, p: usize) -> R<Want> {
        let mut w = String::new();
        for (k, v) in &self.g.parts[p].tpl {
            if matches!(k.as_str(), "SrcType" | "DestType" | "value_type" | "time_type") {
                self.cx.known_ty(v)?;
                if w.is_empty() {
                    w = v.to_uppercase();
                }
            }
        }
        Ok(Want::Num(w))
    }
    /// Valeur d'une broche : variable ou constante.
    fn val(&mut self, p: usize, pin: &str, w: &Want) -> R<String> {
        match self.canon(&self.pin(p, pin)) {
            Src::Op(o) => Ok(self.cx.opnd(&o, w)?),
            Src::Open => Err(format!("la broche {} de « {} » n'est pas reliée", pin.to_uppercase(), self.g.parts[p].name).into()),
            _ => Err(format!("la broche {} de « {} » reçoit un fil", pin.to_uppercase(), self.g.parts[p].name).into()),
        }
    }
    /// Condition donnée à une broche qui n'accepte qu'une variable (R d'un compteur, paramètre d'un bloc).
    fn boolv(&mut self, p: usize, pin: &str) -> R<String> {
        let e = self.eval(&self.pin(p, pin), 0)?;
        Ok(match e.as_slice() {
            [] => "TRUE".into(),
            [E::No(v, _)] => v.clone(),
            [E::Cmp("==", a, b, _)] if a == "1" && b == "0" => "FALSE".into(),
            _ => self.tmp_of(e)?,
        })
    }
    fn outs(&self, p: usize, pin: &str) -> Vec<Opnd> {
        self.g.parts[p].outs.iter().filter(|x| x.0 == pin).map(|x| x.1.clone()).collect()
    }
    /// Si une sortie BOOL n'alimente qu'une bobine simple, rend la variable de cette bobine (et la bobine est faite).
    fn lone_coil(&mut self, p: usize, pin: &str) -> R<Option<String>> {
        let k = match self.users.get(&(p, pin.to_string())).map(|v| v.as_slice()) {
            Some([k]) => *k,
            _ => return Ok(None),
        };
        let c = &self.g.parts[k];
        if c.name != "Coil" || !c.neg.is_empty() || self.users.contains_key(&(k, "out".to_string())) || !self.outs(p, pin).is_empty() {
            return Ok(None);
        }
        let Src::Op(o) = self.pin(k, "operand") else { return Ok(None) };
        let v = self.cx.dest(&o, &Want::Bool)?;
        self.state[k] = 2;
        Ok(Some(v))
    }

    // ---- Sorties ----
    fn wrote(&mut self, v: &str) {
        if !v.is_empty() {
            self.wrote.push((v.to_string(), self.clock));
        }
    }
    /// Ajoute une sortie commandée par `src` : dans le réseau en cours si c'est le même nœud, sinon dans un nouveau.
    fn push(&mut self, src: &Src, extra: Vec<E>, o: O) -> R<()> {
        let key = self.canon(src);
        let same = extra.is_empty() && self.last.as_ref() == Some(&key) && self.nets.last().is_some_and(|n| n.o.len() < OUTS);
        if same {
            self.clock += 1;
            self.nets.last_mut().unwrap().o.push(o);
            return Ok(());
        }
        let mut s = self.eval(&key, 0)?;
        let plain = extra.is_empty();
        s.extend(extra);
        let s = self.fit(s, 0)?;
        self.clock += 1;
        self.nets.push(JNet { t: String::new(), c: String::new(), s, o: vec![o] });
        self.last = if plain { Some(key) } else { None };
        Ok(())
    }
    fn coil(&mut self, src: &Src, extra: Vec<E>, k: &'static str, v: String) -> R<()> {
        self.push(src, extra, O::Coil(k, v.clone()))?;
        self.wrote(&v);
        Ok(())
    }
    fn mv(&mut self, src: &Src, extra: Vec<E>, a: &str, out: &str) -> R<()> {
        self.push(src, extra, O::Box { f: "MOVE".into(), i: String::new(), p: vec![("IN".into(), a.into()), ("OUT".into(), out.into())], q: String::new(), b: String::new() })?;
        self.wrote(out);
        Ok(())
    }
    fn dest(&mut self, p: usize, pin: &str, w: &Want) -> R<String> {
        match self.outs(p, pin).first() {
            Some(o) => Ok(self.cx.dest(o, w)?),
            None => Err(format!("la sortie de « {} » n'est reliée à rien", self.g.parts[p].name).into()),
        }
    }
    fn act(&mut self, p: usize) -> R<()> {
        let g = self.g;
        let part = &g.parts[p];
        let n = part.name.as_str();
        let en = match self.pin(p, "en") {
            Src::Open => Src::Rail,
            s => s,
        };
        match n {
            "Coil" | "SCoil" | "RCoil" | "SetCoil" | "ResetCoil" => {
                let Src::Op(o) = self.pin(p, "operand") else { return Err("une bobine sans variable".into()) };
                let v = self.cx.dest(&o, &Want::Bool)?;
                let k = match n {
                    "Coil" if self.neg(p, "operand") => "ncoil",
                    "Coil" => "coil",
                    "SCoil" | "SetCoil" => "set",
                    _ => "reset",
                };
                self.coil(&self.pin(p, "in"), Vec::new(), k, v)
            }
            "PCoil" | "NCoil" => {
                let Src::Op(o) = self.pin(p, "operand") else { return Err("une bobine sans variable".into()) };
                let v = self.cx.dest(&o, &Want::Bool)?;
                let c = self.boolv(p, "in")?;
                let e = self.edge(p, n == "PCoil", c)?;
                self.coil(&Src::Rail, vec![e], "coil", v)
            }
            "Sr" | "Rs" => {
                let (a, b, ka, kb) = if n == "Sr" { ("s", "r1", "set", "reset") } else { ("r", "s1", "reset", "set") };
                let Some(o) = part.ins.iter().find(|x| x.0 == "operand").map(|x| x.1.clone()) else { return Err("une bascule sans variable".into()) };
                let Src::Op(o) = o else { return Err("une bascule sans variable".into()) };
                let v = self.cx.dest(&o, &Want::Bool)?;
                // La seconde entrée est lue avant toute écriture
                let mut second = self.eval(&self.pin(p, b), 0)?;
                let mut r = Vec::new();
                reads(&second, &mut r);
                if r.iter().any(|x| **x == *v) {
                    second = vec![E::No(self.tmp_of(second)?, p)];
                }
                self.coil(&self.pin(p, a), Vec::new(), ka, v.clone())?;
                self.last = None;
                self.coil(&Src::Rail, second, kb, v.clone())?;
                for q in self.outs(p, "q") {
                    let w = self.cx.dest(&q, &Want::Bool)?;
                    self.coil(&Src::Rail, vec![E::No(v.clone(), p)], "coil", w)?;
                }
                // Le fil sur Q garde la valeur d'ici, même si la variable change plus loin dans le réseau
                let key = (p, "q".to_string());
                let v = if self.need.contains(&key) { self.tmp_of(vec![E::No(v, p)])? } else { v };
                self.seen.insert(key.clone(), self.clock);
                self.outv.insert(key, v);
                Ok(())
            }
            "TON" | "TOF" | "TP" | "CTU" | "CTD" | "R_TRIG" | "F_TRIG" => self.fb_box(p, n),
            "TONR" => Err("temporisation TONR (à cumul)".into()),
            "CTUD" => Err("compteur CTUD (dans les deux sens)".into()),
            "Move" => {
                let w = self.num_ty(p)?;
                let a = self.val(p, "in", &w)?;
                let outs: Vec<Opnd> = part.outs.iter().filter(|x| x.0.starts_with("out")).map(|x| x.1.clone()).collect();
                if outs.is_empty() {
                    return Err("la sortie de « Move » n'est reliée à rien".into());
                }
                for o in outs {
                    let v = self.cx.dest(&o, &w)?;
                    self.mv(&en, Vec::new(), &a, &v)?;
                }
                Ok(())
            }
            "Convert" => {
                let w = self.num_ty(p)?;
                let a = self.val(p, "in", &w)?;
                let v = self.dest(p, "out", &w)?;
                self.mv(&en, Vec::new(), &a, &v)
            }
            "Add" | "Sub" | "Mul" | "Div" | "Mod" | "Inc" | "Dec" | "Neg" | "Calc" => self.math(p, n, &en),
            "MIN" | "MAX" | "Min" | "Max" | "LIMIT" | "Limit" | "SEL" | "Sel" | "Abs" => self.pick(p, n, &en),
            "Call" => self.call(p, &en),
            "Jump" | "JumpNot" | "Label" | "Return" | "JmpList" | "Switch" => Err("saut ou retour (JMP, RET)".into()),
            _ => Err(format!("instruction « {} »", n).into()),
        }
    }
    /// Temporisations, compteurs, fronts : une boîte avec son instance.
    fn fb_box(&mut self, p: usize, n: &str) -> R<()> {
        let part = &self.g.parts[p];
        let Some(io) = part.inst.clone() else { return Err(format!("« {} » sans instance", n).into()) };
        self.num_ty(p)?;
        let inst = self.cx.inst(&io, n)?;
        let mut bp: Vec<(String, String)> = Vec::new();
        let mut src = self.pin(p, match n {
            "CTU" => "cu",
            "CTD" => "cd",
            "R_TRIG" | "F_TRIG" => "clk",
            _ => "in",
        });
        if matches!(n, "R_TRIG" | "F_TRIG") {
            let en = self.pin(p, "en");
            let e = if en == Src::Open { Vec::new() } else { self.eval(&en, 0)? };
            if !e.is_empty() {
                return self.gated_edge(p, n, &inst, e, &src);
            }
        }
        match n {
            "TON" | "TOF" | "TP" => {
                let w = Want::Num("TIME".into());
                bp.push(("PT".into(), self.val(p, "pt", &w)?));
                if let Some(o) = self.outs(p, "et").first() {
                    bp.push(("ET".into(), self.cx.dest(o, &w)?));
                }
            }
            "CTU" | "CTD" => {
                let w = Want::Num("INT".into());
                let r = if n == "CTU" { "r" } else { "ld" };
                if self.pin(p, r) != Src::Open {
                    let v = self.boolv(p, r)?;
                    bp.push((r.to_uppercase(), v));
                }
                bp.push(("PV".into(), self.val(p, "pv", &w)?));
                if let Some(o) = self.outs(p, "cv").first() {
                    bp.push(("CV".into(), self.cx.dest(o, &w)?));
                }
            }
            _ => {}
        }
        if src == Src::Open {
            // Entrée non reliée : toujours à 0
            src = Src::Op(Opnd::Lit("FALSE".into()));
        }
        let mut q = String::new();
        let direct = self.outs(p, "q");
        if let Some(v) = self.lone_coil(p, "q")? {
            q = v;
        } else if let Some(o) = direct.first() {
            q = self.cx.dest(o, &Want::Bool)?;
        }
        let written: Vec<String> = bp.iter().filter(|x| matches!(x.0.as_str(), "ET" | "CV")).map(|x| x.1.clone()).chain([inst.clone(), q.clone()]).collect();
        let b = O::Box { f: n.into(), i: inst.clone(), p: bp, q, b: String::new() };
        self.push(&src, Vec::new(), b)?;
        written.iter().for_each(|w| self.wrote(w));
        let qn = format!("{}.Q", inst);
        for o in direct.iter().skip(1) {
            let v = self.cx.dest(o, &Want::Bool)?;
            self.coil(&Src::Rail, vec![E::No(qn.clone(), p)], "coil", v)?;
        }
        self.outv.insert((p, "q".into()), qn);
        Ok(())
    }
    /// Front (R_TRIG, F_TRIG) commandé par sa broche EN. Dans TIA, le bloc n'est pas exécuté quand EN est à 0 : CLK n'est
    /// alors pas lu et la variable reliée à Q ne change pas. Ici, CLK est gardé dans une mémoire tant que EN est à 1.
    fn gated_edge(&mut self, p: usize, n: &str, inst: &str, en: Vec<E>, clk: &Src) -> R<()> {
        if self.users.contains_key(&(p, "q".to_string())) {
            return Err(format!("« {} » commandé par sa broche EN, avec un fil sur Q", n).into());
        }
        let c = self.eval(clk, 0)?;
        let both: Vec<E> = en.iter().cloned().chain(c).collect();
        let en = vec![E::No(self.tmp_of(en)?, p)];
        let now = self.tmp_of(both)?;
        let mem = self.cx.mem(inst);
        self.coil(&Src::Rail, vec![E::No(now.clone(), p)], "set", mem.clone())?;
        self.coil(&Src::Rail, vec![en[0].clone(), E::Nc(now, p)], "reset", mem.clone())?;
        self.push(&Src::Rail, vec![E::No(mem, p)], O::Box { f: n.into(), i: inst.into(), p: Vec::new(), q: String::new(), b: String::new() })?;
        self.wrote(inst);
        let q = format!("{}.Q", inst);
        for o in self.outs(p, "q") {
            let v = self.cx.dest(&o, &Want::Bool)?;
            self.coil(&Src::Rail, vec![en[0].clone(), E::No(q.clone(), p)], "set", v.clone())?;
            self.coil(&Src::Rail, vec![en[0].clone(), E::Nc(q.clone(), p)], "reset", v)?;
        }
        Ok(())
    }
    fn math(&mut self, p: usize, n: &str, en: &Src) -> R<()> {
        let w = self.num_ty(p)?;
        let part = &self.g.parts[p];
        let bx = |f: &str, a: String, b: String, o: String| O::Box { f: f.into(), i: String::new(), p: vec![("IN1".into(), a), ("IN2".into(), b), ("OUT".into(), o)], q: String::new(), b: String::new() };
        let mut keys: Vec<(u32, String)> = part.ins.iter().filter_map(|x| x.0.strip_prefix("in").and_then(|k| k.parse().ok()).map(|k: u32| (k, x.0.clone()))).collect();
        keys.sort();
        let (o, out) = match n {
            "Inc" | "Dec" => {
                let Src::Op(o) = self.pin(p, "operand") else { return Err(format!("« {} » sans variable", n).into()) };
                let v = self.cx.dest(&o, &w)?;
                (bx(if n == "Inc" { "ADD" } else { "SUB" }, v.clone(), "1".into(), v.clone()), v)
            }
            "Neg" => {
                let v = self.dest(p, "out", &w)?;
                (bx("SUB", "0".into(), self.val(p, "in", &w)?, v.clone()), v)
            }
            "Calc" => {
                let v = self.dest(p, "out", &w)?;
                let mut vals: HashMap<String, String> = HashMap::new();
                for (_, k) in &keys {
                    if self.pin(p, k) != Src::Open {
                        vals.insert(k.to_uppercase(), self.val(p, k, &w)?);
                    }
                }
                let e = super::scl::formula(&self.g.parts[p].eq, &vals)?;
                (O::Box { f: "CALC".into(), i: String::new(), p: vec![("EXPR".into(), e), ("OUT".into(), v.clone())], q: String::new(), b: String::new() }, v)
            }
            _ => {
                let v = self.dest(p, "out", &w)?;
                let mut a = Vec::new();
                for (_, k) in &keys {
                    a.push(self.val(p, k, &w)?);
                }
                let (f, sym) = match n {
                    "Add" => ("ADD", " + "),
                    "Sub" => ("SUB", " - "),
                    "Mul" => ("MUL", " * "),
                    "Div" => ("DIV", " / "),
                    _ => ("MOD", " MOD "),
                };
                match a.len() {
                    0 | 1 => return Err(format!("« {} » incomplet", n).into()),
                    2 => (bx(f, a[0].clone(), a[1].clone(), v.clone()), v),
                    _ => {
                        let e = a.join(sym);
                        if e.len() > 160 {
                            return Err("formule trop longue".into());
                        }
                        (O::Box { f: "CALC".into(), i: String::new(), p: vec![("EXPR".into(), e), ("OUT".into(), v.clone())], q: String::new(), b: String::new() }, v)
                    }
                }
            }
        };
        self.push(en, Vec::new(), o)?;
        self.wrote(&out);
        Ok(())
    }
    /// Choix d'une valeur : MIN, MAX, LIMIT, SEL, ABS, faits avec des comparaisons et des MOVE.
    fn pick(&mut self, p: usize, n: &str, en: &Src) -> R<()> {
        let w = self.num_ty(p)?;
        let v = self.dest(p, "out", &w)?;
        // La condition d'exécution sert à plusieurs réseaux : la sortie ne doit pas pouvoir la changer en route
        let e = self.eval(en, 0)?;
        let mut r = Vec::new();
        reads(&e, &mut r);
        let en = if r.iter().any(|x| **x == *v) { Src::Op(Opnd::Bad(format!("@{}", self.tmp_of(e)?))) } else { en.clone() };
        let step = |s: &mut Self, x: Vec<E>, a: &str| -> R<()> {
            s.last = None;
            if let Src::Op(Opnd::Bad(t)) = &en {
                let mut l = vec![E::No(t[1..].to_string(), p)];
                l.extend(x);
                return s.mv(&Src::Rail, l, a, &v);
            }
            s.mv(&en, x, a, &v)
        };
        match n.to_uppercase().as_str() {
            "SEL" => {
                let g = self.boolv(p, "g")?;
                let (a, b) = (self.val(p, "in0", &w)?, self.val(p, "in1", &w)?);
                if b == v {
                    return step(self, vec![E::Nc(g, p)], &a);
                }
                step(self, vec![E::Nc(g.clone(), p)], &a)?;
                step(self, vec![E::No(g, p)], &b)
            }
            "LIMIT" => {
                let (lo, x, hi) = (self.val(p, "mn", &w)?, self.val(p, "in", &w)?, self.val(p, "mx", &w)?);
                step(self, Vec::new(), &x)?;
                step(self, vec![E::Cmp("<", v.clone(), lo.clone(), p)], &lo)?;
                step(self, vec![E::Cmp(">", v.clone(), hi.clone(), p)], &hi)
            }
            "ABS" => {
                let x = self.val(p, "in", &w)?;
                step(self, Vec::new(), &x)?;
                self.last = None;
                let b = O::Box { f: "SUB".into(), i: String::new(), p: vec![("IN1".into(), "0".into()), ("IN2".into(), v.clone()), ("OUT".into(), v.clone())], q: String::new(), b: String::new() };
                let c = E::Cmp("<", v.clone(), "0".into(), p);
                match &en {
                    Src::Op(Opnd::Bad(t)) => self.push(&Src::Rail, vec![E::No(t[1..].to_string(), p), c], b),
                    s => self.push(s, vec![c], b),
                }?;
                self.wrote(&v);
                Ok(())
            }
            m => {
                let mut keys: Vec<String> = self.g.parts[p].ins.iter().map(|x| x.0.clone()).filter(|k| k.starts_with("in")).collect();
                keys.sort();
                let mut a = Vec::new();
                for k in &keys {
                    a.push(self.val(p, k, &w)?);
                }
                if a.iter().skip(1).any(|x| *x == v) || a.is_empty() {
                    return Err(format!("« {} » qui se relit lui-même", m).into());
                }
                step(self, Vec::new(), &a[0])?;
                let op = if m == "MIN" { "<" } else { ">" };
                for x in &a[1..] {
                    step(self, vec![E::Cmp(op, x.clone(), v.clone(), p)], x)?;
                }
                Ok(())
            }
        }
    }
    /// Appel d'un FC ou d'un FB.
    fn call(&mut self, p: usize, en: &Src) -> R<()> {
        let g = self.g;
        let part = &g.parts[p];
        let t = self.cx.target(part)?;
        let mut bp: Vec<(String, String)> = Vec::new();
        let find = |pin: &str| t.params.iter().find(|x| x.0 == pin.to_uppercase()).cloned();
        for (pin, s) in &part.ins {
            if pin == "en" || matches!(self.canon(s), Src::Open) {
                continue;
            }
            if t.lost.contains(&pin.to_uppercase()) {
                self.cx.skipped(&t.name, pin);
                continue;
            }
            let Some((_, new, sec, w)) = find(pin) else { return Err(format!("le paramètre {} de « {} » n'est pas repris", pin.to_uppercase(), t.name).into()) };
            let v = match (sec, self.canon(s)) {
                (Sec::InOut, Src::Op(o)) => self.cx.dest(&o, &w)?,
                (_, Src::Op(o)) if w != Want::Bool => self.cx.opnd(&o, &w)?,
                _ if w == Want::Bool => self.boolv(p, pin)?,
                _ => return Err(format!("le paramètre {} de « {} » reçoit un fil", pin.to_uppercase(), t.name).into()),
            };
            bp.push((new, v));
        }
        // Sorties : reliées à une variable, à une seule bobine, ou lues plus loin dans le réseau
        let mut wired: Vec<String> = self.users.keys().filter(|k| k.0 == p && k.1 != "eno").map(|k| k.1.clone()).collect();
        wired.sort();
        let mut after: Vec<(Key, String)> = Vec::new();
        for (pin, o) in &part.outs {
            if pin == "eno" {
                return Err("la sortie ENO reliée à une variable".into());
            }
            if t.lost.contains(&pin.to_uppercase()) {
                self.cx.skipped(&t.name, pin);
                continue;
            }
            let Some((_, new, _, w)) = find(pin) else { return Err(format!("le paramètre {} de « {} » n'est pas repris", pin.to_uppercase(), t.name).into()) };
            let v = self.cx.dest(o, &w)?;
            bp.push((new, v));
        }
        for pin in wired {
            let Some((_, new, _, w)) = find(&pin) else { return Err(format!("le paramètre {} de « {} » n'est pas repris", pin.to_uppercase(), t.name).into()) };
            if w != Want::Bool {
                return Err(format!("la sortie {} de « {} » alimente un fil", pin.to_uppercase(), t.name).into());
            }
            if let Some(v) = self.lone_coil(p, &pin)? {
                bp.push((new, v));
            } else if t.inst.is_empty() {
                let v = self.cx.tmp();
                bp.push((new, v.clone()));
                after.push(((p, pin), v));
            } else {
                after.push(((p, pin), format!("{}.{}", t.inst, new)));
            }
        }
        self.push(en, Vec::new(), O::Box { f: "CALL".into(), i: t.inst.clone(), p: bp, q: String::new(), b: t.name.clone() })?;
        // Le bloc appelé peut écrire n'importe quelle variable globale
        self.wall = self.clock;
        self.outv.extend(after);
        Ok(())
    }
}
