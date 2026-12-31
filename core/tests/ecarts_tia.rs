// 0.25.0 : quatre écarts avec TIA Portal corrigés dans le cœur.
//  - un INT tient sur 16 bits (DINT et TIME sur 32) ;
//  - les variables temporaires (VAR_TEMP) repartent de zéro à chaque appel ;
//  - une temporisation mesure le temps réel entre deux appels (deux appels dans un cycle ne la font pas aller deux fois plus vite) ;
//  - durées composées (T#1m30s), messages clairs pour CASE, FOR, WHILE.
use learnio_core::world::World;

/// Charge un programme sur l'usine par défaut (BP_MARCHE = bouton 0, BP_ARRET = bouton 1) et le met en marche.
fn charge(prog: &str) -> World {
    let mut w = World::new();
    w.load(prog).unwrap_or_else(|e| panic!("programme refusé : {}", e));
    w.set_run(true);
    w
}
fn v(w: &World, n: &str) -> i32 {
    w.value_of(n).unwrap_or_else(|| panic!("{} absent", n))
}
fn refus(prog: &str) -> String {
    World::new().load(prog).expect_err("ce programme aurait dû être refusé")
}

#[test]
fn un_int_tient_sur_16_bits() {
    let mut w = charge(
        "VAR\n a : INT; b : INT; c : INT; d : DINT; e : DINT; f : INT; g : INT; t : TIME;\nEND_VAR\n\
         a := 30000;\n b := a + a;\n c := 32767 + 1;\n d := 100000 * 3;\n e := a + a;\n f := -32768 - 1;\n g := a * 2 / 3;\n t := T#40s;\n",
    );
    w.step(10.0);
    assert_eq!(v(&w, "B"), -5536, "30000 + 30000 rangé dans un INT fait le tour, comme dans TIA");
    assert_eq!(v(&w, "C"), -32768, "32767 + 1");
    assert_eq!(v(&w, "F"), 32767, "-32768 - 1");
    assert_eq!(v(&w, "D"), 300_000, "un DINT garde 32 bits");
    assert_eq!(v(&w, "E"), 60_000, "le calcul se fait sur 32 bits : rangé dans un DINT, il est entier");
    assert_eq!(v(&w, "G"), 20_000, "30000 * 2 / 3 : le calcul intermédiaire ne déborde pas");
    assert_eq!(v(&w, "T"), 40_000, "une durée TIME garde 32 bits (40 s = 40000 ms)");
    assert!(w.error.is_none(), "aucun arrêt : {:?}", w.error);
}

#[test]
fn mise_a_l_echelle_toujours_juste() {
    // Le calcul classique d'une mise à l'échelle dépasse 16 bits en cours de route : il doit rester juste.
    let mut w = charge("VAR\n mesure : INT; vitesse : INT;\nEND_VAR\n mesure := 27648;\n vitesse := mesure * 16384 / 27648;\n");
    w.step(10.0);
    assert_eq!(v(&w, "VITESSE"), 16384);
}

#[test]
fn table_de_forcage_un_dint_accepte_une_grande_valeur() {
    let mut w = charge("VAR\n n : INT; d : DINT;\nEND_VAR\n");
    w.step(10.0);
    assert!(w.write_var("D", "100000", false).is_ok());
    assert!(w.write_var("N", "100000", false).is_err(), "un INT reste limité à 16 bits dans la table de forçage");
    assert_eq!(v(&w, "D"), 100_000);
    assert!(w.vars_dump().contains("D\tDINT\t100000"), "{}", w.vars_dump());
    assert!(w.vars_dump().contains("N\tINT\t0"), "{}", w.vars_dump());
}

const BLOCS: &str = r#"
VAR
  n0 : INT; n1 : INT; r0 : INT; r1 : INT;
  ca : "Cumul";
END_VAR

FUNCTION "Double" : Void
VAR_INPUT a : INT; END_VAR
VAR_OUTPUT r : INT; END_VAR
VAR_TEMP t : INT; vu : BOOL; END_VAR
BEGIN
  IF NOT #vu THEN #t := #t + #a; END_IF;
  #vu := TRUE;
  #r := #t * 2;
END_FUNCTION

FUNCTION_BLOCK "Cumul"
VAR_OUTPUT total : INT; END_VAR
VAR cv : INT; END_VAR
VAR_TEMP pas : INT; END_VAR
BEGIN
  #pas := #pas + 1;
  #cv := #cv + #pas;
  #total := #cv;
END_FUNCTION_BLOCK

ORGANIZATION_BLOCK "Main"
VAR_TEMP tmp : INT; END_VAR
BEGIN
  #tmp := #tmp + 5;
  n0 := #tmp;
  "Double"(a := 3, r => r0);
  "Double"(a := 4, r => r1);
  ca(total => n1);
END_ORGANIZATION_BLOCK
"#;

#[test]
fn les_variables_temporaires_repartent_de_zero() {
    let mut w = charge(BLOCS);
    for cycle in 1..=4 {
        w.step(10.0);
        assert_eq!(v(&w, "N0"), 5, "cycle {} : la variable temporaire du Main ne garde rien du cycle d'avant", cycle);
        assert_eq!(v(&w, "R0"), 6, "cycle {} : FC, premier appel", cycle);
        assert_eq!(v(&w, "R1"), 8, "cycle {} : FC, deuxième appel", cycle);
        assert_eq!(v(&w, "N1"), cycle, "cycle {} : la statique du FB, elle, garde sa valeur (pas = 1 à chaque appel)", cycle);
    }
    assert!(w.error.is_none(), "{:?}", w.error);
}

/// Q de la temporisation T (0 ou 1) à chaque cycle, BP_MARCHE tenu pendant `tenu` cycles puis relâché.
fn trace(prog: &str, tenu: usize, total: usize, nom: &str) -> String {
    let mut w = charge(prog);
    let mut s = String::new();
    for c in 0..total {
        w.set_button(0, c < tenu);
        w.step(10.0);
        s.push_str(&v(&w, nom).to_string());
        s.push(' ');
    }
    s.trim_end().to_string()
}

#[test]
fn temporisation_un_seul_appel_inchangee() {
    let d = "VAR\n t : TON; f : TOF; p : TP;\nEND_VAR\n";
    assert_eq!(trace(&format!("{}t(IN := BP_MARCHE, PT := T#50ms);\n", d), 7, 10, "T.Q"), "0 0 0 0 1 1 1 0 0 0");
    assert_eq!(trace(&format!("{}t(IN := BP_MARCHE, PT := T#50ms);\n", d), 7, 10, "T.ET"), "10 20 30 40 50 50 50 0 0 0");
    assert_eq!(trace(&format!("{}f(IN := BP_MARCHE, PT := T#30ms);\n", d), 4, 9, "F.Q"), "1 1 1 1 1 1 0 0 0");
    assert_eq!(trace(&format!("{}p(IN := BP_MARCHE, PT := T#40ms);\n", d), 8, 8, "P.Q"), "1 1 1 1 0 0 0 0");
}

#[test]
fn temporisation_appelee_deux_fois_dans_le_cycle() {
    let d = "VAR\n t : TON; f : TOF; p : TP;\nEND_VAR\n";
    // Avant : deux appels ajoutaient deux fois le temps du cycle, et la temporisation allait deux fois plus vite.
    let deux = |call: &str| format!("{}{}\n{}\n", d, call, call);
    assert_eq!(trace(&deux("t(IN := BP_MARCHE, PT := T#50ms);"), 7, 10, "T.Q"), "0 0 0 0 1 1 1 0 0 0");
    assert_eq!(trace(&deux("t(IN := BP_MARCHE, PT := T#50ms);"), 7, 10, "T.ET"), "10 20 30 40 50 50 50 0 0 0");
    assert_eq!(trace(&deux("f(IN := BP_MARCHE, PT := T#30ms);"), 4, 9, "F.Q"), "1 1 1 1 1 1 0 0 0");
    assert_eq!(trace(&deux("p(IN := BP_MARCHE, PT := T#40ms);"), 8, 8, "P.Q"), "1 1 1 1 0 0 0 0");
}

#[test]
fn temporisation_pas_appelee_a_chaque_cycle() {
    // Appelée un cycle sur deux (dans un IF) : le temps réel continue de passer, comme avec l'horloge d'un automate.
    let prog = "VAR\n t : TON; pair : BOOL;\nEND_VAR\npair := NOT pair;\nIF pair THEN t(IN := BP_MARCHE, PT := T#60ms); END_IF;\n";
    assert_eq!(trace(prog, 10, 10, "T.ET"), "10 10 30 30 50 50 60 60 60 60", "le temps écoulé rattrape les cycles sans appel");
    assert_eq!(trace(prog, 10, 10, "T.Q"), "0 0 0 0 0 0 1 1 1 1");
}

#[test]
fn durees_composees() {
    let ms = |lit: &str| {
        let mut w = charge(&format!("VAR\n d : TIME;\nEND_VAR\n d := {};\n", lit));
        w.step(10.0);
        v(&w, "D")
    };
    assert_eq!(ms("T#500ms"), 500);
    assert_eq!(ms("T#2s"), 2000);
    assert_eq!(ms("T#1M30S"), 90_000);
    assert_eq!(ms("t#1m30s"), 90_000);
    assert_eq!(ms("T#1S500MS"), 1500);
    assert_eq!(ms("T#1s_500ms"), 1500);
    assert_eq!(ms("T#1.5s"), 1500);
    assert_eq!(ms("T#0.25s"), 250);
    assert_eq!(ms("TIME#2m"), 120_000);
    assert_eq!(ms("T#1h"), 3_600_000);
    assert!(refus("VAR\n d : TIME;\nEND_VAR\n d := T#2h;\n").contains("maximum 1 heure"));
    assert!(refus("VAR\n d : TIME;\nEND_VAR\n d := T#1d;\n").contains("maximum 1 heure"));
    assert!(refus("VAR\n d : TIME;\nEND_VAR\n d := T#5x;\n").contains("d, h, m, s ou ms"));
    assert!(refus("VAR\n d : TIME;\nEND_VAR\n d := T#;\n").contains("durée invalide"));
    // une temporisation avec une durée composée
    let prog = "VAR\n t : TON;\nEND_VAR\nt(IN := BP_MARCHE, PT := T#0.03s);\n";
    assert_eq!(trace(prog, 5, 5, "T.Q"), "0 0 1 1 1");
}

#[test]
fn messages_clairs_pour_ce_que_le_langage_n_a_pas() {
    let d = "VAR\n n : INT;\nEND_VAR\n";
    let e = refus(&format!("{}FOR n := 1 TO 3 DO n := n + 1; END_FOR;\n", d));
    assert!(e.contains("pas de boucle") && !e.contains("déclarez-le"), "{}", e);
    let e = refus(&format!("{}WHILE n < 3 DO n := n + 1; END_WHILE;\n", d));
    assert!(e.contains("pas de boucle"), "{}", e);
    let e = refus(&format!("{}CASE n OF 0: n := 1; END_CASE;\n", d));
    assert!(e.contains("IF ... ELSIF") && !e.contains("déclarez-le"), "{}", e);
    // un nom vraiment inconnu garde son message
    assert!(refus("ZZZ := TRUE;\n").contains("déclarez-le"));
}

/// Les programmes livrés ne comptent sur aucun débordement d'INT : avec leurs INT remplacés par des DINT (32 bits),
/// ils se comportent exactement de la même façon pendant deux minutes, boutons et potentiomètres manœuvrés.
#[test]
fn les_modeles_livres_ne_debordent_pas_d_un_int() {
    let tri = include_str!("../../docs/modeles/tri.scene.txt");
    let cas: [(&str, &str, &str); 10] = [
        ("tri", tri, include_str!("../../docs/exemples/tri.txt")),
        ("simple", tri, include_str!("../../docs/exemples/simple.txt")),
        ("compteur", tri, include_str!("../../docs/exemples/compteur.txt")),
        ("metal", include_str!("../../docs/modeles/metal.scene.txt"), include_str!("../../docs/exemples/metal.txt")),
        ("variateur", include_str!("../../docs/modeles/variateur.scene.txt"), include_str!("../../docs/exemples/variateur.txt")),
        ("hauteur", include_str!("../../docs/modeles/hauteur.scene.txt"), include_str!("../../docs/exemples/hauteur.txt")),
        ("citerne", include_str!("../../docs/modeles/citerne.scene.txt"), include_str!("../../docs/exemples/citerne.txt")),
        ("machines", include_str!("../../docs/modeles/machines.scene.txt"), include_str!("../../docs/exemples/machines.txt")),
        ("securite", include_str!("../../docs/modeles/securite.scene.txt"), include_str!("../../docs/exemples/securite.txt")),
        ("modes", include_str!("../../docs/modeles/modes.scene.txt"), include_str!("../../docs/exemples/modes.txt")),
    ];
    let trace = |scene: &str, prog: &str| -> Vec<String> {
        let mut w = World::new();
        w.load_scene(scene).unwrap();
        w.load(prog).unwrap_or_else(|e| panic!("programme refusé : {}", e));
        w.set_run(true);
        let mut t = Vec::new();
        // 120 s par pas de 10 ms : marche à 0,5 s, potentiomètres à fond puis à mi-course puis à zéro
        for k in 0..12_000 {
            match k {
                50 => w.set_button(0, true),
                80 => w.set_button(0, false),
                100 => (0..4).for_each(|p| w.set_analog(p, 27648)),
                4000 => (0..4).for_each(|p| w.set_analog(p, 13824)),
                8000 => (0..4).for_each(|p| w.set_analog(p, 0)),
                _ => {}
            }
            w.step(10.0);
            if k % 25 == 0 {
                t.push(format!("{}|{}|{:?}", w.io_dump(), w.vars_dump().replace("DINT", "INT"), w.error));
            }
        }
        t
    };
    for (nom, scene, prog) in cas {
        let large = prog.replace(": INT;", ": DINT;");
        let (a, b) = (trace(scene, prog), trace(scene, &large));
        let k = a.iter().zip(b.iter()).position(|(x, y)| x != y);
        assert!(k.is_none(), "modèle « {} » : un INT déborde, premier écart au relevé {:?}", nom, k);
    }
}

#[test]
fn temporisation_appelee_apres_une_pause() {
    // La temporisation n'est appelée que quand « appel » est vrai : aux cycles 1 à 3, puis à partir du cycle 14.
    let prog = |call: &str| format!("VAR\n f : TOF; p : TP; n : INT; appel : BOOL;\nEND_VAR\nn := n + 1;\nappel := n <= 3 OR n > 13;\nIF appel THEN {} END_IF;\n", call);
    // TOF : IN retombe pendant la pause. La retombée (50 ms) se compte à partir de l'appel qui la voit (cycle 14), pas
    // depuis le dernier appel : Q retombe au cycle 18.
    assert_eq!(
        trace(&prog("f(IN := n <= 3, PT := T#50ms);"), 0, 20, "F.Q"),
        "1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 0 0 0"
    );
    // TP : lancée au cycle 2, l'impulsion de 50 ms est finie quand on la rappelle au cycle 14 (120 ms plus tard).
    assert_eq!(
        trace(&prog("p(IN := n >= 2, PT := T#50ms);"), 0, 16, "P.Q"),
        "0 1 1 1 1 1 1 1 1 1 1 1 1 0 0 0"
    );
    // TP lancée par le premier appel après la pause : l'impulsion dure ses 50 ms entières, pas moins.
    assert_eq!(
        trace(&prog("p(IN := n > 13, PT := T#50ms);"), 0, 22, "P.Q"),
        "0 0 0 0 0 0 0 0 0 0 0 0 0 1 1 1 1 1 0 0 0 0"
    );
}

#[test]
fn une_temporisation_ne_se_declare_pas_en_temporaire() {
    let e = World::new().load(
        "FUNCTION \"F\" : Void\nVAR_INPUT a : BOOL; END_VAR\nVAR_TEMP t : TON; END_VAR\nBEGIN\n  #t(IN := #a, PT := T#1s);\nEND_FUNCTION\nORGANIZATION_BLOCK \"Main\"\nBEGIN\n  \"F\"(a := BP_MARCHE);\nEND_ORGANIZATION_BLOCK\n",
    );
    let e = e.expect_err("une temporisation en VAR_TEMP serait remise à zéro à chaque appel : elle doit être refusée");
    assert!(e.contains("une variable temporaire ne peut être que BOOL, INT, DINT ou TIME"), "{}", e);
}
