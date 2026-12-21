// 0.16 : virage, arrêt d'urgence, colonne lumineuse, décor, ascenseur à plusieurs étages.
use learnio_core::scene::Layout;
use learnio_core::world::World;

fn secs(w: &mut World, s: f32) {
    for _ in 0..(s * 100.0) as usize {
        w.step(10.0);
    }
}

fn monde(scene: &str, prog: &str) -> World {
    let mut w = World::new();
    w.load_scene(scene).unwrap();
    w.load(prog).unwrap();
    w.set_run(true);
    w
}

const VIRAGE: &str = "learnio-scene 1\ngrid 8 6\nsrc 0 1 E carton max 1\nconv 1 1 E M1\nconv 2 1 E\nconv 3 1 S M2\nconv 3 2 S\nconv 3 3 S\nbin 3 4\n";

#[test]
fn virage_quart_de_cercle() {
    let mut w = monde(VIRAGE, "M1 := TRUE; M2 := TRUE;");
    // Dans la case du virage (3, 1), la caisse reste à 0,5 du coin (3 ; 2).
    let mut vu = 0;
    for _ in 0..800 {
        w.step(10.0);
        if let Some(b) = w.sim.boxes.first() {
            if b.x >= 3.05 && b.x < 4.0 && b.y >= 1.05 && b.y < 1.95 {
                let r = ((b.x - 3.0).powi(2) + (b.y - 2.0).powi(2)).sqrt();
                assert!((r - 0.5).abs() < 0.06, "écart au virage : ({}, {}) r = {}", b.x, b.y, r);
                vu += 1;
            }
        }
    }
    assert!(vu > 20, "la caisse n'est pas passée dans le virage");
    assert_eq!(w.sim.sorted(), 1);
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn virage_pas_de_butee_et_tout_droit_sans_virage() {
    let e = Layout::parse(&format!("{}stop 3 1 B1\n", VIRAGE)).unwrap_err();
    assert!(e.contains("virage"), "{}", e);
    // Une butée juste après le virage reste possible
    Layout::parse(&format!("{}stop 3 2 B1\n", VIRAGE)).unwrap();
    // Deux convoyeurs qui arrivent des deux côtés : pas de virage (jonction), la caisse va tout droit en se recentrant.
    let j = "learnio-scene 1\ngrid 8 6\nconv 2 1 E M1\nconv 4 1 O M3\nconv 3 1 S M2\nconv 3 2 S\nbin 3 3\n";
    Layout::parse(j).unwrap();
}

const ARU: &str = "learnio-scene 1\ngrid 8 4\nsrc 0 1 E carton cadence 500\nconv 1 1 E M1\nconv 2 1 E\nconv 3 1 E\nconv 4 1 E\nbin 5 1\npush 6 0 S V1\naru ARU\nbtn vert BP\nlight 6 2 COL\n";

#[test]
fn arret_d_urgence_contact_nf_et_coupure() {
    // Programme faux exprès : il ne regarde pas l'arrêt d'urgence.
    let mut w = monde(ARU, "M1 := TRUE; V1 := TRUE; COL_V := ARU; COL_R := NOT ARU;");
    secs(&mut w, 1.5);
    assert!(w.io("ARU"), "au repos, le contact à ouverture est fermé");
    assert!(w.io("COL_V") && !w.io("COL_R"));
    assert!(w.sim.rods[0] > 0.9, "vérin sorti");
    let i = w.button_index("ARU").unwrap();
    assert_eq!(i, 0, "l'arrêt d'urgence passe avant les boutons écrits après lui");
    w.set_button(i, true);
    secs(&mut w, 0.6);
    assert!(!w.io("ARU"));
    assert!(w.io("M1"), "la sortie de l'automate reste à 1…");
    let avant: Vec<(f32, f32)> = w.sim.boxes.iter().filter(|b| b.x < 4.5).map(|b| (b.x, b.y)).collect();
    let n = w.sim.boxes.len();
    secs(&mut w, 2.0);
    let apres: Vec<(f32, f32)> = w.sim.boxes.iter().filter(|b| b.x < 4.5).map(|b| (b.x, b.y)).collect();
    assert_eq!(avant, apres, "…mais la puissance est coupée : plus rien ne bouge : {:?}", w.sim.boxes.iter().map(|b| (b.x, b.y, b.z)).collect::<Vec<_>>());
    assert!(!avant.is_empty());
    assert!(w.sim.boxes.len() <= n, "plus de nouvelles caisses");
    assert!(w.sim.rods[0] < 0.02, "le vérin rentre (rappel par ressort)");
    assert!(w.io("COL_R") && !w.io("COL_V"), "la colonne reste alimentée");
    // Réarmement
    w.set_button(i, false);
    secs(&mut w, 1.0);
    assert!(w.io("ARU") && w.sim.rods[0] > 0.9);
}

#[test]
fn colonne_et_decor() {
    let io: Vec<String> = Layout::parse(ARU).unwrap().io.iter().map(|d| d.name.clone()).collect();
    for n in ["COL_R", "COL_O", "COL_V", "COL_S", "ARU"] {
        assert!(io.contains(&n.to_string()), "{} manque", n);
    }
    let base = "learnio-scene 1\ngrid 8 4\nconv 1 1 E M1\n";
    Layout::parse(&format!("{}deco 1 1 marquage E\ndeco 2 2 barriere N\ndeco 3 2 rayonnage S\ndeco 4 2 armoire O\ndeco 5 2 cone E\n", base)).unwrap();
    for bad in ["deco 1 1 barriere E", "deco 2 2 piano E", "deco 2 2 cone", "light 1 1 C", "deco 2 2 cone E\ndeco 2 2 armoire E", "deco 2 2 marquage E\ndeco 2 2 marquage N"] {
        assert!(Layout::parse(&format!("{}{}\n", base, bad)).is_err(), "« {} » doit être refusé", bad);
    }
    // Un marquage et une barrière peuvent partager une case
    Layout::parse(&format!("{}deco 2 2 marquage E\ndeco 2 2 barriere N\n", base)).unwrap();
}

const ETAGES: &str = "learnio-scene 1\ngrid 8 4\nsrc 0 1 E carton cadence 4000\nconv 1 1 E M1\nlift 2 1 E ASC etages 3\nsens 2 1 opt S_ASC\nconv 3 1 E M2 etage2\nconv 4 1 E etage2\nbin 5 1\n";

#[test]
fn ascenseur_a_trois_etages() {
    let lay = Layout::parse(ETAGES).unwrap();
    let names: Vec<&str> = lay.io.iter().map(|d| d.name.as_str()).collect();
    for n in ["ASC_E0", "ASC_E1", "ASC_E2", "ASC_M", "ASC_MONTE", "ASC_DESCEND"] {
        assert!(names.contains(&n), "{} manque : {:?}", n, names);
    }
    assert!(!names.contains(&"ASC_HAUT"));
    // Monter jusqu'à l'étage 1 : arrêt et frein, le plateau se recale sur l'étage.
    let mut w = monde(ETAGES, "ASC_MONTE := NOT ASC_E1;");
    w.step(10.0);
    assert!(w.io("ASC_E0") && !w.io("ASC_E1"));
    secs(&mut w, 3.0);
    assert!(w.io("ASC_E1"));
    assert_eq!(w.sim.lift_pos[0], 1.0);
    // Ni monter ni descendre : il reste à l'étage (il ne retombe pas comme l'ascenseur à deux étages)
    w.load("ASC_MONTE := FALSE;").unwrap();
    w.set_run(true);
    secs(&mut w, 2.0);
    assert_eq!(w.sim.lift_pos[0], 1.0);
    // Une caisse du sol jusqu'au bac, par l'étage 2
    let prog = "VAR etat : INT; t : TON; END_VAR
M1 := TRUE; M2 := TRUE;
ASC_M := FALSE; ASC_MONTE := FALSE; ASC_DESCEND := FALSE;
IF etat = 0 THEN ASC_DESCEND := NOT ASC_E0; ASC_M := ASC_E0; IF S_ASC AND ASC_E0 THEN etat := 1; END_IF; END_IF;
t(IN := etat = 1, PT := T#300ms);
IF etat = 1 THEN ASC_M := NOT t.Q; IF t.Q THEN etat := 2; END_IF; END_IF;
IF etat = 2 THEN ASC_MONTE := NOT ASC_E2; IF ASC_E2 THEN etat := 3; END_IF; END_IF;
IF etat = 3 THEN ASC_M := TRUE; IF NOT S_ASC THEN etat := 0; END_IF; END_IF;";
    let mut w = monde(ETAGES, prog);
    secs(&mut w, 40.0);
    assert!(w.sim.sorted() >= 3, "caisses arrivées : {}", w.sim.sorted());
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn ascenseur_frein_sur_arret_d_urgence_et_etages_refuses() {
    let sc = format!("{}aru ARU\n", ETAGES);
    let mut w = monde(&sc, "ASC_MONTE := TRUE;");
    secs(&mut w, 1.0);
    let p = w.sim.lift_pos[0];
    assert!(p > 0.3 && p < 0.7, "{}", p);
    w.set_button(w.button_index("ARU").unwrap(), true);
    secs(&mut w, 1.0);
    assert_eq!(w.sim.lift_pos[0], p, "frein serré, il ne bouge plus");
    // Ascenseur à deux étages, même arrêt d'urgence : il ne retombe pas non plus
    let sc2 = "learnio-scene 1\ngrid 8 4\nconv 1 1 E M1\nlift 2 1 E A\nconv 3 1 E haut\naru ARU\n";
    let mut w = monde(sc2, "A_MONTE := TRUE;");
    secs(&mut w, 1.0);
    let p = w.sim.lift_pos[0];
    w.set_button(0, true);
    secs(&mut w, 1.0);
    assert_eq!(w.sim.lift_pos[0], p);
    for bad in ["lift 2 1 E A etages 5", "lift 2 1 E A etages 1", "lift 2 1 E A etages"] {
        let s = format!("learnio-scene 1\ngrid 8 4\n{}\n", bad);
        assert!(Layout::parse(&s).is_err(), "« {} » doit être refusé", bad);
    }
}

#[test]
fn modele_securite_et_etages() {
    let mut w = monde(include_str!("../../docs/modeles/securite.scene.txt"), include_str!("../../docs/exemples/securite.txt"));
    let (marche, arret, rearm, aru) = (w.button_index("BP_MARCHE").unwrap(), w.button_index("BP_ARRET").unwrap(), w.button_index("BP_REARM").unwrap(), w.button_index("ARU").unwrap());
    let press = |w: &mut World, i: usize| {
        w.set_button(i, true);
        secs(w, 0.2);
        w.set_button(i, false);
        secs(w, 0.1);
    };
    secs(&mut w, 0.5);
    assert!(w.io("COL_O") && !w.io("COL_V"));
    press(&mut w, marche);
    secs(&mut w, 60.0);
    assert!(w.sim.sorted() >= 5, "caisses montées à l'étage 2 : {}", w.sim.sorted());
    assert_eq!(w.sim.lost, 0);
    assert!(w.io("COL_V"));
    // Arrêt d'urgence : défaut mémorisé, MARCHE refusée tant qu'on n'a pas réarmé
    w.set_button(aru, true);
    secs(&mut w, 0.5);
    assert!(w.io("COL_R") && w.io("COL_S") && !w.io("M1"));
    press(&mut w, marche);
    assert!(!w.io("M1"));
    w.set_button(aru, false);
    secs(&mut w, 0.2);
    assert!(!w.io("COL_S") && w.io("COL_R"));
    press(&mut w, marche);
    assert!(!w.io("M1"), "pas de redémarrage sans réarmement");
    press(&mut w, rearm);
    press(&mut w, marche);
    assert!(w.io("M1") && w.io("COL_V"));
    let n = w.sim.sorted();
    secs(&mut w, 40.0);
    assert!(w.sim.sorted() > n, "repart après réarmement");
    press(&mut w, arret);
    assert!(!w.io("M1") && w.io("COL_O"));
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn porte_aiguillage_couleur() {
    // Porte de sécurité : contact à ouverture, coupe la puissance quand elle est ouverte
    let sc = "learnio-scene 1\ngrid 10 6\nsrc 0 2 E carton cadence 1500 couleurs\nconv 1 2 E M1\nconv 2 2 E\nsens 2 2 col C\nconv 3 2 E\ndiv 3 2 A droite\nbin 3 3\nconv 4 2 E\nbin 5 2\ndoor 2 0 S PORTE\n";
    let mut w = monde(sc, "M1 := TRUE; A := C = 1 OR A AND C = 0;");
    secs(&mut w, 0.2);
    assert!(w.io("PORTE"));
    secs(&mut w, 40.0);
    // Bac 0 : celui du côté (écrit en premier) ; bac 1 : celui du bout
    let (b1, b0) = (w.sim.bin_cols[0], w.sim.bin_cols[1]);
    assert!(b1[1] >= 2, "rouges aiguillées : {:?} {:?}", b0, b1);
    assert_eq!(b1[2] + b1[3] + b0[1], 0, "seules les rouges partent sur le côté : {:?} {:?}", b0, b1);
    assert!(b0[2] + b0[3] >= 3 && b0[0] == 0);
    assert_eq!(w.sim.lost, 0);
    let p = w.button_index("PORTE").unwrap();
    w.set_button(p, true);
    secs(&mut w, 0.2);
    assert!(!w.io("PORTE"));
    let avant: Vec<f32> = w.sim.boxes.iter().filter(|b| b.x < 2.9).map(|b| b.x).collect();
    secs(&mut w, 1.0);
    let apres: Vec<f32> = w.sim.boxes.iter().filter(|b| b.x < 2.9).map(|b| b.x).collect();
    assert_eq!(avant, apres, "porte ouverte : tout est arrêté");
    // Refus : aiguillage hors convoyeur, dans un virage, avec une butée ; porte sur une pièce
    for bad in ["div 7 4 X droite", "div 3 2 X milieu", "stop 3 2 B", "door 1 2 E P2", "sens 4 2 col C2 nf"] {
        assert!(Layout::parse(&format!("{}{}\n", sc, bad)).is_err(), "« {} » doit être refusé", bad);
    }
    assert!(Layout::parse(&format!("{}conv 4 1 S\ndiv 4 1 X gauche\n", "learnio-scene 1\ngrid 10 6\nconv 3 1 E M1\n")).is_err(), "pas d'aiguillage dans un virage");
}
