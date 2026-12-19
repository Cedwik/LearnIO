//! Export du programme vers un fichier source SCL lisible par TIA Portal.
//!
//! Le texte produit n'est jamais exécuté ici : c'est un fichier à importer à la main.
//! Le programme est d'abord compilé, donc seul un programme valide est exporté.

use crate::plc::{compile, is_keyword, Kind};

/// Adresses façon Siemens, dans l'ordre des entrées/sorties : bits `%I0.0`, `%Q0.0`,
/// mots `%IW64`, `%QW64` et suivants. Même règle que l'affichage de la table des variables.
pub fn addresses(io: &[(String, bool, bool)]) -> Vec<String> {
    let (mut bi, mut bq, mut wi, mut wq) = (0usize, 0usize, 0usize, 0usize);
    io.iter()
        .map(|(_, input, int)| {
            let k = match (*input, *int) {
                (true, true) => &mut wi,
                (false, true) => &mut wq,
                (true, false) => &mut bi,
                (false, false) => &mut bq,
            };
            let n = *k;
            *k += 1;
            let p = if *input { "I" } else { "Q" };
            if *int {
                format!("%{}W{}", p, 64 + 2 * n)
            } else {
                format!("%{}{}.{}", p, n / 8, n % 8)
            }
        })
        .collect()
}

pub fn export_scl(src: &str, io: &[(String, bool, bool)]) -> Result<String, String> {
    let p = compile(src, io)?;
    let mut out = String::with_capacity(src.len() * 2 + 2048);
    out.push_str("// Programme exporté de Learn I/O, simulateur d'usine libre.\n");
    out.push_str("// Import dans TIA Portal : « Sources externes » > « Ajouter un nouveau fichier externe »,\n");
    out.push_str("// puis clic droit sur le fichier > « Générer des blocs à partir de la source ».\n");
    out.push_str("// Appelez ensuite le bloc \"LearnIO_Programme\" depuis l'OB1 (TIA crée son bloc de données d'instance).\n//\n");
    out.push_str("// Variables API à créer AVANT la génération (table de variables) :\n");
    let addr = addresses(io);
    let w = io.iter().map(|d| d.0.len()).max().unwrap_or(0);
    for (d, a) in io.iter().zip(addr.iter()) {
        out.push_str(&format!("//   {:<w$}  {:<4}  {}\n", d.0, if d.2 { "Int" } else { "Bool" }, a, w = w));
    }
    out.push_str("//\n// À contrôler après l'import (export non testé sur un automate réel) :\n");
    out.push_str("//  - adaptez les adresses à votre matériel ;\n");
    out.push_str("//  - les calculs sur des variables Int se font sur 16 bits dans TIA : pour une mise à l'échelle\n");
    out.push_str("//    comme A * 16384 / 27648, convertissez d'abord avec INT_TO_DINT(...) ;\n");
    out.push_str("//  - le temps écoulé d'une temporisation (.ET) est de type Time dans TIA, pas un nombre de millisecondes.\n\n");
    out.push_str("FUNCTION_BLOCK \"LearnIO_Programme\"\n{ S7_Optimized_Access := 'TRUE' }\nVERSION : 0.1\n   VAR\n");
    for v in &p.vars[io.len()..] {
        let line = match v.kind {
            Kind::MemBool => format!("      {} : Bool;\n", v.name),
            Kind::MemInt => format!("      {} : DInt;\n", v.name),
            Kind::Ton => format!("      {} {{InstructionName := 'TON_TIME'; LibVersion := '1.0'}} : TON_TIME;\n", v.name),
            Kind::Rtrig => format!("      {} {{InstructionName := 'R_TRIG'; LibVersion := '1.0'}} : R_TRIG;\n", v.name),
            Kind::Tof => format!("      {} {{InstructionName := 'TOF_TIME'; LibVersion := '1.0'}} : TOF_TIME;\n", v.name),
            Kind::Ftrig => format!("      {} {{InstructionName := 'F_TRIG'; LibVersion := '1.0'}} : F_TRIG;\n", v.name),
            Kind::Ctu => format!("      {} {{InstructionName := 'CTU_INT'; LibVersion := '1.0'}} : CTU_INT;\n", v.name),
            Kind::Ctd => format!("      {} {{InstructionName := 'CTD_INT'; LibVersion := '1.0'}} : CTD_INT;\n", v.name),
            _ => String::new(),
        };
        out.push_str(&line);
    }
    out.push_str("   END_VAR\n\nBEGIN\n");

    let c: Vec<char> = src.chars().collect();
    let n = c.len();
    let mut i = 0usize;
    // 0 : avant le corps (entre les blocs VAR), 1 : dans un bloc VAR, 2 : corps du programme
    let mut st = 0u8;
    let mut last = ' '; // dernier caractère utile recopié
    while i < n {
        let ch = c[i];
        if ch == '/' && i + 1 < n && c[i + 1] == '/' {
            let s = i;
            while i < n && c[i] != '\n' {
                i += 1;
            }
            if st != 1 {
                out.extend(&c[s..i]);
            }
            continue;
        }
        if ch == '(' && i + 1 < n && c[i + 1] == '*' {
            let s = i;
            i += 2;
            while i + 1 < n && !(c[i] == '*' && c[i + 1] == ')') {
                i += 1;
            }
            i = (i + 2).min(n);
            if st != 1 {
                out.extend(&c[s..i]);
            }
            continue;
        }
        if ch.is_whitespace() {
            if st != 1 {
                out.push(ch);
            }
            i += 1;
            continue;
        }
        if ch.is_ascii_alphabetic() || ch == '_' {
            let s = i;
            while i < n && (c[i].is_ascii_alphanumeric() || c[i] == '_') {
                i += 1;
            }
            let raw: String = c[s..i].iter().collect();
            let up = raw.to_ascii_uppercase();
            if st == 1 {
                if up == "END_VAR" {
                    st = 0;
                }
                continue;
            }
            if st == 0 && up == "VAR" {
                st = 1;
                continue;
            }
            st = 2;
            if up == "T" && i < n && c[i] == '#' {
                // Durée : recopiée telle quelle
                i += 1;
                while i < n && c[i].is_ascii_alphanumeric() {
                    i += 1;
                }
                out.push_str("T#");
                out.extend(&c[s + 2..i]);
            } else if last == '.' || last == '%' {
                out.push_str(&up); // membre (.Q, .ET) ou bit (.%X3)
            } else if is_keyword(&up) {
                out.push_str(&up);
            } else {
                match p.vars.iter().position(|v| v.name == up) {
                    Some(k) if k < io.len() => {
                        out.push('"');
                        out.push_str(&up);
                        out.push('"');
                    }
                    Some(_) => {
                        out.push('#');
                        out.push_str(&up);
                    }
                    None => out.push_str(&up), // paramètre d'appel : IN, PT, CLK
                }
            }
            last = 'a';
            continue;
        }
        if st == 1 {
            i += 1;
            continue;
        }
        if st == 0 && ch == ';' {
            i += 1;
            continue;
        }
        st = 2;
        if ch.is_ascii_digit() {
            let s = i;
            while i < n && (c[i].is_ascii_alphanumeric() || c[i] == '_' || c[i] == '#') {
                i += 1;
            }
            out.extend(&c[s..i]);
            last = '0';
            continue;
        }
        out.push(ch);
        last = ch;
        i += 1;
    }
    if !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str("END_FUNCTION_BLOCK\n");
    Ok(out)
}

/// Vrai si `n` peut servir de nom de variable : lettre ou _, puis lettres, chiffres ou _, 24 caractères au plus.
pub fn valid_name(n: &str) -> bool {
    let mut ch = n.chars();
    matches!(ch.next(), Some(c) if c.is_ascii_uppercase() || c == '_')
        && n.len() <= 24
        && n.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
        && !is_keyword(n)
}

/// Renomme des variables dans un texte de programme, sans toucher aux commentaires, aux durées (`T#2s`),
/// aux nombres (`16#047F`) ni aux membres (`.Q`, `.%X3`). Les renommages sont appliqués ensemble,
/// donc échanger deux noms fonctionne. Refuse si un nouveau nom est déjà employé ailleurs dans le texte.
pub fn rename_idents(src: &str, pairs: &[(String, String)]) -> Result<(String, usize), String> {
    if src.len() > 16_000 {
        return Err("Programme trop long".to_string());
    }
    if pairs.is_empty() || pairs.len() > 8 {
        return Err("Renommage invalide".to_string());
    }
    for (a, b) in pairs {
        if !valid_name(a) || !valid_name(b) {
            return Err(format!("« {} » n'est pas un nom valide (lettres, chiffres et _, 24 caractères au plus, pas un mot réservé)", b));
        }
    }
    let c: Vec<char> = src.chars().collect();
    let n = c.len();
    // Deux passages : le premier repère les conflits, le second écrit.
    for pass in 0..2 {
        let mut out = String::with_capacity(src.len() + 64);
        let mut count = 0usize;
        let mut i = 0usize;
        let mut last = ' ';
        while i < n {
            let ch = c[i];
            if ch == '/' && i + 1 < n && c[i + 1] == '/' {
                let s = i;
                while i < n && c[i] != '\n' {
                    i += 1;
                }
                out.extend(&c[s..i]);
                continue;
            }
            if ch == '(' && i + 1 < n && c[i + 1] == '*' {
                let s = i;
                i += 2;
                while i + 1 < n && !(c[i] == '*' && c[i + 1] == ')') {
                    i += 1;
                }
                i = (i + 2).min(n);
                out.extend(&c[s..i]);
                continue;
            }
            if ch.is_ascii_digit() {
                let s = i;
                while i < n && (c[i].is_ascii_alphanumeric() || c[i] == '_' || c[i] == '#') {
                    i += 1;
                }
                out.extend(&c[s..i]);
                last = '0';
                continue;
            }
            if ch.is_ascii_alphabetic() || ch == '_' {
                let s = i;
                while i < n && (c[i].is_ascii_alphanumeric() || c[i] == '_') {
                    i += 1;
                }
                let up: String = c[s..i].iter().collect::<String>().to_ascii_uppercase();
                if up == "T" && i < n && c[i] == '#' {
                    i += 1;
                    while i < n && c[i].is_ascii_alphanumeric() {
                        i += 1;
                    }
                    out.extend(&c[s..i]);
                    last = '0';
                    continue;
                }
                let member = last == '.' || last == '%';
                match pairs.iter().find(|(a, _)| *a == up) {
                    Some((_, b)) if !member => {
                        out.push_str(b);
                        count += 1;
                    }
                    _ => {
                        if pass == 0 && !member && pairs.iter().any(|(a, b)| *b == up && !pairs.iter().any(|(a2, _)| a2 == b) && a != b) {
                            return Err(format!("« {} » est déjà utilisé dans le programme : choisissez un autre nom", up));
                        }
                        out.extend(&c[s..i]);
                    }
                }
                last = 'a';
                continue;
            }
            if !ch.is_whitespace() {
                last = ch;
            }
            out.push(ch);
            i += 1;
        }
        if pass == 1 {
            return Ok((out, count));
        }
    }
    unreachable!()
}
