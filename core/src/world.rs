//! L'ensemble : l'automate simulé branché sur la scène.

use crate::plc::{compile, Kind, Program, Slot};
use crate::scene::{BoxState, Scene, MAX_BOXES};

/// Entrées et sorties de la scène : (nom, est une entrée).
pub const IO: [(&str, bool); 9] = [
    ("S1", true),
    ("S2", true),
    ("V1_RENTRE", true),
    ("V1_SORTI", true),
    ("BP_MARCHE", true),
    ("BP_ARRET", true),
    ("M1", false),
    ("V1", false),
    ("H1", false),
];
pub const N_IO: usize = IO.len();
/// Durée d'un cycle de l'automate, en millisecondes.
pub const CYCLE_MS: i32 = 10;
pub const STATE_LEN: usize = 32 + MAX_BOXES * 4;

pub struct World {
    prog: Option<Program>,
    mem: Vec<Slot>,
    pub scene: Scene,
    pub run: bool,
    pub error: Option<String>,
    /// 0 : pas de forçage, 1 : forcé à 0, 2 : forcé à 1.
    forces: [u8; N_IO],
    buttons: [bool; 2],
    scans: u32,
    acc_ms: f32,
    pub state: [f32; STATE_LEN],
}

impl World {
    pub fn new() -> World {
        World {
            prog: None,
            mem: vec![Slot::default(); N_IO],
            scene: Scene::new(),
            run: false,
            error: None,
            forces: [0; N_IO],
            buttons: [false; 2],
            scans: 0,
            acc_ms: 0.0,
            state: [0.0; STATE_LEN],
        }
    }

    /// Charge un programme. La mémoire de l'automate est remise à zéro.
    pub fn load(&mut self, src: &str) -> Result<String, String> {
        let p = compile(src, &IO)?;
        let msg = format!(
            "Programme chargé : {} instruction{}, {} variable{} interne{}.",
            p.n_stmts,
            if p.n_stmts > 1 { "s" } else { "" },
            p.vars.len() - N_IO,
            if p.vars.len() - N_IO > 1 { "s" } else { "" },
            if p.vars.len() - N_IO > 1 { "s" } else { "" },
        );
        self.mem = vec![Slot::default(); p.vars.len()];
        self.prog = Some(p);
        self.error = None;
        Ok(msg)
    }

    pub fn set_run(&mut self, on: bool) {
        if on && self.prog.is_none() {
            self.error = Some("Aucun programme chargé.".to_string());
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
        self.scene = Scene::new();
        self.forces = [0; N_IO];
        self.buttons = [false; 2];
        self.error = None;
        self.scans = 0;
        self.acc_ms = 0.0;
    }

    pub fn set_button(&mut self, i: usize, on: bool) {
        if i < self.buttons.len() {
            self.buttons[i] = on;
        }
    }

    pub fn set_force(&mut self, i: usize, mode: u8) {
        if i < N_IO && mode <= 2 {
            self.forces[i] = mode;
        }
    }

    pub fn io(&self, i: usize) -> bool {
        self.mem[i].b
    }

    fn apply_forces(&mut self, inputs: bool) {
        for i in 0..N_IO {
            if IO[i].1 == inputs && self.forces[i] != 0 {
                self.mem[i].b = self.forces[i] == 2;
            }
        }
    }

    fn tick(&mut self) {
        // 1. Lecture des entrées
        let s = self.scene.sensors();
        let ins = [s.s1, s.s2, s.rentre, s.sorti, self.buttons[0], self.buttons[1]];
        for (i, v) in ins.iter().enumerate() {
            self.mem[i].b = *v;
        }
        self.apply_forces(true);
        // 2. Exécution du programme
        if self.run {
            let res = match &self.prog {
                Some(p) => p.scan(&mut self.mem, CYCLE_MS),
                None => Err("Aucun programme chargé.".to_string()),
            };
            self.scans = self.scans.wrapping_add(1);
            if let Err(e) = res {
                self.run = false;
                self.error = Some(format!("Arrêt de l'automate. {}", e));
            }
        }
        // 3. Écriture des sorties : à l'arrêt, tout retombe à 0.
        if !self.run {
            for i in 0..N_IO {
                if !IO[i].1 {
                    self.mem[i].b = false;
                }
            }
        }
        self.apply_forces(false);
        // 4. La scène réagit
        self.scene.step(CYCLE_MS as f32 / 1000.0, self.mem[6].b, self.mem[7].b);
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
        st[0] = self.run as u8 as f32;
        st[1] = self.error.is_some() as u8 as f32;
        st[2] = (self.scans % 1_000_000) as f32;
        st[3] = self.scene.sorted.min(999_999) as f32;
        st[4] = self.scene.lost.min(999_999) as f32;
        st[5] = self.scene.rod;
        st[6] = self.scene.belt_phase;
        st[7] = self.scene.boxes.len().min(MAX_BOXES) as f32;
        for i in 0..N_IO {
            st[8 + i] = self.mem[i].b as u8 as f32;
            st[18 + i] = self.forces[i] as f32;
        }
        for (k, b) in self.scene.boxes.iter().take(MAX_BOXES).enumerate() {
            let o = 32 + k * 4;
            st[o] = b.x;
            st[o + 1] = b.y;
            st[o + 2] = b.z;
            st[o + 3] = if b.state == BoxState::OnBelt { 1.0 } else { (1.5 - b.t).clamp(0.0, 0.4) / 0.4 };
        }
    }

    /// Variables internes du programme : « NOM<TAB>TYPE<TAB>VALEUR » par ligne.
    pub fn vars_dump(&self) -> String {
        let mut out = String::new();
        if let Some(p) = &self.prog {
            for (i, v) in p.vars.iter().enumerate().skip(N_IO) {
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

    pub fn io_dump() -> String {
        IO.iter().map(|(n, i)| format!("{}\t{}\n", n, if *i { "I" } else { "Q" })).collect()
    }
}
