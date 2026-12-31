//! Découpe en mots des textes de TIA Portal : SIMATIC SD (.s7dcl) et sources externes (.scl, .db, .udt).

#[derive(Clone, Debug, PartialEq)]
pub enum K {
    /// Mot sans guillemets
    Id(String),
    /// "Nom entre guillemets"
    Quo(String),
    /// Nombre, durée, valeur typée, texte entre apostrophes : tel qu'écrit
    Lit(String),
    /// %I0.0, %MW10, %X3...
    Addr(String),
    /// wire#nom
    Wire(String),
    /// Ponctuation
    P(&'static str),
    Eof,
}
#[derive(Clone, Debug)]
pub struct T {
    pub k: K,
    pub line: u32,
    /// Place du mot dans le texte (octets)
    pub at: usize,
    pub end: usize,
}

const MAX_TOKENS: usize = 400_000;
const PUNCT: [&str; 34] = [
    ":=", "=>", "<>", "<=", ">=", "..", "+=", "-=", "*=", "/=", "**", "?=", ";", ":", ",", ".", "(", ")", "[", "]", "{", "}", "=", "<", ">", "+", "-", "*", "/", "&", "#", "^", "|", "@",
];

fn word(c: char) -> bool {
    c == '_' || c.is_alphanumeric()
}

pub fn lex(src: &str) -> Result<Vec<T>, String> {
    let c: Vec<(usize, char)> = src.char_indices().collect();
    let ch = |i: usize| c.get(i).map(|x| x.1).unwrap_or('\0');
    let pos = |i: usize| c.get(i).map(|x| x.0).unwrap_or(src.len());
    let mut out: Vec<T> = Vec::new();
    let (mut i, mut line) = (0usize, 1u32);
    while i < c.len() {
        let x = ch(i);
        if x == '\n' {
            line += 1;
            i += 1;
            continue;
        }
        if x.is_whitespace() || x == '\u{feff}' || x == '\0' {
            i += 1;
            continue;
        }
        if x == '/' && ch(i + 1) == '/' {
            while i < c.len() && ch(i) != '\n' {
                i += 1;
            }
            continue;
        }
        let close = match (x, ch(i + 1)) {
            ('(', '*') => Some(('*', ')')),
            ('(', '/') => Some(('/', ')')), // commentaire multilingue (/* ... */)
            ('/', '*') => Some(('*', '/')),
            _ => None,
        };
        if let Some((a, b)) = close {
            i += 2;
            while i < c.len() && !(ch(i) == a && ch(i + 1) == b) {
                if ch(i) == '\n' {
                    line += 1;
                }
                i += 1;
            }
            i += 2;
            continue;
        }
        if out.len() >= MAX_TOKENS {
            return Err("fichier trop gros".into());
        }
        let (s, l0) = (i, line);
        let k = if x == '"' {
            i += 1;
            while i < c.len() && ch(i) != '"' && ch(i) != '\n' {
                i += 1;
            }
            let e = i;
            if ch(i) == '"' {
                i += 1;
            }
            K::Quo(src[pos(s) + 1..pos(e)].to_string())
        } else if x == '\'' {
            i += 1;
            while i < c.len() && ch(i) != '\'' && ch(i) != '\n' {
                i += if ch(i) == '$' { 2 } else { 1 };
            }
            i += 1;
            K::Lit(src[pos(s)..pos(i)].to_string())
        } else if x == '%' {
            i += 1;
            while word(ch(i)) || (ch(i) == '.' && ch(i + 1).is_ascii_digit()) {
                i += 1;
            }
            K::Addr(src[pos(s)..pos(i)].to_uppercase())
        } else if x.is_ascii_digit() {
            while word(ch(i)) || (ch(i) == '.' && ch(i + 1).is_ascii_digit()) || (ch(i) == '#' && word(ch(i + 1))) || (matches!(ch(i), '+' | '-') && matches!(ch(i - 1), 'e' | 'E') && ch(i + 1).is_ascii_digit() && !src[pos(s)..pos(i)].contains('#')) {
                i += 1;
            }
            K::Lit(src[pos(s)..pos(i)].to_string())
        } else if word(x) {
            while word(ch(i)) {
                i += 1;
            }
            let w = &src[pos(s)..pos(i)];
            if ch(i) == '#' && w.eq_ignore_ascii_case("wire") {
                i += 1;
                let q = i;
                if ch(i) == '"' {
                    i += 1;
                    while i < c.len() && ch(i) != '"' {
                        i += 1;
                    }
                    i += 1;
                } else {
                    while word(ch(i)) {
                        i += 1;
                    }
                }
                K::Wire(src[pos(q)..pos(i)].trim_matches('"').to_lowercase())
            } else if ch(i) == '#' && (word(ch(i + 1)) || matches!(ch(i + 1), '-' | '+' | '\'')) {
                // T#1s_500ms, INT#5, W#16#FF, DT#...
                i += 1;
                if matches!(ch(i), '-' | '+') {
                    i += 1;
                }
                while word(ch(i)) || (ch(i) == '.' && ch(i + 1).is_ascii_digit()) || (ch(i) == '#' && word(ch(i + 1))) {
                    i += 1;
                }
                K::Lit(src[pos(s)..pos(i)].to_string())
            } else {
                K::Id(w.to_string())
            }
        } else {
            let rest = &src[pos(i)..];
            // Un signe inconnu (dans un titre libre, par exemple) est passé : le compilateur du cœur relit le programme obtenu
            let Some(p) = PUNCT.iter().find(|p| rest.starts_with(**p)) else {
                i += 1;
                continue;
            };
            i += p.len();
            K::P(p)
        };
        out.push(T { k, line: l0, at: pos(s), end: pos(i) });
    }
    out.push(T { k: K::Eof, line, at: src.len(), end: src.len() });
    Ok(out)
}
