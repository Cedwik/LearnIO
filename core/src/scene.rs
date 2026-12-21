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
const MAX_ARU: usize = 4;
const MAX_LIGHT: usize = 6;
/// Éléments de décor : barrière, rayonnage, armoire électrique, cône, marquage au sol.
pub const DECO_KINDS: [&str; 5] = ["barriere", "rayonnage", "armoire", "cone", "marquage"];
const MAX_ANALOG_DESK: usize = 8;
pub const MAX_DRIVES: usize = 8;
pub const MAX_TANKS: usize = 4;
pub const MAX_MACH: usize = 6; // ascenseurs, tables tournantes, palettiseurs : chacun
/// Hauteur du dessus d'un convoyeur : 1 au sol, 2,2 en hauteur (étage).
pub const DECK0: f32 = 1.0;
pub const DECK_UP: f32 = 1.2;
/// Temps pour monter ou descendre d'un étage.
pub const LIFT_TIME: f32 = 2.0;
/// Étages : 0 (sol) à 3.
pub const MAX_LVL: u8 = 3;
pub const TURN_TIME: f32 = 1.0;
pub const PAL_CAP: u32 = 4;
pub const PAL_TIME: f32 = 2.0;
/// Poids des caisses en grammes : [petite, moyenne, grande], carton puis métal.
pub const WEIGHTS: [[i32; 3]; 2] = [[1500, 3000, 6000], [4000, 9000, 16000]];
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
    /// Balance : poids de la caisse posée, en grammes
    Bal,
    /// Lecteur de code : numéro de la caisse devant lui (1 à 3), 0 sinon
    Code,
    /// Capteur de couleur : 1 rouge, 2 vert, 3 bleu, 4 sans couleur, 0 sans caisse
    Col,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Floor {
    /// `lvl` : 0 au sol, 1 en hauteur. `cv` : virage (0 droit ; +1 ou -1, côté d'où arrivent les caisses).
    Belt { d: Dir, run: usize, lvl: u8, cv: i8 },
    Lift { idx: usize },
    Turn { idx: usize },
    Pal { idx: usize },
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

/// Arrivée de caisses : cadence (ms), part au hasard (ms), nombre maximal (0 : sans limite), commandée par l'automate.
#[derive(Clone, Copy, Debug)]
pub struct SrcDef {
    c: Cell,
    kind: SrcKind,
    size: u8,
    pub every: u32,
    pub rand: u32,
    pub max: u32,
    pub named: bool,
    /// Caisses peintes au hasard en rouge, vert ou bleu
    pub colors: bool,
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
    pub srcs: Vec<SrcDef>,
    /// Numéro de pièce de chaque arrivée
    pub src_parts: Vec<usize>,
    lifts: Vec<Cell>,
    /// Nombre d'étages desservis par chaque ascenseur (2 à 4).
    pub lift_n: Vec<u8>,
    turns: Vec<Cell>,
    pals: Vec<(i32, i32)>,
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
    /// Numéros (parmi les boutons du pupitre) des arrêts d'urgence et des portes de sécurité (bouton « enfoncé » = porte ouverte).
    pub aru_btn: Vec<usize>,
    pub door_btn: Vec<usize>,
    /// Aiguillage sur la case : (numéro, côté : +1 droite, -1 gauche)
    div_at: Vec<Option<(usize, i8)>>,
    pub n_div: usize,
    pub n_light: usize,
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
            Conv(Cell, Option<String>, u8),
            Src(SrcDef, Option<String>),
            Lift(Cell, String, u8),
            Turn(Cell, String),
            Pal(i32, i32, String),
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
            Aru(String),
            Door(i32, i32, String),
            Div(i32, i32, String, i8),
            Light(i32, i32, String),
            Deco(i32, i32, bool),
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
                    if t.len() > 7 {
                        return err(line, "trop d'éléments sur la ligne");
                    }
                    // Options : rouleaux (dessin seulement), haut (convoyeur en hauteur), et le nom du moteur
                    let (mut name, mut lvl, mut rol) = (None, 0u8, false);
                    for o in &t[4..] {
                        match *o {
                            "rouleaux" if !rol => rol = true,
                            "haut" | "etage1" if lvl == 0 => lvl = 1,
                            "etage2" if lvl == 0 => lvl = 2,
                            "etage3" if lvl == 0 => lvl = 3,
                            n if name.is_none() => name = Some(check_name(n, line, &mut used)?),
                            _ => return err(line, "un convoyeur s'écrit : conv x y direction [NOM] [rouleaux] [haut|etage2|etage3]"),
                        }
                    }
                    P::Conv(Cell { x, y, d }, name, lvl)
                }
                "lift" | "turn" => {
                    let (x, y) = xy(1)?;
                    let d = dir(3)?;
                    let lift = t[0] == "lift";
                    // Ascenseur : 2 étages par défaut (sol et étage 1), jusqu'à 4 avec « etages N ».
                    let floors: u8 = if lift && t.len() == 7 && t[5] == "etages" {
                        match t[6].parse::<u8>() {
                            Ok(v) if (2..=MAX_LVL + 1).contains(&v) => v,
                            _ => return err(line, "un ascenseur dessert de 2 à 4 étages"),
                        }
                    } else if t.len() == 5 {
                        2
                    } else {
                        return err(line, if lift { "un ascenseur s'écrit : lift x y direction NOM [etages 2 à 4]" } else { "une table tournante s'écrit : turn x y direction NOM" });
                    };
                    let n = check_name(t[4], line, &mut used)?;
                    let mut suf: Vec<String> = if !lift {
                        ["_M", "_TOURNE", "_A", "_B"].iter().map(|s| s.to_string()).collect()
                    } else if floors == 2 {
                        ["_M", "_MONTE", "_BAS", "_HAUT"].iter().map(|s| s.to_string()).collect()
                    } else {
                        ["_M", "_MONTE", "_DESCEND"].iter().map(|s| s.to_string()).collect()
                    };
                    if lift && floors > 2 {
                        for k in 0..floors {
                            suf.push(format!("_E{}", k));
                        }
                    }
                    for s2 in suf {
                        check_name(&format!("{}{}", n, s2), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom trop long ou déjà pris", line))?;
                    }
                    if lift {
                        P::Lift(Cell { x, y, d }, n, floors)
                    } else {
                        P::Turn(Cell { x, y, d }, n)
                    }
                }
                "pal" => {
                    let (x, y) = xy(1)?;
                    if t.len() != 4 {
                        return err(line, "un palettiseur s'écrit : pal x y NOM");
                    }
                    let n = check_name(t[3], line, &mut used)?;
                    for s2 in ["_EVAC", "_PLEINE", "_N"] {
                        check_name(&format!("{}{}", n, s2), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de palettiseur trop long ou déjà pris", line))?;
                    }
                    P::Pal(x, y, n)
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
                    // Taille : 0 petite, 1 moyenne, 2 grande, 3 variable ; puis cadence, hasard, max, nom (facultatifs)
                    let mut def = SrcDef { c: Cell { x, y, d }, kind: k, size: 1, every: 1000, rand: 0, max: 0, named: false, colors: false };
                    let mut name = None;
                    let bad = "élément en trop ou inconnu ; une arrivée s'écrit : src x y direction carton|metal|mix [petit|moyen|grand|varie] [cadence MS] [hasard MS] [max N] [nom NOM] [couleurs]";
                    let mut i = 5;
                    while i < t.len() {
                        let num = |j: usize| -> Option<u32> { t.get(j).and_then(|v| v.parse::<u32>().ok()) };
                        match t[i] {
                            "moyen" if i == 5 => def.size = 1,
                            "petit" if i == 5 => def.size = 0,
                            "grand" if i == 5 => def.size = 2,
                            "varie" if i == 5 => def.size = 3,
                            "cadence" => match num(i + 1) {
                                Some(v) if (200..=60_000).contains(&v) => { def.every = v; i += 1; }
                                _ => return err(line, "cadence de 200 à 60000 ms"),
                            },
                            "hasard" => match num(i + 1) {
                                Some(v) if v <= 60_000 => { def.rand = v; i += 1; }
                                _ => return err(line, "part au hasard de 0 à 60000 ms"),
                            },
                            "max" => match num(i + 1) {
                                Some(v) if v <= 999 => { def.max = v; i += 1; }
                                _ => return err(line, "nombre maximal de caisses de 0 (sans limite) à 999"),
                            },
                            "couleurs" if !def.colors => def.colors = true,
                            "nom" if name.is_none() => match t.get(i + 1) {
                                Some(n) => { name = Some(check_name(n, line, &mut used)?); def.named = true; i += 1; }
                                None => return err(line, bad),
                            },
                            _ if i == 5 => return err(line, "taille de caisses attendue : petit, moyen, grand ou varie"),
                            _ => return err(line, bad),
                        }
                        i += 1;
                    }
                    P::Src(def, name)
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
                        Some("bal") => SensKind::Bal,
                        Some("code") => SensKind::Code,
                        Some("col") => SensKind::Col,
                        _ => return err(line, "type de capteur attendu : opt, ind, las, bal, code ou col"),
                    };
                    let bad = "un capteur s'écrit : sens x y type NOM, suivi si besoin de nf (contact inversé) et de bas, milieu ou haut (hauteur)";
                    if t.len() < 5 || t.len() > 7 {
                        return err(line, bad);
                    }
                    let (mut nf, mut lvl, mut seen_lvl) = (false, 0u8, false);
                    for opt in &t[5..] {
                        match *opt {
                            "nf" if !nf && matches!(k, SensKind::Opt | SensKind::Ind) => nf = true,
                            "bas" | "milieu" | "haut" if !seen_lvl && matches!(k, SensKind::Opt | SensKind::Ind) => {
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
                "door" => {
                    let (x, y) = xy(1)?;
                    if t.len() != 5 {
                        return err(line, "une porte de sécurité s'écrit : door x y direction NOM");
                    }
                    dir(3)?;
                    P::Door(x, y, check_name(t[4], line, &mut used)?)
                }
                "div" => {
                    let (x, y) = xy(1)?;
                    if t.len() != 5 || !["gauche", "droite"].contains(&t[4]) {
                        return err(line, "un aiguillage s'écrit : div x y NOM gauche|droite");
                    }
                    P::Div(x, y, check_name(t[3], line, &mut used)?, if t[4] == "droite" { 1 } else { -1 })
                }
                "aru" => {
                    if t.len() != 2 {
                        return err(line, "un arrêt d'urgence s'écrit : aru NOM");
                    }
                    P::Aru(check_name(t[1], line, &mut used)?)
                }
                "light" => {
                    let (x, y) = xy(1)?;
                    if t.len() != 4 {
                        return err(line, "une colonne lumineuse s'écrit : light x y NOM");
                    }
                    let n = check_name(t[3], line, &mut used)?;
                    for s2 in ["_R", "_O", "_V", "_S"] {
                        check_name(&format!("{}{}", n, s2), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de colonne trop long ou déjà pris", line))?;
                    }
                    P::Light(x, y, n)
                }
                "deco" => {
                    let (x, y) = xy(1)?;
                    let bad = "un décor s'écrit : deco x y barriere|rayonnage|armoire|cone|marquage direction";
                    if t.len() != 5 || !DECO_KINDS.contains(&t[3]) {
                        return err(line, bad);
                    }
                    dir(4)?;
                    P::Deco(x, y, t[3] == "marquage")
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
            src_parts: Vec::new(),
            lifts: Vec::new(),
            lift_n: Vec::new(),
            turns: Vec::new(),
            pals: Vec::new(),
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
            aru_btn: Vec::new(),
            door_btn: Vec::new(),
            div_at: vec![None; w * h],
            n_div: 0,
            n_light: 0,
            io: Vec::new(),
            n_inputs: 0,
        };
        // 1. Pièces au sol
        let mut belts: Vec<(Cell, Option<String>, usize)> = Vec::new(); // case, nom, n° de pièce
        for (pi, (p, line)) in parts.iter().enumerate() {
            let (x, y, f) = match p {
                P::Conv(c, n, lvl) => {
                    belts.push((*c, n.clone(), pi));
                    (c.x, c.y, Floor::Belt { d: c.d, run: usize::MAX, lvl: *lvl, cv: 0 })
                }
                P::Src(def, _) => {
                    if lay.srcs.len() >= MAX_SRC_PARTS {
                        return err(*line, "trop d'arrivées de caisses");
                    }
                    lay.srcs.push(*def);
                    lay.src_parts.push(pi);
                    (def.c.x, def.c.y, Floor::Src)
                }
                P::Lift(c, _, _) | P::Turn(c, _) => {
                    let lift = matches!(p, P::Lift(..));
                    let v = if lift { &mut lay.lifts } else { &mut lay.turns };
                    if v.len() >= MAX_MACH {
                        return err(*line, if lift { "trop d'ascenseurs" } else { "trop de tables tournantes" });
                    }
                    v.push(*c);
                    let idx = v.len() - 1;
                    if let P::Lift(_, _, f) = p {
                        lay.lift_n.push(*f);
                    }
                    (c.x, c.y, if lift { Floor::Lift { idx } } else { Floor::Turn { idx } })
                }
                P::Pal(x, y, _) => {
                    if lay.pals.len() >= MAX_MACH {
                        return err(*line, "trop de palettiseurs");
                    }
                    lay.pals.push((*x, *y));
                    (*x, *y, Floor::Pal { idx: lay.pals.len() - 1 })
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
        // Colonnes lumineuses et décor : posés au sol, à côté des machines. Un marquage peut passer sous une pièce.
        let mut solid = vec![false; w * h];
        let mut mark = vec![false; w * h];
        for (p, line) in parts.iter() {
            let (x, y, is_mark) = match p {
                P::Light(x, y, _) => {
                    if lay.n_light >= MAX_LIGHT {
                        return err(*line, "trop de colonnes lumineuses");
                    }
                    lay.n_light += 1;
                    (*x, *y, false)
                }
                P::Deco(x, y, m) => (*x, *y, *m),
                P::Door(x, y, _) => (*x, *y, false),
                _ => continue,
            };
            let i = y as usize * w + x as usize;
            if is_mark {
                if mark[i] {
                    return err(*line, "il y a déjà un marquage sur cette case");
                }
                mark[i] = true;
            } else {
                if lay.floor[i].is_some() || solid[i] {
                    return err(*line, "il y a déjà une pièce sur cette case");
                }
                solid[i] = true;
            }
        }
        // Virages : une case de convoyeur sans rien derrière elle, alimentée par un seul convoyeur posé sur le côté
        // (au même étage, qui pointe vers elle). Les caisses y suivent un quart de cercle.
        for (c, _, _) in belts.iter() {
            let lvl = match lay.floor_at(c.x, c.y) {
                Some(Floor::Belt { lvl, .. }) => lvl,
                _ => 0,
            };
            let (dx, dy) = c.d.step();
            let behind = lay.floor_at(c.x - dx, c.y - dy);
            let fed_straight = match behind {
                Some(Floor::Belt { d, lvl: l2, .. }) => d == c.d && l2 == lvl,
                Some(Floor::Lift { .. }) | Some(Floor::Turn { .. }) | Some(Floor::Src) => true,
                _ => false,
            };
            if fed_straight {
                continue;
            }
            let mut side = 0i8;
            let mut feeds = 0;
            for s in [1i32, -1] {
                // Côté s : décalage latéral (repère de la case : a vers l'avant, l sur le côté)
                let (nx, ny) = (c.x - dy * s, c.y + dx * s);
                if let Some(Floor::Belt { d, lvl: l2, .. }) = lay.floor_at(nx, ny) {
                    let (ex, ey) = d.step();
                    if l2 == lvl && nx + ex == c.x && ny + ey == c.y {
                        feeds += 1;
                        side = s as i8;
                    }
                }
            }
            if feeds == 1 {
                let i = c.y as usize * w + c.x as usize;
                if let Some(Floor::Belt { d, run, lvl, .. }) = lay.floor[i] {
                    lay.floor[i] = Some(Floor::Belt { d, run, lvl, cv: side });
                }
            }
        }
        // 2. Tronçons de convoyeur : les cases alignées qui se suivent partagent un moteur.
        let mut run_names: Vec<(Option<String>, usize)> = Vec::new();
        for (c, _, _) in belts.iter() {
            let (dx, dy) = c.d.step();
            let my_lvl = match lay.floor_at(c.x, c.y) {
                Some(Floor::Belt { lvl, .. }) => lvl,
                _ => 0,
            };
            let is_head = !matches!(lay.floor_at(c.x - dx, c.y - dy), Some(Floor::Belt { d, lvl, .. }) if d == c.d && lvl == my_lvl);
            if !is_head {
                continue;
            }
            let run = run_names.len();
            let mut name: Option<String> = None;
            let mut head_part = 0usize;
            let (mut x, mut y) = (c.x, c.y);
            let mut first = true;
            while let Some(Floor::Belt { d, lvl, cv, .. }) = lay.floor_at(x, y) {
                if d != c.d || lvl != my_lvl {
                    break;
                }
                let i = y as usize * w + x as usize;
                lay.floor[i] = Some(Floor::Belt { d, run, lvl, cv });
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
                        // Sur l'ascenseur ou la table : un capteur de présence fixé à la plate-forme.
                        Some(Floor::Lift { idx }) if matches!(k, SensKind::Opt | SensKind::Ind) => lay.lifts[idx].d,
                        Some(Floor::Turn { idx }) if matches!(k, SensKind::Opt | SensKind::Ind) => lay.turns[idx].d,
                        Some(Floor::Lift { .. }) | Some(Floor::Turn { .. }) => {
                            return err(*line, "sur un ascenseur ou une table tournante, seulement une cellule ou un capteur inductif")
                        }
                        _ => return err(*line, "un capteur se pose sur un convoyeur, un ascenseur ou une table tournante"),
                    };
                    if sens_at[i] & (1 << *lvl) != 0 {
                        return err(*line, "il y a déjà un capteur à cette hauteur sur cette case");
                    }
                    sens_at[i] |= 1 << *lvl;
                    lay.sensors.push((Cell { x: *x, y: *y, d }, *k));
                    lay.sens_nf.push(*nf);
                    lay.sens_lvl.push(*lvl);
                    let (kind, int) = match k {
                        SensKind::Las => ("las", true),
                        SensKind::Bal => ("bal", true),
                        SensKind::Code => ("code", true),
                        SensKind::Col => ("col", true),
                        _ => ("sens", false),
                    };
                    if (kind == "bal" || kind == "code") && sens_at[i] != 1 << *lvl {
                        return err(*line, "une balance ou un lecteur de code se pose seul sur sa case");
                    }
                    ins.push(IoDef { name: n.clone(), input: true, kind, int, part: pi });
                }
                P::Stop(x, y, n) => {
                    let i = *y as usize * w + *x as usize;
                    let d = match lay.floor[i] {
                        Some(Floor::Belt { cv, .. }) if cv != 0 => return err(*line, "pas de butée dans un virage"),
                        Some(Floor::Belt { d, .. }) => d,
                        _ => return err(*line, "une butée se pose sur un convoyeur"),
                    };
                    if lay.stop_at[i].is_some() || lay.div_at[i].is_some() {
                        return err(*line, "il y a déjà une butée ou un aiguillage sur cette case");
                    }
                    lay.stop_at[i] = Some(lay.stops.len());
                    lay.stops.push(Cell { x: *x, y: *y, d });
                    outs.push(IoDef { name: n.clone(), input: false, kind: "stop", int: false, part: pi });
                }
                P::Div(x, y, n, side) => {
                    let i = *y as usize * w + *x as usize;
                    match lay.floor[i] {
                        Some(Floor::Belt { cv, .. }) if cv != 0 => return err(*line, "pas d'aiguillage dans un virage"),
                        Some(Floor::Belt { .. }) => {}
                        _ => return err(*line, "un aiguillage se pose sur un convoyeur"),
                    }
                    if lay.stop_at[i].is_some() || lay.div_at[i].is_some() {
                        return err(*line, "il y a déjà une butée ou un aiguillage sur cette case");
                    }
                    lay.div_at[i] = Some((lay.n_div, *side));
                    lay.n_div += 1;
                    outs.push(IoDef { name: n.clone(), input: false, kind: "div", int: false, part: pi });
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
        // Boutons et arrêts d'urgence : même numérotation (le pupitre les tient enfoncés).
        for (pi, (p, line)) in parts.iter().enumerate() {
            let (n, kind) = match p {
                P::Btn(n) => (n, "btn"),
                P::Aru(n) => (n, "aru"),
                P::Door(_, _, n) => (n, "door"),
                _ => continue,
            };
            if lay.n_btn >= MAX_BTN {
                return err(*line, "trop de boutons");
            }
            if kind == "aru" {
                if lay.aru_btn.len() >= MAX_ARU {
                    return err(*line, "trop d'arrêts d'urgence");
                }
                lay.aru_btn.push(lay.n_btn);
            }
            if kind == "door" {
                if lay.door_btn.len() >= MAX_ARU {
                    return err(*line, "trop de portes de sécurité");
                }
                lay.door_btn.push(lay.n_btn);
            }
            lay.n_btn += 1;
            ins.push(IoDef { name: n.clone(), input: true, kind, int: false, part: pi });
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
        // Ascenseurs, tables tournantes, palettiseurs, arrivées commandées
        let mut mach_out: Vec<IoDef> = Vec::new();
        for (pi, (p, _)) in parts.iter().enumerate() {
            match p {
                P::Lift(_, n, f) if *f == 2 => {
                    ins.push(IoDef { name: format!("{}_BAS", n), input: true, kind: "lbas", int: false, part: pi });
                    ins.push(IoDef { name: format!("{}_HAUT", n), input: true, kind: "lhaut", int: false, part: pi });
                    mach_out.push(IoDef { name: format!("{}_M", n), input: false, kind: "lm", int: false, part: pi });
                    mach_out.push(IoDef { name: format!("{}_MONTE", n), input: false, kind: "lup", int: false, part: pi });
                }
                // Plus de deux étages : un capteur par étage, et deux sorties pour monter ou descendre (aucune ou les deux : frein serré).
                P::Lift(_, n, f) => {
                    for k in 0..*f {
                        ins.push(IoDef { name: format!("{}_E{}", n, k), input: true, kind: "lflr", int: false, part: pi });
                    }
                    mach_out.push(IoDef { name: format!("{}_M", n), input: false, kind: "lm", int: false, part: pi });
                    mach_out.push(IoDef { name: format!("{}_MONTE", n), input: false, kind: "lup", int: false, part: pi });
                    mach_out.push(IoDef { name: format!("{}_DESCEND", n), input: false, kind: "ldn", int: false, part: pi });
                }
                P::Turn(_, n) => {
                    ins.push(IoDef { name: format!("{}_A", n), input: true, kind: "ta", int: false, part: pi });
                    ins.push(IoDef { name: format!("{}_B", n), input: true, kind: "tb", int: false, part: pi });
                    mach_out.push(IoDef { name: format!("{}_M", n), input: false, kind: "tm", int: false, part: pi });
                    mach_out.push(IoDef { name: format!("{}_TOURNE", n), input: false, kind: "trot", int: false, part: pi });
                }
                P::Pal(_, _, n) => {
                    ins.push(IoDef { name: format!("{}_PLEINE", n), input: true, kind: "pfull", int: false, part: pi });
                    ins.push(IoDef { name: format!("{}_N", n), input: true, kind: "pn", int: true, part: pi });
                    mach_out.push(IoDef { name: format!("{}_EVAC", n), input: false, kind: "pevac", int: false, part: pi });
                }
                P::Src(_, Some(n)) => mach_out.push(IoDef { name: n.clone(), input: false, kind: "srcon", int: false, part: pi }),
                _ => {}
            }
        }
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
                P::Light(_, _, n) => {
                    for (s2, k) in [("_R", "kr"), ("_O", "ko"), ("_V", "kv"), ("_S", "ks")] {
                        lamps.push(IoDef { name: format!("{}{}", n, s2), input: false, kind: k, int: false, part: pi });
                    }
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
        lay.io.extend(mach_out);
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
    /// Numéro de pièce -> rang parmi les pièces du même genre (ascenseurs, tables, palettiseurs, arrivées)
    pub fn part_rank(&self, io: &IoDef) -> usize {
        self.io.iter().filter(|d| d.kind == io.kind && d.part < io.part).count()
    }
    /// Numéro d'ascenseur d'une pièce (rang parmi les ascenseurs).
    pub fn lift_of(&self, part: usize) -> usize {
        self.io.iter().filter(|d| d.kind == "lm" && d.part < part).count()
    }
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
    /// Posée sur la palette n° `usize`
    Stacked(usize),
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
    /// Code lu par le lecteur : 1 à 3
    pub code: u8,
    /// Couleur peinte : 0 aucune, 1 rouge, 2 vert, 3 bleu
    pub col: u8,
    vx: f32,
    vy: f32,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct PalSt {
    /// Caisses posées sur la palette, et temps restant de l'évacuation en cours
    pub n: u32,
    pub evac: f32,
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
    /// Caisses arrivées dans chaque bac, par couleur (0 aucune, 1 rouge, 2 vert, 3 bleu)
    pub bin_cols: Vec<[u32; 4]>,
    pub lost: u32,
    /// Par citerne : volume (litres), demande de consommation (0,3 à 1), et ce qui s'est passé au dernier pas.
    pub tanks: Vec<TankSt>,
    /// Litres débordés et secondes de pompe à sec, toutes citernes confondues.
    pub overflow: f32,
    pub dry: f32,
    /// Position des ascenseurs (0 en bas, 1 en haut) et des tables tournantes (0 en A, 1 en B)
    pub lift_pos: Vec<f32>,
    pub turn_ang: Vec<f32>,
    pub pals: Vec<PalSt>,
    pub pallets: u32,
    /// Par arrivée : caisses déjà sorties, prochaine sortie (s), demande « une caisse » du pupitre
    pub src_count: Vec<u32>,
    src_next: Vec<f32>,
    pub drop_req: Vec<bool>,
    /// Commandes écrites par l'automate avant chaque pas
    /// Ascenseur : (moteur du plateau, monter, descendre)
    pub cmd_lift: Vec<(bool, bool, bool)>,
    pub cmd_turn: Vec<(bool, bool)>,
    pub cmd_pal: Vec<bool>,
    pub src_on: Vec<bool>,
    /// Arrêt d'urgence enfoncé : la puissance est coupée (ascenseurs et tables freinés sur place).
    pub halt: bool,
    /// Aiguillages : bras pivoté (la caisse part sur le côté)
    pub div_on: Vec<bool>,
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
            src_timers: vec![0.0; lay.srcs.len()],
            bins: vec![[0, 0]; lay.bins.len()],
            bin_sizes: vec![[0, 0, 0]; lay.bins.len()],
            bin_cols: vec![[0; 4]; lay.bins.len()],
            lost: 0,
            tanks: vec![TankSt { demand: 1.0, ..TankSt::default() }; lay.tanks.len()],
            overflow: 0.0,
            dry: 0.0,
            lift_pos: vec![0.0; lay.lifts.len()],
            turn_ang: vec![0.0; lay.turns.len()],
            pals: vec![PalSt::default(); lay.pals.len()],
            pallets: 0,
            src_count: vec![0; lay.srcs.len()],
            src_next: vec![0.5; lay.srcs.len()],
            drop_req: vec![false; lay.srcs.len()],
            cmd_lift: vec![(false, false, false); lay.lifts.len()],
            cmd_turn: vec![(false, false); lay.turns.len()],
            cmd_pal: vec![false; lay.pals.len()],
            src_on: vec![false; lay.srcs.len()],
            halt: false,
            div_on: vec![false; lay.n_div],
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
        let h = self.deck(lay, c.x, c.y).map(|d| d.0).unwrap_or(DECK0);
        for b in self.boxes.iter() {
            // Le faisceau passe à la hauteur de sa bande : les caisses d'un autre étage ne le coupent pas.
            if b.state != BoxState::On || (b.z - h).abs() > 0.5 {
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

    /// Après un réglage en marche : la prochaine caisse ne tarde pas plus que la nouvelle cadence.
    pub fn retime(&mut self, k: usize, every_ms: u32) {
        if let Some(n) = self.src_next.get_mut(k) {
            *n = n.min(every_ms as f32 / 1000.0);
        }
    }

    /// Balance (poids en grammes) ou lecteur de code (1 à 3, 0 sans caisse) n° `k`.
    pub fn reading(&self, lay: &Layout, k: usize) -> i32 {
        let (c, kind) = lay.sensors[k];
        let (dx, dy) = c.d.v();
        let (cx, cy) = (c.x as f32 + 0.5, c.y as f32 + 0.5);
        let mut tot = 0i32;
        let h = self.deck(lay, c.x, c.y).map(|d| d.0).unwrap_or(DECK0);
        for b in self.boxes.iter() {
            if b.state != BoxState::On || (b.z - h).abs() > 0.5 {
                continue;
            }
            let (rx, ry) = (b.x - cx, b.y - cy);
            if (rx * dx + ry * dy).abs() < 0.45 && (-rx * dy + ry * dx).abs() < 0.6 {
                if kind == SensKind::Code {
                    return b.code as i32;
                }
                if kind == SensKind::Col {
                    return if b.col == 0 { 4 } else { b.col as i32 };
                }
                tot = tot.saturating_add(WEIGHTS[(b.mat == Mat::Metal) as usize][(b.size as usize).min(2)]);
            }
        }
        if matches!(kind, SensKind::Code | SensKind::Col) { 0 } else { tot.min(32_767) }
    }

    /// Hauteur du dessus de la case (x, y) pour une caisse, et si elle peut avancer dessus maintenant.
    fn deck(&self, lay: &Layout, x: i32, y: i32) -> Option<(f32, bool)> {
        match lay.floor_at(x, y) {
            Some(Floor::Belt { lvl, .. }) => Some((DECK0 + DECK_UP * lvl as f32, true)),
            Some(Floor::Lift { idx }) => {
                let p = self.lift_pos[idx];
                Some((DECK0 + DECK_UP * p, p <= 0.001 || p >= 0.999))
            }
            Some(Floor::Turn { idx }) => {
                let a = self.turn_ang[idx];
                Some((DECK0, a <= 0.001 || a >= 0.999))
            }
            _ => None,
        }
    }

    /// État du capteur tout ou rien n° `k` (avant inversion éventuelle).
    pub fn sensor(&self, lay: &Layout, k: usize) -> bool {
        let (c, kind) = lay.sensors[k];
        let lvl = lay.sens_lvl.get(k).copied().unwrap_or(0);
        let (dx, dy) = c.d.v();
        let (cx, cy) = (c.x as f32 + 0.5, c.y as f32 + 0.5);
        let on_mach = matches!(lay.floor_at(c.x, c.y), Some(Floor::Lift { .. }) | Some(Floor::Turn { .. }));
        let h = self.deck(lay, c.x, c.y).map(|d| d.0).unwrap_or(DECK0);
        self.boxes.iter().any(|b| {
            // Un capteur monté plus haut ne voit que les caisses assez grandes pour l'atteindre.
            if b.state != BoxState::On || b.size < lvl || (kind == SensKind::Ind && b.mat != Mat::Metal) {
                return false;
            }
            // Pas une caisse d'un autre étage
            if (b.z - h).abs() > 0.5 {
                return false;
            }
            let (rx, ry) = (b.x - cx, b.y - cy);
            let a = rx * dx + ry * dy;
            let l = -rx * dy + ry * dx;
            if on_mach { a.abs() < 0.25 && l.abs() < 0.25 } else { a > -0.02 && a < 1.0 && l.abs() < 0.6 }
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
        // Ascenseurs, tables tournantes, palettiseurs
        let halt = self.halt;
        for (k, p) in self.lift_pos.iter_mut().enumerate() {
            if halt {
                break;
            }
            let top = lay.lift_n.get(k).copied().unwrap_or(2).saturating_sub(1) as f32;
            let (up, down) = self.cmd_lift.get(k).map(|c| (c.1, c.2)).unwrap_or((false, false));
            if top <= 1.0 {
                // Deux étages : monte tant que la sortie est à 1, redescend sinon.
                *p = (*p + (if up { dt } else { -dt }) / LIFT_TIME).clamp(0.0, 1.0);
            } else if up != down {
                *p = (*p + (if up { dt } else { -dt }) / LIFT_TIME).clamp(0.0, top);
            } else {
                // Arrêté : le plateau se recale sur l'étage s'il en est tout près.
                let r = p.round();
                if (*p - r).abs() < 0.05 {
                    *p = r;
                }
            }
        }
        for (k, a) in self.turn_ang.iter_mut().enumerate() {
            if halt {
                break;
            }
            let rot = self.cmd_turn.get(k).map(|c| c.1).unwrap_or(false);
            *a = (*a + (if rot { dt } else { -dt }) / TURN_TIME).clamp(0.0, 1.0);
        }
        // Ascenseur ou table en mouvement : une caisse à moins de 0,25 du centre est tenue au centre de la plate-forme ;
        // une caisse plus décalée (en train d'entrer ou de sortir) est posée juste de l'autre côté de la limite,
        // sur la case voisine si elle est à la même hauteur (saut de 0,27 case au plus), sinon tenue au centre.
        let mut fix: Vec<(usize, f32, f32)> = Vec::new();
        for (i, b) in self.boxes.iter().enumerate() {
            if b.state != BoxState::On {
                continue;
            }
            let (cx, cy) = (b.x.floor() as i32, b.y.floor() as i32);
            let moving = match lay.floor_at(cx, cy) {
                Some(Floor::Lift { idx }) => self.lift_pos.get(idx).map(|p| (*p - p.round()).abs() > 0.001).unwrap_or(false),
                Some(Floor::Turn { idx }) => self.turn_ang.get(idx).map(|a| *a > 0.001 && *a < 0.999).unwrap_or(false),
                _ => false,
            };
            if !moving {
                continue;
            }
            let (ox, oy) = (b.x - (cx as f32 + 0.5), b.y - (cy as f32 + 0.5));
            let (centre_x, centre_y) = (cx as f32 + 0.5, cy as f32 + 0.5);
            if ox.abs().max(oy.abs()) < 0.25 {
                fix.push((i, centre_x, centre_y));
                continue;
            }
            let (sx, sy) = if ox.abs() >= oy.abs() { (ox.signum() as i32, 0) } else { (0, oy.signum() as i32) };
            let side = self.deck(lay, cx + sx, cy + sy).map(|(h, _)| (h - b.z).abs() < 0.3).unwrap_or(false);
            if side {
                // Juste de l'autre côté de la limite, sur la case voisine
                let nx = if sx != 0 { centre_x + sx as f32 * 0.52 } else { b.x };
                let ny = if sy != 0 { centre_y + sy as f32 * 0.52 } else { b.y };
                fix.push((i, nx, ny));
            } else {
                fix.push((i, centre_x, centre_y));
            }
        }
        for (i, x, y) in fix {
            self.boxes[i].x = x;
            self.boxes[i].y = y;
        }
        for k in 0..self.pals.len() {
            let ev = self.cmd_pal.get(k).copied().unwrap_or(false);
            let p = &mut self.pals[k];
            if halt {
                continue;
            }
            if ev && p.n > 0 && p.evac <= 0.0 {
                p.evac = PAL_TIME;
            }
            if p.evac > 0.0 {
                p.evac -= dt;
                if p.evac <= 0.0 {
                    p.evac = 0.0;
                    p.n = 0;
                    self.pallets = self.pallets.saturating_add(1);
                    self.boxes.retain(|b| b.state != BoxState::Stacked(k));
                }
            }
        }
        // Caisses posées
        let n = self.boxes.len();
        for i in 0..n {
            let b = self.boxes[i];
            if b.state != BoxState::On {
                continue;
            }
            let (cx, cy) = (b.x.floor() as i32, b.y.floor() as i32);
            // Direction et vitesse de la case où est la caisse
            let mv: Option<(Dir, f32, f32)> = match lay.floor_at(cx, cy) {
                Some(Floor::Belt { d, run, lvl, .. }) => Some((d, motors.get(run).copied().unwrap_or(0.0), DECK0 + DECK_UP * lvl as f32)),
                Some(Floor::Lift { idx }) => {
                    let p = self.lift_pos[idx];
                    let on = self.cmd_lift.get(idx).map(|c| c.0).unwrap_or(false) && (p - p.round()).abs() <= 0.001;
                    Some((lay.lifts[idx].d, if on { 1.0 } else { 0.0 }, DECK0 + DECK_UP * p))
                }
                Some(Floor::Turn { idx }) => {
                    let a = self.turn_ang[idx];
                    let on = self.cmd_turn.get(idx).map(|c| c.0).unwrap_or(false) && (a <= 0.001 || a >= 0.999);
                    let d0 = lay.turns[idx].d;
                    // Position B : un quart de tour dans le sens des aiguilles d'une montre
                    let d = if a >= 0.5 { match d0 { Dir::E => Dir::S, Dir::S => Dir::W, Dir::W => Dir::N, Dir::N => Dir::E } } else { d0 };
                    Some((d, if on { 1.0 } else { 0.0 }, DECK0))
                }
                _ => None,
            };
            match (mv, lay.floor_at(cx, cy)) {
                (Some((d, speed, deck)), _) => {
                    let mut nb = b;
                    nb.vx = 0.0;
                    nb.vy = 0.0;
                    nb.z = deck;
                    let speed = speed.clamp(0.0, 1.0);
                    let cv = match lay.floor_at(cx, cy) {
                        Some(Floor::Belt { cv, .. }) => cv as f32,
                        _ => 0.0,
                    };
                    if speed > 0.001 {
                        let (d0x, d0y) = d.v();
                        let (ox, oy) = (b.x - (cx as f32 + 0.5), b.y - (cy as f32 + 0.5));
                        let a = ox * d0x + oy * d0y;
                        let l = -ox * d0y + oy * d0x;
                        let mut step = BELT_SPEED * speed * dt;
                        // Virage : quart de cercle de rayon 0,5 autour du coin (a = 0,5 ; l = cv × 0,5).
                        // Angle 0 à l'entrée (sur le bord, côté cv), π/2 à la sortie (centre du bord avant).
                        let arc = if cv != 0.0 && a < 0.5 {
                            let (ra, rl) = (a - 0.5, l - cv * 0.5);
                            let r = (ra * ra + rl * rl).sqrt();
                            if r > 0.2 && r < 0.8 && ra <= 0.0 && rl * cv <= 0.0 {
                                Some((-rl * cv).atan2(-ra).clamp(0.0, std::f32::consts::FRAC_PI_2))
                            } else {
                                None
                            }
                        } else {
                            None
                        };
                        // Aiguillage pivoté : la caisse part en biais jusqu'au milieu de la case, puis droit sur le côté.
                        let divert = match lay.idx(cx, cy).and_then(|i| lay.div_at[i]) {
                            Some((k, s)) if self.div_on.get(k).copied().unwrap_or(false) => Some(s as f32),
                            _ => None,
                        };
                        // Direction du mouvement : tangente au virage, côté de l'aiguillage, sinon celle de la case.
                        let (dx, dy) = match (arc, divert) {
                            (Some(th), _) => {
                                let (ta, tl) = (th.sin(), -cv * th.cos());
                                (ta * d0x - tl * d0y, ta * d0y + tl * d0x)
                            }
                            (None, Some(s)) => {
                                let (ta, tl) = if a < 0.0 { (std::f32::consts::FRAC_1_SQRT_2, s * std::f32::consts::FRAC_1_SQRT_2) } else { (0.0, s) };
                                (ta * d0x - tl * d0y, ta * d0y + tl * d0x)
                            }
                            _ => (d0x, d0y),
                        };
                        // Butée levée : la caisse s'arrête au milieu de la case.
                        if let Some(Some(s)) = lay.idx(cx, cy).map(|i| lay.stop_at[i]) {
                            if stops.get(s).copied().unwrap_or(false) && a <= 0.0 && a + step > 0.0 {
                                step = -a;
                            }
                        }
                        // Une caisse juste devant (à la même hauteur) bloque le passage.
                        let mut blocked = self.boxes.iter().enumerate().any(|(j, o)| {
                            if j == i || o.state != BoxState::On || (o.z - deck).abs() > 0.5 {
                                return false;
                            }
                            let (rx, ry) = (o.x - b.x, o.y - b.y);
                            let ra = rx * dx + ry * dy;
                            let rl = -rx * dy + ry * dx;
                            ra > 0.0 && ra < 1.0 && rl.abs() < 0.8
                        });
                        // Passage sur la case suivante : même hauteur, machine arrêtée en fin de course, palette qui accepte.
                        let (fx, fy) = ((b.x + dx * (step + 0.42)).floor() as i32, (b.y + dy * (step + 0.42)).floor() as i32);
                        if (fx, fy) != (cx, cy) {
                            match (self.deck(lay, fx, fy), lay.floor_at(fx, fy)) {
                                (Some((h, ready)), _) => blocked |= !ready || (h - deck).abs() > 0.05,
                                (None, Some(Floor::Pal { idx })) => {
                                    let p = self.pals[idx];
                                    blocked |= p.n >= PAL_CAP || p.evac > 0.0 || deck > DECK0 + 0.05;
                                }
                                _ => {}
                            }
                        }
                        if !blocked && step > 0.0 {
                            if let Some(th) = arc {
                                let th2 = th + step / 0.5;
                                let half = std::f32::consts::FRAC_PI_2;
                                let (na, nl) = if th2 >= half {
                                    (0.5 + (th2 - half) * 0.5, 0.0)
                                } else {
                                    (0.5 - 0.5 * th2.cos(), cv * 0.5 - cv * 0.5 * th2.sin())
                                };
                                nb.x = cx as f32 + 0.5 + na * d0x - nl * d0y;
                                nb.y = cy as f32 + 0.5 + na * d0y + nl * d0x;
                            } else {
                                let lat = if divert.is_some() { 0.0 } else { -l.clamp(-step, step) };
                                nb.x += dx * step - dy * lat;
                                nb.y += dy * step + dx * lat;
                            }
                            nb.vx = dx * BELT_SPEED * speed;
                            nb.vy = dy * BELT_SPEED * speed;
                        }
                    }
                    self.boxes[i] = nb;
                }
                (None, Some(Floor::Bin { idx })) => {
                    let m = if b.mat == Mat::Metal { 1 } else { 0 };
                    self.bins[idx][m] = self.bins[idx][m].saturating_add(1);
                    let sz = (b.size as usize).min(2);
                    self.bin_sizes[idx][sz] = self.bin_sizes[idx][sz].saturating_add(1);
                    let c = (b.col as usize).min(3);
                    self.bin_cols[idx][c] = self.bin_cols[idx][c].saturating_add(1);
                    self.boxes[i].state = BoxState::ToBin(idx);
                    self.boxes[i].t = 0.0;
                }
                (None, Some(Floor::Pal { idx })) if self.pals[idx].n < PAL_CAP && self.pals[idx].evac <= 0.0 => {
                    // Posée sur la palette : 2 × 2 places
                    let k = self.pals[idx].n as usize;
                    self.pals[idx].n += 1;
                    let (px, py) = lay.pals[idx];
                    let o = [(-0.22, -0.22), (0.22, -0.22), (-0.22, 0.22), (0.22, 0.22)][k.min(3)];
                    let bb = &mut self.boxes[i];
                    bb.state = BoxState::Stacked(idx);
                    bb.x = px as f32 + 0.5 + o.0;
                    bb.y = py as f32 + 0.5 + o.1;
                    bb.z = 0.25;
                    bb.t = 0.0;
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
                // Les vérins sont au sol : ils ne touchent pas les caisses des convoyeurs en hauteur.
                if b.state != BoxState::On || b.z > DECK0 + 0.5 {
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
                BoxState::Stacked(k) => {
                    // Évacuation : la palette part en glissant
                    if self.pals[k].evac > 0.0 {
                        b.t = 1.0 - self.pals[k].evac / PAL_TIME;
                    }
                }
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
        self.boxes.retain(|b| matches!(b.state, BoxState::On | BoxState::Stacked(_)) || b.t < 1.2);
        // Arrivées de caisses : selon la cadence, si l'automate l'autorise et sans dépasser le maximum.
        for k in 0..lay.srcs.len() {
            let def = lay.srcs[k];
            let c = def.c;
            let (sx, sy) = c.d.step();
            let (tx, ty) = (c.x + sx, c.y + sy);
            let ok = self.deck(lay, tx, ty).map(|(h, ready)| ready && (h - DECK0).abs() < 0.05).unwrap_or(false);
            let (fx, fy) = (tx as f32 + 0.5, ty as f32 + 0.5);
            let free = !self.boxes.iter().any(|b| b.state == BoxState::On && (b.z - DECK0).abs() < 0.5 && (b.x - fx).abs() < 1.2 && (b.y - fy).abs() < 1.2);
            let manual = self.drop_req[k];
            let manual = manual && !halt;
            let allowed = !halt && (!def.named || self.src_on.get(k).copied().unwrap_or(false)) && (def.max == 0 || self.src_count[k] < def.max);
            if ok && free && self.boxes.len() < MAX_BOXES && (allowed || manual) {
                self.src_timers[k] += dt;
                if self.src_timers[k] >= self.src_next[k] || manual {
                    self.src_timers[k] = 0.0;
                    self.drop_req[k] = false;
                    if !manual {
                        self.src_count[k] = self.src_count[k].saturating_add(1);
                    }
                    self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    let r01 = ((self.rng >> 8) & 0xffff) as f32 / 65_535.0;
                    self.src_next[k] = (def.every as f32 + def.rand as f32 * r01) / 1000.0;
                    let mat = match def.kind {
                        SrcKind::Carton => Mat::Carton,
                        SrcKind::Metal => Mat::Metal,
                        SrcKind::Mix => {
                            self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                            if (self.rng >> 16) & 1 == 1 { Mat::Metal } else { Mat::Carton }
                        }
                    };
                    let size = if def.size >= 3 {
                        self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                        ((self.rng >> 20) % 3) as u8
                    } else {
                        def.size
                    };
                    self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    let code = 1 + ((self.rng >> 18) % 3) as u8;
                    let col = if def.colors {
                        self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                        1 + ((self.rng >> 17) % 3) as u8
                    } else {
                        0
                    };
                    self.boxes.push(Crate { x: fx, y: fy, z: DECK0, mat, size, state: BoxState::On, t: 0.0, code, col, vx: 0.0, vy: 0.0 });
                }
            } else if !(ok && free) {
                self.src_timers[k] = 0.0;
            }
        }
    }
}
