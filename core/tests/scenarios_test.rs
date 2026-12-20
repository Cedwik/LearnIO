// Scénarios de test joués sur une usine neuve (préparation de la 0.15)
use learnio_core::scenario::{compare, Scenario};

const SCENE: &str = include_str!("../../docs/modeles/tri.scene.txt");
const PROG: &str = include_str!("../../docs/exemples/tri.txt");

#[test]
fn scenario_du_tri_reussi() {
    let s = Scenario::parse(
        "// Mise en service du tri\ndurée 40 s\nà 0,5 s : appuie BP_MARCHE\nattendre M1 = 1 avant 1 s\nattendre H1 = 1 et M1 = 1 avant 1 s\njamais V1 = 1 et V1_RENTRE = 1 et V1_SORTI = 1\ntoujours perdues = 0\nà 20 s : vérifier MARCHE = 1\nà 30 s : appuie BP_ARRET pendant 300 ms\nà 31 s : vérifier M1 = 0\nà la fin : triées >= 3",
    )
    .unwrap();
    let r = s.run(SCENE, PROG).unwrap();
    assert!(r.passed(), "{}", r.text());
    assert_eq!(r.lines.len(), 7, "{}", r.text());
}

#[test]
fn scenario_qui_echoue_et_messages() {
    // Sans appuyer sur MARCHE : rien ne démarre
    let s = Scenario::parse("attendre M1 = 1 avant 2 s\nà la fin : triées >= 1\nà 1 s : vérifier H1 = 1").unwrap();
    let r = s.run(SCENE, PROG).unwrap();
    assert!(!r.passed());
    let t = r.text();
    assert!(t.contains("échoué\tligne 1") && t.contains("n'est pas arrivé avant 2,00 s"), "{}", t);
    assert!(t.contains("obtenu triées = 0"), "{}", t);
    // Forçage d'entrée, mémoire maintenue, potentiomètre absent : erreurs claires
    let s = Scenario::parse("à 0 s : maintenir MARCHE = 1\nattendre M1 = 1 avant 0,5 s\nà 1 s : forcer S2 = 1\nattendre V1 = 1 avant 1,5 s").unwrap();
    let r = s.run(SCENE, PROG).unwrap();
    assert!(r.passed(), "{}", r.text());
    let s = Scenario::parse("à 0 s : M1 = 1").unwrap();
    let r = s.run(SCENE, PROG).unwrap();
    assert!(!r.passed() && r.text().contains("est une sortie"), "{}", r.text());
    assert!(Scenario::parse("attendre XYZ = 1 avant 1 s").unwrap().run(SCENE, PROG).err().unwrap_or_default().contains("XYZ"));
}

#[test]
fn format_refuse_proprement() {
    for t in ["", "bonjour", "durée 20", "durée 11 min", "à 1 s M1 = 1", "attendre M1 = 1", "jamais M1 ?? 1", "à 1 s : appuie BP pendant", "attendre A = 1 et B = 1 et C = 1 et D = 1 et E = 1 avant 1 s", "à 1 s : NOM = 999999"] {
        assert!(Scenario::parse(t).is_err(), "« {} » doit être refusé", t);
    }
    // Collés ou espacés, virgule ou point
    assert!(Scenario::parse("attendre M1=1 avant 1.5 s\njamais V1>=1 et M1<>0").is_ok());
}

#[test]
fn comparer_deux_programmes() {
    let s = Scenario::parse("durée 10 s\nà 0,5 s : appuie BP_MARCHE").unwrap();
    let same = compare(SCENE, PROG, PROG, &s).unwrap();
    assert!(same.contains("Aucune différence"), "{}", same);
    let other = PROG.replace("H1 := marche;", "H1 := NOT marche;");
    let d = compare(SCENE, PROG, &other, &s).unwrap();
    assert!(d.contains("H1") && d.contains("A = 0, B = 1"), "{}", d);
}
