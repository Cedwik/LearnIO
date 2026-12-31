// 0.37.0 : types structurés (TYPE ... STRUCT) et blocs de données (DATA_BLOCK).
use learnio_core::export::{export_scl, rename_idents};
use learnio_core::world::World;

const SCENE: &str = "learnio-scene 1\ngrid 12 8\nconv 1 3 E M1\nbtn vert BP\nbtn rouge BP2\nlamp vert H1\nlamp rouge H2\npot P1\ndisp A1\n";

fn io() -> Vec<(String, bool, bool)> {
    let mut w = World::new();
    w.load_scene(SCENE).unwrap();
    w.lay.io.iter().map(|d| (d.name.clone(), d.input, d.int)).collect()
}
fn monde(p: &str) -> World {
    let mut w = World::new();
    w.load_scene(SCENE).unwrap();
    w.load(p).unwrap_or_else(|e| panic!("{}\n{}", e, p));
    w.set_run(true);
    w
}
fn refus(p: &str) -> String {
    let mut w = World::new();
    w.load_scene(SCENE).unwrap();
    match w.load(p) {
        Ok(_) => panic!("accepté à tort :\n{}", p),
        Err(e) => e,
    }
}
fn v(w: &World, n: &str) -> i32 {
    w.value_of(n).unwrap_or_else(|| panic!("{} introuvable", n))
}

const PROG: &str = "TYPE MOTEUR\nSTRUCT\n  MARCHE : BOOL;\n  TEMPS : TIME := T#2s;\n  VITESSE : INT := 50; // %\nEND_STRUCT;\nEND_TYPE\n\
DATA_BLOCK DB_LIGNE\nVAR\n  CONSIGNE : INT := 40;\n  ACTIF : BOOL := TRUE;\n  M : MOTEUR;\n  STAT : STRUCT\n    N : INT;\n    MAXI : DINT := 100000;\n  END_STRUCT;\nEND_VAR\nBEGIN\n  M.VITESSE := 75;\nEND_DATA_BLOCK\n";

#[test]
fn champs_et_valeurs_de_depart() {
    let p = format!("{}DB_LIGNE.M.MARCHE := BP AND DB_LIGNE.ACTIF;\nM1 := DB_LIGNE.M.MARCHE;\nIF BP THEN DB_LIGNE.CONSIGNE := DB_LIGNE.CONSIGNE + 1; END_IF;\nA1 := DB_LIGNE.M.VITESSE;", PROG);
    let mut w = monde(&p);
    assert_eq!((v(&w, "DB_LIGNE.CONSIGNE"), v(&w, "DB_LIGNE.ACTIF"), v(&w, "DB_LIGNE.M.VITESSE"), v(&w, "DB_LIGNE.M.TEMPS"), v(&w, "DB_LIGNE.STAT.MAXI")), (40, 1, 75, 2000, 100000));
    w.step(10.0);
    assert_eq!((v(&w, "M1"), v(&w, "A1")), (0, 75));
    w.set_button(0, true);
    for _ in 0..5 {
        w.step(10.0);
    }
    assert_eq!((v(&w, "M1"), v(&w, "DB_LIGNE.CONSIGNE")), (1, 45));
    // remise à zéro : les valeurs de départ reviennent
    w.reset();
    assert_eq!((v(&w, "DB_LIGNE.CONSIGNE"), v(&w, "DB_LIGNE.ACTIF"), v(&w, "DB_LIGNE.M.VITESSE")), (40, 1, 75));
    // la table des variables montre chaque champ, et l'on peut y écrire
    let d = w.vars_dump();
    assert!(d.contains("DB_LIGNE.M.VITESSE\tINT\t75\n") && d.contains("DB_LIGNE.STAT.MAXI\tDINT\t100000\n"), "{}", d);
    w.write_var("DB_LIGNE.M.VITESSE", "12", false).unwrap();
    assert_eq!(v(&w, "DB_LIGNE.M.VITESSE"), 12);
}

#[test]
fn ecriture_tia_guillemets_et_attributs() {
    let p = "TYPE \"UDT_M\"\nVERSION : 0.1\n   STRUCT\n      Marche : Bool;   // ordre\n   END_STRUCT;\n\nEND_TYPE\n\nDATA_BLOCK \"DB_P\"\n{ S7_Optimized_Access := 'TRUE' }\nVERSION : 0.1\nNON_RETAIN\n   STRUCT\n      Vitesse { ExternalWritable := 'False' } : Int := 50;\n      M1 : \"UDT_M\";\n   END_STRUCT;\n\n\nBEGIN\n\nEND_DATA_BLOCK\n\n\"DB_P\".M1.Marche := \"BP\";\nM1 := \"DB_P\".M1.Marche;\n";
    let mut w = monde(p);
    w.set_button(0, true);
    w.step(20.0);
    assert_eq!((v(&w, "DB_P.VITESSE"), v(&w, "M1")), (50, 1));
}

#[test]
fn structures_en_parametres_et_copie() {
    let p = format!("{}\
FUNCTION_BLOCK F\nVAR_INPUT\n  E : MOTEUR;\nEND_VAR\nVAR_OUTPUT\n  S : MOTEUR;\nEND_VAR\nVAR_IN_OUT\n  X : MOTEUR;\nEND_VAR\nVAR\n  GARDE : MOTEUR;\n  N : INT := 7;\nEND_VAR\nVAR_TEMP\n  T : MOTEUR;\nEND_VAR\nBEGIN\n  T := E;\n  T.VITESSE := T.VITESSE + 1;\n  S := T;\n  X.VITESSE := X.VITESSE + 10;\n  GARDE := X;\n  N := N + 1;\nEND_FUNCTION_BLOCK\n\
FUNCTION G : VOID\nVAR_IN_OUT\n  X : MOTEUR;\nEND_VAR\nBEGIN\n  X.MARCHE := TRUE;\nEND_FUNCTION\n\
DATA_BLOCK DB_F F\nBEGIN\n  N := 20;\nEND_DATA_BLOCK\n\
VAR\n  A, B : MOTEUR;\n  I : F;\nEND_VAR\n\
I(E := DB_LIGNE.M, S => A, X := B);\nDB_F(E := A, X := DB_LIGNE.M);\nG(X := B);\n", PROG);
    let mut w = monde(&p);
    assert_eq!((v(&w, "A.VITESSE"), v(&w, "B.VITESSE"), v(&w, "I.N"), v(&w, "DB_F.N")), (50, 50, 7, 20));
    w.step(10.0);
    // I : S = E + 1 = 76, X (B) = 60 ; DB_F : DB_LIGNE.M = 85
    assert_eq!((v(&w, "A.VITESSE"), v(&w, "B.VITESSE"), v(&w, "I.GARDE.VITESSE"), v(&w, "DB_LIGNE.M.VITESSE"), v(&w, "DB_F.S.VITESSE")), (76, 60, 60, 85, 77));
    assert_eq!((v(&w, "B.MARCHE"), v(&w, "I.N"), v(&w, "DB_F.N"), v(&w, "A.TEMPS")), (1, 8, 21, 2000));
}

#[test]
fn temporisations_dans_un_bloc_de_donnees() {
    let p = "DATA_BLOCK DB_T\nVAR\n  T1 : TON;\n  C1 : CTU;\nEND_VAR\nEND_DATA_BLOCK\nDB_T.T1(IN := BP, PT := T#100ms);\nDB_T.C1(CU := DB_T.T1.Q, PV := 2);\nM1 := DB_T.T1.Q;\nH1 := DB_T.C1.CV = 1;\n";
    let mut w = monde(p);
    w.set_button(0, true);
    w.step(50.0);
    assert_eq!(v(&w, "M1"), 0);
    w.step(100.0);
    assert_eq!((v(&w, "M1"), v(&w, "H1"), v(&w, "DB_T.C1.CV")), (1, 1, 1));
}

#[test]
fn anciens_programmes_inchanges() {
    // TYPE, STRUCT et DATA_BLOCK ne sont pas réservés : une variable qui porte ce nom se relit
    let p = "VAR\n  TYPE : INT;\n  STRUCT, DATA_BLOCK : BOOL;\nEND_VAR\nTYPE := 3;\nDATA_BLOCK := BP;\nIF TYPE = 3 AND DATA_BLOCK THEN STRUCT := TRUE; END_IF;\nH1 := STRUCT;\nIF DATA_BLOCK THEN H2 := TRUE; END_IF;\n";
    let mut w = monde(p);
    w.set_button(0, true);
    w.step(30.0);
    assert_eq!((v(&w, "TYPE"), v(&w, "H1"), v(&w, "H2")), (3, 1, 1));
}

#[test]
fn refus_clairs() {
    let cas: &[(&str, &str)] = &[
        ("DATA_BLOCK D\nVAR\n  A : INT := TRUE;\nEND_VAR\nEND_DATA_BLOCK\n", "la valeur de départ de « A »"),
        ("DATA_BLOCK D\nVAR\n  A : INT := 40000;\nEND_VAR\nEND_DATA_BLOCK\n", "DINT"),
        ("DATA_BLOCK D\nVAR\n  A : BOOL := 2;\nEND_VAR\nEND_DATA_BLOCK\n", "TRUE ou FALSE"),
        ("DATA_BLOCK D\nVAR\n  A : TON := 2;\nEND_VAR\nEND_DATA_BLOCK\n", "ne prend pas de valeur de départ"),
        ("DATA_BLOCK D\nVAR\n  A, A : INT;\nEND_VAR\nEND_DATA_BLOCK\n", "déjà déclaré"),
        ("DATA_BLOCK D\nVAR\n  A : INT;\nEND_VAR\nEND_DATA_BLOCK\nD.B := 1;", "ses champs : A"),
        ("DATA_BLOCK D\nVAR\n  A : INT;\nEND_VAR\nEND_DATA_BLOCK\nM1 := D;", "est une structure"),
        ("DATA_BLOCK D\nVAR\n  A : INT;\nEND_VAR\nEND_DATA_BLOCK\nD(A := 1);", "est une structure"),
        ("DATA_BLOCK D\nVAR\n  A : INT;\nEND_VAR\n", "END_DATA_BLOCK"),
        ("DATA_BLOCK D\nVAR\nEND_VAR\nEND_DATA_BLOCK\n", "structure vide"),
        ("DATA_BLOCK D\nVAR\n  A : INT;\nEND_VAR\nBEGIN\n  B := 1;\nEND_DATA_BLOCK\n", "pas de champ « B »"),
        ("DATA_BLOCK D\nVAR\n  A : INT;\nEND_VAR\nBEGIN\n  A := BP;\nEND_DATA_BLOCK\n", "valeur de départ attendue"),
        ("DATA_BLOCK M1\nVAR\n  A : INT;\nEND_VAR\nEND_DATA_BLOCK\n", "existe déjà"),
        ("DATA_BLOCK D\nVAR\n  A : INT;\nEND_VAR\nEND_DATA_BLOCK\nVAR\n  D : INT;\nEND_VAR\n", "existe déjà"),
        ("TYPE T\nSTRUCT\n  A : T;\nEND_STRUCT;\nEND_TYPE\n", "se contient-il lui-même"),
        ("TYPE T\nSTRUCT\n  A : U;\nEND_STRUCT;\nEND_TYPE\nTYPE U\nSTRUCT\n  B : T;\nEND_STRUCT;\nEND_TYPE\n", "se contient-il lui-même"),
        ("TYPE T\nSTRUCT\n  A : INT;\nEND_STRUCT;\nEND_TYPE\nTYPE U\nSTRUCT\n  A : INT;\nEND_STRUCT;\nEND_TYPE\nVAR\n  X : T;\n  Y : U;\nEND_VAR\nX := Y;", "de type « T »"),
        ("TYPE T\nSTRUCT\n  A : TON;\nEND_STRUCT;\nEND_TYPE\nVAR\n  X, Y : T;\nEND_VAR\nX := Y;", "copiez ses champs"),
        ("VAR\n  A : INT := 5;\nEND_VAR\n", "bloc de données"),
        ("VAR\n  A : STRUCT\n B : INT; END_STRUCT;\nEND_VAR\n", "une structure se déclare"),
        ("FUNCTION F : VOID\nVAR_INPUT\n  A : INT := 5;\nEND_VAR\nBEGIN\nEND_FUNCTION\n", "ne prend pas de valeur de départ"),
        ("FUNCTION_BLOCK F\nVAR\n  A : BOOL;\nEND_VAR\nBEGIN\nEND_FUNCTION_BLOCK\nDATA_BLOCK D\nVAR\n  I : F;\nEND_VAR\nEND_DATA_BLOCK\n", "instance du FB"),
        ("DATA_BLOCK D INCONNU\nBEGIN\nEND_DATA_BLOCK\n", "type inconnu"),
        ("DATA_BLOCK D INT\nBEGIN\nEND_DATA_BLOCK\n", "VAR"),
        ("M1 := { x", "non fermé"),
    ];
    for (p, attendu) in cas {
        let e = refus(p);
        assert!(e.contains(attendu), "« {} » attendu dans « {} »\n{}", attendu, e, p);
    }
}

#[test]
fn bornes() {
    // Structures écrites sur place, imbriquées sans fin : refusé, sans épuiser la pile
    let n = 1900;
    let p = format!("DATA_BLOCK D\nVAR\n{}A : INT;{}\nEND_VAR\nEND_DATA_BLOCK\n", "S : STRUCT ".repeat(n), " END_STRUCT;".repeat(n));
    let f = std::thread::Builder::new().stack_size(512 * 1024).spawn(move || refus(&p)).unwrap().join().unwrap();
    assert!(f.contains("trop profondément"), "{}", f);
    // Types qui se multiplient : refusé vite
    let mut p = String::from("TYPE T0\nSTRUCT\n  A : INT;\nEND_STRUCT;\nEND_TYPE\n");
    for k in 1..8 {
        p.push_str(&format!("TYPE T{}\nSTRUCT\n", k));
        for j in 0..40 {
            p.push_str(&format!("  F{} : T{};\n", j, k - 1));
        }
        p.push_str("END_STRUCT;\nEND_TYPE\n");
    }
    let t = std::time::Instant::now();
    assert!(refus(&p).contains("trop grosse"));
    assert!(t.elapsed().as_millis() < 3000, "{:?}", t.elapsed());
    // Beaucoup de copies de structures : borné par le nombre d'instructions
    let mut p = String::from("TYPE T\nSTRUCT\n");
    for j in 0..600 {
        p.push_str(&format!("  F{} : INT;\n", j));
    }
    p.push_str("END_STRUCT;\nEND_TYPE\nVAR\n  A, B : T;\nEND_VAR\n");
    p.push_str(&"A:=B;".repeat(5000));
    let t = std::time::Instant::now();
    assert!(refus(&p).contains("recopiées"));
    assert!(t.elapsed().as_millis() < 3000, "{:?}", t.elapsed());
}

#[test]
fn export_tia() {
    let p = format!("{}FUNCTION_BLOCK F\nVAR_IN_OUT\n  X : MOTEUR;\nEND_VAR\nVAR\n  D : TIME := T#1s;\nEND_VAR\nBEGIN\n  X.MARCHE := TRUE;\nEND_FUNCTION_BLOCK\nDATA_BLOCK DB_F F\nBEGIN\nEND_DATA_BLOCK\nDB_F(X := DB_LIGNE.M);\nM1 := DB_LIGNE.M.MARCHE;\n", PROG);
    let e = export_scl(&p, &io()).unwrap();
    for x in [
        "TYPE \"MOTEUR\"\nVERSION : 0.1\n   STRUCT\n      MARCHE : Bool;\n      TEMPS : Time := T#2000ms;\n      VITESSE : Int := 50;\n   END_STRUCT;",
        "DATA_BLOCK \"DB_LIGNE\"\n{ S7_Optimized_Access := 'TRUE' }\nVERSION : 0.1\nNON_RETAIN\n   VAR\n      CONSIGNE : Int := 40;\n      ACTIF : Bool := TRUE;\n      M : \"MOTEUR\";\n      STAT : Struct\n         N : Int;\n         MAXI : DInt := 100000;\n      END_STRUCT;\n   END_VAR\nBEGIN\n   M.VITESSE := 75;\nEND_DATA_BLOCK",
        "DATA_BLOCK \"DB_F\"\n{ S7_Optimized_Access := 'TRUE' }\nVERSION : 0.1\nNON_RETAIN\n\"F\"\nBEGIN\nEND_DATA_BLOCK",
        "X : \"MOTEUR\";",
        "D : Time := T#1000ms;",
        "\"DB_F\"(X := \"DB_LIGNE\".M);",
        "\"M1\" := \"DB_LIGNE\".M.MARCHE;",
        "#X.MARCHE := TRUE;",
    ] {
        assert!(e.contains(x), "absent de l'export :\n{}\n---\n{}", x, e);
    }
    assert_eq!(e.matches("END_TYPE").count(), 1, "les définitions ne sont pas recopiées dans Main\n{}", e);
    assert!(e.find("END_FUNCTION_BLOCK").unwrap() < e.find("DATA_BLOCK \"DB_F\"").unwrap(), "le DB d'instance vient après son FB");
}

#[test]
fn renommage() {
    let p = "TYPE T\nSTRUCT\n  VIT : INT;\nEND_STRUCT;\nEND_TYPE\nDATA_BLOCK D\nVAR\n  VIT : INT := 3;\n  X : T;\nEND_VAR\nEND_DATA_BLOCK\nVAR\n  VIT : INT;\nEND_VAR\nVIT := D.VIT + D.X.VIT;\n";
    let un = |a: &str, b: &str| rename_idents(p, &[(a.to_string(), b.to_string())]).unwrap().0;
    let q = un("VIT", "VITESSE");
    assert!(q.contains("VITESSE := D.VIT + D.X.VIT;") && q.contains("  VIT : INT := 3;"), "{}", q);
    let q = un("D", "DB_LIGNE");
    assert!(q.contains("DATA_BLOCK DB_LIGNE") && q.contains("VIT := DB_LIGNE.VIT + DB_LIGNE.X.VIT;"), "{}", q);
    let q = un("T", "MOTEUR");
    assert!(q.contains("TYPE MOTEUR") && q.contains("X : MOTEUR;"), "{}", q);
    // un nom déjà pris par un champ reste libre pour une variable
    assert!(rename_idents(p, &[("D".to_string(), "X".to_string())]).is_ok());
}
