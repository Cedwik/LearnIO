// 0.31.0 : la porte de sécurité gagne un verrou, et un autre dessin (barrière immatérielle).
//  - « door … NOM verrou » crée la sortie NOM_DEV : la porte ne s'ouvre que si elle est à 1 ;
//  - puissance coupée (arrêt d'urgence), le verrou retient la porte : c'est le côté sûr ;
//  - la refermer est toujours possible ; une porte sans verrou s'ouvre comme avant ;
//  - « immat » est accepté (barrière immatérielle : même contact, seul le dessin change).
use learnio_core::world::World;

const SCENE: &str = "learnio-scene 1\ngrid 12 8\nsrc 0 3 E carton\nconv 1 3 E M1\nconv 2 3 E\nbin 3 3\ndoor 2 2 S PORTE verrou\ndoor 4 2 S LIBRE\ndoor 6 2 S RIDEAU immat\nbtn vert BP\naru AU\n";

fn monde(prog: &str) -> World {
    let mut w = World::new();
    w.load_scene(SCENE).unwrap_or_else(|e| panic!("scène refusée : {}", e));
    w.load(prog).unwrap_or_else(|e| panic!("programme refusé : {}", e));
    w.set_run(true);
    w
}
fn tourne(w: &mut World, ms: u32) {
    for _ in 0..ms / 10 {
        w.step(10.0);
    }
}
fn bouton(w: &World, nom: &str) -> usize {
    w.button_index(nom).unwrap_or_else(|| panic!("pas de bouton {}", nom))
}

#[test]
fn le_verrou_retient_la_porte_tant_qu_il_n_est_pas_alimente() {
    let mut w = monde("PORTE_DEV := BP;\nM1 := PORTE AND LIBRE AND RIDEAU;");
    let (p, l, r, bp) = (bouton(&w, "PORTE"), bouton(&w, "LIBRE"), bouton(&w, "RIDEAU"), bouton(&w, "BP"));
    tourne(&mut w, 100);
    assert!(w.io("PORTE") && w.io("M1") && !w.io("PORTE_DEV"));
    assert!(w.door_locked(p) && !w.door_locked(l) && !w.door_locked(r) && !w.door_locked(bp));
    // Verrouillée : la demande d'ouverture est refusée, la machine continue.
    w.set_button(p, true);
    tourne(&mut w, 100);
    assert!(w.io("PORTE") && w.io("M1"), "la porte verrouillée ne s'ouvre pas");
    // Une porte sans verrou et une barrière immatérielle s'ouvrent comme avant, et se referment.
    w.set_button(l, true);
    tourne(&mut w, 50);
    assert!(!w.io("LIBRE") && !w.io("M1"));
    w.set_button(l, false);
    w.set_button(r, true);
    tourne(&mut w, 50);
    assert!(w.io("LIBRE") && !w.io("RIDEAU"));
    w.set_button(r, false);
    // Déverrouillée (PORTE_DEV à 1) : elle s'ouvre.
    w.set_button(bp, true);
    tourne(&mut w, 50);
    assert!(w.io("PORTE_DEV") && !w.door_locked(p));
    w.set_button(p, true);
    tourne(&mut w, 50);
    assert!(!w.io("PORTE") && !w.io("M1"));
    // Ouverte, elle se referme même si le verrou est retombé.
    w.set_button(bp, false);
    tourne(&mut w, 50);
    w.set_button(p, false);
    tourne(&mut w, 50);
    assert!(w.io("PORTE") && w.door_locked(p));
}

#[test]
fn puissance_coupee_la_porte_reste_verrouillee() {
    let mut w = monde("PORTE_DEV := TRUE;");
    let (p, au) = (bouton(&w, "PORTE"), bouton(&w, "AU"));
    tourne(&mut w, 50);
    assert!(!w.door_locked(p), "alimenté, le verrou libère la porte");
    // Arrêt d'urgence : la sortie de l'automate reste à 1, mais le verrou n'est plus alimenté.
    w.set_button(au, true);
    tourne(&mut w, 50);
    assert!(w.io("PORTE_DEV") && w.door_locked(p));
    w.set_button(p, true);
    tourne(&mut w, 50);
    assert!(w.io("PORTE"), "arrêt d'urgence enfoncé : la porte ne s'ouvre pas");
    w.set_button(au, false);
    tourne(&mut w, 50);
    assert!(!w.door_locked(p));
    // Une panne « bloqué à 0 » sur le verrou le garde fermé, même commandé ; la remise à zéro referme et reverrouille.
    let i = w.io_index("PORTE_DEV").unwrap();
    w.set_fault(i, 1);
    tourne(&mut w, 50);
    assert!(w.door_locked(p));
    w.clear_faults();
    tourne(&mut w, 50);
    w.set_button(p, true);
    tourne(&mut w, 50);
    assert!(!w.io("PORTE"));
    w.reset();
    assert!(w.door_locked(p), "après une remise à zéro, la porte est fermée et verrouillée");
}

#[test]
fn la_scene_accepte_les_options_et_refuse_le_reste() {
    let mut w = World::new();
    for (ligne, mot) in [("door 2 2 S P1 serrure", "verrou ou de immat"), ("door 2 2 S P1 verrou immat", "verrou ou de immat"), ("door 2 2 S", "verrou ou de immat")] {
        let e = w.load_scene(&format!("learnio-scene 1\ngrid 12 8\n{}\n", ligne)).expect_err("cette porte devait être refusée");
        assert!(e.contains(mot), "{} : {}", ligne, e);
    }
    // Le nom de la sortie du verrou est réservé : une autre pièce ne peut pas le prendre.
    let e = w.load_scene("learnio-scene 1\ngrid 12 8\ndoor 2 2 S P1 verrou\nbtn vert P1_DEV\n").expect_err("nom en double");
    assert!(e.contains("P1_DEV") || e.contains("déjà"), "{}", e);
    // Une scène d'avant la 0.31 (porte sans option) se lit comme avant.
    assert!(w.load_scene("learnio-scene 1\ngrid 12 8\ndoor 2 2 S P1\n").is_ok());
    assert!(w.io_index("P1").is_some() && w.io_index("P1_DEV").is_none());
    assert!(w.load_scene(SCENE).is_ok());
    assert!(w.io_index("PORTE_DEV").is_some() && w.io_index("LIBRE_DEV").is_none() && w.io_index("RIDEAU_DEV").is_none());
}
