//! SCL de TIA → SCL de Learn I/O : noms, valeurs, appels de blocs, REGION, « += », CASE.

use super::build::{Cx, Want};
use super::graph::Part;
use super::lex::{lex, K, T};
use super::{names, sd, Opnd, Seg};
use std::collections::HashMap;

const KW: [&str; 22] = ["IF", "THEN", "ELSIF", "ELSE", "END_IF", "AND", "OR", "XOR", "NOT", "MOD", "FOR", "TO", "BY", "DO", "END_FOR", "WHILE", "END_WHILE", "REPEAT", "UNTIL", "END_REPEAT", "EXIT", "CONTINUE"];

/// Texte gardé en commentaire.
pub fn comment(src: &str) -> String {
    src.trim_end().lines().map(|l| format!("// {}\n", l.trim_end())).collect()
}

/// Noms globaux cités par un texte SCL.
pub fn cited(src: &str, out: &mut Vec<Opnd>) {
    let Ok(t) = lex(src) else { return };
    for i in 0..t.len() {
        let before = if i > 0 { &t[i - 1].k } else { &K::Eof };
        if let (K::Quo(n) | K::Id(n), false) = (&t[i].k, matches!(before, K::P("#") | K::P("."))) {
            // « Bloc(Start := ... » : Start est le nom d'un paramètre, pas une variable
            let param = matches!(before, K::P("(" | ",")) && matches!(t[(i + 1).min(t.len() - 1)].k, K::P(":=" | "=>"));
            if !n.is_empty() && !param && !KW.contains(&n.to_uppercase().as_str()) {
                out.push(Opnd::Var { local: false, path: vec![Seg { name: n.clone(), idx: Vec::new() }], info: None });
            }
        }
    }
}

/// Formule d'une boîte CALCULATE : IN1, IN2... remplacés par ce qui y est relié.
pub fn formula(eq: &str, vals: &HashMap<String, String>) -> Result<String, String> {
    let mut o: Vec<String> = Vec::new();
    for x in lex(eq)? {
        o.push(match &x.k {
            K::Eof => break,
            K::Id(n) | K::Quo(n) if n.eq_ignore_ascii_case("mod") => "MOD".into(),
            K::Id(n) | K::Quo(n) => vals.get(&n.to_uppercase()).cloned().ok_or(format!("la formule « {} »", eq))?,
            K::Lit(v) => match names::value(v)? {
                names::Val::I(n) => n.to_string(),
                names::Val::T(n) => names::show_dur(n),
                _ => return Err(format!("la formule « {} »", eq)),
            },
            K::P(p @ ("+" | "-" | "*" | "/" | "(" | ")")) => p.to_string(),
            _ => return Err(format!("la formule « {} »", eq)),
        });
    }
    let s = o.join(" ").replace("( ", "(").replace(" )", ")");
    if s.is_empty() || s.len() > 160 {
        return Err("formule vide ou trop longue".into());
    }
    Ok(s)
}

struct Rw<'a, 'b, 'c> {
    src: &'a str,
    t: Vec<T>,
    cx: &'c mut Cx<'b>,
    /// CASE ouverts : variable testée, et une branche a déjà été écrite ; None pour un IF
    st: Vec<Option<(String, bool)>>,
    /// Type attendu là où l'on est : sert à une variable qui n'est déclarée dans aucun fichier
    want: Want,
}

pub fn rewrite(src: &str, cx: &mut Cx) -> Result<String, String> {
    let t = lex(src)?;
    let n = t.len() - 1;
    let mut r = Rw { src, t, cx, st: Vec::new(), want: any() };
    let mut o = r.run(0, n, true)?;
    // Commentaire après la dernière instruction
    let a = if n > 0 { r.t[n - 1].end } else { 0 };
    o.push_str(&gap(&src[a..]));
    Ok(o.trim_matches('\n').to_string() + "\n")
}
fn any() -> Want {
    Want::Num(String::new())
}
/// Espaces et commentaires entre deux mots, tels quels ; les commentaires multilingues (/* ... */) deviennent (* ... *).
fn gap(s: &str) -> String {
    if s.contains("/*") {
        return s.replace("(/*", "(*").replace("*/)", "*)").replace("/*", "(*").replace("*/", "*)");
    }
    s.to_string()
}

impl Rw<'_, '_, '_> {
    fn k(&self, i: usize) -> &K {
        &self.t[i.min(self.t.len() - 1)].k
    }
    fn end_of_paren(&self, open: usize, to: usize) -> Result<usize, String> {
        let mut d = 0;
        for i in open..to {
            match self.k(i) {
                K::P("(") => d += 1,
                K::P(")") => {
                    d -= 1;
                    if d == 0 {
                        return Ok(i);
                    }
                }
                _ => {}
            }
        }
        Err(format!("ligne {} : parenthèse non fermée", self.t[open].line))
    }
    /// Réécrit les mots de `from` à `to` (non compris). `stmts` : suite d'instructions (sinon une expression).
    fn run(&mut self, from: usize, to: usize, stmts: bool) -> Result<String, String> {
        let mut o = String::new();
        let mut i = from;
        let mut at = 0; // début de l'instruction en cours, dans `o`
        let mut fresh = stmts;
        let mut close = false; // « x += e » en cours : parenthèse à refermer
        while i < to {
            if i > from {
                o.push_str(&gap(&self.src[self.t[i - 1].end..self.t[i].at]));
            } else if stmts {
                let a = if i > 0 { self.t[i - 1].end } else { 0 };
                o.push_str(&gap(&self.src[a..self.t[i].at]));
            }
            if fresh {
                at = o.len();
            }
            let was = fresh;
            fresh = false;
            let line = self.t[i].line;
            match self.k(i).clone() {
                K::P(";") => {
                    if close {
                        o.push(')');
                        close = false;
                    }
                    o.push(';');
                    self.want = any();
                    fresh = true;
                    i += 1;
                }
                K::P("&") => {
                    o.push_str("AND");
                    i += 1;
                }
                K::P(p @ ("+=" | "-=" | "*=" | "/=")) => {
                    let lhs = o[at..].trim().to_string();
                    o.push_str(&format!(":= {} {} (", lhs, &p[..1]));
                    close = true;
                    i += 1;
                }
                K::P("#") | K::Quo(_) if was && matches!(self.st.last(), Some(Some(_))) && self.is_label(i, to) => {
                    if let Some(s) = self.label(&mut i, to)? {
                        o.push_str(&s);
                    }
                    fresh = true;
                }
                K::P("#") => {
                    i += 1;
                    let s = self.name(&mut i, to, true, was)?;
                    o.push_str(&s);
                }
                K::Quo(_) => {
                    let s = self.name(&mut i, to, false, was)?;
                    o.push_str(&s);
                }
                K::Lit(v) => {
                    // Étiquette d'un CASE : « 1, 3..5 : »
                    if was {
                        if let Some(s) = self.label(&mut i, to)? {
                            o.push_str(&s);
                            fresh = true;
                            continue;
                        }
                    }
                    o.push_str(&match names::value(&v)? {
                        names::Val::B(b) => if b { "TRUE" } else { "FALSE" }.to_string(),
                        names::Val::I(n) => n.to_string(),
                        names::Val::T(n) => names::show_dur(n),
                    });
                    i += 1;
                }
                K::Addr(a) => {
                    o.push_str(&self.cx.path(&Opnd::Addr(a), true, &any())?.0);
                    i += 1;
                }
                K::P("-") if was => {
                    if let Some(s) = self.label(&mut i, to)? {
                        o.push_str(&s);
                        fresh = true;
                    } else {
                        return Err(format!("ligne {} : « - »", line));
                    }
                }
                K::P(p) => {
                    o.push_str(p);
                    i += 1;
                }
                K::Wire(_) => return Err(format!("ligne {} : « wire »", line)),
                K::Eof => break,
                K::Id(w) => {
                    let u = w.to_uppercase();
                    match u.as_str() {
                        "REGION" | "END_REGION" if was => {
                            let e = self.src[self.t[i].at..].find('\n').map(|k| self.t[i].at + k).unwrap_or(self.src.len());
                            let e = if u == "END_REGION" { self.t[i].end } else { e };
                            o.push_str("// ");
                            o.push_str(self.src[self.t[i].at..e].trim_end());
                            i += 1;
                            while i < to && self.t[i].at < e {
                                i += 1;
                            }
                            if u == "END_REGION" && *self.k(i) == K::P(";") {
                                i += 1;
                            }
                            if i < to {
                                // Le texte copié ensuite reprend à la fin de la ligne
                                let from = e.max(self.t[i - 1].end).min(self.t[i].at);
                                let g = gap(&self.src[from..self.t[i].at]);
                                o.push_str(if g.starts_with('\n') || g.starts_with('\r') { "" } else { "\n" });
                                if self.t[i - 1].end < e {
                                    self.t[i - 1].end = e;
                                }
                            }
                            fresh = true;
                        }
                        "CASE" if was => {
                            let mut j = i + 1;
                            while j < to && !matches!(self.k(j), K::Id(x) if x.eq_ignore_ascii_case("OF")) {
                                j += 1;
                            }
                            if j >= to {
                                return Err(format!("ligne {} : CASE sans OF", line));
                            }
                            let sel = self.run(i + 1, j, false)?.trim().to_string();
                            if !sel.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.') {
                                return Err(format!("ligne {} : CASE sur un calcul", line));
                            }
                            self.st.push(Some((sel, false)));
                            o.push_str("// CASE\n");
                            i = j + 1;
                            fresh = true;
                        }
                        "END_CASE" => {
                            let f = self.st.pop().flatten().ok_or(format!("ligne {} : END_CASE sans CASE", line))?;
                            if f.1 {
                                o.push_str("END_IF");
                            }
                            i += 1;
                            if !f.1 && *self.k(i) == K::P(";") {
                                i += 1;
                            }
                            fresh = !f.1;
                        }
                        "ELSE" => {
                            if let Some(Some((_, false))) = self.st.last() {
                                return Err(format!("ligne {} : CASE sans valeur", line));
                            }
                            o.push_str("ELSE");
                            i += 1;
                            fresh = true;
                        }
                        "IF" => {
                            self.want = Want::Bool;
                            self.st.push(None);
                            o.push_str("IF");
                            i += 1;
                        }
                        "END_IF" => {
                            self.st.pop();
                            o.push_str("END_IF");
                            i += 1;
                        }
                        "ELSIF" => {
                            self.want = Want::Bool;
                            o.push_str(&u);
                            i += 1;
                        }
                        "THEN" | "DO" | "REPEAT" => {
                            self.want = any();
                            o.push_str(&u);
                            i += 1;
                            fresh = true;
                        }
                        "TRUE" | "FALSE" => {
                            o.push_str(&u);
                            i += 1;
                        }
                        k if KW.contains(&k) => {
                            o.push_str(&u);
                            i += 1;
                        }
                        "RETURN" | "GOTO" => return Err(format!("{} (ligne {})", u, line)),
                        _ => {
                            if was {
                                if let Some(s) = self.label(&mut i, to)? {
                                    o.push_str(&s);
                                    fresh = true;
                                    continue;
                                }
                            }
                            if *self.k(i + 1) == K::P("(") && self.cx.block_named(&w).is_none() {
                                return Err(format!("la fonction {} (ligne {})", u, line));
                            }
                            let s = self.name(&mut i, to, self.cx.is_local(&w), was)?;
                            o.push_str(&s);
                        }
                    }
                }
            }
        }
        if close {
            o.push(')');
        }
        Ok(o)
    }
    /// Une constante nommée suivie de « : », « , » ou « .. » : étiquette de CASE
    fn is_label(&self, i: usize, to: usize) -> bool {
        let loc = *self.k(i) == K::P("#");
        let j = i + loc as usize;
        matches!(self.k(j), K::Id(n) | K::Quo(n) if self.cx.constant(loc, n).is_some()) && j + 1 < to && matches!(self.k(j + 1), K::P(":" | "," | ".."))
    }
    /// « 1, 3..5 : » au début d'une instruction d'un CASE → IF ... THEN
    fn label(&mut self, i: &mut usize, to: usize) -> Result<Option<String>, String> {
        let Some(Some((sel, some))) = self.st.last().cloned() else { return Ok(None) };
        let mut j = *i;
        let mut parts: Vec<String> = Vec::new();
        loop {
            let v = |s: &Self, j: &mut usize| -> Result<Option<String>, String> {
                let neg = *s.k(*j) == K::P("-");
                let loc = *s.k(*j) == K::P("#");
                if neg || loc {
                    *j += 1;
                }
                let r = match s.k(*j) {
                    K::Lit(v) => v.clone(),
                    K::Id(n) | K::Quo(n) => match s.cx.constant(loc, n) {
                        Some(v) => v,
                        None => return Ok(None),
                    },
                    _ => return Ok(None),
                };
                *j += 1;
                match names::value(&r)? {
                    names::Val::I(n) => Ok(Some(if neg { -n } else { n }.to_string())),
                    _ => Err("une étiquette de CASE".into()),
                }
            };
            let Some(a) = v(self, &mut j)? else { return Ok(None) };
            if *self.k(j) == K::P("..") {
                j += 1;
                let Some(b) = v(self, &mut j)? else { return Ok(None) };
                parts.push(format!("({} >= {} AND {} <= {})", sel, a, sel, b));
            } else {
                parts.push(format!("{} = {}", sel, a));
            }
            if *self.k(j) == K::P(",") {
                j += 1;
                continue;
            }
            break;
        }
        if *self.k(j) != K::P(":") || j >= to {
            return Ok(None);
        }
        *i = j + 1;
        if let Some(Some(f)) = self.st.last_mut() {
            f.1 = true;
        }
        Ok(Some(format!("{} {} THEN", if some { "ELSIF" } else { "IF" }, parts.join(" OR "))))
    }
    /// Type probable d'une variable non déclarée, lue entre les mots `a` (compris) et `z` : d'après ce qui la touche.
    fn guess(&self, a: usize, z: usize) -> Want {
        let num = |k: &K| matches!(k, K::P("=" | "<>" | "<" | ">" | "<=" | ">=" | "+" | "-" | "*" | "/")) || matches!(k, K::Id(w) if w.eq_ignore_ascii_case("mod"));
        let time = |k: &K| matches!(k, K::Lit(v) if v.to_uppercase().starts_with("T#") || v.to_uppercase().starts_with("TIME#"));
        let bit = |k: &K| matches!(k, K::P("&")) || matches!(k, K::Id(w) if matches!(w.to_uppercase().as_str(), "AND" | "OR" | "XOR" | "NOT"));
        let before = if a > 0 { self.k(a - 1) } else { &K::Eof };
        if num(self.k(z)) || num(before) {
            let other = if num(self.k(z)) { self.k(z + 1) } else { self.k(a.saturating_sub(2)) };
            return Want::Num(if time(other) { "TIME" } else { "INT" }.into());
        }
        if bit(self.k(z)) || bit(before) {
            return Want::Bool;
        }
        self.want.clone()
    }
    /// Type probable d'une variable non déclarée que l'on écrit : d'après ce qu'on y met (`at` : la place du « := »).
    fn guess_dest(&mut self, at: usize, to: usize) -> Want {
        let mut w = any();
        for j in at + 1..to {
            match self.k(j) {
                K::P(";") => break,
                K::P("=" | "<>" | "<" | ">" | "<=" | ">=" | "&") => return Want::Bool,
                K::Id(x) if matches!(x.to_uppercase().as_str(), "TRUE" | "FALSE" | "AND" | "OR" | "XOR" | "NOT") => return Want::Bool,
                K::Lit(v) if v.to_uppercase().starts_with("T#") || v.to_uppercase().starts_with("TIME#") => w = Want::Num("TIME".into()),
                _ => {}
            }
        }
        // « a := b; » : le type de b, s'il est connu
        let loc = *self.k(at + 1) == K::P("#");
        let mut j = at + 1 + loc as usize;
        if let Ok(o) = sd::path(&self.t, &mut j, loc) {
            if *self.k(j) == K::P(";") {
                if let Some(t) = self.cx.known(&o) {
                    return t;
                }
            }
        }
        w
    }
    /// La variable écrite à partir du mot `a` reçoit la sortie d'un bloc.
    fn out_var(&mut self, a: usize) {
        let loc = *self.k(a) == K::P("#");
        let mut k = a + loc as usize;
        if let Ok(o) = sd::path(&self.t, &mut k, loc) {
            self.cx.wrote(&o);
        }
    }
    /// Une variable, ou l'appel d'un bloc s'il est suivi d'une parenthèse.
    fn name(&mut self, i: &mut usize, to: usize, local: bool, stmt: bool) -> Result<String, String> {
        let i0 = *i;
        let line = self.t[i0].line;
        if let K::Id(n) | K::Quo(n) = self.k(i0).clone() {
            if !matches!(self.k(i0 + 1), K::P("." | "[" | "(")) {
                if let Some(v) = self.cx.constant(local, &n) {
                    *i += 1;
                    return Ok(match names::value(&v)? {
                        names::Val::B(b) => if b { "TRUE" } else { "FALSE" }.to_string(),
                        names::Val::I(n) => n.to_string(),
                        names::Val::T(n) => names::show_dur(n),
                    });
                }
            }
        }
        let p = sd::path(&self.t, i, local)?;
        // instance.TON( ... )
        let mut boxed = String::new();
        if *self.k(*i) == K::P(".") {
            if let K::Id(n) | K::Quo(n) = self.k(*i + 1) {
                boxed = n.to_uppercase();
                *i += 2;
            }
        }
        if *self.k(*i) != K::P("(") {
            let write = stmt && matches!(self.k(*i), K::P(":=" | "+=" | "-=" | "*=" | "/="));
            let w = if write { self.guess_dest(*i, to) } else { self.guess(i0 - (local && i0 > 0) as usize, *i) };
            let (n, w) = self.cx.path(&p, !write || *self.k(*i) != K::P(":="), &w)?;
            if write {
                self.cx.wrote(&p);
                self.want = w;
            }
            return Ok(n);
        }
        let e = self.end_of_paren(*i, to)?;
        if !stmt || !(*self.k(e + 1) == K::P(";") || e + 1 >= to) {
            return Err(format!("une fonction appelée dans un calcul (ligne {})", line));
        }
        // Paramètres : (nom, sortie ?, mots de la valeur)
        let mut args: Vec<(String, bool, usize, usize)> = Vec::new();
        let mut j = *i + 1;
        while j < e {
            let n = match self.k(j) {
                K::Id(n) | K::Quo(n) => n.to_uppercase(),
                K::P(",") => {
                    j += 1;
                    continue;
                }
                _ => return Err(format!("un appel sans nom de paramètre (ligne {})", line)),
            };
            let out = match self.k(j + 1) {
                K::P("=>") => true,
                K::P(":=") => false,
                _ => return Err(format!("un appel sans nom de paramètre (ligne {})", line)),
            };
            let a = j + 2;
            let (mut d, mut z) = (0, a);
            while z < e && !(d == 0 && *self.k(z) == K::P(",")) {
                match self.k(z) {
                    K::P("(" | "[") => d += 1,
                    K::P(")" | "]") => d -= 1,
                    _ => {}
                }
                z += 1;
            }
            if z > a {
                args.push((n, out, a, z));
            }
            j = z;
        }
        *i = e + 1;
        let iec = |k: &str| matches!(k, "TON" | "TOF" | "TP" | "CTU" | "CTD" | "R_TRIG" | "F_TRIG");
        if boxed.is_empty() {
            if let Some(k) = self.cx.inst_kind(&p) {
                boxed = k.to_string();
            }
        }
        if !boxed.is_empty() {
            if !iec(&boxed) {
                return Err(format!("{} (ligne {})", boxed, line));
            }
            let inst = self.cx.inst(&p, &boxed)?;
            let (mut ins, mut post) = (Vec::new(), String::new());
            for (n, _, a, z) in args {
                self.want = match n.as_str() {
                    "PT" | "ET" => Want::Num("TIME".into()),
                    "PV" | "CV" => Want::Num("INT".into()),
                    _ => Want::Bool,
                };
                let v = self.run(a, z, false)?.trim().to_string();
                if matches!(n.as_str(), "Q" | "ET" | "CV" | "QU" | "QD") {
                    self.out_var(a);
                }
                match n.as_str() {
                    "Q" | "ET" | "CV" | "QU" | "QD" => post.push_str(&format!("; {} := {}.{}", v, inst, if n.starts_with('Q') { "Q" } else { &n })),
                    _ => ins.push(format!("{} := {}", n, v)),
                }
            }
            return Ok(format!("{}({}){}", inst, ins.join(", "), post));
        }
        let t = self.cx.target(&Part { inst: Some(p), ..Part::default() })?;
        let mut a2 = Vec::new();
        for (n, out, a, z) in args {
            if t.lost.contains(&n) {
                self.cx.skipped(&t.name, &n);
                continue;
            }
            let Some(q) = t.params.iter().find(|x| x.0 == n) else { return Err(format!("le paramètre {} de « {} » (ligne {})", n, t.name, line)) };
            self.want = q.3.clone();
            let v = self.run(a, z, false)?.trim().to_string();
            if out {
                self.out_var(a);
            }
            a2.push(format!("{} {} {}", q.1, if out { "=>" } else { ":=" }, v));
        }
        Ok(format!("{}({})", if t.inst.is_empty() { &t.name } else { &t.inst }, a2.join(", ")))
    }
}
