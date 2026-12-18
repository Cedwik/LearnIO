//! Automate simulé : un petit langage proche du SCL de Siemens.
//!
//! Le programme est analysé une fois (vérification des noms et des types),
//! puis exécuté à chaque cycle. Le langage n'a volontairement aucune boucle :
//! un cycle se termine toujours.

/// Taille maximale d'un programme, en octets.
pub const MAX_SRC: usize = 16_000;
const MAX_TOKENS: usize = 6_000;
const MAX_DEPTH: usize = 32;
const MAX_VARS: usize = 160;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Ty {
    Bool,
    Int,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Input,
    Output,
    /// Entrée et sortie numériques (un mot : valeur analogique, mot d'état...)
    InputInt,
    OutputInt,
    MemBool,
    MemInt,
    Ton,
    Rtrig,
}

#[derive(Clone, Debug)]
pub struct Var {
    pub name: String,
    pub kind: Kind,
}

/// Mémoire d'une variable. Pour un TON : `b` = Q, `i` = ET (ms).
/// Pour un R_TRIG : `b` = Q, `prev` = état précédent de CLK.
#[derive(Clone, Copy, Default, Debug)]
pub struct Slot {
    pub b: bool,
    pub i: i32,
    pub prev: bool,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Val {
    B(bool),
    I(i32),
}

#[derive(Clone, PartialEq, Debug)]
enum Tok {
    Id(String),
    Num(i32),
    Assign,
    Semi,
    LP,
    RP,
    Comma,
    Dot,
    Colon,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    Plus,
    Minus,
    Star,
    Slash,
    Amp,
    Pct,
    Eof,
}

#[derive(Clone, Copy, Debug)]
enum Op {
    And,
    Or,
    Xor,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    Add,
    Sub,
    Mul,
    Div,
    Mod,
}

#[derive(Debug)]
enum Expr {
    B(bool),
    I(i32),
    Var(usize),
    FbQ(usize),
    FbEt(usize),
    /// Un bit d'un nombre : NOM.%X3
    Bit(usize, u8),
    Not(Box<Expr>),
    Neg(Box<Expr>, u32),
    Bin(Op, Box<Expr>, Box<Expr>, u32),
}

#[derive(Debug)]
enum Stmt {
    Assign(usize, Expr),
    If(Vec<(Expr, Vec<Stmt>)>, Vec<Stmt>),
    Ton { idx: usize, inp: Expr, pt: Expr },
    Rtrig { idx: usize, clk: Expr },
}

#[derive(Debug)]
pub struct Program {
    pub vars: Vec<Var>,
    stmts: Vec<Stmt>,
    /// Première et dernière ligne de chaque instruction de premier niveau.
    lines: Vec<(u32, u32)>,
    pub n_stmts: usize,
}

/// Vrai si une variable de ce genre contient un nombre.
pub fn is_int(k: Kind) -> bool {
    matches!(k, Kind::MemInt | Kind::InputInt | Kind::OutputInt)
}

fn err<T>(line: u32, msg: &str) -> Result<T, String> {
    Err(format!("Ligne {} : {}", line, msg))
}

fn lex(src: &str) -> Result<Vec<(Tok, u32)>, String> {
    let c: Vec<char> = src.chars().collect();
    let mut out: Vec<(Tok, u32)> = Vec::new();
    let mut i = 0usize;
    let mut line = 1u32;
    while i < c.len() {
        let ch = c[i];
        if ch == '\n' {
            line += 1;
            i += 1;
            continue;
        }
        if ch.is_whitespace() {
            i += 1;
            continue;
        }
        if ch == '/' && i + 1 < c.len() && c[i + 1] == '/' {
            while i < c.len() && c[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if ch == '(' && i + 1 < c.len() && c[i + 1] == '*' {
            let start = line;
            i += 2;
            loop {
                if i + 1 >= c.len() {
                    return err(start, "commentaire (* ... *) non fermé");
                }
                if c[i] == '\n' {
                    line += 1;
                }
                if c[i] == '*' && c[i + 1] == ')' {
                    i += 2;
                    break;
                }
                i += 1;
            }
            continue;
        }
        if out.len() >= MAX_TOKENS {
            return err(line, "programme trop long");
        }
        if ch.is_ascii_alphabetic() || ch == '_' {
            let s = i;
            while i < c.len() && (c[i].is_ascii_alphanumeric() || c[i] == '_') {
                i += 1;
            }
            let word: String = c[s..i].iter().collect::<String>().to_ascii_uppercase();
            // Durée : T#500ms, T#2s
            if word == "T" && i < c.len() && c[i] == '#' {
                i += 1;
                let ds = i;
                while i < c.len() && c[i].is_ascii_digit() {
                    i += 1;
                }
                if ds == i {
                    return err(line, "durée invalide, exemple : T#500ms ou T#2s");
                }
                let n: i64 = match c[ds..i].iter().collect::<String>().parse() {
                    Ok(v) => v,
                    Err(_) => return err(line, "durée trop grande"),
                };
                let us = i;
                while i < c.len() && c[i].is_ascii_alphabetic() {
                    i += 1;
                }
                let unit: String = c[us..i].iter().collect::<String>().to_ascii_lowercase();
                let ms = match unit.as_str() {
                    "ms" => n,
                    "s" => n.saturating_mul(1000),
                    _ => return err(line, "unité de durée inconnue : utilisez ms ou s"),
                };
                if ms > 3_600_000 {
                    return err(line, "durée trop grande (maximum 1 heure)");
                }
                out.push((Tok::Num(ms as i32), line));
                continue;
            }
            out.push((Tok::Id(word), line));
            continue;
        }
        if ch.is_ascii_digit() {
            let s = i;
            while i < c.len() && c[i].is_ascii_digit() {
                i += 1;
            }
            let n: i32 = match c[s..i].iter().collect::<String>().parse() {
                Ok(v) => v,
                Err(_) => return err(line, "nombre trop grand"),
            };
            // Nombre dans une autre base : 16#047F, 2#1010
            if i < c.len() && c[i] == '#' {
                if n != 2 && n != 8 && n != 16 {
                    return err(line, "base inconnue : utilisez 2#, 8# ou 16#");
                }
                i += 1;
                let ds = i;
                while i < c.len() && (c[i].is_ascii_alphanumeric() || c[i] == '_') {
                    i += 1;
                }
                let digits: String = c[ds..i].iter().filter(|ch| **ch != '_').collect();
                let v = match i64::from_str_radix(&digits, n as u32) {
                    Ok(v) if v <= i32::MAX as i64 => v as i32,
                    Ok(_) => return err(line, "nombre trop grand"),
                    Err(_) => return err(line, "nombre invalide dans cette base, exemple : 16#047F"),
                };
                out.push((Tok::Num(v), line));
                continue;
            }
            out.push((Tok::Num(n), line));
            continue;
        }
        let two = if i + 1 < c.len() { Some(c[i + 1]) } else { None };
        let (t, n) = match (ch, two) {
            (':', Some('=')) => (Tok::Assign, 2),
            ('<', Some('>')) => (Tok::Ne, 2),
            ('<', Some('=')) => (Tok::Le, 2),
            ('>', Some('=')) => (Tok::Ge, 2),
            (':', _) => (Tok::Colon, 1),
            ('<', _) => (Tok::Lt, 1),
            ('>', _) => (Tok::Gt, 1),
            ('=', _) => (Tok::Eq, 1),
            (';', _) => (Tok::Semi, 1),
            ('(', _) => (Tok::LP, 1),
            (')', _) => (Tok::RP, 1),
            (',', _) => (Tok::Comma, 1),
            ('.', _) => (Tok::Dot, 1),
            ('+', _) => (Tok::Plus, 1),
            ('-', _) => (Tok::Minus, 1),
            ('*', _) => (Tok::Star, 1),
            ('/', _) => (Tok::Slash, 1),
            ('&', _) => (Tok::Amp, 1),
            ('%', _) => (Tok::Pct, 1),
            _ => return err(line, &format!("caractère inattendu « {} »", ch)),
        };
        out.push((t, line));
        i += n;
    }
    out.push((Tok::Eof, line));
    Ok(out)
}

const KEYWORDS: [&str; 18] = [
    "IF", "THEN", "ELSIF", "ELSE", "END_IF", "VAR", "END_VAR", "TRUE", "FALSE", "AND", "OR", "XOR",
    "NOT", "MOD", "BOOL", "INT", "TON", "R_TRIG",
];

/// Vrai si `name` (en majuscules) est un mot réservé du langage.
pub fn is_keyword(name: &str) -> bool {
    KEYWORDS.contains(&name)
}

struct Parser {
    toks: Vec<(Tok, u32)>,
    pos: usize,
    vars: Vec<Var>,
    depth: usize,
    n_stmts: usize,
    last_line: u32,
}

impl Parser {
    fn peek(&self) -> &Tok {
        &self.toks[self.pos].0
    }
    fn line(&self) -> u32 {
        self.toks[self.pos].1
    }
    fn next(&mut self) -> Tok {
        let t = self.toks[self.pos].0.clone();
        self.last_line = self.toks[self.pos].1;
        if self.pos + 1 < self.toks.len() {
            self.pos += 1;
        }
        t
    }
    fn is_kw(&self, kw: &str) -> bool {
        matches!(self.peek(), Tok::Id(s) if s == kw)
    }
    fn eat_kw(&mut self, kw: &str) -> bool {
        if self.is_kw(kw) {
            self.next();
            true
        } else {
            false
        }
    }
    fn expect_kw(&mut self, kw: &str) -> Result<(), String> {
        if self.eat_kw(kw) {
            Ok(())
        } else {
            err(self.line(), &format!("« {} » attendu", kw))
        }
    }
    fn expect(&mut self, t: Tok, what: &str) -> Result<(), String> {
        if *self.peek() == t {
            self.next();
            Ok(())
        } else {
            err(self.line(), &format!("« {} » attendu", what))
        }
    }
    fn find(&self, name: &str) -> Option<usize> {
        self.vars.iter().position(|v| v.name == name)
    }
    fn enter(&mut self) -> Result<(), String> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return err(self.line(), "trop de niveaux imbriqués");
        }
        Ok(())
    }

    fn decls(&mut self) -> Result<(), String> {
        while !self.is_kw("END_VAR") {
            let mut names: Vec<(String, u32)> = Vec::new();
            loop {
                let line = self.line();
                match self.next() {
                    Tok::Id(n) => {
                        if KEYWORDS.contains(&n.as_str()) {
                            return err(line, &format!("« {} » est un mot réservé", n));
                        }
                        names.push((n, line));
                    }
                    Tok::Eof => return err(line, "« END_VAR » attendu"),
                    _ => return err(line, "nom de variable attendu"),
                }
                if *self.peek() == Tok::Comma {
                    self.next();
                } else {
                    break;
                }
            }
            self.expect(Tok::Colon, ":")?;
            let tl = self.line();
            let kind = match self.next() {
                Tok::Id(t) => match t.as_str() {
                    "BOOL" => Kind::MemBool,
                    "INT" => Kind::MemInt,
                    "TON" => Kind::Ton,
                    "R_TRIG" => Kind::Rtrig,
                    _ => return err(tl, "type inconnu : utilisez BOOL, INT, TON ou R_TRIG"),
                },
                _ => return err(tl, "type attendu : BOOL, INT, TON ou R_TRIG"),
            };
            self.expect(Tok::Semi, ";")?;
            for (n, line) in names {
                if self.find(&n).is_some() {
                    return err(line, &format!("« {} » existe déjà", n));
                }
                if self.vars.len() >= MAX_VARS {
                    return err(line, "trop de variables");
                }
                self.vars.push(Var { name: n, kind });
            }
        }
        self.next();
        if *self.peek() == Tok::Semi {
            self.next();
        }
        Ok(())
    }

    fn block(&mut self, enders: &[&str]) -> Result<Vec<Stmt>, String> {
        let mut out = Vec::new();
        loop {
            if *self.peek() == Tok::Eof {
                break;
            }
            if let Tok::Id(s) = self.peek() {
                if enders.contains(&s.as_str()) {
                    break;
                }
            }
            if *self.peek() == Tok::Semi {
                self.next();
                continue;
            }
            out.push(self.stmt()?);
        }
        Ok(out)
    }

    fn stmt(&mut self) -> Result<Stmt, String> {
        self.n_stmts += 1;
        let line = self.line();
        if self.eat_kw("IF") {
            self.enter()?;
            let mut branches = Vec::new();
            let mut otherwise = Vec::new();
            let cond = self.cond()?;
            self.expect_kw("THEN")?;
            let body = self.block(&["ELSIF", "ELSE", "END_IF"])?;
            branches.push((cond, body));
            loop {
                if self.eat_kw("ELSIF") {
                    let c = self.cond()?;
                    self.expect_kw("THEN")?;
                    let b = self.block(&["ELSIF", "ELSE", "END_IF"])?;
                    branches.push((c, b));
                } else if self.eat_kw("ELSE") {
                    otherwise = self.block(&["END_IF"])?;
                    self.expect_kw("END_IF")?;
                    break;
                } else if self.eat_kw("END_IF") {
                    break;
                } else {
                    return err(line, "« END_IF » manquant pour ce IF");
                }
            }
            if *self.peek() == Tok::Semi {
                self.next();
            }
            self.depth -= 1;
            return Ok(Stmt::If(branches, otherwise));
        }
        if self.is_kw("VAR") {
            return err(line, "le bloc VAR doit être au début du programme");
        }
        let name = match self.next() {
            Tok::Id(n) => n,
            _ => return err(line, "instruction attendue (affectation, IF ou appel de temporisation)"),
        };
        let idx = match self.find(&name) {
            Some(i) => i,
            None => {
                return err(
                    line,
                    &format!("« {} » est inconnu : déclarez-le dans VAR ... END_VAR", name),
                )
            }
        };
        let kind = self.vars[idx].kind;
        match self.next() {
            Tok::Assign => {
                let want = match kind {
                    Kind::Input | Kind::InputInt => {
                        return err(line, &format!("« {} » est une entrée : on ne peut pas l'écrire", name))
                    }
                    Kind::Ton | Kind::Rtrig => {
                        return err(line, &format!("« {} » est un bloc : appelez-le avec des parenthèses", name))
                    }
                    Kind::Output | Kind::MemBool => Ty::Bool,
                    Kind::MemInt | Kind::OutputInt => Ty::Int,
                };
                let (e, t) = self.expr()?;
                if t != want {
                    return err(
                        line,
                        &format!(
                            "« {} » attend {}",
                            name,
                            if want == Ty::Bool { "une valeur vraie/fausse (BOOL)" } else { "un nombre (INT)" }
                        ),
                    );
                }
                self.expect(Tok::Semi, ";")?;
                Ok(Stmt::Assign(idx, e))
            }
            Tok::LP => {
                let mut a_in: Option<Expr> = None;
                let mut a_pt: Option<Expr> = None;
                let mut a_clk: Option<Expr> = None;
                if *self.peek() != Tok::RP {
                    loop {
                        let pl = self.line();
                        let pname = match self.next() {
                            Tok::Id(n) => n,
                            _ => return err(pl, "nom de paramètre attendu (IN, PT ou CLK)"),
                        };
                        self.expect(Tok::Assign, ":=")?;
                        let (e, t) = self.expr()?;
                        match (kind, pname.as_str(), t) {
                            (Kind::Ton, "IN", Ty::Bool) => a_in = Some(e),
                            (Kind::Ton, "PT", Ty::Int) => a_pt = Some(e),
                            (Kind::Rtrig, "CLK", Ty::Bool) => a_clk = Some(e),
                            (Kind::Ton, "IN", _) => return err(pl, "IN attend une valeur vraie/fausse"),
                            (Kind::Ton, "PT", _) => return err(pl, "PT attend une durée, exemple : T#500ms"),
                            (Kind::Rtrig, "CLK", _) => return err(pl, "CLK attend une valeur vraie/fausse"),
                            (Kind::Ton, _, _) => return err(pl, "un TON accepte IN et PT"),
                            (Kind::Rtrig, _, _) => return err(pl, "un R_TRIG accepte CLK"),
                            _ => return err(pl, &format!("« {} » n'est pas un bloc", name)),
                        }
                        if *self.peek() == Tok::Comma {
                            self.next();
                        } else {
                            break;
                        }
                    }
                }
                self.expect(Tok::RP, ")")?;
                self.expect(Tok::Semi, ";")?;
                match kind {
                    Kind::Ton => match (a_in, a_pt) {
                        (Some(inp), Some(pt)) => Ok(Stmt::Ton { idx, inp, pt }),
                        _ => err(line, "un TON a besoin de IN et de PT : t(IN := ..., PT := T#1s);"),
                    },
                    Kind::Rtrig => match a_clk {
                        Some(clk) => Ok(Stmt::Rtrig { idx, clk }),
                        None => err(line, "un R_TRIG a besoin de CLK : f(CLK := ...);"),
                    },
                    _ => err(line, &format!("« {} » n'est pas un bloc", name)),
                }
            }
            _ => err(line, &format!("« := » attendu après « {} »", name)),
        }
    }

    fn cond(&mut self) -> Result<Expr, String> {
        let line = self.line();
        let (e, t) = self.expr()?;
        if t != Ty::Bool {
            return err(line, "la condition d'un IF doit être vraie ou fausse");
        }
        Ok(e)
    }

    fn expr(&mut self) -> Result<(Expr, Ty), String> {
        self.enter()?;
        let r = self.or();
        self.depth -= 1;
        r
    }

    fn logic(&mut self, op: Op, name: &str, l: (Expr, Ty), r: (Expr, Ty), line: u32) -> Result<(Expr, Ty), String> {
        if l.1 != Ty::Bool || r.1 != Ty::Bool {
            return err(line, &format!("{} s'utilise entre deux valeurs vraies/fausses", name));
        }
        Ok((Expr::Bin(op, Box::new(l.0), Box::new(r.0), line), Ty::Bool))
    }

    fn or(&mut self) -> Result<(Expr, Ty), String> {
        let mut l = self.xor()?;
        while self.is_kw("OR") {
            let line = self.line();
            self.next();
            let r = self.xor()?;
            l = self.logic(Op::Or, "OR", l, r, line)?;
        }
        Ok(l)
    }
    fn xor(&mut self) -> Result<(Expr, Ty), String> {
        let mut l = self.and()?;
        while self.is_kw("XOR") {
            let line = self.line();
            self.next();
            let r = self.and()?;
            l = self.logic(Op::Xor, "XOR", l, r, line)?;
        }
        Ok(l)
    }
    fn and(&mut self) -> Result<(Expr, Ty), String> {
        let mut l = self.cmp()?;
        while self.is_kw("AND") || *self.peek() == Tok::Amp {
            let line = self.line();
            self.next();
            let r = self.cmp()?;
            l = self.logic(Op::And, "AND", l, r, line)?;
        }
        Ok(l)
    }
    fn cmp(&mut self) -> Result<(Expr, Ty), String> {
        let l = self.add()?;
        let op = match self.peek() {
            Tok::Eq => Op::Eq,
            Tok::Ne => Op::Ne,
            Tok::Lt => Op::Lt,
            Tok::Le => Op::Le,
            Tok::Gt => Op::Gt,
            Tok::Ge => Op::Ge,
            _ => return Ok(l),
        };
        let line = self.line();
        self.next();
        let r = self.add()?;
        if l.1 != r.1 {
            return err(line, "on ne compare pas un nombre avec une valeur vraie/fausse");
        }
        if l.1 == Ty::Bool && !matches!(op, Op::Eq | Op::Ne) {
            return err(line, "< et > ne s'utilisent qu'avec des nombres");
        }
        Ok((Expr::Bin(op, Box::new(l.0), Box::new(r.0), line), Ty::Bool))
    }
    fn arith(&mut self, op: Op, l: (Expr, Ty), r: (Expr, Ty), line: u32) -> Result<(Expr, Ty), String> {
        if l.1 != Ty::Int || r.1 != Ty::Int {
            return err(line, "les calculs s'utilisent entre deux nombres");
        }
        Ok((Expr::Bin(op, Box::new(l.0), Box::new(r.0), line), Ty::Int))
    }
    fn add(&mut self) -> Result<(Expr, Ty), String> {
        let mut l = self.mul()?;
        loop {
            let op = match self.peek() {
                Tok::Plus => Op::Add,
                Tok::Minus => Op::Sub,
                _ => return Ok(l),
            };
            let line = self.line();
            self.next();
            let r = self.mul()?;
            l = self.arith(op, l, r, line)?;
        }
    }
    fn mul(&mut self) -> Result<(Expr, Ty), String> {
        let mut l = self.unary()?;
        loop {
            let op = match self.peek() {
                Tok::Star => Op::Mul,
                Tok::Slash => Op::Div,
                Tok::Id(s) if s == "MOD" => Op::Mod,
                _ => return Ok(l),
            };
            let line = self.line();
            self.next();
            let r = self.unary()?;
            l = self.arith(op, l, r, line)?;
        }
    }
    fn unary(&mut self) -> Result<(Expr, Ty), String> {
        let line = self.line();
        if self.eat_kw("NOT") {
            self.enter()?;
            let (e, t) = self.unary()?;
            self.depth -= 1;
            if t != Ty::Bool {
                return err(line, "NOT s'utilise avec une valeur vraie/fausse");
            }
            return Ok((Expr::Not(Box::new(e)), Ty::Bool));
        }
        if *self.peek() == Tok::Minus {
            self.next();
            self.enter()?;
            let (e, t) = self.unary()?;
            self.depth -= 1;
            if t != Ty::Int {
                return err(line, "le signe moins s'utilise avec un nombre");
            }
            return Ok((Expr::Neg(Box::new(e), line), Ty::Int));
        }
        self.primary()
    }
    fn primary(&mut self) -> Result<(Expr, Ty), String> {
        let line = self.line();
        match self.next() {
            Tok::Num(n) => Ok((Expr::I(n), Ty::Int)),
            Tok::LP => {
                let r = self.expr()?;
                self.expect(Tok::RP, ")")?;
                Ok(r)
            }
            Tok::Id(n) => {
                if n == "TRUE" {
                    return Ok((Expr::B(true), Ty::Bool));
                }
                if n == "FALSE" {
                    return Ok((Expr::B(false), Ty::Bool));
                }
                let idx = match self.find(&n) {
                    Some(i) => i,
                    None => {
                        return err(line, &format!("« {} » est inconnu : déclarez-le dans VAR ... END_VAR", n))
                    }
                };
                match self.vars[idx].kind {
                    Kind::Input | Kind::Output | Kind::MemBool => Ok((Expr::Var(idx), Ty::Bool)),
                    Kind::MemInt | Kind::InputInt | Kind::OutputInt => {
                        // Accès à un bit : NOM.%X3
                        let bit = *self.peek() == Tok::Dot && self.pos + 1 < self.toks.len() && self.toks[self.pos + 1].0 == Tok::Pct;
                        if !bit {
                            return Ok((Expr::Var(idx), Ty::Int));
                        }
                        self.next();
                        self.next();
                        let bl = self.line();
                        let nb = match self.next() {
                            Tok::Id(x) if x.starts_with('X') && x.len() > 1 => x[1..].parse::<u8>().ok(),
                            _ => None,
                        };
                        match nb {
                            Some(b) if b <= 31 => Ok((Expr::Bit(idx, b), Ty::Bool)),
                            _ => err(bl, "bit attendu, de %X0 à %X31, exemple : ETAT.%X2"),
                        }
                    }
                    k => {
                        if *self.peek() != Tok::Dot {
                            return err(line, &format!("écrivez « {}.Q » pour lire la sortie de ce bloc", n));
                        }
                        self.next();
                        let fl = self.line();
                        match (k, self.next()) {
                            (_, Tok::Id(f)) if f == "Q" => Ok((Expr::FbQ(idx), Ty::Bool)),
                            (Kind::Ton, Tok::Id(f)) if f == "ET" => Ok((Expr::FbEt(idx), Ty::Int)),
                            (Kind::Ton, _) => err(fl, "un TON donne .Q (terminé) et .ET (temps écoulé)"),
                            _ => err(fl, "un R_TRIG donne .Q"),
                        }
                    }
                }
            }
            Tok::Eof => err(line, "le programme s'arrête au milieu d'une expression"),
            _ => err(line, "valeur attendue"),
        }
    }
}

/// Analyse un programme. `io` donne les entrées/sorties de la scène : (nom, est une entrée).
pub fn compile(src: &str, io: &[(String, bool, bool)]) -> Result<Program, String> {
    if src.len() > MAX_SRC {
        return Err(format!("Programme trop long (maximum {} caractères)", MAX_SRC));
    }
    let toks = lex(src)?;
    let vars = io
        .iter()
        .map(|(n, inp, int)| Var {
            name: n.clone(),
            kind: match (*inp, *int) {
                (true, false) => Kind::Input,
                (false, false) => Kind::Output,
                (true, true) => Kind::InputInt,
                (false, true) => Kind::OutputInt,
            },
        })
        .collect();
    let mut p = Parser { toks, pos: 0, vars, depth: 0, n_stmts: 0, last_line: 1 };
    while p.eat_kw("VAR") {
        p.decls()?;
    }
    let mut stmts = Vec::new();
    let mut lines = Vec::new();
    while *p.peek() != Tok::Eof {
        if *p.peek() == Tok::Semi {
            p.next();
            continue;
        }
        let l0 = p.line();
        stmts.push(p.stmt()?);
        lines.push((l0, p.last_line));
    }
    Ok(Program { vars: p.vars, stmts, lines, n_stmts: p.n_stmts })
}

fn eval(e: &Expr, mem: &[Slot], vars: &[Var]) -> Result<Val, String> {
    Ok(match e {
        Expr::B(b) => Val::B(*b),
        Expr::I(i) => Val::I(*i),
        Expr::Var(i) => {
            if is_int(vars[*i].kind) {
                Val::I(mem[*i].i)
            } else {
                Val::B(mem[*i].b)
            }
        }
        Expr::Bit(i, b) => Val::B((mem[*i].i >> b) & 1 == 1),
        Expr::FbQ(i) => Val::B(mem[*i].b),
        Expr::FbEt(i) => Val::I(mem[*i].i),
        Expr::Not(a) => Val::B(!as_b(eval(a, mem, vars)?)),
        Expr::Neg(a, line) => match as_i(eval(a, mem, vars)?).checked_neg() {
            Some(v) => Val::I(v),
            None => return err(*line, "dépassement de capacité"),
        },
        Expr::Bin(op, a, b, line) => {
            let l = eval(a, mem, vars)?;
            match op {
                // Évaluation complète des deux côtés, comme un automate.
                Op::And => Val::B(as_b(l) & as_b(eval(b, mem, vars)?)),
                Op::Or => Val::B(as_b(l) | as_b(eval(b, mem, vars)?)),
                Op::Xor => Val::B(as_b(l) ^ as_b(eval(b, mem, vars)?)),
                Op::Eq => Val::B(l == eval(b, mem, vars)?),
                Op::Ne => Val::B(l != eval(b, mem, vars)?),
                _ => {
                    let x = as_i(l);
                    let y = as_i(eval(b, mem, vars)?);
                    match op {
                        Op::Lt => Val::B(x < y),
                        Op::Le => Val::B(x <= y),
                        Op::Gt => Val::B(x > y),
                        Op::Ge => Val::B(x >= y),
                        _ => {
                            let r = match op {
                                Op::Add => x.checked_add(y),
                                Op::Sub => x.checked_sub(y),
                                Op::Mul => x.checked_mul(y),
                                Op::Div => {
                                    if y == 0 {
                                        return err(*line, "division par zéro");
                                    }
                                    x.checked_div(y)
                                }
                                _ => {
                                    if y == 0 {
                                        return err(*line, "division par zéro");
                                    }
                                    x.checked_rem(y)
                                }
                            };
                            match r {
                                Some(v) => Val::I(v),
                                None => return err(*line, "dépassement de capacité"),
                            }
                        }
                    }
                }
            }
        }
    })
}

fn as_b(v: Val) -> bool {
    matches!(v, Val::B(true))
}
fn as_i(v: Val) -> i32 {
    match v {
        Val::I(i) => i,
        Val::B(_) => 0,
    }
}

fn run(stmts: &[Stmt], mem: &mut [Slot], vars: &[Var], dt_ms: i32) -> Result<(), String> {
    for s in stmts {
        match s {
            Stmt::Assign(i, e) => match eval(e, mem, vars)? {
                Val::B(b) => mem[*i].b = b,
                Val::I(v) => mem[*i].i = v,
            },
            Stmt::If(branches, otherwise) => {
                let mut done = false;
                for (c, body) in branches {
                    if as_b(eval(c, mem, vars)?) {
                        run(body, mem, vars, dt_ms)?;
                        done = true;
                        break;
                    }
                }
                if !done {
                    run(otherwise, mem, vars, dt_ms)?;
                }
            }
            Stmt::Ton { idx, inp, pt } => {
                let on = as_b(eval(inp, mem, vars)?);
                let pt = as_i(eval(pt, mem, vars)?).max(0);
                let m = &mut mem[*idx];
                if on {
                    m.i = m.i.saturating_add(dt_ms).min(pt);
                    m.b = m.i >= pt;
                } else {
                    m.i = 0;
                    m.b = false;
                }
            }
            Stmt::Rtrig { idx, clk } => {
                let c = as_b(eval(clk, mem, vars)?);
                let m = &mut mem[*idx];
                m.b = c && !m.prev;
                m.prev = c;
            }
        }
    }
    Ok(())
}

impl Program {
    /// Exécute un cycle. En cas d'erreur (division par zéro...), le cycle s'arrête.
    pub fn scan(&self, mem: &mut [Slot], dt_ms: i32) -> Result<(), String> {
        if mem.len() != self.vars.len() {
            return Err("mémoire incohérente".to_string());
        }
        run(&self.stmts, mem, &self.vars, dt_ms)
    }
}

// ---------------------------------------------------------------------------
// Vue en schéma à contacts (ladder) du programme, avec l'état en direct.
// ---------------------------------------------------------------------------

enum Net {
    /// Contact : nom, inversé (contact à ouverture), passant
    C(String, bool, bool),
    /// Bloc de texte (comparaison, XOR...) : texte, vrai
    X(String, bool),
    /// Simple fil
    W,
    S(Vec<Net>),
    P(Vec<Net>),
}

fn js(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    o.push('"');
    for c in s.chars() {
        match c {
            '"' | '\\' => {
                o.push('\\');
                o.push(c);
            }
            c if (c as u32) < 0x20 => o.push(' '),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

impl Net {
    fn json(&self, out: &mut String) {
        match self {
            Net::C(n, neg, v) => out.push_str(&format!("{{\"t\":\"c\",\"s\":{},\"n\":{},\"v\":{}}}", js(n), *neg as u8, *v as u8)),
            Net::X(t, v) => out.push_str(&format!("{{\"t\":\"x\",\"s\":{},\"v\":{}}}", js(t), *v as u8)),
            Net::W => out.push_str("{\"t\":\"w\"}"),
            Net::S(k) | Net::P(k) => {
                out.push_str(if matches!(self, Net::S(_)) { "{\"t\":\"s\",\"k\":[" } else { "{\"t\":\"p\",\"k\":[" });
                for (i, c) in k.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    c.json(out);
                }
                out.push_str("]}");
            }
        }
    }
}

impl Program {
    fn text(&self, e: &Expr, top: bool) -> String {
        match e {
            Expr::B(b) => (if *b { "TRUE" } else { "FALSE" }).to_string(),
            Expr::I(i) => i.to_string(),
            Expr::Var(i) => self.vars[*i].name.clone(),
            Expr::FbQ(i) => format!("{}.Q", self.vars[*i].name),
            Expr::FbEt(i) => format!("{}.ET", self.vars[*i].name),
            Expr::Bit(i, b) => format!("{}.%X{}", self.vars[*i].name, b),
            Expr::Not(a) => format!("NOT {}", self.text(a, false)),
            Expr::Neg(a, _) => format!("-{}", self.text(a, false)),
            Expr::Bin(op, a, b, _) => {
                let o = match op {
                    Op::And => "AND",
                    Op::Or => "OR",
                    Op::Xor => "XOR",
                    Op::Eq => "=",
                    Op::Ne => "<>",
                    Op::Lt => "<",
                    Op::Le => "<=",
                    Op::Gt => ">",
                    Op::Ge => ">=",
                    Op::Add => "+",
                    Op::Sub => "-",
                    Op::Mul => "*",
                    Op::Div => "/",
                    Op::Mod => "MOD",
                };
                let t = format!("{} {} {}", self.text(a, false), o, self.text(b, false));
                if top {
                    t
                } else {
                    format!("({})", t)
                }
            }
        }
    }

    fn truth(&self, e: &Expr, mem: &[Slot]) -> bool {
        matches!(eval(e, mem, &self.vars), Ok(Val::B(true)))
    }

    fn net(&self, e: &Expr, neg: bool, mem: &[Slot]) -> Net {
        let group = |series: bool, a: Net, b: Net| {
            let mut k = Vec::new();
            for n in [a, b] {
                match (series, n) {
                    (true, Net::S(v)) | (false, Net::P(v)) => k.extend(v),
                    (_, n) => k.push(n),
                }
            }
            if series {
                Net::S(k)
            } else {
                Net::P(k)
            }
        };
        match e {
            Expr::Var(i) => Net::C(self.vars[*i].name.clone(), neg, mem[*i].b != neg),
            Expr::FbQ(i) => Net::C(format!("{}.Q", self.vars[*i].name), neg, mem[*i].b != neg),
            Expr::B(b) => {
                if *b != neg {
                    Net::W
                } else {
                    Net::X("FALSE".to_string(), false)
                }
            }
            Expr::Not(a) => self.net(a, !neg, mem),
            // NOT (a AND b) = (NOT a) OR (NOT b), et inversement
            Expr::Bin(Op::And, a, b, _) => group(!neg, self.net(a, neg, mem), self.net(b, neg, mem)),
            Expr::Bin(Op::Or, a, b, _) => group(neg, self.net(a, neg, mem), self.net(b, neg, mem)),
            _ => {
                let t = self.text(e, !neg);
                Net::X(if neg { format!("NOT {}", t) } else { t }, self.truth(e, mem) != neg)
            }
        }
    }

    /// Le programme sous forme de réseaux ladder, en JSON, avec l'état courant.
    /// Les instructions sans équivalent simple sont renvoyées comme texte (lignes du programme).
    pub fn ladder_json(&self, mem: &[Slot]) -> String {
        let mut out = String::from("[");
        if mem.len() != self.vars.len() {
            return "[]".to_string();
        }
        for (k, s) in self.stmts.iter().enumerate() {
            let (l0, l1) = self.lines[k];
            if k > 0 {
                out.push(',');
            }
            let mut rung = |net: Net, outs: String, out: &mut String| {
                out.push_str(&format!("{{\"l\":{},\"n\":", l0));
                net.json(out);
                out.push_str(&format!(",\"o\":[{}]}}", outs));
            };
            let coil = |kind: &str, i: usize| format!("{{\"t\":\"{}\",\"s\":{},\"v\":{}}}", kind, js(&self.vars[i].name), mem[i].b as u8);
            let text = |v: i32, out: &mut String| out.push_str(&format!("{{\"l\":{},\"e\":{},\"z\":1,\"v\":{}}}", l0, l1, v));
            match s {
                Stmt::Assign(i, e) if !is_int(self.vars[*i].kind) => rung(self.net(e, false, mem), coil("=", *i), &mut out),
                Stmt::Ton { idx, inp, pt } => {
                    let ptv = match eval(pt, mem, &self.vars) {
                        Ok(Val::I(v)) => v,
                        _ => 0,
                    };
                    let b = format!(
                        "{{\"t\":\"TON\",\"s\":{},\"pt\":{},\"q\":{},\"et\":{}}}",
                        js(&self.vars[*idx].name),
                        ptv,
                        mem[*idx].b as u8,
                        mem[*idx].i
                    );
                    rung(self.net(inp, false, mem), b, &mut out)
                }
                Stmt::Rtrig { idx, clk } => {
                    let b = format!("{{\"t\":\"R_TRIG\",\"s\":{},\"q\":{}}}", js(&self.vars[*idx].name), mem[*idx].b as u8);
                    rung(self.net(clk, false, mem), b, &mut out)
                }
                Stmt::If(br, other) => {
                    // IF simple : uniquement des mises à 1 (S) ou à 0 (R)
                    let mut coils: Vec<String> = Vec::new();
                    let simple = br.len() == 1
                        && other.is_empty()
                        && !br[0].1.is_empty()
                        && br[0].1.iter().all(|st| match st {
                            Stmt::Assign(i, Expr::B(v)) if !is_int(self.vars[*i].kind) => {
                                coils.push(coil(if *v { "S" } else { "R" }, *i));
                                true
                            }
                            _ => false,
                        });
                    if simple {
                        rung(self.net(&br[0].0, false, mem), coils.join(","), &mut out)
                    } else {
                        text(self.truth(&br[0].0, mem) as i32, &mut out)
                    }
                }
                _ => text(-1, &mut out),
            }
        }
        out.push(']');
        out
    }
}
