// Tests du cœur de Court-Jus : lecture, repères officiels, traduction du format 1, schéma unifilaire, contrôle du dossier.
use courtjus_core::doc::{Doc, Nature, Pose, EXEMPLE, MAX_BAIES, MAX_CIRCUITS, MAX_DIFFS, MAX_POINTS, MAX_TEXTE};
use courtjus_core::sym::{self, Role, SYMBOLES};
use courtjus_core::uni::{dessin, PAR_BANDE};

fn refus(src: &str) -> String {
    Doc::lire(src).expect_err("ce texte devait être refusé")
}
fn reperes(d: &Doc) -> Vec<String> {
    d.points.iter().map(|p| d.repere(p)).collect()
}
/// Les éléments du dessin qui commencent par ce mot.
fn compte(dessin: &str, debut: &str) -> usize {
    dessin.lines().filter(|l| l.starts_with(debut)).count()
}
const BASE: &str = "courtjus 2\ncircuit A disj C 16 1 3 encastre 0 XVB Cca 3G1,5 | Éclairage\n";

#[test]
fn la_maison_d_exemple_se_lit_et_se_reecrit_a_l_identique() {
    let d = Doc::lire(EXEMPLE).unwrap();
    assert_eq!(d.texte(), EXEMPLE);
    assert_eq!((d.pieces.len(), d.circuits.len(), d.points.len(), d.diffs.len(), d.baies.len()), (4, 5, 13, 2, 8));
    assert_eq!(d.resume(), "4 pièces, 5 circuits, 13 points");
    assert_eq!(Doc::lire(&d.texte()).unwrap(), d);
}

#[test]
fn les_reperes_suivent_le_rgie() {
    // Un point lumineux ou une prise porte la lettre du circuit et son numéro ; un interrupteur porte le
    // numéro de ce qu'il commande (Livre 1, sous-section 3.1.2.1).
    let d = Doc::lire(EXEMPLE).unwrap();
    assert_eq!(reperes(&d), ["A1", "A1", "A2", "A2", "B1", "B2", "B3", "C1", "C2", "D1", "E1", "E1", "E2"]);
    // Plusieurs lampes commandées ensemble partagent un numéro ; un double allumage en commande deux ;
    // une boîte ne porte que la lettre ; ce qui est avant le tableau ne porte rien.
    let d = Doc::lire(&format!(
        "{}point A 1 lumiere - 10 10\npoint A 1 lumiere - 20 10\npoint A 2 applique - 30 10\npoint A 1+2 inter_double - 40 10\npoint A 2 boite_d - 50 10\npoint - 0 compteur - 60 10\n",
        BASE
    ))
    .unwrap();
    assert_eq!(reperes(&d), ["A1", "A1", "A2", "A1+2", "A", ""]);
}

#[test]
fn les_numeros_se_remettent_en_ordre() {
    // Un nouveau point (numéro 0) prend le numéro suivant ; un trou se referme ; l'interrupteur suit sa lampe.
    let d = Doc::lire(&format!("{}point A 2 lumiere - 10 10\npoint A 5 lumiere - 20 10\npoint A 5 inter - 30 10\npoint A 0 prise_te - 40 10\npoint A 0 prise_te - 50 10\n", BASE)).unwrap();
    assert_eq!(reperes(&d), ["A1", "A2", "A2", "A3", "A4"]);
    // La lampe disparue : l'interrupteur redevient « à relier », la boîte passe en fin de circuit.
    let d = Doc::lire(&format!("{}point A 1 lumiere - 10 10\npoint A 3 inter - 30 10\npoint A 3 boite_d - 40 10\npoint A 2+3 inter_double - 50 10\n", BASE)).unwrap();
    assert_eq!(reperes(&d), ["A1", "A?", "A", "A?"]);
    assert_eq!((d.points[1].n, d.points[2].n), (0, 0));
    // Deux fois le même numéro commandé n'en fait qu'un ; l'ordre des deux numéros est rangé.
    let d = Doc::lire(&format!("{}point A 1 lumiere - 10 10\npoint A 2 lumiere - 20 10\npoint A 2+1 inter_double - 30 10\npoint A 1+1 inter_double - 40 10\n", BASE)).unwrap();
    assert_eq!(reperes(&d), ["A1", "A2", "A1+2", "A1"]);
    // Ce qui est accepté se réécrit et se relit à l'identique.
    assert_eq!(Doc::lire(&d.texte()).unwrap(), d);
}

#[test]
fn un_schema_de_la_version_0_1_est_traduit_sans_rien_perdre() {
    let v1 = "courtjus 1\ntitre Maison\nadresse Rue du Test 1\nresponsable Jean\ndate 26/12/2026\narrivee 230 V monophasé\ngeneral 300 63\npiece 0 0 480 890 Séjour\n\
circuit A 10 300 XVB 3G1,5 | Éclairage\ncircuit E 16 30 XVB 5G2,5 | Salle de bain\npoint A lumiere 240 400\npoint A inter 430 500\npoint A lumiere 660 180\npoint E prise 820 790 Rasoir\npoint E appareil 700 700 Sèche-linge\ntableau 800 490\n";
    let d = Doc::lire(v1).unwrap();
    assert_eq!((d.titre.as_str(), d.adresse.as_str(), d.responsable.as_str(), d.date.as_str()), ("Maison", "Rue du Test 1", "Jean", "26/12/2026"));
    assert_eq!((d.tension.as_str(), d.nature), ("230 V", Nature::Mono));
    // Le différentiel général, et le 30 mA derrière lui pour les circuits qui le demandaient
    assert_eq!(d.diffs.len(), 2);
    assert_eq!((d.diffs[0].ma, d.diffs[0].a, d.diffs[0].amont), (300, 63, 0));
    assert_eq!((d.diffs[1].ma, d.diffs[1].amont), (30, 1));
    assert_eq!((d.circuits[0].diff, d.circuits[1].diff), (1, 2));
    assert_eq!((d.circuits[0].calibre, d.circuits[0].protection().as_str(), d.circuits[0].cable.as_str()), (10, "C10", "XVB 3G1,5"));
    // Le nombre de conducteurs est lu dans le nom du câble ; le mode de pose, que la 0.1 ne connaissait pas, reste à dire.
    assert_eq!((d.circuits[0].cond, d.circuits[1].cond, d.circuits[0].pose), (3, 5, Pose::Inconnu));
    // Les lampes et les prises sont numérotées ; l'interrupteur, que la 0.1 numérotait à tort, est à relier.
    assert_eq!(reperes(&d), ["A1", "A?", "A2", "E1", "E2"]);
    assert_eq!(d.points[3].sym.id, "prise_te");
    assert_eq!((d.points[3].texte.as_str(), d.points[4].texte.as_str()), ("Rasoir", "Sèche-linge"));
    assert_eq!(d.tableau, Some((800, 490)));
    assert_eq!((d.compteur, d.terre), (false, false), "la 0.1 ne dessinait ni compteur ni terre");
    assert!(d.texte().starts_with("courtjus 2\n"));
    assert_eq!(Doc::lire(&d.texte()).unwrap(), d);
    // Le contrôle du dossier dit ce que la traduction n'a pas pu deviner.
    let c = d.controle();
    assert!(c.contains("point:1\tCircuit A : dire ce que commande"), "{}", c);
    assert!(c.contains("circuit:A\tCircuit A : le mode de pose"), "{}", c);
    // La maison d'exemple de la 0.1, telle qu'elle était enregistrée dans les navigateurs
    let ancien = "courtjus 1\ntitre Maison d'exemple\narrivee 230 V monophasé\ngeneral 300 40\ncircuit A 10 300 XVB 3G1,5 | Éclairage\npoint A lumiere 240 400\npoint A inter 430 500\n";
    assert_eq!(reperes(&Doc::lire(ancien).unwrap()), ["A1", "A?"]);
    assert_eq!(Doc::lire("courtjus 1\narrivee 3x400 V + N triphasé\n").unwrap().nature, Nature::Tri);
}

#[test]
fn textes_vides_commentaires_et_espaces() {
    let d = Doc::lire("  courtjus 2  \n\n# un commentaire\n  titre   Chez moi  \npiece 0 0 100 100\ncircuit A disj C 16 1 3 ? 0 | \npoint A 0 prise_te - 10 10\n").unwrap();
    assert_eq!(d.titre, "Chez moi");
    assert_eq!((d.pieces[0].nom.as_str(), d.circuits[0].cable.as_str(), d.circuits[0].nom.as_str(), d.points[0].texte.as_str()), ("", "", "", ""));
    assert_eq!(Doc::lire(&d.texte()).unwrap(), d);
    // Sans ligne « diff », un différentiel général est posé d'office.
    assert_eq!(d.diffs.len(), 1);
    assert_eq!(d.diffs[0].etiquette(), "40/0.3A");
}

#[test]
fn tout_ce_qui_est_faux_est_refuse_avec_sa_ligne() {
    assert!(refus("").contains("Fichier vide"));
    assert!(refus("bonjour\n").starts_with("Ligne 1 :"));
    assert!(refus("courtjus 3\n").starts_with("Ligne 1 :"));
    for (src, mot) in [
        ("courtjus 2\nmachin 3\n", "ligne inconnue"),
        ("courtjus 2\narrivee 230 V\n", "ligne inconnue"), // ligne du format 1
        ("courtjus 1\ntension 230 V\n", "ligne inconnue"), // ligne du format 2
        ("courtjus 2\nnature carre\n", "nature du courant"),
        ("courtjus 2\ncompteur 2\n", "0 ou 1"),
        ("courtjus 2\nalim 9 encastre XVB\n", "entre 2 et 7"),
        ("courtjus 2\ndiff 1 40 30 Z 0\n", "type du différentiel"),
        ("courtjus 2\ndiff 1 40 30 A 0\ndiff 1 40 30 A 0\n", "existe déjà"),
        ("courtjus 2\ndiff 1 40 5 A 0\n", "sensibilité"),
        ("courtjus 2\npiece 0 0 10 100 x\n", "largeur"),
        ("courtjus 2\npiece 5900 0 200 100 x\n", "sort du plan"),
        ("courtjus 2\nbaie trappe h 10 10 80\n", "porte ou fenetre"),
        ("courtjus 2\nbaie porte z 10 10 80\n", "horizontal"),
        ("courtjus 2\nbaie porte h 10 10 5\n", "largeur"),
        ("courtjus 2\nbaie porte h 10 10 80 3\n", "cinq valeurs"),
        ("courtjus 1\nbaie porte h 10 10 80\n", "ligne inconnue"),
        ("courtjus 2\ncircuit a disj C 16 1 3 ? 0 x\n", "lettre majuscule"),
        ("courtjus 2\ncircuit A turbo C 16 1 3 ? 0 x\n", "protection du circuit"),
        ("courtjus 2\ncircuit A disj Z 16 1 3 ? 0 x\n", "courbe du disjoncteur"),
        ("courtjus 2\ncircuit A fus C 16 1 3 ? 0 x\n", "type du fusible"),
        ("courtjus 2\ncircuit A disj C 500 1 3 ? 0 x\n", "calibre"),
        ("courtjus 2\ncircuit A disj C 16 1 1 ? 0 x\n", "conducteurs"),
        ("courtjus 2\ncircuit A disj C 16 1 3 volant 0 x\n", "mode de pose"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 7 x\n", "partie ancienne"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\ncircuit A disj C 16 1 3 ? 0 x\n", "existe déjà"),
        ("courtjus 2\npoint Z 0 prise - 1 1\n", "n'existe pas"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 soucoupe - 1 1\n", "symbole inconnu"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 disj - 1 1\n", "symbole inconnu"), // dessin de l'unifilaire, pas un point
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 compteur - 1 1\n", "avant le tableau"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint - 0 prise - 1 1\n", "appartenir à un circuit"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 1+2 prise - 1 1\n", "deux numéros"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 prise 3 1 1\n", "mention"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 prise_multi 12 1 1\n", "mention"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 detecteur LASER 1 1\n", "mention"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 domo_i LL 1 1\n", "mention"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 autre A<b> 1 1\n", "mention"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 0 prise - 7000 1\n", "position x"),
        ("courtjus 2\ncircuit A disj C 16 1 3 ? 0 x\npoint A 999 prise - 1 1\n", "numéro du point"),
        ("courtjus 2\ntableau 1\n", "position y"),
        ("courtjus 2\ntitre a|b\n", "caractère non permis"),
    ] {
        let e = refus(src);
        assert!(e.contains(mot), "{:?} : attendu « {} », reçu « {} »", src, mot, e);
        assert!(e.starts_with(&format!("Ligne {} :", src.lines().count())), "{:?} : {}", src, e);
    }
    // Ce qui ne se voit qu'une fois tout le fichier lu
    assert!(refus("courtjus 2\ncircuit A disj C 16 4 3 ? 0 x\n").contains("le différentiel 4 n'existe pas"));
    assert!(refus("courtjus 2\ndiff 1 40 300 A 0\ndiff 2 40 30 A 5\n").contains("n'existe pas"));
    assert!(refus("courtjus 2\ndiff 1 40 300 A 0\ndiff 2 40 30 A 1\ndiff 3 40 30 A 2\n").contains("directement sur l'alimentation"));
    assert!(refus("courtjus 2\ndiff 1 40 300 A 1\n").contains("directement sur l'alimentation"));
    assert!(refus(&format!("courtjus 2\ntitre {}\n", "x".repeat(61))).contains("trop long"));
}

#[test]
fn les_limites_tiennent() {
    let mut s = String::from("courtjus 2\n");
    for i in 0..MAX_CIRCUITS {
        s.push_str(&format!("circuit {} disj C 16 1 3 ? 0 x\n", (b'A' + i as u8) as char));
    }
    assert!(Doc::lire(&s).is_ok());
    for _ in 0..MAX_POINTS {
        s.push_str("point A 0 prise_te - 1 1\n");
    }
    let d = Doc::lire(&s).unwrap();
    assert_eq!(d.points.len(), MAX_POINTS);
    assert_eq!(d.repere(&d.points[MAX_POINTS - 1]), format!("A{}", MAX_POINTS));
    assert!(dessin(&d).starts_with("taille "));
    assert!(refus(&format!("{}point A 0 prise_te - 1 1\n", s)).contains("trop de points"));
    let mut t = String::from("courtjus 2\n");
    for i in 1..=MAX_DIFFS {
        t.push_str(&format!("diff {} 40 30 A 0\n", i));
    }
    assert!(Doc::lire(&t).is_ok());
    assert!(refus(&format!("{}diff 1 40 30 A 0\n", t)).contains("trop de différentiels"));
    assert!(refus(&format!("courtjus 2\n{}", "# x\n".repeat(MAX_TEXTE / 4))).contains("trop long"));
    let b = "baie porte h 50 0 80\n".repeat(MAX_BAIES);
    assert!(Doc::lire(&format!("courtjus 2\n{}", b)).is_ok());
    assert!(refus(&format!("courtjus 2\n{}baie porte h 50 0 80\n", b)).contains("trop de portes"));
    let p = "piece 0 0 100 100 x\n".repeat(81);
    assert!(refus(&format!("courtjus 2\n{}", p)).contains("trop de pièces"));
}

#[test]
fn n_importe_quel_texte_est_lu_ou_refuse_sans_tomber() {
    // Un petit générateur au hasard, toujours le même : des morceaux de fichier valides et du bruit, mélangés.
    let mots = [
        "courtjus 1", "courtjus 2", "piece", "baie", "porte", "fenetre", "h", "v", "80", "100", "circuit", "point", "tableau", "general", "titre", "diff", "alim", "nature", "mono", "A", "B", "-", "prise", "prise_te", "lumiere", "inter", "inter_double", "boite_d", "compteur",
        "autre", "detecteur", "IR", "disj", "fus", "C", "gG", "encastre", "?", "300", "30", "1", "2", "3", "1+2", "-5", "999999", "|", "é", "\u{1F600}", "0", "450", "\t", "#", "  ",
    ];
    let mut g: u64 = 0x9E3779B97F4A7C15;
    let mut suiv = || {
        g ^= g << 13;
        g ^= g >> 7;
        g ^= g << 17;
        g
    };
    let mut lus = 0;
    for tour in 0..6000 {
        let mut s = String::new();
        if suiv() % 5 != 0 {
            s.push_str(if tour % 2 == 0 { "courtjus 2\n" } else { "courtjus 1\n" });
        }
        if suiv() % 2 == 0 {
            s.push_str(if tour % 2 == 0 { "circuit A disj C 16 1 3 ? 0 x\ncircuit B fus gG 20 1 4 apparent 1 y\n" } else { "circuit A 16 300 x\ncircuit B 20 30 y\n" });
        }
        for _ in 0..(suiv() % 12) {
            for _ in 0..(suiv() % 9) {
                s.push_str(mots[(suiv() % mots.len() as u64) as usize]);
                s.push(' ');
            }
            s.push('\n');
        }
        if let Ok(d) = Doc::lire(&s) {
            lus += 1;
            assert_eq!(Doc::lire(&d.texte()).unwrap(), d, "ce qui est accepté se réécrit et se relit : {:?}", s);
            assert!(dessin(&d).starts_with("taille "));
            assert!(!d.donnees().is_empty());
            let _ = (d.controle(), d.legende());
        }
    }
    assert!(lus > 200, "trop peu de textes acceptés pour que l'essai vaille : {}", lus);
}

#[test]
fn l_unifilaire_montre_tout_ce_que_le_rgie_demande() {
    let d = Doc::lire(EXEMPLE).unwrap();
    let u = dessin(&d);
    // Alimentation : nature du courant, tension, compteur, canalisation, sectionneur de terre et prise de terre
    for attendu in ["symbole ca1 ", "symbole compteur ", "symbole sect_terre ", "symbole terre ", " 230 V", " XVB Cca 3G10"] {
        assert!(u.contains(attendu), "manque « {} »", attendu);
    }
    // Deux différentiels et cinq disjoncteurs, avec l'écriture du tableau 2.23
    assert_eq!(compte(&u, "symbole disj "), 7);
    for attendu in [" DIFF 1", " 40/0.3A", " DIFF 2", " 40/0.03A", " type A", " C16", " C20", " XVB Cca 3G1,5", " Éclairage"] {
        assert!(u.contains(attendu), "manque « {} »", attendu);
    }
    // Chaque canalisation porte son mode de pose (cinq circuits et l'alimentation) et ses trois conducteurs
    assert_eq!(compte(&u, "symbole pose_encastre "), 6);
    // Chaque point est là : 3 lampes, 3 interrupteurs (chacun à la suite de sa lampe), 6 prises, le four
    assert_eq!((compte(&u, "symbole lumiere "), compte(&u, "symbole inter "), compte(&u, "symbole prise_te "), compte(&u, "symbole four ")), (3, 3, 6, 1));
    assert_eq!(compte(&u, "bande "), 1);
    // Les numéros : 1 et 2 pour A, 1 à 3 pour B, 1 et 2 pour C, 1 pour D, 1 et 2 pour E
    let nums = u.lines().filter(|l| l.starts_with("texte ") && l.split(' ').nth(5) == Some("f")).count();
    assert_eq!(nums, 10);

    // Lampes groupées, double allumage, boîtes, partie ancienne, fusible, plus de trois conducteurs, commande à relier
    let d = Doc::lire(
        "courtjus 2\ncircuit A fus gG 16 1 5 apparent 1 VOB 2,5 | Vieux circuit\npoint A 1 lumiere - 10 10\npoint A 1 lumiere - 20 10\npoint A 1 lumiere - 30 10\npoint A 2 applique - 40 10 Terrasse\n\
point A 1+2 inter_double - 50 10\npoint A 1 vv - 60 10\npoint A 2 boite_d - 70 10\npoint A 0 boite - 80 10\npoint A 0 bp - 90 10\npoint A 3 prise_multi 3 95 10\n",
    )
    .unwrap();
    let u = dessin(&d);
    assert_eq!(compte(&u, "symbole lumiere "), 1, "trois lampes de même numéro : un seul symbole");
    assert!(u.contains(" x3"), "et leur nombre");
    assert_eq!(compte(&u, "symbole inter_double "), 2, "le double allumage figure auprès des deux numéros qu'il commande");
    assert_eq!((compte(&u, "symbole vv "), compte(&u, "symbole boite_d "), compte(&u, "symbole boite "), compte(&u, "symbole bp ")), (1, 1, 1, 1));
    assert_eq!(compte(&u, "disque "), 2);
    assert!(u.contains("symbole prise_multi") && u.lines().any(|l| l.starts_with("symbole prise_multi") && l.ends_with(" 3")));
    for attendu in ["symbole fus ", " gG 16A", " partie ancienne", "symbole pose_apparent ", " Terrasse", " 0 f 5", " 1 f ?"] {
        assert!(u.contains(attendu), "manque « {} »\n{}", attendu, u);
    }
    assert_eq!(compte(&u, "symbole disj "), 1, "seul le différentiel garde le symbole du disjoncteur");
    // Le trait du circuit est tracé avant ses boîtes, qui le cachent
    let trait_c = u.lines().position(|l| l.starts_with("ligne 84 ") && l.split(' ').nth(3) == Some("84") && u.lines().filter(|m| *m == l).count() == 1 && l.contains(" 84 ")).unwrap_or(0);
    let boite = u.lines().position(|l| l.starts_with("disque ")).unwrap();
    assert!(trait_c < boite);
}

#[test]
fn l_unifilaire_sans_circuit_avec_beaucoup_et_avec_plusieurs_differentiels() {
    let u = dessin(&Doc::lire("courtjus 2\n").unwrap());
    assert!(u.contains("Aucun circuit"));
    assert_eq!(compte(&u, "bande "), 1);
    // Vingt circuits : sept par rangée, trois rangées, et la barre qui se poursuit est annoncée
    let mut s = String::from("courtjus 2\ndiff 1 63 300 A 0\ndiff 2 40 30 A 1\n");
    for i in 0..20u8 {
        s.push_str(&format!("circuit {} disj C 16 {} 3 encastre 0 XVB Cca 3G2,5 | n{}\n", (b'A' + i) as char, if i >= 12 { 2 } else { 1 }, i));
        s.push_str(&format!("point {} 0 prise_te - 10 10\n", (b'A' + i) as char));
    }
    let d = Doc::lire(&s).unwrap();
    let u = dessin(&d);
    assert_eq!(compte(&u, "bande "), 20usize.div_ceil(PAR_BANDE));
    assert_eq!(compte(&u, "symbole disj "), 22);
    assert_eq!(compte(&u, "symbole prise_te "), 20);
    assert!(u.contains("suite de DIFF 1") && u.contains("suite de DIFF 2") && u.contains("suite page suivante"));
    // Les rangées se suivent sans trou ni recouvrement
    let mut y = 0;
    for l in u.lines().filter(|l| l.starts_with("bande ")) {
        let f: Vec<i32> = l.split(' ').skip(1).map(|v| v.parse().unwrap()).collect();
        assert_eq!(f[0], y);
        y += f[1];
    }
    assert!(u.starts_with(&format!("taille {} {}\n", 84 + 7 * 168 + 20, y)));
    // Trois différentiels sur l'alimentation, dont un sans circuit : chacun est dessiné, sur une barre commune
    let d = Doc::lire("courtjus 2\ndiff 1 40 300 A 0\ndiff 2 40 30 B 0\ndiff 3 40 30 A 0\ncircuit A disj C 16 1 3 ? 0 x\ncircuit B disj C 32 2 5 ? 0 Borne\n").unwrap();
    let u = dessin(&d);
    assert_eq!(compte(&u, "symbole disj "), 5);
    for attendu in [" DIFF 1", " DIFF 2", " DIFF 3", " type B"] {
        assert!(u.contains(attendu), "manque « {} »", attendu);
    }
    assert_eq!(compte(&u, "noeud "), 3 + 1, "trois prises sur la barre d'alimentation, et la terre");
}

#[test]
fn le_controle_dit_ce_qui_manque_au_dossier() {
    let d = Doc::lire(EXEMPLE).unwrap();
    let c = d.controle();
    for attendu in ["cartouche\tL'adresse", "cartouche\tLe nom du responsable", "cartouche\tLa qualité", "cartouche\tLe numéro", "cartouche\tLa version", "cartouche\tLa date"] {
        assert!(c.contains(attendu), "manque « {} » dans\n{}", attendu, c);
    }
    assert_eq!(c.lines().count(), 6, "{}", c);
    let complet = EXEMPLE.replace("tension 230 V\n", "adresse Rue du Test 1, 4000 Liège\nresponsable Jean Dupont\nqualite Électricien\nnumero 2026-01\nversion 1\ndate 26/12/2026\ntension 230 V\n");
    let d = Doc::lire(&complet).unwrap();
    assert_eq!(d.controle(), "", "un dossier complet n'a plus rien à signaler");
    // Chaque manque est dit, avec l'endroit où le corriger
    let d = Doc::lire("courtjus 2\ncircuit A disj C 16 1 3 ? 0 | x\ncircuit B disj C 16 1 3 encastre 0 XVB | y\npoint B 0 inter - 1 1\npoint B 0 autre - 2 2\npoint B 0 autre VMC 3 3\n").unwrap();
    let c = d.controle();
    for attendu in [
        "tableau\tLe tableau n'est pas posé",
        "circuit:A\tCircuit A : le type et la section du câble manquent.",
        "circuit:A\tCircuit A : le mode de pose",
        "circuit:A\tCircuit A : il n'alimente encore rien.",
        "point:0\tCircuit B : dire ce que commande « Interrupteur (symbole général) ».",
        "point:1\tCircuit B : donner un code",
        "legende\tLégende : décrire le symbole « VMC »",
    ] {
        assert!(c.contains(attendu), "manque « {} » dans\n{}", attendu, c);
    }
    assert!(Doc::lire("courtjus 2\n").unwrap().controle().contains("plan\tAucun circuit"));
}

#[test]
fn la_legende_reprend_les_symboles_hors_tableau() {
    let d = Doc::lire(&format!("{}point A 0 autre VMC 1 1\npoint A 0 autre VMC 2 2 Ventilation mécanique\npoint A 0 batterie - 3 3 10 kWh\npoint A 0 batterie - 4 4\npoint A 0 prise_te - 5 5\n", BASE)).unwrap();
    assert_eq!(d.legende(), "autre\tVMC\tVentilation mécanique\nbatterie\t\tBatterie");
    assert_eq!(Doc::lire(EXEMPLE).unwrap().legende(), "");
}

#[test]
fn le_catalogue_des_symboles_est_sain() {
    let cat = sym::catalogue();
    assert_eq!(cat.lines().count(), SYMBOLES.len());
    let mut ids: Vec<&str> = SYMBOLES.iter().map(|s| s.id).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), SYMBOLES.len(), "identifiant en double");
    assert!(SYMBOLES.iter().filter(|s| s.role != Role::Tech).count() >= 80, "le tableau 2.23 compte plus de 80 symboles");
    for s in SYMBOLES {
        assert!(s.id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_'), "{}", s.id);
        assert!(!s.nom.is_empty() && !s.nom.contains('\t'));
        // Un dessin n'est fait que de chemins et de textes simples : rien qui puisse devenir autre chose dans la page
        for o in s.dessin.split(';') {
            let (k, reste) = o.split_at(1);
            match k {
                "p" | "g" | "f" | "w" => assert!(reste.chars().all(|c| "0123456789MmLlHhVvAaCcSsZz .-,".contains(c)), "{} : {}", s.id, o),
                "?" => assert!("LSPDE".contains(&reste[..1]) && reste[1..].chars().all(|c| "0123456789MmLlHhVvAaCcSsZz .-,".contains(c)), "{} : {}", s.id, o),
                "t" => assert!(reste.split(',').count() == 4 && reste.chars().all(|c| c.is_alphanumeric() || ",.-".contains(c)), "{} : {}", s.id, o),
                "m" => assert!(reste.split(',').count() == 3 && reste.chars().all(|c| c.is_ascii_digit() || ",.-".contains(c)), "{} : {}", s.id, o),
                _ => panic!("{} : ordre inconnu {}", s.id, o),
            }
        }
        assert_eq!(s.hors, matches!(s.id, "batterie" | "autre"), "{}", s.id);
    }
    // Ceux dont le reste du cœur a besoin par leur nom
    for id in ["disj", "fus", "compteur", "sect_terre", "terre", "ca1", "ca3", "cc", "pose_encastre", "pose_apparent", "pose_conduit", "pose_conduit_encastre", "pose_souterrain", "pose_aerien", "prise_te", "lumiere", "inter", "appareil"] {
        assert!(sym::trouve(id).is_some(), "{}", id);
    }
    for p in [Pose::Encastre, Pose::Apparent, Pose::Conduit, Pose::ConduitEncastre, Pose::Souterrain, Pose::Aerien] {
        assert!(sym::trouve(p.symbole().unwrap()).is_some());
    }
}

#[test]
fn les_murs_distinguent_l_exterieur_des_cloisons() {
    let d = Doc::lire(EXEMPLE).unwrap();
    let m = d.murs();
    let long = |ext: bool| m.iter().filter(|x| x.ext == ext).map(|x| x.b - x.a).sum::<i32>();
    // La maison d'exemple fait 850 sur 890 : son tour est extérieur, le reste est fait de cloisons, comptées une fois.
    assert_eq!(long(true), 2 * (850 + 890));
    assert_eq!(long(false), 890 + 370 + 370);
    assert!(m.iter().all(|x| x.b > x.a));
    // Une pièce seule : quatre murs extérieurs. Deux pièces qui se touchent sur une partie d'un côté : la partie
    // commune est une cloison, le reste de chaque côté est extérieur.
    let d = Doc::lire("courtjus 2\npiece 0 0 300 300 A\n").unwrap();
    assert_eq!((d.murs().len(), d.murs().iter().filter(|x| x.ext).count()), (4, 4));
    let d = Doc::lire("courtjus 2\npiece 0 0 300 300 A\npiece 300 100 200 400 B\n").unwrap();
    let m = d.murs();
    let v300: Vec<(i32, i32, bool)> = m.iter().filter(|x| x.vertical && x.fixe == 300).map(|x| (x.a, x.b, x.ext)).collect();
    assert_eq!(v300, [(100, 300, false), (0, 100, true), (300, 500, true)]);
    // Une pièce dessinée dans une autre (un placard) : ses murs sont des cloisons.
    let d = Doc::lire("courtjus 2\npiece 0 0 500 500 A\npiece 100 100 100 100 Placard\n").unwrap();
    assert_eq!(d.murs().iter().filter(|x| x.ext).count(), 4);
    assert_eq!(d.murs().iter().filter(|x| !x.ext).count(), 4);
    assert!(Doc::lire("courtjus 2\n").unwrap().murs().is_empty());
}

#[test]
fn les_portes_et_les_fenetres() {
    let d = Doc::lire(EXEMPLE).unwrap();
    assert!(d.baies.iter().all(|b| d.sur_un_mur(b)), "celles de la maison d'exemple sont toutes sur un mur");
    assert_eq!(d.baies.iter().filter(|b| b.porte).count(), 4);
    let don = d.donnees();
    let o: Vec<&str> = don.lines().filter(|l| l.starts_with("O\t")).collect();
    assert_eq!(o.len(), 8);
    assert_eq!(o[0], "O\tporte\tv\t850\t440\t90\t1");
    assert!(d.donnees().lines().filter(|l| l.starts_with("M\t")).count() >= 8);
    assert_eq!(Doc::lire(&d.texte()).unwrap(), d);
    // Une porte qui n'est plus sur un mur (la pièce a bougé) est signalée, pas effacée.
    let d = Doc::lire("courtjus 2\npiece 0 0 300 300 A\nbaie porte h 150 0 80\nbaie fenetre v 300 280 100\nbaie porte h 150 10 80\nbaie porte v 150 0 80\n").unwrap();
    assert_eq!(d.baies.iter().map(|b| d.sur_un_mur(b)).collect::<Vec<_>>(), [true, false, false, false]);
    let c = d.controle();
    assert!(c.contains("baie:1\tUne fenêtre n'est plus sur un mur") && c.contains("baie:2\tUne porte n'est plus sur un mur") && !c.contains("baie:0"), "{}", c);
}
