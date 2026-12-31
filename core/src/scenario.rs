//! Scénarios de test : une suite d'actions datées et d'attentes, jouée en accéléré sur une usine
//! neuve (scène + programme), sans affichage. Sert à vérifier un programme, le sien ou celui proposé
//! par une IA, et à comparer deux programmes sur le même scénario.
//!
//! Format (une instruction par ligne, `//` pour un commentaire) :
//! ```text
//! durée 30 s
//! à 0,5 s : appuie BP_MARCHE pendant 0,3 s
//! à 2 s : NIVEAU = 500            // entrée numérique, potentiomètre, mémoire (une fois)
//! à 2 s : maintenir MARCHE = 1    // mémoire réécrite à chaque cycle
//! à 3 s : forcer S2 = 1           // entrée ou sortie forcée
//! à 4 s : relâcher S2
//! à 5 s : vérifier H1 = 1
//! attendre M1 = 1 avant 1 s
//! jamais V1 = 1 et M1 = 0
//! toujours perdues = 0
//! à la fin : triées >= 5
//! ```
//! Conditions : `NOM op VALEUR` avec op parmi `= <> < > <= >=`, NOM une entrée, une sortie, une variable
//! interne (BOOL, INT, `T1.Q`, `T1.ET`, `C1.CV`, `DB_LIGNE.MODE`...) ou un compteur de l'usine (`triées`, `perdues`,
//! `palettes`, et `alarmes` : combien sont dans la liste de l'écran). `appuie` agit aussi sur un bouton de l'écran
//! opérateur (le nom de sa variable), et `à 5 s : acquitter` acquitte toutes les alarmes.

use crate::world::{World, CYCLE_MS};

const MAX_LINES: usize = 200;
const MAX_TIME_MS: i64 = 600_000;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Op {
    Eq,
    Ne,
    Lt,
    Gt,
    Le,
    Ge,
}

#[derive(Clone, Debug)]
struct Cond {
    name: String,
    op: Op,
    val: i32,
}

#[derive(Clone, Debug)]
enum Act {
    Press(String, i64),
    Set(String, i32, i64),
    Hold(String, i32),
    Force(String, i32),
    Release(String),
    /// Acquitter toutes les alarmes de l'écran
    Ack,
    Check(Vec<Cond>),
}

#[derive(Clone, Debug)]
enum Rule {
    At(i64, Act),
    Wait(Vec<Cond>, i64),
    Never(Vec<Cond>),
    Always(Vec<Cond>),
    End(Vec<Cond>),
}

pub struct Scenario {
    rules: Vec<(u32, Rule)>,
    duration: i64,
}

/// Résultat d'une ligne du scénario.
pub struct Line {
    pub line: u32,
    pub ok: bool,
    pub text: String,
}

pub struct Report {
    pub lines: Vec<Line>,
    /// Valeurs des sorties à chaque cycle (pour comparer deux programmes)
    pub trace: Vec<Vec<i32>>,
}

impl Report {
    pub fn passed(&self) -> bool {
        self.lines.iter().all(|l| l.ok)
    }
    pub fn text(&self) -> String {
        let n = self.lines.len();
        let ok = self.lines.iter().filter(|l| l.ok).count();
        let mut s = format!("Scénario : {} sur {} vérification{} réussie{}.\n", ok, n, if n > 1 { "s" } else { "" }, if ok > 1 { "s" } else { "" });
        for l in self.lines.iter() {
            s.push_str(&format!("{}\tligne {}\t{}\n", if l.ok { "réussi" } else { "échoué" }, l.line, l.text));
        }
        s
    }
}

fn err<T>(line: u32, msg: &str) -> Result<T, String> {
    Err(format!("Scénario, ligne {} : {}", line, msg))
}

/// Une durée : « 1,5 s », « 1.5 s », « 300 ms », « 2 min ». Renvoie des millisecondes.
fn time(words: &[&str], line: u32) -> Result<(i64, usize), String> {
    let n = words.first().copied().unwrap_or("").replace(',', ".");
    let v: f64 = match n.parse::<f64>() {
        Ok(v) if v.is_finite() && v >= 0.0 => v,
        _ => return err(line, "durée attendue, par exemple 1,5 s ou 300 ms"),
    };
    let (mul, used) = match words.get(1).copied() {
        Some("s") => (1000.0, 2),
        Some("ms") => (1.0, 2),
        Some("min") => (60_000.0, 2),
        _ => return err(line, "unité attendue après le nombre : s, ms ou min"),
    };
    let ms = (v * mul).round() as i64;
    if ms > MAX_TIME_MS {
        return err(line, "dix minutes au plus");
    }
    Ok((ms, used))
}

fn value(w: &str, line: u32) -> Result<i32, String> {
    match w.to_ascii_uppercase().as_str() {
        "TRUE" | "VRAI" => return Ok(1),
        "FALSE" | "FAUX" => return Ok(0),
        _ => {}
    }
    match w.parse::<i32>() {
        Ok(v) if (-32768..=65535).contains(&v) => Ok(v),
        _ => err(line, "valeur attendue : un nombre entier, TRUE ou FALSE"),
    }
}

fn name(w: &str, line: u32) -> Result<String, String> {
    let ok = !w.is_empty() && w.len() <= crate::MAX_NAME && w.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || "éè".contains(c));
    if ok {
        Ok(w.to_string())
    } else {
        err(line, "nom de signal ou de variable attendu")
    }
}

/// Conditions reliées par « et ».
fn conds(words: &[&str], line: u32) -> Result<Vec<Cond>, String> {
    let mut out = Vec::new();
    let mut i = 0;
    loop {
        if words.len() < i + 3 {
            return err(line, "condition attendue : NOM = VALEUR (ou <>, <, >, <=, >=)");
        }
        let op = match words[i + 1] {
            "=" => Op::Eq,
            "<>" => Op::Ne,
            "<" => Op::Lt,
            ">" => Op::Gt,
            "<=" => Op::Le,
            ">=" => Op::Ge,
            _ => return err(line, "comparaison attendue : =, <>, <, >, <= ou >="),
        };
        out.push(Cond { name: name(words[i], line)?, op, val: value(words[i + 2], line)? });
        i += 3;
        if i == words.len() {
            break;
        }
        if words[i] != "et" || out.len() >= 4 {
            return err(line, "les conditions se relient par « et » (quatre au plus)");
        }
        i += 1;
    }
    Ok(out)
}

/// Découpe une ligne en mots ; « = », « <= »... deviennent des mots même collés.
fn words(l: &str) -> Vec<String> {
    let mut s = String::new();
    let c: Vec<char> = l.chars().collect();
    let mut i = 0;
    while i < c.len() {
        let two: String = c[i..(i + 2).min(c.len())].iter().collect();
        if two == "<=" || two == ">=" || two == "<>" {
            s.push(' ');
            s.push_str(&two);
            s.push(' ');
            i += 2;
            continue;
        }
        if c[i] == '=' || c[i] == '<' || c[i] == '>' || c[i] == ':' {
            s.push(' ');
            s.push(c[i]);
            s.push(' ');
        } else {
            s.push(c[i]);
        }
        i += 1;
    }
    s.split_whitespace().map(|w| w.to_string()).collect()
}

impl Scenario {
    pub fn parse(text: &str) -> Result<Scenario, String> {
        if text.len() > 16_000 {
            return Err("Scénario trop long.".to_string());
        }
        let mut rules = Vec::new();
        let mut duration = -1i64;
        let mut last = 0i64;
        for (k, raw) in text.lines().enumerate() {
            let line = (k + 1) as u32;
            let l = raw.split("//").next().unwrap_or("").trim();
            if l.is_empty() {
                continue;
            }
            if rules.len() >= MAX_LINES {
                return err(line, "deux cents instructions au plus");
            }
            let ws = words(l);
            let w: Vec<&str> = ws.iter().map(|s| s.as_str()).collect();
            let low: Vec<String> = w.iter().map(|s| s.to_lowercase()).collect();
            match low[0].as_str() {
                "durée" | "duree" => {
                    let (t, u) = time(&w[1..], line)?;
                    if w.len() != 1 + u || t == 0 {
                        return err(line, "la durée s'écrit : durée 30 s");
                    }
                    duration = t;
                }
                "attendre" => {
                    let p = match low.iter().position(|x| x == "avant") {
                        Some(p) => p,
                        None => return err(line, "s'écrit : attendre NOM = VALEUR avant 2 s"),
                    };
                    let (t, u) = time(&w[p + 1..], line)?;
                    if w.len() != p + 1 + u {
                        return err(line, "rien n'est attendu après la durée");
                    }
                    last = last.max(t);
                    rules.push((line, Rule::Wait(conds(&w[1..p], line)?, t)));
                }
                "jamais" => rules.push((line, Rule::Never(conds(&w[1..], line)?))),
                "toujours" => rules.push((line, Rule::Always(conds(&w[1..], line)?))),
                "à" | "a" if low.get(1).map(|s| s == "la").unwrap_or(false) => {
                    if low.get(2).map(|s| s.as_str()) != Some("fin") || w.get(3) != Some(&":") {
                        return err(line, "s'écrit : à la fin : triées >= 5");
                    }
                    rules.push((line, Rule::End(conds(&w[4..], line)?)));
                }
                "à" | "a" => {
                    let (t, u) = time(&w[1..], line)?;
                    let r = &w[1 + u..];
                    let rl = &low[1 + u..];
                    if r.first() != Some(&":") || r.len() < 2 {
                        return err(line, "s'écrit : à 2 s : action");
                    }
                    let (a, b) = (&r[1..], &rl[1..]);
                    let act = match b[0].as_str() {
                        "appuie" => {
                            let n = name(a.get(1).copied().unwrap_or(""), line)?;
                            let d = if a.len() > 2 {
                                if b[2] != "pendant" {
                                    return err(line, "s'écrit : appuie BP pendant 0,5 s");
                                }
                                let (d, u2) = time(&a[3..], line)?;
                                if a.len() != 3 + u2 {
                                    return err(line, "rien n'est attendu après la durée");
                                }
                                d
                            } else {
                                200
                            };
                            last = last.max(t + d);
                            Act::Press(n, d)
                        }
                        "acquitter" if a.len() == 1 => Act::Ack,
                        "vérifier" | "verifier" => Act::Check(conds(&a[1..], line)?),
                        "relâcher" | "relacher" => {
                            if a.len() != 2 {
                                return err(line, "s'écrit : relâcher NOM");
                            }
                            Act::Release(name(a[1], line)?)
                        }
                        "maintenir" | "forcer" => {
                            if a.len() != 4 || a[2] != "=" {
                                return err(line, "s'écrit : maintenir NOM = VALEUR (ou forcer NOM = VALEUR)");
                            }
                            let (n, v) = (name(a[1], line)?, value(a[3], line)?);
                            if b[0] == "forcer" { Act::Force(n, v) } else { Act::Hold(n, v) }
                        }
                        _ => {
                            if a.len() < 3 || a[1] != "=" {
                                return err(line, "action attendue : appuie, NOM = VALEUR, maintenir, forcer, relâcher, acquitter ou vérifier");
                            }
                            let (n, v) = (name(a[0], line)?, value(a[2], line)?);
                            let d = if a.len() > 3 {
                                if b[3] != "pendant" {
                                    return err(line, "s'écrit : NOM = VALEUR pendant 2 s");
                                }
                                let (d, u2) = time(&a[4..], line)?;
                                if a.len() != 4 + u2 {
                                    return err(line, "rien n'est attendu après la durée");
                                }
                                d
                            } else {
                                -1
                            };
                            if d > 0 {
                                last = last.max(t + d);
                            }
                            Act::Set(n, v, d)
                        }
                    };
                    last = last.max(t);
                    rules.push((line, Rule::At(t, act)));
                }
                _ => return err(line, "instruction inconnue : durée, à, attendre, jamais, toujours ou à la fin"),
            }
        }
        if rules.is_empty() {
            return Err("Le scénario est vide.".to_string());
        }
        if duration < 0 {
            duration = (last + 5000).min(MAX_TIME_MS);
        }
        Ok(Scenario { rules, duration })
    }

    /// Joue le scénario sur une usine neuve. Le monde du site n'est pas touché.
    pub fn run(&self, scene: &str, prog: &str) -> Result<Report, String> {
        let mut w = World::new();
        w.load_scene(scene)?;
        w.load(prog)?;
        // Vérifie les noms une fois, avant de jouer
        for (line, r) in self.rules.iter() {
            let cs: Vec<&Cond> = match r {
                Rule::Wait(c, _) | Rule::Never(c) | Rule::Always(c) | Rule::End(c) | Rule::At(_, Act::Check(c)) => c.iter().collect(),
                _ => Vec::new(),
            };
            for c in cs {
                if w.value_of(&c.name).is_none() {
                    return err(*line, &format!("{} n'est ni un signal de la scène, ni une variable du programme, ni triées, perdues, palettes ou alarmes", c.name));
                }
            }
        }
        w.set_run(true);
        let outs: Vec<usize> = (0..w.lay.io.len()).filter(|i| !w.lay.io[*i].input).collect();
        let n_rules = self.rules.len();
        // État par règle : réussite (None : pas encore décidé) et texte
        let mut res: Vec<Option<(bool, String)>> = vec![None; n_rules];
        let mut releases: Vec<(i64, Act)> = Vec::new();
        let mut trace = Vec::new();
        let cycles = self.duration / CYCLE_MS as i64;
        let holds = |c: &[Cond], w: &World| c.iter().all(|c| test(c, w));
        let desc = |c: &[Cond]| c.iter().map(|c| format!("{} {} {}", c.name, op_txt(c.op), c.val)).collect::<Vec<_>>().join(" et ");
        for cyc in 0..=cycles {
            let t = cyc * CYCLE_MS as i64;
            // Actions de ce moment (et fins d'appui)
            let mut due: Vec<Act> = Vec::new();
            releases.retain(|(tr, a)| {
                if *tr <= t {
                    due.push(a.clone());
                    false
                } else {
                    true
                }
            });
            for (k, (line, r)) in self.rules.iter().enumerate() {
                if let Rule::At(ta, a) = r {
                    if *ta == t || (*ta > t - CYCLE_MS as i64 && *ta < t) {
                        if let Act::Check(c) = a {
                            continue_check(&mut res[k], holds(c, &w), &desc(c), t);
                            continue;
                        }
                        if let Err(e) = apply(&mut w, a, *line, t, &mut releases) {
                            res[k] = Some((false, e));
                        } else if res[k].is_none() {
                            res[k] = Some((true, format!("action faite à {}", t_txt(t))));
                        }
                    }
                }
            }
            for a in due {
                let _ = apply(&mut w, &a, 0, t, &mut releases);
            }
            // Attentes et règles permanentes, sur l'état de ce cycle
            for (k, (_, r)) in self.rules.iter().enumerate() {
                match r {
                    Rule::Wait(c, tmax) if res[k].is_none() => {
                        if holds(c, &w) {
                            res[k] = Some((true, format!("{} à {} (avant {})", desc(c), t_txt(t), t_txt(*tmax))));
                        } else if t >= *tmax {
                            res[k] = Some((false, format!("{} n'est pas arrivé avant {}", desc(c), t_txt(*tmax))));
                        }
                    }
                    Rule::Never(c) if res[k].is_none() && holds(c, &w) => res[k] = Some((false, format!("{} à {}", desc(c), t_txt(t)))),
                    Rule::Always(c) if res[k].is_none() && !holds(c, &w) => res[k] = Some((false, format!("{} faux à {}", desc(c), t_txt(t)))),
                    _ => {}
                }
            }
            trace.push(outs.iter().map(|&i| w.value_of(&w.lay.io[i].name).unwrap_or(0)).collect());
            if cyc < cycles {
                w.step(CYCLE_MS as f32);
            }
            if w.error.is_some() {
                let e = w.error.clone().unwrap_or_default();
                return Ok(Report { lines: vec![Line { line: 0, ok: false, text: format!("{} (à {})", e, t_txt(t)) }], trace });
            }
        }
        let mut lines = Vec::new();
        for (k, (line, r)) in self.rules.iter().enumerate() {
            let (ok, text) = match (&res[k], r) {
                (Some(x), _) => x.clone(),
                (None, Rule::Never(c)) => (true, format!("jamais {} : respecté", desc(c))),
                (None, Rule::Always(c)) => (true, format!("toujours {} : respecté", desc(c))),
                (None, Rule::End(c)) => {
                    if holds(c, &w) {
                        (true, format!("à la fin : {}", desc(c)))
                    } else {
                        let got = c.iter().map(|c| format!("{} = {}", c.name, w.value_of(&c.name).unwrap_or(0))).collect::<Vec<_>>().join(", ");
                        (false, format!("à la fin : attendu {}, obtenu {}", desc(c), got))
                    }
                }
                (None, Rule::Wait(c, tmax)) => (false, format!("{} n'est pas arrivé avant {}", desc(c), t_txt(*tmax))),
                (None, _) => (false, "pas joué : après la fin du scénario".to_string()),
            };
            // Une action réussie n'est pas une vérification : seules ses erreurs s'affichent.
            if ok && matches!(r, Rule::At(_, a) if !matches!(a, Act::Check(_))) {
                continue;
            }
            lines.push(Line { line: *line, ok, text });
        }
        Ok(Report { lines, trace })
    }
}

fn continue_check(r: &mut Option<(bool, String)>, ok: bool, d: &str, t: i64) {
    if r.is_none() {
        *r = Some((ok, if ok { format!("{} à {}", d, t_txt(t)) } else { format!("{} faux à {}", d, t_txt(t)) }));
    }
}

fn op_txt(o: Op) -> &'static str {
    match o {
        Op::Eq => "=",
        Op::Ne => "<>",
        Op::Lt => "<",
        Op::Gt => ">",
        Op::Le => "<=",
        Op::Ge => ">=",
    }
}

fn t_txt(ms: i64) -> String {
    let s = format!("{:.2}", ms as f64 / 1000.0).replace('.', ",");
    format!("{} s", s)
}

fn test(c: &Cond, w: &World) -> bool {
    let v = w.value_of(&c.name).unwrap_or(i32::MIN);
    match c.op {
        Op::Eq => v == c.val,
        Op::Ne => v != c.val,
        Op::Lt => v < c.val,
        Op::Gt => v > c.val,
        Op::Le => v <= c.val,
        Op::Ge => v >= c.val,
    }
}

/// Applique une action. Les appuis et les valeurs « pendant » programment leur fin dans `rel`.
fn apply(w: &mut World, a: &Act, line: u32, t: i64, rel: &mut Vec<(i64, Act)>) -> Result<(), String> {
    let bad = |m: String| if line > 0 { format!("ligne {} : {}", line, m) } else { m };
    match a {
        Act::Press(n, d) => {
            if let Some(k) = w.button_index(n) {
                w.set_button(k, true);
            } else {
                let k = w.hmi_button(n).ok_or_else(|| bad(format!("{} n'est pas un bouton du pupitre ou de l'écran", n)))?;
                if !w.hmi_set(k, 1) {
                    return Err(bad(format!("la variable {} de ce bouton n'existe pas dans le programme", n)));
                }
            }
            rel.push((t + d.max(&(CYCLE_MS as i64)), Act::Set(n.clone(), 0, -1)));
            Ok(())
        }
        Act::Set(n, v, d) => {
            if let Some(k) = w.button_index(n) {
                w.set_button(k, *v != 0);
            } else if let Some(k) = w.hmi_button(n) {
                w.hmi_set(k, (*v != 0) as i32);
            } else if let Some(k) = w.pot_index(n) {
                w.set_analog(k, *v);
            } else if let Some(i) = w.io_index(&n.to_ascii_uppercase()) {
                if !w.lay.io[i].input {
                    return Err(bad(format!("{} est une sortie : le programme l'écrit (utilisez « forcer »)", n)));
                }
                if w.lay.io[i].int {
                    w.set_force_int(i, true, *v);
                } else {
                    w.set_force(i, if *v != 0 { 2 } else { 1 });
                }
                if *d > 0 {
                    rel.push((t + d, Act::Release(n.clone())));
                }
                return Ok(());
            } else {
                w.write_var(n, &v.to_string(), false).map_err(&bad)?;
            }
            if *d > 0 {
                rel.push((t + d, Act::Set(n.clone(), 0, -1)));
            }
            Ok(())
        }
        Act::Hold(n, v) => w.write_var(n, &v.to_string(), true).map(|_| ()).map_err(&bad),
        Act::Force(n, v) => {
            let i = w.io_index(&n.to_ascii_uppercase()).ok_or_else(|| bad(format!("{} n'est pas une entrée ou une sortie de la scène", n)))?;
            if w.lay.io[i].int {
                w.set_force_int(i, true, *v);
            } else {
                w.set_force(i, if *v != 0 { 2 } else { 1 });
            }
            Ok(())
        }
        Act::Release(n) => {
            if let Some(i) = w.io_index(&n.to_ascii_uppercase()) {
                if w.lay.io[i].int {
                    w.set_force_int(i, false, 0);
                } else {
                    w.set_force(i, 0);
                }
            } else {
                w.release_var(n);
            }
            Ok(())
        }
        Act::Ack => {
            w.hmi_ack(None);
            Ok(())
        }
        Act::Check(_) => Ok(()),
    }
}

/// Joue le même scénario avec deux programmes et liste les premières différences de sorties.
pub fn compare(scene: &str, a: &str, b: &str, scen: &Scenario) -> Result<String, String> {
    let ra = scen.run(scene, a).map_err(|e| format!("Programme A : {}", e))?;
    let rb = scen.run(scene, b).map_err(|e| format!("Programme B : {}", e))?;
    let mut w = World::new();
    w.load_scene(scene)?;
    let outs: Vec<String> = w.lay.io.iter().filter(|d| !d.input).map(|d| d.name.clone()).collect();
    let mut diffs = Vec::new();
    let mut shown = vec![false; outs.len()];
    for (cyc, (x, y)) in ra.trace.iter().zip(rb.trace.iter()).enumerate() {
        for (k, (va, vb)) in x.iter().zip(y.iter()).enumerate() {
            if va != vb && !shown[k] && diffs.len() < 12 {
                shown[k] = true;
                diffs.push(format!("{}\t{}\tA = {}, B = {}", t_txt(cyc as i64 * CYCLE_MS as i64), outs[k], va, vb));
            }
        }
    }
    let mut s = format!(
        "Programme A : {} · Programme B : {}\n",
        if ra.passed() { "scénario réussi" } else { "scénario échoué" },
        if rb.passed() { "scénario réussi" } else { "scénario échoué" }
    );
    if diffs.is_empty() {
        s.push_str("Aucune différence de sorties pendant le scénario.\n");
    } else {
        s.push_str("Premières différences (instant, sortie, valeurs) :\n");
        for d in diffs {
            s.push_str(&d);
            s.push('\n');
        }
    }
    Ok(s)
}
