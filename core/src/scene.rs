//! Simulation de la scène « convoyeur et poussoir ».
//!
//! Repère : x le long du convoyeur (de 1 à 9), y en travers, z vers le haut.

pub const BELT_SPEED: f32 = 1.2; // unités par seconde
pub const ROD_TIME: f32 = 0.5; // secondes pour une course complète du vérin
pub const S1_X: f32 = 2.5;
pub const S2_X: f32 = 6.5;
pub const PUSH_X: f32 = 6.0;
pub const BELT_Y: f32 = 3.75;
pub const MAX_BOXES: usize = 8;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum BoxState {
    OnBelt,
    ToBin,
    OffEnd,
}

#[derive(Clone, Copy, Debug)]
pub struct Crate {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub state: BoxState,
    pub t: f32,
}

#[derive(Debug)]
pub struct Scene {
    pub boxes: Vec<Crate>,
    /// Sortie de la tige du vérin, de 0 (rentrée) à 1 (sortie).
    pub rod: f32,
    pub belt_phase: f32,
    pub sorted: u32,
    pub lost: u32,
    spawn_timer: f32,
}

#[derive(Clone, Copy, Default, Debug)]
pub struct Sensors {
    pub s1: bool,
    pub s2: bool,
    pub rentre: bool,
    pub sorti: bool,
}

impl Scene {
    pub fn new() -> Scene {
        Scene { boxes: Vec::new(), rod: 0.0, belt_phase: 0.0, sorted: 0, lost: 0, spawn_timer: 1.0 }
    }

    pub fn sensors(&self) -> Sensors {
        let on = |x: f32| self.boxes.iter().any(|b| b.state == BoxState::OnBelt && (b.x - x).abs() < 0.5);
        Sensors { s1: on(S1_X), s2: on(S2_X), rentre: self.rod <= 0.02, sorti: self.rod >= 0.98 }
    }

    /// Avance la scène de `dt` secondes. `m1` : moteur du convoyeur, `v1` : vérin.
    pub fn step(&mut self, dt: f32, m1: bool, v1: bool) {
        // Vérin
        let dir = if v1 { 1.0 } else { -1.0 };
        self.rod = (self.rod + dir * dt / ROD_TIME).clamp(0.0, 1.0);
        let plate_y = 2.95 + self.rod * 1.75;

        // Convoyeur
        if m1 {
            self.belt_phase = (self.belt_phase + BELT_SPEED * dt) % 8.0;
        }
        for b in self.boxes.iter_mut() {
            match b.state {
                BoxState::OnBelt => {
                    if m1 {
                        let mut nx = b.x + BELT_SPEED * dt;
                        // Une tige sortie barre le passage.
                        let stop = PUSH_X - 0.8;
                        if self.rod > 0.05 && b.x <= stop && nx > stop {
                            nx = stop;
                        }
                        b.x = nx;
                    }
                    if (b.x - PUSH_X).abs() < 0.8 && plate_y + 0.45 > b.y {
                        b.y = plate_y + 0.45;
                    }
                    if b.y > 4.55 {
                        b.state = BoxState::ToBin;
                        b.t = 0.0;
                        self.sorted = self.sorted.saturating_add(1);
                    } else if b.x > 9.5 {
                        b.state = BoxState::OffEnd;
                        b.t = 0.0;
                        self.lost = self.lost.saturating_add(1);
                    }
                }
                BoxState::ToBin => {
                    b.t += dt;
                    b.y = (b.y + 1.5 * dt).min(5.4);
                    b.z = (1.0 - 4.0 * b.t * b.t).max(0.15);
                }
                BoxState::OffEnd => {
                    b.t += dt;
                    b.x += 0.8 * dt;
                    b.z = (1.0 - 4.0 * b.t * b.t).max(0.0);
                }
            }
        }
        self.boxes.retain(|b| b.state == BoxState::OnBelt || b.t < 1.5);

        // Arrivée des caisses : une nouvelle dès que l'entrée est libre.
        let on_belt = self.boxes.iter().filter(|b| b.state == BoxState::OnBelt).count();
        let entry_free = !self.boxes.iter().any(|b| b.state == BoxState::OnBelt && b.x < 3.3);
        if entry_free && on_belt < 4 && self.boxes.len() < MAX_BOXES {
            self.spawn_timer += dt;
            if self.spawn_timer >= 1.0 {
                self.spawn_timer = 0.0;
                self.boxes.push(Crate { x: 1.6, y: BELT_Y, z: 1.0, state: BoxState::OnBelt, t: 0.0 });
            }
        } else {
            self.spawn_timer = 0.0;
        }
    }
}
