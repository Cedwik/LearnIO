//! Cœur de Court-Jus, compilé en WebAssembly. Le site lui donne le texte d'une installation ; le cœur le
//! vérifie, donne les repères, dessine le schéma unifilaire et dit ce qui manque au dossier. Aucune dépendance, aucun accès au réseau.

pub mod doc;
pub mod sym;
pub mod uni;

use doc::{Doc, EXEMPLE, MAX_TEXTE};

struct Hote {
    entree: Vec<u8>,
    sortie: String,
    doc: Doc,
}

static mut HOTE: Option<Hote> = None;

#[allow(static_mut_refs)]
fn hote() -> &'static mut Hote {
    // Le seul `unsafe` du cœur : WebAssembly n'a qu'un fil d'exécution, et chaque appel se termine avant le suivant.
    unsafe { HOTE.get_or_insert_with(|| Hote { entree: vec![0u8; MAX_TEXTE], sortie: String::new(), doc: Doc::vide() }) }
}

/// Adresse du tampon où le site écrit un texte.
#[no_mangle]
pub extern "C" fn in_ptr() -> *mut u8 {
    hote().entree.as_mut_ptr()
}
/// Taille de ce tampon.
#[no_mangle]
pub extern "C" fn in_cap() -> usize {
    MAX_TEXTE
}
/// Adresse du dernier texte rendu par le cœur.
#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    hote().sortie.as_ptr()
}
#[no_mangle]
pub extern "C" fn out_len() -> usize {
    hote().sortie.len()
}

/// Lit et vérifie l'installation écrite dans le tampon. Rend 0 et un résumé, ou 1 et l'erreur ;
/// en cas d'erreur, l'installation précédente reste en place.
#[no_mangle]
pub extern "C" fn charge(len: usize) -> i32 {
    let h = hote();
    let res = if len > MAX_TEXTE {
        Err(format!("Fichier trop long ({} caractères au plus).", MAX_TEXTE))
    } else {
        match std::str::from_utf8(&h.entree[..len]) {
            Ok(s) => Doc::lire(s),
            Err(_) => Err("Fichier illisible.".to_string()),
        }
    };
    match res {
        Ok(d) => {
            h.sortie = d.resume();
            h.doc = d;
            0
        }
        Err(e) => {
            h.sortie = e;
            1
        }
    }
}

/// Le texte de l'installation en place, tel qu'il s'enregistre.
#[no_mangle]
pub extern "C" fn texte() {
    let h = hote();
    h.sortie = h.doc.texte();
}

/// L'installation en place, en lignes à champs séparés par des tabulations, repères compris (voir `Doc::donnees`).
#[no_mangle]
pub extern "C" fn donnees() {
    let h = hote();
    h.sortie = h.doc.donnees();
}

/// Le dessin du schéma unifilaire (voir `uni`).
#[no_mangle]
pub extern "C" fn unifilaire() {
    let h = hote();
    h.sortie = uni::dessin(&h.doc);
}

/// Le catalogue des symboles (voir `sym::catalogue`).
#[no_mangle]
pub extern "C" fn catalogue() {
    hote().sortie = sym::catalogue();
}

/// Ce qui manque encore aux schémas pour porter tout ce que le RGIE demande (voir `Doc::controle`).
#[no_mangle]
pub extern "C" fn controle() {
    let h = hote();
    h.sortie = h.doc.controle();
}

/// La légende des symboles hors tableau (voir `Doc::legende`).
#[no_mangle]
pub extern "C" fn legende() {
    let h = hote();
    h.sortie = h.doc.legende();
}

/// Le texte de la maison d'exemple.
#[no_mangle]
pub extern "C" fn exemple() {
    hote().sortie = EXEMPLE.to_string();
}
