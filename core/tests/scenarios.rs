use learnio_core::plc::{compile, Slot};
use learnio_core::scene::Layout;
use learnio_core::world::World;

const TRI: &str = include_str!("../../docs/exemples/tri.txt");
const SIMPLE: &str = include_str!("../../docs/exemples/simple.txt");
const COMPTEUR: &str = include_str!("../../docs/exemples/compteur.txt");
const METAL: &str = include_str!("../../docs/exemples/metal.txt");
const VIDE: &str = include_str!("../../docs/exemples/vide.txt");
const SC_METAL: &str = include_str!("../../docs/modeles/metal.scene.txt");
const SC_VIDE: &str = include_str!("../../docs/modeles/vide.scene.txt");

fn secs(w: &mut World, s: f32) {
    for _ in 0..(s * 100.0) as usize {
        w.step(10.0);
    }
}

fn press(w: &mut World, i: usize) {
    w.set_button(i, true);
    secs(w, 0.2);
    w.set_button(i, false);
}

fn io() -> Vec<(String, bool)> {
    World::new().lay.io.iter().map(|d| (d.name.clone(), d.input)).collect()
}

#[test]
fn disposition_du_tableau_d_etat() {
    // L'interface (docs/app.js) lit le tableau d'état avec ces positions.
    use learnio_core::world::{BOX_FIELDS, STATE_LEN, ST_BINS, ST_BOXES, ST_FORCE, ST_IO, ST_RODS};
    assert_eq!((ST_IO, ST_FORCE, ST_RODS, ST_BINS, ST_BOXES, BOX_FIELDS, STATE_LEN), (16, 80, 144, 160, 192, 5, 312));
}

#[test]
fn scene_par_defaut_a_les_bonnes_entrees_sorties() {
    let names: Vec<String> = io().iter().map(|(n, i)| format!("{}{}", if *i { "I:" } else { "Q:" }, n)).collect();
    assert_eq!(
        names.join(" "),
        "I:S1 I:S2 I:V1_RENTRE I:V1_SORTI I:BP_MARCHE I:BP_ARRET Q:M1 Q:V1 Q:H1"
    );
}

#[test]
fn tri_trie_toutes_les_caisses() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    secs(&mut w, 3.0);
    assert_eq!(w.sim.sorted(), 0, "rien ne bouge avant MARCHE");
    assert!(!w.io("M1"));
    press(&mut w, 0);
    secs(&mut w, 60.0);
    assert!(w.sim.sorted() >= 8, "caisses triées : {}", w.sim.sorted());
    assert_eq!(w.sim.lost, 0);
    assert!(w.io("H1"), "voyant allumé en marche");
    let before = w.sim.sorted();
    press(&mut w, 1);
    secs(&mut w, 10.0);
    assert!(w.sim.sorted() <= before + 1, "l'arrêt stoppe le tri");
    assert!(!w.io("M1") && !w.io("H1"));
}

#[test]
fn simple_les_caisses_tombent_au_bout() {
    let mut w = World::new();
    w.load(SIMPLE).unwrap();
    w.set_run(true);
    w.set_button(0, true);
    secs(&mut w, 30.0);
    assert_eq!(w.sim.sorted(), 0);
    assert!(w.sim.lost >= 3);
}

#[test]
fn compteur_trie_une_caisse_sur_deux() {
    let mut w = World::new();
    w.load(COMPTEUR).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 90.0);
    let (s, l) = (w.sim.sorted() as i32, w.sim.lost as i32);
    assert!(s >= 4 && l >= 3, "triées {} perdues {}", s, l);
    assert!((s - l).abs() <= 2, "triées {} perdues {}", s, l);
}

#[test]
fn tri_du_metal_avec_virage_et_deux_bacs() {
    let mut w = World::new();
    w.load_scene(SC_METAL).unwrap();
    w.load(METAL).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 180.0);
    // Bac 0 : au bout du virage (cartons). Bac 1 : devant le vérin (métal).
    let (fin, metal) = (w.sim.bins[0], w.sim.bins[1]);
    assert_eq!(w.sim.lost, 0, "aucune caisse perdue");
    assert!(metal[1] >= 5 && metal[0] == 0, "bac métal : {:?}", metal);
    assert!(fin[0] >= 5 && fin[1] == 0, "bac cartons : {:?}", fin);
}

#[test]
fn usine_vide() {
    let mut w = World::new();
    w.load_scene(SC_VIDE).unwrap();
    w.load(VIDE).unwrap();
    w.set_run(true);
    w.set_button(0, true);
    secs(&mut w, 1.0);
    assert!(w.io("H1"));
    assert_eq!(w.sim.boxes.len(), 0);
}

#[test]
fn butee_et_file_d_attente() {
    let sc = "learnio-scene 1\ngrid 8 4\nsrc 0 1 E carton\nconv 1 1 E\nconv 2 1 E\nconv 3 1 E\nconv 4 1 E\nconv 5 1 E\nbin 6 1\nstop 4 1 B1\nsens 4 1 opt S1\nbtn vert BP\n";
    let mut w = World::new();
    w.load_scene(sc).unwrap();
    w.load("M1 := TRUE; B1 := NOT BP;").unwrap();
    w.set_run(true);
    secs(&mut w, 30.0);
    assert_eq!(w.sim.sorted(), 0, "la butée retient tout");
    assert!(w.io("S1"), "une caisse est arrêtée au capteur");
    let on = w.sim.boxes.len();
    assert!((3..=5).contains(&on), "les caisses font la queue sans se chevaucher : {}", on);
    let mut xs: Vec<f32> = w.sim.boxes.iter().map(|b| b.x).collect();
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    assert!(xs.windows(2).all(|p| p[1] - p[0] >= 0.95), "écarts : {:?}", xs);
    w.set_button(0, true);
    secs(&mut w, 10.0);
    assert!(w.sim.sorted() >= 3, "butée baissée : les caisses passent");
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn a_l_arret_les_sorties_retombent_et_le_forcage_marche() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 1.0);
    assert!(w.io("M1"));
    w.set_run(false);
    secs(&mut w, 0.1);
    assert!(!w.io("M1") && !w.io("V1") && !w.io("H1"));
    let v1 = w.io_index("V1").unwrap();
    w.set_force(v1, 2);
    secs(&mut w, 1.0);
    assert!(w.io("V1") && w.io("V1_SORTI"), "vérin forcé sorti");
    w.set_force(v1, 0);
    secs(&mut w, 1.0);
    assert!(w.io("V1_RENTRE"));
    w.set_run(true);
    press(&mut w, 0);
    w.set_force(w.io_index("S2").unwrap(), 2);
    secs(&mut w, 0.3);
    assert!(w.io("V1"));
}

#[test]
fn remise_a_zero() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 20.0);
    assert!(w.sim.sorted() > 0);
    w.reset();
    secs(&mut w, 2.0);
    assert_eq!(w.sim.sorted(), 0);
    assert!(!w.io("M1"), "la mémoire « marche » est effacée");
}

#[test]
fn changer_de_scene_demande_de_recharger_le_programme() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    w.load_scene(SC_VIDE).unwrap();
    assert!(!w.run);
    w.set_run(true);
    assert!(!w.run && w.error.is_some());
    assert!(w.load(TRI).unwrap_err().contains("inconnu"), "S2 n'existe plus dans l'usine vide");
    w.load(VIDE).unwrap();
    w.set_run(true);
    assert!(w.run);
}

#[test]
fn division_par_zero_met_l_automate_a_l_arret() {
    let mut w = World::new();
    w.load("VAR n : INT; z : INT; END_VAR n := 10 / z; M1 := TRUE;").unwrap();
    w.set_run(true);
    secs(&mut w, 0.1);
    assert!(!w.run);
    assert!(w.error.as_ref().unwrap().contains("division par zéro"));
    assert!(!w.io("M1"));
}

#[test]
fn temporisation_et_front() {
    let p = compile(
        "VAR t : TON; f : R_TRIG; n : INT; END_VAR t(IN := BP_MARCHE, PT := T#50ms); f(CLK := t.Q); IF f.Q THEN n := n + 1; END_IF; H1 := t.Q;",
        &io(),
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
fn messages_d_erreur_du_programme() {
    let io = io();
    let e = |s: &str| compile(s, &io).unwrap_err();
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
fn messages_d_erreur_de_la_scene() {
    let e = |s: &str| Layout::parse(s).unwrap_err();
    let h = "learnio-scene 1\ngrid 8 6\n";
    assert!(e("grid 8 6").contains("learnio-scene"));
    assert!(e("learnio-scene 1\nconv 1 1 E").contains("grid"));
    assert!(e("learnio-scene 1\ngrid 99 6").contains("grille"));
    assert!(e(&format!("{h}conv 9 1 E")).contains("dehors"));
    assert!(e(&format!("{h}conv 1 1 X")).contains("direction"));
    assert!(e(&format!("{h}conv 1 1 E\nbin 1 1")).contains("déjà une pièce"));
    assert!(e(&format!("{h}sens 1 1 opt S1")).contains("convoyeur"));
    assert!(e(&format!("{h}conv 1 1 E\nsens 1 1 opt S1\nsens 1 1 ind S2")).contains("déjà un capteur"));
    assert!(e(&format!("{h}btn vert IF")).contains("réservé"));
    assert!(e(&format!("{h}btn vert A\nlamp rouge a")).contains("déjà utilisé"));
    assert!(e(&format!("{h}btn vert 1A")).contains("invalide"));
    assert!(e(&format!("{h}btn rose A")).contains("couleur"));
    assert!(e(&format!("{h}robot 1 1")).contains("inconnue"));
    assert!(e(&format!("{h}push 1 1 S V1\nbtn vert V1_SORTI")).contains("déjà utilisé"));
    assert!(e(&format!("{h}{}", "# x\n".repeat(3000))).contains("trop grande"));
    let many: String = (0..70).map(|i| format!("btn vert B{}\n", i)).collect();
    assert!(e(&format!("{h}{many}")).contains("trop de boutons"));
}

#[test]
fn moteurs_par_troncon() {
    let l = Layout::parse("learnio-scene 1\ngrid 8 6\nconv 1 1 E\nconv 2 1 E\nconv 3 1 S CONV_B\nconv 3 2 S\nconv 5 5 W\nbtn vert M1\n").unwrap();
    let outs: Vec<&str> = l.io.iter().filter(|d| !d.input).map(|d| d.name.as_str()).collect();
    assert_eq!(outs, vec!["M2", "CONV_B", "M3"], "M1 est pris par le bouton");
}

#[test]
fn texte_quelconque_ne_fait_jamais_planter() {
    let io = io();
    let bits = [
        "IF", "THEN", "END_IF", "ELSE", "ELSIF", "VAR", "END_VAR", ":=", ";", "(", ")", "S1", "M1", "x", ":", "BOOL",
        "TON", "INT", "1", "T#5s", "T#", "AND", "NOT", ".", "Q", ",", "+", "/", "0", "(*", "*)", "//", "\n", "é", "<=",
    ];
    let sbits = [
        "learnio-scene", "1", "grid", "8", "6", "conv", "src", "bin", "push", "sens", "stop", "btn", "lamp", "E", "S",
        "N", "O", "opt", "ind", "mix", "carton", "vert", "A", "B", "V1", "0", "3", "7", "99", "-1", "\n", "\n", "#", "é",
    ];
    let mut seed: u32 = 12345;
    let mut next = |n: usize| {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (seed >> 8) as usize % n
    };
    for _ in 0..4000 {
        let mut s = String::new();
        for _ in 0..next(40) {
            s.push_str(bits[next(bits.len())]);
            s.push(' ');
        }
        if let Ok(p) = compile(&s, &io) {
            let mut mem = vec![Slot::default(); p.vars.len()];
            for _ in 0..3 {
                let _ = p.scan(&mut mem, 10);
            }
        }
        let mut sc = String::from("learnio-scene 1\ngrid 8 6\n");
        for _ in 0..next(60) {
            sc.push_str(sbits[next(sbits.len())]);
            sc.push(' ');
        }
        let mut w = World::new();
        if w.load_scene(&sc).is_ok() {
            // Toutes les sorties forcées à 1 : la scène doit encaisser n'importe quelle disposition.
            for i in 0..w.lay.io.len() {
                w.set_force(i, 2);
            }
            for _ in 0..300 {
                w.step(10.0);
            }
        }
    }
}
