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

#[test]
fn detection_directe_voit_la_caisse_avant_le_faisceau() {
    let travers = x_au_premier_front(&format!("{}sens 4 1 opt D\n", BASE), "D");
    let pres = x_au_premier_front(&format!("{}sens 4 1 opt D portee=20 modele=diffus\n", BASE), "D");
    let loin = x_au_premier_front(&format!("{}sens 4 1 opt D portee=100 modele=diffus\n", BASE), "D");
    assert!(loin < pres - 0.5, "plus de portée, détection plus tôt : {} {}", loin, pres);
    assert!(pres < travers + 0.3, "{} {}", pres, travers);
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
