//! Cœur de LearnIO : automate simulé et simulation de la scène.
//!
//! Ce fichier expose le cœur à l'interface web (WebAssembly). Les échanges se
//! font par des tampons de taille fixe : l'interface n'écrit jamais ailleurs
//! que dans le tampon d'entrée, et toute donnée reçue est vérifiée ici.

pub mod export;
pub mod hmi;
pub mod motion;
pub mod plc;
pub mod scenario;
pub mod scene;
pub mod tia;
pub mod world;

use plc::MAX_SRC;
use world::World;

/// Longueur maximale d'un nom de variable reçu de l'interface. Une donnée d'instance porte le nom de ses
/// instances : « LIGNE1.CONVOYEUR.COMPTE ».
pub const MAX_NAME: usize = 100;

struct Host {
    world: World,
    input: Vec<u8>,
    out: String,
    hist: Vec<u32>,
    hist_int: Vec<i16>,
    /// Fichiers de TIA Portal en cours de lecture (voir `tia`)
    tia: Vec<tia::File>,
    /// Scénarios : scène, texte du scénario, programme A (pour comparer)
    scen: [String; 3],
}

static mut HOST: Option<Host> = None;

fn host() -> &'static mut Host {
    // Le WebAssembly du navigateur n'a qu'un seul fil d'exécution.
    unsafe {
        let p = std::ptr::addr_of_mut!(HOST);
        (*p).get_or_insert_with(|| Host { world: World::new(), input: vec![0u8; MAX_SRC], out: String::new(), hist: Vec::new(), hist_int: Vec::new(), tia: Vec::new(), scen: [String::new(), String::new(), String::new()] })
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

/// Traduit au format 2 (placement libre) la scène écrite dans le tampon d'entrée, sans la charger.
/// Renvoie 0 et le texte au format 2, ou 1 et le message d'erreur.
#[no_mangle]
pub extern "C" fn scene_v2(len: usize) -> i32 {
    let res = input_text(len).and_then(|s| learnio_core_scene_v2(&s));
    let h = host();
    match res {
        Ok(t) => {
            h.out = t;
            0
        }
        Err(e) => {
            h.out = e;
            1
        }
    }
}

fn learnio_core_scene_v2(src: &str) -> Result<String, String> {
    scene::Layout::parse(src).map(|l| l.v2)
}

/// Ouverture d'un programme TIA Portal : oublie les fichiers déjà donnés.
#[no_mangle]
pub extern "C" fn tia_begin() {
    host().tia = Vec::new();
}
/// Nouveau fichier : son nom est dans le tampon d'entrée.
#[no_mangle]
pub extern "C" fn tia_name(len: usize) -> i32 {
    match input_text(len) {
        Ok(n) if host().tia.len() < tia::MAX_FILES => {
            host().tia.push(tia::File { name: n.chars().take(200).collect(), data: Vec::new() });
            0
        }
        _ => 1,
    }
}
/// Suite du contenu du dernier fichier : `len` octets du tampon d'entrée (les fichiers sont plus gros que lui).
#[no_mangle]
pub extern "C" fn tia_data(len: usize) -> i32 {
    let h = host();
    let all: usize = h.tia.iter().map(|f| f.data.len()).sum();
    if len > MAX_SRC || all + len > tia::MAX_ALL {
        return 1;
    }
    match h.tia.last_mut() {
        Some(f) => {
            f.data.extend_from_slice(&h.input[..len]);
            0
        }
        None => 1,
    }
}
/// Lit les fichiers donnés (ils sont gardés jusqu'au prochain `tia_begin`). `here` : 1 pour l'usine en cours, dont les
/// entrées et sorties de même nom sont reliées ; 0 pour une usine vide. Renvoie 0 et le résultat en JSON, ou 1 et la raison.
#[no_mangle]
pub extern "C" fn tia_open(here: i32) -> i32 {
    let h = host();
    let io = if here == 1 { h.world.io_names() } else { Vec::new() };
    let res = tia::import(&h.tia, &io);
    match res {
        Ok(j) => {
            h.out = j;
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

/// Règle le potentiomètre n° `k` du pupitre, de 0 à 27648.
#[no_mangle]
pub extern "C" fn set_analog(k: i32, value: i32) {
    if k >= 0 {
        host().world.set_analog(k as usize, value);
    }
}

/// Force (on = 1) ou libère (on = 0) une valeur numérique.
#[no_mangle]
pub extern "C" fn set_force_int(i: i32, on: i32, value: i32) {
    if i >= 0 {
        host().world.set_force_int(i as usize, on != 0, value);
    }
}

/// Table de forçage : écrit « NOM=VALEUR » (texte d'entrée) dans une variable interne.
/// `hold` = 1 : la valeur est maintenue à chaque cycle ; 0 : une seule fois. Message dans `out`.
#[no_mangle]
pub extern "C" fn var_write(len: usize, hold: i32) -> i32 {
    let res = input_text(len).and_then(|t| match t.split_once('=') {
        Some((n, v)) if n.len() <= MAX_NAME && v.len() <= 12 => host().world.write_var(n, v, hold == 1),
        _ => Err("Écriture attendue : NOM=VALEUR.".to_string()),
    });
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

/// Arrête de maintenir la variable dont le nom est dans le texte d'entrée (texte vide : toutes).
#[no_mangle]
pub extern "C" fn var_release(len: usize) -> i32 {
    match input_text(len) {
        Ok(t) if t.len() <= MAX_NAME => {
            host().world.release_var(&t);
            0
        }
        _ => 1,
    }
}

/// Variables maintenues, un nom par ligne, dans `out`.
#[no_mangle]
pub extern "C" fn holds_dump() {
    let h = host();
    h.out = h.world.holds_dump();
}

/// Scénarios de test : range un texte (0 : scène, 1 : scénario, 2 : programme A à comparer).
#[no_mangle]
pub extern "C" fn scen_set(kind: i32, len: usize) -> i32 {
    match (input_text(len), kind) {
        (Ok(t), 0..=2) => {
            host().scen[kind as usize] = t;
            0
        }
        _ => 1,
    }
}

/// Joue le scénario rangé avec le programme donné, sur une usine neuve (le monde du site n'est pas touché).
/// Rapport dans `out`. Renvoie 0 si tout est réussi, 1 si une vérification échoue, 2 si le scénario ou le programme est faux.
#[no_mangle]
pub extern "C" fn scen_run(len: usize) -> i32 {
    let prog = match input_text(len) {
        Ok(p) => p,
        Err(e) => {
            host().out = e;
            return 2;
        }
    };
    let h = host();
    let res = scenario::Scenario::parse(&h.scen[1]).and_then(|s| s.run(&h.scen[0], &prog));
    match res {
        Ok(r) => {
            h.out = r.text();
            if r.passed() { 0 } else { 1 }
        }
        Err(e) => {
            h.out = e;
            2
        }
    }
}

/// Joue le scénario avec le programme A rangé et le programme B donné, et liste les différences de sorties.
#[no_mangle]
pub extern "C" fn scen_compare(len: usize) -> i32 {
    let b = match input_text(len) {
        Ok(p) => p,
        Err(e) => {
            host().out = e;
            return 2;
        }
    };
    let h = host();
    let res = scenario::Scenario::parse(&h.scen[1]).and_then(|s| scenario::compare(&h.scen[0], &h.scen[2], &b, &s));
    match res {
        Ok(t) => {
            h.out = t;
            0
        }
        Err(e) => {
            h.out = e;
            2
        }
    }
}

/// Règle une arrivée de caisses pendant la simulation. Renvoie 1 si accepté.
#[no_mangle]
pub extern "C" fn set_source(k: i32, every: i32, rand: i32, max: i32) -> i32 {
    if k < 0 || every < 0 || rand < 0 || max < 0 {
        return 0;
    }
    host().world.set_source(k as usize, every as u32, rand as u32, max as u32) as i32
}

/// Une caisse à la main (bouton du pupitre).
#[no_mangle]
pub extern "C" fn drop_box(k: i32) {
    if k >= 0 {
        host().world.drop_box(k as usize);
    }
}

/// Met le variateur n° `k` en défaut, pour s'exercer à l'acquitter.
#[no_mangle]
pub extern "C" fn drive_trip(k: i32) {
    if k >= 0 {
        host().world.drive_trip(k as usize);
    }
}

/// Prépare les valeurs numériques des `n` derniers cycles. Renvoie le nombre de cycles ;
/// chaque cycle contient `hist_int_width` valeurs de 16 bits, à lire à `hist_int_ptr`.
#[no_mangle]
pub extern "C" fn hist_int_dump(n: usize) -> usize {
    let h = host();
    let n = n.min(world::HIST_LEN);
    h.hist_int.clear();
    h.hist_int.extend(h.world.history_int(n).copied());
    if h.world.n_int == 0 {
        0
    } else {
        h.hist_int.len() / h.world.n_int
    }
}

#[no_mangle]
pub extern "C" fn hist_int_ptr() -> *const i16 {
    host().hist_int.as_ptr()
}

#[no_mangle]
pub extern "C" fn hist_int_width() -> usize {
    host().world.n_int
}

/// Charge les objectifs d'un exercice, écrits dans le tampon d'entrée (texte vide : aucun exercice).
/// Renvoie 0 si tout va bien ; le message se lit avec `out_ptr` / `out_len`.
#[no_mangle]
pub extern "C" fn load_goals(len: usize) -> i32 {
    let res = input_text(len).and_then(|s| host().world.load_goals(&s));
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

/// Écrit dans le tampon de sortie l'état des objectifs : `F` ou `-` (forçage utilisé ou non),
/// puis un caractère `1` ou `0` par objectif.
#[no_mangle]
pub extern "C" fn goals_dump() -> usize {
    let h = host();
    h.out = h.world.goals_dump();
    h.out.len()
}

/// Écrit dans le tampon de sortie l'état de l'écran opérateur : éléments, alarmes et journal.
#[no_mangle]
pub extern "C" fn hmi_dump() -> usize {
    let h = host();
    h.out = h.world.hmi_dump();
    h.out.len()
}

/// Commande de l'écran opérateur : élément n° `i` (bouton : 1 enfoncé, 0 relâché ; choix : numéro ; réglage : valeur).
/// Renvoie 0 si la variable a été écrite.
#[no_mangle]
pub extern "C" fn hmi_set(i: i32, value: i32) -> i32 {
    if i >= 0 && host().world.hmi_set(i as usize, value) {
        0
    } else {
        1
    }
}

/// Acquitte l'alarme n° `i` (toutes si `i` est négatif).
#[no_mangle]
pub extern "C" fn hmi_ack(i: i32) {
    host().world.hmi_ack(if i < 0 { None } else { Some(i as usize) });
}

/// Exporte en source SCL pour TIA Portal le programme écrit dans le tampon d'entrée.
/// Renvoie 0 si tout va bien ; le texte (ou l'erreur) se lit avec `out_ptr` / `out_len`.
#[no_mangle]
pub extern "C" fn export_scl(len: usize) -> i32 {
    let res = input_text(len).and_then(|s| host().world.export_scl(&s));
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

/// Renomme des variables dans un programme. Tampon d'entrée : une ligne « ANCIEN NOUVEAU » par renommage,
/// une ligne vide, puis le programme. Renvoie 0 si tout va bien ; le programme renommé (ou l'erreur)
/// se lit avec `out_ptr` / `out_len`.
#[no_mangle]
pub extern "C" fn rename_vars(len: usize) -> i32 {
    let res = input_text(len).and_then(|s| {
        let (head, prog) = s.split_once("\n\n").ok_or_else(|| "Renommage invalide".to_string())?;
        let mut pairs = Vec::new();
        for l in head.lines() {
            let mut it = l.split(' ');
            match (it.next(), it.next(), it.next()) {
                (Some(a), Some(b), None) => pairs.push((a.to_string(), b.to_string())),
                _ => return Err("Renommage invalide".to_string()),
            }
        }
        export::rename_idents(prog, &pairs).map(|(t, _)| t)
    });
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
