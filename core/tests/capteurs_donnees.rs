// 0.21 : capteurs réglés par des données (portée, matière, couleur, modèle), sans toucher au moteur.
use learnio_core::scene::Layout;
use learnio_core::world::World;

fn monde(scene: &str) -> World {
    let mut w = World::new();
    w.load_scene(scene).unwrap();
    w.load("M1 := TRUE;").unwrap();
    w.set_run(true);
    w
}

/// Position x de la première caisse quand le capteur `n` passe à 1 pour la première fois.
fn x_au_premier_front(scene: &str, n: &str) -> f32 {
    let mut w = monde(scene);
    for _ in 0..3000 {
        w.step(10.0);
        if w.io(n) {
            return w.sim.boxes.first().map(|b| b.x).unwrap_or(-1.0);
        }
    }
    panic!("{} n'a jamais vu de caisse", n);
}

/// Nombre de fronts montants du capteur `n` en `s` secondes.
fn fronts(w: &mut World, n: &str, s: f32) -> u32 {
    let (mut av, mut c) = (false, 0);
    for _ in 0..(s * 100.0) as usize {
        w.step(10.0);
        let v = w.io(n);
        if v && !av {
            c += 1;
        }
        av = v;
    }
    c
}

const BASE: &str = "learnio-scene 1\ngrid 8 4\nsrc 0 1 E carton max 1\nconv 1 1 E M1\nconv 2 1 E\nconv 3 1 E\nconv 4 1 E\nbin 5 1\n";

/// Usine au format `v` : une bande de 8 m, un capteur D à x = 5 m, des caisses `src`. Renvoie l'avant puis l'arrière
/// de la caisse au front montant et au front descendant (None si le capteur ne la voit pas).
fn fronts_vus(v: u8, src: &str, opt: &str) -> (Option<f32>, Option<f32>) {
    let sc = format!("learnio-scene {}\nsol 12 4\nsrc 0.5 1.5 0 0 {} max 1\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsens 5 1.5 0 {}\n", v, src, opt);
    let mut w = monde(&sc);
    let (mut av, mut ar, mut p) = (None, None, false);
    for _ in 0..3000 {
        w.step(10.0);
        let v = w.io("D");
        if let Some(b) = w.sim.boxes.first() {
            if v && !p {
                av = Some(b.x + b.len / 2.0);
            }
            if !v && p {
                ar = Some(b.x - b.len / 2.0);
            }
        }
        p = v;
    }
    (av, ar)
}

fn fronts_reels(v: u8, src: &str, opt: &str) -> (f32, f32) {
    let (av, ar) = fronts_vus(v, src, opt);
    (av.expect("jamais vue"), ar.expect("jamais relâchée"))
}

#[test]
fn distances_reelles_de_detection() {
    // Cellule : à 1 quand l'avant atteint le faisceau, à 0 quand l'arrière le quitte (3 cm près : un cycle avance de 1,2 cm)
    for src in ["carton petit", "carton", "carton grand", "carton mesure 20x20x15", "metal mesure 80x55x60"] {
        let (av, ar) = fronts_reels(5, src, "0 opt D");
        assert!((av - 5.0).abs() < 0.03 && (ar - 5.0).abs() < 0.03, "{} : {} {}", src, av, ar);
        // Détection directe, portée de 60 cm (toute la largeur de la bande) : comme la cellule, sans réflecteur en face
        let (av, ar) = fronts_reels(5, src, "0 opt D portee=60 modele=diffus");
        assert!((av - 5.0).abs() < 0.03 && (ar - 5.0).abs() < 0.03, "détection directe, {} : {} {}", src, av, ar);
        // Formats 1 à 4 : elle visait le long de la bande et voyait l'avant arriver à moins de sa portée. Reculée
        // d'autant, elle voit l'avant au même endroit.
        for cm in [10, 60, 250] {
            let (av, ar) = fronts_reels(4, src, &format!("0 opt D portee={} modele=diffus", cm));
            assert!((5.0 - av - cm as f32 / 100.0).abs() < 0.03, "{}, ancienne portée {} cm : avant vu à {} m", src, cm, 5.0 - av);
            assert!((5.0 - ar - cm as f32 / 100.0).abs() < 0.03, "ancienne portée {} cm : relâchée à {}", cm, ar);
        }
    }
    // La tête est au bord de la bande (30 cm de l'axe) et vise en travers : une portée courte ne voit que les caisses
    // assez larges. Largeurs : petite 25 cm (face à 17,5 cm de la tête), moyenne 40 (10 cm), grande 50 (5 cm).
    for (cm, vues) in [(10, [false, true, true]), (15, [false, true, true]), (20, [true, true, true]), (60, [true, true, true])] {
        for (k, src) in ["carton petit", "carton", "carton grand"].iter().enumerate() {
            for angle in ["0", "180"] {
                let vu = fronts_vus(5, src, &format!("{} opt D portee={}", angle, cm)).0.is_some();
                assert_eq!(vu, vues[k], "portée {} cm, {}, tête tournée de {}°", cm, src, angle);
            }
        }
    }
    // Elle ne voit pas la caisse d'une ligne voisine, ni devant elle (trop loin) ni dans son dos
    for y in ["0.5", "2.5"] {
        let sc = format!("learnio-scene 5\nsol 12 4\nsrc 0.5 1.5 0 0 carton max 1\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nconv 5 {} 0 0 M2 long 8\nsens 5 {} 0 0 opt D portee=60\n", y, y);
        let mut w = monde(&sc);
        assert_eq!(fronts(&mut w, "D", 12.0), 0, "ligne voisine à y = {}", y);
    }
    // Laser : la valeur lue est la distance entre la tête et l'avant de la caisse
    let sc = "learnio-scene 5\nsol 12 4\nsrc 0.5 1.5 0 0 carton petit max 1\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsens 7 1.5 0 0 las L\n";
    let mut w = monde(sc);
    let mut n = 0;
    for _ in 0..600 {
        w.step(10.0);
        let v = w.io_int("L") as f32 / 27648.0 * 5.0;
        if let Some(b) = w.sim.boxes.first() {
            let d = 7.0 - (b.x + b.len / 2.0);
            if d > 0.05 && d < 4.9 {
                assert!((v - d).abs() < 0.03, "laser : lu {} m, réel {} m", v, d);
                n += 1;
            }
        }
    }
    assert!(n > 50);
}

#[test]
fn anciennes_scenes_gardent_le_centre_des_caisses() {
    // Le centre de la caisse est à la même place qu'avant quand elle est vue : au capteur (formats 1 et 2),
    // ou 42 cm avant lui (format 3), pour chaque taille de caisse.
    let x = |v: u8, src: &str| x_au_premier_front(&format!("learnio-scene {}\nsol 12 4\nsrc 0.5 1.5 0 0 {} max 1\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsens 5 1.5 0 0 opt D\n", v, src), "D");
    for src in ["carton petit", "carton", "carton grand"] {
        assert!((x(2, src) - 5.0).abs() < 0.04, "{} : {}", src, x(2, src));
        assert!((x(3, src) - 4.58).abs() < 0.04, "{} : {}", src, x(3, src));
    }
    let corps = |v: u8| format!("learnio-scene {}\n# note\nsol 12 4\nconv 5 1.5 0 0 M1 long 8\nsens 3 1.5 0 0 opt A nf haut\nsens 4 1.5 0 0 ind B\nstop 5 1.5 0 0 BT\nsens 6 1.5 0 0 las L\nsens 7 1.5 0 0 bal P\nsens 8 1.5 0 0 opt R portee=60\n", v);
    let attendu = |a: &str, b: &str, l: &str| format!("learnio-scene 5\n# note\nsol 12 4\nconv 5 1.5 0 0 M1 long 8\nsens {} 1.5 0 0 opt A nf haut\nsens {} 1.5 0 0 ind B\nstop 5.25 1.5 0 0 BT\nsens {} 1.5 0 0 las L\nsens 7 1.5 0 0 bal P\nsens 7.4 1.5 0 0 opt R portee=60\n", a, b, l);
    assert_eq!(Layout::parse(&corps(2)).unwrap().v2, attendu("3.23", "4.23", "6.33"));
    assert_eq!(Layout::parse(&corps(3)).unwrap().v2, attendu("2.83", "3.83", "5.83"));
    // Format 4 : seule la détection directe recule, de son ancienne portée (elle visait le long de la bande)
    assert_eq!(Layout::parse(&corps(4)).unwrap().v2, corps(5).replace("sens 8 1.5 0 0 opt R portee=60", "sens 7.4 1.5 0 0 opt R portee=60"));
    // Le format 5 n'est plus touché
    assert_eq!(Layout::parse(&corps(5)).unwrap().v2, corps(5));
    // Une ancienne portée de 2,5 m : reculée de 2,5 m, et 60 cm en travers (toute la largeur de la bande)
    let l = Layout::parse("learnio-scene 4\nsol 12 4\nconv 5 1.5 0 0 M1 long 8\nsens 8 1.5 0 0 opt R nf portee=250 metal modele=diffus\n").unwrap();
    assert_eq!(l.v2, "learnio-scene 5\nsol 12 4\nconv 5 1.5 0 0 M1 long 8\nsens 5.5 1.5 0 0 opt R nf portee=60 metal modele=diffus\n");
    // Dans une courbe : il avance le long de l'arc
    let l = Layout::parse("learnio-scene 2\nsol 12 8\ncourbe 2 2 0 0 M1 rayon 2 angle 90\nsens 2 2 0 0 opt A\n").unwrap();
    let s = l.sensors[0].p;
    assert!((s.a - 0.115).abs() < 0.01 && (((s.x - 2.0).powi(2) + (s.y - 4.0).powi(2)).sqrt() - 2.0).abs() < 0.001, "{:?}", s);
    assert!(Layout::parse(&l.v2).is_ok(), "{}", l.v2);
}

#[test]
fn dimensions_des_caisses() {
    // Au hasard : chaque cote reste dans ses limites, et les caisses sont différentes
    let sc = "learnio-scene 4\nsol 12 4\nsrc 0.5 1.5 0 0 mix mesure 30-70x25-50x15-60 cadence 1200\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsens 6 1.5 0 0 opt H haut\nsens 7 1.5 0 0 bal P\n";
    let mut w = monde(sc);
    let mut vues: Vec<(i32, i32, i32)> = Vec::new();
    for _ in 0..12000 {
        w.step(10.0);
        let bs = &w.sim.boxes;
        for b in bs.iter().filter(|b| b.state == learnio_core::scene::BoxState::On) {
            assert!((0.299..0.701).contains(&b.len) && (0.249..0.501).contains(&b.wid) && (0.149..0.601).contains(&b.hgt), "{:?}", b);
            assert!((1000..=16_000).contains(&b.weight()), "{}", b.weight());
            let c = ((b.len * 100.0).round() as i32, (b.wid * 100.0).round() as i32, (b.hgt * 100.0).round() as i32);
            if !vues.contains(&c) {
                vues.push(c);
            }
        }
        // La cellule haute ne voit que ce qui dépasse 49 cm
        let sous = bs.iter().find(|b| (b.x - 6.0).abs() < b.len / 2.0 - 0.02);
        if let Some(b) = sous {
            assert_eq!(w.io("H"), b.hgt > 0.49, "{:?}", b);
        }
    }
    assert!(vues.len() > 20, "{}", vues.len());
    // Les trois tailles courantes gardent leur poids
    for (t, g) in [("carton petit", 1500), ("carton", 3000), ("carton grand", 6000), ("metal petit", 4000), ("metal", 9000), ("metal grand", 16000)] {
        let mut w = monde(&format!("learnio-scene 4\nsol 6 4\nsrc 0.5 1.5 0 0 {}\nconv 3 1.5 0 0 M1 long 4\n", t));
        for _ in 0..150 {
            w.step(10.0);
        }
        assert_eq!(w.sim.boxes[0].weight(), g, "{}", t);
    }
    for bad in ["10x20x20", "90x40x40", "50x60x40", "50x40x70", "50x40", "50x40x40x40", "50-40x40x40", "axbxc", "50x40x", "", "300x40x40", "-5x40x40"] {
        assert!(Layout::parse(&format!("learnio-scene 4\nsol 6 4\nsrc 0.5 1.5 0 0 carton mesure {}\n", bad)).is_err(), "« {} » doit être refusé", bad);
    }
}

#[test]
fn files_butees_et_tables() {
    // Butée levée : l'avant s'arrête contre elle, même quand le centre est encore sur la bande d'avant ; les suivantes
    // attendent sans se chevaucher.
    let sc = "learnio-scene 4\nsol 12 4\nsrc 0.5 1.5 0 0 carton mesure 20-80x20-55x15-60 cadence 1000\nconv 3 1.5 0 0 M1 long 4\nconv 7 1.5 0 0 M1 long 4\nstop 5.1 1.5 0 0 B1\nbin 9.5 1.5 0 0\n";
    let mut w = World::new();
    w.load_scene(sc).unwrap();
    w.load("M1 := TRUE; B1 := TRUE;").unwrap();
    w.set_run(true);
    for _ in 0..2500 {
        w.step(10.0);
    }
    let mut bs = w.sim.boxes.clone();
    bs.sort_by(|a, b| b.x.partial_cmp(&a.x).unwrap());
    assert!(bs.len() >= 4, "{}", bs.len());
    assert!((bs[0].x + bs[0].len / 2.0 - 5.1).abs() < 0.01, "{:?}", bs[0]);
    for p in bs.windows(2) {
        let jeu = (p[0].x - p[0].len / 2.0) - (p[1].x + p[1].len / 2.0);
        assert!(jeu > 0.14 && jeu < 0.2, "jeu entre deux caisses : {}", jeu);
    }
    assert_eq!(w.sim.lost + w.sim.sorted(), 0);
    // Dans une courbe de 90° puis tout droit : la longueur suit la bande
    let mut w = monde("learnio-scene 4\nsol 12 8\nsrc 0.5 1.5 0 0 carton grand max 1\nconv 2 1.5 0 0 M1 long 2\ncourbe 3 1.5 0 0 M1 rayon 1 angle 90\nconv 4 4.5 0 90 M1 long 4\n");
    for _ in 0..500 {
        w.step(10.0);
    }
    let b = w.sim.boxes[0];
    assert!(b.y > 3.0 && (b.ang - std::f32::consts::FRAC_PI_2).abs() < 0.02, "{:?}", b);
}

#[test]
fn filtres_matiere_et_couleur() {
    let sc = "learnio-scene 1\ngrid 8 4\nsrc 0 1 E mix cadence 1500\nconv 1 1 E M1\nconv 2 1 E\nconv 3 1 E\nbin 4 1\nsens 2 1 ind I\nsens 3 1 opt M metal\n";
    let mut w = monde(sc);
    let mut w2 = monde(sc);
    let (i, m) = (fronts(&mut w, "I", 40.0), fronts(&mut w2, "M", 40.0));
    assert!(i >= 3 && i.abs_diff(m) <= 1, "cellule « metal » = inductif : {} {}", i, m);
    let sc = "learnio-scene 1\ngrid 8 4\nsrc 0 1 E carton cadence 1500 couleurs\nconv 1 1 E M1\nconv 2 1 E\nconv 3 1 E\nbin 4 1\nsens 2 1 opt T\nsens 3 1 opt R rouge\n";
    let (mut a, mut b) = (monde(sc), monde(sc));
    let (t, r) = (fronts(&mut a, "T", 40.0), fronts(&mut b, "R", 40.0));
    assert!(r >= 1 && r < t, "seulement les rouges : {} sur {}", r, t);
}

#[test]
fn options_refusees() {
    for bad in [
        "sens 4 1 opt D portee=5",
        "sens 4 1 opt D portee=600",
        "sens 4 1 opt D portee=abc",
        "sens 4 1 opt D portee=20 portee=30",
        "sens 4 1 las D portee=20",
        "sens 4 1 ind D metal",
        "sens 4 1 opt D metal carton",
        "sens 4 1 opt D rouge vert",
        "sens 4 1 opt D modele=ABC",
        "sens 4 1 opt D modele=un_nom_bien_trop_long",
        "sens 4 1 opt D modele=a modele=b",
        "sens 4 1 bal D rouge",
    ] {
        assert!(Layout::parse(&format!("{}{}\n", BASE, bad)).is_err(), "« {} » doit être refusé", bad);
    }
    assert!(Layout::parse(&format!("{}sens 4 1 opt D nf haut portee=50 carton bleu modele=diffus_2\n", BASE)).is_ok());
}
