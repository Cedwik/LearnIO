// 0.30.2 : un programme ne doit jamais faire tomber le cœur, et quatre défauts voisins.
//  - une formule très longue (A OR A OR A… sur des milliers de termes) épuisait la pile du navigateur
//    pendant le calcul : toute la page s'arrêtait, et restait bloquée au rechargement ;
//  - les données d'une instance de FB (CA.CV) ne s'écrivaient ni dans la table de forçage ni dans un scénario ;
//  - un renommage refusé accusait le nouveau nom au lieu de l'ancien ;
//  - deux OB avec une variable temporaire de même nom : déclarée deux fois dans l'export TIA ;
//  - deux adresses qui occupent les mêmes octets étaient acceptées sans un mot.
use learnio_core::export::rename_idents;
use learnio_core::plc::MAX_FORMULA;
use learnio_core::scenario::Scenario;
use learnio_core::world::World;

const SCENE: &str = include_str!("../../docs/modeles/tri.scene.txt");

fn chaine(terme: &str, n: usize, op: &str) -> String {
    vec![terme; n].join(op)
}
fn charge(prog: &str) -> World {
    let mut w = World::new();
    w.load(prog).unwrap_or_else(|e| panic!("programme refusé : {}", e));
    w.set_run(true);
    w
}
fn refus(prog: &str) -> String {
    World::new().load(prog).expect_err("ce programme aurait dû être refusé")
}
/// Tout ce que le site demande au cœur pour un programme : charger, tourner, dessiner, exporter, jouer un scénario.
fn tout(prog: &str) -> Result<(), String> {
    let mut w = World::new();
    w.load(prog)?;
    w.set_run(true);
    for _ in 0..5 {
        w.step(10.0);
    }
    if let Some(e) = &w.error {
        return Err(format!("erreur en marche : {}", e));
    }
    let lad = w.ladder_json();
    assert!(lad.starts_with('['), "le schéma à contacts est rendu");
    w.export_scl(prog)?;
    let r = Scenario::parse("durée 0,2 s\nà 0,1 s : vérifier M1 = 0\n")?.run(SCENE, prog)?;
    assert!(r.text().contains("ligne"), "le scénario rend son rapport");
    Ok(())
}

#[test]
fn une_formule_a_la_limite_marche_partout() {
    // MAX_FORMULA opérations : MAX_FORMULA + 1 termes
    for op in [" OR ", " AND ", " XOR "] {
        let p = format!("M1 := {};\n", chaine("S1", MAX_FORMULA + 1, op));
        tout(&p).unwrap_or_else(|e| panic!("{} × {} : {}", op.trim(), MAX_FORMULA + 1, e));
    }
    let calc = format!("VAR\n n : DINT;\nEND_VAR\nn := {};\nM1 := {} > 3;\n", chaine("1", MAX_FORMULA + 1, " + "), chaine("1", MAX_FORMULA, " + "));
    tout(&calc).unwrap();
    let w = {
        let mut w = charge(&calc);
        w.step(10.0);
        w
    };
    assert_eq!(w.value_of("N"), Some(MAX_FORMULA as i32 + 1), "la longue addition donne le bon total");
    assert_eq!(w.value_of("M1"), Some(1));
}

#[test]
fn une_formule_trop_longue_est_refusee_proprement() {
    let attendu = "formule trop longue";
    for (nom, prog) in [
        ("OR × limite + 2", format!("M1 := {};\n", chaine("S1", MAX_FORMULA + 2, " OR "))),
        ("OR × 7000 (le cas qui arrêtait la page)", format!("M1 := {};\n", chaine("S1", 7000, " OR\n"))),
        ("AND × 9000", format!("M1 := {};\n", chaine("S1", 9000, " AND "))),
        ("& × 3000", format!("M1 := {};\n", chaine("S1", 3000, " & "))),
        ("XOR × 3000", format!("M1 := {};\n", chaine("S1", 3000, " XOR "))),
        ("addition × 5000", format!("VAR\n n : DINT;\nEND_VAR\nn := {};\n", chaine("1", 5000, "+"))),
        ("produit × 5000", format!("VAR\n n : DINT;\nEND_VAR\nn := {};\n", chaine("1", 5000, "*"))),
        ("MOD × 3000", format!("VAR\n n : DINT;\nEND_VAR\nn := {};\n", chaine("7", 3000, " MOD "))),
        ("comparaison après addition × 5000", format!("M1 := {} > 2;\n", chaine("1", 5000, "+"))),
        ("condition d'un IF × 5000", format!("IF {} THEN M1 := TRUE; END_IF;\n", chaine("S1", 5000, " OR "))),
        ("condition d'un ELSIF × 5000", format!("IF S1 THEN M1 := TRUE; ELSIF {} THEN M1 := FALSE; END_IF;\n", chaine("S1", 5000, " AND "))),
        ("entrée d'une temporisation × 5000", format!("VAR\n t : TON;\nEND_VAR\nt(IN := {}, PT := T#1s);\n", chaine("S1", 5000, " OR "))),
        // Les parenthèses sont bornées à part (32 niveaux), mais chaque niveau peut porter une longue chaîne.
        (
            "30 parenthèses de 100 termes chacune",
            format!("M1 := {}S1{};\n", "(".repeat(30), format!(" OR {})", chaine("S1", 100, " OR ")).repeat(30)),
        ),
    ] {
        let e = refus(&prog);
        assert!(e.contains(attendu), "{} : message attendu « {} », reçu « {} »", nom, attendu, e);
        assert!(e.starts_with("Ligne "), "{} : le message donne la ligne (« {} »)", nom, e);
    }
    // Le message dit quoi faire
    let e = refus(&format!("M1 := {};\n", chaine("S1", 7000, " OR ")));
    assert!(e.contains(&MAX_FORMULA.to_string()) && e.contains("Coupez-la"), "{}", e);
}

#[test]
fn un_refus_laisse_le_programme_precedent_en_place() {
    let mut w = charge("M1 := BP_MARCHE;\n");
    assert!(w.load(&format!("M1 := {};\n", chaine("S1", 7000, " OR "))).is_err());
    w.step(10.0);
    assert!(w.error.is_none(), "l'ancien programme tourne toujours : {:?}", w.error);
    assert_eq!(w.value_of("M1"), Some(0));
}

#[test]
fn les_longs_programmes_ordinaires_passent_toujours() {
    // Beaucoup de lignes courtes, beaucoup de branches : ce n'est pas une formule longue.
    tout(&"M1 := S1;\n".repeat(18_000)).unwrap();
    tout(&format!("IF S1 THEN M1 := TRUE;\n{}END_IF;\n", "ELSIF S2 THEN M1 := FALSE;\n".repeat(17_000))).unwrap();
    tout(&format!("{}M1 := S1;\n", "\n".repeat(400_000))).unwrap();
    // Une formule large mais peu haute : 400 comparaisons réunies par OR
    tout(&format!("VAR\n n : INT;\nEND_VAR\nM1 := {};\n", chaine("(n + 1 > 2)", 400, " OR "))).unwrap();
}

#[test]
fn la_limite_tient_dans_une_petite_pile() {
    // Le navigateur donne environ 1 Mo de pile au cœur. Ici quatre fois moins : charger, tourner,
    // dessiner et exporter une formule à la limite doit y tenir largement.
    let prog = format!("M1 := {};\nH1 := NOT ({});\n", chaine("S1", MAX_FORMULA + 1, " OR "), chaine("S2", MAX_FORMULA, " AND "));
    // La mesure vaut pour la version optimisée, celle qui est publiée (`cargo test --release`). Sans
    // optimisation, chaque appel prend plusieurs fois plus de place : le test garde alors la pile ordinaire.
    let pile = if cfg!(debug_assertions) { 2 * 1024 * 1024 } else { 256 * 1024 };
    let r = std::thread::Builder::new().stack_size(pile).spawn(move || tout(&prog)).unwrap().join();
    assert!(matches!(r, Ok(Ok(()))), "une formule à la limite déborde d'une pile de {} Ko : {:?}", pile / 1024, r.map_err(|_| "pile dépassée"));
}

const BLOCS: &str = r#"
VAR
  ca : "Cumul";
  n1 : INT;
  l1 : "Ligne";
END_VAR

FUNCTION_BLOCK "Cumul"
VAR_INPUT pas : INT; END_VAR
VAR_OUTPUT total : INT; plein : BOOL; END_VAR
VAR cv : INT; cpt : CTU; END_VAR
BEGIN
  #cv := #cv + #pas;
  #total := #cv;
  #cpt(CU := BP_MARCHE, PV := 3);
  #plein := #cpt.Q;
END_FUNCTION_BLOCK

FUNCTION_BLOCK "Ligne"
VAR c : "Cumul"; END_VAR
BEGIN
  #c(pas := 2);
END_FUNCTION_BLOCK

ORGANIZATION_BLOCK "Main"
VAR_TEMP tmp : INT; END_VAR
BEGIN
  #tmp := 1;
  ca(pas := #tmp, total => n1);
  l1();
END_ORGANIZATION_BLOCK
"#;

#[test]
fn les_donnees_d_une_instance_se_lisent_et_s_ecrivent() {
    let mut w = charge(BLOCS);
    for _ in 0..3 {
        w.step(10.0);
    }
    assert_eq!(w.value_of("CA.CV"), Some(3), "donnée statique de l'instance");
    assert_eq!(w.value_of("ca.total"), Some(3), "sortie de l'instance, en minuscules aussi");
    assert_eq!(w.value_of("L1.C.CV"), Some(6), "instance dans une instance");
    assert_eq!(w.value_of("CA.CPT.CV"), Some(0), "compteur dans une instance");
    assert_eq!(w.value_of("CA.CPT.Q"), Some(0));
    assert_eq!(w.value_of("CA.INCONNU"), None);
    // Écrire une fois : la valeur repart de là
    assert_eq!(w.write_var("CA.CV", "50", false).unwrap(), "CA.CV modifié une fois : 50.");
    w.step(10.0);
    assert_eq!(w.value_of("CA.CV"), Some(51));
    assert_eq!(w.value_of("N1"), Some(51), "la sortie suit");
    // Maintenir, puis relâcher
    w.write_var("L1.C.CV", "100", true).unwrap();
    for _ in 0..3 {
        w.step(10.0);
    }
    assert_eq!(w.value_of("L1.C.CV"), Some(102), "maintenu : réécrit à 100 au début de chaque cycle");
    assert!(w.holds_dump().lines().any(|l| l == "L1.C.CV"), "{}", w.holds_dump());
    w.release_var("l1.c.cv");
    assert!(w.holds_dump().is_empty());
    w.step(10.0);
    assert_eq!(w.value_of("L1.C.CV"), Some(104));
    // Compteur d'une instance : sa valeur courante s'écrit, comme pour un compteur global
    w.write_var("CA.CPT.CV", "2", false).unwrap();
    assert_eq!(w.value_of("CA.CPT.CV"), Some(2));
    w.write_var("CA.PLEIN", "1", false).unwrap();
    // Ce qui ne s'écrit pas le dit clairement
    let e = w.write_var("MAIN#.TMP", "5", false).unwrap_err();
    assert!(e.contains("temporaire"), "{}", e);
    let e = w.write_var("CA.RIEN", "5", false).unwrap_err();
    assert!(e.contains("n'est pas une variable"), "{}", e);
    let e = w.write_var("CA.CPT", "5", false).unwrap_err();
    assert!(e.contains("CA.CPT.CV"), "{}", e);
    assert!(w.error.is_none(), "{:?}", w.error);
}

#[test]
fn un_scenario_lit_et_force_les_donnees_d_une_instance() {
    let s = "durée 0,3 s\nà 0,05 s : vérifier CA.CV > 0\nà 0,1 s : CA.CV = 500\nà 0,15 s : vérifier N1 > 500\nà 0,2 s : maintenir L1.C.CV = 7\nà 0,25 s : vérifier L1.C.CV = 9\nà la fin : CA.CPT.CV = 0\n";
    let r = Scenario::parse(s).unwrap().run(SCENE, BLOCS).unwrap();
    assert!(r.passed(), "{}", r.text());
    // Un nom inconnu reste refusé avant de jouer
    let e = Scenario::parse("durée 0,1 s\nà la fin : CA.RIEN = 1\n").unwrap().run(SCENE, BLOCS).err().expect("nom inconnu accepté");
    assert!(e.contains("CA.RIEN"), "{}", e);
}

#[test]
fn un_renommage_refuse_designe_le_bon_nom() {
    let p = |a: &str, b: &str| vec![(a.to_string(), b.to_string())];
    let e = rename_idents(BLOCS, &p("CA.CV", "X")).unwrap_err();
    assert!(e.contains("CA.CV") && !e.contains("« X »"), "c'est l'ancien nom qui ne se renomme pas : {}", e);
    let e = rename_idents(BLOCS, &p("MAIN#.TMP", "X")).unwrap_err();
    assert!(e.contains("MAIN#.TMP") && e.contains("temporaire"), "{}", e);
    let e = rename_idents(BLOCS, &p("N1", "2X")).unwrap_err();
    assert!(e.contains("« 2X »"), "un nouveau nom mal formé est toujours désigné : {}", e);
    let (t, n) = rename_idents(BLOCS, &p("N1", "TOTAL1")).unwrap();
    assert!(n >= 2 && t.contains("total => TOTAL1") && World::new().load(&t).is_ok(), "un renommage ordinaire marche toujours");
}

const DEUX_OB: &str = r#"
VAR
  w : INT; x : INT; y : INT;
END_VAR
ORGANIZATION_BLOCK "Main"
VAR_TEMP tmp : INT; seul : INT; END_VAR
BEGIN
  #tmp := 1;
  #seul := 4;
  x := #tmp + #seul;
END_ORGANIZATION_BLOCK
ORGANIZATION_BLOCK "Deux"
VAR_TEMP tmp : INT; tmp_2 : BOOL; END_VAR
BEGIN
  #tmp := #tmp + 2;
  #tmp_2 := #tmp > 1;
  w := #tmp;
END_ORGANIZATION_BLOCK
ORGANIZATION_BLOCK "Trois"
VAR_TEMP tmp : INT; END_VAR
BEGIN
  #tmp := #tmp + 30;
  y := #tmp;
END_ORGANIZATION_BLOCK
"#;

#[test]
fn deux_ob_avec_la_meme_variable_temporaire() {
    // Dans Learn I/O, chaque OB a ses variables temporaires, qui repartent de zéro.
    let mut w = charge(DEUX_OB);
    w.step(10.0);
    assert_eq!((w.value_of("X"), w.value_of("W"), w.value_of("Y")), (Some(5), Some(2), Some(30)));
    // Dans l'export, tous les OB sont réunis : chaque variable n'est déclarée qu'une fois, et ne se mélange pas.
    let t = w.export_scl(DEUX_OB).unwrap();
    let main = &t[t.find("ORGANIZATION_BLOCK \"Main\"").expect("OB Main")..];
    let decls: Vec<&str> = main[main.find("VAR_TEMP").unwrap()..main.find("END_VAR").unwrap()].lines().skip(1).map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    let noms: Vec<&str> = decls.iter().map(|l| l.split(' ').next().unwrap()).collect();
    let mut uniques = noms.clone();
    uniques.sort();
    uniques.dedup();
    assert_eq!(uniques.len(), noms.len(), "aucune variable temporaire déclarée deux fois : {:?}", decls);
    assert_eq!(noms, ["TMP", "SEUL", "TMP_3", "TMP_2", "TMP_4"], "{:?}", decls);
    assert!(decls.contains(&"TMP_3 : Int;") && decls.contains(&"TMP_2 : Bool;"), "chaque variable garde son type : {:?}", decls);
    // Le code de chaque OB emploie son nom à lui
    assert!(main.contains("#TMP_3 := #TMP_3 + 2;") && main.contains("#TMP_2 := #TMP_3 > 1;") && main.contains(".W := #TMP_3;"), "{}", main);
    assert!(main.contains("#TMP_4 := #TMP_4 + 30;") && main.contains(".Y := #TMP_4;"), "{}", main);
    assert!(main.contains("#TMP := 1;") && main.contains("#SEUL := 4;"), "le premier OB n'est pas touché : {}", main);
    assert!(main.contains("OB \"DEUX\" : sa variable temporaire TMP s'appelle ici TMP_3"), "le changement est écrit dans l'export : {}", main);
    // Un seul OB : rien ne change
    let un = "ORGANIZATION_BLOCK \"Main\"\nVAR_TEMP tmp : INT; END_VAR\nBEGIN\n  #tmp := 1;\n  M1 := #tmp > 0;\nEND_ORGANIZATION_BLOCK\n";
    let t = World::new().export_scl(un).unwrap();
    assert!(t.contains("      TMP : Int;") && t.contains("#TMP := 1;") && !t.contains("s'appelle ici"), "{}", t);
}

#[test]
fn les_adresses_qui_se_recouvrent_sont_signalees() {
    let dit = |decl: &str| World::new().load(&format!("VAR\n{}\nEND_VAR\nM1 := S1;\n", decl)).unwrap_or_else(|e| panic!("refusé : {}", e));
    // Rien à dire : adresses distinctes
    for propre in [
        " a AT %M10.0 : BOOL;\n b AT %M10.1 : BOOL;\n w AT %MW12 : INT;\n v AT %MW14 : INT;",
        " d AT %MW20 : DINT;\n e AT %MW24 : INT;\n t AT %MW26 : TIME;\n f AT %MW30 : INT;\n b AT %M19.7 : BOOL;\n c AT %M32.0 : BOOL;",
        " sans : INT;\n adresse : BOOL;",
    ] {
        let m = dit(propre);
        assert!(m.starts_with("Programme chargé") && !m.contains("Attention"), "{} → {}", propre, m);
    }
    // Un bit dans un mot
    let m = dit(" a AT %M10.0 : BOOL;\n w AT %MW10 : INT;");
    assert!(m.starts_with("Programme chargé") && m.contains("Attention") && m.contains("%M10.0 (A) et %MW10 (W)") && m.contains("vrai automate"), "{}", m);
    assert!(dit(" w AT %MW10 : INT;\n a AT %M11.7 : BOOL;").contains("%MW10 (W) et %M11.7 (A)"), "le deuxième octet du mot aussi");
    assert!(!dit(" w AT %MW10 : INT;\n a AT %M12.0 : BOOL;").contains("Attention"), "l'octet suivant est libre");
    // Deux mots à cheval
    assert!(dit(" w AT %MW10 : INT;\n v AT %MW11 : INT;").contains("%MW10 (W) et %MW11 (V)"));
    // Un DINT ou une durée prend quatre octets
    assert!(dit(" d AT %MW20 : DINT;\n e AT %MW22 : INT;").contains("%MW20 (D) et %MW22 (E)"));
    assert!(dit(" t AT %MW20 : TIME;\n b AT %M23.7 : BOOL;").contains("%MW20 (T) et %M23.7 (B)"));
    assert!(!dit(" d AT %MW20 : DINT;\n e AT %MW24 : INT;").contains("Attention"));
    // Plus de trois : le message reste court
    let m = dit(" w AT %MW10 : INT;\n a AT %M10.0 : BOOL;\n b AT %M10.1 : BOOL;\n c AT %M10.2 : BOOL;\n d AT %M11.0 : BOOL;\n e AT %M11.1 : BOOL;");
    assert!(m.contains("et 2 autres") && m.len() < 420, "{}", m);
    assert!(dit(" w AT %MW10 : INT;\n a AT %M10.0 : BOOL;\n b AT %M10.1 : BOOL;\n c AT %M10.2 : BOOL;\n d AT %M11.0 : BOOL;").contains("et 1 autre."));
    // Le programme tourne quand même, chaque variable à part (c'est ce que dit le message)
    let mut w = charge("VAR\n a AT %M10.0 : BOOL;\n w AT %MW10 : INT;\nEND_VAR\nw := 1;\nM1 := a;\n");
    w.step(10.0);
    assert_eq!((w.value_of("W"), w.value_of("A")), (Some(1), Some(0)));
    // La même adresse deux fois reste refusée
    assert!(refus("VAR\n a AT %M10.0 : BOOL;\n b AT %M10.0 : BOOL;\nEND_VAR\nM1 := a;\n").contains("déjà utilisée"));
}
