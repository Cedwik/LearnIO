//! Cœur de LearnIO : automate simulé et simulation de la scène.
//!
//! Ce fichier expose le cœur à l'interface web (WebAssembly). Les échanges se
//! font par des tampons de taille fixe : l'interface n'écrit jamais ailleurs
//! que dans le tampon d'entrée, et toute donnée reçue est vérifiée ici.

pub mod plc;
pub mod scene;
pub mod world;

use plc::MAX_SRC;
use world::World;

struct Host {
    world: World,
    input: Vec<u8>,
    out: String,
    hist: Vec<u32>,
}

static mut HOST: Option<Host> = None;

fn host() -> &'static mut Host {
    // Le WebAssembly du navigateur n'a qu'un seul fil d'exécution.
    unsafe {
        let p = std::ptr::addr_of_mut!(HOST);
        (*p).get_or_insert_with(|| Host { world: World::new(), input: vec![0u8; MAX_SRC], out: String::new(), hist: Vec::new() })
    }
}

/// Adresse du tampon où l'interface écrit le texte du programme.
#[no_mangle]
pub extern "C" fn in_ptr() -> *mut u8 {
    host().input.as_mut_ptr()
}

/// Taille du tampon d'entrée.
#[no_mangle]
pub extern "C" fn in_cap() -> usize {
    MAX_SRC
}

fn input_text(len: usize) -> Result<String, String> {
    let h = host();
    if len > MAX_SRC {
        return Err(format!("Texte trop long (maximum {} caractères).", MAX_SRC));
    }
    match std::str::from_utf8(&h.input[..len]) {
        Ok(s) => Ok(s.to_string()),
        Err(_) => Err("Texte illisible.".to_string()),
    }
}

/// Charge la scène écrite dans le tampon d'entrée. Renvoie 0 si tout va bien.
/// Le programme doit être rechargé ensuite.
#[no_mangle]
pub extern "C" fn load_scene(len: usize) -> i32 {
    let res = input_text(len).and_then(|s| host().world.load_scene(&s));
    let h = host();
    match res {
        Ok(m) => {
            h.out = m;
            0
        }
        Err(e) => {
            h.out = e;
            1
        }
    }
}

/// Charge le programme écrit dans le tampon d'entrée. Renvoie 0 si tout va bien.
/// Le message (succès ou erreur) se lit avec `out_ptr` / `out_len`.
#[no_mangle]
pub extern "C" fn load(len: usize) -> i32 {
    let res = input_text(len).and_then(|s| host().world.load(&s));
    let h = host();
    match res {
        Ok(m) => {
            h.out = m;
            0
        }
        Err(e) => {
            h.out = e;
            1
        }
    }
}

#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    host().out.as_ptr()
}

#[no_mangle]
pub extern "C" fn out_len() -> usize {
    host().out.len()
}

#[no_mangle]
pub extern "C" fn set_run(on: i32) {
    host().world.set_run(on != 0);
}

#[no_mangle]
pub extern "C" fn reset() {
    host().world.reset();
}

#[no_mangle]
pub extern "C" fn set_button(i: i32, on: i32) {
    if i >= 0 {
        host().world.set_button(i as usize, on != 0);
    }
}

#[no_mangle]
pub extern "C" fn set_force(i: i32, mode: i32) {
    if i >= 0 && (0..=2).contains(&mode) {
        host().world.set_force(i as usize, mode as u8);
    }
}

#[no_mangle]
pub extern "C" fn step(dt_ms: f32) {
    host().world.step(dt_ms);
}

#[no_mangle]
pub extern "C" fn state_ptr() -> *const f32 {
    host().world.state.as_ptr()
}

#[no_mangle]
pub extern "C" fn state_len() -> usize {
    world::STATE_LEN
}

/// Écrit dans le tampon de sortie le message d'erreur de l'automate (vide s'il n'y en a pas).
#[no_mangle]
pub extern "C" fn error_dump() -> usize {
    let h = host();
    h.out = h.world.error.clone().unwrap_or_default();
    h.out.len()
}

/// Écrit dans le tampon de sortie la table des variables internes.
#[no_mangle]
pub extern "C" fn vars_dump() -> usize {
    let h = host();
    h.out = h.world.vars_dump();
    h.out.len()
}

/// Écrit dans le tampon de sortie la liste des entrées/sorties de la scène.
#[no_mangle]
pub extern "C" fn io_dump() -> usize {
    let h = host();
    h.out = h.world.io_dump();
    h.out.len()
}

/// Écrit dans le tampon de sortie le programme en schéma à contacts (JSON), avec l'état courant.
#[no_mangle]
pub extern "C" fn ladder_dump() -> usize {
    let h = host();
    h.out = h.world.ladder_json();
    h.out.len()
}

/// Crée (1 : bloquée à 0, 2 : bloquée à 1) ou retire (0) une panne cachée sur une entrée/sortie.
#[no_mangle]
pub extern "C" fn set_fault(i: i32, kind: i32) {
    if i >= 0 && (0..=2).contains(&kind) {
        host().world.set_fault(i as usize, kind as u8);
    }
}

#[no_mangle]
pub extern "C" fn clear_faults() {
    host().world.clear_faults();
}

/// Prépare les `n` derniers cycles de l'historique (deux mots de 32 bits par cycle, bits faibles d'abord).
/// Renvoie le nombre de cycles disponibles ; les données se lisent à `hist_ptr`.
#[no_mangle]
pub extern "C" fn hist_dump(n: usize) -> usize {
    let h = host();
    let n = n.min(world::HIST_LEN);
    h.hist.clear();
    for m in h.world.history(n) {
        h.hist.push(*m as u32);
        h.hist.push((*m >> 32) as u32);
    }
    h.hist.len() / 2
}

#[no_mangle]
pub extern "C" fn hist_ptr() -> *const u32 {
    host().hist.as_ptr()
}
