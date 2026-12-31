//! L'ensemble : l'automate simulé branché sur la scène.

use crate::hmi::{AlarmList, Event, ItemKind};
use crate::plc::{compile, is_int, Kind, Program, Slot};
use crate::scene::{BoxState, Layout, Mat, Sim, ANALOG_MAX, MAX_BINS, MAX_BOXES, MAX_IO, MAX_PUSH, MAX_TANKS, SPEED_100, TANK_CAP, TANK_HIGH, TANK_LOW};
use std::collections::VecDeque;

/// Durée d'un cycle de l'automate, en millisecondes.
pub const CYCLE_MS: i32 = 10;
/// Nombre de cycles gardés en mémoire pour le chronogramme (30 secondes).
pub const HIST_LEN: usize = 3000;

// Disposition du tableau d'état lu par l'interface.
pub const ST_IO: usize = 16;
pub const ST_FORCE: usize = ST_IO + MAX_IO;
pub const ST_RODS: usize = ST_FORCE + MAX_IO;
pub const ST_BINS: usize = ST_RODS + MAX_PUSH;
pub const ST_BOXES: usize = ST_BINS + MAX_BINS * 2;
/// Par caisse : x, y, hauteur, opacité, matière + taille + couleur, code, puis longueur, largeur, hauteur et direction
pub const BOX_FIELDS: usize = 10;
pub const ST_TANKS: usize = ST_BOXES + MAX_BOXES * BOX_FIELDS;
/// Par citerne : niveau (0 à 1), ouverture vanne d'entrée, ouverture vanne de sortie, pompe, alarme (1 débordement, 2 pompe à sec).
pub const TANK_FIELDS: usize = 5;
/// Ascenseurs (position 0 à 1), tables tournantes (0 à 1), palettiseurs (caisses, évacuation 0 à 1), arrivées (caisses sorties)
pub const ST_LIFTS: usize = ST_TANKS + MAX_TANKS * TANK_FIELDS;
pub const ST_TURNS: usize = ST_LIFTS + crate::scene::MAX_MACH;
pub const ST_PALS: usize = ST_TURNS + crate::scene::MAX_MACH;
pub const ST_SRCS: usize = ST_PALS + crate::scene::MAX_MACH * 2;
pub const STATE_LEN: usize = ST_SRCS + 8;

const DEFAULT_SCENE: &str = include_str!("../../docs/modeles/tri.scene.txt");

#[derive(Clone, Copy, PartialEq, Debug)]
enum DriveState {
    /// Enclenchement bloqué : le variateur attend l'ordre « prêt » (16#047E).
    Inhibit,
    /// Prêt à l'enclenchement.
    Ready,
    /// En fonctionnement.
    Run,
}

/// Un variateur de vitesse simplifié, piloté par un mot de commande et une consigne,
/// à la manière du télégramme standard 1 du profil PROFIdrive.
#[derive(Clone, Copy, Debug)]
struct Drive {
    state: DriveState,
    /// Vitesse réelle, de 0 à 1.
    speed: f32,
    fault: bool,
    prev_ack: bool,
    ramp_ms: u32,
}

impl Drive {
    fn new(ramp_ms: u32) -> Drive {
        Drive { state: DriveState::Inhibit, speed: 0.0, fault: false, prev_ack: false, ramp_ms }
    }

    /// Avance d'un cycle. `stuck` : défaut permanent (panne cachée), impossible à acquitter.
    /// Renvoie (mot d'état, vitesse réelle en unités de consigne).
    fn step(&mut self, cmd: i32, cons: i32, stuck: bool, dt_ms: i32) -> (i32, i32) {
        let bit = |n: u32| (cmd >> n) & 1 == 1;
        let (on, off2, off3, enable) = (bit(0), bit(1), bit(2), bit(3));
        let ramp_ok = bit(4) && bit(5) && bit(6);
        let (ack, plc) = (bit(7), bit(10));
        if stuck {
            self.fault = true;
        }
        let mut target = 0.0f32;
        if self.fault {
            self.state = DriveState::Inhibit;
            self.speed = 0.0;
            // Acquittement sur front montant du bit 7, si la cause a disparu.
            if ack && !self.prev_ack && !stuck {
                self.fault = false;
            }
        } else {
            let ready_cmd = off2 && off3 && plc;
            match self.state {
                DriveState::Inhibit => {
                    if ready_cmd && !on {
                        self.state = DriveState::Ready;
                    }
                }
                DriveState::Ready => {
                    if !ready_cmd {
                        self.state = DriveState::Inhibit;
                    } else if on && enable {
                        self.state = DriveState::Run;
                    }
                }
                DriveState::Run => {
                    if !ready_cmd {
                        // Arrêt en roue libre ou arrêt rapide : simplifié en arrêt immédiat.
                        self.state = DriveState::Inhibit;
                        self.speed = 0.0;
                    } else if !on || !enable {
                        self.state = DriveState::Ready;
                    } else if ramp_ok {
                        target = (cons as f32 / SPEED_100 as f32).clamp(0.0, 1.0);
                    }
                }
            }
            // Rampe d'accélération et de décélération
            let step = dt_ms as f32 / self.ramp_ms as f32;
            self.speed += (target - self.speed).clamp(-step, step);
        }
        self.prev_ack = ack;
        let run = self.state == DriveState::Run;
        let mut zsw = 0i32;
        let mut set = |n: u32, v: bool| {
            if v {
                zsw |= 1 << n;
            }
        };
        set(0, self.state != DriveState::Inhibit); // prêt à l'enclenchement
        set(1, run); // prêt à fonctionner
        set(2, run); // fonctionnement débloqué
        set(3, self.fault); // défaut
        set(4, off2); // pas d'arrêt en roue libre
        set(5, off3); // pas d'arrêt rapide
        set(6, self.state == DriveState::Inhibit); // enclenchement bloqué
        set(8, (target - self.speed).abs() < 0.02); // vitesse dans la tolérance
        set(9, plc); // pilotage par l'automate
        set(10, run && self.speed >= target - 0.02 && target > 0.0); // consigne atteinte
        (zsw, (self.speed * SPEED_100 as f32).round() as i32)
    }
}

/// Objectif d'un exercice guidé.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Goal {
    /// Caisses arrivées dans les bacs (tous bacs confondus).
    Sorted(Cmp, u32),
    /// Caisses tombées par terre.
    Lost(Cmp, u32),
    /// Caisses d'une matière (0 carton, 1 métal) ou d'une taille (2 petite, 3 moyenne, 4 grande) dans le bac n° `usize`.
    Bin(usize, usize, Cmp, u32),
    /// Le tout ou rien n° `usize` a été vu à 1.
    Seen(usize),
    /// La valeur numérique n° `usize` a atteint ce seuil.
    Reach(usize, i32),
    /// Litres débordés des citernes.
    Overflow(Cmp, u32),
    /// Secondes de pompe à sec.
    Dry(Cmp, u32),
    /// Palettes pleines évacuées.
    Pallets(Cmp, u32),
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Cmp {
    Ge,
    Eq,
    Le,
}

impl Cmp {
    fn test(self, a: u32, b: u32) -> bool {
        match self {
            Cmp::Ge => a >= b,
            Cmp::Eq => a == b,
            Cmp::Le => a <= b,
        }
    }
}

const MAX_GOALS: usize = 8;

pub struct World {
    goals: Vec<Goal>,
    /// Objectifs « vu » et « atteint » déjà validés.
    goal_done: Vec<bool>,
    /// Un forçage a été utilisé depuis la dernière remise à zéro : l'exercice ne compte pas.
    tainted: bool,
    pub lay: Layout,
    pub sim: Sim,
    prog: Option<Program>,
    mem: Vec<Slot>,
    pub run: bool,
    pub error: Option<String>,
    /// Par entrée/sortie. 0 : pas de forçage, 1 : forcé à 0, 2 : forcé à 1, 3 : forcé à `force_vals`.
    forces: Vec<u8>,
    force_vals: Vec<i32>,
    buttons: Vec<bool>,
    pots: Vec<i32>,
    drives: Vec<Drive>,
    scans: u32,
    acc_ms: f32,
    pub state: [f32; STATE_LEN],
    // Tampons réutilisés à chaque cycle
    motors: Vec<f32>,
    push: Vec<bool>,
    stops: Vec<bool>,
    /// Par porte à verrou : vrai si elle est déverrouillée (sa sortie NOM_DEV est alimentée).
    unlocked: Vec<bool>,
    /// Par citerne : vanne d'entrée, vanne de sortie (0 à 1), pompe.
    tank_cmd: Vec<(f32, f32, bool)>,
    /// Pannes simulées, par entrée/sortie. 0 : aucune, 1 : bloquée à 0 (ou variateur en défaut), 2 : bloquée à 1.
    /// Pour une sortie, c'est l'actionneur qui est en panne : la sortie de l'automate reste visible telle quelle.
    faults: Vec<u8>,
    /// Historique des entrées/sorties : un masque de bits par cycle.
    hist: VecDeque<u64>,
    /// Historique des valeurs numériques : `n_int` valeurs par cycle.
    hist_int: VecDeque<i16>,
    pub n_int: usize,
    /// Variables internes maintenues par la table de forçage : (indice, valeur), écrites au début de chaque cycle.
    holds: Vec<(usize, i32)>,
    /// Écran opérateur : variable reliée à chaque élément et à chaque alarme (None : absente du programme)
    hmi_items: Vec<Option<Link>>,
    hmi_alarms: Vec<Option<Link>>,
    pub alarms: AlarmList,
    /// Boutons de l'écran enfoncés : (élément, un cycle est passé, relâché)
    hmi_down: Vec<(usize, bool, bool)>,
}

/// Lien entre l'écran et la mémoire de l'automate.
#[derive(Clone, Copy, Debug)]
struct Link {
    i: usize,
    /// Un nombre (sinon vrai ou faux)
    int: bool,
    /// L'écran peut y écrire : une mémoire du programme, pas une entrée, une sortie ou une temporisation
    write: bool,
}

impl World {
    pub fn new() -> World {
        let lay = Layout::parse(DEFAULT_SCENE).expect("la scène par défaut est valide");
        World::with_layout(lay)
    }

    fn with_layout(lay: Layout) -> World {
        let sim = Sim::new(&lay);
        let n = lay.io.len();
        let n_int = lay.io.iter().filter(|d| d.int).count();
        World {
            goals: Vec::new(),
            goal_done: Vec::new(),
            tainted: false,
            mem: vec![Slot::default(); n],
            forces: vec![0; n],
            force_vals: vec![0; n],
            buttons: vec![false; lay.n_btn],
            pots: vec![0; lay.n_pot],
            drives: lay.drives.iter().map(|(_, ramp)| Drive::new(*ramp)).collect(),
            motors: vec![0.0; lay.n_runs],
            push: vec![false; lay.n_pushers()],
            stops: vec![false; lay.n_stops()],
            unlocked: vec![false; lay.door_locks.len()],
            tank_cmd: vec![(0.0, 0.0, false); lay.tanks.len()],
            faults: vec![0; n],
            hist: VecDeque::with_capacity(HIST_LEN),
            hist_int: VecDeque::with_capacity(HIST_LEN * n_int.max(1)),
            n_int,
            holds: Vec::new(),
            hmi_items: Vec::new(),
            hmi_alarms: Vec::new(),
            alarms: AlarmList::new(lay.hmi.alarms.len()),
            hmi_down: Vec::new(),
            sim,
            lay,
            prog: None,
            run: false,
            error: None,
            scans: 0,
            acc_ms: 0.0,
            state: [0.0; STATE_LEN],
        }
    }

    /// Remplace la scène. Le programme doit être rechargé ensuite.
    pub fn load_scene(&mut self, src: &str) -> Result<String, String> {
        let lay = Layout::parse(src)?;
        let msg = format!("Scène chargée : {} entrée(s), {} sortie(s).", lay.n_inputs, lay.io.len() - lay.n_inputs);
        *self = World::with_layout(lay);
        self.hmi_link();
        self.write_state();
        Ok(msg)
    }
    /// Entrées et sorties de l'usine : (nom, entrée ?, nombre ?).
    pub fn io_names(&self) -> Vec<(String, bool, bool)> {
        self.lay.io.iter().map(|d| (d.name.clone(), d.input, d.int)).collect()
    }

    /// Charge un programme. La mémoire de l'automate est remise à zéro.
    pub fn load(&mut self, src: &str) -> Result<String, String> {
        let io = self.io_names();
        let p = compile(src, &io)?;
        let nv = p.vars.len() - io.len();
        let s = |n: usize| if n > 1 { "s" } else { "" };
        let mut msg = format!(
            "Programme chargé : {} instruction{}, {} variable{} interne{}.",
            p.n_stmts,
            s(p.n_stmts),
            nv,
            s(nv),
            s(nv)
        );
        if !p.overlaps.is_empty() {
            let shown: Vec<&str> = p.overlaps.iter().take(3).map(|x| x.as_str()).collect();
            let rest = p.overlaps.len().saturating_sub(3);
            let more = match rest {
                0 => String::new(),
                1 => " et 1 autre".to_string(),
                n => format!(" et {} autres", n),
            };
            msg.push_str(&format!(
                " Attention, des adresses se recouvrent : {}{}. Sur un vrai automate, ces variables partageraient la même mémoire ; ici chacune garde la sienne.",
                shown.join(" ; "),
                more
            ));
        }
        self.mem = p.fresh();
        self.prog = Some(p);
        self.holds.clear();
        self.hmi_link();
        self.error = None;
        Ok(msg)
    }

    pub fn set_run(&mut self, on: bool) {
        if on && self.prog.is_none() {
            self.error = Some("Aucun programme valide n'est chargé.".to_string());
            self.run = false;
            return;
        }
        if on {
            self.error = None;
        }
        self.run = on;
    }

    /// Remise à zéro : mémoire de l'automate, forçages et scène. Les pannes cachées restent.
    pub fn reset(&mut self) {
        match &self.prog {
            Some(p) => self.mem = p.fresh(), // valeurs de départ comprises
            None => self.mem.iter_mut().for_each(|m| *m = Slot::default()),
        }
        self.sim = Sim::new(&self.lay);
        for f in self.forces.iter_mut() {
            *f = 0;
        }
        self.holds.clear();
        for b in self.buttons.iter_mut() {
            *b = false;
        }
        for u in self.unlocked.iter_mut() {
            *u = false;
        }
        self.drives = self.lay.drives.iter().map(|(_, ramp)| Drive::new(*ramp)).collect();
        self.error = None;
        self.scans = 0;
        self.acc_ms = 0.0;
        self.hist.clear();
        self.hist_int.clear();
        self.alarms = AlarmList::new(self.lay.hmi.alarms.len());
        self.hmi_down.clear();
        self.tainted = false;
        for d in self.goal_done.iter_mut() {
            *d = false;
        }
        self.write_state();
    }

    pub fn set_button(&mut self, i: usize, on: bool) {
        // Une porte à verrou ne s'ouvre que déverrouillée (sortie NOM_DEV à 1 et puissance présente).
        // La refermer est toujours possible.
        if on && self.door_locked(i) {
            return;
        }
        if let Some(b) = self.buttons.get_mut(i) {
            *b = on;
        }
    }

    /// Vrai si le bouton n° `i` est une porte à verrou, fermée, que son verrou retient.
    pub fn door_locked(&self, i: usize) -> bool {
        match self.lay.door_locks.iter().position(|d| d.0 == i) {
            Some(k) => !self.unlocked.get(k).copied().unwrap_or(false) && !self.buttons.get(i).copied().unwrap_or(false),
            None => false,
        }
    }

    /// Règle le potentiomètre n° `k`, de 0 à 27648.
    pub fn set_analog(&mut self, k: usize, value: i32) {
        if let Some(p) = self.pots.get_mut(k) {
            *p = value.clamp(0, ANALOG_MAX);
        }
    }

    /// Règle l'arrivée de caisses n° `k` pendant que l'usine tourne : cadence et part au hasard (ms), maximum (0 : sans limite).
    pub fn set_source(&mut self, k: usize, every: u32, rand: u32, max: u32) -> bool {
        if !(200..=60_000).contains(&every) || rand > 60_000 || max > 999 {
            return false;
        }
        match self.lay.srcs.get_mut(k) {
            Some(s) => {
                s.every = every;
                s.rand = rand;
                s.max = max;
                self.sim.retime(k, every);
                true
            }
            None => false,
        }
    }

    /// Fait tomber une caisse de l'arrivée n° `k` dès que la place est libre (bouton du pupitre).
    pub fn drop_box(&mut self, k: usize) {
        if let Some(d) = self.sim.drop_req.get_mut(k) {
            *d = true;
        }
    }

    /// Met le variateur n° `k` en défaut (défaut acquittable par le programme).
    pub fn drive_trip(&mut self, k: usize) {
        if let Some(d) = self.drives.get_mut(k) {
            d.fault = true;
        }
    }

    /// Crée ou retire une panne cachée sur une entrée/sortie.
    pub fn set_fault(&mut self, i: usize, kind: u8) {
        if kind <= 2 {
            if let Some(f) = self.faults.get_mut(i) {
                *f = kind;
            }
        }
    }

    pub fn clear_faults(&mut self) {
        for f in self.faults.iter_mut() {
            *f = 0;
        }
    }

    /// Les `n` derniers cycles de l'historique, du plus ancien au plus récent.
    pub fn history(&self, n: usize) -> impl Iterator<Item = &u64> {
        let skip = self.hist.len().saturating_sub(n);
        self.hist.iter().skip(skip)
    }

    /// Les valeurs numériques des `n` derniers cycles (`n_int` valeurs par cycle).
    pub fn history_int(&self, n: usize) -> impl Iterator<Item = &i16> {
        let have = if self.n_int == 0 { 0 } else { self.hist_int.len() / self.n_int };
        let skip = have.saturating_sub(n) * self.n_int;
        self.hist_int.iter().skip(skip)
    }

    /// Le programme en schéma à contacts (JSON), avec l'état courant.
    pub fn ladder_json(&self) -> String {
        match &self.prog {
            Some(p) => p.ladder_json(&self.mem),
            None => "[]".to_string(),
        }
    }

    /// Charge les objectifs d'un exercice, un par ligne (texte vide : aucun).
    /// `sorted >= 3`, `lost = 0`, `bin 0 metal >= 2`, `seen H1`, `reach VF1_VIT 8000`.
    pub fn load_goals(&mut self, src: &str) -> Result<String, String> {
        if src.len() > 1000 {
            return Err("Objectifs trop longs".to_string());
        }
        let mut goals = Vec::new();
        for (ln, line) in src.lines().enumerate() {
            let t: Vec<&str> = line.split_whitespace().collect();
            if t.is_empty() {
                continue;
            }
            let bad = |m: &str| Err(format!("Objectif {} : {}", ln + 1, m));
            if goals.len() >= MAX_GOALS {
                return bad("trop d'objectifs");
            }
            let cmp = |k: usize| -> Result<(Cmp, u32), String> {
                let c = match t.get(k).copied() {
                    Some(">=") => Cmp::Ge,
                    Some("=") => Cmp::Eq,
                    Some("<=") => Cmp::Le,
                    _ => return Err(format!("Objectif {} : comparaison attendue (>=, = ou <=)", ln + 1)),
                };
                match t.get(k + 1).and_then(|v| v.parse::<u32>().ok()) {
                    Some(v) if v <= 9999 && t.len() == k + 2 => Ok((c, v)),
                    _ => Err(format!("Objectif {} : nombre attendu", ln + 1)),
                }
            };
            let io = |name: &str, int: bool| self.lay.io.iter().position(|d| d.name == name && d.int == int);
            let g = match t[0] {
                "sorted" => {
                    let (c, v) = cmp(1)?;
                    Goal::Sorted(c, v)
                }
                "lost" => {
                    let (c, v) = cmp(1)?;
                    Goal::Lost(c, v)
                }
                "overflow" => {
                    let (c, v) = cmp(1)?;
                    Goal::Overflow(c, v)
                }
                "dry" => {
                    let (c, v) = cmp(1)?;
                    Goal::Dry(c, v)
                }
                "pallets" => {
                    let (c, v) = cmp(1)?;
                    Goal::Pallets(c, v)
                }
                "bin" => {
                    let k = match t.get(1).and_then(|v| v.parse::<usize>().ok()) {
                        Some(k) if k < self.sim.bins.len() => k,
                        _ => return bad("ce bac n'existe pas"),
                    };
                    let m = match t.get(2).copied() {
                        Some("carton") => 0,
                        Some("metal") => 1,
                        Some("petit") => 2,
                        Some("moyen") => 3,
                        Some("grand") => 4,
                        Some("rouge") => 5,
                        Some("vert") => 6,
                        Some("bleu") => 7,
                        _ => return bad("matière, taille ou couleur attendue : carton, metal, petit, moyen, grand, rouge, vert ou bleu"),
                    };
                    let (c, v) = cmp(3)?;
                    Goal::Bin(k, m, c, v)
                }
                "seen" if t.len() == 2 => match io(t[1], false) {
                    Some(i) => Goal::Seen(i),
                    None => return bad("entrée ou sortie inconnue"),
                },
                "reach" if t.len() == 3 => match (io(t[1], true), t[2].parse::<i32>()) {
                    (Some(i), Ok(v)) if (-32_768..=65_535).contains(&v) => Goal::Reach(i, v),
                    _ => return bad("valeur numérique inconnue"),
                },
                _ => return bad("objectif inconnu"),
            };
            goals.push(g);
        }
        self.goal_done = vec![false; goals.len()];
        self.goals = goals;
        self.tainted = self.forces.iter().any(|f| *f != 0);
        Ok(format!("{} objectif(s)", self.goals.len()))
    }

    /// Valide les objectifs « vu » et « atteint ». Ne compte que si l'automate tourne sans forçage.
    fn check_goals(&mut self) {
        if !self.run || self.tainted {
            return;
        }
        for (k, g) in self.goals.iter().enumerate() {
            match *g {
                Goal::Seen(i) if self.mem[i].b => self.goal_done[k] = true,
                Goal::Reach(i, v) if self.mem[i].i >= v => self.goal_done[k] = true,
                _ => {}
            }
        }
    }

    /// État des objectifs : `F` ou `-` (forçage utilisé ou non), puis `1` ou `0` par objectif.
    pub fn goals_dump(&self) -> String {
        let mut s = String::with_capacity(self.goals.len() + 1);
        s.push(if self.tainted { 'F' } else { '-' });
        for (k, g) in self.goals.iter().enumerate() {
            let ok = !self.tainted
                && match *g {
                    Goal::Sorted(c, v) => c.test(self.sim.sorted(), v),
                    Goal::Lost(c, v) => c.test(self.sim.lost, v),
                    Goal::Overflow(c, v) => c.test(self.sim.overflow.round() as u32, v),
                    Goal::Dry(c, v) => c.test(self.sim.dry.floor() as u32, v),
                    Goal::Pallets(c, v) => c.test(self.sim.pallets, v),
                    Goal::Bin(b, m, c, v) => c.test(if m < 2 { self.sim.bins[b][m] } else if m < 5 { self.sim.bin_sizes[b][m - 2] } else { self.sim.bin_cols[b][m - 4] }, v),
                    Goal::Seen(_) | Goal::Reach(_, _) => self.goal_done[k],
                };
            s.push(if ok { '1' } else { '0' });
        }
        s
    }

    /// Programme `src` exporté en source SCL pour TIA Portal, avec les entrées/sorties de la scène.
    pub fn export_scl(&self, src: &str) -> Result<String, String> {
        let io = self.io_names();
        crate::export::export_scl(src, &io)
    }

    /// Force un tout ou rien. 0 : pas de forçage, 1 : forcé à 0, 2 : forcé à 1.
    pub fn set_force(&mut self, i: usize, mode: u8) {
        if mode <= 2 && i < self.forces.len() && !self.lay.io[i].int {
            self.forces[i] = mode;
            self.tainted |= mode != 0;
        }
    }

    /// Force (ou libère) une valeur numérique.
    pub fn set_force_int(&mut self, i: usize, on: bool, value: i32) {
        if i < self.forces.len() && self.lay.io[i].int {
            self.forces[i] = if on { 3 } else { 0 };
            self.tainted |= on;
            self.force_vals[i] = value.clamp(-32_768, 65_535);
        }
    }

    /// Valeur d'un tout ou rien par son nom (pour les tests).
    pub fn io(&self, name: &str) -> bool {
        match self.io_index(name) {
            Some(i) => self.mem[i].b,
            None => false,
        }
    }

    /// Valeur d'un mot par son nom (pour les tests).
    pub fn io_int(&self, name: &str) -> i32 {
        match self.io_index(name) {
            Some(i) => self.mem[i].i,
            None => 0,
        }
    }

    pub fn io_index(&self, name: &str) -> Option<usize> {
        self.lay.io.iter().position(|d| d.name == name)
    }

    fn apply_forces(&mut self, inputs: bool) {
        for i in 0..self.lay.io.len() {
            if self.lay.io[i].input != inputs {
                continue;
            }
            match self.forces[i] {
                1 => self.mem[i].b = false,
                2 => self.mem[i].b = true,
                3 => self.mem[i].i = self.force_vals[i],
                _ => {}
            }
        }
    }

    fn tick(&mut self) {
        let n_io = self.lay.io.len();
        // 1. Lecture des entrées
        let (mut ks, mut kp, mut kb, mut ka, mut kd) = (0usize, 0usize, 0usize, 0usize, 0usize);
        for i in 0..self.lay.n_inputs {
            let fault = self.faults[i];
            match self.lay.io[i].kind {
                "sens" => {
                    let v = self.sim.sensor(&self.lay, ks) != self.lay.sensor_nf(ks);
                    ks += 1;
                    self.mem[i].b = v;
                }
                "las" => {
                    self.mem[i].i = self.sim.laser(&self.lay, ks);
                    ks += 1;
                }
                "bal" | "code" | "col" => {
                    self.mem[i].i = self.sim.reading(&self.lay, ks);
                    ks += 1;
                }
                "lflr" => {
                    // Capteur d'étage : plateau à moins de 2 cm de l'étage.
                    let d = &self.lay.io[i];
                    let floor = self.lay.io[..i].iter().filter(|o| o.kind == "lflr" && o.part == d.part).count() as f32;
                    let k = self.lay.lift_of(d.part);
                    self.mem[i].b = self.sim.lift_pos.get(k).map(|p| (*p - floor).abs() <= 0.02).unwrap_or(false);
                }
                "lbas" | "lhaut" | "ta" | "tb" | "pfull" | "pn" => {
                    let r = match self.lay.io[i].kind {
                        "lbas" | "lhaut" => self.lay.lift_of(self.lay.io[i].part),
                        _ => self.lay.part_rank(&self.lay.io[i]),
                    };
                    let sim = &self.sim;
                    match self.lay.io[i].kind {
                        "lbas" => self.mem[i].b = sim.lift_pos.get(r).map(|p| *p <= 0.001).unwrap_or(false),
                        "lhaut" => self.mem[i].b = sim.lift_pos.get(r).map(|p| *p >= 0.999).unwrap_or(false),
                        "ta" => self.mem[i].b = sim.turn_ang.get(r).map(|a| *a <= 0.001).unwrap_or(false),
                        "tb" => self.mem[i].b = sim.turn_ang.get(r).map(|a| *a >= 0.999).unwrap_or(false),
                        "pfull" => self.mem[i].b = sim.pals.get(r).map(|p| p.n >= crate::scene::PAL_CAP).unwrap_or(false),
                        _ => self.mem[i].i = sim.pals.get(r).map(|p| p.n as i32).unwrap_or(0),
                    }
                }
                "rentre" => self.mem[i].b = self.sim.rods[kp] <= 0.02,
                "sorti" => {
                    self.mem[i].b = self.sim.rods[kp] >= 0.98;
                    kp += 1;
                }
                "btn" => {
                    self.mem[i].b = self.buttons.get(kb).copied().unwrap_or(false);
                    kb += 1;
                }
                // Arrêt d'urgence : contact à ouverture, 1 au repos, 0 quand il est enfoncé.
                // Porte de sécurité : 1 fermée, 0 ouverte (contact à ouverture, comme l'arrêt d'urgence).
                "aru" | "door" | "immat" => {
                    self.mem[i].b = !self.buttons.get(kb).copied().unwrap_or(false);
                    kb += 1;
                }
                "pot" => {
                    self.mem[i].i = self.pots.get(ka).copied().unwrap_or(0);
                    ka += 1;
                }
                "tnb" | "tnh" | "tniv" => {
                    let k = self.lay.tank_of(self.lay.io[i].part).unwrap_or(0);
                    let f = self.sim.tanks.get(k).map(|t| t.vol / TANK_CAP).unwrap_or(0.0);
                    match self.lay.io[i].kind {
                        "tnb" => self.mem[i].b = f >= TANK_LOW,
                        "tnh" => self.mem[i].b = f >= TANK_HIGH,
                        _ => self.mem[i].i = (f * ANALOG_MAX as f32).round() as i32,
                    }
                }
                // Mot d'état et vitesse du variateur : calculés au cycle précédent (étape 4).
                "detat" => {}
                "dvit" => kd += 1,
                _ => {}
            }
            // Panne d'un capteur ou d'un bouton : l'automate ne reçoit plus la bonne valeur.
            if !self.lay.io[i].int {
                match fault {
                    1 => self.mem[i].b = false,
                    2 => self.mem[i].b = true,
                    _ => {}
                }
            }
        }
        let _ = kd;
        self.apply_forces(true);
        // Variables maintenues depuis la table de forçage : écrites avant le programme, qui peut les changer pendant le cycle.
        for k in 0..self.holds.len() {
            let (i, v) = self.holds[k];
            self.poke(i, v);
        }
        // 2. Exécution du programme
        if self.run {
            let res = match &self.prog {
                Some(p) => p.scan(&mut self.mem, CYCLE_MS),
                None => Err("Aucun programme valide n'est chargé.".to_string()),
            };
            self.scans = self.scans.wrapping_add(1);
            if let Err(e) = res {
                self.run = false;
                self.error = Some(format!("Arrêt de l'automate. {}", e));
            }
        }
        // 3. Écriture des sorties : à l'arrêt, tout retombe à 0.
        if !self.run {
            for i in self.lay.n_inputs..n_io {
                self.mem[i].b = false;
                self.mem[i].i = 0;
            }
        }
        self.apply_forces(false);
        // Mémoire pour le chronogramme
        let mut mask = 0u64;
        for i in 0..n_io {
            let d = &self.lay.io[i];
            if d.int {
                if self.mem[i].i != 0 {
                    mask |= 1u64 << i;
                }
                self.hist_int.push_back(self.mem[i].i.clamp(-32_768, 32_767) as i16);
            } else if self.mem[i].b {
                mask |= 1u64 << i;
            }
        }
        if self.hist.len() >= HIST_LEN {
            self.hist.pop_front();
            for _ in 0..self.n_int {
                self.hist_int.pop_front();
            }
        }
        self.hist.push_back(mask);
        // 4. La scène réagit
        for m in self.motors.iter_mut() {
            *m = 0.0;
        }
        let (mut km, mut kv, mut kt, mut kdr) = (0usize, 0usize, 0usize, 0usize);
        let mut cmd = 0i32;
        // Arrêt d'urgence enfoncé : la puissance est coupée, quelle que soit la sortie de l'automate.
        // Restent alimentés : voyants, colonnes lumineuses, afficheurs. Les butées gardent leur position.
        // Porte de sécurité ouverte : même coupure.
        let halt = self.lay.aru_btn.iter().chain(self.lay.door_btn.iter()).any(|k| self.buttons.get(*k).copied().unwrap_or(false));
        self.sim.halt = halt;
        for i in self.lay.n_inputs..n_io {
            // Panne d'un actionneur : la sortie est bien commandée, mais rien ne se passe (ou il reste collé).
            let v = match self.faults[i] {
                1 => false,
                2 => true,
                _ => self.mem[i].b,
            } && !halt;
            match self.lay.io[i].kind {
                "motor" => {
                    let run = self.lay.motor_runs[km];
                    self.motors[run] = if v { 1.0 } else { 0.0 };
                    km += 1;
                }
                "push" => {
                    self.push[kv] = v;
                    kv += 1;
                }
                "div" => {
                    let k = self.lay.io[..i].iter().filter(|o| o.kind == "div").count();
                    if let Some(d) = self.sim.div_on.get_mut(k) {
                        *d = v;
                    }
                }
                "stop" => {
                    if !halt {
                        self.stops[kt] = v;
                    }
                    kt += 1;
                }
                // Verrou de porte : il ne libère la porte que s'il est alimenté. Puissance coupée (arrêt d'urgence), il la retient.
                "dlock" => {
                    let part = self.lay.io[i].part;
                    if let Some(k) = self.lay.door_locks.iter().position(|d| d.1 == part) {
                        if let Some(u) = self.unlocked.get_mut(k) {
                            *u = v;
                        }
                    }
                }
                "tve" | "tvs" | "tp" => {
                    let d = &self.lay.io[i];
                    let k = self.lay.tank_of(d.part).unwrap_or(0);
                    // Vanne proportionnelle : 0 à 27648 = fermée à grande ouverte. Panne : bloquée fermée (1) ou ouverte (2).
                    let open = match self.faults[i] {
                        _ if halt => 0.0,
                        1 => 0.0,
                        2 => 1.0,
                        _ if d.int => (self.mem[i].i as f32 / ANALOG_MAX as f32).clamp(0.0, 1.0),
                        _ => if self.mem[i].b { 1.0 } else { 0.0 },
                    };
                    if let Some(c) = self.tank_cmd.get_mut(k) {
                        match d.kind {
                            "tve" => c.0 = open,
                            "tvs" => c.1 = open,
                            _ => c.2 = open > 0.5,
                        }
                    }
                }
                "lm" | "lup" | "ldn" | "tm" | "trot" | "pevac" => {
                    let r = match self.lay.io[i].kind {
                        "lm" | "lup" | "ldn" => self.lay.lift_of(self.lay.io[i].part),
                        _ => self.lay.part_rank(&self.lay.io[i]),
                    };
                    let sim = &mut self.sim;
                    match self.lay.io[i].kind {
                        "lm" => if let Some(c) = sim.cmd_lift.get_mut(r) { c.0 = v },
                        "lup" => if let Some(c) = sim.cmd_lift.get_mut(r) { c.1 = v },
                        "ldn" => if let Some(c) = sim.cmd_lift.get_mut(r) { c.2 = v },
                        "tm" => if let Some(c) = sim.cmd_turn.get_mut(r) { c.0 = v },
                        "trot" => if let Some(c) = sim.cmd_turn.get_mut(r) { c.1 = v },
                        _ => if let Some(c) = sim.cmd_pal.get_mut(r) { *c = v },
                    }
                }
                "srcon" => {
                    let part = self.lay.io[i].part;
                    if let Some(k) = self.lay.src_parts.iter().position(|p| *p == part) {
                        if let Some(c) = self.sim.src_on.get_mut(k) {
                            *c = v;
                        }
                    }
                }
                "dcmd" => cmd = self.mem[i].i,
                "dcons" => {
                    // La panne cachée d'un variateur est portée par son mot de commande (la sortie juste avant).
                    let stuck = self.faults[i - 1] != 0;
                    let (zsw, vit) = self.drives[kdr].step(if halt { 0 } else { cmd }, self.mem[i].i, stuck, CYCLE_MS);
                    let run = self.lay.drives[kdr].0;
                    self.motors[run] = if halt { 0.0 } else { vit as f32 / SPEED_100 as f32 };
                    // Le mot d'état et la vitesse seront lus par le programme au cycle suivant.
                    let mut seen = 0usize;
                    for j in 0..self.lay.n_inputs {
                        match self.lay.io[j].kind {
                            "detat" if seen == kdr => self.mem[j].i = zsw,
                            "dvit" => {
                                if seen == kdr {
                                    self.mem[j].i = vit;
                                }
                                seen += 1;
                            }
                            _ => {}
                        }
                    }
                    kdr += 1;
                }
                _ => {}
            }
        }
        self.sim.step(&self.lay, CYCLE_MS as f32 / 1000.0, &self.motors, &self.push, &self.stops);
        self.sim.step_tanks(&self.lay, CYCLE_MS as f32 / 1000.0, &self.tank_cmd);
        self.hmi_tick();
    }

    // ---------- Écran opérateur ----------

    /// Relie l'écran aux variables du programme chargé, et repart d'une liste d'alarmes vide.
    fn hmi_link(&mut self) {
        let link = |name: &str| -> Option<Link> {
            if let Some(i) = self.io_index(name) {
                return Some(Link { i, int: self.lay.io[i].int, write: false });
            }
            let p = self.prog.as_ref()?;
            let (i, member) = locate(p, name)?;
            match (p.vars[i].kind, member) {
                (Kind::MemBool, None) => Some(Link { i, int: false, write: true }),
                (Kind::MemInt | Kind::MemDint, None) => Some(Link { i, int: true, write: true }),
                (Kind::Ton | Kind::Tof | Kind::Tp | Kind::Rtrig | Kind::Ftrig | Kind::Ctu | Kind::Ctd, Some("Q")) => Some(Link { i, int: false, write: false }),
                (Kind::Ton | Kind::Tof | Kind::Tp, Some("ET")) | (Kind::Ctu | Kind::Ctd, Some("CV")) => Some(Link { i, int: true, write: false }),
                _ => None,
            }
        };
        let items = self.lay.hmi.items.iter().map(|x| link(&x.var)).collect();
        let alarms = self.lay.hmi.alarms.iter().map(|x| link(&x.var)).collect();
        self.hmi_items = items;
        self.hmi_alarms = alarms;
        self.alarms = AlarmList::new(self.lay.hmi.alarms.len());
        self.hmi_down.clear();
    }

    fn link_value(&self, l: Link) -> i32 {
        self.mem.get(l.i).map_or(0, |m| if l.int { m.i } else { m.b as i32 })
    }

    /// Fin de cycle : les boutons relâchés retombent (jamais avant qu'un cycle entier les ait vus), puis les alarmes.
    fn hmi_tick(&mut self) {
        self.alarms.clock = self.alarms.clock.saturating_add(CYCLE_MS as u32);
        for k in 0..self.hmi_down.len() {
            self.hmi_down[k].1 = true;
        }
        let done: Vec<usize> = self.hmi_down.iter().filter(|d| d.2).map(|d| d.0).collect();
        self.hmi_down.retain(|d| !d.2);
        for k in done {
            if let Some(Some(l)) = self.hmi_items.get(k).copied() {
                self.poke(l.i, 0);
            }
        }
        for k in 0..self.hmi_alarms.len() {
            if let Some(l) = self.hmi_alarms[k] {
                let on = self.link_value(l) != 0;
                self.alarms.update(k, on, self.lay.hmi.alarms[k].fault);
            }
        }
    }

    /// L'opérateur agit sur l'élément n° `k`. Faux si rien n'a été écrit.
    pub fn hmi_set(&mut self, k: usize, v: i32) -> bool {
        let l = match self.hmi_items.get(k).copied().flatten() {
            Some(l) if l.write => l,
            _ => return false,
        };
        match self.lay.hmi.items[k].kind {
            ItemKind::Button if v != 0 => {
                self.hmi_down.retain(|d| d.0 != k);
                self.hmi_down.push((k, false, false));
                self.poke(l.i, 1);
            }
            ItemKind::Button => match self.hmi_down.iter().position(|d| d.0 == k) {
                // un appui très bref : l'automate doit le voir pendant un cycle au moins
                Some(j) if !self.hmi_down[j].1 => self.hmi_down[j].2 = true,
                Some(j) => {
                    self.hmi_down.remove(j);
                    self.poke(l.i, 0);
                }
                None => return false,
            },
            ItemKind::Set { lo, hi } => {
                let v = v.clamp(lo, hi);
                // une variable INT ne prend pas plus de 16 bits
                let int = self.prog.as_ref().map_or(false, |p| p.vars[l.i].kind == Kind::MemInt);
                self.poke(l.i, if int { v.clamp(-32768, 32767) } else { v });
            }
            ItemKind::Choice(n) if v >= 0 && (v as usize) < n => self.poke(l.i, v),
            _ => return false,
        }
        true
    }

    pub fn hmi_ack(&mut self, k: Option<usize>) {
        match k {
            Some(k) => self.alarms.ack(k),
            None => (0..self.lay.hmi.alarms.len()).for_each(|k| self.alarms.ack(k)),
        }
    }

    /// Numéro du bouton de l'écran relié à cette variable.
    pub fn hmi_button(&self, name: &str) -> Option<usize> {
        let up = name.to_ascii_uppercase();
        self.lay.hmi.items.iter().position(|x| x.kind == ItemKind::Button && x.var == up)
    }

    /// État de l'écran, une ligne par élément, séparée par des tabulations :
    /// `T temps`, `I état valeur` (0 : variable absente, 1 : lecture, 2 : lecture et écriture), `A reliée présente acquittée
    /// apparition disparition`, puis le journal du plus récent au plus ancien : `J temps alarme événement`.
    pub fn hmi_dump(&self) -> String {
        let mut out = format!("T\t{}\n", self.alarms.clock);
        for l in &self.hmi_items {
            match l {
                Some(l) => out.push_str(&format!("I\t{}\t{}\n", 1 + l.write as u8, self.link_value(*l))),
                None => out.push_str("I\t0\t0\n"),
            }
        }
        for (k, a) in self.alarms.st.iter().enumerate() {
            let linked = self.hmi_alarms.get(k).map_or(false, |l| l.is_some());
            out.push_str(&format!("A\t{}\t{}\t{}\t{}\t{}\n", linked as u8, a.active as u8, a.acked as u8, a.t_on, a.t_off));
        }
        for (t, k, e) in self.alarms.journal.iter().rev() {
            let e = match e {
                Event::On => 1,
                Event::Off => 2,
                Event::Ack => 3,
            };
            out.push_str(&format!("J\t{}\t{}\t{}\n", t, k, e));
        }
        out
    }

    /// Avance la simulation de `dt_ms` millisecondes de temps réel.
    pub fn step(&mut self, dt_ms: f32) {
        if !(dt_ms > 0.0) {
            return;
        }
        self.acc_ms += dt_ms.min(100.0);
        while self.acc_ms >= CYCLE_MS as f32 {
            self.acc_ms -= CYCLE_MS as f32;
            self.tick();
        }
        self.check_goals();
        self.write_state();
    }

    fn write_state(&mut self) {
        let st = &mut self.state;
        for v in st.iter_mut() {
            *v = 0.0;
        }
        let n_io = self.lay.io.len();
        st[0] = self.run as u8 as f32;
        st[1] = self.error.is_some() as u8 as f32;
        st[2] = (self.scans % 1_000_000) as f32;
        st[3] = self.sim.sorted().min(999_999) as f32;
        st[4] = self.sim.lost.min(999_999) as f32;
        st[5] = self.sim.boxes.len().min(MAX_BOXES) as f32;
        st[6] = n_io as f32;
        st[7] = self.sim.rods.len() as f32;
        st[8] = self.sim.bins.len() as f32;
        st[9] = self.lay.n_inputs as f32;
        for i in 0..n_io {
            // Tout ou rien : 0 ou 1. Mot : sa valeur.
            st[ST_IO + i] = if self.lay.io[i].int { self.mem[i].i as f32 } else { self.mem[i].b as u8 as f32 };
            st[ST_FORCE + i] = self.forces[i] as f32;
        }
        for (k, r) in self.sim.rods.iter().enumerate() {
            st[ST_RODS + k] = *r;
        }
        for (k, b) in self.sim.bins.iter().enumerate() {
            st[ST_BINS + k * 2] = b[0].min(999_999) as f32;
            st[ST_BINS + k * 2 + 1] = b[1].min(999_999) as f32;
        }
        for (k, b) in self.sim.boxes.iter().take(MAX_BOXES).enumerate() {
            let o = ST_BOXES + k * BOX_FIELDS;
            st[o] = b.x;
            st[o + 1] = b.y;
            st[o + 2] = b.z;
            st[o + 3] = if b.state == BoxState::On { 1.0 } else { (1.2 - b.t).clamp(0.0, 0.4) / 0.4 };
            // Matière (bit 0 : métal) et taille (0 petite, 1 moyenne, 2 grande) dans le même nombre.
            // + 8 × couleur (0 aucune, 1 rouge, 2 vert, 3 bleu)
            st[o + 4] = (if b.mat == Mat::Metal { 1.0 } else { 0.0 }) + 2.0 * b.size.min(2) as f32 + 8.0 * b.col.min(3) as f32;
            // Code de la caisse (1 à 3), + 16 si elle est posée sur une palette
            st[o + 5] = b.code as f32 + if matches!(b.state, BoxState::Stacked(_)) { 16.0 } else { 0.0 };
            st[o + 6] = b.len;
            st[o + 7] = b.wid;
            st[o + 8] = b.hgt;
            st[o + 9] = b.ang;
            if let BoxState::Stacked(_) = b.state {
                st[o + 3] = (1.0 - b.t).clamp(0.0, 1.0);
            }
        }
        st[12] = self.sim.pallets.min(999_999) as f32;
        // Portes à verrou déverrouillées : un bit par porte, dans l'ordre de la scène (0 : toutes verrouillées).
        st[14] = self.unlocked.iter().take(16).enumerate().fold(0u32, |m, (k, u)| m | ((*u as u32) << k)) as f32;
        st[13] = self.sim.held_for; // secondes depuis lesquelles un plateau commandé est retenu par une caisse qui dépasse
        for (k, p) in self.sim.lift_pos.iter().enumerate() {
            st[ST_LIFTS + k] = *p;
        }
        for (k, a) in self.sim.turn_ang.iter().enumerate() {
            st[ST_TURNS + k] = *a;
        }
        for (k, p) in self.sim.pals.iter().enumerate() {
            st[ST_PALS + k * 2] = p.n as f32;
            st[ST_PALS + k * 2 + 1] = if p.evac > 0.0 { 1.0 - p.evac / crate::scene::PAL_TIME } else { 0.0 };
        }
        for (k, n) in self.sim.src_count.iter().take(8).enumerate() {
            st[ST_SRCS + k] = (*n).min(999_999) as f32;
        }
        for (k, t) in self.sim.tanks.iter().take(MAX_TANKS).enumerate() {
            let o = ST_TANKS + k * TANK_FIELDS;
            st[o] = t.vol / TANK_CAP;
            st[o + 1] = t.open_in;
            st[o + 2] = t.open_out;
            st[o + 3] = t.pump as u8 as f32;
            st[o + 4] = if t.overflowing { 1.0 } else if t.dry { 2.0 } else { 0.0 };
        }
        st[10] = self.sim.overflow.round().min(999_999.0);
        st[11] = self.sim.dry.floor().min(999_999.0);
    }

    /// Écrit une valeur dans une variable interne déclarée : mémoire BOOL ou INT, ou valeur courante (.CV) d'un compteur.
    /// Les entrées et sorties passent par le forçage ; les temporisations et les fronts ne s'écrivent pas.
    /// `hold` : la valeur est réécrite au début de chaque cycle (« maintenir ») ; sinon une seule fois.
    pub fn write_var(&mut self, target: &str, value: &str, hold: bool) -> Result<String, String> {
        let p = self.prog.as_ref().ok_or_else(|| "Aucun programme valide n'est chargé.".to_string())?;
        let t = target.trim().to_ascii_uppercase();
        let nio = self.lay.io.len();
        let (i, member) = match locate(p, &t) {
            Some(x) => x,
            None => return Err(format!("{} n'est pas une variable de ce programme.", t)),
        };
        if i < nio {
            return Err(format!("{} est une entrée ou une sortie : utilisez « Forcer ».", t));
        }
        if p.vars[i].name.contains('#') {
            return Err(format!("{} est une variable temporaire : elle repart de zéro à chaque cycle, elle ne s'écrit pas.", t));
        }
        let base = p.vars[i].name.clone();
        let kind = p.vars[i].kind;
        let v = value.trim().to_ascii_uppercase();
        let int = |v: &str| -> Result<i32, String> {
            match v.parse::<i32>() {
                Ok(n) if (-32768..=32767).contains(&n) => Ok(n),
                _ => Err(format!("Valeur attendue pour {} : un nombre entier de -32768 à 32767.", t)),
            }
        };
        let val = match (kind, member) {
            (Kind::MemBool, None) => match v.as_str() {
                "1" | "TRUE" => 1,
                "0" | "FALSE" => 0,
                _ => return Err(format!("Valeur attendue pour {} : 0 ou 1 (FALSE ou TRUE).", t)),
            },
            (Kind::MemInt, None) => int(&v)?,
            (Kind::MemDint, None) => match v.parse::<i32>() {
                Ok(n) => n,
                Err(_) => return Err(format!("Valeur attendue pour {} : un nombre entier (DINT).", t)),
            },
            (Kind::Ctu, Some("CV")) | (Kind::Ctd, Some("CV")) => int(&v)?,
            (Kind::Ctu, _) | (Kind::Ctd, _) => return Err(format!("Pour un compteur, seule la valeur courante s'écrit : {}.CV.", base)),
            (Kind::Ton, _) | (Kind::Tof, _) | (Kind::Rtrig, _) | (Kind::Ftrig, _) => {
                return Err(format!("{} est un bloc : ses sorties se lisent mais ne s'écrivent pas.", base))
            }
            _ => return Err(format!("{} ne s'écrit pas.", t)),
        };
        self.tainted = true;
        self.holds.retain(|(j, _)| *j != i);
        if hold {
            if self.holds.len() >= 64 {
                return Err("Trop de variables maintenues (64 au plus).".to_string());
            }
            self.holds.push((i, val));
        }
        self.poke(i, val);
        Ok(if hold { format!("{} maintenu à {}.", t, val) } else { format!("{} modifié une fois : {}.", t, val) })
    }

    /// Arrête de maintenir une variable (nom vide : toutes).
    pub fn release_var(&mut self, target: &str) {
        let t = target.trim().to_ascii_uppercase();
        if t.is_empty() {
            self.holds.clear();
            return;
        }
        if let Some(p) = &self.prog {
            if let Some((i, _)) = locate(p, &t) {
                self.holds.retain(|(j, _)| *j != i);
            }
        }
    }

    /// Variables maintenues : un nom par ligne (avec .CV pour un compteur).
    pub fn holds_dump(&self) -> String {
        let mut out = String::new();
        if let Some(p) = &self.prog {
            for (i, _) in self.holds.iter() {
                if let Some(v) = p.vars.get(*i) {
                    out.push_str(&v.name);
                    if matches!(v.kind, Kind::Ctu | Kind::Ctd) {
                        out.push_str(".CV");
                    }
                    out.push('\n');
                }
            }
        }
        out
    }

    /// Valeur d'un signal, d'une variable interne (avec .Q, .ET ou .CV pour un bloc) ou d'un compteur de l'usine.
    pub fn value_of(&self, name: &str) -> Option<i32> {
        match name {
            "triées" | "triees" => return Some(self.sim.sorted().min(i32::MAX as u32) as i32),
            "perdues" => return Some(self.sim.lost.min(i32::MAX as u32) as i32),
            "palettes" => return Some(self.sim.pallets.min(i32::MAX as u32) as i32),
            _ => {}
        }
        let up = name.to_ascii_uppercase();
        if let Some(i) = self.io_index(&up) {
            let m = self.mem.get(i)?;
            return Some(if self.lay.io[i].int { m.i } else { m.b as i32 });
        }
        let p = self.prog.as_ref()?;
        let (i, member) = match locate(p, &up) {
            Some(x) => x,
            None if up == "ALARMES" => return Some(self.alarms.count() as i32), // alarmes dans la liste de l'écran
            None => return None,
        };
        let m = self.mem.get(i)?;
        match (p.vars[i].kind, member) {
            (Kind::MemBool, None) => Some(m.b as i32),
            (Kind::MemInt | Kind::MemDint, None) => Some(m.i),
            (Kind::Ton | Kind::Tof | Kind::Tp | Kind::Rtrig | Kind::Ftrig | Kind::Ctu | Kind::Ctd, Some("Q")) => Some(m.b as i32),
            (Kind::Ton | Kind::Tof | Kind::Tp, Some("ET")) => Some(m.i),
            (Kind::Ctu | Kind::Ctd, Some("CV")) => Some(m.i),
            _ => None,
        }
    }

    /// Numéro du bouton du pupitre qui porte ce nom.
    pub fn button_index(&self, name: &str) -> Option<usize> {
        let up = name.to_ascii_uppercase();
        self.lay.io.iter().filter(|d| d.kind == "btn" || d.kind == "aru" || d.kind == "door" || d.kind == "immat").position(|d| d.name == up)
    }

    /// Numéro du potentiomètre qui porte ce nom.
    pub fn pot_index(&self, name: &str) -> Option<usize> {
        let up = name.to_ascii_uppercase();
        self.lay.io.iter().filter(|d| d.kind == "pot").position(|d| d.name == up)
    }

    fn poke(&mut self, i: usize, v: i32) {
        if let (Some(m), Some(p)) = (self.mem.get_mut(i), self.prog.as_ref()) {
            match p.vars.get(i).map(|x| x.kind) {
                Some(Kind::MemBool) => m.b = v != 0,
                Some(Kind::MemInt) | Some(Kind::MemDint) => m.i = v,
                Some(Kind::Ctu) | Some(Kind::Ctd) => m.i = v,
                _ => {}
            }
        }
    }

    /// Variables internes du programme : « NOM<TAB>TYPE<TAB>VALEUR » par ligne.
    pub fn vars_dump(&self) -> String {
        let mut out = String::new();
        if let Some(p) = &self.prog {
            for (i, v) in p.vars.iter().enumerate().skip(self.lay.io.len()) {
                let m = self.mem[i];
                let (ty, val) = match v.kind {
                    Kind::MemBool => ("BOOL", (m.b as u8).to_string()),
                    Kind::Ton => ("TON", format!("Q={} ET={} ms", m.b as u8, m.i)),
                    Kind::Rtrig => ("R_TRIG", format!("Q={}", m.b as u8)),
                    Kind::Tof => ("TOF", format!("Q={} ET={} ms", m.b as u8, m.i)),
                    Kind::Ftrig => ("F_TRIG", format!("Q={}", m.b as u8)),
                    Kind::Ctu => ("CTU", format!("Q={} CV={}", m.b as u8, m.i)),
                    Kind::Ctd => ("CTD", format!("Q={} CV={}", m.b as u8, m.i)),
                    Kind::Tp => ("TP", format!("Q={} ET={} ms", m.b as u8, m.i)),
                    Kind::MemDint => ("DINT", m.i.to_string()),
                    k if is_int(k) => ("INT", m.i.to_string()),
                    _ => ("", String::new()),
                };
                out.push_str(&format!("{}\t{}\t{}\n", v.name, ty, val));
            }
        }
        out
    }

    /// Entrées/sorties de la scène : « NOM<TAB>I|Q<TAB>GENRE<TAB>PIÈCE<TAB>B|W » par ligne.
    pub fn io_dump(&self) -> String {
        self.lay
            .io
            .iter()
            .map(|d| format!("{}\t{}\t{}\t{}\t{}\n", d.name, if d.input { "I" } else { "Q" }, d.kind, d.part, if d.int { "W" } else { "B" }))
            .collect()
    }
}

/// Retrouve une variable par le nom qu'on lit dans la liste des variables. « CA.CV » peut être la donnée CV de
/// l'instance CA d'un FB (une variable entière) ou la valeur courante du compteur CA (un membre) : la variable
/// entière est cherchée d'abord, puis « bloc.membre ». Rend le numéro de la variable et le membre éventuel.
fn locate<'a>(p: &Program, name: &'a str) -> Option<(usize, Option<&'a str>)> {
    if let Some(i) = p.vars.iter().position(|v| v.name == name) {
        return Some((i, None));
    }
    let (base, member) = name.rsplit_once('.')?;
    let i = p.vars.iter().position(|v| v.name == base)?;
    Some((i, Some(member)))
}

impl Default for World {
    fn default() -> Self {
        World::new()
    }
}
