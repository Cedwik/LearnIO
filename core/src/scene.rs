//! La scène : des pièces posées sur une grille, et leur simulation.
//!
//! Repère : x vers l'est, y vers le sud, z vers le haut. Une case fait 1 × 1.
//! La scène est décrite par un petit texte (une pièce par ligne), entièrement
//! vérifié ici avant usage.

use crate::plc::is_keyword;

pub const MAX_SCENE_SRC: usize = 8_000;
pub const MAX_W: usize = 24;
pub const MAX_H: usize = 16;
pub const MAX_IO: usize = 64;
pub const MAX_BOXES: usize = 24;
pub const MAX_PUSH: usize = 16;
pub const MAX_BINS: usize = 16;
const MAX_SRC_PARTS: usize = 8;
const MAX_BTN: usize = 12;
const MAX_LAMP: usize = 12;
const MAX_ANALOG_DESK: usize = 8;
pub const MAX_DRIVES: usize = 8;
pub const MAX_TANKS: usize = 4;
/// Citerne : contenance en litres, débits nominaux en litres par seconde.
pub const TANK_CAP: f32 = 1000.0;
pub const TANK_Q_IN: f32 = 50.0;
pub const TANK_Q_OUT: f32 = 35.0;
/// Sondes de niveau : bas à 10 %, haut à 90 %.
pub const TANK_LOW: f32 = 0.10;
pub const TANK_HIGH: f32 = 0.90;
/// Pleine échelle d'une entrée analogique, comme sur un automate Siemens.
pub const ANALOG_MAX: i32 = 27_648;
/// Consigne de vitesse correspondant à 100 %.
pub const SPEED_100: i32 = 16_384;
/// Portée du capteur laser, en cases (1 case = 1 mètre).
pub const LASER_RANGE: f32 = 5.0;

pub const BELT_SPEED: f32 = 1.2; // cases par seconde
pub const ROD_TIME: f32 = 0.5; // secondes pour une course complète du vérin
pub const ROD_STROKE: f32 = 1.15; // cases

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Dir {
    E,
    S,
    W,
    N,
}

impl Dir {
    pub fn v(self) -> (f32, f32) {
        match self {
            Dir::E => (1.0, 0.0),
            Dir::S => (0.0, 1.0),
            Dir::W => (-1.0, 0.0),
            Dir::N => (0.0, -1.0),
        }
    }
    fn step(self) -> (i32, i32) {
        match self {
            Dir::E => (1, 0),
            Dir::S => (0, 1),
            Dir::W => (-1, 0),
            Dir::N => (0, -1),
        }
    }
    fn parse(s: &str) -> Option<Dir> {
        match s {
            "E" => Some(Dir::E),
            "S" => Some(Dir::S),
            "W" | "O" => Some(Dir::W),
            "N" => Some(Dir::N),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mat {
    Carton,
    Metal,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum SrcKind {
    Carton,
    Metal,
    Mix,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum SensKind {
    Opt,
    Ind,
    /// Laser de distance : valeur analogique
    Las,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Floor {
    Belt { d: Dir, run: usize },
    Src,
    Bin { idx: usize },
    PushBody,
    Tank,
}

#[derive(Clone, Debug)]
pub struct IoDef {
    pub name: String,
    pub input: bool,
    /// sens, las, rentre, sorti, btn, pot, detat, dvit, motor, push, stop, lamp, dcmd, dcons, disp
    pub kind: &'static str,
    /// Vrai pour une valeur numérique (mot), faux pour un tout ou rien.
    pub int: bool,
    /// Numéro de la pièce (dans l'ordre du texte de la scène).
    pub part: usize,
}

/// Une citerne : vannes proportionnelles ou tout ou rien, pompe de vidange, consommation variable.
#[derive(Clone, Copy, Debug)]
pub struct TankDef {
    pub x: i32,
    pub y: i32,
    pub prop: bool,
    pub pump: bool,
    pub conso: bool,
}

#[derive(Clone, Copy, Debug)]
struct Cell {
    x: i32,
    y: i32,
    d: Dir,
}

#[derive(Debug)]
pub struct Layout {
    pub w: usize,
    pub h: usize,
    floor: Vec<Option<Floor>>,
    srcs: Vec<(Cell, SrcKind, u8)>,
    bins: Vec<(i32, i32)>,
    pushers: Vec<Cell>,
    sensors: Vec<(Cell, SensKind)>,
    /// Capteur à contact inversé (normalement fermé)
    sens_nf: Vec<bool>,
    /// Hauteur de chaque capteur : 0 bas (voit toutes les caisses), 1 milieu (moyennes et grandes), 2 haut (grandes seulement).
    sens_lvl: Vec<u8>,
    /// Variateurs : (tronçon piloté, durée de rampe en ms)
    pub drives: Vec<(usize, u32)>,
    /// Tronçon de chaque moteur tout ou rien, dans l'ordre des sorties
    pub motor_runs: Vec<usize>,
    pub n_pot: usize,
    pub n_disp: usize,
    stops: Vec<Cell>,
    /// Case de chaque butée, pour un accès rapide : indice de butée par case.
    stop_at: Vec<Option<usize>>,
    pub n_runs: usize,
    pub tanks: Vec<TankDef>,
    /// Numéro de pièce de chaque citerne (pour relier ses entrées/sorties).
    pub tank_parts: Vec<usize>,
    pub n_btn: usize,
    pub n_lamp: usize,
    pub io: Vec<IoDef>,
    pub n_inputs: usize,
}

fn err<T>(line: usize, msg: &str) -> Result<T, String> {
    Err(format!("Scène, ligne {} : {}", line, msg))
}

fn check_name(raw: &str, line: usize, used: &mut Vec<String>) -> Result<String, String> {
    let n = raw.to_ascii_uppercase();
    let mut ch = n.chars();
    let first_ok = matches!(ch.next(), Some(c) if c.is_ascii_alphabetic() || c == '_');
    if !first_ok || n.len() > 20 || !n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return err(line, &format!("nom « {} » invalide (lettres, chiffres et _, 20 caractères au plus)", raw));
    }
    if is_keyword(&n) {
        return err(line, &format!("« {} » est un mot réservé du langage", n));
    }
    if used.contains(&n) {
        return err(line, &format!("le nom « {} » est déjà utilisé", n));
    }
    used.push(n.clone());
    Ok(n)
}

impl Layout {
    fn idx(&self, x: i32, y: i32) -> Option<usize> {
        if x < 0 || y < 0 || x as usize >= self.w || y as usize >= self.h {
            None
        } else {
            Some(y as usize * self.w + x as usize)
        }
    }
    fn floor_at(&self, x: i32, y: i32) -> Option<Floor> {
        self.idx(x, y).and_then(|i| self.floor[i])
    }

    /// Lit et vérifie le texte d'une scène.
    pub fn parse(src: &str) -> Result<Layout, String> {
        if src.len() > MAX_SCENE_SRC {
            return Err(format!("Scène trop grande (maximum {} caractères).", MAX_SCENE_SRC));
        }
        enum P {
            Conv(Cell, Option<String>),
            Src(Cell, SrcKind, u8),
            Bin(i32, i32),
            Push(Cell, String),
            Sens(i32, i32, SensKind, String, bool, u8),
            Vfd(i32, i32, String, u32),
            Pot(String),
            Disp(String),
            Stop(i32, i32, String),
            Btn(String),
            Lamp(String),
            Tank(TankDef, String),
        }
        let mut parts: Vec<(P, usize)> = Vec::new();
        let mut used: Vec<String> = Vec::new();
        let mut header = false;
        let mut grid: Option<(usize, usize)> = None;
        for (ln, raw) in src.lines().enumerate() {
            let line = ln + 1;
            let t: Vec<&str> = raw.split_whitespace().collect();
            if t.is_empty() || t[0].starts_with('#') {
                continue;
            }
            if !header {
                if t.len() == 2 && t[0] == "learnio-scene" && t[1] == "1" {
                    header = true;
                    continue;
                }
                return err(line, "la première ligne doit être « learnio-scene 1 »");
            }
            if t[0] == "grid" {
                if grid.is_some() || t.len() != 3 {
                    return err(line, "ligne « grid largeur hauteur » attendue, une seule fois");
                }
                let w: usize = t[1].parse().map_err(|_| format!("Scène, ligne {} : largeur invalide", line))?;
                let h: usize = t[2].parse().map_err(|_| format!("Scène, ligne {} : hauteur invalide", line))?;
                if !(4..=MAX_W).contains(&w) || !(4..=MAX_H).contains(&h) {
                    return err(line, &format!("grille de 4 × 4 à {} × {} cases", MAX_W, MAX_H));
                }
                grid = Some((w, h));
                continue;
            }
            let (w, h) = match grid {
                Some(g) => g,
                None => return err(line, "la ligne « grid » doit venir avant les pièces"),
            };
            if parts.len() >= 240 {
                return err(line, "trop de pièces");
            }
            let xy = |i: usize| -> Result<(i32, i32), String> {
                if t.len() <= i + 1 {
                    return err(line, "position x y attendue");
                }
                let x: usize = t[i].parse().map_err(|_| format!("Scène, ligne {} : position invalide", line))?;
                let y: usize = t[i + 1].parse().map_err(|_| format!("Scène, ligne {} : position invalide", line))?;
                if x >= w || y >= h {
                    return err(line, "pièce en dehors de la grille");
                }
                Ok((x as i32, y as i32))
            };
            let dir = |i: usize| -> Result<Dir, String> {
                match t.get(i).and_then(|s| Dir::parse(s)) {
                    Some(d) => Ok(d),
                    None => err(line, "direction attendue : E, S, O ou N"),
                }
            };
            let p = match t[0] {
                "conv" => {
                    let (x, y) = xy(1)?;
                    let d = dir(3)?;
                    if t.len() > 5 {
                        return err(line, "trop d'éléments sur la ligne");
                    }
                    let name = match t.get(4) {
                        Some(n) => Some(check_name(n, line, &mut used)?),
                        None => None,
                    };
                    P::Conv(Cell { x, y, d }, name)
                }
                "src" => {
                    let (x, y) = xy(1)?;
                    let d = dir(3)?;
                    let k = match t.get(4).copied() {
                        Some("carton") => SrcKind::Carton,
                        Some("metal") => SrcKind::Metal,
                        Some("mix") => SrcKind::Mix,
                        _ => return err(line, "type de caisses attendu : carton, metal ou mix"),
                    };
                    // Taille des caisses : 0 petite, 1 moyenne, 2 grande, 3 variable (tirée au hasard).
                    let size = match t.get(5).copied() {
                        None | Some("moyen") => 1,
                        Some("petit") => 0,
                        Some("grand") => 2,
                        Some("varie") => 3,
                        _ => return err(line, "taille de caisses attendue : petit, moyen, grand ou varie"),
                    };
                    if t.len() > 6 {
                        return err(line, "trop d'éléments sur la ligne");
                    }
                    P::Src(Cell { x, y, d }, k, size)
                }
                "bin" => {
                    let (x, y) = xy(1)?;
                    if t.len() != 3 {
                        return err(line, "trop d'éléments sur la ligne");
                    }
                    P::Bin(x, y)
                }
                "push" => {
                    let (x, y) = xy(1)?;
                    let d = dir(3)?;
                    if t.len() != 5 {
                        return err(line, "un vérin s'écrit : push x y direction NOM");
                    }
                    let n = check_name(t[4], line, &mut used)?;
                    check_name(&format!("{}_RENTRE", n), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de vérin trop long ou déjà pris", line))?;
                    check_name(&format!("{}_SORTI", n), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de vérin trop long ou déjà pris", line))?;
                    P::Push(Cell { x, y, d }, n)
                }
                "sens" => {
                    let (x, y) = xy(1)?;
                    let k = match t.get(3).copied() {
                        Some("opt") => SensKind::Opt,
                        Some("ind") => SensKind::Ind,
                        Some("las") => SensKind::Las,
                        _ => return err(line, "type de capteur attendu : opt, ind ou las"),
                    };
                    let bad = "un capteur s'écrit : sens x y type NOM, suivi si besoin de nf (contact inversé) et de bas, milieu ou haut (hauteur)";
                    if t.len() < 5 || t.len() > 7 {
                        return err(line, bad);
                    }
                    let (mut nf, mut lvl, mut seen_lvl) = (false, 0u8, false);
                    for opt in &t[5..] {
                        match *opt {
                            "nf" if !nf && k != SensKind::Las => nf = true,
                            "bas" | "milieu" | "haut" if !seen_lvl && k != SensKind::Las => {
                                seen_lvl = true;
                                lvl = match *opt {
                                    "milieu" => 1,
                                    "haut" => 2,
                                    _ => 0,
                                };
                            }
                            _ => return err(line, bad),
                        }
                    }
                    P::Sens(x, y, k, check_name(t[4], line, &mut used)?, nf, lvl)
                }
                "vfd" => {
                    let (x, y) = xy(1)?;
                    if t.len() != 4 && t.len() != 5 {
                        return err(line, "un variateur s'écrit : vfd x y NOM [rampe en ms]");
                    }
                    let n = check_name(t[3], line, &mut used)?;
                    for suffix in ["_CMD", "_CONS", "_ETAT", "_VIT"] {
                        check_name(&format!("{}{}", n, suffix), line, &mut used)
                            .map_err(|_| format!("Scène, ligne {} : nom de variateur trop long ou déjà pris", line))?;
                    }
                    let ramp: u32 = match t.get(4) {
                        Some(r) => r.parse().map_err(|_| format!("Scène, ligne {} : rampe invalide", line))?,
                        None => 2000,
                    };
                    if !(100..=20_000).contains(&ramp) {
                        return err(line, "rampe de 100 à 20000 ms");
                    }
                    P::Vfd(x, y, n, ramp)
                }
                "pot" | "disp" => {
                    if t.len() != 2 {
                        return err(line, "potentiomètre ou afficheur : pot NOM, disp NOM");
                    }
                    let n = check_name(t[1], line, &mut used)?;
                    if t[0] == "pot" {
                        P::Pot(n)
                    } else {
                        P::Disp(n)
                    }
                }
                "stop" => {
                    let (x, y) = xy(1)?;
                    if t.len() != 4 {
                        return err(line, "une butée s'écrit : stop x y NOM");
                    }
                    P::Stop(x, y, check_name(t[3], line, &mut used)?)
                }
                "btn" | "lamp" => {
                    if t.len() != 3 || !["vert", "rouge", "jaune", "bleu", "blanc"].contains(&t[1]) {
                        return err(line, "bouton ou voyant : couleur (vert, rouge, jaune, bleu, blanc) puis NOM");
                    }
                    let n = check_name(t[2], line, &mut used)?;
                    if t[0] == "btn" {
                        P::Btn(n)
                    } else {
                        P::Lamp(n)
                    }
                }
                "tank" => {
                    let (x, y) = xy(1)?;
                    let bad = "une citerne s'écrit : tank x y NOM, suivi si besoin de prop (vannes proportionnelles), pompe et conso (consommation variable)";
                    if t.len() < 4 || t.len() > 7 {
                        return err(line, bad);
                    }
                    let n = check_name(t[3], line, &mut used)?;
                    let mut def = TankDef { x, y, prop: false, pump: false, conso: false };
                    for opt in &t[4..] {
                        match *opt {
                            "prop" if !def.prop => def.prop = true,
                            "pompe" if !def.pump => def.pump = true,
                            "conso" if !def.conso => def.conso = true,
                            _ => return err(line, bad),
                        }
                    }
                    let mut suf = vec!["_VE", "_VS", "_NB", "_NH", "_NIV"];
                    if def.pump {
                        suf.push("_P");
                    }
                    for s2 in suf {
                        check_name(&format!("{}{}", n, s2), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de citerne trop long ou déjà pris", line))?;
                    }
                    P::Tank(def, n)
                }
                _ => return err(line, &format!("pièce inconnue « {} »", t[0])),
            };
            parts.push((p, line));
        }
        if !header {
            return Err("Scène vide : la première ligne doit être « learnio-scene 1 ».".to_string());
        }
        let (w, h) = match grid {
            Some(g) => g,
            None => return Err("Scène sans ligne « grid ».".to_string()),
        };
        let mut lay = Layout {
            w,
            h,
            floor: vec![None; w * h],
            srcs: Vec::new(),
            bins: Vec::new(),
            pushers: Vec::new(),
            sensors: Vec::new(),
            sens_nf: Vec::new(),
            sens_lvl: Vec::new(),
            drives: Vec::new(),
            motor_runs: Vec::new(),
            n_pot: 0,
            n_disp: 0,
            stops: Vec::new(),
            stop_at: vec![None; w * h],
            n_runs: 0,
            tanks: Vec::new(),
            tank_parts: Vec::new(),
            n_btn: 0,
            n_lamp: 0,
            io: Vec::new(),
            n_inputs: 0,
        };
        // 1. Pièces au sol
        let mut belts: Vec<(Cell, Option<String>, usize)> = Vec::new(); // case, nom, n° de pièce
        for (pi, (p, line)) in parts.iter().enumerate() {
            let (x, y, f) = match p {
                P::Conv(c, n) => {
                    belts.push((*c, n.clone(), pi));
                    (c.x, c.y, Floor::Belt { d: c.d, run: usize::MAX })
                }
                P::Src(c, k, size) => {
                    if lay.srcs.len() >= MAX_SRC_PARTS {
                        return err(*line, "trop d'arrivées de caisses");
                    }
                    lay.srcs.push((*c, *k, *size));
                    (c.x, c.y, Floor::Src)
                }
                P::Bin(x, y) => {
                    if lay.bins.len() >= MAX_BINS {
                        return err(*line, "trop de bacs");
                    }
                    lay.bins.push((*x, *y));
                    (*x, *y, Floor::Bin { idx: lay.bins.len() - 1 })
                }
                P::Tank(d, _) => {
                    if lay.tanks.len() >= MAX_TANKS {
                        return err(*line, "trop de citernes (4 au maximum)");
                    }
                    lay.tanks.push(*d);
                    lay.tank_parts.push(pi);
                    (d.x, d.y, Floor::Tank)
                }
                P::Push(c, _) => {
                    if lay.pushers.len() >= MAX_PUSH {
                        return err(*line, "trop de vérins");
                    }
                    lay.pushers.push(*c);
                    (c.x, c.y, Floor::PushBody)
                }
                _ => continue,
            };
            let i = y as usize * w + x as usize;
            if lay.floor[i].is_some() {
                return err(*line, "il y a déjà une pièce sur cette case");
            }
            lay.floor[i] = Some(f);
        }
        // 2. Tronçons de convoyeur : les cases alignées qui se suivent partagent un moteur.
        let mut run_names: Vec<(Option<String>, usize)> = Vec::new();
        for (c, _, _) in belts.iter() {
            let (dx, dy) = c.d.step();
            let is_head = !matches!(lay.floor_at(c.x - dx, c.y - dy), Some(Floor::Belt { d, .. }) if d == c.d);
            if !is_head {
                continue;
            }
            let run = run_names.len();
            let mut name: Option<String> = None;
            let mut head_part = 0usize;
            let (mut x, mut y) = (c.x, c.y);
            let mut first = true;
            while let Some(Floor::Belt { d, .. }) = lay.floor_at(x, y) {
                if d != c.d {
                    break;
                }
                let i = y as usize * w + x as usize;
                lay.floor[i] = Some(Floor::Belt { d, run });
                if let Some((_, n, pi)) = belts.iter().find(|(b, _, _)| b.x == x && b.y == y) {
                    if first {
                        head_part = *pi;
                    }
                    if name.is_none() {
                        name = n.clone();
                    }
                }
                first = false;
                x += dx;
                y += dy;
            }
            run_names.push((name, head_part));
        }
        lay.n_runs = run_names.len();
        // 3. Capteurs et butées : toujours sur un convoyeur.
        // Par case : les hauteurs déjà occupées par un capteur (un bit par hauteur).
        let mut sens_at = vec![0u8; w * h];
        let mut ins: Vec<IoDef> = Vec::new();
        let mut outs: Vec<IoDef> = Vec::new();
        for (pi, (p, line)) in parts.iter().enumerate() {
            match p {
                P::Sens(x, y, k, n, nf, lvl) => {
                    let i = *y as usize * w + *x as usize;
                    let d = match lay.floor[i] {
                        Some(Floor::Belt { d, .. }) => d,
                        _ => return err(*line, "un capteur se pose sur un convoyeur"),
                    };
                    if sens_at[i] & (1 << *lvl) != 0 {
                        return err(*line, "il y a déjà un capteur à cette hauteur sur cette case");
                    }
                    sens_at[i] |= 1 << *lvl;
                    lay.sensors.push((Cell { x: *x, y: *y, d }, *k));
                    lay.sens_nf.push(*nf);
                    lay.sens_lvl.push(*lvl);
                    let las = *k == SensKind::Las;
                    ins.push(IoDef { name: n.clone(), input: true, kind: if las { "las" } else { "sens" }, int: las, part: pi });
                }
                P::Stop(x, y, n) => {
                    let i = *y as usize * w + *x as usize;
                    let d = match lay.floor[i] {
                        Some(Floor::Belt { d, .. }) => d,
                        _ => return err(*line, "une butée se pose sur un convoyeur"),
                    };
                    if lay.stop_at[i].is_some() {
                        return err(*line, "il y a déjà une butée sur cette case");
                    }
                    lay.stop_at[i] = Some(lay.stops.len());
                    lay.stops.push(Cell { x: *x, y: *y, d });
                    outs.push(IoDef { name: n.clone(), input: false, kind: "stop", int: false, part: pi });
                }
                _ => {}
            }
        }
        // 4. Entrées/sorties, dans un ordre fixe.
        for (pi, (p, _)) in parts.iter().enumerate() {
            if let P::Push(_, n) = p {
                ins.push(IoDef { name: format!("{}_RENTRE", n), input: true, kind: "rentre", int: false, part: pi });
                ins.push(IoDef { name: format!("{}_SORTI", n), input: true, kind: "sorti", int: false, part: pi });
            }
        }
        for (pi, (p, line)) in parts.iter().enumerate() {
            if let P::Btn(n) = p {
                if lay.n_btn >= MAX_BTN {
                    return err(*line, "trop de boutons");
                }
                lay.n_btn += 1;
                ins.push(IoDef { name: n.clone(), input: true, kind: "btn", int: false, part: pi });
            }
        }
        // Variateurs : chacun pilote le tronçon sur lequel il est posé.
        let mut run_drive: Vec<bool> = vec![false; lay.n_runs];
        let mut drive_out: Vec<IoDef> = Vec::new();
        let mut drive_in: Vec<IoDef> = Vec::new();
        let mut disps: Vec<IoDef> = Vec::new();
        for (pi, (p, line)) in parts.iter().enumerate() {
            match p {
                P::Pot(n) => {
                    if lay.n_pot >= MAX_ANALOG_DESK {
                        return err(*line, "trop de potentiomètres");
                    }
                    lay.n_pot += 1;
                    ins.push(IoDef { name: n.clone(), input: true, kind: "pot", int: true, part: pi });
                }
                P::Disp(n) => {
                    if lay.n_disp >= MAX_ANALOG_DESK {
                        return err(*line, "trop d'afficheurs");
                    }
                    lay.n_disp += 1;
                    disps.push(IoDef { name: n.clone(), input: false, kind: "disp", int: true, part: pi });
                }
                P::Vfd(x, y, n, ramp) => {
                    let run = match lay.floor_at(*x, *y) {
                        Some(Floor::Belt { run, .. }) => run,
                        _ => return err(*line, "un variateur se pose sur un convoyeur"),
                    };
                    if run_drive[run] {
                        return err(*line, "ce tronçon de convoyeur a déjà un variateur");
                    }
                    if lay.drives.len() >= MAX_DRIVES {
                        return err(*line, "trop de variateurs");
                    }
                    run_drive[run] = true;
                    lay.drives.push((run, *ramp));
                    drive_in.push(IoDef { name: format!("{}_ETAT", n), input: true, kind: "detat", int: true, part: pi });
                    drive_in.push(IoDef { name: format!("{}_VIT", n), input: true, kind: "dvit", int: true, part: pi });
                    drive_out.push(IoDef { name: format!("{}_CMD", n), input: false, kind: "dcmd", int: true, part: pi });
                    drive_out.push(IoDef { name: format!("{}_CONS", n), input: false, kind: "dcons", int: true, part: pi });
                }
                _ => {}
            }
        }
        ins.extend(drive_in);
        // Citernes : sondes et niveau en entrée ; vannes (et pompe) en sortie.
        let mut tank_out: Vec<IoDef> = Vec::new();
        for (pi, (p, _)) in parts.iter().enumerate() {
            if let P::Tank(d, n) = p {
                ins.push(IoDef { name: format!("{}_NB", n), input: true, kind: "tnb", int: false, part: pi });
                ins.push(IoDef { name: format!("{}_NH", n), input: true, kind: "tnh", int: false, part: pi });
                ins.push(IoDef { name: format!("{}_NIV", n), input: true, kind: "tniv", int: true, part: pi });
                tank_out.push(IoDef { name: format!("{}_VE", n), input: false, kind: "tve", int: d.prop, part: pi });
                tank_out.push(IoDef { name: format!("{}_VS", n), input: false, kind: "tvs", int: d.prop, part: pi });
                if d.pump {
                    tank_out.push(IoDef { name: format!("{}_P", n), input: false, kind: "tp", int: false, part: pi });
                }
            }
        }
        let mut motors: Vec<IoDef> = Vec::new();
        let mut auto = 1;
        for (run, (name, head)) in run_names.into_iter().enumerate() {
            if run_drive[run] {
                continue;
            }
            lay.motor_runs.push(run);
            let n = match name {
                Some(n) => n,
                None => loop {
                    let cand = format!("M{}", auto);
                    auto += 1;
                    if !used.contains(&cand) {
                        used.push(cand.clone());
                        break cand;
                    }
                },
            };
            motors.push(IoDef { name: n, input: false, kind: "motor", int: false, part: head });
        }
        let mut pushes: Vec<IoDef> = Vec::new();
        let mut lamps: Vec<IoDef> = Vec::new();
        for (pi, (p, line)) in parts.iter().enumerate() {
            match p {
                P::Push(_, n) => pushes.push(IoDef { name: n.clone(), input: false, kind: "push", int: false, part: pi }),
                P::Lamp(n) => {
                    if lay.n_lamp >= MAX_LAMP {
                        return err(*line, "trop de voyants");
                    }
                    lay.n_lamp += 1;
                    lamps.push(IoDef { name: n.clone(), input: false, kind: "lamp", int: false, part: pi });
                }
                _ => {}
            }
        }
        // Ordre des sorties : moteurs, vérins, butées, voyants.
        let stops_io = outs;
        lay.n_inputs = ins.len();
        lay.io = ins;
        lay.io.extend(motors);
        lay.io.extend(pushes);
        lay.io.extend(stops_io);
        lay.io.extend(lamps);
        lay.io.extend(drive_out);
        lay.io.extend(tank_out);
        lay.io.extend(disps);
        if lay.io.len() > MAX_IO {
            return Err(format!("Trop d'entrées/sorties dans la scène (maximum {}).", MAX_IO));
        }
        Ok(lay)
    }

    pub fn n_sensors(&self) -> usize {
        self.sensors.len()
    }
    pub fn n_pushers(&self) -> usize {
        self.pushers.len()
    }
    pub fn n_stops(&self) -> usize {
        self.stops.len()
    }
    pub fn n_bins(&self) -> usize {
        self.bins.len()
    }
    /// Numéro de citerne d'une pièce, s'il y en a une.
    pub fn tank_of(&self, part: usize) -> Option<usize> {
        self.tank_parts.iter().position(|p| *p == part)
    }
    pub fn sensor_nf(&self, k: usize) -> bool {
        self.sens_nf.get(k).copied().unwrap_or(false)
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum BoxState {
    On,
    ToBin(usize),
    Lost,
}

#[derive(Clone, Copy, Debug)]
pub struct Crate {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub mat: Mat,
    /// Taille : 0 petite, 1 moyenne, 2 grande.
    pub size: u8,
    pub state: BoxState,
    pub t: f32,
    vx: f32,
    vy: f32,
}

/// L'état mobile de la scène.
#[derive(Debug)]
pub struct Sim {
    pub boxes: Vec<Crate>,
    /// Sortie de chaque vérin, de 0 (rentré) à 1 (sorti).
    pub rods: Vec<f32>,
    src_timers: Vec<f32>,
    /// Par bac : nombre de caisses en carton et en métal reçues.
    pub bins: Vec<[u32; 2]>,
    /// Par bac : nombre de caisses petites, moyennes et grandes reçues.
    pub bin_sizes: Vec<[u32; 3]>,
    pub lost: u32,
    /// Par citerne : volume (litres), demande de consommation (0,3 à 1), et ce qui s'est passé au dernier pas.
    pub tanks: Vec<TankSt>,
    /// Litres débordés et secondes de pompe à sec, toutes citernes confondues.
    pub overflow: f32,
    pub dry: f32,
    rng: u32,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct TankSt {
    pub vol: f32,
    pub demand: f32,
    /// Ouverture réelle des vannes (0 à 1) et pompe, après pannes.
    pub open_in: f32,
    pub open_out: f32,
    pub pump: bool,
    pub overflowing: bool,
    pub dry: bool,
}

impl Sim {
    pub fn new(lay: &Layout) -> Sim {
        Sim {
            boxes: Vec::new(),
            rods: vec![0.0; lay.pushers.len()],
            src_timers: vec![0.5; lay.srcs.len()],
            bins: vec![[0, 0]; lay.bins.len()],
            bin_sizes: vec![[0, 0, 0]; lay.bins.len()],
            lost: 0,
            tanks: vec![TankSt { demand: 1.0, ..TankSt::default() }; lay.tanks.len()],
            overflow: 0.0,
            dry: 0.0,
            rng: 0x2545_F491,
        }
    }

    pub fn sorted(&self) -> u32 {
        self.bins.iter().map(|b| b[0].saturating_add(b[1])).fold(0u32, |a, b| a.saturating_add(b))
    }

    /// Mesure du capteur laser n° `k` : distance jusqu'à la caisse la plus proche en amont,
    /// de 0 (au contact) à 27648 (rien à moins de 5 mètres).
    pub fn laser(&self, lay: &Layout, k: usize) -> i32 {
        let (c, _) = lay.sensors[k];
        let (dx, dy) = c.d.v();
        let (ex, ey) = (c.x as f32 + 0.5 + dx * 0.5, c.y as f32 + 0.5 + dy * 0.5);
        let mut best = LASER_RANGE;
        for b in self.boxes.iter() {
            if b.state != BoxState::On {
                continue;
            }
            let (rx, ry) = (ex - b.x, ey - b.y);
            let a = rx * dx + ry * dy - 0.42;
            let l = -rx * dy + ry * dx;
            if l.abs() < 0.6 && a > -0.84 && a < best {
                best = a.max(0.0);
            }
        }
        (best / LASER_RANGE * ANALOG_MAX as f32).round() as i32
    }

    /// État du capteur tout ou rien n° `k` (avant inversion éventuelle).
    pub fn sensor(&self, lay: &Layout, k: usize) -> bool {
        let (c, kind) = lay.sensors[k];
        let lvl = lay.sens_lvl.get(k).copied().unwrap_or(0);
        let (dx, dy) = c.d.v();
        let (cx, cy) = (c.x as f32 + 0.5, c.y as f32 + 0.5);
        self.boxes.iter().any(|b| {
            // Un capteur monté plus haut ne voit que les caisses assez grandes pour l'atteindre.
            if b.state != BoxState::On || b.size < lvl || (kind == SensKind::Ind && b.mat != Mat::Metal) {
                return false;
            }
            let (rx, ry) = (b.x - cx, b.y - cy);
            let a = rx * dx + ry * dy;
            let l = -rx * dy + ry * dx;
            a > -0.02 && a < 1.0 && l.abs() < 0.6
        })
    }

    /// Avance les citernes de `dt` secondes. `cmd` : par citerne (vanne d'entrée, vanne de sortie, pompe).
    pub fn step_tanks(&mut self, lay: &Layout, dt: f32, cmd: &[(f32, f32, bool)]) {
        for (k, t) in self.tanks.iter_mut().enumerate() {
            let def = lay.tanks[k];
            let (vin, vout, pump) = cmd.get(k).copied().unwrap_or((0.0, 0.0, false));
            let (vin, vout) = (vin.clamp(0.0, 1.0), vout.clamp(0.0, 1.0));
            // Consommation variable : la demande dérive lentement entre 30 % et 100 %.
            if def.conso {
                self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let r = ((self.rng >> 8) & 0xffff) as f32 / 65_535.0 - 0.5;
                t.demand = (t.demand + r * 0.6 * dt).clamp(0.3, 1.0);
            }
            let mut q_out = TANK_Q_OUT * vout * if def.conso { t.demand } else { 1.0 };
            if def.pump && !pump {
                q_out = 0.0;
            }
            let q_in = TANK_Q_IN * vin;
            t.vol += q_in * dt;
            t.vol -= (q_out * dt).min(t.vol);
            t.overflowing = false;
            if t.vol > TANK_CAP {
                self.overflow += t.vol - TANK_CAP;
                t.vol = TANK_CAP;
                t.overflowing = q_in > 0.0;
            }
            t.vol = t.vol.max(0.0);
            // Pompe qui tourne sans liquide : elle s'abîme.
            t.dry = def.pump && pump && t.vol < TANK_CAP * 0.02;
            if t.dry {
                self.dry += dt;
            }
            t.open_in = vin;
            t.open_out = vout;
            t.pump = pump;
        }
    }

    /// Avance la scène de `dt` secondes.
    /// `motors` : la vitesse de chaque tronçon (de 0 à 1), `push` : par vérin, `stops` : par butée.
    pub fn step(&mut self, lay: &Layout, dt: f32, motors: &[f32], push: &[bool], stops: &[bool]) {
        // Vérins
        for (k, r) in self.rods.iter_mut().enumerate() {
            let dir = if push.get(k).copied().unwrap_or(false) { 1.0 } else { -1.0 };
            *r = (*r + dir * dt / ROD_TIME).clamp(0.0, 1.0);
        }
        // Caisses posées
        let n = self.boxes.len();
        for i in 0..n {
            let b = self.boxes[i];
            if b.state != BoxState::On {
                continue;
            }
            let (cx, cy) = (b.x.floor() as i32, b.y.floor() as i32);
            match lay.floor_at(cx, cy) {
                Some(Floor::Belt { d, run }) => {
                    let mut nb = b;
                    nb.vx = 0.0;
                    nb.vy = 0.0;
                    let speed = motors.get(run).copied().unwrap_or(0.0).clamp(0.0, 1.0);
                    if speed > 0.001 {
                        let (dx, dy) = d.v();
                        let (ox, oy) = (b.x - (cx as f32 + 0.5), b.y - (cy as f32 + 0.5));
                        let a = ox * dx + oy * dy;
                        let l = -ox * dy + oy * dx;
                        let mut step = BELT_SPEED * speed * dt;
                        // Butée levée : la caisse s'arrête au milieu de la case.
                        if let Some(Some(s)) = lay.idx(cx, cy).map(|i| lay.stop_at[i]) {
                            if stops.get(s).copied().unwrap_or(false) && a <= 0.0 && a + step > 0.0 {
                                step = -a;
                            }
                        }
                        // Une caisse juste devant bloque le passage.
                        let blocked = self.boxes.iter().enumerate().any(|(j, o)| {
                            if j == i || o.state != BoxState::On {
                                return false;
                            }
                            let (rx, ry) = (o.x - b.x, o.y - b.y);
                            let ra = rx * dx + ry * dy;
                            let rl = -rx * dy + ry * dx;
                            ra > 0.0 && ra < 1.0 && rl.abs() < 0.8
                        });
                        if !blocked && step > 0.0 {
                            let lat = -l.clamp(-step, step);
                            nb.x += dx * step - dy * lat;
                            nb.y += dy * step + dx * lat;
                            nb.vx = dx * BELT_SPEED * speed;
                            nb.vy = dy * BELT_SPEED * speed;
                        }
                    }
                    self.boxes[i] = nb;
                }
                Some(Floor::Bin { idx }) => {
                    let m = if b.mat == Mat::Metal { 1 } else { 0 };
                    self.bins[idx][m] = self.bins[idx][m].saturating_add(1);
                    let sz = (b.size as usize).min(2);
                    self.bin_sizes[idx][sz] = self.bin_sizes[idx][sz].saturating_add(1);
                    self.boxes[i].state = BoxState::ToBin(idx);
                    self.boxes[i].t = 0.0;
                }
                _ => {
                    self.lost = self.lost.saturating_add(1);
                    self.boxes[i].state = BoxState::Lost;
                    self.boxes[i].t = 0.0;
                }
            }
        }
        // Les vérins poussent les caisses devant eux.
        for (k, c) in lay.pushers.iter().enumerate() {
            let p = self.rods[k] * ROD_STROKE;
            if p <= 0.02 {
                continue;
            }
            let (dx, dy) = c.d.v();
            let (bx, by) = (c.x as f32 + 0.5 + dx * 0.5, c.y as f32 + 0.5 + dy * 0.5);
            for b in self.boxes.iter_mut() {
                if b.state != BoxState::On {
                    continue;
                }
                let (rx, ry) = (b.x - bx, b.y - by);
                let a = rx * dx + ry * dy;
                let l = -rx * dy + ry * dx;
                if l.abs() < 0.75 && a > -0.1 && a < p + 0.45 {
                    let m = p + 0.45 - a;
                    b.x += dx * m;
                    b.y += dy * m;
                }
            }
        }
        // Caisses qui tombent
        for b in self.boxes.iter_mut() {
            match b.state {
                BoxState::On => {}
                BoxState::ToBin(idx) => {
                    b.t += dt;
                    let (tx, ty) = (lay.bins[idx].0 as f32 + 0.5, lay.bins[idx].1 as f32 + 0.5);
                    let s = 1.5 * dt;
                    b.x += (tx - b.x).clamp(-s, s);
                    b.y += (ty - b.y).clamp(-s, s);
                    b.z = (1.0 - 4.0 * b.t * b.t).max(0.1);
                }
                BoxState::Lost => {
                    b.t += dt;
                    b.x += b.vx * 0.6 * dt;
                    b.y += b.vy * 0.6 * dt;
                    b.z = (1.0 - 4.0 * b.t * b.t).max(0.0);
                }
            }
        }
        self.boxes.retain(|b| b.state == BoxState::On || b.t < 1.2);
        // Arrivées de caisses : une nouvelle dès que la case devant est libre.
        for (k, (c, kind, size)) in lay.srcs.iter().enumerate() {
            let (sx, sy) = c.d.step();
            let (tx, ty) = (c.x + sx, c.y + sy);
            let ok = matches!(lay.floor_at(tx, ty), Some(Floor::Belt { .. }));
            let (fx, fy) = (tx as f32 + 0.5, ty as f32 + 0.5);
            let free = !self.boxes.iter().any(|b| b.state == BoxState::On && (b.x - fx).abs() < 1.2 && (b.y - fy).abs() < 1.2);
            if ok && free && self.boxes.len() < MAX_BOXES {
                self.src_timers[k] += dt;
                if self.src_timers[k] >= 1.0 {
                    self.src_timers[k] = 0.0;
                    let mat = match kind {
                        SrcKind::Carton => Mat::Carton,
                        SrcKind::Metal => Mat::Metal,
                        SrcKind::Mix => {
                            self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                            if (self.rng >> 16) & 1 == 1 {
                                Mat::Metal
                            } else {
                                Mat::Carton
                            }
                        }
                    };
                    let size = if *size >= 3 {
                        self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                        ((self.rng >> 20) % 3) as u8
                    } else {
                        *size
                    };
                    self.boxes.push(Crate { x: fx, y: fy, z: 1.0, mat, size, state: BoxState::On, t: 0.0, vx: 0.0, vy: 0.0 });
                }
            } else {
                self.src_timers[k] = 0.0;
            }
        }
    }
}
