use learnio_core::plc::{compile, Slot};
use learnio_core::world::{World, IO};

const TRI: &str = include_str!("../../docs/exemples/tri.txt");
const SIMPLE: &str = include_str!("../../docs/exemples/simple.txt");
const COMPTEUR: &str = include_str!("../../docs/exemples/compteur.txt");

fn secs(w: &mut World, s: f32) {
    let n = (s * 100.0) as usize;
    for _ in 0..n {
        w.step(10.0);
    }
}

fn press(w: &mut World, i: usize) {
    w.set_button(i, true);
    secs(w, 0.2);
    w.set_button(i, false);
}

#[test]
fn tri_trie_toutes_les_caisses() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    secs(&mut w, 3.0);
    assert_eq!(w.scene.sorted, 0, "rien ne bouge avant MARCHE");
    assert!(!w.io(6));
    press(&mut w, 0);
    secs(&mut w, 60.0);
    assert!(w.scene.sorted >= 8, "caisses triées : {}", w.scene.sorted);
    assert_eq!(w.scene.lost, 0);
    assert!(w.io(8), "voyant allumé en marche");
    let before = w.scene.sorted;
    press(&mut w, 1);
    secs(&mut w, 10.0);
    assert!(w.scene.sorted <= before + 1, "l'arrêt stoppe le tri");
    assert!(!w.io(6) && !w.io(8));
}

#[test]
fn simple_les_caisses_tombent_au_bout() {
    let mut w = World::new();
    w.load(SIMPLE).unwrap();
    w.set_run(true);
    w.set_button(0, true);
    secs(&mut w, 30.0);
    assert_eq!(w.scene.sorted, 0);
    assert!(w.scene.lost >= 3);
}

#[test]
fn compteur_trie_une_caisse_sur_deux() {
    let mut w = World::new();
    w.load(COMPTEUR).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 90.0);
    let (s, l) = (w.scene.sorted as i32, w.scene.lost as i32);
    assert!(s >= 4 && l >= 3, "triées {} perdues {}", s, l);
    assert!((s - l).abs() <= 2, "triées {} perdues {}", s, l);
}

#[test]
fn a_l_arret_les_sorties_retombent_et_le_forcage_marche() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 1.0);
    assert!(w.io(6));
    w.set_run(false);
    secs(&mut w, 0.1);
    assert!(!w.io(6) && !w.io(7) && !w.io(8));
    w.set_force(7, 2);
    secs(&mut w, 1.0);
    assert!(w.io(7) && w.io(3), "vérin forcé sorti, capteur V1_SORTI à 1");
    w.set_force(7, 0);
    secs(&mut w, 1.0);
    assert!(w.io(2));
    // Forçage d'une entrée : S2 forcé à 1 déclenche une poussée en marche
    w.set_run(true);
    press(&mut w, 0);
    w.set_force(1, 2);
    secs(&mut w, 0.3);
    assert!(w.io(7));
}

#[test]
fn remise_a_zero() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 20.0);
    assert!(w.scene.sorted > 0);
    w.reset();
    secs(&mut w, 2.0);
    assert_eq!(w.scene.sorted, 0);
    assert!(!w.io(6), "la mémoire « marche » est effacée");
}

#[test]
fn division_par_zero_met_l_automate_a_l_arret() {
    let mut w = World::new();
    w.load("VAR n : INT; z : INT; END_VAR n := 10 / z; M1 := TRUE;").unwrap();
    w.set_run(true);
    secs(&mut w, 0.1);
    assert!(!w.run);
    assert!(w.error.as_ref().unwrap().contains("division par zéro"));
    assert!(!w.io(6));
}

#[test]
fn temporisation_et_front() {
    let p = compile(
        "VAR t : TON; f : R_TRIG; n : INT; END_VAR t(IN := BP_MARCHE, PT := T#50ms); f(CLK := t.Q); IF f.Q THEN n := n + 1; END_IF; H1 := t.Q;",
        &IO,
    )
    .unwrap();
    let mut mem = vec![Slot::default(); p.vars.len()];
    mem[4].b = true;
    for k in 0..10 {
        p.scan(&mut mem, 10).unwrap();
        assert_eq!(mem[8].b, k >= 4, "cycle {}", k);
    }
    let n = p.vars.iter().position(|v| v.name == "N").unwrap();
    assert_eq!(mem[n].i, 1);
    mem[4].b = false;
    p.scan(&mut mem, 10).unwrap();
    assert!(!mem[8].b);
}

#[test]
fn messages_d_erreur() {
    let e = |s: &str| compile(s, &IO).unwrap_err();
    assert!(e("M1 := TOTO;").contains("inconnu"));
    assert!(e("S1 := TRUE;").contains("entrée"));
    assert!(e("M1 := 3;").contains("BOOL"));
    assert!(e("\n\nIF S1 THEN M1 := TRUE;").starts_with("Ligne 3"));
    assert!(e("M1 := S1 AND 2;").contains("AND"));
    assert!(e("M1 := S1").contains(";"));
    assert!(e("VAR t : TON; END_VAR t(IN := S1);").contains("PT"));
    assert!(e("M1 := S1 @ S2;").contains("inattendu"));
    assert!(e("VAR M1 : BOOL; END_VAR").contains("existe déjà"));
    assert!(e("(* oubli").contains("non fermé"));
    assert!(e(&"M1 := S1;\n".repeat(2000)).contains("trop long"));
    let deep = format!("M1 := {}S1{};", "(".repeat(200), ")".repeat(200));
    assert!(e(&deep).contains("imbriqués"));
}

#[test]
fn texte_quelconque_ne_fait_jamais_planter() {
    // Petit test de robustesse : des morceaux de programme mélangés au hasard.
    let bits = [
        "IF", "THEN", "END_IF", "ELSE", "ELSIF", "VAR", "END_VAR", ":=", ";", "(", ")", "S1", "M1", "x", ":", "BOOL",
        "TON", "INT", "1", "T#5s", "T#", "AND", "NOT", ".", "Q", ",", "+", "/", "0", "(*", "*)", "//", "\n", "é", "<=",
    ];
    let mut seed: u32 = 12345;
    for _ in 0..4000 {
        let mut s = String::new();
        for _ in 0..(seed % 40) {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            s.push_str(bits[(seed >> 8) as usize % bits.len()]);
            s.push(' ');
        }
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        if let Ok(p) = compile(&s, &IO) {
            let mut mem = vec![Slot::default(); p.vars.len()];
            for _ in 0..3 {
                let _ = p.scan(&mut mem, 10);
            }
        }
    }
}
