//! Le mouvement : caisses, vérins, plateaux, citernes. Tout se fait en positions réelles (mètres),
//! sur les « appuis » de la scène (convoyeurs droits ou courbes, plateaux d'ascenseur, tables tournantes).
//!
//! Ce module est séparé de la description de la scène pour pouvoir, plus tard, le remplacer
//! par un vrai moteur physique sans toucher au reste.

use crate::scene::*;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum BoxState {
    On,
    /// Posée sur la palette n° `usize`
    Stacked(usize),
    ToBin(usize),
    Lost,
}

/// Place gardée entre deux caisses qui attendent l'une derrière l'autre, en mètres
const QUEUE_GAP: f32 = 0.16;
/// Demi-largeur de la bande (m) : la tête d'une cellule à détection directe est à ce bord.
const BELT_HALF: f32 = 0.30;

#[derive(Clone, Copy, Debug)]
pub struct Crate {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub mat: Mat,
    /// Taille vue par les cellules superposées, selon la hauteur : 0 petite, 1 moyenne, 2 grande.
    pub size: u8,
    /// Longueur, largeur et hauteur en mètres
    pub len: f32,
    pub wid: f32,
    pub hgt: f32,
    /// Direction de la longueur, en radians
    pub ang: f32,
    pub state: BoxState,
    pub t: f32,
    /// Code lu par le lecteur : 1 à 3
    pub code: u8,
    /// Couleur peinte : 0 aucune, 1 rouge, 2 vert, 3 bleu
    pub col: u8,
    pub vx: f32,
    pub vy: f32,
}

impl Crate {
    /// Demi-encombrement de la caisse dans la direction (dx, dy) : du centre à la face.
    pub fn half(&self, dx: f32, dy: f32) -> f32 {
        let (c, s) = (self.ang.cos(), self.ang.sin());
        let along = (dx * c + dy * s).abs();
        let across = (-dx * s + dy * c).abs();
        (along * self.len + across * self.wid) / 2.0
    }
    /// Poids en grammes, selon la matière et le volume (les trois tailles courantes tombent juste sur WEIGHTS).
    pub fn weight(&self) -> i32 {
        let vol = |k: usize| BOX_DIMS[k][0] * BOX_DIMS[k][1] * BOX_DIMS[k][2];
        let w = WEIGHTS[(self.mat == Mat::Metal) as usize];
        let v = self.len * self.wid * self.hgt;
        let k = if v <= vol(1) { 0 } else { 1 };
        let t = (v - vol(k)) / (vol(k + 1) - vol(k));
        let g = w[k] as f32 + t * (w[k + 1] - w[k]) as f32;
        ((g / 10.0).round() * 10.0).clamp(100.0, 32_000.0) as i32
    }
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
    /// Position des ascenseurs (en étages) et des tables tournantes (0 en A, 1 en B)
    pub lift_pos: Vec<f32>,
    pub turn_ang: Vec<f32>,
    pub pals: Vec<PalSt>,
    pub pallets: u32,
    /// Par arrivée : caisses déjà sorties, prochaine sortie (s), demande « une caisse » du pupitre
    pub src_count: Vec<u32>,
    /// Depuis combien de secondes un plateau commandé reste retenu par une caisse qui dépasse de son bord.
    pub held_for: f32,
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

/// Ce qu'il y a devant une caisse qui avance
enum Ahead {
    Nothing,
    Sup { deck: f32, ready: bool },
    Pal(usize),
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
            held_for: 0.0,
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

    /// Hauteur d'un appui, s'il est prêt à recevoir une caisse, et si une table tournante est en position B.
    fn deck_of(&self, lay: &Layout, si: usize) -> (f32, bool, bool) {
        let s = &lay.supports[si];
        match s.kind {
            SupKind::Belt { .. } | SupKind::Curve { .. } => (s.p.deck(), true, false),
            SupKind::Lift { idx } => {
                let p = self.lift_pos.get(idx).copied().unwrap_or(0.0);
                (s.p.deck() + DECK_UP * p, (p - p.round()).abs() <= 0.001, false)
            }
            SupKind::Turn { idx } => {
                let a = self.turn_ang.get(idx).copied().unwrap_or(0.0);
                (s.p.deck(), a <= 0.001 || a >= 0.999, a >= 0.5)
            }
        }
    }

    /// La caisse `b` est-elle à cheval sur un bord du plateau `si` (ascenseur ou table tournante), au-dessus d'un appui
    /// voisin à la même hauteur ? Renvoie cet appui et la direction de sa bande à cet endroit. Tant qu'une caisse est
    /// ainsi engagée, le plateau ne part pas (elle serait coincée), et le côté dont la bande tourne l'entraîne.
    fn astride(&self, lay: &Layout, si: usize, b: &Crate) -> Option<(usize, f32, f32)> {
        let s = &lay.supports[si];
        if b.state != BoxState::On || (self.deck_of(lay, si).0 - b.z).abs() > 0.05 {
            return None;
        }
        let (ux, uy) = s.p.u();
        let (a, l) = s.p.local(b.x, b.y);
        // Pour chaque axe du plateau : position du centre, demi-étendue de la caisse, position en travers
        for (c, h, t, along) in [(a, b.half(ux, uy), l, true), (l, b.half(-uy, ux), a, false)] {
            // Une partie de la caisse dépasse du bord, une autre est sur le plateau (à 5 mm près)
            if t.abs() >= 0.5 || c.abs() + h <= 0.505 || c.abs() - h >= 0.495 {
                continue;
            }
            let n = c.signum() * 0.75;
            let probe = if along { s.p.at(n, 0.0) } else { s.p.at(0.0, n) };
            for sj in (0..lay.supports.len()).filter(|&sj| sj != si) {
                let (h2, _, tb) = self.deck_of(lay, sj);
                if (h2 - b.z).abs() < 0.05 {
                    if let Some(o) = lay.supports[sj].locate(probe.0, probe.1, tb) {
                        return Some((sj, o.tx, o.ty));
                    }
                }
            }
        }
        None
    }

    /// Vitesse de la bande d'un appui (0 à 1) : moteur du tronçon, ou bande du plateau arrêté en fin de course.
    fn belt_speed(&self, lay: &Layout, si: usize, motors: &[f32]) -> f32 {
        match lay.supports[si].kind {
            SupKind::Belt { run, .. } | SupKind::Curve { run, .. } => motors.get(run).copied().unwrap_or(0.0),
            SupKind::Lift { idx } => {
                let p = self.lift_pos.get(idx).copied().unwrap_or(0.0);
                if self.cmd_lift.get(idx).map(|c| c.0).unwrap_or(false) && (p - p.round()).abs() <= 0.001 { 1.0 } else { 0.0 }
            }
            SupKind::Turn { idx } => {
                let a = self.turn_ang.get(idx).copied().unwrap_or(0.0);
                if self.cmd_turn.get(idx).map(|c| c.0).unwrap_or(false) && (a <= 0.001 || a >= 0.999) { 1.0 } else { 0.0 }
            }
        }
    }

    /// L'appui sous le point (x, y), à la hauteur la plus proche de `z` (à moins de `dz`).
    fn sup_at(&self, lay: &Layout, x: f32, y: f32, z: f32, dz: f32, tol: f32) -> Option<(usize, OnSup)> {
        let mut best: Option<(usize, OnSup, f32)> = None;
        for si in 0..lay.supports.len() {
            let (deck, _, tb) = self.deck_of(lay, si);
            let d = (deck - z).abs();
            if d >= dz {
                continue;
            }
            if let Some(o) = lay.supports[si].locate_tol(x, y, tb, tol) {
                if best.map(|b| d < b.2).unwrap_or(true) {
                    best = Some((si, o, d));
                }
            }
        }
        best.map(|b| (b.0, b.1))
    }

    /// Ce qu'il y a au point (x, y) devant une caisse à la hauteur `deck`, en dehors de l'appui `cur`.
    fn ahead(&self, lay: &Layout, cur: usize, x: f32, y: f32, deck: f32) -> Ahead {
        let mut best: Option<(f32, f32, bool)> = None; // écart de hauteur, hauteur, prêt
        for si in 0..lay.supports.len() {
            if si == cur {
                continue;
            }
            let (h, ready, tb) = self.deck_of(lay, si);
            // Un appui à une autre hauteur juste devant bloque aussi la caisse (elle ne tombe pas dans le vide entre deux étages).
            if lay.supports[si].locate(x, y, tb).is_some() {
                let d = (h - deck).abs();
                if best.map(|b| d < b.0).unwrap_or(true) {
                    best = Some((d, h, ready));
                }
            }
        }
        if let Some((_, h, ready)) = best {
            return Ahead::Sup { deck: h, ready };
        }
        for (k, p) in lay.pals.iter().enumerate() {
            let (a, l) = p.local(x, y);
            if a.abs() <= 0.5 && l.abs() <= 0.5 {
                return Ahead::Pal(k);
            }
        }
        Ahead::Nothing
    }

    /// Mesure du capteur laser n° `k` : distance jusqu'à la caisse la plus proche en amont,
    /// de 0 (au contact) à 27648 (rien à moins de 5 mètres).
    pub fn laser(&self, lay: &Layout, k: usize) -> i32 {
        (self.beam(lay, k) / LASER_RANGE * ANALOG_MAX as f32).round() as i32
    }

    /// Distance en mètres de la première caisse sur le faisceau du laser `k`, qui vise le long de sa bande
    /// vers l'amont (LASER_RANGE si rien).
    fn beam(&self, lay: &Layout, k: usize) -> f32 {
        let s = lay.sensors[k];
        let (dx, dy) = s.p.u();
        let mut best = LASER_RANGE;
        let h = self.deck_of(lay, s.host).0;
        for b in self.boxes.iter() {
            // Le faisceau passe à la hauteur de sa bande : les caisses d'un autre étage ne le coupent pas.
            if b.state != BoxState::On || (b.z - h).abs() > 0.5 {
                continue;
            }
            let (rx, ry) = (s.p.x - b.x, s.p.y - b.y);
            // De la tête du capteur à la face avant de la caisse
            let half = b.half(dx, dy);
            let a = rx * dx + ry * dy - half;
            let l = -rx * dy + ry * dx;
            if l.abs() < b.half(-dy, dx) + 0.1 && a > -2.0 * half && a < best {
                best = a.max(0.0);
            }
        }
        best
    }

    /// Ce que le capteur sait voir : taille (hauteur de montage), matière et couleur.
    fn sees(s: &SensDef, b: &Crate) -> bool {
        b.size >= s.lvl && (s.mat == 0 || (s.mat == 1) == (b.mat == Mat::Metal)) && (s.col == 0 || b.col == s.col)
    }

    /// Après un réglage en marche : la prochaine caisse ne tarde pas plus que la nouvelle cadence.
    pub fn retime(&mut self, k: usize, every_ms: u32) {
        if let Some(n) = self.src_next.get_mut(k) {
            *n = n.min(every_ms as f32 / 1000.0);
        }
    }

    /// Balance (poids en grammes), lecteur de code (1 à 3) ou capteur de couleur n° `k` (0 sans caisse).
    pub fn reading(&self, lay: &Layout, k: usize) -> i32 {
        let s = lay.sensors[k];
        let mut tot = 0i32;
        let h = self.deck_of(lay, s.host).0;
        for b in self.boxes.iter() {
            if b.state != BoxState::On || (b.z - h).abs() > 0.5 {
                continue;
            }
            let (a, l) = s.p.local(b.x, b.y);
            if a.abs() < 0.45 && l.abs() < 0.6 {
                if s.kind == SensKind::Code {
                    return b.code as i32;
                }
                if s.kind == SensKind::Col {
                    return if b.col == 0 { 4 } else { b.col as i32 };
                }
                tot = tot.saturating_add(b.weight());
            }
        }
        if matches!(s.kind, SensKind::Code | SensKind::Col) { 0 } else { tot.min(32_767) }
    }

    /// État du capteur tout ou rien n° `k` (avant inversion éventuelle).
    pub fn sensor(&self, lay: &Layout, k: usize) -> bool {
        let s = lay.sensors[k];
        let h = self.deck_of(lay, s.host).0;
        // Détection directe (réglage « portée ») : la tête est au bord de la bande, à droite, et vise en travers.
        // Elle voit la caisse qui passe devant elle si sa face est à moins de la portée : 60 cm couvrent toute la
        // largeur de la bande, une portée courte ne voit que les caisses assez larges.
        if s.reach > 0.0 {
            let (dx, dy) = s.p.u();
            return self.boxes.iter().any(|b| {
                if b.state != BoxState::On || !Self::sees(&s, b) || (b.z - h).abs() > 0.5 {
                    return false;
                }
                let (a, l) = s.p.local(b.x, b.y);
                let hl = b.half(-dy, dx);
                a.abs() < b.half(dx, dy) && l - hl < BELT_HALF && BELT_HALF - (l + hl) <= s.reach + 1e-4
            });
        }
        self.boxes.iter().any(|b| {
            // Un capteur monté plus haut ne voit que les caisses assez grandes pour l'atteindre.
            if b.state != BoxState::On || !Self::sees(&s, b) {
                return false;
            }
            // Pas une caisse d'un autre étage
            if (b.z - h).abs() > 0.5 {
                return false;
            }
            let (a, l) = s.p.local(b.x, b.y);
            // En travers de la bande : coupé de la face avant à la face arrière de la caisse
            if s.on_mach { a.abs() < 0.25 && l.abs() < 0.25 } else { a.abs() < b.half(s.p.a.cos(), s.p.a.sin()) && l.abs() < 0.6 }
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
        // Vérins (position d'avant gardée : une tige arrêtée par un obstacle n'avance pas)
        let mut rods_was = [0.0f32; MAX_PUSH];
        for (w, r) in rods_was.iter_mut().zip(self.rods.iter()) {
            *w = *r;
        }
        for (k, r) in self.rods.iter_mut().enumerate() {
            let dir = if push.get(k).copied().unwrap_or(false) { 1.0 } else { -1.0 };
            *r = (*r + dir * dt / ROD_TIME).clamp(0.0, 1.0);
        }
        // Ascenseurs, tables tournantes, palettiseurs
        let halt = self.halt;
        // Un plateau à l'arrêt ne part pas tant qu'une caisse posée sur lui dépasse de son bord vers un appui voisin
        // (elle serait coincée entre les deux) : la bande voisine la dégage d'abord, voir plus bas. Une caisse encore
        // portée par le convoyeur d'amenée, l'avant à peine engagé, ne le retient pas : elle attend son retour.
        let (mut hold_lift, mut hold_turn) = ([false; MAX_MACH], [false; MAX_MACH]);
        for si in 0..lay.supports.len() {
            let flag = match lay.supports[si].kind {
                SupKind::Lift { idx } => hold_lift.get_mut(idx),
                SupKind::Turn { idx } => hold_turn.get_mut(idx),
                _ => None,
            };
            if let Some(f) = flag {
                *f = self.boxes.iter().any(|b| {
                    let (a, l) = lay.supports[si].p.local(b.x, b.y);
                    a.abs() <= 0.5001 && l.abs() <= 0.5001 && self.astride(lay, si, b).is_some()
                });
            }
        }
        let mut held = false;
        for (k, p) in self.lift_pos.iter_mut().enumerate() {
            if halt {
                break;
            }
            let top = lay.lift_n.get(k).copied().unwrap_or(2).saturating_sub(1) as f32;
            let (up, down) = self.cmd_lift.get(k).map(|c| (c.1, c.2)).unwrap_or((false, false));
            let mut np = *p;
            if top <= 1.0 {
                // Deux étages : monte tant que la sortie est à 1, redescend sinon.
                np = (*p + (if up { dt } else { -dt }) / LIFT_TIME).clamp(0.0, 1.0);
            } else if up != down {
                np = (*p + (if up { dt } else { -dt }) / LIFT_TIME).clamp(0.0, top);
            } else {
                // Arrêté : le plateau se recale sur l'étage s'il en est tout près.
                let r = p.round();
                if (*p - r).abs() < 0.05 {
                    np = r;
                }
            }
            if np != *p && (*p - p.round()).abs() <= 0.001 && hold_lift.get(k).copied().unwrap_or(false) {
                held = true;
            } else {
                *p = np;
            }
        }
        let before = self.turn_ang.clone();
        for (k, a) in self.turn_ang.iter_mut().enumerate() {
            if halt {
                break;
            }
            let rot = self.cmd_turn.get(k).map(|c| c.1).unwrap_or(false);
            let na = (*a + (if rot { dt } else { -dt }) / TURN_TIME).clamp(0.0, 1.0);
            if na != *a && (*a <= 0.001 || *a >= 0.999) && hold_turn.get(k).copied().unwrap_or(false) {
                held = true;
            } else {
                *a = na;
            }
        }
        self.held_for = if held { (self.held_for + dt).min(999.0) } else { 0.0 };
        // Une caisse posée sur un plateau en mouvement reste où elle est sur lui, sans être recentrée : elle monte avec
        // l'ascenseur (sa hauteur suit le plateau, plus bas) et tourne avec la table, autour du centre de la table.
        for b in self.boxes.iter_mut().filter(|b| b.state == BoxState::On) {
            for (k, q) in lay.turns.iter().enumerate() {
                let d = self.turn_ang.get(k).copied().unwrap_or(0.0) - before.get(k).copied().unwrap_or(0.0);
                let (a, l) = q.local(b.x, b.y);
                if d != 0.0 && (q.deck() - b.z).abs() < 0.5 && a.abs() < 0.5 && l.abs() < 0.5 {
                    let th = d * std::f32::consts::FRAC_PI_2;
                    let (rx, ry) = (b.x - q.x, b.y - q.y);
                    b.x = q.x + rx * th.cos() - ry * th.sin();
                    b.y = q.y + rx * th.sin() + ry * th.cos();
                    b.ang = wrap(b.ang + th);
                }
            }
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
            match self.sup_at(lay, b.x, b.y, b.z, 0.6, 0.05) {
                Some((si, o)) => {
                    let s = lay.supports[si];
                    let (deck, _, _) = self.deck_of(lay, si);
                    let speed = self.belt_speed(lay, si, motors);
                    // Posée sur un plateau à l'arrêt dont la bande ne tourne pas, et à cheval sur son bord : la bande
                    // voisine l'entraîne (elle la tire hors du plateau, ou finit de l'y pousser).
                    let mut pull = None;
                    if speed <= 0.001 && matches!(s.kind, SupKind::Lift { .. } | SupKind::Turn { .. }) && self.deck_of(lay, si).1 {
                        if let Some((sj, tx, ty)) = self.astride(lay, si, &b) {
                            pull = Some((self.belt_speed(lay, sj, motors), tx, ty));
                        }
                    }
                    let speed = pull.map(|p| p.0).unwrap_or(speed);
                    let mut nb = b;
                    nb.vx = 0.0;
                    nb.vy = 0.0;
                    nb.z = deck;
                    let speed = speed.clamp(0.0, 1.0);
                    if speed > 0.001 {
                        let mut step = BELT_SPEED * speed * dt;
                        let (d0x, d0y) = pull.map(|p| (p.1, p.2)).unwrap_or((o.tx, o.ty));
                        // Aiguillage pivoté sur cet appui : la caisse part en biais jusqu'au bras, puis droit sur le côté.
                        let divert = lay.divs.iter().enumerate().find_map(|(k, g)| {
                            if g.host == si && self.div_on.get(k).copied().unwrap_or(false) && (o.a - g.at).abs() < 0.5 {
                                Some((g.side as f32, o.a - g.at))
                            } else {
                                None
                            }
                        });
                        let (dx, dy) = match divert {
                            Some((sd, rel)) => {
                                let (ta, tl) = if rel < 0.0 { (std::f32::consts::FRAC_1_SQRT_2, sd * std::f32::consts::FRAC_1_SQRT_2) } else { (0.0, sd) };
                                (ta * d0x - tl * d0y, ta * d0y + tl * d0x)
                            }
                            None => (d0x, d0y),
                        };
                        let half = b.half(dx, dy);
                        // Butée levée devant : l'avant de la caisse s'arrête contre elle.
                        for (k, g) in lay.stops.iter().enumerate() {
                            if !stops.get(k).copied().unwrap_or(false) {
                                continue;
                            }
                            let gs = &lay.supports[g.host].p;
                            if (gs.deck() - deck).abs() > 0.1 {
                                continue;
                            }
                            let (gx, gy) = gs.at(g.at, 0.0);
                            let (rx, ry) = (gx - b.x, gy - b.y);
                            let left = rx * dx + ry * dy - half;
                            if (-rx * dy + ry * dx).abs() < 0.4 && left > -0.005 && left < step {
                                step = left.max(0.0);
                            }
                        }
                        // Une caisse juste devant (à la même hauteur) bloque le passage.
                        let mut blocked = self.boxes.iter().enumerate().any(|(j, ob)| {
                            if j == i || ob.state != BoxState::On || (ob.z - deck).abs() > 0.5 {
                                return false;
                            }
                            let (rx, ry) = (ob.x - b.x, ob.y - b.y);
                            let ra = rx * dx + ry * dy;
                            let rl = -rx * dy + ry * dx;
                            ra > 0.0 && ra < half + ob.half(dx, dy) + QUEUE_GAP && rl.abs() < b.half(-dy, dx) + ob.half(-dy, dx)
                        });
                        // Passage sur l'appui suivant : même hauteur, machine arrêtée en fin de course, palette qui accepte.
                        let (fx, fy) = (b.x + dx * (step + half), b.y + dy * (step + half));
                        let tb = self.deck_of(lay, si).2;
                        if s.locate(fx, fy, tb).is_none() {
                            match self.ahead(lay, si, fx, fy, deck) {
                                Ahead::Sup { deck: h, ready } => blocked |= !ready || (h - deck).abs() > 0.05,
                                Ahead::Pal(k) => {
                                    let p = self.pals[k];
                                    blocked |= p.n >= PAL_CAP || p.evac > 0.0 || deck > DECK0 + 0.05;
                                }
                                Ahead::Nothing => {}
                            }
                        }
                        if !blocked && step > 0.0 {
                            // Dans une courbe la caisse tourne avec la bande ; ailleurs les guides la remettent d'équerre
                            let mut dir = d0y.atan2(d0x);
                            if let SupKind::Curve { r, w, .. } = s.kind {
                                nb.ang += w * step / r;
                                dir += w * step / r;
                            }
                            if divert.is_none() {
                                let q = std::f32::consts::FRAC_PI_2;
                                let off = wrap(nb.ang - dir);
                                let miss = off - (off / q).round() * q;
                                nb.ang -= miss.clamp(-2.0 * step, 2.0 * step);
                            }
                            nb.ang = wrap(nb.ang);
                            if let SupKind::Curve { r, sweep, cx, cy, a0, w, .. } = s.kind {
                                // Sur la courbe : avance le long de l'arc, se recentre sur la ligne médiane
                                let th = o.a / r + step / r;
                                let d = r + o.l - o.l.clamp(-step, step);
                                if th <= sweep.abs() {
                                    let ang = a0 + w * th;
                                    nb.x = cx + d * ang.cos();
                                    nb.y = cy + d * ang.sin();
                                } else {
                                    // Au-delà de la fin : tout droit dans la direction de sortie
                                    let ang = a0 + w * sweep.abs();
                                    let over = (th - sweep.abs()) * r;
                                    let (tx, ty) = (-ang.sin() * w, ang.cos() * w);
                                    nb.x = cx + d * ang.cos() + tx * over;
                                    nb.y = cy + d * ang.sin() + ty * over;
                                }
                            } else {
                                // Les guides ramènent la caisse vers l'axe de la bande, sauf si une autre caisse est à côté
                                // d'elle de ce côté-là (une caisse qui entre de côté sur une table déjà occupée, par exemple).
                                let mut lat = if divert.is_some() || pull.is_some() { 0.0 } else { -o.l.clamp(-step, step) };
                                if lat != 0.0 {
                                    let (hb, wb) = (b.half(dx, dy), b.half(-dy, dx));
                                    let beside = self.boxes.iter().enumerate().any(|(j, ob)| {
                                        if j == i || ob.state != BoxState::On || (ob.z - deck).abs() > 0.5 {
                                            return false;
                                        }
                                        let (rx, ry) = (ob.x - b.x, ob.y - b.y);
                                        let (ra, rl) = (rx * dx + ry * dy, -rx * dy + ry * dx);
                                        ra.abs() < hb + ob.half(dx, dy) && rl * lat > 0.0 && rl.abs() < wb + ob.half(-dy, dx) + 0.02
                                    });
                                    if beside {
                                        lat = 0.0;
                                    }
                                }
                                nb.x += dx * step - dy * lat;
                                nb.y += dy * step + dx * lat;
                            }
                            nb.vx = dx * BELT_SPEED * speed;
                            nb.vy = dy * BELT_SPEED * speed;
                        }
                    }
                    self.boxes[i] = nb;
                }
                None => {
                    // Plus d'appui sous la caisse : bac, palette ou sol.
                    let bin = lay.bins.iter().position(|p| {
                        let (a, l) = p.local(b.x, b.y);
                        a.abs() <= 0.5 && l.abs() <= 0.5
                    });
                    let pal = lay.pals.iter().position(|p| {
                        let (a, l) = p.local(b.x, b.y);
                        a.abs() <= 0.5 && l.abs() <= 0.5
                    });
                    if let Some(idx) = bin {
                        let m = if b.mat == Mat::Metal { 1 } else { 0 };
                        self.bins[idx][m] = self.bins[idx][m].saturating_add(1);
                        let sz = (b.size as usize).min(2);
                        self.bin_sizes[idx][sz] = self.bin_sizes[idx][sz].saturating_add(1);
                        let c = (b.col as usize).min(3);
                        self.bin_cols[idx][c] = self.bin_cols[idx][c].saturating_add(1);
                        self.boxes[i].state = BoxState::ToBin(idx);
                        self.boxes[i].t = 0.0;
                    } else if let Some(idx) = pal.filter(|k| self.pals[*k].n < PAL_CAP && self.pals[*k].evac <= 0.0) {
                        // Posée sur la palette : 2 × 2 places
                        let k = self.pals[idx].n as usize;
                        self.pals[idx].n += 1;
                        let o = [(-0.22, -0.22), (0.22, -0.22), (-0.22, 0.22), (0.22, 0.22)][k.min(3)];
                        let q = lay.pals[idx].at(o.0, o.1);
                        let bb = &mut self.boxes[i];
                        bb.state = BoxState::Stacked(idx);
                        bb.x = q.0;
                        bb.y = q.1;
                        bb.z = 0.25;
                        bb.t = 0.0;
                    } else {
                        self.lost = self.lost.saturating_add(1);
                        self.boxes[i].state = BoxState::Lost;
                        self.boxes[i].t = 0.0;
                    }
                }
            }
        }
        // Les vérins poussent les caisses devant eux.
        for (k, c) in lay.pushers.iter().enumerate() {
            let mut p = self.rods[k] * ROD_STROKE;
            if p <= 0.02 {
                continue;
            }
            let (dx, dy) = c.u();
            let front = c.at(0.5, 0.0);
            let h = c.deck();
            // Vue du vérin : le long de la tige, en travers, demi-longueur, demi-largeur
            let geo = |b: &Crate| {
                let (rx, ry) = (b.x - front.0, b.y - front.1);
                (rx * dx + ry * dy, -rx * dy + ry * dx, b.half(dx, dy), b.half(-dy, dx))
            };
            // Un vérin ne touche que les caisses à sa hauteur.
            let level = |b: &Crate| b.state == BoxState::On && (b.z - h).abs() <= 0.5;
            // Une caisse poussée ne passe pas à travers une autre : `room` est la place libre devant chacune.
            let mut room = [f32::MAX; MAX_BOXES];
            let mut lim = p;
            for (i, b) in self.boxes.iter().enumerate().take(MAX_BOXES) {
                let (a, l, ha, hl) = geo(b);
                if !level(b) || l.abs() >= 0.33 + hl || a <= -0.1 || a >= p + 0.03 + ha {
                    continue;
                }
                for (j, o) in self.boxes.iter().enumerate() {
                    let (oa, ol, oha, ohl) = geo(o);
                    // Devant elle, sur son passage, et pas déjà mêlée à elle
                    if j != i && level(o) && (ol - l).abs() < hl + ohl - 0.02 && oa - oha >= a + ha - 0.02 {
                        room[i] = room[i].min((oa - oha - a - ha).max(0.0));
                    }
                }
                if room[i] < p + 0.03 + ha - a {
                    lim = lim.min(a + room[i] - ha - 0.03);
                }
            }
            // La tige s'arrête contre l'obstacle (le capteur « sorti » ne vient pas) et repart quand la place se libère.
            let was = rods_was.get(k).copied().unwrap_or(0.0) * ROD_STROKE;
            if lim < p && p > was {
                p = lim.max(was);
                self.rods[k] = p / ROD_STROKE;
            }
            for (i, b) in self.boxes.iter_mut().enumerate() {
                let (a, l, ha, hl) = geo(b);
                let reach = p + 0.03 + ha;
                if level(b) && l.abs() < 0.33 + hl && a > -0.1 && a < reach {
                    let m = (reach - a).min(room.get(i).copied().unwrap_or(f32::MAX));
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
                    let (tx, ty) = (lay.bins[idx].x, lay.bins[idx].y);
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
            let (fx, fy) = def.p.at(1.0, 0.0);
            let h = def.p.deck();
            let (ok, ang) = match self.sup_at(lay, fx, fy, h, 0.06, 1e-4) {
                Some((si, o)) => (self.deck_of(lay, si).1, o.ty.atan2(o.tx)),
                None => (false, 0.0),
            };
            // Place libre : la plus grande caisse que cette arrivée peut donner ne doit en toucher aucune autre
            // (jour de file compris). Une ligne voisine ne gêne pas.
            let (ml, mw) = match def.size {
                0..=2 => (BOX_DIMS[def.size as usize][0], BOX_DIMS[def.size as usize][1]),
                3 => (BOX_DIMS[2][0], BOX_DIMS[2][1]),
                _ => (def.dims[0][1] as f32 / 100.0, def.dims[1][1] as f32 / 100.0),
            };
            let (ux, uy) = def.p.u();
            let free = !self.boxes.iter().any(|b| {
                let (a, l) = def.p.local(b.x, b.y);
                b.state == BoxState::On
                    && (b.z - h).abs() < 0.5
                    && (a - 1.0).abs() < ml / 2.0 + b.half(ux, uy) + QUEUE_GAP
                    && l.abs() < mw / 2.0 + b.half(-uy, ux) + 0.02
            });
            let manual = self.drop_req[k] && !halt;
            let allowed = !halt && (!def.named || self.src_on.get(k).copied().unwrap_or(false)) && (def.max == 0 || self.src_count[k] < def.max);
            // La minuterie court depuis la caisse précédente : la cadence réglée est la cadence réelle.
            // Si la place est prise à l'échéance, la caisse arrive dès qu'elle se libère.
            if allowed && self.src_timers[k] < self.src_next[k] {
                self.src_timers[k] += dt;
            }
            if ok && free && self.boxes.len() < MAX_BOXES && (manual || (allowed && self.src_timers[k] >= self.src_next[k])) {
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
                let size = if def.size == 3 {
                    self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    ((self.rng >> 20) % 3) as u8
                } else {
                    def.size
                };
                // Dimensions : une des trois tailles, ou sur mesure (chaque cote au hasard entre deux limites, au cm près)
                let dims = if size <= 2 {
                    BOX_DIMS[size as usize]
                } else {
                    let mut d = [0.0f32; 3];
                    for (j, v) in d.iter_mut().enumerate() {
                        let (lo, hi) = (def.dims[j][0] as u32, def.dims[j][1] as u32);
                        let mut cm = lo;
                        if hi > lo {
                            self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                            cm += (self.rng >> 12) % (hi - lo + 1);
                        }
                        *v = cm as f32 / 100.0;
                    }
                    d
                };
                let size = (dims[2] > CELL_H[1]) as u8 + (dims[2] > CELL_H[2]) as u8;
                self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let code = 1 + ((self.rng >> 18) % 3) as u8;
                let col = if def.colors {
                    self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    1 + ((self.rng >> 17) % 3) as u8
                } else {
                    0
                };
                self.boxes.push(Crate { x: fx, y: fy, z: h, mat, size, len: dims[0], wid: dims[1], hgt: dims[2], ang, state: BoxState::On, t: 0.0, code, col, vx: 0.0, vy: 0.0 });
            }
        }
    }
}
