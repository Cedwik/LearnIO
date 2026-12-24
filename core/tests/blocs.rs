// Blocs façon TIA Portal : FUNCTION (FC), FUNCTION_BLOCK (FB), ORGANIZATION_BLOCK (OB), appels dépliés.
use learnio_core::plc::{compile, Slot};
use learnio_core::world::World;

fn io() -> Vec<(String, bool, bool)> {
    World::new().lay.io.iter().map(|d| (d.name.clone(), d.input, d.int)).collect()
}
fn var(p: &learnio_core::plc::Program, n: &str) -> usize {
    p.vars.iter().position(|v| v.name == n).unwrap_or_else(|| panic!("{} absent", n))
}

const PROG: &str = r#"
VAR
  marche : BOOL;
  n : INT;
  conv1 : "Conv";
END_VAR

FUNCTION "Et2" : Void
VAR_INPUT a : BOOL; b : BOOL; END_VAR
VAR_OUTPUT q : BOOL; END_VAR
VAR_TEMP t : BOOL; END_VAR
BEGIN
  #t := #a AND #b;
  #q := #t;
END_FUNCTION

FUNCTION_BLOCK "Conv"
VAR_INPUT go : BOOL; END_VAR
VAR_OUTPUT moteur : BOOL; END_VAR
VAR_IN_OUT compte : INT; END_VAR
VAR tempo : TON; front : R_TRIG; END_VAR
BEGIN
  #tempo(IN := #go, PT := T#30ms);
  #front(CLK := #tempo.Q);
  IF #front.Q THEN #compte := #compte + 1; END_IF;
  #moteur := #tempo.Q;
END_FUNCTION_BLOCK

ORGANIZATION_BLOCK "Main"
BEGIN
  IF "BP_MARCHE" THEN "marche" := TRUE; END_IF;
  IF BP_ARRET THEN marche := FALSE; END_IF;
  "conv1"(go := marche, compte := n);
  Et2(a := marche, b := conv1.moteur, q => H1);
END_ORGANIZATION_BLOCK
"#;

#[test]
fn fc_fb_et_ob() {
    let io = io();
    let p = compile(PROG, &io).unwrap();
    let mut mem = vec![Slot::default(); p.vars.len()];
    let (bp, h1, n, mot) = (var(&p, "BP_MARCHE"), var(&p, "H1"), var(&p, "N"), var(&p, "CONV1.MOTEUR"));
    mem[bp].b = true;
    p.scan(&mut mem, 10).unwrap();
    mem[bp].b = false;
    p.scan(&mut mem, 10).unwrap();
    assert!(!mem[h1].b && !mem[mot].b, "20 ms sur 30");
    for _ in 0..3 {
        p.scan(&mut mem, 10).unwrap();
    }
    assert!(mem[mot].b && mem[h1].b, "le FB a démarré le moteur après 30 ms, le FC a recopié la sortie");
    assert_eq!(mem[n].i, 1, "IN_OUT : le compteur global a été incrémenté une fois");
    for _ in 0..5 {
        p.scan(&mut mem, 10).unwrap();
    }
    assert_eq!(mem[n].i, 1);
    // Les variables internes des appels sont cachées aux autres blocs
    assert!(compile(&PROG.replace("Et2(a := marche", "H1 := CONV1.TEMPO.Q; Et2(a := marche"), &io).is_ok(), "membre statique lisible");
}

#[test]
fn deux_appels_d_un_fc_sont_independants() {
    let src = r#"
FUNCTION Pulse : Void
VAR_INPUT x : BOOL; END_VAR
VAR_OUTPUT y : BOOL; END_VAR
BEGIN
  y := NOT x;
END_FUNCTION
Pulse(x := S1, y => M1);
Pulse(x := S2, y => H1);
"#;
    let io = io();
    let p = compile(src, &io).unwrap();
    let mut mem = vec![Slot::default(); p.vars.len()];
    mem[var(&p, "S1")].b = true;
    p.scan(&mut mem, 10).unwrap();
    assert!(!mem[var(&p, "M1")].b && mem[var(&p, "H1")].b);
}

#[test]
fn impulsion_tp() {
    let io = io();
    let p = compile("VAR t : TP; END_VAR t(IN := S1, PT := T#30ms); M1 := t.Q;", &io).unwrap();
    let mut mem = vec![Slot::default(); p.vars.len()];
    let (s1, m1) = (var(&p, "S1"), var(&p, "M1"));
    mem[s1].b = true;
    let mut q = Vec::new();
    for _ in 0..6 {
        p.scan(&mut mem, 10).unwrap();
        q.push(mem[m1].b);
    }
    assert_eq!(q, vec![true, true, true, false, false, false], "impulsion de 30 ms même si IN reste à 1");
    mem[s1].b = false;
    p.scan(&mut mem, 10).unwrap();
    mem[s1].b = true;
    p.scan(&mut mem, 10).unwrap();
    assert!(mem[m1].b, "nouveau front : nouvelle impulsion");
}

#[test]
fn erreurs_des_blocs() {
    let io = io();
    let e = |s: &str| compile(s, &io).unwrap_err();
    let fc = "FUNCTION F : Void\nVAR_INPUT a : BOOL; END_VAR\nVAR_OUTPUT q : BOOL; END_VAR\nBEGIN\n q := a;\nEND_FUNCTION\n";
    assert!(e(&format!("{}F(q => M1);", fc)).contains("il manque le paramètre A"));
    assert!(e(&format!("{}F(a := S1, q := M1);", fc)).contains("=>"));
    assert!(e(&format!("{}F(a => M1);", fc)).contains(":="));
    assert!(e(&format!("{}F(a := S1, z := M1);", fc)).contains("pas de paramètre"));
    assert!(e(&format!("{}F(a := S1, q => S2);", fc)).contains("entrée"));
    assert!(e("FUNCTION F : Void\nVAR x : BOOL; END_VAR\nBEGIN\nEND_FUNCTION").contains("VAR_TEMP"));
    assert!(e("FUNCTION F : Void\nBEGIN\n F();\nEND_FUNCTION").contains("lui-même"));
    assert!(e("FUNCTION A : Void\nBEGIN\n B();\nEND_FUNCTION\nFUNCTION B : Void\nBEGIN\n A();\nEND_FUNCTION").contains("lui-même"));
    assert!(e("FUNCTION F : Void\nBEGIN\n M1 := TRUE;\n").contains("END_FUNCTION"));
    assert!(e("FUNCTION_BLOCK B\nVAR x : B; END_VAR\nBEGIN\nEND_FUNCTION_BLOCK").contains("lui-même"));
    assert!(e("FUNCTION_BLOCK B\nBEGIN\nEND_FUNCTION_BLOCK\nB();").contains("instance"));
    // Une erreur dans un bloc jamais appelé est quand même signalée, à la bonne ligne
    let r = e("FUNCTION F : Void\nBEGIN\n\n M1 := 3;\nEND_FUNCTION\nM1 := S1;");
    assert!(r.starts_with("Ligne 4"), "{}", r);
    // Le nom d'un bloc ne peut pas être celui d'une variable
    assert!(e("VAR F : BOOL; END_VAR\nFUNCTION F : Void\nBEGIN\nEND_FUNCTION").contains("bloc"));
}

#[test]
fn instances_imbriquees_et_export() {
    let src = r#"
VAR cell : Cellule; END_VAR
FUNCTION_BLOCK Moteur
VAR_INPUT cmd : BOOL; END_VAR
VAR_OUTPUT run : BOOL; END_VAR
BEGIN
  run := cmd;
END_FUNCTION_BLOCK
FUNCTION_BLOCK Cellule
VAR_INPUT go : BOOL; END_VAR
VAR m : Moteur; END_VAR
BEGIN
  m(cmd := go);
END_FUNCTION_BLOCK
cell(go := S1);
M1 := cell.m.run;
"#;
    let io = io();
    let p = compile(src, &io).unwrap();
    let mut mem = vec![Slot::default(); p.vars.len()];
    mem[var(&p, "S1")].b = true;
    p.scan(&mut mem, 10).unwrap();
    assert!(mem[var(&p, "M1")].b);
    let mut w = World::new();
    w.load(src).unwrap();
    let t = w.export_scl(src).unwrap();
    assert!(t.contains("FUNCTION_BLOCK \"MOTEUR\""), "{}", t);
    assert!(t.contains("      M : \"MOTEUR\";"), "{}", t);
    assert!(t.contains("#M(CMD := #GO);"), "{}", t);
    assert!(t.contains("DATA_BLOCK \"CELL\""), "{}", t);
    assert!(t.contains("\"CELL\"(GO := \"S1\");"), "{}", t);
    assert!(t.contains("\"M1\" := \"CELL\".M.RUN;"), "{}", t);
    assert!(t.contains("ORGANIZATION_BLOCK \"Main\""));
    let t2 = w.export_scl(PROG).unwrap();
    assert!(t2.contains("\"LearnIO_Donnees\".MARCHE := TRUE"), "{}", t2);
    assert!(t2.contains("#TEMPO(IN := #GO, PT := T#30ms);"), "{}", t2);
}

#[test]
fn adresses_absolues() {
    let io = io();
    let src = "VAR\n  marche AT %M2.1 : BOOL;\n  compte AT %MW10 : INT;\nEND_VAR\nIF %I0.0 THEN %M2.1 := TRUE; END_IF;\n%MW10 := %MW10 + 1;\n%Q0.0 := marche;\n";
    let p = compile(src, &io).unwrap();
    let mut mem = vec![Slot::default(); p.vars.len()];
    let first_in = io.iter().position(|d| d.1 && !d.2).unwrap();
    let first_out = io.iter().position(|d| !d.1 && !d.2).unwrap();
    mem[first_in].b = true;
    p.scan(&mut mem, 10).unwrap();
    assert!(mem[var(&p, "MARCHE")].b && mem[first_out].b, "%I0.0 → %M2.1 → %Q0.0");
    assert_eq!(mem[var(&p, "COMPTE")].i, 1);
    let e = |s: &str| compile(s, &io).unwrap_err();
    assert!(e("M1 := %M9.9;").contains("bit"));
    assert!(e("M1 := %M3.0;").contains("aucune variable"));
    assert!(e("VAR a AT %M1.0 : INT; END_VAR").contains("mot"));
    assert!(e("VAR a AT %M1.0 : BOOL; b AT %M1.0 : BOOL; END_VAR").contains("déjà"));
    assert!(e("VAR a AT %Q0.0 : BOOL; END_VAR").contains("usine"));
    assert!(e("VAR a AT %M1.0 : BOOL; END_VAR %I0.0 := TRUE;").contains("entrée"));
    // Export TIA : les adresses deviennent les noms
    let mut w = World::new();
    w.load(src).unwrap();
    let t = w.export_scl(src).unwrap();
    assert!(t.contains("#MARCHE := TRUE"), "{}", t);
}
