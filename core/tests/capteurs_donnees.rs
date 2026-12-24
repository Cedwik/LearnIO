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

/// Usine au format 3 : une bande de 8 m, un capteur à x = 5 m. Renvoie l'avant puis l'arrière de la caisse
/// (caisse de 0,84 m) au front montant et au front descendant.
fn fronts_reels(opt: &str) -> (f32, f32) {
    let sc = format!("learnio-scene 3\nsol 12 4\nsrc 0.5 1.5 0 0 carton max 1\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsens 5 1.5 0 0 {}\n", opt);
    let mut w = monde(&sc);
    let (mut av, mut ar, mut p) = (None, None, false);
    for _ in 0..3000 {
        w.step(10.0);
        let v = w.io("D");
        if let Some(b) = w.sim.boxes.first() {
            if v && !p {
                av = Some(b.x + 0.42);
            }
            if !v && p {
                ar = Some(b.x - 0.42);
            }
        }
        p = v;
    }
    (av.expect("jamais vue"), ar.expect("jamais relâchée"))
}

#[test]
fn distances_reelles_de_detection() {
    // Cellule : à 1 quand l'avant atteint le faisceau, à 0 quand l'arrière le quitte (3 cm près : un cycle avance de 1 à 2 cm)
    let (av, ar) = fronts_reels("opt D");
    assert!((av - 5.0).abs() < 0.03 && (ar - 5.0).abs() < 0.03, "cellule : {} {}", av, ar);
    // Détection directe : l'avant est à la portée réglée
    for cm in [10, 20, 60, 100, 250] {
        let (av, ar) = fronts_reels(&format!("opt D portee={} modele=diffus", cm));
        assert!((5.0 - av - cm as f32 / 100.0).abs() < 0.03, "portée {} cm : avant vu à {} m", cm, 5.0 - av);
        assert!((ar - 5.0).abs() < 0.03, "portée {} cm : relâchée à {}", cm, ar);
    }
    // Laser : la valeur lue est la distance entre la tête et l'avant de la caisse
    let sc = "learnio-scene 3\nsol 12 4\nsrc 0.5 1.5 0 0 carton max 1\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsens 7 1.5 0 0 las L\n";
    let mut w = monde(sc);
    let mut n = 0;
    for _ in 0..600 {
        w.step(10.0);
        let v = w.io_int("L") as f32 / 27648.0 * 5.0;
        if let Some(b) = w.sim.boxes.first() {
            let d = 7.0 - (b.x + 0.42);
            if d > 0.05 && d < 4.9 {
                assert!((v - d).abs() < 0.03, "laser : lu {} m, réel {} m", v, d);
                n += 1;
            }
        }
    }
    assert!(n > 50);
}

#[test]
fn anciennes_scenes_detectent_au_meme_moment() {
    // Format 2 d'avant la 0.21.1 : la caisse était vue quand son centre arrivait au capteur. On garde ce moment.
    let x = |opt: &str| x_au_premier_front(&format!("learnio-scene 2\nsol 12 4\nsrc 0.5 1.5 0 0 carton max 1\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsens 5 1.5 0 0 {}\n", opt), "D");
    assert!((x("opt D") - 5.0).abs() < 0.04, "{}", x("opt D"));
    // La nouvelle version du texte : format 3, capteur 40 cm plus loin, laser 50 cm plus loin, le reste sans changement
    let l = Layout::parse("learnio-scene 2\n# note\nsol 12 4\nconv 5 1.5 0 0 M1 long 8\nsens 3 1.5 0 0 opt A nf haut\nsens 4 1.5 0 0 ind B\nsens 6 1.5 0 0 las L\nsens 7 1.5 0 0 bal P\nsens 8 1.5 0 0 opt R portee=60\nsens 8.95 1.5 0 0 opt F\n").unwrap();
    assert_eq!(l.v2, "learnio-scene 3\n# note\nsol 12 4\nconv 5 1.5 0 0 M1 long 8\nsens 3.4 1.5 0 0 opt A nf haut\nsens 4.4 1.5 0 0 ind B\nsens 6.5 1.5 0 0 las L\nsens 7 1.5 0 0 bal P\nsens 8 1.5 0 0 opt R portee=60\nsens 8.97 1.5 0 0 opt F\n");
    assert_eq!(Layout::parse(&l.v2).unwrap().v2, l.v2);
    // Dans une courbe : il avance le long de l'arc
    let l = Layout::parse("learnio-scene 2\nsol 12 8\ncourbe 2 2 0 0 M1 rayon 2 angle 90\nsens 2 2 0 0 opt A\n").unwrap();
    let s = l.sensors[0].p;
    assert!((s.a - 0.2).abs() < 0.01 && ((s.x - 2.0).powi(2) + (s.y - 4.0).powi(2)).sqrt() - 2.0 < 0.001, "{:?}", s);
    assert!(Layout::parse(&l.v2).is_ok(), "{}", l.v2);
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
