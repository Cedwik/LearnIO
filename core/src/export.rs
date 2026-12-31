//! Export du programme vers un fichier source SCL lisible par TIA Portal.
//!
//! Le texte produit n'est jamais exécuté ici : c'est un fichier à importer à la main.
//! Le programme est d'abord compilé, donc seul un programme valide est exporté.

use crate::plc::{compile, is_keyword, outline, Field, FieldTy, Kind, Lit, MAX_SRC};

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

/// Remplace les adresses absolues (%M2.1, %I0.0...) par le nom de leur variable, hors commentaires.
fn names_for_addresses(src: &str, io: &[(String, bool, bool)], plan: &crate::plc::Outline) -> String {
    let mut map: Vec<(String, String)> = addresses(io).into_iter().zip(io.iter().map(|d| d.0.clone())).collect();
    map.extend(plan.addrs.iter().map(|(n, a)| (a.clone(), n.clone())));
    let c: Vec<char> = src.chars().collect();
    let n = c.len();
    let mut out = String::with_capacity(src.len());
    let mut i = 0;
    while i < n {
        if c[i] == '/' && i + 1 < n && c[i + 1] == '/' {
            while i < n && c[i] != '\n' {
                out.push(c[i]);
                i += 1;
            }
            continue;
        }
        if c[i] == '(' && i + 1 < n && c[i + 1] == '*' {
            let s = i;
            i += 2;
            while i + 1 < n && !(c[i] == '*' && c[i + 1] == ')') {
                i += 1;
            }
            i = (i + 2).min(n);
            out.extend(&c[s..i]);
            continue;
        }
        if c[i] == '%' && i + 1 < n && "IQMiqm".contains(c[i + 1]) {
            let mut j = i + 2;
            while j < n && (c[j].is_ascii_alphanumeric() || (c[j] == '.' && j + 1 < n && c[j + 1].is_ascii_digit())) {
                j += 1;
            }
            let a: String = c[i..j].iter().collect::<String>().to_ascii_uppercase();
            if let Some((_, name)) = map.iter().find(|(x, _)| *x == a) {
                out.push_str(name);
                i = j;
                continue;
            }
        }
        out.push(c[i]);
        i += 1;
    }
    out
}

pub fn export_scl(src: &str, io: &[(String, bool, bool)]) -> Result<String, String> {
    let p = compile(src, io)?;
    let plan = outline(src)?;
    let named = names_for_addresses(src, io, &plan);
    let src = named.as_str();
    if !plan.blocks.is_empty() || !plan.types.is_empty() || !plan.dbs.is_empty() {
        return export_blocks(src, io, &plan);
    }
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
            Kind::MemInt => format!("      {} : Int;\n", v.name),
            Kind::MemDint => format!("      {} : DInt;\n", v.name),
            Kind::Ton => format!("      {} {{InstructionName := 'TON_TIME'; LibVersion := '1.0'}} : TON_TIME;\n", v.name),
            Kind::Rtrig => format!("      {} {{InstructionName := 'R_TRIG'; LibVersion := '1.0'}} : R_TRIG;\n", v.name),
            Kind::Tof => format!("      {} {{InstructionName := 'TOF_TIME'; LibVersion := '1.0'}} : TOF_TIME;\n", v.name),
            Kind::Ftrig => format!("      {} {{InstructionName := 'F_TRIG'; LibVersion := '1.0'}} : F_TRIG;\n", v.name),
            Kind::Ctu => format!("      {} {{InstructionName := 'CTU_INT'; LibVersion := '1.0'}} : CTU_INT;\n", v.name),
            Kind::Ctd => format!("      {} {{InstructionName := 'CTD_INT'; LibVersion := '1.0'}} : CTD_INT;\n", v.name),
            Kind::Tp => format!("      {} {{InstructionName := 'TP_TIME'; LibVersion := '1.0'}} : TP_TIME;\n", v.name),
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
        // Noms écrits à la façon TIA (#locale, "globale") : les guillemets et le # sont remis par le renommage
        if ch == '"' || (ch == '#' && i + 1 < n && (c[i + 1].is_ascii_alphabetic() || c[i + 1] == '_')) {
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
    if src.len() > MAX_SRC {
        return Err("Programme trop long".to_string());
    }
    if pairs.is_empty() || pairs.len() > 8 {
        return Err("Renommage invalide".to_string());
    }
    for (a, b) in pairs {
        // L'ancien nom d'abord : c'est lui qui ne se renomme pas, pas le nouveau qui est mal choisi.
        if a.contains('#') {
            return Err(format!("« {} » est une variable temporaire d'un bloc : elle se renomme dans l'interface de ce bloc", a));
        }
        if a.contains('.') {
            return Err(format!("« {} » est une donnée d'un bloc : renommez-la dans l'interface du bloc, ou renommez l'instance", a));
        }
        if !valid_name(a) {
            return Err(format!("« {} » ne se renomme pas", a));
        }
        if !valid_name(b) {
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
        // Dans un type ou un bloc de données, les noms de champs ne sont pas des variables : seuls le nom du bloc (juste
        // après TYPE ou DATA_BLOCK) et le nom d'un type (après « : ») se renomment. `zone` : mot de fin de la définition.
        let mut zone: Option<&str> = None;
        let mut head = false;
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
                if zone.is_none() && last != '.' && is_data_def(&c, &up, i) {
                    zone = Some(if up == "TYPE" { "END_TYPE" } else { "END_DATA_BLOCK" });
                    head = true;
                    out.extend(&c[s..i]);
                    last = 'a';
                    continue;
                }
                if zone == Some(up.as_str()) {
                    zone = None;
                }
                let field = zone.is_some() && !head && last != ':';
                head = false;
                let member = last == '.' || last == '%' || field;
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

/// Valeur de départ à la façon TIA, d'après le type écrit.
fn tia_lit(ty: &str, v: Lit) -> String {
    match v {
        Lit::B(b) => if b { "TRUE" } else { "FALSE" }.to_string(),
        Lit::I(n) if ty == "BOOL" => if n != 0 { "TRUE" } else { "FALSE" }.to_string(),
        Lit::I(n) if ty == "TIME" => format!("T#{}ms", n),
        Lit::I(n) => n.to_string(),
    }
}

/// Champs d'un type de données ou d'un bloc de données, avec leurs valeurs de départ.
fn tia_fields(out: &mut String, fields: &[Field], names: &[String], pad: usize) {
    for f in fields {
        let sp = " ".repeat(pad);
        match &f.ty {
            FieldTy::Struct(inner) => {
                out.push_str(&format!("{}{} : Struct\n", sp, f.name));
                tia_fields(out, inner, names, pad + 3);
                out.push_str(&format!("{}END_STRUCT;\n", sp));
            }
            FieldTy::Name(t) => out.push_str(&format!("{}{}\n", sp, tia_decl_init(&f.name, t, names, f.init))),
        }
    }
}

/// Déclaration avec sa valeur de départ éventuelle.
fn tia_decl_init(name: &str, ty: &str, blocks: &[String], init: Option<Lit>) -> String {
    let d = tia_decl(name, ty, blocks);
    match init {
        Some(v) => format!("{} := {};", d.trim_end_matches(';'), tia_lit(ty, v)),
        None => d,
    }
}

/// Type Learn I/O → type TIA, pour une déclaration. `blocks` : noms des FB et des types de données.
fn tia_decl(name: &str, ty: &str, blocks: &[String]) -> String {
    let lib = |t: &str| format!("{} {{InstructionName := '{}'; LibVersion := '1.0'}} : {};", name, t, t);
    match ty {
        "BOOL" => format!("{} : Bool;", name),
        "INT" => format!("{} : Int;", name),
        "DINT" => format!("{} : DInt;", name),
        "TIME" => format!("{} : Time;", name),
        "TON" => lib("TON_TIME"),
        "TOF" => lib("TOF_TIME"),
        "TP" => lib("TP_TIME"),
        "R_TRIG" => lib("R_TRIG"),
        "F_TRIG" => lib("F_TRIG"),
        "CTU" => lib("CTU_INT"),
        "CTD" => lib("CTD_INT"),
        t if blocks.iter().any(|b| b == t) => format!("{} : \"{}\";", name, t),
        t => format!("{} : {};", name, t),
    }
}

/// Recopie un morceau de code en renommant chaque nom à la façon TIA (`map` reçoit le nom en majuscules).
/// Les commentaires, durées et nombres sont gardés ; un nom suivi de « := » ou « => » juste après « ( » ou « , »
/// est un paramètre formel d'appel, laissé tel quel.
fn copy_code(c: &[char], i0: usize, i1: usize, map: &dyn Fn(&str) -> String) -> String {
    let mut out = String::new();
    let mut i = i0;
    let mut last = ' ';
    while i < i1 {
        let ch = c[i];
        if ch == '/' && i + 1 < i1 && c[i + 1] == '/' {
            let s = i;
            while i < i1 && c[i] != '\n' {
                i += 1;
            }
            out.extend(&c[s..i]);
            continue;
        }
        if ch == '(' && i + 1 < i1 && c[i + 1] == '*' {
            let s = i;
            i += 2;
            while i + 1 < i1 && !(c[i] == '*' && c[i + 1] == ')') {
                i += 1;
            }
            i = (i + 2).min(i1);
            out.extend(&c[s..i]);
            continue;
        }
        if ch == '"' {
            i += 1;
            continue; // les guillemets sont remis par le renommage
        }
        if ch == '#' && i + 1 < i1 && (c[i + 1].is_ascii_alphabetic() || c[i + 1] == '_') {
            i += 1;
            continue; // idem pour le # des variables locales
        }
        if ch.is_ascii_digit() {
            let s = i;
            while i < i1 && (c[i].is_ascii_alphanumeric() || c[i] == '_' || c[i] == '#') {
                i += 1;
            }
            out.extend(&c[s..i]);
            last = '0';
            continue;
        }
        if ch.is_ascii_alphabetic() || ch == '_' {
            let s = i;
            while i < i1 && (c[i].is_ascii_alphanumeric() || c[i] == '_') {
                i += 1;
            }
            let up: String = c[s..i].iter().collect::<String>().to_ascii_uppercase();
            if up == "T" && i < i1 && c[i] == '#' {
                i += 1;
                while i < i1 && c[i].is_ascii_alphanumeric() {
                    i += 1;
                }
                out.push_str("T#");
                out.extend(&c[s + 2..i]);
                last = '0';
                continue;
            }
            let mut j = i;
            while j < i1 && (c[j] == ' ' || c[j] == '\t' || c[j] == '"') {
                j += 1;
            }
            let formal = (last == '(' || last == ',') && j + 1 < i1 && ((c[j] == ':' && c[j + 1] == '=') || (c[j] == '=' && c[j + 1] == '>'));
            if last == '.' || last == '%' || formal || is_keyword(&up) {
                out.push_str(&up);
            } else {
                out.push_str(&map(&up));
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
    out
}

/// Vrai si le mot `wd`, qui finit à la position `e`, ouvre un type ou un bloc de données : il est suivi d'un nom.
/// (« TYPE » reste permis comme nom de variable : même règle que l'analyse du programme.)
fn is_data_def(c: &[char], wd: &str, e: usize) -> bool {
    if wd != "TYPE" && wd != "DATA_BLOCK" {
        return false;
    }
    let mut k = e;
    while k < c.len() && c[k].is_whitespace() {
        k += 1;
    }
    if k < c.len() && c[k] == '"' {
        return true;
    }
    let s = k;
    while k < c.len() && (c[k].is_ascii_alphanumeric() || c[k] == '_') {
        k += 1;
    }
    k > s && !c[s].is_ascii_digit() && !is_keyword(&c[s..k].iter().collect::<String>().to_ascii_uppercase())
}

/// Un bloc de données, prêt pour TIA.
fn write_db(out: &mut String, d: &crate::plc::DbDef, names: &[String]) {
    out.push_str(&format!("DATA_BLOCK \"{}\"\n{{ S7_Optimized_Access := 'TRUE' }}\nVERSION : 0.1\nNON_RETAIN\n", d.name));
    match &d.of {
        Some(t) => out.push_str(&format!("\"{}\"\n", t)),
        None => {
            out.push_str("   VAR\n");
            tia_fields(out, &d.fields, names, 6);
            out.push_str("   END_VAR\n");
        }
    }
    out.push_str("BEGIN\n");
    for (path, v, _) in &d.sets {
        // Le type du champ n'est pas relu ici : TIA accepte un nombre de millisecondes sans unité seulement pour un entier,
        // la durée est donc écrite avec la sienne quand le champ est déclaré TIME dans ce bloc.
        let time = d.fields.iter().any(|f| f.name == *path && matches!(&f.ty, FieldTy::Name(t) if t == "TIME"));
        out.push_str(&format!("   {} := {};\n", path, tia_lit(if time { "TIME" } else { "" }, *v)));
    }
    out.push_str("END_DATA_BLOCK\n\n");
}

/// Export d'un programme en blocs : chaque FC et FB devient un bloc TIA, les mémentos vont dans un DB global
/// « LearnIO_Donnees », chaque instance globale de FB dans son DB d'instance, et le programme cyclique dans l'OB « Main ».
fn export_blocks(src: &str, io: &[(String, bool, bool)], plan: &crate::plc::Outline) -> Result<String, String> {
    let c: Vec<char> = src.chars().collect();
    let n = c.len();
    let mut bnames: Vec<String> = plan.blocks.iter().map(|b| b.0.clone()).collect();
    bnames.extend(plan.types.iter().map(|t| t.0.clone()));
    bnames.extend(plan.dbs.iter().map(|d| d.name.clone()));
    let bnames = bnames;
    let fbs: Vec<&String> = plan.blocks.iter().filter(|b| b.1 == "FB").map(|b| &b.0).collect();
    let insts: Vec<&(String, String)> = plan.globals.iter().filter(|g| fbs.contains(&&g.1)).collect();
    let mems: Vec<&(String, String)> = plan.globals.iter().filter(|g| !fbs.contains(&&g.1)).collect();
    let is_io = |w: &str| io.iter().any(|d| d.0 == w);
    let glob = |w: &str| -> Option<String> {
        if is_io(w) || bnames.iter().any(|b| b == w) || insts.iter().any(|g| g.0 == w) {
            Some(format!("\"{}\"", w))
        } else if mems.iter().any(|g| g.0 == w) {
            Some(format!("\"LearnIO_Donnees\".{}", w))
        } else {
            None
        }
    };
    let mut out = String::with_capacity(src.len() * 2 + 4096);
    out.push_str("// Programme exporté de Learn I/O, simulateur d'usine libre.\n");
    out.push_str("// Import dans TIA Portal : « Sources externes » > « Ajouter un nouveau fichier externe »,\n");
    out.push_str("// puis clic droit sur le fichier > « Générer des blocs à partir de la source ».\n//\n");
    out.push_str("// Variables API à créer AVANT la génération (table de variables) :\n");
    let addr = addresses(io);
    let w = io.iter().map(|d| d.0.len()).max().unwrap_or(0);
    for (d, a) in io.iter().zip(addr.iter()) {
        out.push_str(&format!("//   {:<w$}  {:<4}  {}\n", d.0, if d.2 { "Int" } else { "Bool" }, a, w = w));
    }
    out.push_str("//\n// À contrôler après l'import (export non testé sur un automate réel) :\n");
    out.push_str("//  - adaptez les adresses à votre matériel ;\n");
    out.push_str("//  - un calcul entre des Int se fait sur 16 bits dans TIA (dans Learn I/O : sur 32 bits, puis le résultat est rangé\n");
    out.push_str("//    sur 16 bits) : pour une mise à l'échelle comme A * 16384 / 27648, convertissez d'abord avec INT_TO_DINT(...) ;\n");
    out.push_str("//  - le temps écoulé d'une temporisation (.ET) est de type Time dans TIA, pas un nombre de millisecondes ;\n");
    out.push_str("//  - le programme cyclique est mis dans l'OB \"Main\" (OB1).\n\n");

    // Types de données, puis blocs de données globaux : ce qui suit s'en sert
    for (name, fields) in &plan.types {
        out.push_str(&format!("TYPE \"{}\"\nVERSION : 0.1\n   STRUCT\n", name));
        tia_fields(&mut out, fields, &bnames, 6);
        out.push_str("   END_STRUCT;\n\nEND_TYPE\n\n");
    }
    let is_inst = |d: &crate::plc::DbDef| d.of.as_ref().map_or(false, |t| fbs.contains(&t));
    for d in plan.dbs.iter().filter(|d| !is_inst(d)) {
        write_db(&mut out, d, &bnames);
    }

    // Repérage des zones du texte : blocs (en-tête, corps), VAR globales, instructions hors blocs.
    let mut zones: Vec<(usize, usize, Option<usize>)> = Vec::new(); // (début, fin) d'un corps, bloc
    let mut main = String::new();
    let mut i = 0usize;
    let mut bi = 0usize;
    let word_at = |k: usize| -> (String, usize) {
        let mut e = k;
        while e < n && (c[e].is_ascii_alphanumeric() || c[e] == '_') {
            e += 1;
        }
        (c[k..e].iter().collect::<String>().to_ascii_uppercase(), e)
    };
    let mut top_start = 0usize;
    let mut tops: Vec<(usize, usize)> = Vec::new();
    while i < n {
        let ch = c[i];
        if ch == '/' && i + 1 < n && c[i + 1] == '/' {
            while i < n && c[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if ch == '(' && i + 1 < n && c[i + 1] == '*' {
            i += 2;
            while i + 1 < n && !(c[i] == '*' && c[i + 1] == ')') {
                i += 1;
            }
            i = (i + 2).min(n);
            continue;
        }
        if (ch.is_ascii_alphabetic() || ch == '_') && (i == 0 || !(c[i - 1].is_ascii_alphanumeric() || c[i - 1] == '_' || c[i - 1] == '#')) {
            let (wd, e) = word_at(i);
            let data = is_data_def(&c, &wd, e);
            if data || wd == "VAR" || wd == "FUNCTION" || wd == "FUNCTION_BLOCK" || wd == "ORGANIZATION_BLOCK" {
                if top_start < i {
                    tops.push((top_start, i));
                }
                let end_kw = match wd.as_str() {
                    "VAR" => "END_VAR",
                    "TYPE" => "END_TYPE",
                    "DATA_BLOCK" => "END_DATA_BLOCK",
                    "FUNCTION" => "END_FUNCTION",
                    "FUNCTION_BLOCK" => "END_FUNCTION_BLOCK",
                    _ => "END_ORGANIZATION_BLOCK",
                };
                // Cherche BEGIN (blocs) puis le mot de fin
                let mut k = e;
                let mut body0 = None;
                loop {
                    if k >= n {
                        return Err(format!("« {} » manquant", end_kw));
                    }
                    if c[k] == '/' && k + 1 < n && c[k + 1] == '/' {
                        while k < n && c[k] != '\n' {
                            k += 1;
                        }
                        continue;
                    }
                    if c[k] == '(' && k + 1 < n && c[k + 1] == '*' {
                        k += 2;
                        while k + 1 < n && !(c[k] == '*' && c[k + 1] == ')') {
                            k += 1;
                        }
                        k = (k + 2).min(n);
                        continue;
                    }
                    if (c[k].is_ascii_alphabetic() || c[k] == '_') && !(c[k - 1].is_ascii_alphanumeric() || c[k - 1] == '_' || c[k - 1] == '#') {
                        let (w2, e2) = word_at(k);
                        if w2 == "BEGIN" && body0.is_none() && wd != "VAR" {
                            body0 = Some(e2);
                        }
                        if w2 == end_kw {
                            if wd != "VAR" && !data {
                                zones.push((body0.unwrap_or(e2), k, Some(bi)));
                                bi += 1;
                            }
                            k = e2;
                            break;
                        }
                        k = e2;
                        continue;
                    }
                    k += 1;
                }
                i = k;
                while i < n && (c[i] == ';' || c[i] == ' ' || c[i] == '\t') {
                    i += 1;
                }
                top_start = i;
                continue;
            }
            i = e;
            continue;
        }
        i += 1;
    }
    if top_start < n {
        tops.push((top_start, n));
    }
    // Instructions hors blocs : programme cyclique
    let none: Vec<String> = Vec::new();
    let map_in = |locals: &Vec<String>| {
        let locals = locals.clone();
        move |wd: &str| -> String {
            if locals.iter().any(|l| l == wd) {
                format!("#{}", wd)
            } else {
                glob(wd).unwrap_or_else(|| wd.to_string())
            }
        }
    };
    for (a, b) in &tops {
        let m = map_in(&none);
        main.push_str(copy_code(&c, *a, *b, &m).trim_matches('\n'));
        main.push('\n');
    }
    // Blocs FC et FB
    let mut ob_temps: Vec<(String, String)> = Vec::new();
    for (k, (name, kind, vars)) in plan.blocks.iter().enumerate() {
        let (b0, b1) = match zones.iter().find(|z| z.2 == Some(k)) {
            Some(z) => (z.0, z.1),
            None => continue,
        };
        let locals: Vec<String> = vars.iter().map(|v| v.1.clone()).collect();
        if *kind == "OB" {
            // Tous les OB sont réunis dans l'OB « Main ». Deux variables temporaires de même nom y seraient
            // déclarées deux fois (TIA le refuse) et, pire, partageraient leur valeur : celle du bloc
            // suivant change de nom, dans sa déclaration comme dans son code.
            let mut ren: Vec<(String, String)> = Vec::new();
            for v in vars {
                let mut nm = v.1.clone();
                let mut n = 2;
                while ob_temps.iter().any(|t| t.0 == nm) || (nm != v.1 && locals.iter().any(|l| *l == nm)) {
                    nm = format!("{}_{}", v.1, n);
                    n += 1;
                }
                ob_temps.push((nm.clone(), v.2.clone()));
                ren.push((v.1.clone(), nm));
            }
            for (a, b) in ren.iter().filter(|r| r.0 != r.1) {
                main.push_str(&format!("   // OB \"{}\" : sa variable temporaire {} s'appelle ici {} (le même nom sert déjà plus haut).\n", name, a, b));
            }
            let m = |wd: &str| -> String {
                match ren.iter().find(|r| r.0 == wd) {
                    Some(r) => format!("#{}", r.1),
                    None => glob(wd).unwrap_or_else(|| wd.to_string()),
                }
            };
            main.push_str(copy_code(&c, b0, b1, &m).trim_matches('\n'));
            main.push('\n');
            continue;
        }
        let m = map_in(&locals);
        let body = copy_code(&c, b0, b1, &m);
        let (head, foot) = if *kind == "FC" { (format!("FUNCTION \"{}\" : Void", name), "END_FUNCTION") } else { (format!("FUNCTION_BLOCK \"{}\"", name), "END_FUNCTION_BLOCK") };
        out.push_str(&format!("{}\n{{ S7_Optimized_Access := 'TRUE' }}\nVERSION : 0.1\n", head));
        for sec in ["VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT", "VAR", "VAR_TEMP"] {
            let list: Vec<_> = vars.iter().filter(|v| v.0 == sec).collect();
            if list.is_empty() {
                continue;
            }
            out.push_str(&format!("   {}\n", sec));
            for v in list {
                out.push_str(&format!("      {}\n", tia_decl_init(&v.1, &v.2, &bnames, v.3)));
            }
            out.push_str("   END_VAR\n");
        }
        out.push_str("\nBEGIN\n");
        out.push_str(body.trim_matches('\n'));
        out.push_str(&format!("\n{}\n\n", foot));
    }
    // Données globales et instances
    if !mems.is_empty() {
        out.push_str("DATA_BLOCK \"LearnIO_Donnees\"\n{ S7_Optimized_Access := 'TRUE' }\nVERSION : 0.1\nNON_RETAIN\n   VAR\n");
        for g in &mems {
            out.push_str(&format!("      {}\n", tia_decl(&g.0, &g.1, &bnames)));
        }
        out.push_str("   END_VAR\nBEGIN\nEND_DATA_BLOCK\n\n");
    }
    for g in &insts {
        out.push_str(&format!("DATA_BLOCK \"{}\"\n{{ S7_Optimized_Access := 'TRUE' }}\nVERSION : 0.1\nNON_RETAIN\n\"{}\"\nBEGIN\nEND_DATA_BLOCK\n\n", g.0, g.1));
    }
    for d in plan.dbs.iter().filter(|d| is_inst(d)) {
        write_db(&mut out, d, &bnames);
    }
    out.push_str("ORGANIZATION_BLOCK \"Main\"\n{ S7_Optimized_Access := 'TRUE' }\nVERSION : 0.1\n");
    if !ob_temps.is_empty() {
        out.push_str("   VAR_TEMP\n");
        for (nm, ty) in &ob_temps {
            out.push_str(&format!("      {}\n", tia_decl(nm, ty, &bnames)));
        }
        out.push_str("   END_VAR\n");
    }
    out.push_str("\nBEGIN\n");
    out.push_str(main.trim_matches('\n'));
    out.push_str("\nEND_ORGANIZATION_BLOCK\n");
    Ok(out)
}
