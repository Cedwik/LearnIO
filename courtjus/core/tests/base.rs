// Le cœur de Court-Jus : lecture vérifiée, repères, schéma unifilaire.
use courtjus_core::doc::{Doc, Genre, EXEMPLE, MAX_CIRCUITS, MAX_POINTS, MAX_TEXTE};
use courtjus_core::uni::{dessin, PAR_BANDE};

fn refus(src: &str) -> String {
    Doc::lire(src).expect_err("ce fichier aurait dû être refusé")
}

#[test]
fn la_maison_d_exemple_se_lit_et_se_reecrit_a_l_identique() {
    let d = Doc::lire(EXEMPLE).expect("la maison d'exemple est valide");
    assert_eq!((d.pieces.len(), d.circuits.len(), d.points.len()), (4, 5, 12));
    assert_eq!(d.resume(), "4 pièces, 5 circuits, 12 points");
    assert_eq!(d.tableau, Some((800, 490)));
    assert_eq!(d.general, (300, 40));
    assert_eq!(d.texte(), EXEMPLE, "le fichier est toujours écrit de la même façon");
    assert_eq!(Doc::lire(&d.texte()).unwrap(), d);
    let c = &d.circuits[4];
    assert!(c.lettre == 'E' && c.calibre == 16 && c.diff30 && c.cable == "XVB 3G2,5" && c.nom == "Salle de bain");
    assert!(d.points[9].genre == Genre::Appareil && d.points[9].texte == "Four");
}

#[test]
fn les_reperes_suivent_les_circuits() {
    let d = Doc::lire(EXEMPLE).unwrap();
    assert_eq!(d.reperes(), ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "C1", "C2", "D1", "E1", "E2"]);
    // Les points d'un circuit peuvent être mêlés à ceux des autres : le rang se compte par circuit.
    let d = Doc::lire("courtjus 1\ncircuit A 10 300 |\ncircuit Z 20 30 |\npoint Z prise 0 0\npoint A prise 0 0\npoint Z inter 0 0\npoint A lumiere 5 5\n").unwrap();
    assert_eq!(d.reperes(), ["Z1", "A1", "Z2", "A2"]);
    assert!(Doc::lire("courtjus 1\n").unwrap().reperes().is_empty());
}

#[test]
fn les_donnees_pour_le_site() {
    let d = Doc::lire(EXEMPLE).unwrap();
    let t = d.donnees();
    let l: Vec<Vec<&str>> = t.lines().map(|x| x.split('\t').collect()).collect();
    assert_eq!(l.len(), 1 + 4 + 5 + 12 + 1);
    assert_eq!(l[0], ["I", "Maison d'exemple", "", "", "", "230 V monophasé", "300", "40"]);
    assert_eq!(l[1], ["P", "0", "0", "480", "890", "Séjour"]);
    assert_eq!(l[6], ["C", "B", "20", "0", "XVB 3G2,5", "Prises séjour", "3"]);
    assert_eq!(l[9], ["C", "E", "16", "1", "XVB 3G2,5", "Salle de bain", "2"]);
    assert_eq!(l[19], ["X", "D", "appareil", "530", "30", "Four", "D1"]);
    assert_eq!(l[22], ["B", "800", "490"]);
    // Aucun texte accepté ne peut contenir de tabulation ni de saut de ligne : les champs ne se décalent jamais.
    assert!(Doc::lire("courtjus 1\ntitre a\tb\n").is_err());
    let vide = Doc::lire("courtjus 1\n").unwrap().donnees();
    assert_eq!(vide, "I\t\t\t\t\t230 V monophasé\t300\t40\n");
}

#[test]
fn textes_vides_commentaires_et_espaces() {
    let d = Doc::lire("\n# un commentaire\n  courtjus   1  \n\ntitre   Chez moi  \npiece 0 0 300 300\ncircuit A 16 300 | Cave\ncircuit B 16 30 XVB 3G2,5\npoint A appareil 10 10   Chauffe-eau  \n").unwrap();
    assert_eq!(d.titre, "Chez moi");
    assert_eq!(d.pieces[0].nom, "");
    assert_eq!((d.circuits[0].cable.as_str(), d.circuits[0].nom.as_str()), ("", "Cave"));
    assert_eq!((d.circuits[1].cable.as_str(), d.circuits[1].nom.as_str()), ("XVB 3G2,5", ""));
    assert_eq!(d.points[0].texte, "Chauffe-eau");
    assert_eq!(Doc::lire(&d.texte()).unwrap(), d, "relu à l'identique, textes vides compris");
}

#[test]
fn tout_ce_qui_est_faux_est_refuse_avec_sa_ligne() {
    for (src, attendu) in [
        ("", "Fichier vide"),
        ("bonjour\n", "Ligne 1 : ce n'est pas un fichier Court-Jus"),
        ("courtjus 2\n", "Ligne 1 : ce n'est pas un fichier Court-Jus"),
        ("courtjus 1\nmoteur 3\n", "Ligne 2 : ligne inconnue « moteur »"),
        ("courtjus 1\npiece 0 0 10 300 Petite\n", "Ligne 2 : pièce, largeur : entre 50 et 3000"),
        ("courtjus 1\npiece 5900 0 300 300 Loin\n", "Ligne 2 : la pièce sort du plan"),
        ("courtjus 1\npiece a 0 300 300 X\n", "Ligne 2 : pièce, position x : nombre attendu"),
        ("courtjus 1\npiece 99999999999 0 300 300 X\n", "nombre attendu"),
        ("courtjus 1\ncircuit a 16 300 |\n", "Ligne 2 : un circuit porte une lettre majuscule"),
        ("courtjus 1\ncircuit AB 16 300 |\n", "lettre majuscule"),
        ("courtjus 1\ncircuit A 16 300 |\ncircuit A 20 300 |\n", "Ligne 3 : le circuit A existe déjà"),
        ("courtjus 1\ncircuit A 0 300 |\n", "calibre du circuit (A) : entre 1 et 125"),
        ("courtjus 1\ncircuit A 16 100 |\n", "différentiel du circuit : 300 (général) ou 30"),
        ("courtjus 1\ncircuit A 16 300 un câble au nom vraiment beaucoup trop long | x\n", "câble trop long"),
        ("courtjus 1\npoint A prise 0 0\n", "Ligne 2 : le circuit « A » n'existe pas"),
        ("courtjus 1\ncircuit A 16 300 |\npoint A lampe 0 0\n", "Ligne 3 : genre de point inconnu"),
        ("courtjus 1\ncircuit A 16 300 |\npoint A prise -1 0\n", "point, position x : entre 0 et 6000"),
        ("courtjus 1\ncircuit A 16 300 |\npoint A prise 0 6001\n", "point, position y : entre 0 et 6000"),
        ("courtjus 1\ntableau 10\n", "tableau, position y : nombre attendu"),
        ("courtjus 1\ntableau 10 10 10\n", "tableau : deux nombres attendus"),
        ("courtjus 1\ngeneral 300\n", "intensité du différentiel général (A) : nombre attendu"),
        ("courtjus 1\ntitre a | b\n", "titre : caractère non permis"),
        ("courtjus 1\ntitre a\u{7}b\n", "titre : caractère non permis"),
    ] {
        let e = refus(src);
        assert!(e.contains(attendu), "« {} » → « {} », attendu « {} »", src.escape_debug(), e, attendu);
    }
    assert!(refus(&format!("courtjus 1\ntitre {}\n", "x".repeat(61))).contains("titre trop long (60 caractères au plus)"));
}

#[test]
fn les_limites_tiennent() {
    assert!(refus(&"x".repeat(MAX_TEXTE + 1)).contains("Fichier trop long"));
    let mut s = String::from("courtjus 1\n");
    for i in 0..MAX_CIRCUITS {
        s.push_str(&format!("circuit {} 16 300 |\n", (b'A' + i as u8) as char));
    }
    assert_eq!(Doc::lire(&s).unwrap().circuits.len(), 26);
    let mut pts = String::from("courtjus 1\ncircuit A 16 300 |\n");
    for _ in 0..MAX_POINTS {
        pts.push_str("point A prise 1 1\n");
    }
    assert_eq!(Doc::lire(&pts).unwrap().points.len(), MAX_POINTS);
    pts.push_str("point A prise 1 1\n");
    assert!(refus(&pts).contains("trop de points (500 au plus)"));
    let mut pcs = String::from("courtjus 1\n");
    for _ in 0..81 {
        pcs.push_str("piece 0 0 100 100\n");
    }
    assert!(refus(&pcs).contains("trop de pièces (80 au plus)"));
}

#[test]
fn n_importe_quel_texte_est_lu_ou_refuse_sans_tomber() {
    // Un petit générateur au hasard, toujours le même : des morceaux de fichier valides et du bruit, mélangés.
    let mots = ["courtjus 1", "piece", "circuit", "point", "tableau", "general", "titre", "A", "B", "prise", "inter", "300", "30", "-5", "999999", "|", "é", "\u{1F600}", "0", "450", "\t", "#", "  "];
    let mut g: u64 = 0x9E3779B97F4A7C15;
    let mut suiv = || {
        g ^= g << 13;
        g ^= g >> 7;
        g ^= g << 17;
        g
    };
    for _ in 0..4000 {
        let mut s = String::new();
        if suiv() % 4 != 0 {
            s.push_str("courtjus 1\n");
        }
        for _ in 0..(suiv() % 12) {
            for _ in 0..(suiv() % 7) {
                s.push_str(mots[(suiv() % mots.len() as u64) as usize]);
                s.push(' ');
            }
            s.push('\n');
        }
        if let Ok(d) = Doc::lire(&s) {
            assert_eq!(Doc::lire(&d.texte()).unwrap(), d, "ce qui est accepté se réécrit et se relit : {:?}", s);
            assert_eq!(d.reperes().len(), d.points.len());
            assert!(dessin(&d).starts_with("taille "));
        }
    }
}

/// Les éléments du dessin, par genre.
fn compte(dessin: &str, genre: &str) -> usize {
    dessin.lines().filter(|l| l.split(' ').next() == Some(genre)).count()
}

#[test]
fn l_unifilaire_montre_tout_ce_qui_est_decrit() {
    let d = Doc::lire(EXEMPLE).unwrap();
    let u = dessin(&d);
    let (l, h) = {
        let mut m = u.lines().next().unwrap().split(' ').skip(1).map(|x| x.parse::<i32>().unwrap());
        (m.next().unwrap(), m.next().unwrap())
    };
    assert!(l >= 420 && h > 300, "{} x {}", l, h);
    assert_eq!(compte(&u, "bande"), 1);
    // Un disjoncteur par circuit, le différentiel général et le 30 mA, un symbole par point
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole disj ")).count(), 5);
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole diff ")).count(), 2);
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole prise ")).count(), 6);
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole lumiere ")).count(), 3);
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole inter ")).count(), 2);
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole appareil ")).count(), 1);
    // Chaque repère y figure une fois, comme sur le plan
    for r in d.reperes() {
        assert_eq!(u.lines().filter(|x| x.starts_with("texte ") && x.ends_with(&format!(" 1 {}", r))).count(), 1, "repère {}", r);
    }
    for attendu in ["Arrivée : 230 V monophasé", "300 mA", "40 A", "30 mA", "20 A", "16 A", "XVB 3G1,5", "Prises séjour", "Four"] {
        assert!(u.lines().any(|x| x.starts_with("texte ") && x.ends_with(attendu)), "« {} » manque", attendu);
    }
    // Tout tient dans le dessin, et rien n'a de coordonnée négative
    for x in u.lines().skip(1) {
        let m: Vec<&str> = x.split(' ').collect();
        let nombres: Vec<i32> = match m[0] {
            "ligne" => m[1..5].iter().map(|v| v.parse().unwrap()).collect(),
            "noeud" | "bande" => m[1..3].iter().map(|v| v.parse().unwrap()).collect(),
            "symbole" => m[2..4].iter().map(|v| v.parse().unwrap()).collect(),
            "texte" => m[1..3].iter().map(|v| v.parse().unwrap()).collect(),
            autre => panic!("élément inconnu : {}", autre),
        };
        assert!(nombres.iter().all(|&v| v >= 0 && v <= l.max(h)), "{}", x);
    }
}

#[test]
fn l_unifilaire_sans_circuit_et_avec_beaucoup() {
    let vide = dessin(&Doc::lire("courtjus 1\n").unwrap());
    assert!(vide.contains("Aucun circuit pour l'instant.") && compte(&vide, "bande") == 1);
    assert_eq!(vide.lines().filter(|x| x.starts_with("symbole diff ")).count(), 1);
    // 26 circuits, dont 10 sous le 30 mA : quatre rangées, toutes reliées
    let mut s = String::from("courtjus 1\n");
    for i in 0..26u8 {
        s.push_str(&format!("circuit {} 16 {} XVB 3G2,5 | Circuit {}\n", (b'A' + i) as char, if i >= 16 { 30 } else { 300 }, i + 1));
    }
    for i in 0..26u8 {
        for _ in 0..(i % 4) {
            s.push_str(&format!("point {} prise 10 10\n", (b'A' + i) as char));
        }
    }
    let d = Doc::lire(&s).unwrap();
    let u = dessin(&d);
    assert_eq!(compte(&u, "bande"), 26usize.div_ceil(PAR_BANDE));
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole disj ")).count(), 26);
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole diff ")).count(), 2, "un seul différentiel 30 mA, même sur plusieurs rangées");
    assert_eq!(u.lines().filter(|x| x.starts_with("symbole prise ")).count(), d.points.len());
    // Les rangées se suivent sans se chevaucher et couvrent toute la hauteur
    let bandes: Vec<(i32, i32)> = u.lines().filter(|x| x.starts_with("bande ")).map(|x| { let m: Vec<i32> = x.split(' ').skip(1).map(|v| v.parse().unwrap()).collect(); (m[0], m[1]) }).collect();
    let mut y = 0;
    for (by, bh) in &bandes {
        assert_eq!(*by, y);
        y += bh;
    }
    let h: i32 = u.lines().next().unwrap().split(' ').nth(2).unwrap().parse().unwrap();
    assert_eq!(y, h);
    // Tous sous le 30 mA, ou aucun : le dessin reste complet
    for diff in [30, 300] {
        let mut s = String::from("courtjus 1\n");
        for i in 0..11u8 {
            s.push_str(&format!("circuit {} 16 {} |\n", (b'A' + i) as char, diff));
        }
        let u = dessin(&Doc::lire(&s).unwrap());
        assert_eq!(u.lines().filter(|x| x.starts_with("symbole diff ")).count(), if diff == 30 { 2 } else { 1 });
        assert_eq!(compte(&u, "bande"), 2);
    }
}
