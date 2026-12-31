//! La scène : des pièces posées librement sur le sol, et leur description.
//!
//! Repère : x vers l'est, y vers le sud (en mètres), z vers le haut. Chaque pièce a une position
//! (son centre, ou son point d'entrée pour une courbe), une hauteur et un angle (0 vers l'est, 90° vers le sud).
//! Deux formats de texte sont lus :
//! - format 1 (`learnio-scene 1`) : pièces posées sur une grille de cases de 1 m (anciennes usines) ;
//! - format 2 (`learnio-scene 2`) : pièces placées librement, comme dans un logiciel de CAO ;
//! - format 3 (`learnio-scene 3`) : comme le 2, mais les cellules, inductifs et lasers détectent à l'endroit exact où
//!   ils sont posés (avant, ils voyaient les caisses 40 à 50 cm trop tard) ;
//! - format 4 (`learnio-scene 4`) : les caisses ont leurs vraies dimensions (avant : 84 cm de long pour toutes), et une
//!   butée arrête l'avant de la caisse (avant : son centre).
//! - format 5 (`learnio-scene 5`) : la cadence d'une arrivée est le temps réel entre deux caisses (avant : comptée une
//!   fois la place libre devant l'arrivée, soit 1 s de plus à pleine vitesse), et la détection directe (`portee=`) vise
//!   en travers de la bande depuis son bord (avant : le long de la bande, vers l'amont).
//! En lisant une scène 1, 2 ou 3, on déplace les capteurs et les butées (voir `convert_old`) pour que le centre de la
//! caisse soit au même endroit qu'avant quand elle est vue ou arrêtée ; en lisant une scène 1 à 4, on ajoute 1 s à la
//! cadence des arrivées : même rythme qu'avant tant que la bande tourne (sur une ligne qui s'arrête souvent, les
//! caisses arrivent plus régulièrement qu'avant, donc un peu plus nombreuses), et on recule chaque détection directe
//! de son ancienne portée, pour qu'elle voie l'avant de la caisse au même endroit.
//! Le format 1 est traduit en positions : centre de la case, virages et tronçons retrouvés automatiquement.
//! Tout est vérifié ici avant usage. Le mouvement des caisses est dans `motion.rs`.

use crate::plc::is_keyword;
pub use crate::motion::{BoxState, Crate, PalSt, Sim, TankSt};

pub const MAX_SCENE_SRC: usize = 16_000;
pub const MAX_W: usize = 24;
pub const MAX_H: usize = 16;
/// Sol du format 2, en mètres
pub const MAX_W2: f32 = 60.0;
pub const MAX_H2: f32 = 40.0;
pub const MAX_IO: usize = 64;
pub const MAX_BOXES: usize = 24;
pub const MAX_PUSH: usize = 16;
pub const MAX_BINS: usize = 16;
const MAX_PARTS: usize = 240;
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
/// Hauteur du dessus d'un convoyeur au sol (unité interne : 1 = 0,6 m), et d'un étage à l'autre.
pub const DECK0: f32 = 1.0;
pub const DECK_UP: f32 = 1.2;
/// Mètres par unité de hauteur interne, et hauteur d'un étage en mètres.
pub const M_PER_DECK: f32 = 0.6;
pub const LEVEL_M: f32 = 0.72;
/// Temps pour monter ou descendre d'un étage.
pub const LIFT_TIME: f32 = 2.0;
/// Étages : 0 (sol) à 3.
pub const MAX_LVL: u8 = 3;
pub const TURN_TIME: f32 = 1.0;
pub const PAL_CAP: u32 = 4;
pub const PAL_TIME: f32 = 2.0;
/// Poids des caisses en grammes : [petite, moyenne, grande], carton puis métal.
/// Longueur, largeur et hauteur des caisses petites, moyennes et grandes, en mètres
pub const BOX_DIMS: [[f32; 3]; 3] = [[0.30, 0.25, 0.24], [0.50, 0.40, 0.40], [0.70, 0.50, 0.58]];
/// Limites des caisses sur mesure en centimètres : longueur, largeur, hauteur
pub const DIM_LIMITS: [[u8; 2]; 3] = [[20, 80], [20, 55], [15, 60]];
/// Hauteur des cellules basse, moyenne et haute au-dessus de la bande, en mètres (comme dans la vue 3D)
pub const CELL_H: [f32; 3] = [0.10, 0.32, 0.49];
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
/// Portée du capteur laser, en mètres.
pub const LASER_RANGE: f32 = 5.0;

pub const BELT_SPEED: f32 = 1.2; // mètres par seconde
pub const ROD_TIME: f32 = 0.5; // secondes pour une course complète du vérin
pub const ROD_STROKE: f32 = 1.15; // mètres

/// Tolérance pour relier deux pièces bout à bout (en mètres)
const JOIN: f32 = 0.05;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Dir {
    E,
    S,
    W,
    N,
}

impl Dir {
    fn angle(self) -> f32 {
        match self {
            Dir::E => 0.0,
            Dir::S => std::f32::consts::FRAC_PI_2,
            Dir::W => std::f32::consts::PI,
            Dir::N => -std::f32::consts::FRAC_PI_2,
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

/// Position d'une pièce : x, y en mètres, z hauteur au-dessus du sol en mètres, angle en radians.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub a: f32,
}

impl Pose {
    pub fn u(&self) -> (f32, f32) {
        (self.a.cos(), self.a.sin())
    }
    /// Hauteur interne du dessus d'un convoyeur posé à cette hauteur
    pub fn deck(&self) -> f32 {
        DECK0 + self.z / M_PER_DECK
    }
    /// Point à `a` devant et `l` sur la droite (repère de la pièce)
    pub fn at(&self, a: f32, l: f32) -> (f32, f32) {
        let (ux, uy) = self.u();
        (self.x + a * ux - l * uy, self.y + a * uy + l * ux)
    }
    /// Coordonnées d'un point dans le repère de la pièce : (devant, à droite)
    pub fn local(&self, x: f32, y: f32) -> (f32, f32) {
        let (ux, uy) = self.u();
        let (ox, oy) = (x - self.x, y - self.y);
        (ox * ux + oy * uy, -ox * uy + oy * ux)
    }
}

/// Un appui : surface sur laquelle une caisse avance.
#[derive(Clone, Copy, Debug)]
pub enum SupKind {
    /// Convoyeur droit : `hl` demi-longueur ; `p` est son centre.
    Belt { run: usize, hl: f32 },
    /// Convoyeur courbe : `p` est le point d'entrée (et la direction à l'entrée), `r` le rayon de la ligne médiane,
    /// `sweep` l'angle tourné (positif : vers la droite), (`cx`, `cy`) le centre du cercle, `a0` l'angle du rayon à l'entrée,
    /// `w` le sens de rotation (+1 ou -1).
    Curve { run: usize, r: f32, sweep: f32, cx: f32, cy: f32, a0: f32, w: f32 },
    /// Plateau d'ascenseur (hauteur variable) et table tournante (direction variable), 1 × 1 m
    Lift { idx: usize },
    Turn { idx: usize },
}

#[derive(Clone, Copy, Debug)]
pub struct Support {
    pub kind: SupKind,
    pub p: Pose,
    /// Numéro de la pièce (ordre du texte)
    pub part: usize,
}

/// Repère d'une caisse sur un appui : `a` le long (depuis le centre, ou l'abscisse sur la courbe), `l` en travers,
/// (`tx`, `ty`) la direction d'avance.
#[derive(Clone, Copy, Debug)]
pub struct OnSup {
    pub a: f32,
    pub l: f32,
    pub tx: f32,
    pub ty: f32,
}

pub(crate) fn wrap(a: f32) -> f32 {
    let mut a = a % std::f32::consts::TAU;
    if a > std::f32::consts::PI {
        a -= std::f32::consts::TAU;
    }
    if a <= -std::f32::consts::PI {
        a += std::f32::consts::TAU;
    }
    a
}

impl Support {
    /// La caisse en (x, y) est-elle sur cet appui (vu d'en haut) ? Renvoie son repère sur l'appui.
    pub fn locate(&self, x: f32, y: f32, turn_b: bool) -> Option<OnSup> {
        self.locate_tol(x, y, turn_b, 1e-4)
    }
    /// Comme `locate`, avec une marge (en mètres) le long de l'appui : rattrape les petits jours entre deux convoyeurs.
    pub fn locate_tol(&self, x: f32, y: f32, turn_b: bool, tol: f32) -> Option<OnSup> {
        match self.kind {
            SupKind::Belt { hl, .. } => {
                let (a, l) = self.p.local(x, y);
                let (tx, ty) = self.p.u();
                if a.abs() <= hl + tol && l.abs() <= 0.5 + 1e-4 {
                    Some(OnSup { a, l, tx, ty })
                } else {
                    None
                }
            }
            SupKind::Curve { r, sweep, cx, cy, a0, w, .. } => {
                let (vx, vy) = (x - cx, y - cy);
                let d = (vx * vx + vy * vy).sqrt();
                if d < 1e-4 || (d - r).abs() > 0.5 + 1e-4 {
                    return None;
                }
                let th = wrap(vy.atan2(vx) - a0) * w;
                if th * r < -tol || (th - sweep.abs()) * r > tol {
                    return None;
                }
                let (tx, ty) = (-vy / d * w, vx / d * w);
                Some(OnSup { a: th * r, l: d - r, tx, ty })
            }
            SupKind::Lift { .. } | SupKind::Turn { .. } => {
                let p = if turn_b { Pose { a: self.p.a + std::f32::consts::FRAC_PI_2, ..self.p } } else { self.p };
                let (a, l) = p.local(x, y);
                let (tx, ty) = p.u();
                if a.abs() <= 0.5 + tol && l.abs() <= 0.5 + 1e-4 {
                    Some(OnSup { a, l, tx, ty })
                } else {
                    None
                }
            }
        }
    }
    /// Point de départ et d'arrivée des caisses, avec leur direction.
    pub fn ends(&self) -> ((f32, f32, f32, f32), (f32, f32, f32, f32)) {
        match self.kind {
            SupKind::Belt { hl, .. } => {
                let (ux, uy) = self.p.u();
                let s = self.p.at(-hl, 0.0);
                let e = self.p.at(hl, 0.0);
                ((s.0, s.1, ux, uy), (e.0, e.1, ux, uy))
            }
            SupKind::Curve { r, sweep, cx, cy, a0, w, .. } => {
                let (ux, uy) = self.p.u();
                let ang = a0 + w * sweep.abs();
                let (ex, ey) = (cx + r * ang.cos(), cy + r * ang.sin());
                ((self.p.x, self.p.y, ux, uy), (ex, ey, -ang.sin() * w, ang.cos() * w))
            }
            SupKind::Lift { .. } | SupKind::Turn { .. } => {
                let (ux, uy) = self.p.u();
                let s = self.p.at(-0.5, 0.0);
                let e = self.p.at(0.5, 0.0);
                ((s.0, s.1, ux, uy), (e.0, e.1, ux, uy))
            }
        }
    }
    pub fn run(&self) -> Option<usize> {
        match self.kind {
            SupKind::Belt { run, .. } | SupKind::Curve { run, .. } => Some(run),
            _ => None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct IoDef {
    pub name: String,
    pub input: bool,
    /// sens, las, rentre, sorti, btn, pot, detat, dvit, motor, push, stop, lamp, dcmd, dcons, disp…
    pub kind: &'static str,
    /// Vrai pour une valeur numérique (mot), faux pour un tout ou rien.
    pub int: bool,
    /// Numéro de la pièce (dans l'ordre du texte de la scène).
    pub part: usize,
}

/// Une citerne : vannes proportionnelles ou tout ou rien, pompe de vidange, consommation variable.
#[derive(Clone, Copy, Debug)]
pub struct TankDef {
    pub p: Pose,
    pub prop: bool,
    pub pump: bool,
    pub conso: bool,
}

/// Arrivée de caisses : cadence (ms), part au hasard (ms), nombre maximal (0 : sans limite), commandée par l'automate.
#[derive(Clone, Copy, Debug)]
pub struct SrcDef {
    pub p: Pose,
    pub kind: SrcKind,
    /// 0 petites, 1 moyennes, 2 grandes, 3 variées, 4 sur mesure (voir `dims`)
    pub size: u8,
    /// Sur mesure : minimum et maximum de la longueur, de la largeur et de la hauteur, en centimètres
    pub dims: [[u8; 2]; 3],
    pub every: u32,
    pub rand: u32,
    pub max: u32,
    pub named: bool,
    /// Caisses peintes au hasard en rouge, vert ou bleu
    pub colors: bool,
}

/// Capteur : position, direction de la bande sous lui (repère), appui porteur, genre, contact inversé, hauteur de détection.
#[derive(Clone, Copy, Debug)]
pub struct SensDef {
    pub p: Pose,
    pub host: usize,
    pub kind: SensKind,
    pub nf: bool,
    pub lvl: u8,
    /// Posé sur un ascenseur ou une table tournante
    pub on_mach: bool,
    /// Réglages en données (capteurs tout ou rien), pour ajouter des genres de capteurs sans toucher au moteur :
    /// portée en mètres (0 = faisceau en travers de la bande ; sinon visée le long de la bande, vers l'amont,
    /// comme le laser, et vrai si une caisse est à moins de cette distance)
    pub reach: f32,
    /// Matière vue : 0 toutes, 1 métal seulement, 2 carton seulement
    pub mat: u8,
    /// Couleur vue : 0 toutes, 1 rouge, 2 vert, 3 bleu
    pub col: u8,
}

/// Options en données d'un capteur tout ou rien (voir SensDef).
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct SensOpt {
    pub reach: f32,
    pub mat: u8,
    pub col: u8,
}

/// Butée ou aiguillage : appui (convoyeur droit), position le long de l'appui, côté (aiguillage : +1 droite, -1 gauche).
#[derive(Clone, Copy, Debug)]
pub struct Gate {
    pub host: usize,
    pub at: f32,
    pub side: i8,
}

#[derive(Debug)]
pub struct Layout {
    /// Taille du sol en mètres
    pub w: f32,
    pub h: f32,
    pub supports: Vec<Support>,
    pub srcs: Vec<SrcDef>,
    /// Numéro de pièce de chaque arrivée
    pub src_parts: Vec<usize>,
    pub lifts: Vec<Pose>,
    /// Nombre d'étages desservis par chaque ascenseur (2 à 4).
    pub lift_n: Vec<u8>,
    pub turns: Vec<Pose>,
    pub pals: Vec<Pose>,
    pub bins: Vec<Pose>,
    pub pushers: Vec<Pose>,
    pub sensors: Vec<SensDef>,
    /// Variateurs : (tronçon piloté, durée de rampe en ms)
    pub drives: Vec<(usize, u32)>,
    /// Tronçon de chaque moteur tout ou rien, dans l'ordre des sorties
    pub motor_runs: Vec<usize>,
    pub n_pot: usize,
    pub n_disp: usize,
    pub stops: Vec<Gate>,
    pub divs: Vec<Gate>,
    pub n_runs: usize,
    pub tanks: Vec<TankDef>,
    /// Numéro de pièce de chaque citerne (pour relier ses entrées/sorties).
    pub tank_parts: Vec<usize>,
    pub n_btn: usize,
    pub n_lamp: usize,
    /// Numéros (parmi les boutons du pupitre) des arrêts d'urgence et des portes de sécurité (bouton « enfoncé » = porte ouverte).
    pub aru_btn: Vec<usize>,
    pub door_btn: Vec<usize>,
    /// Portes à verrou : (numéro de bouton de la porte, pièce). La sortie « dlock » de la même pièce la déverrouille.
    pub door_locks: Vec<(usize, usize)>,
    pub n_div: usize,
    pub n_light: usize,
    pub io: Vec<IoDef>,
    pub n_inputs: usize,
    /// La même scène au format 2 (pour l'éditeur)
    pub v2: String,
    /// Écran opérateur et alarmes
    pub hmi: crate::hmi::Hmi,
}

fn err<T>(line: usize, msg: &str) -> Result<T, String> {
    Err(format!("Scène, ligne {} : {}", line, msg))
}

fn check_name(raw: &str, line: usize, used: &mut Vec<String>) -> Result<String, String> {
    let n = valid_name(raw, line)?;
    if used.contains(&n) {
        return err(line, &format!("le nom « {} » est déjà utilisé", n));
    }
    used.push(n.clone());
    Ok(n)
}

fn valid_name(raw: &str, line: usize) -> Result<String, String> {
    let n = raw.to_ascii_uppercase();
    let mut ch = n.chars();
    let first_ok = matches!(ch.next(), Some(c) if c.is_ascii_alphabetic() || c == '_');
    if !first_ok || n.len() > 20 || !n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return err(line, &format!("nom « {} » invalide (lettres, chiffres et _, 20 caractères au plus)", raw));
    }
    if is_keyword(&n) {
        return err(line, &format!("« {} » est un mot réservé du langage", n));
    }
    Ok(n)
}

/// Nombre écrit dans le texte : au plus 3 décimales, avec un point.
fn fnum(v: f32) -> String {
    let r = (v * 1000.0).round() / 1000.0;
    let s = format!("{:.3}", if r == 0.0 { 0.0 } else { r });
    let s = s.trim_end_matches('0').trim_end_matches('.').to_string();
    if s.is_empty() { "0".to_string() } else { s }
}

/// Rectangle tourné (vu d'en haut) : centre, direction, demi-longueur, demi-largeur ; hauteur de pose (m).
#[derive(Clone, Copy, Debug)]
struct Rect {
    x: f32,
    y: f32,
    ux: f32,
    uy: f32,
    hl: f32,
    hw: f32,
    z: f32,
}

/// Emprise au sol : un rectangle tourné, ou une bande en arc de cercle (convoyeur courbe).
#[derive(Clone, Copy, Debug)]
enum Shape {
    R(Rect),
    /// Centre, rayon, angle du rayon à l'entrée, sens, angle tourné (valeur absolue), hauteur
    A { cx: f32, cy: f32, r: f32, a0: f32, w: f32, sw: f32, z: f32 },
}

impl Shape {
    fn z(&self) -> f32 {
        match self {
            Shape::R(r) => r.z,
            Shape::A { z, .. } => *z,
        }
    }
    /// Le point est-il à l'intérieur, à plus de `m` du bord ?
    fn inside(&self, x: f32, y: f32, m: f32) -> bool {
        match *self {
            Shape::R(r) => {
                let (dx, dy) = (x - r.x, y - r.y);
                (dx * r.ux + dy * r.uy).abs() < r.hl - m && (-dx * r.uy + dy * r.ux).abs() < r.hw - m
            }
            Shape::A { cx, cy, r, a0, w, sw, .. } => {
                let (vx, vy) = (x - cx, y - cy);
                let d = (vx * vx + vy * vy).sqrt();
                if (d - r).abs() >= 0.5 - m || d < 1e-3 {
                    return false;
                }
                let th = wrap(vy.atan2(vx) - a0) * w;
                th * d > m && (sw - th) * d > m
            }
        }
    }
    /// Points de l'emprise, pour tester les recouvrements avec une forme quelconque
    fn samples(&self) -> Vec<(f32, f32)> {
        let mut v = Vec::new();
        match *self {
            Shape::R(r) => {
                let (na, nl) = (((r.hl * 2.0) / 0.2).ceil().max(2.0) as i32, ((r.hw * 2.0) / 0.2).ceil().max(2.0) as i32);
                for i in 0..=na {
                    for j in 0..=nl {
                        let a = -r.hl + 2.0 * r.hl * i as f32 / na as f32;
                        let l = -r.hw + 2.0 * r.hw * j as f32 / nl as f32;
                        v.push((r.x + a * r.ux - l * r.uy, r.y + a * r.uy + l * r.ux));
                    }
                }
            }
            Shape::A { cx, cy, r, a0, w, sw, .. } => {
                let nt = ((sw * (r + 0.5)) / 0.2).ceil().max(2.0) as i32;
                for i in 0..=nt {
                    let ang = a0 + w * sw * i as f32 / nt as f32;
                    for j in 0..=5 {
                        let d = r - 0.5 + j as f32 * 0.2;
                        if d > 0.0 {
                            v.push((cx + d * ang.cos(), cy + d * ang.sin()));
                        }
                    }
                }
            }
        }
        v
    }
    fn overlaps(&self, o: &Shape) -> bool {
        let m = 0.03;
        if let (Shape::R(a), Shape::R(b)) = (self, o) {
            return a.overlaps(b);
        }
        self.samples().iter().any(|(x, y)| o.inside(*x, *y, m)) || o.samples().iter().any(|(x, y)| self.inside(*x, *y, m))
    }
}

impl Rect {
    fn of(p: &Pose, hl: f32, hw: f32) -> Rect {
        let (ux, uy) = p.u();
        Rect { x: p.x, y: p.y, ux, uy, hl, hw, z: p.z }
    }
    /// Recouvrement (axes séparateurs), avec une petite marge pour que deux pièces qui se touchent ne se gênent pas.
    fn overlaps(&self, o: &Rect) -> bool {
        let m = 0.03;
        let axes = [(self.ux, self.uy), (-self.uy, self.ux), (o.ux, o.uy), (-o.uy, o.ux)];
        let (dx, dy) = (o.x - self.x, o.y - self.y);
        for (ax, ay) in axes {
            let r1 = (self.hl - m) * (self.ux * ax + self.uy * ay).abs() + (self.hw - m) * (-self.uy * ax + self.ux * ay).abs();
            let r2 = (o.hl - m) * (o.ux * ax + o.uy * ay).abs() + (o.hw - m) * (-o.uy * ax + o.ux * ay).abs();
            if (dx * ax + dy * ay).abs() >= r1 + r2 {
                return false;
            }
        }
        true
    }
}

/// Une pièce lue, avant assemblage. Les pièces « posées » ont une position.
enum P {
    /// Convoyeur droit : position (centre), nom du moteur, longueur, rouleaux
    Conv(Pose, Option<String>, f32, bool),
    /// Convoyeur courbe : position (entrée), nom du moteur, rayon, angle tourné (radians, positif à droite)
    Curve(Pose, Option<String>, f32, f32),
    Src(SrcDef, Option<String>),
    Lift(Pose, String, u8),
    Turn(Pose, String),
    Pal(Pose, String),
    Bin(Pose),
    Push(Pose, String),
    Sens(Pose, SensKind, String, bool, u8, SensOpt),
    Vfd(Pose, String, u32),
    Pot(String),
    Disp(String),
    Stop(Pose, String),
    Btn(String),
    Lamp(String),
    Tank(TankDef, String),
    Aru(String),
    /// Porte de sécurité. 3e champ : porte à verrou (sortie NOM_DEV pour la déverrouiller).
    /// 4e champ : barrière immatérielle (même contact : 1 libre, 0 franchie ; son entrée est du genre « immat »).
    Door(Pose, String, bool, bool),
    Div(Pose, String, i8),
    Light(Pose, String),
    Deco(Pose, bool),
}

impl Layout {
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
    /// Numéro de pièce -> rang parmi les pièces du même genre (ascenseurs, tables, palettiseurs, arrivées)
    pub fn part_rank(&self, io: &IoDef) -> usize {
        self.io.iter().filter(|d| d.kind == io.kind && d.part < io.part).count()
    }
    /// Numéro d'ascenseur d'une pièce (rang parmi les ascenseurs).
    pub fn lift_of(&self, part: usize) -> usize {
        self.io.iter().filter(|d| d.kind == "lm" && d.part < part).count()
    }
    /// Numéro de citerne d'une pièce, s'il y en a une.
    pub fn tank_of(&self, part: usize) -> Option<usize> {
        self.tank_parts.iter().position(|p| *p == part)
    }
    pub fn sensor_nf(&self, k: usize) -> bool {
        self.sensors.get(k).map(|s| s.nf).unwrap_or(false)
    }

    /// Lit et vérifie le texte d'une scène (format 1 ou 2).
    pub fn parse(src: &str) -> Result<Layout, String> {
        if src.len() > MAX_SCENE_SRC {
            return Err(format!("Scène trop grande (maximum {} caractères).", MAX_SCENE_SRC));
        }
        let mut version = 0u8;
        let mut floor: Option<(f32, f32)> = None;
        let mut parts: Vec<(P, usize)> = Vec::new();
        // Lignes du format 2 pour les pièces sans position (pupitre), dans l'ordre
        let mut used: Vec<String> = Vec::new();
        // Noms de moteurs de convoyeurs (format 2 : plusieurs convoyeurs peuvent partager un moteur)
        let mut belt_names: Vec<String> = Vec::new();
        let mut hmi = crate::hmi::Hmi::default();
        for (ln, raw) in src.lines().enumerate() {
            let line = ln + 1;
            let t: Vec<&str> = raw.split_whitespace().collect();
            if t.is_empty() || t[0].starts_with('#') {
                continue;
            }
            if version == 0 {
                if t.len() == 2 && t[0] == "learnio-scene" && matches!(t[1], "1" | "2" | "3" | "4" | "5") {
                    version = match t[1] {
                        "1" => 1,
                        "2" => 2,
                        "3" => 3,
                        "4" => 4,
                        _ => 5,
                    };
                    continue;
                }
                return err(line, "la première ligne doit être « learnio-scene 5 » (ou 1 à 4 : anciens formats)");
            }
            let v1 = version == 1;
            if (v1 && t[0] == "grid") || (!v1 && t[0] == "sol") {
                if floor.is_some() || t.len() != 3 {
                    return err(line, if v1 { "ligne « grid largeur hauteur » attendue, une seule fois" } else { "ligne « sol largeur profondeur » attendue, une seule fois" });
                }
                if v1 {
                    let w: usize = t[1].parse().map_err(|_| format!("Scène, ligne {} : largeur invalide", line))?;
                    let h: usize = t[2].parse().map_err(|_| format!("Scène, ligne {} : hauteur invalide", line))?;
                    if !(4..=MAX_W).contains(&w) || !(4..=MAX_H).contains(&h) {
                        return err(line, &format!("grille de 4 × 4 à {} × {} cases", MAX_W, MAX_H));
                    }
                    floor = Some((w as f32, h as f32));
                } else {
                    let w: f32 = t[1].parse().map_err(|_| format!("Scène, ligne {} : largeur invalide", line))?;
                    let h: f32 = t[2].parse().map_err(|_| format!("Scène, ligne {} : profondeur invalide", line))?;
                    if !(w.is_finite() && h.is_finite() && (4.0..=MAX_W2).contains(&w) && (4.0..=MAX_H2).contains(&h)) {
                        return err(line, &format!("sol de 4 × 4 à {} × {} mètres", MAX_W2, MAX_H2));
                    }
                    floor = Some((w, h));
                }
                continue;
            }
            let (w, h) = match floor {
                Some(g) => g,
                None => return err(line, if v1 { "la ligne « grid » doit venir avant les pièces" } else { "la ligne « sol » doit venir avant les pièces" }),
            };
            // Écran opérateur et alarmes : pas des pièces, ils ne comptent pas dans la liste
            if t[0] == "ecran" || t[0] == "alarme" {
                hmi.line(&t).or_else(|e| err(line, &e))?;
                continue;
            }
            if parts.len() >= MAX_PARTS {
                return err(line, "trop de pièces");
            }
            let desk = matches!(t[0], "pot" | "disp" | "btn" | "lamp" | "aru");
            // Position : format 1, x y entiers (case) et parfois une direction ; format 2, x y z angle.
            // `tail` : les options qui suivent la position.
            let (pose, tail): (Pose, Vec<&str>) = if desk {
                (Pose { x: 0.0, y: 0.0, z: 0.0, a: 0.0 }, t[1..].to_vec())
            } else if v1 {
                if t.len() < 3 {
                    return err(line, "position x y attendue");
                }
                let x: usize = t[1].parse().map_err(|_| format!("Scène, ligne {} : position invalide", line))?;
                let y: usize = t[2].parse().map_err(|_| format!("Scène, ligne {} : position invalide", line))?;
                if x as f32 >= w || y as f32 >= h {
                    return err(line, "pièce en dehors de la grille");
                }
                let mut tail: Vec<&str> = t[3..].to_vec();
                // Direction (format 1) : juste après la position, sauf le décor (après son genre)
                let mut a = 0.0;
                let has_dir = matches!(t[0], "conv" | "lift" | "turn" | "src" | "push" | "door");
                if has_dir {
                    match tail.first().and_then(|s| Dir::parse(s)) {
                        Some(d) => {
                            a = d.angle();
                            tail.remove(0);
                        }
                        None => return err(line, "direction attendue : E, S, O ou N"),
                    }
                } else if t[0] == "deco" {
                    match tail.get(1).and_then(|s| Dir::parse(s)) {
                        Some(d) => {
                            a = d.angle();
                            tail.remove(1);
                        }
                        None => return err(line, "un décor s'écrit : deco x y barriere|rayonnage|armoire|cone|marquage direction"),
                    }
                }
                (Pose { x: x as f32 + 0.5, y: y as f32 + 0.5, z: 0.0, a }, tail)
            } else {
                if t.len() < 5 {
                    return err(line, "position attendue : x y z angle (mètres et degrés)");
                }
                let mut v = [0f32; 4];
                for (k, item) in v.iter_mut().enumerate() {
                    *item = match t[1 + k].parse::<f32>() {
                        Ok(f) if f.is_finite() => f,
                        _ => return err(line, "position invalide : x y z angle"),
                    };
                }
                if v[0] < 0.0 || v[1] < 0.0 || v[0] > w || v[1] > h {
                    return err(line, "pièce en dehors du sol");
                }
                if !(0.0..=4.0).contains(&v[2]) {
                    return err(line, "hauteur de 0 à 4 mètres");
                }
                if v[3].abs() > 3600.0 {
                    return err(line, "angle invalide");
                }
                (Pose { x: v[0], y: v[1], z: v[2], a: wrap(v[3].to_radians()) }, t[5..].to_vec())
            };
            let tl = &tail;
            let p = match t[0] {
                "conv" if v1 => {
                    if tl.len() > 3 {
                        return err(line, "trop d'éléments sur la ligne");
                    }
                    // Options : rouleaux (dessin seulement), haut (convoyeur en hauteur), et le nom du moteur
                    let (mut name, mut lvl, mut rol) = (None, 0u8, false);
                    for o in tl.iter() {
                        match *o {
                            "rouleaux" if !rol => rol = true,
                            "haut" | "etage1" if lvl == 0 => lvl = 1,
                            "etage2" if lvl == 0 => lvl = 2,
                            "etage3" if lvl == 0 => lvl = 3,
                            n if name.is_none() => name = Some(check_name(n, line, &mut used)?),
                            _ => return err(line, "un convoyeur s'écrit : conv x y direction [NOM] [rouleaux] [haut|etage2|etage3]"),
                        }
                    }
                    P::Conv(Pose { z: lvl as f32 * LEVEL_M, ..pose }, name, 1.0, rol)
                }
                "conv" | "courbe" => {
                    // Format 2 : conv x y z a NOM long L [rouleaux] ; courbe x y z a NOM rayon R angle A
                    let bad = if t[0] == "conv" { "un convoyeur s'écrit : conv x y z angle NOM long L [rouleaux]" } else { "un convoyeur courbe s'écrit : courbe x y z angle NOM rayon R angle A" };
                    let name = match tl.first() {
                        Some(n) => valid_name(n, line)?,
                        None => return err(line, bad),
                    };
                    // Plusieurs convoyeurs peuvent partager un moteur, mais pas un nom pris par une autre pièce.
                    if !belt_names.contains(&name) {
                        if used.contains(&name) {
                            return err(line, &format!("le nom « {} » est déjà utilisé", name));
                        }
                        used.push(name.clone());
                        belt_names.push(name.clone());
                    }
                    let num = |k: &str| -> Option<f32> { tl.iter().position(|s| *s == k).and_then(|i| tl.get(i + 1)).and_then(|s| s.parse::<f32>().ok()).filter(|v| v.is_finite()) };
                    if t[0] == "conv" {
                        let len = match num("long") {
                            Some(l) if (0.5..=20.0).contains(&l) => l,
                            _ => return err(line, "longueur de convoyeur de 0,5 à 20 mètres (long L)"),
                        };
                        let rol = tl.contains(&"rouleaux");
                        if tl.len() != 3 + rol as usize {
                            return err(line, bad);
                        }
                        P::Conv(pose, Some(name), len, rol)
                    } else {
                        let r = match num("rayon") {
                            Some(r) if (0.5..=5.0).contains(&r) => r,
                            _ => return err(line, "rayon de courbe de 0,5 à 5 mètres"),
                        };
                        let sw = match num("angle") {
                            Some(a) if a.abs() >= 5.0 && a.abs() <= 180.0 => a.to_radians(),
                            _ => return err(line, "angle de courbe de 5 à 180 degrés (négatif : vers la gauche)"),
                        };
                        if tl.len() != 5 {
                            return err(line, bad);
                        }
                        P::Curve(pose, Some(name), r, sw)
                    }
                }
                "lift" | "turn" => {
                    let lift = t[0] == "lift";
                    // Ascenseur : 2 étages par défaut (sol et étage 1), jusqu'à 4 avec « etages N ».
                    let floors: u8 = if lift && tl.len() == 3 && tl[1] == "etages" {
                        match tl[2].parse::<u8>() {
                            Ok(v) if (2..=MAX_LVL + 1).contains(&v) => v,
                            _ => return err(line, "un ascenseur dessert de 2 à 4 étages"),
                        }
                    } else if tl.len() == 1 {
                        2
                    } else {
                        return err(line, if lift { "un ascenseur s'écrit : lift (position) NOM [etages 2 à 4]" } else { "une table tournante s'écrit : turn (position) NOM" });
                    };
                    let n = check_name(tl[0], line, &mut used)?;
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
                        P::Lift(pose, n, floors)
                    } else {
                        P::Turn(pose, n)
                    }
                }
                "pal" => {
                    if tl.len() != 1 {
                        return err(line, "un palettiseur s'écrit : pal (position) NOM");
                    }
                    let n = check_name(tl[0], line, &mut used)?;
                    for s2 in ["_EVAC", "_PLEINE", "_N"] {
                        check_name(&format!("{}{}", n, s2), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de palettiseur trop long ou déjà pris", line))?;
                    }
                    P::Pal(pose, n)
                }
                "src" => {
                    let k = match tl.first().copied() {
                        Some("carton") => SrcKind::Carton,
                        Some("metal") => SrcKind::Metal,
                        Some("mix") => SrcKind::Mix,
                        _ => return err(line, "type de caisses attendu : carton, metal ou mix"),
                    };
                    // Taille : 0 petite, 1 moyenne, 2 grande, 3 variable ; puis cadence, hasard, max, nom, couleurs (facultatifs)
                    let mut def = SrcDef { p: pose, kind: k, size: 1, dims: [[0; 2]; 3], every: 1000, rand: 0, max: 0, named: false, colors: false };
                    let mut name = None;
                    let bad = "élément en trop ou inconnu ; une arrivée s'écrit : src (position) carton|metal|mix [petit|moyen|grand|varie|mesure LxPxH] [cadence MS] [hasard MS] [max N] [nom NOM] [couleurs]";
                    let mut i = 1;
                    while i < tl.len() {
                        let num = |j: usize| -> Option<u32> { tl.get(j).and_then(|v| v.parse::<u32>().ok()) };
                        match tl[i] {
                            "moyen" if i == 1 => def.size = 1,
                            "petit" if i == 1 => def.size = 0,
                            "grand" if i == 1 => def.size = 2,
                            "varie" if i == 1 => def.size = 3,
                            "mesure" if i == 1 => match tl.get(2).and_then(|v| parse_dims(v)) {
                                Some(d) => {
                                    def.size = 4;
                                    def.dims = d;
                                    i += 1;
                                }
                                None => return err(line, "mesure s'écrit LONGUEURxLARGEURxHAUTEUR en cm, chaque cote seule ou MIN-MAX (exemple : 30-70x40x20-50) ; longueur de 20 à 80, largeur de 20 à 55, hauteur de 15 à 60"),
                            },
                            "cadence" => match num(i + 1) {
                                Some(v) if (200..=60_000).contains(&v) => {
                                    def.every = v;
                                    i += 1;
                                }
                                _ => return err(line, "cadence de 200 à 60000 ms"),
                            },
                            "hasard" => match num(i + 1) {
                                Some(v) if v <= 60_000 => {
                                    def.rand = v;
                                    i += 1;
                                }
                                _ => return err(line, "part au hasard de 0 à 60000 ms"),
                            },
                            "max" => match num(i + 1) {
                                Some(v) if v <= 999 => {
                                    def.max = v;
                                    i += 1;
                                }
                                _ => return err(line, "nombre maximal de caisses de 0 (sans limite) à 999"),
                            },
                            "couleurs" if !def.colors => def.colors = true,
                            "nom" if name.is_none() => match tl.get(i + 1) {
                                Some(n) => {
                                    name = Some(check_name(n, line, &mut used)?);
                                    def.named = true;
                                    i += 1;
                                }
                                None => return err(line, bad),
                            },
                            _ if i == 1 => return err(line, "taille de caisses attendue : petit, moyen, grand, varie ou mesure"),
                            _ => return err(line, bad),
                        }
                        i += 1;
                    }
                    P::Src(def, name)
                }
                "bin" => {
                    if !tl.is_empty() {
                        return err(line, "trop d'éléments sur la ligne");
                    }
                    P::Bin(pose)
                }
                "push" => {
                    if tl.len() != 1 {
                        return err(line, "un vérin s'écrit : push (position) NOM");
                    }
                    let n = check_name(tl[0], line, &mut used)?;
                    check_name(&format!("{}_RENTRE", n), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de vérin trop long ou déjà pris", line))?;
                    check_name(&format!("{}_SORTI", n), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de vérin trop long ou déjà pris", line))?;
                    P::Push(pose, n)
                }
                "sens" => {
                    let k = match tl.first().copied() {
                        Some("opt") => SensKind::Opt,
                        Some("ind") => SensKind::Ind,
                        Some("las") => SensKind::Las,
                        Some("bal") => SensKind::Bal,
                        Some("code") => SensKind::Code,
                        Some("col") => SensKind::Col,
                        _ => return err(line, "type de capteur attendu : opt, ind, las, bal, code ou col"),
                    };
                    let bad = "un capteur s'écrit : sens (position) type NOM, suivi si besoin de nf (contact inversé), de bas, milieu ou haut (hauteur), de portee=…, metal, carton, rouge, vert, bleu et modele=…";
                    if tl.len() < 2 || tl.len() > 9 {
                        return err(line, bad);
                    }
                    let tor = matches!(k, SensKind::Opt | SensKind::Ind);
                    let (mut nf, mut lvl, mut seen_lvl) = (false, 0u8, false);
                    let (mut so, mut seen_reach, mut seen_model) = (SensOpt::default(), false, false);
                    for opt in &tl[2..] {
                        // Options en données : chacune une seule fois, valeurs vérifiées
                        if let Some(v) = opt.strip_prefix("portee=") {
                            let cm: u32 = match v.parse() {
                                Ok(n) if tor && !seen_reach && (10..=500).contains(&n) => n,
                                _ => return err(line, "portee= : un nombre entier de centimètres, de 10 à 500, une seule fois, pour une cellule ou un capteur inductif"),
                            };
                            seen_reach = true;
                            so.reach = cm as f32 / 100.0;
                            continue;
                        }
                        if let Some(v) = opt.strip_prefix("modele=") {
                            let ok = !seen_model && !v.is_empty() && v.len() <= 16 && v.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_');
                            if !ok {
                                return err(line, "modele= : de 1 à 16 lettres minuscules, chiffres ou _, une seule fois");
                            }
                            seen_model = true;
                            continue;
                        }
                        match *opt {
                            "metal" | "carton" if tor && so.mat == 0 && k == SensKind::Opt => so.mat = if *opt == "metal" { 1 } else { 2 },
                            "rouge" | "vert" | "bleu" if tor && so.col == 0 => {
                                so.col = match *opt {
                                    "rouge" => 1,
                                    "vert" => 2,
                                    _ => 3,
                                }
                            }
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
                    // Format 1 : la hauteur sera celle de la bande sous le capteur (z négatif = à retrouver)
                    let pose = if v1 { Pose { z: -1.0, ..pose } } else { pose };
                    P::Sens(pose, k, check_name(tl[1], line, &mut used)?, nf, lvl, so)
                }
                "vfd" => {
                    if tl.is_empty() || tl.len() > 2 {
                        return err(line, "un variateur s'écrit : vfd (position) NOM [rampe en ms]");
                    }
                    let n = check_name(tl[0], line, &mut used)?;
                    for suffix in ["_CMD", "_CONS", "_ETAT", "_VIT"] {
                        check_name(&format!("{}{}", n, suffix), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de variateur trop long ou déjà pris", line))?;
                    }
                    let ramp: u32 = match tl.get(1) {
                        Some(r) => r.parse().map_err(|_| format!("Scène, ligne {} : rampe invalide", line))?,
                        None => 2000,
                    };
                    if !(100..=20_000).contains(&ramp) {
                        return err(line, "rampe de 100 à 20000 ms");
                    }
                    let pose = if v1 { Pose { z: -1.0, ..pose } } else { pose };
                    P::Vfd(pose, n, ramp)
                }
                "pot" | "disp" => {
                    if tl.len() != 1 {
                        return err(line, "potentiomètre ou afficheur : pot NOM, disp NOM");
                    }
                    let n = check_name(tl[0], line, &mut used)?;
                    if t[0] == "pot" {
                        P::Pot(n)
                    } else {
                        P::Disp(n)
                    }
                }
                "stop" => {
                    if tl.len() != 1 {
                        return err(line, "une butée s'écrit : stop (position) NOM");
                    }
                    let pose = if v1 { Pose { z: -1.0, ..pose } } else { pose };
                    P::Stop(pose, check_name(tl[0], line, &mut used)?)
                }
                "btn" | "lamp" => {
                    if tl.len() != 2 || !["vert", "rouge", "jaune", "bleu", "blanc"].contains(&tl[0]) {
                        return err(line, "bouton ou voyant : couleur (vert, rouge, jaune, bleu, blanc) puis NOM");
                    }
                    let n = check_name(tl[1], line, &mut used)?;
                    if t[0] == "btn" {
                        P::Btn(n)
                    } else {
                        P::Lamp(n)
                    }
                }
                "tank" => {
                    let bad = "une citerne s'écrit : tank (position) NOM, suivi si besoin de prop (vannes proportionnelles), pompe et conso (consommation variable)";
                    if tl.is_empty() || tl.len() > 4 {
                        return err(line, bad);
                    }
                    let n = check_name(tl[0], line, &mut used)?;
                    let mut def = TankDef { p: pose, prop: false, pump: false, conso: false };
                    for opt in &tl[1..] {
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
                    // 0.31 : « verrou » ajoute la sortie NOM_DEV (à 1, la porte peut s'ouvrir) ; « immat » en fait une barrière immatérielle.
                    let opt = tl.get(1).copied().unwrap_or("");
                    if tl.is_empty() || tl.len() > 2 || !["", "verrou", "immat"].contains(&opt) {
                        return err(line, "une porte de sécurité s'écrit : door (position) NOM, suivi au besoin de verrou ou de immat");
                    }
                    let n = check_name(tl[0], line, &mut used)?;
                    if opt == "verrou" {
                        check_name(&format!("{}_DEV", n), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de porte trop long ou déjà pris", line))?;
                    }
                    P::Door(pose, n, opt == "verrou", opt == "immat")
                }
                "div" => {
                    if tl.len() != 2 || !["gauche", "droite"].contains(&tl[1]) {
                        return err(line, "un aiguillage s'écrit : div (position) NOM gauche|droite");
                    }
                    let pose = if v1 { Pose { z: -1.0, ..pose } } else { pose };
                    P::Div(pose, check_name(tl[0], line, &mut used)?, if tl[1] == "droite" { 1 } else { -1 })
                }
                "aru" => {
                    if tl.len() != 1 {
                        return err(line, "un arrêt d'urgence s'écrit : aru NOM");
                    }
                    P::Aru(check_name(tl[0], line, &mut used)?)
                }
                "light" => {
                    if tl.len() != 1 {
                        return err(line, "une colonne lumineuse s'écrit : light (position) NOM");
                    }
                    let n = check_name(tl[0], line, &mut used)?;
                    for s2 in ["_R", "_O", "_V", "_S"] {
                        check_name(&format!("{}{}", n, s2), line, &mut used).map_err(|_| format!("Scène, ligne {} : nom de colonne trop long ou déjà pris", line))?;
                    }
                    P::Light(pose, n)
                }
                "deco" => {
                    if tl.len() != 1 || !DECO_KINDS.contains(&tl[0]) {
                        return err(line, "un décor s'écrit : deco (position) barriere|rayonnage|armoire|cone|marquage");
                    }
                    P::Deco(pose, tl[0] == "marquage")
                }
                _ => return err(line, &format!("pièce inconnue « {} »", t[0])),
            };
            parts.push((p, line));
        }
        if version == 0 {
            return Err("Scène vide : la première ligne doit être « learnio-scene 5 » (ou 1 à 4 : anciens formats).".to_string());
        }
        let (w, h) = match floor {
            Some(g) => g,
            None => return Err(if version == 1 { "Scène sans ligne « grid »." } else { "Scène sans ligne « sol »." }.to_string()),
        };
        let mut lay = build(parts, used, w, h, version, src)?;
        if version == 1 {
            lay.v2.push_str(&hmi.to_text()); // les formats 2 à 4 recopient les lignes d'écran telles quelles
        }
        lay.hmi = hmi;
        Ok(lay)
    }
}

/// Assemble la scène : appuis, tronçons, capteurs, entrées/sorties ; vérifie les recouvrements.
fn build(mut parts: Vec<(P, usize)>, mut used: Vec<String>, w: f32, h: f32, version: u8, src: &str) -> Result<Layout, String> {
    let v1 = version == 1;
    let mut lay = Layout {
        w,
        h,
        supports: Vec::new(),
        srcs: Vec::new(),
        src_parts: Vec::new(),
        lifts: Vec::new(),
        lift_n: Vec::new(),
        turns: Vec::new(),
        pals: Vec::new(),
        bins: Vec::new(),
        pushers: Vec::new(),
        sensors: Vec::new(),
        drives: Vec::new(),
        motor_runs: Vec::new(),
        n_pot: 0,
        n_disp: 0,
        stops: Vec::new(),
        divs: Vec::new(),
        n_runs: 0,
        tanks: Vec::new(),
        tank_parts: Vec::new(),
        n_btn: 0,
        n_lamp: 0,
        aru_btn: Vec::new(),
        door_btn: Vec::new(),
        door_locks: Vec::new(),
        n_div: 0,
        n_light: 0,
        io: Vec::new(),
        n_inputs: 0,
        v2: String::new(),
        hmi: Default::default(),
    };
    // 1. Format 1 : virages automatiques. Une case de convoyeur sans rien derrière elle, alimentée par un seul
    // convoyeur posé sur le côté (au même étage, qui pointe vers elle), devient un quart de cercle de rayon 0,5.
    if v1 {
        let belts: Vec<(usize, Pose)> = parts.iter().enumerate().filter_map(|(i, (p, _))| if let P::Conv(q, ..) = p { Some((i, *q)) } else { None }).collect();
        let near = |a: (f32, f32), b: (f32, f32)| (a.0 - b.0).abs() < JOIN && (a.1 - b.1).abs() < JOIN;
        let mut curves: Vec<(usize, Pose, f32)> = Vec::new();
        for (i, q) in belts.iter() {
            let (ux, uy) = q.u();
            let behind = (q.x - ux, q.y - uy);
            let fed_straight = parts.iter().any(|(p, _)| match p {
                P::Conv(o, ..) => near((o.x, o.y), behind) && (o.a - q.a).abs() < 0.01 && (o.z - q.z).abs() < 0.01,
                P::Lift(o, ..) | P::Turn(o, ..) => near((o.x, o.y), behind),
                P::Src(d, _) => near((d.p.x, d.p.y), behind),
                _ => false,
            });
            if fed_straight {
                continue;
            }
            let mut found: Vec<(f32, f32, f32)> = Vec::new(); // point d'entrée et direction du convoyeur qui alimente
            for s in [1.0f32, -1.0] {
                let side = q.at(0.0, s);
                for (j, o) in belts.iter() {
                    if j == i || (o.z - q.z).abs() > 0.01 || !near((o.x, o.y), side) {
                        continue;
                    }
                    let (ox, oy) = o.u();
                    if near((o.x + ox, o.y + oy), (q.x, q.y)) {
                        let e = q.at(0.0, s * 0.5);
                        found.push((e.0, e.1, o.a));
                    }
                }
            }
            if found.len() == 1 {
                let (ex, ey, ea) = found[0];
                // Sens du virage : celui qui ressort dans la direction de la case
                let sw = if wrap(q.a - ea) > 0.0 { std::f32::consts::FRAC_PI_2 } else { -std::f32::consts::FRAC_PI_2 };
                curves.push((*i, Pose { x: ex, y: ey, z: q.z, a: ea }, sw));
            }
        }
        for (i, pose, sw) in curves {
            if let P::Conv(_, name, _, _) = &parts[i].0 {
                let name = name.clone();
                parts[i].0 = P::Curve(pose, name, 0.5, sw);
            }
        }
    }
    // 2. Appuis (convoyeurs, plateaux) et pièces au sol ; recouvrements interdits.
    let mut rects: Vec<(Shape, usize, bool)> = Vec::new(); // emprise, ligne, est-ce un marquage
    let mut belt_sup: Vec<(usize, usize)> = Vec::new(); // (pièce, appui) pour les convoyeurs
    for (pi, (p, line)) in parts.iter().enumerate() {
        let mut r: Vec<Shape> = Vec::new();
        let mut mark = false;
        match p {
            P::Conv(q, _, len, _) => {
                belt_sup.push((pi, lay.supports.len()));
                lay.supports.push(Support { kind: SupKind::Belt { run: usize::MAX, hl: len / 2.0 }, p: *q, part: pi });
                r.push(Shape::R(Rect::of(q, len / 2.0, 0.5)));
            }
            P::Curve(q, _, rad, sw) => {
                // Centre du cercle : à droite de l'entrée pour un virage à droite, à gauche sinon
                let s = sw.signum();
                let (cx, cy) = q.at(0.0, s * rad);
                let a0 = (q.y - cy).atan2(q.x - cx);
                belt_sup.push((pi, lay.supports.len()));
                lay.supports.push(Support { kind: SupKind::Curve { run: usize::MAX, r: *rad, sweep: *sw, cx, cy, a0, w: s }, p: *q, part: pi });
                r.push(Shape::A { cx, cy, r: *rad, a0, w: s, sw: sw.abs(), z: q.z });
            }
            P::Src(def, _) => {
                if lay.srcs.len() >= MAX_SRC_PARTS {
                    return err(*line, "trop d'arrivées de caisses");
                }
                lay.srcs.push(*def);
                lay.src_parts.push(pi);
                r.push(Shape::R(Rect::of(&def.p, 0.5, 0.5)));
            }
            P::Lift(q, _, f) => {
                if lay.lifts.len() >= MAX_MACH {
                    return err(*line, "trop d'ascenseurs");
                }
                lay.supports.push(Support { kind: SupKind::Lift { idx: lay.lifts.len() }, p: *q, part: pi });
                lay.lifts.push(*q);
                lay.lift_n.push(*f);
                r.push(Shape::R(Rect::of(q, 0.5, 0.5)));
            }
            P::Turn(q, _) => {
                if lay.turns.len() >= MAX_MACH {
                    return err(*line, "trop de tables tournantes");
                }
                lay.supports.push(Support { kind: SupKind::Turn { idx: lay.turns.len() }, p: *q, part: pi });
                lay.turns.push(*q);
                r.push(Shape::R(Rect::of(q, 0.5, 0.5)));
            }
            P::Pal(q, _) => {
                if lay.pals.len() >= MAX_MACH {
                    return err(*line, "trop de palettiseurs");
                }
                lay.pals.push(*q);
                r.push(Shape::R(Rect::of(q, 0.5, 0.5)));
            }
            P::Bin(q) => {
                if lay.bins.len() >= MAX_BINS {
                    return err(*line, "trop de bacs");
                }
                lay.bins.push(*q);
                r.push(Shape::R(Rect::of(q, 0.5, 0.5)));
            }
            P::Tank(d, _) => {
                if lay.tanks.len() >= MAX_TANKS {
                    return err(*line, "trop de citernes (4 au maximum)");
                }
                lay.tanks.push(*d);
                lay.tank_parts.push(pi);
                r.push(Shape::R(Rect::of(&d.p, 0.5, 0.5)));
            }
            P::Push(q, _) => {
                if lay.pushers.len() >= MAX_PUSH {
                    return err(*line, "trop de vérins");
                }
                lay.pushers.push(*q);
                r.push(Shape::R(Rect::of(q, 0.5, 0.5)));
            }
            P::Light(q, _) => {
                if lay.n_light >= MAX_LIGHT {
                    return err(*line, "trop de colonnes lumineuses");
                }
                lay.n_light += 1;
                r.push(Shape::R(Rect::of(q, 0.5, 0.5)));
            }
            P::Door(q, ..) => r.push(Shape::R(Rect::of(q, 0.5, 0.5))),
            P::Deco(q, m) => {
                mark = *m;
                r.push(Shape::R(Rect::of(q, 0.5, 0.5)));
            }
            _ => continue,
        }
        for nr in r {
            // Toute la pièce reste sur le sol (pas seulement son centre)
            if nr.samples().iter().any(|&(x, y)| x < -0.01 || y < -0.01 || x > lay.w + 0.01 || y > lay.h + 0.01) {
                return err(*line, "la pièce dépasse du sol");
            }
            for (o, l2, om) in rects.iter() {
                if *l2 == *line || mark != *om {
                    continue;
                }
                // Deux pièces l'une au-dessus de l'autre (au moins un étage d'écart) ne se gênent pas.
                if (nr.z() - o.z()).abs() >= LEVEL_M - 0.01 {
                    continue;
                }
                if nr.overlaps(o) {
                    return err(*line, if mark { "il y a déjà un marquage à cet endroit" } else { "il y a déjà une pièce à cet endroit" });
                }
            }
            rects.push((nr, *line, mark));
        }
    }
    // 3. Tronçons : chaque moteur fait avancer un ou plusieurs convoyeurs.
    // Format 1 : les convoyeurs alignés qui se suivent partagent un moteur (le nom du premier nommé, sinon M1, M2…).
    // Format 2 : les convoyeurs du même nom partagent un moteur.
    let near2 = |a: (f32, f32), b: (f32, f32)| (a.0 - b.0).abs() < JOIN && (a.1 - b.1).abs() < JOIN;
    let feeds = |s: &Support, o: &Support| -> bool {
        let (_, e) = s.ends();
        let (b, _) = o.ends();
        near2((e.0, e.1), (b.0, b.1)) && e.2 * b.2 + e.3 * b.3 > 0.999 && (s.p.z - o.p.z).abs() < 0.01
    };
    let mut run_names: Vec<(Option<String>, usize)> = Vec::new();
    if v1 {
        for &(pi, si) in belt_sup.iter() {
            // Tête de tronçon : aucun convoyeur droit ne la précède dans le même alignement
            let s = lay.supports[si];
            // (un virage est toujours une tête : il est alimenté par le côté)
            let is_head = matches!(s.kind, SupKind::Curve { .. }) || !belt_sup.iter().any(|&(_, sj)| sj != si && feeds(&lay.supports[sj], &s));
            if !is_head {
                continue;
            }
            let run = run_names.len();
            let mut name: Option<String> = None;
            let mut cur = si;
            let mut guard = 0;
            loop {
                if let SupKind::Belt { run: ref mut r, .. } | SupKind::Curve { run: ref mut r, .. } = lay.supports[cur].kind {
                    *r = run;
                }
                let part = lay.supports[cur].part;
                if name.is_none() {
                    if let P::Conv(_, Some(n), ..) | P::Curve(_, Some(n), ..) = &parts[part].0 {
                        name = Some(n.clone());
                    }
                }
                let c = lay.supports[cur];
                match belt_sup.iter().find(|&&(_, sj)| sj != cur && matches!(lay.supports[sj].kind, SupKind::Belt { .. }) && feeds(&c, &lay.supports[sj])) {
                    Some(&(_, nx)) if guard < 240 => {
                        cur = nx;
                        guard += 1;
                    }
                    _ => break,
                }
            }
            run_names.push((name, pi));
        }
    } else {
        let mut names: Vec<String> = Vec::new();
        for &(pi, si) in belt_sup.iter() {
            let n = match &parts[pi].0 {
                P::Conv(_, Some(n), ..) | P::Curve(_, Some(n), ..) => n.clone(),
                _ => continue,
            };
            let run = match names.iter().position(|m| *m == n) {
                Some(r) => r,
                None => {
                    names.push(n.clone());
                    run_names.push((Some(n), pi));
                    names.len() - 1
                }
            };
            if let SupKind::Belt { run: ref mut r, .. } | SupKind::Curve { run: ref mut r, .. } = lay.supports[si].kind {
                *r = run;
            }
        }
    }
    lay.n_runs = run_names.len();
    // Appui sous un point : celui dont la hauteur est la plus proche de z (z négatif : n'importe lequel)
    let host_at = |lay: &Layout, x: f32, y: f32, z: f32| -> Option<usize> {
        let mut best: Option<(usize, f32)> = None;
        for (i, s) in lay.supports.iter().enumerate() {
            if s.locate(x, y, false).is_none() {
                continue;
            }
            let d = if z < 0.0 { 0.0 } else { (s.p.z - z).abs() };
            if z >= 0.0 && d > 0.3 {
                continue;
            }
            if best.map(|b| d < b.1).unwrap_or(true) {
                best = Some((i, d));
            }
        }
        best.map(|b| b.0)
    };
    // 4. Capteurs, butées et aiguillages : toujours sur un convoyeur (ou une plate-forme pour les cellules).
    let mut ins: Vec<IoDef> = Vec::new();
    let mut outs: Vec<IoDef> = Vec::new();
    for (pi, (p, line)) in parts.iter().enumerate() {
        match p {
            P::Sens(q, k, n, nf, lvl, so) => {
                let host = match host_at(&lay, q.x, q.y, q.z) {
                    Some(hh) => hh,
                    None => return err(*line, "un capteur se pose sur un convoyeur, un ascenseur ou une table tournante"),
                };
                let hs = lay.supports[host];
                let on_mach = matches!(hs.kind, SupKind::Lift { .. } | SupKind::Turn { .. });
                if on_mach && (!matches!(k, SensKind::Opt | SensKind::Ind) || so.reach > 0.0) {
                    return err(*line, "sur un ascenseur ou une table tournante, seulement une cellule ou un capteur inductif, sans portée");
                }
                // Repère du capteur : celui de la bande sous lui
                let o = hs.locate(q.x, q.y, false).unwrap_or(OnSup { a: 0.0, l: 0.0, tx: 1.0, ty: 0.0 });
                let pose = Pose { x: q.x, y: q.y, z: hs.p.z, a: o.ty.atan2(o.tx) };
                for s2 in lay.sensors.iter() {
                    let close = (s2.p.x - pose.x).abs() < 0.3 && (s2.p.y - pose.y).abs() < 0.3 && (s2.p.z - pose.z).abs() < 0.3;
                    if close && s2.lvl == *lvl {
                        return err(*line, "il y a déjà un capteur à cette hauteur à cet endroit");
                    }
                    let measuring = |kk: SensKind| matches!(kk, SensKind::Bal | SensKind::Code);
                    if close && (measuring(*k) || measuring(s2.kind)) {
                        return err(*line, "une balance ou un lecteur de code se pose seul à son endroit");
                    }
                }
                lay.sensors.push(SensDef { p: pose, host, kind: *k, nf: *nf, lvl: *lvl, on_mach, reach: so.reach, mat: if *k == SensKind::Ind { 1 } else { so.mat }, col: so.col });
                let (kind, int) = match k {
                    SensKind::Las => ("las", true),
                    SensKind::Bal => ("bal", true),
                    SensKind::Code => ("code", true),
                    SensKind::Col => ("col", true),
                    _ => ("sens", false),
                };
                ins.push(IoDef { name: n.clone(), input: true, kind, int, part: pi });
            }
            P::Stop(q, n) | P::Div(q, n, _) => {
                let is_div = matches!(p, P::Div(..));
                let host = match host_at(&lay, q.x, q.y, q.z) {
                    Some(hh) if matches!(lay.supports[hh].kind, SupKind::Belt { .. }) => hh,
                    Some(hh) if matches!(lay.supports[hh].kind, SupKind::Curve { .. }) => return err(*line, if is_div { "pas d'aiguillage dans un virage" } else { "pas de butée dans un virage" }),
                    _ => return err(*line, if is_div { "un aiguillage se pose sur un convoyeur" } else { "une butée se pose sur un convoyeur" }),
                };
                let at = lay.supports[host].p.local(q.x, q.y).0;
                if lay.stops.iter().chain(lay.divs.iter()).any(|g| g.host == host && (g.at - at).abs() < 0.9) {
                    return err(*line, "il y a déjà une butée ou un aiguillage à cet endroit");
                }
                if is_div {
                    let side = if let P::Div(_, _, s) = p { *s } else { 1 };
                    lay.divs.push(Gate { host, at, side });
                    lay.n_div += 1;
                    outs.push(IoDef { name: n.clone(), input: false, kind: "div", int: false, part: pi });
                } else {
                    lay.stops.push(Gate { host, at, side: 0 });
                    outs.push(IoDef { name: n.clone(), input: false, kind: "stop", int: false, part: pi });
                }
            }
            _ => {}
        }
    }
    // 5. Entrées/sorties, dans un ordre fixe.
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
            P::Door(_, n, _, immat) => (n, if *immat { "immat" } else { "door" }),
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
        if kind == "door" || kind == "immat" {
            if lay.door_btn.len() >= MAX_ARU {
                return err(*line, "trop de portes de sécurité");
            }
            lay.door_btn.push(lay.n_btn);
            if let P::Door(_, _, true, _) = p {
                lay.door_locks.push((lay.n_btn, pi));
                outs.push(IoDef { name: format!("{}_DEV", n), input: false, kind: "dlock", int: false, part: pi });
            }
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
            P::Vfd(q, n, ramp) => {
                let run = match host_at(&lay, q.x, q.y, q.z).and_then(|hh| lay.supports[hh].run()) {
                    Some(r) => r,
                    None => return err(*line, "un variateur se pose sur un convoyeur"),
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
            P::Pal(_, n) => {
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
    // Noms automatiques M1, M2… : d'abord les tronçons à moteur tout ou rien (comme avant), puis ceux des variateurs
    // (ces derniers servent seulement à écrire la scène au format 2).
    let mut motors: Vec<IoDef> = Vec::new();
    let mut auto = 1;
    let mut run_motor: Vec<String> = vec![String::new(); run_names.len()];
    let mut next_auto = |used: &mut Vec<String>| loop {
        let cand = format!("M{}", auto);
        auto += 1;
        if !used.contains(&cand) {
            used.push(cand.clone());
            break cand;
        }
    };
    for pass in 0..2 {
        for (run, (name, head)) in run_names.iter().enumerate() {
            if run_drive[run] != (pass == 1) {
                continue;
            }
            let n = match name {
                Some(n) => n.clone(),
                None => next_auto(&mut used),
            };
            run_motor[run] = n.clone();
            if pass == 0 {
                lay.motor_runs.push(run);
                motors.push(IoDef { name: n, input: false, kind: "motor", int: false, part: *head });
            }
        }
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
            P::Light(_, n) => {
                for (s2, k) in [("_R", "kr"), ("_O", "ko"), ("_V", "kv"), ("_S", "ks")] {
                    lamps.push(IoDef { name: format!("{}{}", n, s2), input: false, kind: k, int: false, part: pi });
                }
            }
            _ => {}
        }
    }
    // Ordre des sorties : moteurs, vérins, butées, voyants.
    lay.n_inputs = ins.len();
    lay.io = ins;
    lay.io.extend(motors);
    lay.io.extend(pushes);
    lay.io.extend(outs);
    lay.io.extend(lamps);
    lay.io.extend(drive_out);
    lay.io.extend(tank_out);
    lay.io.extend(mach_out);
    lay.io.extend(disps);
    if lay.io.len() > MAX_IO {
        return Err(format!("Trop d'entrées/sorties dans la scène (maximum {}).", MAX_IO));
    }
    lay.v2 = if v1 { to_v2(&lay, &parts, &run_motor, src) } else { src.to_string() };
    if version < 5 {
        convert_old(&mut lay, version);
    }
    Ok(lay)
}

/// Dimensions « L x l x H » d'une arrivée sur mesure, en cm : chaque cote seule ou MIN-MAX, dans DIM_LIMITS.
fn parse_dims(v: &str) -> Option<[[u8; 2]; 3]> {
    let mut d = [[0u8; 2]; 3];
    let mut n = 0;
    for part in v.split('x') {
        let lim = DIM_LIMITS.get(n)?;
        let (lo, hi) = part.split_once('-').unwrap_or((part, part));
        let (lo, hi): (u8, u8) = (lo.parse().ok()?, hi.parse().ok()?);
        if lo > hi || lo < lim[0] || hi > lim[1] {
            return None;
        }
        d[n] = [lo, hi];
        n += 1;
    }
    if n == 3 { Some(d) } else { None }
}

/// Scène d'un ancien format. Formats 1 à 3 : on déplace les capteurs et les butées le long de la bande, dans les
/// positions comme dans le texte, pour que le centre de la caisse soit au même endroit qu'avant quand elle est vue ou
/// arrêtée (une pièce trop près d'un bout de bande se déplace moins). Formats 1 à 4 : 1 s de plus à la cadence des
/// arrivées, le temps que la caisse précédente mettait à libérer la place. Le texte est réécrit au format 5.
fn convert_old(lay: &mut Layout, version: u8) {
    for s in lay.srcs.iter_mut() {
        s.every = (s.every + 1000).min(60_000);
    }
    // Demi-longueur des caisses de cette usine (moyenne si elles sont mélangées)
    let first = lay.srcs.first().map(|s| s.size).unwrap_or(1);
    let class = if first <= 2 && lay.srcs.iter().all(|s| s.size == first) { first as usize } else { 1 };
    let half = BOX_DIMS[class][0] / 2.0;
    let (before, before_stops) = (lay.sensors.clone(), lay.stops.clone());
    let shift = |s: &SensDef| -> f32 {
        match s.kind {
            // Détection directe : elle voyait la caisse arriver à moins de sa portée, le long de la bande. Elle vise
            // maintenant en travers : reculée de cette portée, elle voit l'avant de la caisse au même endroit.
            SensKind::Opt | SensKind::Ind if s.reach > 0.0 => -s.reach,
            SensKind::Opt | SensKind::Ind | SensKind::Las if s.on_mach || version >= 4 => 0.0,
            // Format 3 : l'avant d'une caisse de 84 cm ; avant : vue quand son centre arrivait au capteur
            SensKind::Opt | SensKind::Ind => if version == 3 { half - 0.42 } else { half - 0.02 },
            SensKind::Las => if version == 3 { half - 0.42 } else { half + 0.08 },
            _ => 0.0,
        }
    };
    let near = |a: &Pose, b: &Pose| (a.x - b.x).abs() < 0.3 && (a.y - b.y).abs() < 0.3 && (a.z - b.z).abs() < 0.3;
    let moved = version < 4;
    for k in 0..before.len() {
        let s = before[k];
        let mut d = shift(&s);
        while d.abs() > 0.01 {
            if let Some((host, p)) = along(lay, s.host, &s.p, d) {
                // Les règles de pose restent vraies : pas deux capteurs à la même hauteur au même endroit, balance et lecteur seuls
                let clash = lay.sensors.iter().enumerate().any(|(j, o)| {
                    j != k && (j < k || shift(o) == 0.0) && near(&o.p, &p) && (o.lvl == s.lvl || matches!(o.kind, SensKind::Bal | SensKind::Code))
                });
                if !clash {
                    lay.sensors[k].p = p;
                    lay.sensors[k].host = host;
                    break;
                }
            }
            d -= 0.02 * d.signum();
        }
    }
    for k in 0..if moved { before_stops.len() } else { 0 } {
        let g = before_stops[k];
        let (x, y) = lay.supports[g.host].p.at(g.at, 0.0);
        let q = Pose { x, y, ..lay.supports[g.host].p };
        let mut d = half;
        while d > 0.01 {
            // Jamais dans une courbe : une butée n'y est pas permise
            if let Some((host, p)) = along(lay, g.host, &q, d).filter(|(h, _)| matches!(lay.supports[*h].kind, SupKind::Belt { .. })) {
                lay.stops[k] = Gate { host, at: lay.supports[host].p.local(p.x, p.y).0, side: g.side };
                break;
            }
            d -= 0.02;
        }
    }
    // En travers, 60 cm couvrent toute la largeur de la bande : la détection directe voit toutes les caisses, comme avant.
    for s in lay.sensors.iter_mut().filter(|s| s.reach > 0.0) {
        s.reach = 0.6;
    }
    let rank: Vec<usize> = lay.io.iter().filter(|d| d.input && matches!(d.kind, "sens" | "las" | "bal" | "code" | "col")).map(|d| d.part).collect();
    let ranks: Vec<usize> = lay.io.iter().filter(|d| d.kind == "stop").map(|d| d.part).collect();
    lay.v2 = v5_text(lay, &rank, &ranks, moved);
    // Dernier contrôle : si le nouveau texte était refusé, on garde les capteurs et les butées où ils étaient.
    if Layout::parse(&lay.v2).is_err() {
        lay.sensors = before;
        lay.stops = before_stops;
        lay.v2 = v5_text(lay, &rank, &ranks, moved);
    }
}

/// Point situé `d` mètres plus loin que `q` (en arrière si `d` est négatif) sur sa bande, ou sur la bande qui suit au même niveau.
fn along(lay: &Layout, from: usize, q: &Pose, d: f32) -> Option<(usize, Pose)> {
    let sup = lay.supports.get(from)?;
    let (x, y) = match sup.kind {
        SupKind::Curve { r, sweep, cx, cy, w, .. } => {
            // Au bout de la courbe, on s'arrête : la direction change
            let o = sup.locate(q.x, q.y, false)?;
            if o.a + d > sweep.abs() * r - 0.02 || o.a + d < 0.02 {
                return None;
            }
            let (vx, vy, th) = (q.x - cx, q.y - cy, d / r * w);
            (cx + vx * th.cos() - vy * th.sin(), cy + vx * th.sin() + vy * th.cos())
        }
        _ => q.at(d, 0.0),
    };
    let belt = |k: &SupKind| matches!(k, SupKind::Belt { .. } | SupKind::Curve { .. });
    let on = |h: usize| lay.supports.get(h).filter(|o| belt(&o.kind) && (o.p.z - q.z).abs() < 0.01).and_then(|o| o.locate_tol(x, y, false, -0.015));
    let (host, o) = on(from).map(|o| (from, o)).or_else(|| (0..lay.supports.len()).find_map(|h| on(h).map(|o| (h, o))))?;
    // Bande suivante : seulement si elle continue à peu près dans le même sens
    let (ux, uy) = q.u();
    if o.tx * ux + o.ty * uy < 0.7 && host != from {
        return None;
    }
    Some((host, Pose { x, y, z: q.z, a: o.ty.atan2(o.tx) }))
}

/// Réécrit `lay.v2` au format 5 : la cadence actuelle de chaque arrivée, la position et la portée actuelles des
/// détections directes et, si `moved`, la position actuelle des autres capteurs et des butées
/// (`rank`, `stops` : numéro de pièce de chaque capteur et de chaque butée).
fn v5_text(lay: &Layout, rank: &[usize], stops: &[usize], moved: bool) -> String {
    let mut pi = 0usize;
    let mut si = 0usize;
    let mut head = false;
    let mut out = String::with_capacity(lay.v2.len() + 64);
    for raw in lay.v2.lines() {
        let t: Vec<&str> = raw.split_whitespace().collect();
        if t.is_empty() || t[0].starts_with('#') {
            out.push_str(raw);
        } else if !head {
            head = true;
            out.push_str("learnio-scene 5");
        } else if t[0] == "sol" || t[0] == "ecran" || t[0] == "alarme" {
            out.push_str(raw);
        } else if t[0] == "src" {
            // Les arrivées sont dans l'ordre du texte. « cadence » après « nom » serait un nom, pas le réglage.
            let mut w: Vec<String> = t.iter().map(|x| x.to_string()).collect();
            if let Some(d) = lay.srcs.get(si) {
                match (6..w.len().saturating_sub(1)).find(|&i| w[i] == "cadence" && w[i - 1] != "nom") {
                    Some(i) => w[i + 1] = d.every.to_string(),
                    None => {
                        w.push("cadence".to_string());
                        w.push(d.every.to_string());
                    }
                }
            }
            out.push_str(&w.join(" "));
            si += 1;
            pi += 1;
        } else {
            match rank.iter().position(|&p| p == pi).and_then(|k| lay.sensors.get(k)) {
                Some(s) if t[0] == "sens" && t.len() > 5 && (moved || s.reach > 0.0) => {
                    let opts: Vec<String> = t[5..].iter().map(|w| if w.starts_with("portee=") { format!("portee={}", (s.reach * 100.0).round()) } else { w.to_string() }).collect();
                    out.push_str(&format!("sens {} {} {} {} {}", fnum(s.p.x), fnum(s.p.y), t[3], fnum(wrap(s.p.a).to_degrees()), opts.join(" ")))
                }
                _ => match stops.iter().position(|&p| p == pi).and_then(|k| lay.stops.get(k)) {
                    Some(g) if moved && t[0] == "stop" && t.len() > 5 => {
                        let (x, y) = lay.supports[g.host].p.at(g.at, 0.0);
                        out.push_str(&format!("stop {} {} {}", fnum(x), fnum(y), t[3..].join(" ")))
                    }
                    _ => out.push_str(raw),
                },
            }
            pi += 1;
        }
        out.push('\n');
    }
    out
}

/// Réécrit une scène du format 1 au format 2 (puis `convert_old` la passe au format 5) : mêmes pièces, à leur position en mètres.
fn to_v2(lay: &Layout, parts: &[(P, usize)], run_motor: &[String], src: &str) -> String {
    let lines: Vec<&str> = src.lines().collect();
    let pos = |q: &Pose| format!("{} {} {} {}", fnum(q.x), fnum(q.y), fnum(q.z), fnum(wrap(q.a).to_degrees().round()));
    let mut out = vec!["learnio-scene 2".to_string(), format!("sol {} {}", fnum(lay.w), fnum(lay.h))];
    for (pi, (p, line)) in parts.iter().enumerate() {
        let raw: Vec<&str> = lines.get(line - 1).map(|l| l.split_whitespace().collect()).unwrap_or_default();
        let motor = || -> String {
            lay.supports.iter().find(|s| s.part == pi).and_then(|s| s.run()).and_then(|r| run_motor.get(r).cloned()).unwrap_or_else(|| "M1".to_string())
        };
        // Format 2 d'une pièce posée : « genre x y z angle » puis les options du format 1 (après la position)
        let skip = |n: usize| raw.iter().skip(n).copied().collect::<Vec<_>>().join(" ");
        let s = match p {
            P::Conv(q, _, _, rol) => format!("conv {} {} long 1{}", pos(q), motor(), if *rol { " rouleaux" } else { "" }),
            P::Curve(q, _, r, sw) => format!("courbe {} {} rayon {} angle {}", pos(q), motor(), fnum(*r), fnum(sw.to_degrees().round())),
            P::Src(d, _) => format!("src {} {}", pos(&d.p), skip(4)),
            P::Lift(q, ..) | P::Turn(q, ..) | P::Push(q, ..) | P::Door(q, ..) => format!("{} {} {}", raw[0], pos(q), skip(4)),
            P::Deco(q, _) => format!("deco {} {}", pos(q), raw.get(3).copied().unwrap_or("cone")),
            P::Pal(q, ..) | P::Bin(q) | P::Light(q, ..) => format!("{} {} {}", raw[0], pos(q), skip(3)),
            P::Tank(d, _) => format!("tank {} {}", pos(&d.p), skip(3)),
            P::Sens(q, ..) | P::Stop(q, ..) | P::Div(q, ..) | P::Vfd(q, ..) => {
                // Hauteur et angle de la bande sous la pièce
                let hs = lay.supports.iter().find(|s| s.locate(q.x, q.y, false).is_some());
                let (z, a) = hs.map(|s| {
                    let o = s.locate(q.x, q.y, false).unwrap_or(OnSup { a: 0.0, l: 0.0, tx: 1.0, ty: 0.0 });
                    (s.p.z, o.ty.atan2(o.tx))
                }).unwrap_or((0.0, 0.0));
                format!("{} {} {}", raw[0], pos(&Pose { z, a, ..*q }), skip(3))
            }
            P::Pot(_) | P::Disp(_) | P::Btn(_) | P::Lamp(_) | P::Aru(_) => raw.join(" "),
        };
        out.push(s.trim_end().to_string());
    }
    out.join("\n") + "\n"
}
