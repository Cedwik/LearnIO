//! Noms, valeurs et adresses de TIA → écriture de Learn I/O (lettres sans accent, chiffres et _, 24 caractères au plus).

use std::collections::HashSet;

pub const MAX_LEN: usize = 24;

/// Clé de recherche : TIA ne distingue pas les majuscules.
pub fn key(s: &str) -> String {
    s.trim().to_uppercase()
}

fn plain(c: char, out: &mut String) {
    let r = match c {
        'À' | 'Á' | 'Â' | 'Ã' | 'Å' => "A",
        'Ä' => "AE",
        'Æ' => "AE",
        'Ç' => "C",
        'È' | 'É' | 'Ê' | 'Ë' => "E",
        'Ì' | 'Í' | 'Î' | 'Ï' => "I",
        'Ñ' => "N",
        'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ø' => "O",
        'Ö' => "OE",
        'Œ' => "OE",
        'Ù' | 'Ú' | 'Û' => "U",
        'Ü' => "UE",
        'Ý' | 'Ÿ' => "Y",
        'ß' => "SS",
        '°' => "",
        '%' => "PC",
        '+' => "_PLUS",
        c if c.is_ascii_alphanumeric() => {
            out.push(c);
            return;
        }
        _ => "_",
    };
    out.push_str(r);
}

/// Nom de TIA → nom valable ici (sans garantir qu'il est libre).
pub fn clean(s: &str) -> String {
    let mut o = String::new();
    for c in s.trim().chars().flat_map(|c| c.to_uppercase()).take(200) {
        plain(c, &mut o);
    }
    let parts: Vec<&str> = o.split('_').filter(|x| !x.is_empty()).collect();
    let mut o = parts.join("_");
    if o.is_empty() {
        o = "NOM".into();
    }
    if o.starts_with(|c: char| c.is_ascii_digit()) {
        o = format!("N{}", o);
    }
    if o.len() > MAX_LEN {
        // Le début dit de quoi il s'agit, la fin distingue (« ..._1 », « ..._AVANT »)
        let tail = o.rsplit('_').next().filter(|t| t.len() <= 6 && o.len() - t.len() > MAX_LEN - 7).map(|t| t.to_string());
        o = match tail {
            Some(t) => format!("{}_{}", o[..MAX_LEN - 1 - t.len()].trim_end_matches('_'), t),
            None => o[..MAX_LEN].trim_end_matches('_').to_string(),
        };
    }
    const MORE: [&str; 14] = ["TYPE", "DATA_BLOCK", "STRUCT", "END_STRUCT", "END_TYPE", "END_DATA_BLOCK", "CASE", "FOR", "WHILE", "REPEAT", "EXIT", "CONTINUE", "RETURN", "REGION"];
    if crate::plc::is_keyword(&o) || MORE.contains(&o.as_str()) || o == "T" {
        o.push_str("_1");
    }
    o
}
/// Nom libre : le nom nettoyé, suivi d'un numéro s'il est déjà pris.
pub fn free(s: &str, taken: &dyn Fn(&str) -> bool) -> String {
    let b = clean(s);
    if !taken(&b) {
        return b;
    }
    for k in 2..100_000 {
        let t = format!("_{}", k);
        let n = format!("{}{}", b[..b.len().min(MAX_LEN - t.len())].trim_end_matches('_'), t);
        if !taken(&n) {
            return n;
        }
    }
    b
}
pub fn take(s: &str, used: &mut HashSet<String>) -> String {
    let n = free(s, &|x| used.contains(x));
    used.insert(n.clone());
    n
}

/// Adresse normalisée : %E → %I, %A → %Q (mnémoniques allemandes), sans espaces.
pub fn addr(a: &str) -> String {
    let u: String = a.trim().to_uppercase().chars().filter(|c| !c.is_whitespace()).collect();
    let u = u.strip_suffix(":P").map(|x| x.to_string()).unwrap_or(u);
    let u = if u.starts_with('%') { u } else { format!("%{}", u) };
    u.replacen("%E", "%I", 1).replacen("%A", "%Q", 1)
}
/// Zone, taille en bits et premier bit d'une adresse : ('M', 16, 80) pour %MW10.
pub fn span(a: &str) -> Option<(char, u32, u32)> {
    let r = a.strip_prefix('%')?;
    let z = r.chars().next()?;
    if !matches!(z, 'I' | 'Q' | 'M') {
        return None;
    }
    let r = &r[1..];
    let (n, w) = match r.chars().next()? {
        'B' => (&r[1..], 8),
        'W' => (&r[1..], 16),
        'D' => (&r[1..], 32),
        'X' => (&r[1..], 1),
        _ => (r, 1),
    };
    if w == 1 {
        let (a, b) = n.split_once('.')?;
        let (a, b): (u32, u32) = (a.parse().ok()?, b.parse().ok()?);
        return if a < 60_000 && b < 8 { Some((z, 1, a * 8 + b)) } else { None };
    }
    let a: u32 = n.parse().ok()?;
    if a < 60_000 { Some((z, w, a * 8)) } else { None }
}

/// Durée de TIA → millisecondes : T#5s, TIME#1m30s, S5T#2S_500MS, LTIME#...
fn dur(v: &str) -> Option<i64> {
    let (neg, v) = match v.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, v),
    };
    let mut ms = 0f64;
    let c: Vec<char> = v.chars().filter(|c| *c != '_').collect();
    let mut i = 0;
    if c.is_empty() {
        return None;
    }
    while i < c.len() {
        let s = i;
        while i < c.len() && (c[i].is_ascii_digit() || c[i] == '.') {
            i += 1;
        }
        let n: f64 = c[s..i].iter().collect::<String>().parse().ok()?;
        let s = i;
        while i < c.len() && c[i].is_ascii_alphabetic() {
            i += 1;
        }
        ms += n * match c[s..i].iter().collect::<String>().as_str() {
            "D" => 86_400_000.0,
            "H" => 3_600_000.0,
            "M" => 60_000.0,
            "S" => 1000.0,
            "MS" => 1.0,
            _ => return None,
        };
    }
    if !(0.0..=2_147_483_647.0).contains(&ms) {
        return None;
    }
    Some(if neg { -(ms as i64) } else { ms as i64 })
}
/// Millisecondes → T#1m30s
pub fn show_dur(mut ms: i64) -> String {
    let mut o = "T#".to_string();
    if ms == 0 {
        return "T#0MS".into();
    }
    for (k, u) in [(3_600_000, "H"), (60_000, "M"), (1000, "S"), (1, "MS")] {
        if ms >= k {
            o.push_str(&format!("{}{}", ms / k, u));
            ms %= k;
        }
    }
    o
}

#[derive(Debug, PartialEq, Clone)]
pub enum Val {
    B(bool),
    I(i64),
    T(i64),
}
/// Valeur écrite dans TIA → valeur, ou la raison pour laquelle elle n'est pas reprise.
pub fn value(raw: &str) -> Result<Val, String> {
    let u: String = raw.trim().to_uppercase().chars().filter(|c| !c.is_whitespace()).collect();
    match u.as_str() {
        "TRUE" => return Ok(Val::B(true)),
        "FALSE" => return Ok(Val::B(false)),
        _ => {}
    }
    let bad = || Err(format!("la valeur « {} »", raw.trim().chars().take(30).collect::<String>()));
    let (sign, body) = match u.strip_prefix('-') {
        Some(r) => (-1, r.to_string()),
        None => (1, u.strip_prefix('+').unwrap_or(&u).to_string()),
    };
    if body.starts_with('\'') {
        return bad();
    }
    if let Some((p, r)) = body.split_once('#') {
        match p {
            "T" | "TIME" | "S5T" | "S5TIME" => {
                return match dur(r) {
                    Some(ms) if ms.abs() <= 3_600_000 => Ok(Val::T(ms * sign)),
                    Some(_) => Err(format!("la durée {} (une heure au plus ici)", raw.trim())),
                    None => bad(),
                }
            }
            "BOOL" => return Ok(Val::B(r == "TRUE" || r == "1")),
            "SINT" | "INT" | "DINT" | "USINT" | "UINT" | "UDINT" | "BYTE" | "WORD" | "DWORD" | "B" | "W" | "DW" => {
                return match value(r)? {
                    Val::I(n) => Ok(Val::I(n * sign)),
                    _ => bad(),
                }
            }
            "16" | "8" | "2" => {
                let n = i64::from_str_radix(&r.replace('_', ""), p.parse().unwrap_or(10)).ok().filter(|n| *n <= 0xffff_ffff);
                return match n {
                    // 16#FFFFFFFF : au-delà de la moitié, un nombre de 32 bits est négatif
                    Some(n) => Ok(Val::I(sign * if n > 2_147_483_647 { n - 4_294_967_296 } else { n })),
                    None => bad(),
                };
            }
            "REAL" | "LREAL" => return Err(format!("le nombre à virgule {}", raw.trim())),
            _ => return bad(),
        }
    }
    let d = body.replace('_', "");
    if let Ok(n) = d.parse::<i64>() {
        return if n <= 2_147_483_648 { Ok(Val::I(n * sign)) } else { bad() };
    }
    if d.parse::<f64>().is_ok() {
        return Err(format!("le nombre à virgule {}", raw.trim()));
    }
    bad()
}
