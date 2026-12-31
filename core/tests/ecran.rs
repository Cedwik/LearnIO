// 0.37.0 : écran opérateur et liste d'alarmes (lignes « ecran » et « alarme » de la scène).
use learnio_core::scenario::Scenario;
use learnio_core::scene::Layout;
use learnio_core::world::World;

const SC: &str = "learnio-scene 5\nsol 12 8\nconv 2 3 0 0 M1 long 2\nbtn vert BP\nlamp vert H1\n";
const ECRAN: &str = "ecran titre Ligne de tri\necran voyant rouge H1 Défaut général\necran valeur DB.N Caisses\necran reglage DB.CONS 0 100 Consigne (%)\necran bouton vert DB.CMD Marche\necran choix DB.MODE Mode = Arrêt | Auto | Pas à pas\nalarme defaut DB.AL1 Moteur M1 : pas de retour de marche\nalarme avert DB.AL2 Niveau bas\n";
const PROG: &str = "DATA_BLOCK DB\nVAR\n  N, CONS, MODE : INT;\n  CMD, AL1, AL2 : BOOL;\n  VU : INT;\nEND_VAR\nEND_DATA_BLOCK\nM1 := DB.MODE = 1;\nIF DB.CMD THEN DB.VU := DB.VU + 1; END_IF;\nDB.AL1 := BP;\nDB.AL2 := DB.CONS > 50;\n";

fn monde(prog: &str) -> World {
    let mut w = World::new();
    w.load_scene(&format!("{}{}", SC, ECRAN)).unwrap();
    w.load(prog).unwrap();
    w.set_run(true);
    w
}
fn v(w: &World, n: &str) -> i32 {
    w.value_of(n).unwrap()
}

#[test]
fn commandes() {
    let mut w = monde(PROG);
    assert!(w.hmi_set(4, 1), "choix Mode = Auto");
    w.step(10.0);
    assert_eq!(v(&w, "M1"), 1);
    assert!(w.hmi_set(2, 250) && v(&w, "DB.CONS") == 100, "réglage borné à 100");
    assert!(w.hmi_set(2, -5) && v(&w, "DB.CONS") == 0, "et à 0");
    assert!(!w.hmi_set(4, 3) && !w.hmi_set(4, -1), "choix inconnu refusé");
    assert!(!w.hmi_set(0, 1) && !w.hmi_set(1, 1) && !w.hmi_set(99, 1), "un voyant et une valeur ne s'écrivent pas");
    // bouton : à 1 tant qu'il est enfoncé
    w.hmi_set(3, 1);
    w.step(50.0);
    assert_eq!((v(&w, "DB.CMD"), v(&w, "DB.VU")), (1, 5));
    w.hmi_set(3, 0);
    w.step(20.0);
    assert_eq!((v(&w, "DB.CMD"), v(&w, "DB.VU")), (0, 5));
    // appui et relâchement entre deux cycles : l'automate le voit un cycle
    w.hmi_set(3, 1);
    w.hmi_set(3, 0);
    w.step(30.0);
    assert_eq!((v(&w, "DB.CMD"), v(&w, "DB.VU")), (0, 6));
    // la commande depuis l'écran n'est pas un forçage : un exercice compte toujours
    assert!(w.goals_dump().starts_with('-'), "{}", w.goals_dump());
}

#[test]
fn alarmes() {
    let mut w = monde(PROG);
    w.step(20.0);
    assert_eq!(v(&w, "alarmes"), 0);
    // défaut : reste après disparition tant qu'il n'est pas acquitté
    w.set_button(0, true);
    w.step(20.0);
    assert_eq!(v(&w, "alarmes"), 1);
    w.set_button(0, false);
    w.step(20.0);
    assert_eq!(v(&w, "alarmes"), 1);
    w.hmi_ack(Some(0));
    assert_eq!(v(&w, "alarmes"), 0);
    // acquitté pendant qu'il est présent : s'efface en disparaissant
    w.set_button(0, true);
    w.step(20.0);
    w.hmi_ack(None);
    w.step(20.0);
    assert_eq!(v(&w, "alarmes"), 1);
    assert_eq!(v(&w, "DB.AL1"), 1, "acquitter ne change pas la variable");
    w.set_button(0, false);
    w.step(20.0);
    assert_eq!(v(&w, "alarmes"), 0);
    // avertissement : s'efface tout seul
    w.hmi_set(2, 60);
    w.step(20.0);
    assert_eq!(v(&w, "alarmes"), 1);
    w.hmi_set(2, 40);
    w.step(20.0);
    assert_eq!(v(&w, "alarmes"), 0);
    // journal, du plus récent au plus ancien
    let d = w.hmi_dump();
    let j: Vec<String> = d.lines().filter(|l| l.starts_with('J')).map(|l| l.split('\t').skip(2).collect::<Vec<_>>().join(":")).collect();
    assert_eq!(j, ["1:2", "1:1", "0:2", "0:3", "0:1", "0:3", "0:2", "0:1"], "{}", d);
    // remise à zéro et nouveau programme : liste vide
    w.set_button(0, true);
    w.step(20.0);
    w.reset();
    assert!(!w.hmi_dump().contains("J\t") && v(&w, "alarmes") == 0);
}

#[test]
fn journal_borne() {
    let mut w = monde(PROG);
    for _ in 0..200 {
        w.set_button(0, true);
        w.step(10.0);
        w.set_button(0, false);
        w.step(10.0);
    }
    assert_eq!(w.hmi_dump().lines().filter(|l| l.starts_with('J')).count(), learnio_core::hmi::MAX_JOURNAL);
}

#[test]
fn variable_absente_ou_non_inscriptible() {
    let mut w = monde("M1 := BP;");
    let etats = |w: &World| w.hmi_dump().lines().filter(|l| l.starts_with('I') || l.starts_with('A')).map(|l| l.split('\t').nth(1).unwrap().to_string()).collect::<String>();
    assert_eq!(etats(&w), "1000000", "seul le voyant H1 (sortie de l'usine) est relié");
    assert!(!w.hmi_set(4, 1));
    w.load(PROG).unwrap();
    assert_eq!(etats(&w), "1222211");
    // valeurs lues dans un compteur et une temporisation, mais pas écrites
    let mut w = World::new();
    w.load_scene("learnio-scene 5\nsol 12 8\nconv 2 3 0 0 M1 long 2\nbtn vert BP\necran valeur C.CV Compte\necran reglage C.CV 0 9 Compte\necran voyant vert T.Q Fini\n").unwrap();
    w.load("VAR\n  C : CTU;\n  T : TON;\nEND_VAR\nC(CU := BP, PV := 2);\nT(IN := TRUE, PT := T#10ms);\n").unwrap();
    w.set_run(true);
    w.set_button(0, true);
    w.step(20.0);
    assert_eq!(w.hmi_dump(), "T\t20\nI\t1\t1\nI\t1\t1\nI\t1\t1\n");
}

#[test]
fn texte_de_la_scene() {
    // relue et réécrite sans perte, au format courant comme depuis le format 1
    let a = Layout::parse(&format!("{}{}", SC, ECRAN)).unwrap();
    assert_eq!(a.hmi.to_text(), ECRAN);
    assert!(a.v2.ends_with(ECRAN));
    let v1 = format!("learnio-scene 1\ngrid 12 8\nconv 1 3 E M1\nsens 1 3 opt S1\n{}btn vert BP\nlamp vert H1\n", ECRAN);
    let b = Layout::parse(&v1).unwrap();
    assert!(b.v2.contains(ECRAN) && b.v2.contains("btn vert BP"), "{}", b.v2);
    assert_eq!(Layout::parse(&b.v2).unwrap().hmi.to_text(), ECRAN);
    // format 4 : les lignes d'écran ne décalent pas les pièces
    let v4 = format!("learnio-scene 4\nsol 12 8\nconv 2 3 0 0 M1 long 2\n{}src 1 3 0 0 carton\nsens 2 3 0 0 opt S1\nbtn vert BP\nlamp vert H1\n", ECRAN);
    let c = Layout::parse(&v4);
    if let Ok(c) = c {
        assert!(c.v2.contains(ECRAN), "{}", c.v2);
    }
}

#[test]
fn refus_clairs() {
    let cas = [
        ("ecran", "élément d'écran inconnu"),
        ("ecran jauge X Y", "élément d'écran inconnu"),
        ("ecran voyant mauve H1 X", "couleur attendue"),
        ("ecran voyant vert H1", "libellé attendu"),
        ("ecran voyant vert 9X Truc", "nom de variable"),
        ("ecran voyant vert A..B Truc", "nom de variable"),
        ("ecran reglage X 10 5 Truc", "MIN plus petit"),
        ("ecran reglage X a 5 Truc", "MIN plus petit"),
        ("ecran choix X Mode Auto | Manuel", "s'écrit : ecran choix"),
        ("ecran choix X Mode = Auto", "de 2 à 6"),
        ("ecran choix X Mode = A | | B", "nom d'un choix"),
        ("ecran valeur X Un libellé beaucoup trop long pour tenir", "trop long"),
        ("alarme grave X Truc", "une alarme s'écrit"),
        ("alarme defaut X", "texte de l'alarme"),
        ("alarme defaut X Un\nalarme avert X Deux", "déjà son alarme"),
        ("ecran titre A\necran titre B", "un seul titre"),
    ];
    for (l, attendu) in cas {
        let e = Layout::parse(&format!("{}{}\n", SC, l)).err().unwrap_or_else(|| panic!("accepté à tort : {}", l));
        assert!(e.contains(attendu) && e.contains("ligne"), "« {} » attendu dans « {} »", attendu, e);
    }
    let trop: String = (0..13).map(|k| format!("ecran valeur X{} N\n", k)).collect();
    assert!(Layout::parse(&format!("{}{}", SC, trop)).err().unwrap().contains("12 au plus"));
    let trop: String = (0..25).map(|k| format!("alarme avert X{} N\n", k)).collect();
    assert!(Layout::parse(&format!("{}{}", SC, trop)).err().unwrap().contains("24 au plus"));
}

#[test]
fn dans_un_scenario() {
    let s = Scenario::parse("durée 3 s\nà 0,1 s : DB.MODE = 1\nà 0,5 s : vérifier M1 = 1\nà 0,6 s : appuie DB.CMD pendant 0,1 s\nà 1 s : vérifier DB.VU = 10\nà 1 s : appuie BP pendant 0,2 s\nà 1,5 s : vérifier alarmes = 1\nà 1,6 s : acquitter\nà 1,8 s : vérifier alarmes = 0\n").unwrap();
    let r = s.run(&format!("{}{}", SC, ECRAN), PROG).unwrap();
    assert!(r.passed(), "{}", r.text());
    // un bouton inconnu, ou un bouton de l'écran dont la variable n'est pas dans le programme : dit clairement
    let rate = |prog: &str, ligne: &str| {
        let s = Scenario::parse(ligne).unwrap();
        match s.run(&format!("{}{}", SC, ECRAN), prog) {
            Ok(r) => r.text(),
            Err(e) => e,
        }
    };
    assert!(rate(PROG, "à 1 s : appuie RIEN\n").contains("n'est pas un bouton"), "{}", rate(PROG, "à 1 s : appuie RIEN\n"));
    assert!(rate("M1 := BP;", "à 1 s : appuie DB.CMD\n").contains("n'existe pas dans le programme"));
}

// ----- Le modèle « Modes de marche » -----
const M_SC: &str = include_str!("../../docs/modeles/modes.scene.txt");
const M_PR: &str = include_str!("../../docs/exemples/modes.txt");
fn joue(essai: &str) {
    let r = Scenario::parse(essai).unwrap().run(M_SC, M_PR).unwrap();
    let ko: Vec<String> = r.lines.iter().filter(|l| !l.ok).map(|l| format!("ligne {} : {}", l.line, l.text)).collect();
    assert!(ko.is_empty(), "{}", ko.join("\n"));
}

#[test]
fn modele_modes_auto_et_lot() {
    joue("durée 60 s\nà 0,5 s : vérifier H_INIT = 1\nà 0,5 s : DB_POSTE.LOT.VOULU = 3\nà 1 s : appuie BP_MARCHE pendant 0,3 s\nà 1,5 s : vérifier M1 = 1 et COL_V = 1\nà la fin : DB_POSTE.LOT.FAIT = 3 et DB_POSTE.MARCHE = 0 et M1 = 0\nà la fin : perdues = 0 et triées = 3\n");
    // un nouvel appui lance un nouveau lot
    joue("durée 100 s\nà 0,5 s : DB_POSTE.LOT.VOULU = 2\nà 1 s : appuie BP_MARCHE pendant 0,3 s\nà 50 s : vérifier DB_POSTE.LOT.FAIT = 2\nà 51 s : appuie BP_MARCHE pendant 0,3 s\nà 51,5 s : vérifier DB_POSTE.LOT.FAIT = 0 et DB_POSTE.MARCHE = 1\nà la fin : DB_POSTE.LOT.FAIT = 2 et triées = 4 et perdues = 0\n");
}

#[test]
fn modele_modes_manuel_pas_a_pas_et_alarmes() {
    // manuel : chaque mouvement tant qu'on tient ; BP_MARCHE sans effet
    joue("durée 12 s\nà 0,2 s : DB_CMD.MODE = 1\nà 1 s : appuie BP_MARCHE pendant 0,3 s\nà 1,5 s : vérifier M1 = 0 et DB_POSTE.MARCHE = 0\nà 2 s : appuie DB_CMD.AVANCE pendant 1 s\nà 2,5 s : vérifier M1 = 1\nà 3,5 s : vérifier M1 = 0\nà 4 s : appuie DB_CMD.POUSSE pendant 2 s\nà 5,8 s : vérifier V1_SORTI = 1\nà 8 s : vérifier V1 = 0 et V1_RENTRE = 1\n");
    // pas à pas : une étape par appui
    joue("durée 14 s\nà 0,2 s : DB_CMD.MODE = 2\nà 0,3 s : forcer S2 = 0\nà 1 s : appuie BP_MARCHE pendant 0,3 s\nà 1,8 s : vérifier DB_POSTE.ETAPE = 0 et DB_POSTE.MARCHE = 1\nà 2 s : appuie DB_CMD.PAS pendant 1 s\nà 3,5 s : vérifier DB_POSTE.ETAPE = 1\nà 4 s : forcer S2 = 1\nà 5 s : vérifier DB_POSTE.ETAPE = 1 et M1 = 0\nà 5,5 s : appuie DB_CMD.PAS pendant 3 s\nà 8,4 s : vérifier DB_POSTE.ETAPE = 2 et V1_SORTI = 1\nà 9 s : appuie DB_CMD.PAS pendant 0,2 s\nà 11,5 s : vérifier DB_POSTE.ETAPE = 3 et V1_RENTRE = 1\n");
    // arrêt d'urgence : alarme, acquitter ne réarme pas, réarmer ne relance pas, retour en position initiale
    joue("durée 60 s\nà 1 s : appuie BP_MARCHE pendant 0,3 s\nà 5 s : appuie ARU pendant 1 s\nà 5,5 s : vérifier M1 = 0 et COL_R = 1 et alarmes = 1\nà 6,5 s : acquitter\nà 7 s : appuie BP_MARCHE pendant 0,3 s\nà 7,5 s : vérifier DB_ALARMES.URGENCE = 1 et DB_POSTE.MARCHE = 0\nà 8 s : appuie BP_REARM pendant 0,3 s\nà 8,5 s : vérifier alarmes = 0 et M1 = 0 et COL_R = 0\nà 9 s : appuie BP_INIT pendant 0,3 s\nà 9,5 s : vérifier DB_POSTE.ETAPE = 10\nattendre H_INIT = 1 avant 30 s\nà 40 s : vérifier H_INIT = 1 et M1 = 0\nà 41 s : appuie BP_MARCHE pendant 0,3 s\nà 41,5 s : vérifier M1 = 1\nà la fin : perdues = 0\n");
    // vérin bloqué (détecteur sorti en panne) : défaut au bout de 4 s
    joue("durée 14 s\nà 0,3 s : forcer V1_SORTI = 0\nà 1 s : appuie BP_MARCHE pendant 0,3 s\nà 2 s : forcer S2 = 1\nà 5 s : vérifier alarmes = 0 et V1 = 1\nà 7 s : vérifier DB_ALARMES.VERIN = 1 et V1 = 0 et alarmes = 1\n");
    // plus de caisse : simple avertissement, qui s'efface quand une caisse arrive
    joue("durée 20 s\nà 0,3 s : forcer S2 = 0\nà 1 s : appuie BP_MARCHE pendant 0,3 s\nà 10 s : vérifier alarmes = 0\nà 12 s : vérifier alarmes = 1 et M1 = 1 et DB_ALARMES.DEFAUT = 0\nà 13 s : forcer S2 = 1\nà 13,5 s : vérifier alarmes = 0\n");
}
