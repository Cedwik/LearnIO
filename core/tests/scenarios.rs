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

fn io() -> Vec<(String, bool, bool)> {
    World::new().lay.io.iter().map(|d| (d.name.clone(), d.input, d.int)).collect()
}

#[test]
fn disposition_du_tableau_d_etat() {
    // L'interface (docs/app.js) lit le tableau d'état avec ces positions.
    use learnio_core::world::{BOX_FIELDS, STATE_LEN, ST_BINS, ST_BOXES, ST_FORCE, ST_IO, ST_RODS};
    use learnio_core::world::{ST_TANKS, TANK_FIELDS};
    assert_eq!((ST_IO, ST_FORCE, ST_RODS, ST_BINS, ST_BOXES, BOX_FIELDS, ST_TANKS, TANK_FIELDS, STATE_LEN), (16, 80, 144, 160, 192, 10, 432, 5, 484));
    use learnio_core::world::{ST_LIFTS, ST_PALS, ST_SRCS, ST_TURNS};
    assert_eq!((ST_LIFTS, ST_TURNS, ST_PALS, ST_SRCS), (452, 458, 464, 476));
}

#[test]
fn scene_par_defaut_a_les_bonnes_entrees_sorties() {
    let names: Vec<String> = io().iter().map(|(n, i, _)| format!("{}{}", if *i { "I:" } else { "Q:" }, n)).collect();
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
    assert!((4..=7).contains(&on), "les caisses font la queue sans se chevaucher : {}", on);
    let mut xs: Vec<f32> = w.sim.boxes.iter().map(|b| b.x).collect();
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    assert!(xs.windows(2).all(|p| p[1] - p[0] >= 0.64), "écarts : {:?}", xs);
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
    assert!(e(&"M1 := S1;\n".repeat(50_000)).contains("trop long"));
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
    assert!(e(&format!("{h}{}", "# x\n".repeat(5000))).contains("trop grande"));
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
            assert!(p.ladder_json(&mem).starts_with('['));
        }
        // L'export et les objectifs encaissent eux aussi n'importe quel texte.
        if let Ok(t) = learnio_core::export::export_scl(&s, &io) {
            assert!(t.ends_with("END_FUNCTION_BLOCK\n"));
        }
        let gbits = ["sorted", "lost", "bin", "seen", "reach", ">=", "=", "<=", "0", "3", "99999", "-1", "carton", "metal", "M1", "S1", "\n", "é"];
        let mut g = String::new();
        for _ in 0..next(14) {
            g.push_str(gbits[next(gbits.len())]);
            g.push(' ');
        }
        let mut wg = World::new();
        if wg.load_goals(&g).is_ok() {
            wg.set_run(true);
            wg.step(50.0);
            assert!(wg.goals_dump().len() <= 9);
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

#[test]
fn ladder_du_programme_de_tri() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    secs(&mut w, 0.5);
    let j = w.ladder_json();
    // 7 instructions : 4 IF simples (S/R) et 3 affectations
    assert_eq!(j.matches("\"l\":").count(), 7, "{}", j);
    assert!(j.contains(r#"{"t":"S","s":"MARCHE","v":0}"#), "{}", j);
    assert!(j.contains(r#"{"t":"R","s":"POUSSE","v":0}"#));
    // M1 := marche AND NOT pousse AND V1_RENTRE : trois contacts en série, le deuxième à ouverture
    assert!(j.contains(r#"{"t":"s","k":[{"t":"c","s":"MARCHE","n":0,"v":0},{"t":"c","s":"POUSSE","n":1,"v":1},{"t":"c","s":"V1_RENTRE","n":0,"v":1}]}"#), "{}", j);
    press(&mut w, 0);
    secs(&mut w, 0.2);
    let j = w.ladder_json();
    assert!(j.contains(r#"{"t":"c","s":"MARCHE","n":0,"v":1}"#));
    assert!(j.contains(r#"{"t":"=","s":"M1","v":1}"#));
}

#[test]
fn ladder_cas_particuliers() {
    let mut w = World::new();
    w.load("VAR n : INT; t : TON; f : R_TRIG; a : BOOL; END_VAR\n n := n + 1;\n t(IN := S1 OR NOT (S2 AND a), PT := T#2s);\n f(CLK := t.Q);\n IF n > 3 THEN a := TRUE; ELSE a := FALSE; END_IF;\n M1 := (n MOD 2) = 0 AND (S1 XOR S2);\n H1 := TRUE; V1 := FALSE;").unwrap();
    w.set_run(true);
    secs(&mut w, 0.05);
    let j = w.ladder_json();
    assert!(j.contains(r#"{"l":2,"e":2,"z":1,"v":-1}"#), "calcul sur un nombre : texte. {}", j);
    assert!(j.contains(r#""t":"TON","s":"T","pt":2000"#), "{}", j);
    // S1 OR NOT (S2 AND a) = S1 en parallèle avec (NOT S2) en parallèle avec (NOT a)
    assert!(j.contains(r#"{"t":"p","k":[{"t":"c","s":"S1","n":0,"v":0},{"t":"c","s":"S2","n":1,"v":1},{"t":"c","s":"A","n":1"#), "{}", j);
    assert!(j.contains(r#"{"t":"c","s":"T.Q","n":0,"v":0}"#));
    assert!(j.contains(r#"{"l":5,"e":5,"z":1,"v":"#), "IF avec ELSE : texte");
    assert!(j.contains(r#"{"t":"x","s":"(N MOD 2) = 0","v":"#), "{}", j);
    assert!(j.contains(r#"{"t":"x","s":"S1 XOR S2","v":0}"#));
    assert!(j.contains(r#"{"t":"w"}"#) && j.contains(r#"{"t":"x","s":"FALSE","v":0}"#));
}

#[test]
fn pannes_cachees() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    // Moteur en panne : la sortie M1 est à 1, mais aucune caisse n'avance.
    w.set_fault(w.io_index("M1").unwrap(), 1);
    press(&mut w, 0);
    secs(&mut w, 15.0);
    assert!(w.io("M1"), "l'automate commande bien le moteur");
    assert_eq!(w.sim.sorted(), 0);
    assert!(w.sim.boxes.iter().all(|b| b.x < 2.0), "les caisses restent au départ");
    w.clear_faults();
    secs(&mut w, 15.0);
    assert!(w.sim.sorted() >= 1, "réparé : le tri reprend");
    // Capteur S2 collé à 0 : les caisses ne sont plus vues, elles tombent au bout.
    w.set_fault(w.io_index("S2").unwrap(), 1);
    let lost = w.sim.lost;
    secs(&mut w, 20.0);
    assert!(!w.io("S2"));
    assert!(w.sim.lost > lost);
    // La remise à zéro ne répare pas la panne ; changer de scène, si.
    w.reset();
    press(&mut w, 0);
    secs(&mut w, 20.0);
    assert_eq!(w.sim.sorted(), 0);
    w.load_scene(include_str!("../../docs/modeles/tri.scene.txt")).unwrap();
    w.load(TRI).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 20.0);
    assert!(w.sim.sorted() >= 1);
}

#[test]
fn historique_des_signaux() {
    let mut w = World::new();
    w.load(TRI).unwrap();
    w.set_run(true);
    secs(&mut w, 1.0);
    press(&mut w, 0);
    secs(&mut w, 1.0);
    let h: Vec<u64> = w.history(10_000).copied().collect();
    assert_eq!(h.len(), 220);
    let bit = |m: u64, name: &str| m >> w.io_index(name).unwrap() & 1 == 1;
    assert!(!bit(h[50], "M1") && bit(h[219], "M1"), "M1 passe à 1 après l'appui");
    assert!(bit(h[105], "BP_MARCHE") && !bit(h[219], "BP_MARCHE"), "l'appui est visible, puis relâché");
    assert_eq!(w.history(50).count(), 50);
    secs(&mut w, 40.0);
    assert_eq!(w.history(10_000).count(), 3000, "30 secondes au plus");
}

const SC_VF: &str = include_str!("../../docs/modeles/variateur.scene.txt");
const VF: &str = include_str!("../../docs/exemples/variateur.txt");

#[test]
fn variateur_rampe_consigne_defaut_et_acquittement() {
    let mut w = World::new();
    w.load_scene(SC_VF).unwrap();
    w.load(VF).unwrap();
    w.set_run(true);
    w.set_analog(0, 27648);
    secs(&mut w, 1.0);
    assert_eq!(w.io_int("VF1_VIT"), 0, "à l'arrêt tant qu'on n'a pas appuyé sur MARCHE");
    assert_eq!(w.io_int("VF1_CMD"), 0x047E);
    assert_eq!(w.io_int("VF1_ETAT") & 0b100_0101, 0b000_0001, "prêt, pas en fonctionnement, pas bloqué");
    press(&mut w, 0);
    secs(&mut w, 0.8);
    let v1 = w.io_int("VF1_VIT");
    assert!(v1 > 5000 && v1 < 11000, "rampe en cours après 1 s : {}", v1);
    secs(&mut w, 2.0);
    assert_eq!(w.io_int("VF1_VIT"), 16384, "pleine vitesse après la rampe de 2 s");
    assert!(w.io("H_MARCHE") && !w.io("H_DEFAUT"));
    assert_eq!(w.io_int("AFF_VITESSE"), 100);
    assert_eq!(w.io_int("VF1_ETAT") & 0b101_0000_0100, 0b101_0000_0100, "en fonctionnement, vitesse atteinte");
    // Demi-consigne
    w.set_analog(0, 13824);
    secs(&mut w, 2.0);
    assert!((w.io_int("VF1_VIT") - 8192).abs() <= 2, "{}", w.io_int("VF1_VIT"));
    // Les caisses arrivent au bac
    w.set_analog(0, 27648);
    secs(&mut w, 30.0);
    assert!(w.sim.sorted() >= 3 && w.sim.lost == 0, "{} {}", w.sim.sorted(), w.sim.lost);
    // Défaut du variateur : il s'arrête, le voyant s'allume
    w.drive_trip(0);
    secs(&mut w, 0.5);
    assert!(w.io("H_DEFAUT") && !w.io("H_MARCHE"));
    assert_eq!(w.io_int("VF1_VIT"), 0);
    let n = w.sim.sorted();
    secs(&mut w, 5.0);
    assert_eq!(w.sim.sorted(), n, "plus rien n'avance");
    // Acquittement : il repart tout seul, la marche étant restée mémorisée
    press(&mut w, 2);
    secs(&mut w, 3.0);
    assert!(!w.io("H_DEFAUT") && w.io("H_MARCHE"), "état {:#x}", w.io_int("VF1_ETAT"));
    assert_eq!(w.io_int("VF1_VIT"), 16384);
    // Panne cachée : défaut permanent, impossible à acquitter
    w.set_fault(w.io_index("VF1_CMD").unwrap(), 1);
    secs(&mut w, 0.5);
    press(&mut w, 2);
    secs(&mut w, 2.0);
    assert!(w.io("H_DEFAUT"));
    assert_eq!(w.io_int("VF1_VIT"), 0);
    // Automate en STOP : le mot de commande retombe à 0
    w.clear_faults();
    w.set_run(false);
    secs(&mut w, 0.2);
    assert_eq!(w.io_int("VF1_CMD"), 0);
}

#[test]
fn variateur_il_faut_repasser_par_pret() {
    // Envoyer « marche » directement ne démarre pas un variateur : il attend d'abord « prêt ».
    let mut w = World::new();
    w.load_scene(SC_VF).unwrap();
    w.load("VF1_CMD := 16#047F; VF1_CONS := 16384;").unwrap();
    w.set_run(true);
    secs(&mut w, 3.0);
    assert_eq!(w.io_int("VF1_VIT"), 0);
    assert_eq!(w.io_int("VF1_ETAT") >> 6 & 1, 1, "enclenchement bloqué");
    w.load("VAR t : TON; END_VAR t(IN := TRUE, PT := T#100ms); IF t.Q THEN VF1_CMD := 16#047F; ELSE VF1_CMD := 16#047E; END_IF; VF1_CONS := 8192;").unwrap();
    secs(&mut w, 3.0);
    assert_eq!(w.io_int("VF1_VIT"), 8192);
}

#[test]
fn laser_potentiometre_et_forcage_de_valeurs() {
    let mut w = World::new();
    w.load_scene(SC_VF).unwrap();
    w.load(VF).unwrap();
    w.set_run(true);
    secs(&mut w, 1.0);
    assert_eq!(w.io_int("LASER"), 27648, "rien à moins de 5 m");
    assert_eq!(w.io_int("AFF_DISTANCE"), 5000);
    w.set_analog(0, 27648);
    press(&mut w, 0);
    let mut prev = 27648;
    let mut seen_close = false;
    for _ in 0..500 {
        w.step(10.0);
        let v = w.io_int("LASER");
        if v < 3000 {
            seen_close = true;
            break;
        }
        assert!(v <= prev + 1, "la distance diminue quand la caisse approche : {} puis {}", prev, v);
        prev = v;
    }
    assert!(seen_close, "la caisse arrive au laser");
    // Forçage d'une entrée numérique : le potentiomètre forcé à 0 arrête le convoyeur
    let pot = w.io_index("POT1").unwrap();
    w.set_force_int(pot, true, 0);
    secs(&mut w, 3.0);
    assert_eq!((w.io_int("POT1"), w.io_int("VF1_VIT")), (0, 0));
    w.set_force_int(pot, false, 0);
    secs(&mut w, 3.0);
    assert_eq!(w.io_int("VF1_VIT"), 16384);
    w.set_force(pot, 2);
    assert_eq!(w.io_int("POT1"), 27648, "un forçage tout ou rien ne s'applique pas à un mot");
    // Historique des valeurs
    assert_eq!(w.n_int, 8);
    assert_eq!(w.history_int(100).count(), 800);
}

#[test]
fn capteur_inverse_bases_et_bits() {
    let mut w = World::new();
    w.load_scene("learnio-scene 1\ngrid 8 4\nconv 1 1 E\nsens 1 1 opt S_NF nf\nsens 1 1 ind S_NO\npot P\ndisp D\nlamp vert L\n").unwrap_err();
    w.load_scene("learnio-scene 1\ngrid 8 4\nconv 1 1 E\nconv 2 1 E\nsens 1 1 opt S_NF nf\nsens 2 1 opt S_NO\npot P\ndisp D\nlamp vert L\n").unwrap();
    w.load("VAR n : INT; END_VAR n := 16#00FF + 2#101 + 8#17; D := n; L := n.%X0 AND n.%X1 AND NOT n.%X2 AND P.%X3; M1 := FALSE;").unwrap();
    w.set_run(true);
    w.set_analog(0, 8);
    secs(&mut w, 0.1);
    assert!(w.io("S_NF") && !w.io("S_NO"), "sans caisse : le contact inversé est à 1");
    assert_eq!(w.io_int("D"), 255 + 5 + 15);
    assert!(w.io("L"), "275 = 2#100010011 : bits 0 et 1 à 1, bit 2 à 0 ; P = 8 : bit 3 à 1");
}

#[test]
fn messages_d_erreur_v04() {
    let io = {
        let mut w = World::new();
        w.load_scene(SC_VF).unwrap();
        w.lay.io.iter().map(|d| (d.name.clone(), d.input, d.int)).collect::<Vec<_>>()
    };
    let e = |s: &str| compile(s, &io).unwrap_err();
    assert!(e("VF1_ETAT := 3;").contains("entrée"));
    assert!(e("VF1_CMD := TRUE;").contains("INT"));
    assert!(e("H_MARCHE := VF1_ETAT;").contains("BOOL"));
    assert!(e("H_MARCHE := VF1_ETAT.%X40;").contains("bit"));
    assert!(e("H_MARCHE := VF1_ETAT.%Y2;").contains("bit"));
    assert!(e("VF1_CMD := 16#ZZ;").contains("base"));
    assert!(e("VF1_CMD := 7#12;").contains("base"));
    assert!(e("VF1_CMD := 16#FFFFFFFFF;").contains("trop grand"));
    let s = |t: &str| Layout::parse(&format!("learnio-scene 1\ngrid 8 6\nconv 1 1 E\nconv 2 1 E\n{}", t)).unwrap_err();
    assert!(s("vfd 5 5 V").contains("convoyeur"));
    assert!(s("vfd 1 1 V\nvfd 2 1 W").contains("déjà un variateur"));
    assert!(s("vfd 1 1 V 5").contains("rampe"));
    assert!(s("vfd 1 1 UN_NOM_VRAIMENT_LONG").contains("trop long"));
    assert!(s("sens 1 1 las L nf").contains("capteur"));
    assert!(s("pot").contains("potentiomètre"));
    let l = Layout::parse("learnio-scene 1\ngrid 8 6\nconv 1 1 E\nconv 2 1 E\nconv 2 2 S\nvfd 2 1 VF\n").unwrap();
    let names: Vec<&str> = l.io.iter().map(|d| d.name.as_str()).collect();
    assert_eq!(names, vec!["VF_ETAT", "VF_VIT", "M1", "VF_CMD", "VF_CONS"], "le tronçon piloté n'a plus de moteur tout ou rien");
}

// ----- v0.5 -----

/// Un programme tel que l'éditeur GRAFCET l'écrit : étapes, transitions calculées avant l'évolution, actions.
const GRAF: &str = "VAR\n  X0, X1, X2 : BOOL;\n  G_INIT : BOOL;\n  F0_0, F1_0, F2_0 : BOOL;\n  T1_0 : TON;\nEND_VAR\n\
IF NOT G_INIT THEN X0 := TRUE; G_INIT := TRUE; END_IF;\n\
T1_0(IN := X1, PT := T#2000ms);\n\
F0_0 := X0 AND (BP_MARCHE);\nF1_0 := X1 AND T1_0.Q;\nF2_0 := X2 AND (NOT BP_MARCHE);\n\
IF F0_0 THEN X0 := FALSE; END_IF;\nIF F1_0 THEN X1 := FALSE; END_IF;\nIF F2_0 THEN X2 := FALSE; END_IF;\n\
IF F0_0 THEN X1 := TRUE; END_IF;\nIF F1_0 THEN X2 := TRUE; END_IF;\nIF F2_0 THEN X0 := TRUE; END_IF;\n\
M1 := X1;\nH1 := X1 OR X2;\n";

#[test]
fn grafcet_genere_une_etape_a_la_fois() {
    let mut w = World::new();
    w.load(GRAF).unwrap();
    w.set_run(true);
    secs(&mut w, 0.5);
    let steps = |w: &World| -> Vec<bool> {
        w.vars_dump().lines().take(3).map(|l| l.ends_with("\t1")).collect()
    };
    assert_eq!(steps(&w), vec![true, false, false], "étape initiale active");
    assert!(!w.io("M1"));
    press(&mut w, 0);
    secs(&mut w, 0.3);
    assert_eq!(steps(&w), vec![false, true, false]);
    assert!(w.io("M1") && w.io("H1"));
    secs(&mut w, 2.2);
    assert_eq!(steps(&w), vec![true, false, false], "après 2 s : E2, puis retour en E0 car le bouton est relâché");
    assert!(!w.io("M1"));
    // Remise à zéro : le GRAFCET repart de l'étape initiale
    press(&mut w, 0);
    secs(&mut w, 0.3);
    w.reset();
    w.set_run(true);
    secs(&mut w, 0.2);
    assert_eq!(steps(&w), vec![true, false, false]);
}

#[test]
fn beaucoup_de_variables_internes() {
    let mut src = String::from("VAR\n");
    for i in 0..120 {
        src.push_str(&format!("  ZZ{} : BOOL;\n", i));
    }
    src.push_str("END_VAR\nM1 := ZZ0;\n");
    let mut w = World::new();
    w.load(&src).unwrap();
    let mut more = String::new();
    for i in 120..4100 {
        more.push_str(&format!("  ZZ{} : BOOL;\n", i));
    }
    src = src.replacen("END_VAR", &format!("{}END_VAR", more), 1);
    assert!(w.load(&src).unwrap_err().contains("trop de variables"));
}

#[test]
fn objectifs_d_exercice() {
    let mut w = World::new();
    w.load_scene(SC_VF).unwrap();
    w.load(VF).unwrap();
    assert_eq!(w.load_goals("sorted >= 2\nlost = 0\nbin 0 carton >= 2\nbin 0 metal = 0\nseen H_MARCHE\nreach VF1_VIT 16000\n").unwrap(), "6 objectif(s)");
    assert_eq!(w.goals_dump(), "-010100");
    w.set_run(true);
    w.set_analog(0, 27648);
    press(&mut w, 0);
    secs(&mut w, 4.0);
    assert_eq!(w.goals_dump(), "-010111", "voyant vu et vitesse atteinte, pas encore de caisse au bac");
    secs(&mut w, 25.0);
    assert_eq!(w.goals_dump(), "-111111");
    // Un forçage annule tout jusqu'à la remise à zéro
    let i = w.io_index("H_MARCHE").unwrap();
    w.set_force(i, 2);
    assert_eq!(w.goals_dump(), "F000000");
    w.set_force(i, 0);
    assert_eq!(w.goals_dump(), "F000000");
    w.reset();
    assert_eq!(w.goals_dump(), "-010100");
    // Sans RUN, rien n'est validé
    w.set_run(false);
    secs(&mut w, 1.0);
    assert_eq!(w.goals_dump(), "-010100");
    // Erreurs
    for (bad, part) in [
        ("sorted > 2", "comparaison"),
        ("sorted >= beaucoup", "nombre"),
        ("sorted >= 2 3", "nombre"),
        ("bin 4 carton >= 1", "bac"),
        ("bin 0 bois >= 1", "matière"),
        ("seen RIEN", "inconnue"),
        ("seen VF1_VIT", "inconnue"),
        ("reach H_MARCHE 3", "inconnue"),
        ("reach VF1_VIT 99999999", "inconnue"),
        ("danse", "inconnu"),
        ("lost = 0\nlost = 0\nlost = 0\nlost = 0\nlost = 0\nlost = 0\nlost = 0\nlost = 0\nlost = 0", "trop"),
    ] {
        let e = w.load_goals(bad).unwrap_err();
        assert!(e.contains(part), "{} -> {}", bad, e);
    }
    assert!(w.load_goals(&"x".repeat(2000)).is_err());
    assert_eq!(w.load_goals("").unwrap(), "0 objectif(s)");
    assert_eq!(w.goals_dump(), "-");
    // Changer de scène retire les objectifs
    w.load_goals("lost = 0").unwrap();
    w.load_scene(SC_VIDE).unwrap();
    assert_eq!(w.goals_dump(), "-");
}

#[test]
fn export_scl_pour_tia() {
    let mut w = World::new();
    w.load_scene(SC_VF).unwrap();
    let t = w.export_scl(VF).unwrap();
    assert!(t.contains("FUNCTION_BLOCK \"LearnIO_Programme\"") && t.trim_end().ends_with("END_FUNCTION_BLOCK"));
    assert!(t.contains("      MARCHE : Bool;"));
    assert!(t.contains("IF \"BP_MARCHE\" THEN #MARCHE := TRUE; END_IF;"), "{}", t);
    assert!(t.contains("\"VF1_CMD\" := 16#04FE;"));
    assert!(t.contains("ELSIF #MARCHE AND NOT \"VF1_ETAT\".%X6 AND NOT \"VF1_ETAT\".%X3 THEN"));
    assert!(t.contains("\"VF1_CONS\" := \"POT1\" * 16384 / 27648;"));
    assert!(t.contains("//   VF1_ETAT") && t.contains("Int   %IW") && t.contains("//   BP_MARCHE") && t.contains("Bool  %I0.0"));
    assert!(t.contains("// 1. Le mot de commande"), "les commentaires du corps sont gardés");
    assert_eq!(t.matches("VAR").count() - t.matches("END_VAR").count(), 1, "un seul bloc VAR : {}", t);
    // Temporisation, front, minuscules, commentaire en bloc, durée
    let mut w = World::new();
    let src = "(* essai *)\nvar t : TON; f : R_TRIG; n : INT; end_var;\nt(IN := bp_marche, PT := T#500ms);\nf(CLK := t.Q);\nIF f.Q THEN n := n + 1; END_IF; // compte\nM1 := t.q AND n < 3;\n";
    w.load(src).unwrap();
    let t = w.export_scl(src).unwrap();
    assert!(t.contains("T {InstructionName := 'TON_TIME'; LibVersion := '1.0'} : TON_TIME;"));
    assert!(t.contains("F {InstructionName := 'R_TRIG'; LibVersion := '1.0'} : R_TRIG;"));
    assert!(t.contains("      N : Int;"), "un INT de Learn I/O est un Int de TIA (16 bits) : {}", t);
    assert!(t.contains("#T(IN := \"BP_MARCHE\", PT := T#500ms);"), "{}", t);
    assert!(t.contains("#F(CLK := #T.Q);"));
    assert!(t.contains("IF #F.Q THEN #N := #N + 1; END_IF; // compte"));
    assert!(t.contains("\"M1\" := #T.Q AND #N < 3;"));
    assert!(t.contains("(* essai *)"));
    // Un programme faux n'est pas exporté
    assert!(w.export_scl("M1 := ;").is_err());
    assert!(w.export_scl(&"M1 := TRUE;\n".repeat(41_000)).is_err());
}

// ----- v0.6 -----

fn section<'a>(file: &'a str, name: &str) -> &'a str {
    let tag = format!("--- {}\n", name);
    let s = file.find(&tag).unwrap_or_else(|| panic!("section {} absente", name)) + tag.len();
    let e = file[s..].find("\n--- ").map(|k| s + k + 1).unwrap_or(file.len());
    &file[s..e]
}

#[test]
fn exercices_la_solution_reussit_et_le_depart_non() {
    let files = [
        include_str!("../../docs/exercices/1.txt"),
        include_str!("../../docs/exercices/2.txt"),
        include_str!("../../docs/exercices/3.txt"),
        include_str!("../../docs/exercices/4.txt"),
        include_str!("../../docs/exercices/5.txt"),
        include_str!("../../docs/exercices/6.txt"),
        include_str!("../../docs/exercices/7.txt"),
        include_str!("../../docs/exercices/8.txt"),
        include_str!("../../docs/exercices/9.txt"),
        include_str!("../../docs/exercices/10.txt"),
    ];
    for (n, f) in files.iter().enumerate() {
        assert!(f.starts_with("titre: "), "exercice {}", n + 1);
        assert!(!section(f, "enonce").trim().is_empty());
        let goals: String = section(f, "objectifs").lines().map(|l| l.split('|').next().unwrap().trim().to_string() + "\n").collect();
        let n_goals = goals.lines().filter(|l| !l.is_empty()).count();
        assert!(section(f, "objectifs").lines().filter(|l| !l.trim().is_empty()).all(|l| l.split('|').count() == 2));
        let play = |prog: &str| -> String {
            let mut w = World::new();
            w.load_scene(section(f, "scene")).unwrap_or_else(|e| panic!("exercice {} : {}", n + 1, e));
            w.load(prog).unwrap_or_else(|e| panic!("exercice {} : {}", n + 1, e));
            w.load_goals(&goals).unwrap_or_else(|e| panic!("exercice {} : {}", n + 1, e));
            w.set_run(true);
            w.set_analog(0, 20000);
            secs(&mut w, 0.5);
            w.set_button(0, true); // on garde le doigt sur MARCHE (nécessaire à l'exercice 1)
            secs(&mut w, 30.0);
            // Exercices de sécurité : on ouvre la porte ou on enfonce l'arrêt d'urgence, puis on remet tout et on réarme.
            let safety: Vec<usize> = ["ARU", "PORTE"].iter().filter_map(|n| w.button_index(n)).collect();
            if !safety.is_empty() {
                w.set_button(0, false);
                for k in &safety { w.set_button(*k, true); }
                secs(&mut w, 2.0);
                for k in &safety { w.set_button(*k, false); }
                secs(&mut w, 0.5);
                if let Some(r) = w.button_index("BP_REARM") { w.set_button(r, true); secs(&mut w, 0.3); w.set_button(r, false); }
                w.set_button(0, true);
            }
            secs(&mut w, 60.0);
            w.goals_dump()
        };
        assert_eq!(play(section(f, "solution")), format!("-{}", "1".repeat(n_goals)), "exercice {} : la solution doit réussir", n + 1);
        assert!(play(section(f, "depart")).contains('0'), "exercice {} : le programme de départ ne doit pas réussir", n + 1);
    }
}

// ----- v0.8 -----

const SC_H: &str = include_str!("../../docs/modeles/hauteur.scene.txt");
const HAUT: &str = include_str!("../../docs/exemples/hauteur.txt");

#[test]
fn caisses_de_trois_tailles_et_cellules_a_trois_hauteurs() {
    let mut w = World::new();
    w.load_scene(SC_H).unwrap();
    // Sans programme de tri : on regarde seulement ce que voient les trois cellules superposées.
    w.load("M1 := TRUE;").unwrap();
    w.set_run(true);
    let (mut seen, mut combos) = ([false; 3], std::collections::BTreeSet::new());
    for _ in 0..12_000 {
        w.step(10.0);
        let (b, m, h) = (w.io("S_BAS"), w.io("S_MILIEU"), w.io("S_HAUT"));
        combos.insert((b, m, h));
        assert!(!m || b, "une cellule du milieu coupée sans celle du bas");
        assert!(!h || m, "une cellule du haut coupée sans celle du milieu");
        // La caisse sous les cellules a bien la taille annoncée
        if b {
            let under: Vec<u8> = w.sim.boxes.iter().filter(|c| (c.x - 5.5).abs() < 0.9 && (c.y - 3.5).abs() < 0.3).map(|c| c.size).collect();
            if under.len() == 1 {
                assert_eq!((m, h), (under[0] >= 1, under[0] >= 2));
                seen[under[0] as usize] = true;
            }
        }
    }
    assert_eq!(seen, [true, true, true], "les trois tailles sont passées");
    assert_eq!(combos.len(), 4, "rien, petite, moyenne, grande : {:?}", combos);
    // Le programme du modèle trie les grandes
    let mut w = World::new();
    w.load_scene(SC_H).unwrap();
    w.load(HAUT).unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 120.0);
    assert!(w.sim.bin_sizes[1][2] >= 3, "{:?}", w.sim.bin_sizes);
    assert_eq!((w.sim.bin_sizes[1][0], w.sim.bin_sizes[1][1], w.sim.bin_sizes[0][2], w.sim.lost), (0, 0, 0, 0), "{:?}", w.sim.bin_sizes);
    assert!(w.sim.bin_sizes[0][0] >= 1 && w.sim.bin_sizes[0][1] >= 1);
    // La taille voyage dans le tableau d'état avec la matière
    let codes: Vec<i32> = (0..24).map(|k| w.state[192 + k * 5 + 4] as i32).collect();
    assert!(codes.iter().all(|c| (0..6).contains(c)));
}

#[test]
fn tailles_fixes_metal_et_inductif_en_hauteur() {
    let sc = |size: &str, extra: &str| format!("learnio-scene 1\ngrid 8 4\nsrc 0 1 E metal {}\nconv 1 1 E\nconv 2 1 E\nconv 3 1 E\nbin 4 1\nsens 2 1 ind I_BAS\nsens 2 1 ind I_HAUT haut nf\n{}", size, extra);
    for (size, idx, high) in [("petit", 0usize, false), ("moyen", 1, false), ("grand", 2, true), ("", 1, false)] {
        let mut w = World::new();
        w.load_scene(&sc(size, "")).unwrap();
        w.load("M1 := TRUE;").unwrap();
        w.set_run(true);
        let (mut low_seen, mut high_seen) = (false, false);
        for _ in 0..3000 {
            w.step(10.0);
            low_seen |= w.io("I_BAS");
            high_seen |= !w.io("I_HAUT"); // contact inversé : à 0 quand il voit
        }
        assert!(low_seen, "taille {}", size);
        assert_eq!(high_seen, high, "taille {}", size);
        assert!(w.sim.bin_sizes[0][idx] >= 3 && w.sim.bin_sizes[0].iter().sum::<u32>() == w.sim.bin_sizes[0][idx]);
        assert_eq!(w.sim.bins[0][0], 0, "tout est en métal");
    }
    let e = |t: &str| Layout::parse(t).unwrap_err();
    assert!(e(&sc("enorme", "")).contains("taille"));
    assert!(e(&sc("grand trop", "")).contains("trop"));
    assert!(e(&sc("", "sens 2 1 opt X\n")).contains("déjà un capteur à cette hauteur"));
    assert!(e(&sc("", "sens 2 1 opt X haut\n")).contains("déjà un capteur à cette hauteur"));
    assert!(e(&sc("", "sens 3 1 opt X haut milieu\n")).contains("un capteur s'écrit"));
    assert!(e(&sc("", "sens 3 1 opt X nf nf\n")).contains("un capteur s'écrit"));
    assert!(e(&sc("", "sens 3 1 las X haut\n")).contains("un capteur s'écrit"));
    assert!(e(&sc("", "sens 3 1 opt X tres_haut\n")).contains("un capteur s'écrit"));
    Layout::parse(&sc("", "sens 2 1 opt X milieu\nsens 3 1 opt Y nf haut\nsens 3 1 opt Z bas nf\n")).unwrap();
    // Objectifs par taille
    let mut w = World::new();
    w.load_scene(SC_H).unwrap();
    assert!(w.load_goals("bin 1 grand >= 2\nbin 0 petit = 0\nbin 0 moyen <= 3").is_ok());
    assert!(w.load_goals("bin 1 geant >= 2").unwrap_err().contains("taille"));
}

#[test]
fn renommer_des_variables_dans_le_programme() {
    use learnio_core::export::rename_idents;
    let p = |a: &str, b: &str| (a.to_string(), b.to_string());
    let src = "// S1 reste dans ce commentaire\n(* S1 aussi *)\nVAR t : TON; END_VAR\nt(IN := s1 AND V1_RENTRE, PT := T#500ms);\nM1 := t.Q AND S1 AND NOT S10;\nH1 := VF1_ETAT.%X3; n := 16#00S1;\n";
    let (out, n) = rename_idents(src, &[p("S1", "ENTREE")]).unwrap();
    assert_eq!(n, 2);
    assert!(out.contains("// S1 reste dans ce commentaire") && out.contains("(* S1 aussi *)"));
    assert!(out.contains("t(IN := ENTREE AND V1_RENTRE, PT := T#500ms);") && out.contains("M1 := t.Q AND ENTREE AND NOT S10;"));
    // Vérin : le nom et ses deux fins de course ensemble
    let (out, _) = rename_idents(src, &[p("V1", "VERIN"), p("V1_RENTRE", "VERIN_RENTRE"), p("V1_SORTI", "VERIN_SORTI")]).unwrap();
    assert!(out.contains("s1 AND VERIN_RENTRE"));
    // Membres et bits jamais renommés
    let (out, _) = rename_idents("X := T1.Q AND W.%X3;", &[p("Q", "QQ"), p("X3", "Y")]).unwrap();
    assert_eq!(out, "X := T1.Q AND W.%X3;");
    // Échanger deux noms
    let (out, _) = rename_idents("A := B; B := A;", &[p("A", "B"), p("B", "A")]).unwrap();
    assert_eq!(out, "B := A; A := B;");
    // Conflits et noms invalides
    assert!(rename_idents("M1 := S1 AND S2;", &[p("S1", "S2")]).unwrap_err().contains("déjà utilisé"));
    assert!(rename_idents("M1 := S1;", &[p("S1", "IF")]).is_err());
    assert!(rename_idents("M1 := S1;", &[p("S1", "1ABC")]).is_err());
    assert!(rename_idents("M1 := S1;", &[p("S1", "a")]).is_err(), "les noms arrivent en majuscules");
    assert!(rename_idents(&"x".repeat(500_000), &[p("S1", "S2")]).is_err());
    // Le programme renommé se compile avec la scène renommée
    let mut w = World::new();
    w.load_scene(&include_str!("../../docs/modeles/tri.scene.txt").replace(" S2", " CAPTEUR_VERIN")).unwrap();
    let (t, _) = rename_idents(TRI, &[p("S2", "CAPTEUR_VERIN")]).unwrap();
    w.load(&t).unwrap();
    // N'importe quel texte : jamais de plantage, et le nombre de remplacements reste cohérent
    let mut seed: u32 = 7;
    let bits = ["S1", "s1", "S1_", ".", "%", "T#", "16#", "//", "(*", "*)", "\n", " ", ";", "é", "X"];
    for _ in 0..3000 {
        let mut t = String::new();
        for _ in 0..30 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            t.push_str(bits[(seed >> 8) as usize % bits.len()]);
        }
        if let Ok((o, k)) = rename_idents(&t, &[p("S1", "ABCD")]) {
            assert!(o.len() <= t.len() + k * 2);
        }
    }
}

// ----- v0.10 : citernes -----

const SC_CIT: &str = include_str!("../../docs/modeles/citerne.scene.txt");
const CIT: &str = include_str!("../../docs/exemples/citerne.txt");

#[test]
fn citerne_entrees_sorties_et_remplissage() {
    let mut w = World::new();
    w.load_scene("learnio-scene 1\ngrid 8 6\ntank 2 2 C\n").unwrap();
    let names: Vec<String> = w.lay.io.iter().map(|d| format!("{}{}{}", if d.input { "I:" } else { "Q:" }, d.name, if d.int { "#" } else { "" })).collect();
    assert_eq!(names.join(" "), "I:C_NB I:C_NH I:C_NIV# Q:C_VE Q:C_VS");
    // Vanne d'entrée ouverte : 50 l/s, la sonde basse à 10 % (2 s), la haute à 90 % (18 s), plein à 20 s, puis débordement
    w.load("C_VE := TRUE;").unwrap();
    w.set_run(true);
    secs(&mut w, 1.0);
    assert!(!w.io("C_NB") && w.io_int("C_NIV") > 1000);
    secs(&mut w, 2.0);
    assert!(w.io("C_NB") && !w.io("C_NH"));
    secs(&mut w, 16.0);
    assert!(w.io("C_NH"));
    w.load_goals("overflow = 0\n").unwrap();
    assert_eq!(w.goals_dump(), "-1");
    secs(&mut w, 3.0);
    assert_eq!(w.io_int("C_NIV"), 27648, "plein");
    assert!(w.goals_dump().ends_with('0'), "débordement compté");
    assert!(w.state[10] > 50.0, "litres débordés dans l'état : {}", w.state[10]);
    // Vidange seule : 35 l/s
    w.load("C_VS := TRUE;").unwrap();
    secs(&mut w, 10.0);
    let niv = w.io_int("C_NIV");
    assert!((17000..19000).contains(&niv), "1000 - 350 litres = 65 % : {}", niv);
    secs(&mut w, 30.0);
    assert_eq!(w.io_int("C_NIV"), 0, "vide, sans passer sous zéro");
    // À l'arrêt de l'automate, les vannes se ferment
    w.set_run(false);
    secs(&mut w, 1.0);
    assert_eq!(w.state[w.state.len() - 20 + 1], 0.0);
}

#[test]
fn citerne_proportionnelle_pompe_et_pannes() {
    let mut w = World::new();
    w.load_scene("learnio-scene 1\ngrid 8 6\ntank 2 2 R prop pompe\n").unwrap();
    let names: Vec<String> = w.lay.io.iter().map(|d| format!("{}{}", d.name, if d.int { "#" } else { "" })).collect();
    assert_eq!(names.join(" "), "R_NB R_NH R_NIV# R_VE# R_VS# R_P");
    // Vanne à moitié ouverte : 25 l/s
    w.load("R_VE := 13824;").unwrap();
    w.set_run(true);
    secs(&mut w, 10.0);
    let niv = w.io_int("R_NIV");
    assert!((6600..7300).contains(&niv), "250 litres = 25 % : {}", niv);
    // Vanne de sortie ouverte mais pompe arrêtée : rien ne sort
    w.load("R_VS := 27648;").unwrap();
    secs(&mut w, 0.1); // le programme rechargé repart d'une mémoire vide : on relit les entrées
    let before = w.io_int("R_NIV");
    secs(&mut w, 3.0);
    assert!((w.io_int("R_NIV") - before).abs() < 30);
    // Pompe : ça se vide, puis la pompe tourne à sec
    w.load("R_VS := 27648; R_P := TRUE;").unwrap();
    w.load_goals("dry = 0\n").unwrap();
    secs(&mut w, 12.0);
    assert_eq!(w.io_int("R_NIV"), 0);
    assert_eq!(w.goals_dump(), "-0", "pompe à sec comptée");
    // Panne : vanne d'entrée bloquée fermée
    w.reset();
    w.load("R_VE := 27648;").unwrap();
    let ve = w.io_index("R_VE").unwrap();
    w.set_fault(ve, 1);
    w.set_run(true);
    secs(&mut w, 3.0);
    assert_eq!(w.io_int("R_NIV"), 0, "vanne en panne : rien n'entre");
    assert_eq!(w.io_int("R_VE"), 27648, "la sortie de l'automate reste visible");
    // Sonde haute collée à 1
    let nh = w.io_index("R_NH").unwrap();
    w.set_fault(nh, 2);
    secs(&mut w, 0.1);
    assert!(w.io("R_NH"));
}

#[test]
fn citerne_modele_exemple_et_erreurs() {
    let mut w = World::new();
    w.load_scene(SC_CIT).unwrap();
    w.load(CIT).unwrap();
    w.load_goals("overflow = 0\ndry = 0\n").unwrap();
    w.set_run(true);
    w.set_analog(0, 13824); // consigne 50 %
    press(&mut w, 0);
    secs(&mut w, 120.0);
    assert_eq!(w.goals_dump(), "-11", "ni débordement ni pompe à sec");
    let cuve = w.io_int("CUVE_NIV");
    assert!(cuve > 2700, "la cuve garde du liquide : {}", cuve);
    let res = w.io_int("RESERVE_NIV");
    assert!((9000..15500).contains(&res), "la réserve suit la consigne de 50 % : {}", res);
    // Erreurs de scène
    let e = |src: &str| World::new().load_scene(src).unwrap_err();
    assert!(e("learnio-scene 1\ngrid 8 6\ntank 2 2 C bof\n").contains("une citerne s'écrit"));
    assert!(e("learnio-scene 1\ngrid 8 6\ntank 2 2 C\nconv 2 2 E\n").contains("déjà une pièce"));
    assert!(e("learnio-scene 1\ngrid 8 6\ntank 2 2 C\nbtn vert C_VE\n").contains("déjà utilisé"));
    assert!(e("learnio-scene 1\ngrid 8 6\ntank 0 0 A\ntank 1 0 B\ntank 2 0 C\ntank 3 0 D\ntank 4 0 E\n").contains("trop de citernes"));
    // Grande usine : jusqu'à 24 × 16 cases
    assert!(World::new().load_scene("learnio-scene 1\ngrid 24 16\nconv 23 15 E\n").is_ok());
    assert!(World::new().load_scene("learnio-scene 1\ngrid 25 16\n").is_err());
    // Une caisse qui arrive sur une citerne tombe
    let mut w = World::new();
    w.load_scene("learnio-scene 1\ngrid 8 6\nsrc 0 2 E carton\nconv 1 2 E M1\ntank 2 2 C\n").unwrap();
    w.load("M1 := TRUE;").unwrap();
    w.set_run(true);
    secs(&mut w, 5.0);
    assert!(w.sim.lost >= 1);
}

// ----- v0.11 : compteurs, TOF, F_TRIG -----

#[test]
fn compteurs_tof_et_front_descendant() {
    let mut w = World::new();
    let src = "VAR c : CTU; d : CTD; t : TOF; f : F_TRIG; n : INT; END_VAR\n\
        c(CU := BP_MARCHE, R := BP_ARRET, PV := 3);\n\
        d(CD := BP_MARCHE, LD := BP_ARRET, PV := 2);\n\
        t(IN := BP_MARCHE, PT := T#500ms);\n\
        f(CLK := BP_MARCHE);\n\
        IF f.Q THEN n := n + 1; END_IF;\n\
        M1 := c.Q; V1 := d.Q; H1 := t.Q;\n";
    w.load(src).unwrap();
    w.set_run(true);
    secs(&mut w, 0.1);
    let (bm, ba) = (w.io_index("BP_MARCHE").map(|_| 0).unwrap(), 1);
    // BP_MARCHE est le bouton 0, BP_ARRET le bouton 1 dans la scène par défaut
    assert!(!w.io("M1") && !w.io("H1"));
    w.set_button(bm, true);
    secs(&mut w, 0.05);
    assert!(w.io("H1"), "TOF : à 1 tout de suite");
    w.set_button(bm, false);
    secs(&mut w, 0.3);
    assert!(w.io("H1"), "TOF : reste à 1 pendant PT");
    secs(&mut w, 0.3);
    assert!(!w.io("H1"), "TOF : retombe après PT");
    press(&mut w, bm);
    secs(&mut w, 0.1);
    assert!(w.io("V1"), "CTD : 0 - 2 appuis <= 0");
    press(&mut w, bm);
    secs(&mut w, 0.1);
    assert!(w.io("M1"), "CTU : 3 appuis = PV {}", w.vars_dump());
    assert!(w.vars_dump().contains("C\tCTU\tQ=1 CV=3"), "{}", w.vars_dump());
    assert!(w.vars_dump().contains("N\tINT\t3"), "F_TRIG : un front par relâchement");
    // Remise à zéro du compteur, chargement du décompteur
    press(&mut w, ba);
    assert!(!w.io("M1") && !w.io("V1"));
    assert!(w.vars_dump().contains("D\tCTD\tQ=0 CV=2"));
    // Ladder et export
    let l = w.ladder_json();
    assert!(l.contains("\"t\":\"CTU\"") && l.contains("\"cv\":0") && l.contains("\"r\":\"BP_ARRET\"") && l.contains("\"t\":\"TOF\"") && l.contains("\"t\":\"F_TRIG\""), "{}", l);
    let t = w.export_scl(src).unwrap();
    assert!(t.contains(": CTU_INT;") && t.contains(": CTD_INT;") && t.contains(": TOF_TIME;") && t.contains(": F_TRIG;"));
    assert!(t.contains("#C(CU := \"BP_MARCHE\", R := \"BP_ARRET\", PV := 3);"), "{}", t);
    // Erreurs
    let e = |s: &str| World::new().load(s).unwrap_err();
    assert!(e("VAR c : CTU; END_VAR c(CU := BP_MARCHE);").contains("un CTU a besoin de CU et PV"));
    assert!(e("VAR c : CTU; END_VAR c(CU := 3, PV := 3);").contains("CU attend une valeur vraie/fausse"));
    assert!(e("VAR c : CTU; END_VAR c(CU := BP_MARCHE, PV := TRUE);").contains("PV attend un nombre"));
    assert!(e("VAR c : CTU; END_VAR c(CU := BP_MARCHE, PV := 3, IN := TRUE);").contains("un CTU accepte CU, R, PV"));
    assert!(e("VAR c : CTU; END_VAR M1 := c.ET > 1;").contains("un compteur donne .Q"));
    assert!(e("VAR c : CTU; END_VAR c := 1;").contains("est un bloc"));
    let _ = ba;
}

// ----- v0.12 : arrivées réglables, convoyeur en hauteur, ascenseur, table tournante, palettiseur, balance, lecteur de code -----

fn on_belt(w: &World) -> usize {
    w.sim.boxes.iter().filter(|b| b.state == learnio_core::scene::BoxState::On).count()
}

#[test]
fn arrivees_cadence_maximum_commande_et_bouton() {
    let mut w = World::new();
    w.load_scene("learnio-scene 1\ngrid 12 4\nsrc 0 1 E carton cadence 3000 max 2 nom ARR\nconv 1 1 E M1\nconv 2 1 E\nconv 3 1 E\nconv 4 1 E\nconv 5 1 E\nconv 6 1 E\nconv 7 1 E\nbin 8 1\n").unwrap();
    assert!(w.io_index("ARR").is_some());
    w.load("M1 := TRUE; ARR := TRUE;").unwrap();
    w.set_run(true);
    secs(&mut w, 2.0);
    assert_eq!(w.sim.src_count[0], 1, "première caisse après 0,5 s");
    secs(&mut w, 2.0);
    assert_eq!(w.sim.src_count[0], 1, "cadence de 3 s");
    secs(&mut w, 2.0);
    assert_eq!(w.sim.src_count[0], 2);
    secs(&mut w, 10.0);
    assert_eq!(w.sim.src_count[0], 2, "maximum de 2");
    // Réglage en marche : plus de maximum, cadence 1 s
    assert!(w.set_source(0, 1000, 0, 0));
    assert!(!w.set_source(0, 50, 0, 0), "cadence trop courte refusée");
    assert!(!w.set_source(5, 1000, 0, 0));
    secs(&mut w, 3.5);
    assert!(w.sim.src_count[0] >= 4);
    // L'automate coupe l'arrivée
    w.load("M1 := TRUE; ARR := FALSE;").unwrap();
    let n = w.sim.src_count[0];
    secs(&mut w, 5.0);
    assert_eq!(w.sim.src_count[0], n);
    // Bouton du pupitre : une caisse quand même
    let before = w.sim.bins[0][0] + on_belt(&w) as u32;
    w.drop_box(0);
    secs(&mut w, 0.5);
    assert_eq!(w.sim.bins[0][0] + on_belt(&w) as u32, before + 1);
    assert!(World::new().load_scene("learnio-scene 1\ngrid 8 4\nsrc 0 1 E carton cadence 10\n").unwrap_err().contains("cadence"));
    assert!(World::new().load_scene("learnio-scene 1\ngrid 8 4\nsrc 0 1 E carton grand cadence 2000 hasard 1000 max 5 nom A\nconv 1 1 E\n").is_ok());
}

#[test]
fn ascenseur_et_convoyeur_en_hauteur() {
    let mut w = World::new();
    // Sol → ascenseur → convoyeur en hauteur → bac
    w.load_scene("learnio-scene 1\ngrid 10 4\nsrc 0 1 E carton max 1\nconv 1 1 E M1\nconv 2 1 E\nlift 3 1 E L1\nconv 4 1 E M2 haut\nconv 5 1 E haut\nbin 6 1\n").unwrap();
    let names: Vec<String> = w.lay.io.iter().map(|d| d.name.clone()).collect();
    assert!(names.contains(&"L1_BAS".to_string()) && names.contains(&"L1_MONTE".to_string()) && names.contains(&"L1_M".to_string()));
    // Ascenseur en haut : la caisse attend en bas, devant
    w.load("M1 := TRUE; M2 := TRUE; L1_MONTE := TRUE; L1_M := TRUE;").unwrap();
    w.set_run(true);
    secs(&mut w, 6.0);
    assert!(w.io("L1_HAUT"));
    assert_eq!(w.sim.lost, 0);
    let b = w.sim.boxes[0];
    assert!(b.x < 3.0 && b.x > 2.0, "caisse bloquée devant l'ascenseur pas au bon niveau : {}", b.x);
    // Programme : descend chercher la caisse, monte, l'envoie sur le convoyeur du haut
    w.load("VAR monte : BOOL; END_VAR\nM1 := TRUE; M2 := TRUE;\nIF L1_BAS AND S_IN THEN monte := TRUE; END_IF;\nL1_MONTE := monte; L1_M := L1_BAS OR L1_HAUT;").unwrap_err();
    w.load_scene("learnio-scene 1\ngrid 10 4\nsrc 0 1 E carton max 1\nconv 1 1 E M1\nconv 2 1 E\nlift 3 1 E L1\nsens 2 1 opt S_IN\nconv 4 1 E M2 haut\nconv 5 1 E haut\nsens 5 1 opt S_HAUT\nbin 6 1\n").unwrap();
    w.load("VAR monte : BOOL; t : TON; END_VAR\nM1 := TRUE; M2 := TRUE;\nt(IN := L1_BAS AND NOT S_IN, PT := T#1500ms);\nIF t.Q THEN monte := TRUE; END_IF;\nL1_MONTE := monte; L1_M := L1_BAS OR L1_HAUT;").unwrap();
    w.set_run(true);
    let mut seen_high = false;
    for _ in 0..120 {
        secs(&mut w, 0.1);
        if w.io("S_HAUT") {
            seen_high = true;
            let on: Vec<(f32, f32)> = w.sim.boxes.iter().filter(|b| b.state == learnio_core::scene::BoxState::On).map(|b| (b.x, b.z)).collect();
            assert!(on.iter().all(|b| b.0 < 5.0 || b.1 > 2.0), "caisse portée en hauteur : {:?}", on);
        }
    }
    assert!(seen_high, "la caisse est passée sur le convoyeur du haut");
    assert_eq!(w.sim.bins[0][0], 1);
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn table_tournante_palettiseur_balance_lecteur() {
    let mut w = World::new();
    w.load_scene("learnio-scene 1\ngrid 8 8\nsrc 0 1 E metal grand\nconv 1 1 E M1\nsens 1 1 bal POIDS\nconv 2 1 E\nsens 2 1 code CODE\nturn 3 1 E T1\nconv 3 2 S M2\npal 3 3 P1\n").unwrap();
    w.load("M1 := TRUE; M2 := TRUE; T1_M := TRUE; T1_TOURNE := T1_A AND FALSE OR T1_B OR S0;").unwrap_err();
    w.load("VAR tourne : BOOL; END_VAR\nM1 := TRUE; M2 := TRUE;\nIF CODE > 0 THEN tourne := TRUE; END_IF;\nT1_TOURNE := tourne; T1_M := T1_B;\nP1_EVAC := P1_PLEINE;").unwrap();
    w.load_goals("pallets >= 1\nlost = 0\n").unwrap();
    w.set_run(true);
    let (mut wmax, mut cmax) = (0, 0);
    for _ in 0..300 {
        secs(&mut w, 0.1);
        wmax = wmax.max(w.io_int("POIDS"));
        cmax = cmax.max(w.io_int("CODE"));
    }
    assert_eq!(wmax, 16000, "une grande caisse en métal pèse 16 kg");
    assert!((1..=3).contains(&cmax));
    assert!(w.io("T1_B"), "la table a tourné");
    assert_eq!(w.goals_dump(), "-11", "palette pleine évacuée, rien de perdu");
    assert!(w.state[12] >= 1.0);
    // Palette pleine sans évacuation : les caisses attendent, rien ne tombe
    w.load("VAR tourne : BOOL; END_VAR\nM1 := TRUE; M2 := TRUE;\nIF CODE > 0 THEN tourne := TRUE; END_IF;\nT1_TOURNE := tourne; T1_M := T1_B;").unwrap();
    w.reset();
    w.set_run(true);
    secs(&mut w, 40.0);
    assert!(w.io("P1_PLEINE") && w.io_int("P1_N") == 4);
    assert_eq!(w.sim.lost, 0);
    // Erreurs
    let e = |s: &str| World::new().load_scene(s).unwrap_err();
    assert!(e("learnio-scene 1\ngrid 8 4\nconv 1 1 E\nsens 1 1 bal B nf\n").contains("type"));
    assert!(e("learnio-scene 1\ngrid 8 4\nturn 1 1 E\n").contains("table tournante"));
    assert!(e("learnio-scene 1\ngrid 8 4\npal 1 1 P\nbtn vert P_EVAC\n").contains("déjà utilisé"));
}

#[test]
fn modele_machines_trie_sans_rien_perdre() {
    let mut w = World::new();
    w.load_scene(include_str!("../../docs/modeles/machines.scene.txt")).unwrap();
    w.load(include_str!("../../docs/exemples/machines.txt")).unwrap();
    w.load_goals("pallets >= 1\nlost = 0\n").unwrap();
    w.set_run(true);
    press(&mut w, 0);
    secs(&mut w, 150.0);
    assert_eq!(w.goals_dump(), "-11", "palettes : {}, perdues : {}, bac : {:?}", w.sim.pallets, w.sim.lost, w.sim.bins);
    assert!(w.sim.bins[0][0] >= 3, "caisses montées par l'ascenseur jusqu'au bac : {:?}", w.sim.bins);
    // Pas de blocage à la longue (avant : arrêt après une minute, caisses collées devant l'ascenseur)
    let (b0, p0) = (w.sim.bins[0][0], w.sim.pallets);
    secs(&mut w, 150.0);
    assert!(w.sim.bins[0][0] >= b0 + 5 && w.sim.pallets > p0, "l'usine s'est arrêtée : bac {} → {}, palettes {} → {}", b0, w.sim.bins[0][0], p0, w.sim.pallets);
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn capteurs_par_etage_et_capteur_sur_ascenseur() {
    let mut w = World::new();
    // Capteur de présence sur l'ascenseur ; laser au sol sous le convoyeur en hauteur
    w.load_scene("learnio-scene 1\ngrid 10 4\nsrc 0 1 E carton max 1\nconv 1 1 E M1\nconv 2 1 E\nlift 3 1 E L1\nsens 3 1 opt S_L\nconv 4 1 E M2 haut\nconv 5 1 E haut\nbin 6 1\n").unwrap();
    assert!(w.load_scene("learnio-scene 1\ngrid 10 4\nlift 3 1 E L1\nsens 3 1 las X\n").is_err(), "un laser sur l'ascenseur est refusé");
    // L'ascenseur monte dès qu'une caisse est sur la plate-forme : le capteur suffit. En haut, il attend qu'elle soit sortie.
    w.load("VAR m : BOOL; t : TON; END_VAR\nM1 := TRUE; M2 := TRUE;\nIF S_L AND L1_BAS THEN m := TRUE; END_IF;\nt(IN := L1_HAUT AND NOT S_L, PT := T#600ms);\nIF t.Q THEN m := FALSE; END_IF;\nL1_MONTE := m; L1_M := (L1_BAS AND NOT S_L) OR L1_HAUT;").unwrap();
    w.set_run(true);
    // Pendant la montée, la caisse reste où elle était sur le plateau (au quart, là où la cellule l'a vue) : elle n'est
    // plus ramenée d'un coup au centre. Et d'un cycle à l'autre, elle n'avance jamais plus que la bande (1,2 cm).
    let (mut still, mut seen, mut jump) = (true, false, 0.0f32);
    let mut at: Option<f32> = None;
    let mut last: Option<(f32, f32)> = None;
    for _ in 0..1500 {
        w.step(10.0);
        if w.io("S_L") {
            seen = true;
        }
        let p = w.sim.lift_pos[0];
        let on: Vec<_> = w.sim.boxes.iter().filter(|b| b.state == learnio_core::scene::BoxState::On).collect();
        if let (Some(b), Some(l)) = (on.first(), last) {
            jump = jump.max((b.x - l.0).abs().max((b.y - l.1).abs()));
        }
        last = on.first().map(|b| (b.x, b.y));
        if p > 0.01 && p < 0.99 {
            for b in on.iter().filter(|b| b.x >= 3.0 && b.x < 4.0) {
                still &= (b.x - *at.get_or_insert(b.x)).abs() < 0.001 && (b.x - 3.5).abs() < 0.27;
            }
        }
    }
    assert!(seen, "le capteur de l'ascenseur voit la caisse");
    assert!(still && at.is_some(), "caisse immobile sur le plateau pendant la montée : {:?}", at);
    assert!(jump < 0.02, "saut de {} m en un cycle", jump);
    assert_eq!(w.sim.bins[0][0], 1);
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn laser_et_arrivee_ignorent_l_etage_du_dessus() {
    let mut w = World::new();
    // Ligne du haut au-dessus d'une ligne au sol, côte à côte en x : le laser du sol regarde vers l'est
    w.load_scene("learnio-scene 1\ngrid 10 4\nconv 1 1 E M1\nsens 1 1 las L\nconv 2 1 E haut\nconv 3 1 E haut\nbin 4 1\n").unwrap();
    let mut b = w_box();
    b.x = 2.5;
    b.y = 1.5;
    b.z = learnio_core::scene::DECK0 + learnio_core::scene::DECK_UP;
    w.sim.boxes.push(b);
    w.load("M1 := FALSE;").unwrap();
    w.set_run(true);
    secs(&mut w, 0.1);
    assert_eq!(w.io_int("L"), 27648, "le laser au sol ne voit pas la caisse du dessus");
}

fn w_box() -> learnio_core::scene::Crate {
    let mut w = World::new();
    w.load_scene("learnio-scene 1\ngrid 4 4\nsrc 0 0 E carton\nconv 1 0 E M1\n").unwrap();
    secs(&mut w, 1.0);
    w.sim.boxes[0]
}

#[test]
fn table_de_forcage_modifier_et_maintenir() {
    let mut w = World::new();
    w.load_scene(include_str!("../../docs/modeles/tri.scene.txt")).unwrap();
    w.load("VAR m : BOOL; n : INT; c : CTU; t : TON; END_VAR\nn := n + 1;\nc(CU := FALSE, PV := 5);\nt(IN := FALSE, PT := T#1s);\nH1 := m;").unwrap();
    w.set_run(true);
    secs(&mut w, 0.1);
    // Une fois : le programme reprend la main au cycle suivant
    w.write_var("n", "-100", false).unwrap();
    assert!(w.vars_dump().contains("n\tINT\t-100") || w.vars_dump().contains("N\tINT\t-100"));
    secs(&mut w, 0.05);
    assert!(!w.vars_dump().contains("-100"));
    // Maintenu : réécrit à chaque cycle
    w.write_var("M", "TRUE", true).unwrap();
    secs(&mut w, 0.2);
    assert!(w.io("H1"));
    assert_eq!(w.holds_dump().trim(), "M");
    w.release_var("m");
    assert!(w.holds_dump().is_empty());
    w.write_var("c.CV", "4", false).unwrap();
    assert!(w.vars_dump().contains("CV=4"));
    // Refus : sorties, blocs, types, bornes, noms inconnus
    for (n, v) in [("H1", "1"), ("t", "1"), ("t.ET", "5"), ("c", "1"), ("m", "2"), ("n", "40000"), ("n", "abc"), ("inconnu", "1"), ("c.Q", "1")] {
        assert!(w.write_var(n, v, false).is_err(), "{} = {} doit être refusé", n, v);
    }
    // Remise à zéro et rechargement : plus rien de maintenu
    w.write_var("m", "1", true).unwrap();
    w.reset();
    assert!(w.holds_dump().is_empty());
}
