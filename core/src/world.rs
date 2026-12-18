//! L'ensemble : l'automate simulé branché sur la scène.

use crate::plc::{compile, Kind, Program, Slot};
use crate::scene::{BoxState, Layout, Mat, Sim, MAX_BINS, MAX_BOXES, MAX_IO, MAX_PUSH};

/// Durée d'un cycle de l'automate, en millisecondes.
pub const CYCLE_MS: i32 = 10;

// Disposition du tableau d'état lu par l'interface.
pub const ST_IO: usize = 16;
pub const ST_FORCE: usize = ST_IO + MAX_IO;
pub const ST_RODS: usize = ST_FORCE + MAX_IO;
pub const ST_BINS: usize = ST_RODS + MAX_PUSH;
pub const ST_BOXES: usize = ST_BINS + MAX_BINS * 2;
pub const BOX_FIELDS: usize = 5;
pub const STATE_LEN: usize = ST_BOXES + MAX_BOXES * BOX_FIELDS;

const DEFAULT_SCENE: &str = include_str!("../../docs/modeles/tri.scene.txt");

/// Nombre de cycles gardés en mémoire pour le chronogramme (30 secondes).
pub const HIST_LEN: usize = 3000;

pub struct World {
    pub lay: Layout,
    pub sim: Sim,
    prog: Option<Program>,
    mem: Vec<Slot>,
    pub run: bool,
    pub error: Option<String>,
    /// Par entrée/sortie. 0 : pas de forçage, 1 : forcé à 0, 2 : forcé à 1.
    forces: Vec<u8>,
    buttons: Vec<bool>,
    scans: u32,
    acc_ms: f32,
    pub state: [f32; STATE_LEN],
    // Tampons réutilisés à chaque cycle
    motors: Vec<bool>,
    push: Vec<bool>,
    stops: Vec<bool>,
    /// Pannes simulées, par entrée/sortie. 0 : aucune, 1 : bloquée à 0, 2 : bloquée à 1.
    /// Pour une sortie, c'est l'actionneur qui est en panne : la sortie de l'automate reste visible telle quelle.
    faults: Vec<u8>,
    /// Historique des entrées/sorties : un masque de bits par cycle.
    hist: std::collections::VecDeque<u64>,
}

impl World {
    pub fn new() -> World {
        let lay = Layout::parse(DEFAULT_SCENE).expect("la scène par défaut est valide");
        World::with_layout(lay)
    }

    fn with_layout(lay: Layout) -> World {
        let sim = Sim::new(&lay);
        let n = lay.io.len();
        World {
            mem: vec![Slot::default(); n],
            forces: vec![0; n],
            buttons: vec![false; lay.n_btn],
            motors: vec![false; lay.n_runs],
            push: vec![false; lay.n_pushers()],
            stops: vec![false; lay.n_stops()],
            faults: vec![0; n],
            hist: std::collections::VecDeque::with_capacity(HIST_LEN),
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
        let run = self.run;
        *self = World::with_layout(lay);
        self.run = false;
        let _ = run;
        self.write_state();
        Ok(msg)
    }

    /// Charge un programme. La mémoire de l'automate est remise à zéro.
    pub fn load(&mut self, src: &str) -> Result<String, String> {
        let io: Vec<(String, bool)> = self.lay.io.iter().map(|d| (d.name.clone(), d.input)).collect();
        let p = compile(src, &io)?;
        let nv = p.vars.len() - io.len();
        let s = |n: usize| if n > 1 { "s" } else { "" };
        let msg = format!(
            "Programme chargé : {} instruction{}, {} variable{} interne{}.",
            p.n_stmts,
            s(p.n_stmts),
            nv,
            s(nv),
            s(nv)
        );
        self.mem = vec![Slot::default(); p.vars.len()];
        self.prog = Some(p);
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

    /// Remise à zéro : mémoire de l'automate, forçages et scène.
    pub fn reset(&mut self) {
        for m in self.mem.iter_mut() {
            *m = Slot::default();
        }
        self.sim = Sim::new(&self.lay);
        for f in self.forces.iter_mut() {
            *f = 0;
        }
        for b in self.buttons.iter_mut() {
            *b = false;
        }
        self.error = None;
        self.scans = 0;
        self.acc_ms = 0.0;
        self.hist.clear();
        self.write_state();
    }

    pub fn set_button(&mut self, i: usize, on: bool) {
        if let Some(b) = self.buttons.get_mut(i) {
            *b = on;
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

    /// Le programme en schéma à contacts (JSON), avec l'état courant.
    pub fn ladder_json(&self) -> String {
        match &self.prog {
            Some(p) => p.ladder_json(&self.mem),
            None => "[]".to_string(),
        }
    }

    pub fn set_force(&mut self, i: usize, mode: u8) {
        if mode <= 2 {
            if let Some(f) = self.forces.get_mut(i) {
                *f = mode;
            }
        }
    }

    /// Valeur d'une entrée/sortie par son nom (pour les tests).
    pub fn io(&self, name: &str) -> bool {
        match self.lay.io.iter().position(|d| d.name == name) {
            Some(i) => self.mem[i].b,
            None => false,
        }
    }

    pub fn io_index(&self, name: &str) -> Option<usize> {
        self.lay.io.iter().position(|d| d.name == name)
    }

    fn apply_forces(&mut self, inputs: bool) {
        for i in 0..self.lay.io.len() {
            if self.lay.io[i].input == inputs && self.forces[i] != 0 {
                self.mem[i].b = self.forces[i] == 2;
            }
        }
    }

    fn tick(&mut self) {
        let n_io = self.lay.io.len();
        // 1. Lecture des entrées
        let (mut ks, mut kp, mut kb) = (0usize, 0usize, 0usize);
        for i in 0..self.lay.n_inputs {
            let v = match self.lay.io[i].kind {
                "sens" => {
                    ks += 1;
                    self.sim.sensor(&self.lay, ks - 1)
                }
                "rentre" => self.sim.rods[kp] <= 0.02,
                "sorti" => {
                    kp += 1;
                    self.sim.rods[kp - 1] >= 0.98
                }
                _ => {
                    kb += 1;
                    self.buttons.get(kb - 1).copied().unwrap_or(false)
                }
            };
            // Panne d'un capteur ou d'un bouton : l'automate ne reçoit plus la bonne valeur.
            self.mem[i].b = match self.faults[i] {
                1 => false,
                2 => true,
                _ => v,
            };
        }
        self.apply_forces(true);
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
            }
        }
        self.apply_forces(false);
        // 4. La scène réagit
        let (mut km, mut kv, mut kt) = (0usize, 0usize, 0usize);
        let mut mask = 0u64;
        for i in 0..n_io {
            if self.mem[i].b {
                mask |= 1u64 << i;
            }
        }
        if self.hist.len() >= HIST_LEN {
            self.hist.pop_front();
        }
        self.hist.push_back(mask);
        for i in self.lay.n_inputs..n_io {
            // Panne d'un actionneur : la sortie est bien commandée, mais rien ne se passe (ou il reste collé).
            let v = match self.faults[i] {
                1 => false,
                2 => true,
                _ => self.mem[i].b,
            };
            match self.lay.io[i].kind {
                "motor" => {
                    self.motors[km] = v;
                    km += 1;
                }
                "push" => {
                    self.push[kv] = v;
                    kv += 1;
                }
                "stop" => {
                    self.stops[kt] = v;
                    kt += 1;
                }
                _ => {}
            }
        }
        self.sim.step(&self.lay, CYCLE_MS as f32 / 1000.0, &self.motors, &self.push, &self.stops);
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
            st[ST_IO + i] = self.mem[i].b as u8 as f32;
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
            st[o + 4] = if b.mat == Mat::Metal { 1.0 } else { 0.0 };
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
                    Kind::MemInt => ("INT", m.i.to_string()),
                    Kind::Ton => ("TON", format!("Q={} ET={} ms", m.b as u8, m.i)),
                    Kind::Rtrig => ("R_TRIG", format!("Q={}", m.b as u8)),
                    _ => ("", String::new()),
                };
                out.push_str(&format!("{}\t{}\t{}\n", v.name, ty, val));
            }
        }
        out
    }

    /// Entrées/sorties de la scène : « NOM<TAB>I|Q<TAB>GENRE<TAB>PIÈCE » par ligne.
    pub fn io_dump(&self) -> String {
        self.lay
            .io
            .iter()
            .map(|d| format!("{}\t{}\t{}\t{}\n", d.name, if d.input { "I" } else { "Q" }, d.kind, d.part))
            .collect()
    }
}

impl Default for World {
    fn default() -> Self {
        World::new()
    }
}
