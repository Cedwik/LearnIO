//! Automate simulé : un petit langage proche du SCL de Siemens.
//!
//! Le programme est analysé une fois (vérification des noms et des types),
//! puis exécuté à chaque cycle. Le langage n'a volontairement aucune boucle :
//! un cycle se termine toujours.
//!
//! Comme dans une source externe TIA Portal, le texte peut contenir des blocs :
//! FUNCTION (FC), FUNCTION_BLOCK (FB) et ORGANIZATION_BLOCK (OB). Un appel de bloc
//! est « déplié » à l'analyse : le corps du bloc est relu à chaque endroit où il est
//! appelé, avec ses paramètres reliés aux variables de l'appel. Les variables d'une
//! instance de FB s'appellent « instance.membre ». Un bloc ne peut pas s'appeler
//! lui-même, ni directement ni par un autre bloc.
//!
//! Les données peuvent être rangées dans des blocs de données (DATA_BLOCK) et décrites par des types
//! structurés (TYPE ... STRUCT). Une structure est « mise à plat » à l'analyse : chaque champ est une
//! variable ordinaire nommée « DB.CHAMP » ou « DB.MOTEUR.VITESSE ». Ses valeurs de départ sont remises à
//! chaque chargement et à chaque remise à zéro.

use std::collections::HashMap;

/// Taille maximale d'un programme, en octets.
pub const MAX_SRC: usize = 480_000;
const MAX_TOKENS: usize = 180_000;
const MAX_DEPTH: usize = 32;
/// Hauteur maximale d'une formule : le nombre d'opérations enchaînées (A OR B OR C…). L'automate calcule,
/// affiche et exporte une formule en descendant dans ses opérations une à une ; sans cette limite, une
/// formule de plusieurs milliers de termes épuise la pile du navigateur et arrête toute la page.
pub const MAX_FORMULA: usize = 500;
const MAX_VARS: usize = 4_000;
/// Nombre maximal d'instructions une fois les appels de blocs dépliés.
const MAX_STMTS: usize = 20_000;
/// Profondeur maximale des appels de blocs et des instances imbriquées.
const MAX_CALLS: usize = 8;
const MAX_BLOCKS: usize = 120;
/// Nombre maximal de types structurés et de blocs de données.
const MAX_DATA: usize = 120;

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
    /// Entier INT : 16 bits, comme dans un automate (une valeur trop grande « fait le tour » quand on la range)
    MemInt,
    /// Entier long DINT, ou durée TIME (en millisecondes) : 32 bits
    MemDint,
    Ton,
    Rtrig,
    /// Temporisation à la retombée
    Tof,
    /// Front descendant
    Ftrig,
    /// Compteur et décompteur : `i` = CV (valeur courante), `b` = Q
    Ctu,
    Ctd,
    /// Impulsion : `b` = Q, `i` = ET (ms), `prev` = état précédent de IN
    Tp,
}

/// Vrai pour un bloc (temporisation, front, compteur) : on l'appelle avec des parenthèses.
pub fn is_fb(k: Kind) -> bool {
    matches!(k, Kind::Ton | Kind::Rtrig | Kind::Tof | Kind::Ftrig | Kind::Ctu | Kind::Ctd | Kind::Tp)
}

#[derive(Clone, Debug)]
pub struct Var {
    pub name: String,
    pub kind: Kind,
}

/// Mémoire d'une variable. Pour un TON : `b` = Q, `i` = ET (ms).
/// Pour un R_TRIG : `b` = Q, `prev` = état précédent de CLK.
/// Pour une temporisation : `t` = heure (ms) de son dernier appel.
#[derive(Clone, Copy, Default, Debug)]
pub struct Slot {
    pub b: bool,
    pub i: i32,
    pub prev: bool,
    pub t: i32,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Val {
    B(bool),
    I(i32),
}

/// Valeur de départ écrite dans une déclaration (une durée est un nombre de millisecondes).
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Lit {
    B(bool),
    I(i32),
}

/// Champ d'un type structuré ou d'un bloc de données, tel qu'il est écrit.
#[derive(Clone, Debug)]
pub struct Field {
    pub name: String,
    pub ty: FieldTy,
    pub init: Option<Lit>,
    pub line: u32,
}
#[derive(Clone, Debug)]
pub enum FieldTy {
    Name(String),
    /// Structure écrite sur place : « moteur : STRUCT ... END_STRUCT; »
    Struct(Vec<Field>),
}
/// Bloc de données tel qu'il est écrit.
#[derive(Clone, Debug)]
pub struct DbDef {
    pub name: String,
    /// DB d'un FB (bloc de données d'instance) ou d'un type structuré : « DATA_BLOCK nom TYPE »
    pub of: Option<String>,
    pub fields: Vec<Field>,
    /// Valeurs données après BEGIN : « MOTEUR.VITESSE := 50; »
    pub sets: Vec<(String, Lit, u32)>,
    pub line: u32,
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
    /// `=>` : sortie d'un paramètre de bloc
    Out,
    /// Adresse absolue façon Siemens : %I0.0, %Q1.3, %M2.1, %IW64, %QW66, %MW10
    Addr(String),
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
    /// Remet des variables à zéro (variables temporaires d'un bloc, au début de chaque appel)
    Clear(Vec<usize>),
    Assign(usize, Expr),
    If(Vec<(Expr, Vec<Stmt>)>, Vec<Stmt>),
    Ton { idx: usize, inp: Expr, pt: Expr },
    Rtrig { idx: usize, clk: Expr },
    Tof { idx: usize, inp: Expr, pt: Expr },
    Ftrig { idx: usize, clk: Expr },
    /// Compteur : entrée de comptage, remise à zéro (facultative), valeur à atteindre
    Ctu { idx: usize, cu: Expr, r: Option<Expr>, pv: Expr },
    /// Décompteur : entrée de décomptage, chargement de PV (facultatif), valeur de départ
    Ctd { idx: usize, cd: Expr, ld: Option<Expr>, pv: Expr },
    Tp { idx: usize, inp: Expr, pt: Expr },
    /// Appel de bloc déplié : paramètres d'entrée, corps du bloc, recopie des sorties
    Seq(Vec<Stmt>),
}

#[derive(Debug)]
pub struct Program {
    /// Variables temporaires du programme principal (OB) : remises à zéro au début de chaque cycle
    temps: Vec<usize>,
    /// Heure de l'automate (ms) : elle avance d'un cycle à chaque exécution. Les temporisations mesurent le temps avec elle.
    clock: std::cell::Cell<i32>,
    pub vars: Vec<Var>,
    stmts: Vec<Stmt>,
    /// Première et dernière ligne de chaque instruction de premier niveau.
    lines: Vec<(u32, u32)>,
    pub n_stmts: usize,
    /// Adresses de mémento qui occupent les mêmes octets : « %M10.0 (A) et %MW10 (W) ». Le programme est
    /// accepté, mais un vrai automate y verrait une seule mémoire : à dire à l'utilisateur.
    pub overlaps: Vec<String>,
    /// Valeurs de départ (blocs de données, types structurés, interface des FB), dans l'ordre où elles s'appliquent
    inits: Vec<(usize, Lit)>,
}

/// Vrai si une variable de ce genre contient un nombre.
pub fn is_int(k: Kind) -> bool {
    matches!(k, Kind::MemInt | Kind::MemDint | Kind::InputInt | Kind::OutputInt)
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
        // Attributs d'une source TIA : { S7_Optimized_Access := 'TRUE' }. Sans effet ici, sautés comme un commentaire.
        if ch == '{' {
            let start = line;
            while i < c.len() && c[i] != '}' {
                if c[i] == '\n' {
                    line += 1;
                }
                i += 1;
            }
            if i >= c.len() {
                return err(start, "attribut { ... } non fermé");
            }
            i += 1;
            continue;
        }
        if out.len() >= MAX_TOKENS {
            return err(line, "programme trop long");
        }
        // Nom de variable façon TIA : #locale ou "globale" (les deux sont acceptés, sans obligation)
        if ch == '#' && i + 1 < c.len() && (c[i + 1].is_ascii_alphabetic() || c[i + 1] == '_') {
            i += 1;
            let s = i;
            while i < c.len() && (c[i].is_ascii_alphanumeric() || c[i] == '_') {
                i += 1;
            }
            out.push((Tok::Id(c[s..i].iter().collect::<String>().to_ascii_uppercase()), line));
            continue;
        }
        // Adresse absolue : % puis I, Q ou M, éventuellement W (mot), puis l'octet (et le bit)
        if ch == '%' && i + 2 < c.len() && "IQMiqm".contains(c[i + 1]) {
            let mut j = i + 2;
            let word = c[j] == 'W' || c[j] == 'w';
            if word {
                j += 1;
            }
            if j < c.len() && c[j].is_ascii_digit() {
                let s = j;
                while j < c.len() && c[j].is_ascii_digit() {
                    j += 1;
                }
                let byte: String = c[s..j].iter().collect();
                if byte.len() > 5 {
                    return err(line, "adresse trop grande");
                }
                let mut a = format!("%{}{}{}", c[i + 1].to_ascii_uppercase(), if word { "W" } else { "" }, byte.parse::<u32>().unwrap_or(0));
                if !word {
                    if j + 1 < c.len() && c[j] == '.' && c[j + 1].is_ascii_digit() {
                        let bit = c[j + 1].to_digit(10).unwrap_or(9);
                        if bit > 7 || (j + 2 < c.len() && c[j + 2].is_ascii_digit()) {
                            return err(line, "numéro de bit de 0 à 7 (exemple : %M2.1)");
                        }
                        a.push_str(&format!(".{}", bit));
                        j += 2;
                    } else {
                        return err(line, "adresse de bit incomplète : écrivez l'octet et le bit (exemple : %M2.1), ou %MW pour un mot");
                    }
                }
                out.push((Tok::Addr(a), line));
                i = j;
                continue;
            }
        }
        if ch == '"' {
            let s = i + 1;
            let mut j = s;
            while j < c.len() && (c[j].is_ascii_alphanumeric() || c[j] == '_') {
                j += 1;
            }
            if j >= c.len() || c[j] != '"' || j == s || !(c[s].is_ascii_alphabetic() || c[s] == '_') {
                return err(line, "nom entre guillemets invalide : lettres, chiffres et _ seulement, exemple : \"MOTEUR_1\"");
            }
            out.push((Tok::Id(c[s..j].iter().collect::<String>().to_ascii_uppercase()), line));
            i = j + 1;
            continue;
        }
        if ch.is_ascii_alphabetic() || ch == '_' {
            let s = i;
            while i < c.len() && (c[i].is_ascii_alphanumeric() || c[i] == '_') {
                i += 1;
            }
            let word: String = c[s..i].iter().collect::<String>().to_ascii_uppercase();
            // Durée, comme dans TIA : T#500ms, T#2s, T#1m30s, T#1s_500ms, T#1.5s (unités d, h, m, s, ms)
            if (word == "T" || word == "TIME") && i < c.len() && c[i] == '#' {
                i += 1;
                let mut ms: i64 = 0;
                let mut parts = 0;
                loop {
                    let ds = i;
                    while i < c.len() && c[i].is_ascii_digit() {
                        i += 1;
                    }
                    if ds == i {
                        break;
                    }
                    let n: i64 = match c[ds..i].iter().collect::<String>().parse() {
                        Ok(v) if v <= 100_000_000 => v,
                        _ => return err(line, "durée trop grande (maximum 1 heure)"),
                    };
                    // partie décimale (T#1.5s) : au plus trois chiffres
                    let mut milli: i64 = 0;
                    if i + 1 < c.len() && c[i] == '.' && c[i + 1].is_ascii_digit() {
                        i += 1;
                        let fs = i;
                        while i < c.len() && c[i].is_ascii_digit() {
                            i += 1;
                        }
                        if i - fs > 3 {
                            return err(line, "durée invalide : trois chiffres au plus après le point, exemple : T#1.5s");
                        }
                        let mut f: String = c[fs..i].iter().collect();
                        while f.len() < 3 {
                            f.push('0');
                        }
                        milli = f.parse().unwrap_or(0);
                    }
                    let us = i;
                    while i < c.len() && c[i].is_ascii_alphabetic() {
                        i += 1;
                    }
                    let unit: String = c[us..i].iter().collect::<String>().to_ascii_lowercase();
                    let k: i64 = match unit.as_str() {
                        "ms" => 1,
                        "s" => 1000,
                        "m" => 60_000,
                        "h" => 3_600_000,
                        "d" => 86_400_000,
                        _ => return err(line, "unité de durée inconnue : utilisez d, h, m, s ou ms, exemple : T#1m30s"),
                    };
                    ms = ms.saturating_add(n.saturating_mul(k)).saturating_add(milli.saturating_mul(k) / 1000);
                    parts += 1;
                    if i + 1 < c.len() && c[i] == '_' && c[i + 1].is_ascii_digit() {
                        i += 1;
                    }
                }
                if parts == 0 {
                    return err(line, "durée invalide, exemple : T#500ms, T#2s ou T#1m30s");
                }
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
            ('=', Some('>')) => (Tok::Out, 2),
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

const KEYWORDS: [&str; 38] = [
    "IF", "THEN", "ELSIF", "ELSE", "END_IF", "VAR", "END_VAR", "TRUE", "FALSE", "AND", "OR", "XOR",
    "NOT", "MOD", "BOOL", "INT", "TON", "R_TRIG", "TOF", "F_TRIG", "CTU", "CTD", "TP", "DINT", "TIME",
    "FUNCTION", "FUNCTION_BLOCK", "ORGANIZATION_BLOCK", "END_FUNCTION", "END_FUNCTION_BLOCK", "END_ORGANIZATION_BLOCK",
    "VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT", "VAR_TEMP", "BEGIN", "VOID", "AT",
];

/// Vrai si `name` (en majuscules) est un mot réservé du langage.
pub fn is_keyword(name: &str) -> bool {
    KEYWORDS.contains(&name)
}

/// Section de l'interface d'un bloc.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Sec {
    In,
    Out,
    InOut,
    Stat,
    Temp,
}

/// Type déclaré : un type de base (BOOL, INT, TON...) ou un FB du programme (multi-instance).
#[derive(Clone, Copy, PartialEq, Debug)]
enum DTy {
    K(Kind),
    Fb(usize),
    /// Type structuré (numéro dans Parser::sts)
    St(usize),
}

/// Déclaration « nom : TYPE := valeur; »
struct Decl {
    n: String,
    t: String,
    line: u32,
    at: Option<String>,
    init: Option<Lit>,
}

/// Type structuré vérifié. Une structure écrite sur place n'a pas de nom.
#[derive(Clone, Debug)]
struct StDef {
    name: String,
    fields: Vec<(String, DTy, Option<Lit>)>,
}
/// Une structure en mémoire : son type, sa première variable et leur nombre (elles se suivent toujours).
#[derive(Clone, Copy, Debug)]
struct StInst {
    st: usize,
    at: usize,
    n: usize,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum BKind {
    Fc,
    Fb,
    Ob,
}

#[derive(Clone, Debug)]
struct BlockDef {
    name: String,
    kind: BKind,
    /// (section, nom, type écrit, ligne) ; le type est vérifié une fois tous les blocs connus
    raw: Vec<(Sec, String, String, u32, Option<Lit>)>,
    secs: Vec<(Sec, String, DTy)>,
    /// Valeurs de départ de l'interface d'un FB
    inits: Vec<(String, Lit)>,
    /// Position du premier jeton après BEGIN, et position juste après le END_... du bloc
    body: usize,
    start: usize,
    end: usize,
    end_kw: &'static str,
}

/// Ce que désigne un nom dans le bloc en cours : une variable, ou une instance de FB (préfixe complet).
#[derive(Clone, Debug)]
enum Tgt {
    V(usize),
    I(String),
    /// Une structure (préfixe complet)
    S(String),
}

/// Ce que désigne un nom rencontré dans une instruction.
enum Res {
    V(usize, String),
    I(String, usize),
    Fc(usize),
    S(String),
}

struct Parser {
    toks: Vec<(Tok, u32)>,
    pos: usize,
    vars: Vec<Var>,
    depth: usize,
    /// Hauteur du dernier morceau de formule lu (0 pour une valeur seule)
    h: usize,
    n_stmts: usize,
    last_line: u32,
    blocks: Vec<BlockDef>,
    /// Noms locaux du bloc en cours de lecture (le dernier de la pile)
    scopes: Vec<HashMap<String, Tgt>>,
    /// Instances de FB du programme : préfixe complet → n° du FB
    insts: HashMap<String, usize>,
    /// Blocs en cours de dépliage (pour refuser un bloc qui s'appelle lui-même)
    calls: Vec<usize>,
    /// Nombre d'appels déjà dépliés, par bloc (pour nommer les variables de chaque appel)
    ncall: Vec<u32>,
    /// Nombre de variables globales (entrées/sorties et VAR) : les suivantes sont internes
    n_glob: usize,
    /// Adresses absolues : adresse → variable
    addr: HashMap<String, usize>,
    /// Types structurés, et structures en mémoire (préfixe complet → place)
    sts: Vec<StDef>,
    structs: HashMap<String, StInst>,
    inits: Vec<(usize, Lit)>,
}

impl Parser {
    fn new(toks: Vec<(Tok, u32)>, vars: Vec<Var>) -> Parser {
        Parser {
            toks,
            pos: 0,
            vars,
            depth: 0,
            h: 0,
            n_stmts: 0,
            last_line: 1,
            blocks: Vec::new(),
            scopes: Vec::new(),
            insts: HashMap::new(),
            calls: Vec::new(),
            ncall: Vec::new(),
            n_glob: 0,
            addr: HashMap::new(),
            sts: Vec::new(),
            structs: HashMap::new(),
            inits: Vec::new(),
        }
    }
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
    /// Variable globale ou membre d'instance (noms complets) ; les variables internes des appels ne sont pas visibles.
    fn find_vis(&self, name: &str) -> Option<usize> {
        self.vars.iter().position(|v| v.name == name && !v.name.contains('#') && !v.name.starts_with('?'))
    }
    fn add_var(&mut self, name: String, kind: Kind, line: u32) -> Result<usize, String> {
        if self.vars.len() >= MAX_VARS {
            return err(line, "trop de variables (blocs dépliés compris)");
        }
        self.vars.push(Var { name, kind });
        Ok(self.vars.len() - 1)
    }
    /// Nom d'un bloc du programme
    fn block_named(&self, name: &str) -> Option<usize> {
        self.blocks.iter().position(|b| b.name == name)
    }
    /// Que désigne ce nom (suivi éventuellement de .membre pour une instance) ?
    fn resolve(&mut self, name: &str, line: u32) -> Result<Option<Res>, String> {
        let first = match self.scopes.last().and_then(|m| m.get(name)).cloned() {
            Some(Tgt::V(i)) => Some(Res::V(i, name.to_string())),
            Some(Tgt::I(pre)) => {
                let f = self.insts[&pre];
                Some(Res::I(pre, f))
            }
            Some(Tgt::S(pre)) => Some(Res::S(pre)),
            None => {
                if let Some(&f) = self.insts.get(name) {
                    Some(Res::I(name.to_string(), f))
                } else if self.structs.contains_key(name) {
                    Some(Res::S(name.to_string()))
                } else if let Some(i) = self.find_vis(name) {
                    Some(Res::V(i, name.to_string()))
                } else {
                    match self.block_named(name) {
                        Some(b) if self.blocks[b].kind == BKind::Fc => Some(Res::Fc(b)),
                        Some(b) if self.blocks[b].kind == BKind::Fb => {
                            return err(line, &format!("« {} » est un FB : déclarez une instance (exemple : inst : {};) puis appelez inst(...)", name, name))
                        }
                        Some(_) => return err(line, &format!("« {} » est un OB : il ne s'appelle pas", name)),
                        None => None,
                    }
                }
            }
        };
        // Membres d'une instance ou champs d'une structure : inst.membre, DB.moteur.vitesse
        let mut r = first;
        while matches!(r, Some(Res::I(..)) | Some(Res::S(_))) {
            if *self.peek() != Tok::Dot {
                break;
            }
            let member = match self.toks.get(self.pos + 1).map(|t| &t.0) {
                Some(Tok::Id(m)) => m.clone(),
                _ => break,
            };
            let pre = match &r {
                Some(Res::I(p, _)) | Some(Res::S(p)) => p.clone(),
                _ => break,
            };
            self.next();
            self.next();
            let full = format!("{}.{}", pre, member);
            let shown = full.trim_start_matches('?').to_string();
            r = if let Some(&g) = self.insts.get(&full) {
                Some(Res::I(full, g))
            } else if self.structs.contains_key(&full) {
                Some(Res::S(full))
            } else if let Some(i) = self.find(&full) {
                Some(Res::V(i, shown))
            } else if let Some(&f) = self.insts.get(&pre) {
                let fbname = self.blocks[f].name.clone();
                return err(line, &format!("le FB « {} » n'a pas de membre « {} » (les variables temporaires et IN_OUT ne se lisent pas de l'extérieur)", fbname, member));
            } else {
                return err(line, &format!("« {} » n'a pas de champ « {} » ({})", pre.trim_start_matches('?'), member, self.fields_of(&pre)));
            };
        }
        Ok(r)
    }
    /// Les champs d'une structure, pour un message : « ses champs : A, B, C ».
    fn fields_of(&self, pre: &str) -> String {
        let l: Vec<&str> = match self.structs.get(pre) {
            Some(s) => self.sts[s.st].fields.iter().map(|f| f.0.as_str()).collect(),
            None => Vec::new(),
        };
        let more = if l.len() > 8 { "…" } else { "" };
        format!("ses champs : {}{}", l.iter().take(8).cloned().collect::<Vec<_>>().join(", "), more)
    }
    /// Lit le nom d'une structure du type voulu (paramètre structuré, copie de structure).
    fn struct_ref(&mut self, want: usize, line: u32) -> Result<StInst, String> {
        let r = match self.next() {
            Tok::Id(n) => self.resolve(&n, line)?,
            _ => None,
        };
        if let Some(Res::S(pre)) = r {
            let s = self.structs[&pre];
            if s.st == want {
                return Ok(s);
            }
        }
        let n = &self.sts[want].name;
        err(line, &if n.is_empty() { "structure du même type attendue".to_string() } else { format!("une structure de type « {} » est attendue ici", n) })
    }
    /// Préfixe d'une structure lue par `struct_ref` : retrouvé par sa place.
    fn prefix_of(&self, s: StInst) -> String {
        self.structs.iter().filter(|(_, x)| x.at == s.at && x.n == s.n && x.st == s.st).map(|(k, _)| k.clone()).next().unwrap_or_default()
    }
    /// Copie une structure dans une autre du même type, champ par champ.
    fn copy_struct(&mut self, dst: StInst, src: StInst, line: u32) -> Result<Vec<Stmt>, String> {
        self.n_stmts += dst.n;
        if self.n_stmts > MAX_STMTS {
            return err(line, "programme trop gros une fois les structures recopiées");
        }
        if self.vars[dst.at..dst.at + dst.n].iter().any(|v| is_fb(v.kind)) {
            return err(line, "cette structure contient une temporisation, un front ou un compteur : elle ne se copie pas d'un bloc, copiez ses champs un par un");
        }
        Ok((0..dst.n).map(|k| Stmt::Assign(dst.at + k, Expr::Var(src.at + k))).collect())
    }
    fn enter(&mut self) -> Result<(), String> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return err(self.line(), "trop de niveaux imbriqués");
        }
        Ok(())
    }
    /// Une opération de plus par-dessus le dernier morceau lu (et celui de gauche, de hauteur `left`).
    /// Refuse une formule trop longue : voir MAX_FORMULA.
    fn grow(&mut self, left: usize, line: u32) -> Result<(), String> {
        self.h = self.h.max(left) + 1;
        if self.h > MAX_FORMULA {
            return err(line, &format!("formule trop longue : plus de {} opérations à la suite. Coupez-la en plusieurs instructions, avec une variable intermédiaire", MAX_FORMULA));
        }
        Ok(())
    }

    /// Lit des déclarations « a, b : TYPE; » jusqu'à END_VAR (compris). Le type est rendu tel qu'écrit, avec l'adresse
    /// absolue éventuelle (« nom AT %M2.1 : BOOL; ») et la valeur de départ (« nom : INT := 5; »).
    fn decl_list(&mut self) -> Result<Vec<Decl>, String> {
        let mut out = Vec::new();
        while !self.is_kw("END_VAR") {
            let names = self.decl_names("END_VAR")?;
            let mut at = None;
            if self.eat_kw("AT") {
                let al = self.line();
                match self.next() {
                    Tok::Addr(a) if names.len() == 1 => at = Some(a),
                    Tok::Addr(_) => return err(al, "une adresse par variable : déclarez-les une par une"),
                    _ => return err(al, "adresse attendue après AT, exemple : marche AT %M2.1 : BOOL;"),
                }
            }
            self.expect(Tok::Colon, ":")?;
            let tl = self.line();
            let ty = match self.next() {
                Tok::Id(t) if t == "STRUCT" => return err(tl, "une structure se déclare dans un bloc de données (DATA_BLOCK) ou dans un type (TYPE ... STRUCT), puis son nom sert de type ici"),
                Tok::Id(t) => t,
                _ => return err(tl, "type attendu : BOOL, INT, TON, TOF, TP, R_TRIG, F_TRIG, CTU, CTD, ou le nom d'un FB ou d'un type de données"),
            };
            let init = self.decl_init()?;
            self.expect(Tok::Semi, ";")?;
            for (n, line) in names {
                out.push(Decl { n, t: ty.clone(), line, at: at.clone(), init });
            }
        }
        self.next();
        if *self.peek() == Tok::Semi {
            self.next();
        }
        Ok(out)
    }
    /// Les noms d'une déclaration : « a, b, c ».
    fn decl_names(&mut self, end: &str) -> Result<Vec<(String, u32)>, String> {
        let mut names: Vec<(String, u32)> = Vec::new();
        loop {
            let line = self.line();
            match self.next() {
                Tok::Id(n) => {
                    if KEYWORDS.contains(&n.as_str()) {
                        return err(line, &format!("« {} » est un mot réservé", n));
                    }
                    if matches!(n.as_str(), "END_STRUCT" | "END_TYPE" | "END_DATA_BLOCK") {
                        return err(line, &format!("« {} » attendu avant « {} »", end, n));
                    }
                    names.push((n, line));
                }
                Tok::Eof => return err(line, &format!("« {} » attendu", end)),
                _ => return err(line, "nom de variable attendu"),
            }
            if *self.peek() == Tok::Comma {
                self.next();
            } else {
                return Ok(names);
            }
        }
    }
    /// Valeur de départ facultative : « := 50 », « := -3 », « := TRUE », « := T#2s ».
    fn decl_init(&mut self) -> Result<Option<Lit>, String> {
        if *self.peek() != Tok::Assign {
            return Ok(None);
        }
        self.next();
        self.literal().map(Some)
    }
    fn literal(&mut self) -> Result<Lit, String> {
        let l = self.line();
        match self.next() {
            Tok::Num(n) => Ok(Lit::I(n)),
            Tok::Minus => match self.next() {
                Tok::Num(n) => Ok(Lit::I(-n)),
                _ => err(l, "nombre attendu après le signe moins"),
            },
            Tok::Id(w) if w == "TRUE" => Ok(Lit::B(true)),
            Tok::Id(w) if w == "FALSE" => Ok(Lit::B(false)),
            _ => err(l, "valeur de départ attendue : un nombre, TRUE, FALSE ou une durée comme T#2s"),
        }
    }
    /// La valeur de départ convient-elle à ce type ?
    fn lit_for(&self, d: DTy, v: Lit, name: &str, line: u32) -> Result<(), String> {
        let what = match (d, v) {
            (DTy::K(Kind::MemBool), Lit::B(_)) | (DTy::K(Kind::MemDint), Lit::I(_)) => return Ok(()),
            (DTy::K(Kind::MemBool), Lit::I(0 | 1)) => return Ok(()),
            (DTy::K(Kind::MemInt), Lit::I(n)) if (-32768..=32767).contains(&n) => return Ok(()),
            (DTy::K(Kind::MemBool), _) => "TRUE ou FALSE",
            (DTy::K(Kind::MemInt), _) => "un nombre de -32768 à 32767 (pour plus grand, prenez un DINT)",
            (DTy::K(Kind::MemDint), _) => "un nombre ou une durée",
            _ => return err(line, &format!("« {} » ne prend pas de valeur de départ : seuls un BOOL, un INT, un DINT ou une durée en ont une", name)),
        };
        err(line, &format!("la valeur de départ de « {} » doit être {}", name, what))
    }

    /// Vrai si le mot-clé `kw` ouvre une définition : il est suivi d'un nom. « TYPE » et « DATA_BLOCK » ne sont pas des
    /// mots réservés, pour que les anciens programmes qui ont une variable TYPE se relisent.
    fn is_def(&self, kw: &str) -> bool {
        self.is_kw(kw) && matches!(self.toks.get(self.pos + 1).map(|t| &t.0), Some(Tok::Id(n)) if !KEYWORDS.contains(&n.as_str()))
    }
    /// En-tête facultatif d'une source TIA : VERSION : 0.1, NON_RETAIN.
    fn skip_tia_head(&mut self) -> Result<(), String> {
        loop {
            if self.is_kw("VERSION") && matches!(self.toks.get(self.pos + 1).map(|t| &t.0), Some(Tok::Colon)) {
                self.next();
                self.next();
                while matches!(self.peek(), Tok::Num(_) | Tok::Dot) {
                    self.next();
                }
            } else if self.is_kw("NON_RETAIN") || self.is_kw("RETAIN") {
                self.next();
            } else {
                return Ok(());
            }
        }
    }
    /// Champs d'une structure jusqu'à `end` (compris).
    fn fields(&mut self, end: &str, depth: usize) -> Result<Vec<Field>, String> {
        let l0 = self.line();
        if depth > MAX_CALLS {
            return err(l0, "structures imbriquées trop profondément");
        }
        let mut out: Vec<Field> = Vec::new();
        while !self.is_kw(end) {
            let names = self.decl_names(end)?;
            self.expect(Tok::Colon, ":")?;
            let tl = self.line();
            let (ty, init) = match self.next() {
                Tok::Id(t) if t == "STRUCT" => (FieldTy::Struct(self.fields("END_STRUCT", depth + 1)?), None),
                Tok::Id(t) => {
                    let init = self.decl_init()?;
                    self.expect(Tok::Semi, ";")?;
                    (FieldTy::Name(t), init)
                }
                _ => return err(tl, "type attendu : BOOL, INT, DINT, TIME, STRUCT ou le nom d'un type de données"),
            };
            for (name, line) in names {
                if out.iter().any(|f| f.name == name) {
                    return err(line, &format!("le champ « {} » est déjà déclaré dans cette structure", name));
                }
                out.push(Field { name, ty: ty.clone(), init, line });
            }
        }
        self.next();
        if *self.peek() == Tok::Semi {
            self.next();
        }
        if out.is_empty() {
            return err(l0, "structure vide : déclarez au moins un champ");
        }
        Ok(out)
    }
    /// « TYPE nom STRUCT ... END_STRUCT; END_TYPE ». `self.pos` est sur TYPE.
    fn type_def(&mut self) -> Result<(String, Vec<Field>, u32), String> {
        self.next();
        let line = self.line();
        let name = match self.next() {
            Tok::Id(n) => n,
            _ => return err(line, "nom du type attendu"),
        };
        if *self.peek() == Tok::Colon {
            self.next();
        }
        self.skip_tia_head()?;
        self.expect_kw("STRUCT")?;
        let f = self.fields("END_STRUCT", 1)?;
        self.expect_kw("END_TYPE")?;
        if *self.peek() == Tok::Semi {
            self.next();
        }
        Ok((name, f, line))
    }
    /// « DATA_BLOCK nom VAR ... END_VAR BEGIN ... END_DATA_BLOCK » (STRUCT accepté à la place de VAR, comme dans les
    /// anciennes sources), ou « DATA_BLOCK nom TYPE_OU_FB ». `self.pos` est sur DATA_BLOCK.
    fn db_def(&mut self) -> Result<DbDef, String> {
        self.next();
        let line = self.line();
        let name = match self.next() {
            Tok::Id(n) => n,
            _ => return err(line, "nom du bloc de données attendu"),
        };
        self.skip_tia_head()?;
        let mut of = None;
        let mut fields = Vec::new();
        if self.eat_kw("VAR") {
            fields = self.fields("END_VAR", 1)?;
        } else if self.eat_kw("STRUCT") {
            fields = self.fields("END_STRUCT", 1)?;
        } else {
            let l = self.line();
            match self.next() {
                Tok::Id(t) if !KEYWORDS.contains(&t.as_str()) && t != "END_DATA_BLOCK" => of = Some(t),
                _ => return err(l, &format!("« VAR » attendu : les données du bloc « {} » se déclarent entre VAR et END_VAR", name)),
            }
            if *self.peek() == Tok::Semi {
                self.next();
            }
        }
        let mut sets = Vec::new();
        if self.eat_kw("BEGIN") {
            while !self.is_kw("END_DATA_BLOCK") {
                let l = self.line();
                let mut path = match self.next() {
                    Tok::Id(n) => n,
                    Tok::Semi => continue,
                    Tok::Eof => return err(line, &format!("« END_DATA_BLOCK » manquant pour le bloc de données « {} »", name)),
                    _ => return err(l, "après BEGIN, un bloc de données ne contient que des valeurs de départ : CHAMP := valeur;"),
                };
                while *self.peek() == Tok::Dot {
                    self.next();
                    match self.next() {
                        Tok::Id(n) => path = format!("{}.{}", path, n),
                        _ => return err(l, "nom de champ attendu après le point"),
                    }
                }
                if *self.peek() != Tok::Assign {
                    return err(l, "après BEGIN, un bloc de données ne contient que des valeurs de départ : CHAMP := valeur;");
                }
                self.next();
                let v = self.literal()?;
                self.expect(Tok::Semi, ";")?;
                sets.push((path, v, l));
            }
        }
        if !self.eat_kw("END_DATA_BLOCK") {
            return err(line, &format!("« END_DATA_BLOCK » manquant pour le bloc de données « {} »", name));
        }
        if *self.peek() == Tok::Semi {
            self.next();
        }
        Ok(DbDef { name, of, fields, sets, line })
    }
    /// Vérifie les champs d'une structure ; une structure écrite sur place devient un type sans nom.
    fn st_fields(&mut self, raw: &[Field]) -> Result<Vec<(String, DTy, Option<Lit>)>, String> {
        let mut out = Vec::new();
        for f in raw {
            let d = match &f.ty {
                FieldTy::Struct(inner) => {
                    let fields = self.st_fields(inner)?;
                    self.sts.push(StDef { name: String::new(), fields });
                    DTy::St(self.sts.len() - 1)
                }
                FieldTy::Name(t) => self.decl_ty(t, f.line, None)?,
            };
            if let DTy::Fb(b) = d {
                return err(f.line, &format!("« {} » est une instance du FB « {} » : elle se déclare dans la table des variables, ou avec son propre bloc de données (DATA_BLOCK {} {})", f.name, self.blocks[b].name, f.name, self.blocks[b].name));
            }
            if let Some(v) = f.init {
                self.lit_for(d, v, &f.name, f.line)?;
            }
            out.push((f.name.clone(), d, f.init));
        }
        Ok(out)
    }
    /// Nombre de variables d'un type structuré. Refuse un type qui se contient lui-même, ou trop gros.
    fn st_size(&self, st: usize, depth: usize, line: u32, total: &mut usize) -> Result<(), String> {
        if depth > MAX_CALLS {
            return err(line, "structures imbriquées trop profondément (un type se contient-il lui-même ?)");
        }
        for (_, d, _) in &self.sts[st].fields {
            match d {
                DTy::St(s) => self.st_size(*s, depth + 1, line, total)?,
                _ => *total += 1,
            }
            if *total > MAX_VARS {
                return err(line, "structure trop grosse");
            }
        }
        Ok(())
    }
    /// Crée les variables d'une structure : « préfixe.champ », à la suite, avec leurs valeurs de départ.
    fn alloc_struct(&mut self, prefix: &str, st: usize, depth: usize, line: u32) -> Result<StInst, String> {
        if depth > MAX_CALLS {
            return err(line, "structures imbriquées trop profondément (un type se contient-il lui-même ?)");
        }
        let at = self.vars.len();
        for (n, d, init) in self.sts[st].fields.clone() {
            let full = format!("{}.{}", prefix, n);
            if full.len() > crate::MAX_NAME {
                return err(line, &format!("« {} » : nom complet trop long ({} caractères au plus)", full, crate::MAX_NAME));
            }
            match d {
                DTy::St(s) => {
                    self.alloc_struct(&full, s, depth + 1, line)?;
                }
                DTy::K(k) => {
                    let i = self.add_var(full, k, line)?;
                    if let Some(v) = init {
                        self.inits.push((i, v));
                    }
                }
                DTy::Fb(_) => return err(line, "une structure ne contient pas d'instance de FB"),
            }
        }
        let inst = StInst { st, at, n: self.vars.len() - at };
        self.structs.insert(prefix.to_string(), inst);
        Ok(inst)
    }

    /// Type écrit → type connu, avec les règles de la section (temporisations seulement en statique ou global).
    fn decl_ty(&self, ty: &str, line: u32, sec: Option<Sec>) -> Result<DTy, String> {
        let k = match ty {
            "BOOL" => Some(Kind::MemBool),
            "INT" => Some(Kind::MemInt),
            "DINT" | "TIME" => Some(Kind::MemDint),
            "TON" => Some(Kind::Ton),
            "TOF" => Some(Kind::Tof),
            "TP" => Some(Kind::Tp),
            "R_TRIG" => Some(Kind::Rtrig),
            "F_TRIG" => Some(Kind::Ftrig),
            "CTU" => Some(Kind::Ctu),
            "CTD" => Some(Kind::Ctd),
            _ => None,
        };
        let d = match k {
            Some(k) => DTy::K(k),
            None => match self.block_named(ty) {
                Some(b) if self.blocks[b].kind == BKind::Fb => DTy::Fb(b),
                Some(_) => return err(line, &format!("« {} » n'est pas un FB : seul un FB peut servir de type (instance)", ty)),
                None => match self.sts.iter().position(|x| x.name == ty && !ty.is_empty()) {
                    Some(k) => DTy::St(k),
                    None => return err(line, &format!("type inconnu « {} » : utilisez BOOL, INT, DINT, TIME, TON, TOF, TP, R_TRIG, F_TRIG, CTU, CTD ou le nom d'un FB ou d'un type de données", ty)),
                },
            },
        };
        let simple = matches!(d, DTy::K(Kind::MemBool) | DTy::K(Kind::MemInt) | DTy::K(Kind::MemDint) | DTy::St(_));
        if let Some(sec) = sec {
            if sec != Sec::Stat && !simple {
                let what = match sec {
                    Sec::In => "une entrée",
                    Sec::Out => "une sortie",
                    Sec::InOut => "un paramètre IN_OUT",
                    _ => "une variable temporaire",
                };
                return err(line, &format!("{} ne peut être que BOOL, INT, DINT ou TIME (ou un type de données) : déclarez les temporisations, compteurs et instances en statique (VAR) d'un FB", what));
            }
        }
        Ok(d)
    }

    /// Crée les variables d'une instance de FB : « préfixe.membre » (entrées, sorties, statiques).
    fn alloc_inst(&mut self, prefix: &str, fb: usize, depth: usize, line: u32) -> Result<(), String> {
        if depth > MAX_CALLS {
            return err(line, "instances imbriquées trop profondément (un FB se contient-il lui-même ?)");
        }
        self.insts.insert(prefix.to_string(), fb);
        let secs = self.blocks[fb].secs.clone();
        for (sec, n, ty) in secs {
            if sec == Sec::Temp || sec == Sec::InOut {
                continue;
            }
            let full = format!("{}.{}", prefix, n);
            match ty {
                DTy::K(k) => {
                    let i = self.add_var(full, k, line)?;
                    let v = self.blocks[fb].inits.iter().find(|x| x.0 == n).map(|x| x.1);
                    if let Some(v) = v {
                        self.inits.push((i, v));
                    }
                }
                DTy::Fb(f) => self.alloc_inst(&full, f, depth + 1, line)?,
                DTy::St(s) => {
                    self.alloc_struct(&full, s, 0, line)?;
                }
            }
        }
        Ok(())
    }

    /// Lit l'en-tête d'un bloc (nom, interface) et saute son corps. `self.pos` est sur le mot FUNCTION...
    fn block_header(&mut self) -> Result<BlockDef, String> {
        let start = self.pos;
        let line = self.line();
        let (kind, end_kw) = match self.next() {
            Tok::Id(k) if k == "FUNCTION" => (BKind::Fc, "END_FUNCTION"),
            Tok::Id(k) if k == "FUNCTION_BLOCK" => (BKind::Fb, "END_FUNCTION_BLOCK"),
            _ => (BKind::Ob, "END_ORGANIZATION_BLOCK"),
        };
        let nl = self.line();
        let name = match self.next() {
            Tok::Id(n) if !KEYWORDS.contains(&n.as_str()) => n,
            _ => return err(nl, "nom du bloc attendu, exemple : FUNCTION \"Convoyeur\" : Void"),
        };
        if kind == BKind::Fc && *self.peek() == Tok::Colon {
            self.next();
            if !self.eat_kw("VOID") {
                return err(nl, "une FUNCTION ne renvoie pas de valeur ici : écrivez « : Void » (ou rien), et utilisez des sorties");
            }
        }
        let mut raw = Vec::new();
        loop {
            let sl = self.line();
            let sec = match self.peek() {
                Tok::Id(k) if k == "VAR_INPUT" => Sec::In,
                Tok::Id(k) if k == "VAR_OUTPUT" => Sec::Out,
                Tok::Id(k) if k == "VAR_IN_OUT" => Sec::InOut,
                Tok::Id(k) if k == "VAR_TEMP" => Sec::Temp,
                Tok::Id(k) if k == "VAR" => Sec::Stat,
                Tok::Id(k) if k == "BEGIN" => break,
                _ => return err(sl, &format!("« BEGIN » attendu avant les instructions du bloc « {} »", name)),
            };
            let ok = match kind {
                BKind::Fb => true,
                BKind::Fc => sec != Sec::Stat,
                BKind::Ob => sec == Sec::Temp,
            };
            if !ok {
                return err(sl, if kind == BKind::Fc {
                    "une FUNCTION (FC) n'a pas de mémoire : utilisez VAR_TEMP, ou un FUNCTION_BLOCK pour garder des valeurs"
                } else {
                    "un OB n'a que des variables temporaires (VAR_TEMP)"
                });
            }
            self.next();
            for d in self.decl_list()? {
                if d.at.is_some() {
                    return err(d.line, "les adresses (%M...) se donnent dans la table des variables API, pas dans l'interface d'un bloc");
                }
                if raw.iter().any(|r: &(Sec, String, String, u32, Option<Lit>)| r.1 == d.n) {
                    return err(d.line, &format!("« {} » est déjà déclaré dans ce bloc", d.n));
                }
                if d.init.is_some() && (kind != BKind::Fb || matches!(sec, Sec::InOut | Sec::Temp)) {
                    return err(d.line, &format!("« {} » ne prend pas de valeur de départ : seules les entrées, sorties et variables statiques d'un FB en ont une", d.n));
                }
                raw.push((sec, d.n, d.t, d.line, d.init));
            }
        }
        self.next(); // BEGIN
        let body = self.pos;
        // Saute le corps jusqu'au END_... du bloc
        loop {
            match self.peek().clone() {
                Tok::Eof => return err(line, &format!("« {} » manquant pour le bloc « {} »", end_kw, name)),
                Tok::Id(k) if k == end_kw => break,
                Tok::Id(k) if matches!(k.as_str(), "FUNCTION" | "FUNCTION_BLOCK" | "ORGANIZATION_BLOCK" | "END_FUNCTION" | "END_FUNCTION_BLOCK" | "END_ORGANIZATION_BLOCK") => {
                    return err(self.line(), &format!("« {} » manquant avant « {} » (bloc « {} »)", end_kw, k, name))
                }
                _ => {
                    self.next();
                }
            }
        }
        self.next();
        if *self.peek() == Tok::Semi {
            self.next();
        }
        Ok(BlockDef { name, kind, raw, secs: Vec::new(), inits: Vec::new(), body, start, end: self.pos, end_kw })
    }

    /// Déplie l'appel d'un FC (inst = None) ou d'un FB (inst = préfixe de l'instance). `self.pos` est après « ( ».
    fn user_call(&mut self, b: usize, inst: Option<String>, line: u32) -> Result<Stmt, String> {
        let def = self.blocks[b].clone();
        if self.calls.contains(&b) {
            return err(line, &format!("« {} » s'appelle lui-même (directement ou par un autre bloc) : c'est interdit", def.name));
        }
        if self.calls.len() >= MAX_CALLS {
            return err(line, "trop d'appels de blocs imbriqués");
        }
        self.ncall[b] += 1;
        let site = format!("{}#{}", def.name, self.ncall[b]);
        let mut scope: HashMap<String, Tgt> = HashMap::new();
        let mut temps: Vec<usize> = Vec::new();
        for (sec, n, ty) in &def.secs {
            match (sec, &inst) {
                (Sec::InOut, _) => {}
                (Sec::Temp, _) | (_, None) => match ty {
                    DTy::K(k) => {
                        let i = self.add_var(format!("{}.{}", site, n), *k, line)?;
                        scope.insert(n.clone(), Tgt::V(i));
                        if *sec == Sec::Temp {
                            temps.push(i);
                        }
                    }
                    DTy::St(s) => {
                        let full = format!("{}.{}", site, n);
                        let x = self.alloc_struct(&full, *s, 0, line)?;
                        scope.insert(n.clone(), Tgt::S(full));
                        if *sec == Sec::Temp {
                            temps.extend(x.at..x.at + x.n);
                        }
                    }
                    DTy::Fb(_) => {}
                },
                (_, Some(pre)) => {
                    let full = format!("{}.{}", pre, n);
                    if self.insts.contains_key(&full) {
                        scope.insert(n.clone(), Tgt::I(full));
                    } else if self.structs.contains_key(&full) {
                        scope.insert(n.clone(), Tgt::S(full));
                    } else {
                        let i = self.find(&full).ok_or_else(|| format!("Ligne {} : instance incomplète", line))?;
                        scope.insert(n.clone(), Tgt::V(i));
                    }
                }
            }
        }
        let spec = |n: &str| def.secs.iter().find(|x| x.1 == n).map(|x| (x.0, x.2));
        let ty_of = |d: DTy| if matches!(d, DTy::K(Kind::MemInt) | DTy::K(Kind::MemDint)) { Ty::Int } else { Ty::Bool };
        let mut pre = Vec::new();
        let mut post = Vec::new();
        let mut given: Vec<String> = Vec::new();
        let list = def.secs.iter().filter(|x| matches!(x.0, Sec::In | Sec::Out | Sec::InOut)).map(|x| x.1.clone()).collect::<Vec<_>>().join(", ");
        if *self.peek() != Tok::RP {
            loop {
                let pl = self.line();
                let pname = match self.next() {
                    Tok::Id(n) => n,
                    _ => return err(pl, &format!("nom de paramètre attendu ({})", if list.is_empty() { "ce bloc n'en a pas".to_string() } else { list.clone() })),
                };
                if given.contains(&pname) {
                    return err(pl, &format!("{} est donné deux fois", pname));
                }
                let (sec, dty) = match spec(&pname) {
                    Some((s2, d)) if matches!(s2, Sec::In | Sec::Out | Sec::InOut) => (s2, d),
                    _ => return err(pl, &format!("« {} » n'a pas de paramètre « {} » ({})", def.name, pname, if list.is_empty() { "aucun paramètre".to_string() } else { list.clone() })),
                };
                let want = ty_of(dty);
                let tyname = if want == Ty::Bool { "une valeur vraie/fausse (BOOL)" } else { "un nombre (INT)" };
                match self.next() {
                    Tok::Assign if sec == Sec::Out => return err(pl, &format!("« {} » est une sortie : écrivez {} => variable", pname, pname)),
                    Tok::Out if sec != Sec::Out => return err(pl, &format!("« {} » est une entrée : écrivez {} := valeur", pname, pname)),
                    Tok::Assign | Tok::Out => {}
                    _ => return err(pl, &format!("« := » ou « => » attendu après « {} »", pname)),
                }
                // Paramètre structuré : IN et OUT sont recopiés champ par champ, IN_OUT travaille sur l'original
                if let DTy::St(st) = dty {
                    let actual = self.struct_ref(st, pl)?;
                    let own = match scope.get(&pname) {
                        Some(Tgt::S(p)) => self.structs.get(p).copied(),
                        _ => None,
                    };
                    match (sec, own) {
                        (Sec::In, Some(o)) => pre.extend(self.copy_struct(o, actual, pl)?),
                        (Sec::Out, Some(o)) => post.extend(self.copy_struct(actual, o, pl)?),
                        (Sec::InOut, _) => {
                            let p = self.prefix_of(actual);
                            scope.insert(pname.clone(), Tgt::S(p));
                        }
                        _ => return err(pl, "paramètre invalide"),
                    }
                    given.push(pname);
                    if *self.peek() == Tok::Comma {
                        self.next();
                        continue;
                    }
                    break;
                }
                let (e, t) = self.expr()?;
                if t != want {
                    return err(pl, &format!("{} attend {}", pname, tyname));
                }
                match sec {
                    Sec::In => {
                        let tgt = match scope.get(&pname) {
                            Some(Tgt::V(i)) => *i,
                            _ => return err(pl, "paramètre invalide"),
                        };
                        pre.push(Stmt::Assign(tgt, e));
                    }
                    _ => {
                        let actual = match e {
                            Expr::Var(i) => i,
                            _ => return err(pl, &format!("{} doit être relié à une variable, pas à un calcul", pname)),
                        };
                        if sec == Sec::Out {
                            if matches!(self.vars[actual].kind, Kind::Input | Kind::InputInt) {
                                return err(pl, &format!("« {} » est une entrée de la scène : on ne peut pas y écrire", self.vars[actual].name));
                            }
                            let from = match scope.get(&pname) {
                                Some(Tgt::V(i)) => *i,
                                _ => return err(pl, "paramètre invalide"),
                            };
                            post.push(Stmt::Assign(actual, Expr::Var(from)));
                        } else {
                            scope.insert(pname.clone(), Tgt::V(actual));
                        }
                    }
                }
                given.push(pname);
                if *self.peek() == Tok::Comma {
                    self.next();
                } else {
                    break;
                }
            }
        }
        self.expect(Tok::RP, ")")?;
        self.expect(Tok::Semi, ";")?;
        for (sec, n, _) in &def.secs {
            let need = match sec {
                Sec::InOut => true,
                Sec::In => inst.is_none(),
                _ => false,
            };
            if need && !given.contains(n) {
                return err(line, &format!("il manque le paramètre {} dans l'appel de « {} »", n, def.name));
            }
        }
        self.scopes.push(scope);
        self.calls.push(b);
        let save = self.pos;
        self.pos = def.body;
        let body = self.block(&[def.end_kw]);
        self.pos = save;
        self.calls.pop();
        self.scopes.pop();
        let mut all = Vec::new();
        if !temps.is_empty() {
            all.push(Stmt::Clear(temps));
        }
        all.extend(pre);
        all.extend(body?);
        all.extend(post);
        Ok(Stmt::Seq(all))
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
        if self.is_kw("VAR") || self.is_kw("VAR_TEMP") || self.is_kw("VAR_INPUT") || self.is_kw("VAR_OUTPUT") {
            return err(line, if self.scopes.is_empty() { "les déclarations VAR se placent avant les instructions" } else { "les déclarations d'un bloc se placent avant BEGIN" });
        }
        if self.is_def("TYPE") || self.is_def("DATA_BLOCK") {
            return err(line, "un type ou un bloc de données se déclare en dehors des blocs de programme (il manque peut-être un END_...)");
        }
        if self.is_kw("FUNCTION") || self.is_kw("FUNCTION_BLOCK") || self.is_kw("ORGANIZATION_BLOCK") {
            return err(line, "un bloc ne peut pas être défini à l'intérieur d'un autre (il manque peut-être un END_...)");
        }
        if self.n_stmts > MAX_STMTS {
            return err(line, "programme trop gros une fois les appels de blocs dépliés");
        }
        let first = self.next();
        if let Tok::Addr(a) = &first {
            let idx = self.addr_of(a, line)?;
            let name = self.vars[idx].name.clone();
            return self.assign_to(idx, &name, line);
        }
        let name0 = match first {
            Tok::Id(n) => n,
            _ => return err(line, "instruction attendue (affectation, IF ou appel de bloc)"),
        };
        let (idx, name) = match self.resolve(&name0, line)? {
            Some(Res::V(i, shown)) => (i, shown),
            Some(Res::I(pre, f)) => {
                if *self.peek() != Tok::LP {
                    return err(line, &format!("« {} » est une instance de « {} » : appelez-la avec des parenthèses, exemple : {}(...);", name0, self.blocks[f].name, name0));
                }
                self.next();
                return self.user_call(f, Some(pre), line);
            }
            Some(Res::Fc(b)) => {
                if *self.peek() != Tok::LP {
                    return err(line, &format!("« {} » est une FUNCTION : appelez-la avec des parenthèses, exemple : {}(...);", name0, name0));
                }
                self.next();
                return self.user_call(b, None, line);
            }
            Some(Res::S(pre)) => {
                if *self.peek() != Tok::Assign {
                    return err(line, &format!("« {} » est une structure : écrivez dans un de ses champs, exemple : {}.CHAMP := ... ({})", name0, name0, self.fields_of(&pre)));
                }
                self.next();
                let dst = self.structs[&pre];
                let src = self.struct_ref(dst.st, line)?;
                self.expect(Tok::Semi, ";")?;
                return Ok(Stmt::Seq(self.copy_struct(dst, src, line)?));
            }
            None => {
                return err(
                    line,
                    &match name0.as_str() {
                        "FOR" | "WHILE" | "REPEAT" => format!(
                            "« {} » : ce langage n'a pas de boucle (FOR, WHILE, REPEAT), pour qu'un cycle se termine toujours. Faites la répétition sur plusieurs cycles, avec un compteur",
                            name0
                        ),
                        "CASE" => "« CASE » n'existe pas dans ce langage : écrivez IF ... ELSIF ... ELSE ... END_IF".to_string(),
                        "EXIT" | "CONTINUE" | "RETURN" | "GOTO" => format!("« {} » n'existe pas dans ce langage", name0),
                        _ => format!("« {} » est inconnu : déclarez-le (table des variables API ou interface du bloc)", name0),
                    },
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
                    k if is_fb(k) => {
                        return err(line, &format!("« {} » est un bloc : appelez-le avec des parenthèses", name))
                    }
                    Kind::Output | Kind::MemBool => Ty::Bool,
                    Kind::MemInt | Kind::MemDint | Kind::OutputInt => Ty::Int,
                    _ => return err(line, &format!("« {} » est un bloc : appelez-le avec des parenthèses", name)),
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
                // Paramètres de chaque bloc : (nom, BOOL ?, obligatoire ?)
                let spec: &[(&str, bool, bool)] = match kind {
                    Kind::Ton | Kind::Tof | Kind::Tp => &[("IN", true, true), ("PT", false, true)],
                    Kind::Rtrig | Kind::Ftrig => &[("CLK", true, true)],
                    Kind::Ctu => &[("CU", true, true), ("R", true, false), ("PV", false, true)],
                    Kind::Ctd => &[("CD", true, true), ("LD", true, false), ("PV", false, true)],
                    _ => return err(line, &format!("« {} » n'est pas un bloc", name)),
                };
                let bname = match kind {
                    Kind::Ton => "TON",
                    Kind::Tof => "TOF",
                    Kind::Tp => "TP",
                    Kind::Rtrig => "R_TRIG",
                    Kind::Ftrig => "F_TRIG",
                    Kind::Ctu => "CTU",
                    _ => "CTD",
                };
                let list = spec.iter().map(|p| p.0).collect::<Vec<_>>().join(", ");
                let mut got: Vec<Option<Expr>> = spec.iter().map(|_| None).collect();
                if *self.peek() != Tok::RP {
                    loop {
                        let pl = self.line();
                        let pname = match self.next() {
                            Tok::Id(n) => n,
                            _ => return err(pl, &format!("nom de paramètre attendu ({})", list)),
                        };
                        self.expect(Tok::Assign, ":=")?;
                        let (e, t) = self.expr()?;
                        match spec.iter().position(|p| p.0 == pname) {
                            Some(k) if got[k].is_some() => return err(pl, &format!("{} est donné deux fois", pname)),
                            Some(k) if (t == Ty::Bool) != spec[k].1 => {
                                return err(
                                    pl,
                                    &if spec[k].1 {
                                        format!("{} attend une valeur vraie/fausse", pname)
                                    } else if pname == "PT" {
                                        "PT attend une durée, exemple : T#500ms".to_string()
                                    } else {
                                        format!("{} attend un nombre", pname)
                                    },
                                )
                            }
                            Some(k) => got[k] = Some(e),
                            None => return err(pl, &format!("un {} accepte {}", bname, list)),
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
                for (k, p) in spec.iter().enumerate() {
                    if p.2 && got[k].is_none() {
                        let ex = match kind {
                            Kind::Ton | Kind::Tof | Kind::Tp => "t(IN := ..., PT := T#1s);",
                            Kind::Rtrig | Kind::Ftrig => "f(CLK := ...);",
                            Kind::Ctu => "c(CU := ..., R := ..., PV := 5);",
                            _ => "c(CD := ..., LD := ..., PV := 5);",
                        };
                        return err(line, &format!("un {} a besoin de {} : {}", bname, spec.iter().filter(|p| p.2).map(|p| p.0).collect::<Vec<_>>().join(" et "), ex));
                    }
                }
                let mut it = got.into_iter();
                let mut take = || it.next().flatten();
                Ok(match kind {
                    Kind::Ton => {
                        let (inp, pt) = (take().unwrap(), take().unwrap());
                        Stmt::Ton { idx, inp, pt }
                    }
                    Kind::Tof => {
                        let (inp, pt) = (take().unwrap(), take().unwrap());
                        Stmt::Tof { idx, inp, pt }
                    }
                    Kind::Tp => {
                        let (inp, pt) = (take().unwrap(), take().unwrap());
                        Stmt::Tp { idx, inp, pt }
                    }
                    Kind::Rtrig => Stmt::Rtrig { idx, clk: take().unwrap() },
                    Kind::Ftrig => Stmt::Ftrig { idx, clk: take().unwrap() },
                    Kind::Ctu => {
                        let (cu, r, pv) = (take().unwrap(), take(), take().unwrap());
                        Stmt::Ctu { idx, cu, r, pv }
                    }
                    _ => {
                        let (cd, ld, pv) = (take().unwrap(), take(), take().unwrap());
                        Stmt::Ctd { idx, cd, ld, pv }
                    }
                })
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
            let hl = self.h;
            let line = self.line();
            self.next();
            let r = self.xor()?;
            self.grow(hl, line)?;
            l = self.logic(Op::Or, "OR", l, r, line)?;
        }
        Ok(l)
    }
    fn xor(&mut self) -> Result<(Expr, Ty), String> {
        let mut l = self.and()?;
        while self.is_kw("XOR") {
            let hl = self.h;
            let line = self.line();
            self.next();
            let r = self.and()?;
            self.grow(hl, line)?;
            l = self.logic(Op::Xor, "XOR", l, r, line)?;
        }
        Ok(l)
    }
    fn and(&mut self) -> Result<(Expr, Ty), String> {
        let mut l = self.cmp()?;
        while self.is_kw("AND") || *self.peek() == Tok::Amp {
            let hl = self.h;
            let line = self.line();
            self.next();
            let r = self.cmp()?;
            self.grow(hl, line)?;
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
        let hl = self.h;
        let line = self.line();
        self.next();
        let r = self.add()?;
        self.grow(hl, line)?;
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
            let hl = self.h;
            let line = self.line();
            self.next();
            let r = self.mul()?;
            self.grow(hl, line)?;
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
            let hl = self.h;
            let line = self.line();
            self.next();
            let r = self.unary()?;
            self.grow(hl, line)?;
            l = self.arith(op, l, r, line)?;
        }
    }
    fn unary(&mut self) -> Result<(Expr, Ty), String> {
        let line = self.line();
        if self.eat_kw("NOT") {
            self.enter()?;
            let (e, t) = self.unary()?;
            self.depth -= 1;
            self.grow(0, line)?;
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
            self.grow(0, line)?;
            if t != Ty::Int {
                return err(line, "le signe moins s'utilise avec un nombre");
            }
            return Ok((Expr::Neg(Box::new(e), line), Ty::Int));
        }
        self.primary()
    }
    /// Variable à une adresse absolue
    fn addr_of(&self, a: &str, line: u32) -> Result<usize, String> {
        match self.addr.get(a) {
            Some(&i) => Ok(i),
            None => err(line, &format!("aucune variable à l'adresse {} : donnez-la à une variable dans la table des variables API", a)),
        }
    }
    /// « adresse := valeur; » (une adresse ne désigne qu'une variable simple)
    fn assign_to(&mut self, idx: usize, name: &str, line: u32) -> Result<Stmt, String> {
        self.expect(Tok::Assign, ":=")?;
        let kind = self.vars[idx].kind;
        if matches!(kind, Kind::Input | Kind::InputInt) {
            return err(line, &format!("« {} » est une entrée de la scène : on ne peut pas y écrire", name));
        }
        let (e, t) = self.expr()?;
        let want = if matches!(kind, Kind::MemInt | Kind::MemDint | Kind::OutputInt) { Ty::Int } else { Ty::Bool };
        if t != want {
            return err(line, &format!("« {} » attend {}", name, if want == Ty::Bool { "une valeur vraie/fausse (BOOL)" } else { "un nombre (INT)" }));
        }
        self.expect(Tok::Semi, ";")?;
        self.n_stmts += 1;
        Ok(Stmt::Assign(idx, e))
    }
    fn primary(&mut self) -> Result<(Expr, Ty), String> {
        let line = self.line();
        self.h = 0; // une valeur seule ; une parenthèse redonne la hauteur de ce qu'elle contient
        match self.next() {
            Tok::Num(n) => Ok((Expr::I(n), Ty::Int)),
            Tok::Addr(a) => {
                let i = self.addr_of(&a, line)?;
                let t = if is_int(self.vars[i].kind) { Ty::Int } else { Ty::Bool };
                Ok((Expr::Var(i), t))
            }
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
                let idx = match self.resolve(&n, line)? {
                    Some(Res::V(i, _)) => i,
                    Some(Res::I(_, f)) => {
                        return err(line, &format!("« {} » est une instance de « {} » : lisez un de ses membres, exemple : {}.Sortie", n, self.blocks[f].name, n))
                    }
                    Some(Res::S(pre)) => return err(line, &format!("« {} » est une structure : lisez un de ses champs, exemple : {}.CHAMP ({})", n, n, self.fields_of(&pre))),
                    Some(Res::Fc(_)) => return err(line, &format!("« {} » est une FUNCTION : on l'appelle comme une instruction, avec ses sorties (=>)", n)),
                    None => {
                        return err(line, &format!("« {} » est inconnu : déclarez-le (table des variables API ou interface du bloc)", n))
                    }
                };
                match self.vars[idx].kind {
                    Kind::Input | Kind::Output | Kind::MemBool => Ok((Expr::Var(idx), Ty::Bool)),
                    Kind::MemInt | Kind::MemDint | Kind::InputInt | Kind::OutputInt => {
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
                            (Kind::Ton | Kind::Tof | Kind::Tp, Tok::Id(f)) if f == "ET" => Ok((Expr::FbEt(idx), Ty::Int)),
                            (Kind::Ctu | Kind::Ctd, Tok::Id(f)) if f == "CV" => Ok((Expr::FbEt(idx), Ty::Int)),
                            (Kind::Ton | Kind::Tof | Kind::Tp, _) => err(fl, "une temporisation donne .Q (sortie) et .ET (temps écoulé)"),
                            (Kind::Ctu | Kind::Ctd, _) => err(fl, "un compteur donne .Q (atteint) et .CV (valeur courante)"),
                            _ => err(fl, "un front donne .Q"),
                        }
                    }
                }
            }
            Tok::Eof => err(line, "le programme s'arrête au milieu d'une expression"),
            _ => err(line, "valeur attendue"),
        }
    }
}

/// Plan d'un programme : variables globales (nom, type écrit), types structurés, blocs de données et blocs de programme
/// (nom, genre FC/FB/OB, interface (section, nom, type écrit, valeur de départ)). Sert à l'export TIA ; ne vérifie pas les corps.
pub struct Outline {
    pub globals: Vec<(String, String)>,
    /// (nom, adresse) des variables globales qui en ont une
    pub addrs: Vec<(String, String)>,
    pub types: Vec<(String, Vec<Field>)>,
    pub dbs: Vec<DbDef>,
    pub blocks: Vec<(String, &'static str, Vec<(&'static str, String, String, Option<Lit>)>)>,
}

pub fn outline(src: &str) -> Result<Outline, String> {
    let mut p = Parser::new(lex(src)?, Vec::new());
    let mut globals = Vec::new();
    let mut addrs = Vec::new();
    let mut types = Vec::new();
    let mut dbs = Vec::new();
    while *p.peek() != Tok::Eof {
        if p.is_kw("FUNCTION") || p.is_kw("FUNCTION_BLOCK") || p.is_kw("ORGANIZATION_BLOCK") {
            let b = p.block_header()?;
            p.blocks.push(b);
        } else if p.is_def("TYPE") {
            let (n, f, _) = p.type_def()?;
            types.push((n, f));
        } else if p.is_def("DATA_BLOCK") {
            dbs.push(p.db_def()?);
        } else if p.is_kw("VAR") {
            p.next();
            for d in p.decl_list()? {
                if let Some(a) = d.at {
                    addrs.push((d.n.clone(), a));
                }
                globals.push((d.n, d.t));
            }
        } else {
            p.next();
        }
    }
    let blocks = p
        .blocks
        .iter()
        .map(|b| {
            let k = match b.kind {
                BKind::Fc => "FC",
                BKind::Fb => "FB",
                BKind::Ob => "OB",
            };
            let v = b
                .raw
                .iter()
                .map(|(sec, n, t, _, init)| {
                    let s = match sec {
                        Sec::In => "VAR_INPUT",
                        Sec::Out => "VAR_OUTPUT",
                        Sec::InOut => "VAR_IN_OUT",
                        Sec::Stat => "VAR",
                        Sec::Temp => "VAR_TEMP",
                    };
                    (s, n.clone(), t.clone(), *init)
                })
                .collect();
            (b.name.clone(), k, v)
        })
        .collect();
    Ok(Outline { globals, addrs, types, dbs, blocks })
}

/// Analyse un programme. `io` donne les entrées/sorties de la scène : (nom, est une entrée).
pub fn compile(src: &str, io: &[(String, bool, bool)]) -> Result<Program, String> {
    if src.len() > MAX_SRC {
        return Err(format!("Programme trop long (maximum {} caractères)", MAX_SRC));
    }
    let toks = lex(src)?;
    let vars: Vec<Var> = io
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
    let mut p = Parser::new(toks, vars);
    // 1. Repérage : les blocs (interface lue, corps sauté), les types, les blocs de données et les sections VAR globales.
    let mut globals: Vec<(usize, usize)> = Vec::new();
    let mut raw_types: Vec<(String, Vec<Field>, u32)> = Vec::new();
    let mut dbs: Vec<DbDef> = Vec::new();
    let mut skips: Vec<(usize, usize)> = Vec::new(); // morceaux sans instruction : (premier jeton, jeton suivant)
    while *p.peek() != Tok::Eof {
        let at = p.pos;
        if p.is_kw("FUNCTION") || p.is_kw("FUNCTION_BLOCK") || p.is_kw("ORGANIZATION_BLOCK") {
            let l = p.line();
            let b = p.block_header()?;
            if p.blocks.iter().any(|x| x.name == b.name) {
                return err(l, &format!("le bloc « {} » existe déjà", b.name));
            }
            if p.blocks.len() >= MAX_BLOCKS {
                return err(l, "trop de blocs");
            }
            p.blocks.push(b);
        } else if p.is_def("TYPE") {
            let t = p.type_def()?;
            if raw_types.len() >= MAX_DATA {
                return err(t.2, "trop de types de données");
            }
            raw_types.push(t);
            skips.push((at, p.pos));
        } else if p.is_def("DATA_BLOCK") {
            let d = p.db_def()?;
            if dbs.len() >= MAX_DATA {
                return err(d.line, "trop de blocs de données");
            }
            dbs.push(d);
            skips.push((at, p.pos));
        } else if p.is_kw("VAR") {
            p.next();
            p.decl_list()?;
            globals.push((at, p.pos));
            skips.push((at, p.pos));
        } else {
            p.next();
        }
    }
    // Types structurés : les noms d'abord (un type peut en utiliser un autre écrit plus bas), puis les champs
    for (n, _, l) in &raw_types {
        if p.block_named(n).is_some() || p.sts.iter().any(|x| x.name == *n) || io.iter().any(|d| d.0 == *n) {
            return err(*l, &format!("« {} » existe déjà : choisissez un autre nom pour ce type", n));
        }
        p.sts.push(StDef { name: n.clone(), fields: Vec::new() });
    }
    for (k, (_, f, _)) in raw_types.iter().enumerate() {
        let fields = p.st_fields(f)?;
        p.sts[k].fields = fields;
    }
    for (k, t) in raw_types.iter().enumerate() {
        p.st_size(k, 0, t.2, &mut 0)?;
    }
    p.ncall = vec![0; p.blocks.len()];
    // 2. Types des interfaces (tous les noms de blocs sont connus maintenant)
    for b in 0..p.blocks.len() {
        let raw = p.blocks[b].raw.clone();
        let mut secs = Vec::new();
        let mut inits = Vec::new();
        for (sec, n, t, l, init) in raw {
            if io.iter().any(|d| d.0 == n) {
                return err(l, &format!("« {} » est déjà le nom d'une entrée ou d'une sortie de la scène", n));
            }
            let d = p.decl_ty(&t, l, Some(sec))?;
            if d == DTy::Fb(b) {
                return err(l, &format!("un FB ne peut pas contenir une instance de lui-même (« {} »)", n));
            }
            if let Some(v) = init {
                p.lit_for(d, v, &n, l)?;
                inits.push((n.clone(), v));
            }
            secs.push((sec, n, d));
        }
        p.blocks[b].secs = secs;
        p.blocks[b].inits = inits;
    }
    // 3. Variables globales (table des variables API), instances de FB comprises
    // Adresses des entrées et sorties de la scène (même règle que l'export TIA)
    for (k, a) in crate::export::addresses(io).into_iter().enumerate() {
        p.addr.insert(a, k);
    }
    let mut spans: Vec<((u32, u32), String, String)> = Vec::new();
    let mut overlaps: Vec<String> = Vec::new();
    for &(at, _) in &globals {
        p.pos = at + 1;
        for Decl { n, t, line: l, at: adr, init } in p.decl_list()? {
            if p.find(&n).is_some() || p.insts.contains_key(&n) || p.structs.contains_key(&n) {
                return err(l, &format!("« {} » existe déjà", n));
            }
            if p.block_named(&n).is_some() || p.sts.iter().any(|x| x.name == n) {
                return err(l, &format!("« {} » est déjà le nom d'un bloc ou d'un type", n));
            }
            if init.is_some() {
                return err(l, &format!("« {} » : une variable de la table démarre à 0 / FALSE. Pour une valeur de départ, rangez-la dans un bloc de données (DATA_BLOCK)", n));
            }
            let d = p.decl_ty(&t, l, None)?;
            if let Some(a) = &adr {
                let ok = match d {
                    DTy::K(Kind::MemBool) => a.starts_with("%M") && a.contains('.'),
                    DTy::K(Kind::MemInt) | DTy::K(Kind::MemDint) => a.starts_with("%MW"),
                    _ => false,
                };
                if a.starts_with("%I") || a.starts_with("%Q") {
                    return err(l, &format!("{} est une adresse d'entrée ou de sortie de l'usine : utilisez une adresse %M (mémento)", a));
                }
                if !ok {
                    return err(l, &format!("{} ne convient pas à « {} » : un BOOL prend une adresse de bit (%M2.1), un INT une adresse de mot (%MW10) ; les temporisations et instances n'ont pas d'adresse", a, n));
                }
                if p.addr.contains_key(a) {
                    return err(l, &format!("l'adresse {} est déjà utilisée", a));
                }
                // Deux adresses différentes peuvent occuper les mêmes octets (%M10.0 est dans %MW10, un DINT
                // prend quatre octets). Un vrai automate y verrait la même mémoire ; ici chaque variable a
                // la sienne. Ce n'est pas refusé (d'anciens programmes en contiennent), mais c'est dit.
                if let Some(sp) = span_of(a, d == DTy::K(Kind::MemDint)) {
                    for (o, oa, on) in &spans {
                        if sp.0 <= o.1 && o.0 <= sp.1 {
                            overlaps.push(format!("{} ({}) et {} ({})", oa, on, a, n));
                        }
                    }
                    spans.push((sp, a.clone(), n.clone()));
                }
            }
            match d {
                DTy::K(k) => {
                    let i = p.add_var(n, k, l)?;
                    if let Some(a) = adr {
                        p.addr.insert(a, i);
                    }
                }
                DTy::Fb(f) => p.alloc_inst(&n, f, 0, l)?,
                DTy::St(s) => {
                    p.alloc_struct(&n, s, 0, l)?;
                }
            }
        }
    }
    // Blocs de données : une structure par bloc, ou l'instance d'un FB
    for d in &dbs {
        let (n, l) = (&d.name, d.line);
        if p.find(n).is_some() || p.insts.contains_key(n) || p.structs.contains_key(n) || p.block_named(n).is_some() || p.sts.iter().any(|x| x.name == *n) {
            return err(l, &format!("« {} » existe déjà : choisissez un autre nom pour ce bloc de données", n));
        }
        match &d.of {
            Some(t) => match p.decl_ty(t, l, None)? {
                DTy::Fb(f) => p.alloc_inst(n, f, 0, l)?,
                DTy::St(s) => {
                    p.alloc_struct(n, s, 0, l)?;
                }
                DTy::K(_) => return err(l, &format!("un bloc de données ne peut pas être de type « {} » : donnez un FB, un type de données, ou déclarez ses champs entre VAR et END_VAR", t)),
            },
            None => {
                let fields = p.st_fields(&d.fields)?;
                p.sts.push(StDef { name: String::new(), fields });
                p.alloc_struct(n, p.sts.len() - 1, 0, l)?;
            }
        }
        for (path, v, sl) in &d.sets {
            let i = match p.find(&format!("{}.{}", n, path)) {
                Some(i) => i,
                None => return err(*sl, &format!("« {} » n'a pas de champ « {} »", n, path)),
            };
            p.lit_for(DTy::K(p.vars[i].kind), *v, path, *sl)?;
            p.inits.push((i, *v));
        }
    }
    for b in &p.blocks {
        if let Some(i) = p.find(&b.name) {
            let _ = i;
            return Err(format!("« {} » est à la fois un bloc et une variable", b.name));
        }
    }
    p.n_glob = p.vars.len();
    // 4. Chaque FC et FB est vérifié une fois, même s'il n'est appelé nulle part.
    for b in 0..p.blocks.len() {
        if p.blocks[b].kind == BKind::Ob {
            continue;
        }
        let (mark, ns) = (p.vars.len(), p.n_stmts);
        let line = p.toks[p.blocks[b].start].1;
        let inst = if p.blocks[b].kind == BKind::Fb {
            let pre = format!("?{}", p.blocks[b].name);
            p.alloc_inst(&pre, b, 0, line)?;
            Some(pre)
        } else {
            None
        };
        // Appel fictif : les paramètres IN et IN_OUT sont reliés à des variables de vérification
        let mut scope: HashMap<String, Tgt> = HashMap::new();
        let secs = p.blocks[b].secs.clone();
        for (sec, n, ty) in &secs {
            let full = match &inst {
                Some(pre) if !matches!(sec, Sec::Temp | Sec::InOut) => format!("{}.{}", pre, n),
                _ => format!("?{}#.{}", p.blocks[b].name, n),
            };
            if p.insts.contains_key(&full) {
                scope.insert(n.clone(), Tgt::I(full));
            } else if p.structs.contains_key(&full) {
                scope.insert(n.clone(), Tgt::S(full));
            } else if let DTy::St(s) = ty {
                p.alloc_struct(&full, *s, 0, line)?;
                scope.insert(n.clone(), Tgt::S(full));
            } else if let Some(i) = p.find(&full) {
                scope.insert(n.clone(), Tgt::V(i));
            } else if let DTy::K(k) = ty {
                let i = p.add_var(full, *k, line)?;
                scope.insert(n.clone(), Tgt::V(i));
            }
        }
        p.scopes.push(scope);
        p.calls.push(b);
        p.pos = p.blocks[b].body;
        let end_kw = p.blocks[b].end_kw;
        p.block(&[end_kw])?;
        p.calls.pop();
        p.scopes.pop();
        p.vars.truncate(mark);
        p.insts.retain(|k, _| !k.starts_with('?'));
        p.structs.retain(|_, x| x.at < mark);
        p.inits.retain(|x| x.0 < mark);
        p.n_stmts = ns;
        p.ncall[b] = 0;
    }
    // 5. Le programme cyclique : instructions hors blocs et corps des OB, dans l'ordre du texte.
    let mut stmts = Vec::new();
    let mut lines = Vec::new();
    let mut ob_temps: Vec<usize> = Vec::new();
    p.pos = 0;
    while *p.peek() != Tok::Eof {
        if *p.peek() == Tok::Semi {
            p.next();
            continue;
        }
        if let Some(&(_, end)) = skips.iter().find(|g| g.0 == p.pos) {
            p.pos = end;
            continue;
        }
        if let Some(b) = p.blocks.iter().position(|x| x.start == p.pos) {
            let def = p.blocks[b].clone();
            if def.kind == BKind::Ob {
                let mut scope = HashMap::new();
                for (sec, n, ty) in &def.secs {
                    let full = format!("{}#.{}", def.name, n);
                    let l = p.toks[def.start].1;
                    if let DTy::K(k) = ty {
                        let i = p.add_var(full, *k, l)?;
                        scope.insert(n.clone(), Tgt::V(i));
                        if *sec == Sec::Temp {
                            ob_temps.push(i);
                        }
                    } else if let DTy::St(s) = ty {
                        let x = p.alloc_struct(&full, *s, 0, l)?;
                        scope.insert(n.clone(), Tgt::S(full));
                        if *sec == Sec::Temp {
                            ob_temps.extend(x.at..x.at + x.n);
                        }
                    }
                }
                p.scopes.push(scope);
                p.pos = def.body;
                loop {
                    if *p.peek() == Tok::Semi {
                        p.next();
                        continue;
                    }
                    if p.is_kw(def.end_kw) || *p.peek() == Tok::Eof {
                        break;
                    }
                    let l0 = p.line();
                    stmts.push(p.stmt()?);
                    lines.push((l0, p.last_line));
                }
                p.scopes.pop();
            }
            p.pos = def.end;
            continue;
        }
        let l0 = p.line();
        stmts.push(p.stmt()?);
        lines.push((l0, p.last_line));
    }
    Ok(Program { temps: ob_temps, clock: std::cell::Cell::new(0), vars: p.vars, stmts, lines, n_stmts: p.n_stmts, overlaps, inits: p.inits })
}

/// Bits occupés par une adresse de mémento : (premier, dernier). Un bit pour %M2.1, seize pour un mot
/// %MW10, trente-deux si la variable est un DINT ou une durée. `None` pour une adresse d'entrée ou de sortie.
fn span_of(a: &str, wide: bool) -> Option<(u32, u32)> {
    if let Some(b) = a.strip_prefix("%MW") {
        let s = b.parse::<u32>().ok()?.checked_mul(8)?;
        return Some((s, s + if wide { 31 } else { 15 }));
    }
    let (b, x) = a.strip_prefix("%M")?.split_once('.')?;
    let s = b.parse::<u32>().ok()?.checked_mul(8)? + x.parse::<u32>().ok()?;
    Some((s, s))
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

/// Temps écoulé pour une temporisation depuis son dernier appel, comme l'horloge d'un automate : un cycle si elle a été
/// appelée au cycle précédent, rien si elle l'a déjà été dans ce cycle (deux appels ne la font pas aller deux fois plus
/// vite), plusieurs cycles si elle n'a pas été appelée entre-temps (dans un IF, par exemple).
fn since(m: &mut Slot, now: i32) -> i32 {
    let d = now.wrapping_sub(m.t).max(0);
    m.t = now;
    d
}

fn run(stmts: &[Stmt], mem: &mut [Slot], vars: &[Var], dt_ms: i32, now: i32) -> Result<(), String> {
    for s in stmts {
        match s {
            Stmt::Assign(i, e) => match eval(e, mem, vars)? {
                Val::B(b) => mem[*i].b = b,
                // Un calcul se fait sur 32 bits ; rangé dans un INT ou un mot de sortie, le résultat tient sur 16 bits et
                // « fait le tour » comme dans un automate : 30000 + 30000 donne -5536.
                Val::I(v) => mem[*i].i = if matches!(vars[*i].kind, Kind::MemInt | Kind::OutputInt) { v as i16 as i32 } else { v },
            },
            // 10. Variables temporaires d'un bloc : remises à 0 / FALSE à chaque appel (elles ne gardent rien d'un cycle à l'autre)
            Stmt::Clear(list) => {
                for &i in list {
                    mem[i] = Slot::default();
                }
            }
            Stmt::If(branches, otherwise) => {
                let mut done = false;
                for (c, body) in branches {
                    if as_b(eval(c, mem, vars)?) {
                        run(body, mem, vars, dt_ms, now)?;
                        done = true;
                        break;
                    }
                }
                if !done {
                    run(otherwise, mem, vars, dt_ms, now)?;
                }
            }
            Stmt::Ton { idx, inp, pt } => {
                let on = as_b(eval(inp, mem, vars)?);
                let pt = as_i(eval(pt, mem, vars)?).max(0);
                let m = &mut mem[*idx];
                let d = since(m, now);
                if on {
                    // au front montant de IN, le cycle en cours compte ; ensuite, le temps passé depuis le dernier appel
                    m.i = if m.prev { m.i.saturating_add(d).min(pt) } else { dt_ms.min(pt) };
                    m.b = m.i >= pt;
                } else {
                    m.i = 0;
                    m.b = false;
                }
                m.prev = on;
            }
            Stmt::Rtrig { idx, clk } => {
                let c = as_b(eval(clk, mem, vars)?);
                let m = &mut mem[*idx];
                m.b = c && !m.prev;
                m.prev = c;
            }
            Stmt::Ftrig { idx, clk } => {
                let c = as_b(eval(clk, mem, vars)?);
                let m = &mut mem[*idx];
                m.b = !c && m.prev;
                m.prev = c;
            }
            Stmt::Tof { idx, inp, pt } => {
                // À 1 dès que IN est à 1 ; retombe PT après que IN est repassé à 0.
                let on = as_b(eval(inp, mem, vars)?);
                let pt = as_i(eval(pt, mem, vars)?).max(0);
                let m = &mut mem[*idx];
                let d = since(m, now);
                if on {
                    m.i = 0;
                    m.b = true;
                    m.prev = true;
                } else if m.prev {
                    // à l'appel qui voit IN retomber (ET encore à 0), le cycle en cours compte ; ensuite, le temps passé
                    // depuis le dernier appel. Une pause entre deux appels ne raccourcit donc pas la retombée.
                    m.i = if m.i == 0 { dt_ms.min(pt) } else { m.i.saturating_add(d).min(pt) };
                    m.b = m.i < pt;
                    if !m.b {
                        m.prev = false;
                    }
                }
            }
            Stmt::Ctu { idx, cu, r, pv } => {
                let c = as_b(eval(cu, mem, vars)?);
                let reset = match r {
                    Some(e) => as_b(eval(e, mem, vars)?),
                    None => false,
                };
                let pv = as_i(eval(pv, mem, vars)?);
                let m = &mut mem[*idx];
                if reset {
                    m.i = 0;
                } else if c && !m.prev {
                    m.i = m.i.saturating_add(1).min(32_767);
                }
                m.prev = c;
                m.b = m.i >= pv;
            }
            Stmt::Tp { idx, inp, pt } => {
                // Impulsion de durée PT sur un front montant de IN ; ET retombe à 0 quand IN est à 0 et l'impulsion finie.
                let on = as_b(eval(inp, mem, vars)?);
                let pt = as_i(eval(pt, mem, vars)?).max(0);
                let m = &mut mem[*idx];
                let d = since(m, now);
                if m.b {
                    m.i = m.i.saturating_add(d).min(pt);
                    if m.i >= pt {
                        m.b = false;
                    }
                } else if on && !m.prev {
                    m.i = 0;
                    m.b = pt > 0;
                } else if !on {
                    m.i = 0;
                }
                m.prev = on;
            }
            Stmt::Seq(body) => run(body, mem, vars, dt_ms, now)?,
            Stmt::Ctd { idx, cd, ld, pv } => {
                let c = as_b(eval(cd, mem, vars)?);
                let load = match ld {
                    Some(e) => as_b(eval(e, mem, vars)?),
                    None => false,
                };
                let pv = as_i(eval(pv, mem, vars)?);
                let m = &mut mem[*idx];
                if load {
                    m.i = pv;
                } else if c && !m.prev {
                    m.i = m.i.saturating_sub(1).max(-32_768);
                }
                m.prev = c;
                m.b = m.i <= 0;
            }
        }
    }
    Ok(())
}

impl Program {
    /// Mémoire neuve : tout à 0 / FALSE, puis les valeurs de départ des blocs de données et des FB.
    pub fn fresh(&self) -> Vec<Slot> {
        let mut mem = vec![Slot::default(); self.vars.len()];
        for (i, v) in &self.inits {
            if let Some(m) = mem.get_mut(*i) {
                match v {
                    Lit::B(b) => m.b = *b,
                    Lit::I(n) if self.vars[*i].kind == Kind::MemBool => m.b = *n != 0,
                    Lit::I(n) => m.i = *n,
                }
            }
        }
        mem
    }
    /// Exécute un cycle. En cas d'erreur (division par zéro...), le cycle s'arrête.
    pub fn scan(&self, mem: &mut [Slot], dt_ms: i32) -> Result<(), String> {
        if mem.len() != self.vars.len() {
            return Err("mémoire incohérente".to_string());
        }
        let now = self.clock.get().wrapping_add(dt_ms);
        self.clock.set(now);
        for &i in &self.temps {
            mem[i] = Slot::default();
        }
        run(&self.stmts, mem, &self.vars, dt_ms, now)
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
            Expr::FbEt(i) => format!("{}.{}", self.vars[*i].name, if matches!(self.vars[*i].kind, Kind::Ctu | Kind::Ctd) { "CV" } else { "ET" }),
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
            let rung = |net: Net, outs: String, out: &mut String| {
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
                Stmt::Rtrig { idx, clk } | Stmt::Ftrig { idx, clk } => {
                    let t = if matches!(s, Stmt::Rtrig { .. }) { "R_TRIG" } else { "F_TRIG" };
                    let b = format!("{{\"t\":\"{}\",\"s\":{},\"q\":{}}}", t, js(&self.vars[*idx].name), mem[*idx].b as u8);
                    rung(self.net(clk, false, mem), b, &mut out)
                }
                Stmt::Tof { idx, inp, pt } => {
                    let ptv = match eval(pt, mem, &self.vars) {
                        Ok(Val::I(v)) => v,
                        _ => 0,
                    };
                    let b = format!("{{\"t\":\"TOF\",\"s\":{},\"pt\":{},\"q\":{},\"et\":{}}}", js(&self.vars[*idx].name), ptv, mem[*idx].b as u8, mem[*idx].i);
                    rung(self.net(inp, false, mem), b, &mut out)
                }
                Stmt::Ctu { idx, cu, r, pv } | Stmt::Ctd { idx, cd: cu, ld: r, pv } => {
                    let t = if matches!(s, Stmt::Ctu { .. }) { "CTU" } else { "CTD" };
                    let pvv = match eval(pv, mem, &self.vars) {
                        Ok(Val::I(v)) => v,
                        _ => 0,
                    };
                    let rs = match r {
                        Some(Expr::Var(i)) => js(&self.vars[*i].name),
                        Some(_) => "\"…\"".to_string(),
                        None => "\"\"".to_string(),
                    };
                    let b = format!("{{\"t\":\"{}\",\"s\":{},\"pv\":{},\"q\":{},\"cv\":{},\"r\":{}}}", t, js(&self.vars[*idx].name), pvv, mem[*idx].b as u8, mem[*idx].i, rs);
                    rung(self.net(cu, false, mem), b, &mut out)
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
