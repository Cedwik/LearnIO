// 0.23.1 : la cadence d'une arrivée est le temps réel entre deux caisses (format 5), deux lignes voisines ne se
// gênent plus, et un vérin ne pousse plus une caisse à travers une autre.
use learnio_core::scene::Layout;
use learnio_core::world::World;

fn monde(scene: &str, prog: &str) -> World {
    let mut w = World::new();
    w.load_scene(scene).unwrap();
    w.load(prog).unwrap();
    w.set_run(true);
    w
}

/// Cycles de 10 ms où l'arrivée `k` sort une caisse, pendant `s` secondes.
fn sorties(w: &mut World, k: usize, s: f32) -> Vec<i32> {
    let (mut t, mut n) = (Vec::new(), w.sim.src_count[k]);
    for i in 0..(s * 100.0) as i32 {
        w.step(10.0);
        if w.sim.src_count[k] != n {
            n = w.sim.src_count[k];
            t.push(i);
        }
    }
    t
}

/// Plus grand recouvrement (en mètres) entre deux caisses posées, toutes droites dans ces usines.
fn recouvrement(w: &World) -> f32 {
    let b: Vec<_> = w.sim.boxes.iter().filter(|b| b.z > 0.9).collect();
    let mut pire = 0.0f32;
    for i in 0..b.len() {
        for j in 0..i {
            let ox = b[i].half(1.0, 0.0) + b[j].half(1.0, 0.0) - (b[i].x - b[j].x).abs();
            let oy = b[i].half(0.0, 1.0) + b[j].half(0.0, 1.0) - (b[i].y - b[j].y).abs();
            pire = pire.max(ox.min(oy));
        }
    }
    pire
}

#[test]
fn cadence_reelle() {
    // Bande en marche : le réglage est le temps entre deux caisses, pour toutes les tailles.
    for (ms, taille) in [(500, "petit"), (1000, "petit"), (1000, "moyen"), (1000, "grand"), (1000, "mesure 80x55x60"), (2000, "varie"), (3000, "moyen")] {
        let sc = format!("learnio-scene 5\nsol 12 4\nsrc 0.5 1.5 0 0 carton {} cadence {}\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\n", taille, ms);
        let mut w = monde(&sc, "M1 := TRUE;");
        let t = sorties(&mut w, 0, 20.0);
        assert!(t.len() >= 5, "{} {} : {:?}", taille, ms, t);
        for p in t.windows(2) {
            assert!((p[1] - p[0] - ms / 10).abs() <= 1, "{} cadence {} : {:?}", taille, ms, t);
        }
        assert!(recouvrement(&w) <= 0.0, "{} {}", taille, ms);
    }
    // Cadence intenable (grandes caisses toutes les 0,2 s) : la caisse arrive dès que la place est libre, sans se chevaucher.
    let mut w = monde("learnio-scene 5\nsol 12 4\nsrc 0.5 1.5 0 0 carton grand cadence 200\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\n", "M1 := TRUE;");
    let t = sorties(&mut w, 0, 20.0);
    for p in t.windows(2) {
        assert!((60..=80).contains(&(p[1] - p[0])), "{:?}", t);
    }
    assert!(recouvrement(&w) <= 0.0);
    // Bande arrêtée : une seule caisse, puis la suivante dès que la bande repart
    let mut w = monde("learnio-scene 5\nsol 12 4\nsrc 0.5 1.5 0 0 carton cadence 1000\nconv 5 1.5 0 0 M1 long 8\nbtn vert BP\n", "M1 := BP;");
    assert_eq!(sorties(&mut w, 0, 10.0).len(), 1);
    let bp = w.button_index("BP").unwrap();
    w.set_button(bp, true);
    let t = sorties(&mut w, 0, 2.0);
    assert!(!t.is_empty() && t[0] < 70, "{:?}", t);
}

#[test]
fn anciennes_scenes_gardent_leur_rythme() {
    // Formats 1 à 4 : la cadence se comptait une fois la place libre, soit 1 s de plus à pleine vitesse.
    for (sc, ecrit) in [
        ("learnio-scene 4\nsol 12 4\nsrc 0.5 1.5 0 0 carton cadence 1000\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\n", "src 0.5 1.5 0 0 carton cadence 2000\n"),
        ("learnio-scene 4\nsol 12 4\nsrc 0.5 1.5 0 0 carton\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\n", "src 0.5 1.5 0 0 carton cadence 2000\n"),
        ("learnio-scene 1\ngrid 12 4\nsrc 0 1 E carton\nconv 1 1 E M1\nconv 2 1 E\nconv 3 1 E\nbin 4 1\n", "src 0.5 1.5 0 0 carton cadence 2000\n"),
    ] {
        let l = Layout::parse(sc).unwrap();
        assert!(l.v2.starts_with("learnio-scene 5\n") && l.v2.contains(ecrit), "{}", l.v2);
        assert_eq!(l.srcs[0].every, 2000);
        // Le texte au format 5 se relit tel quel
        assert_eq!(Layout::parse(&l.v2).unwrap().v2, l.v2);
        let mut w = monde(sc, "M1 := TRUE;");
        let t = sorties(&mut w, 0, 20.0);
        assert!(t.len() >= 5);
        for p in t.windows(2) {
            assert!((p[1] - p[0] - 200).abs() <= 2, "{:?}", t);
        }
    }
    // Les autres réglages et les commentaires restent ; une arrivée sans réglage reçoit le sien
    let l = Layout::parse("learnio-scene 4\n# essai\nsol 12 4\nsrc 0.5 1.5 0 0 mix mesure 30-70x25-50x15-60 cadence 1200 hasard 1000 max 5 nom ARR couleurs\nsrc 0.5 3.5 0 0 carton nom CADENCE\n").unwrap();
    assert_eq!(l.v2, "learnio-scene 5\n# essai\nsol 12 4\nsrc 0.5 1.5 0 0 mix mesure 30-70x25-50x15-60 cadence 2200 hasard 1000 max 5 nom ARR couleurs\nsrc 0.5 3.5 0 0 carton nom CADENCE cadence 2000\n");
    // Jamais au-delà de la plus longue cadence permise
    assert_eq!(Layout::parse("learnio-scene 4\nsol 12 4\nsrc 0.5 1.5 0 0 carton cadence 60000\n").unwrap().srcs[0].every, 60_000);
}

#[test]
fn lignes_voisines() {
    // Deux lignes parallèles à 1 m l'une de l'autre : chacune reçoit ses caisses.
    let sc = "learnio-scene 5\nsol 12 6\nsrc 0.5 1.5 0 0 carton cadence 1000\nconv 5 1.5 0 0 M1 long 8\nbin 9.5 1.5 0 0\nsrc 0.5 2.5 0 0 carton grand cadence 1000\nconv 5 2.5 0 0 M2 long 8\nbin 9.5 2.5 0 0\n";
    let mut w = monde(sc, "M1 := TRUE; M2 := TRUE;");
    for _ in 0..3000 {
        w.step(10.0);
    }
    assert!(w.sim.src_count[0] >= 29 && w.sim.src_count[1] >= 29, "{:?}", w.sim.src_count);
}

/// Attend une caisse devant le vérin, le commande 1 s puis le relâche. Renvoie la sortie maximale de la tige (0 à 1)
/// et le pire recouvrement vu.
fn pousse(w: &mut World) -> (f32, f32) {
    let b = w.button_index("POUSSE").unwrap();
    let (mut tige, mut pire) = (0.0f32, 0.0f32);
    for _ in 0..1500 {
        if w.io("S") && w.sim.rods[0] <= 0.0 {
            break;
        }
        w.step(10.0);
        pire = pire.max(recouvrement(w));
    }
    assert!(w.io("S"), "aucune caisse devant le vérin");
    for k in 0..200 {
        w.set_button(b, k < 100);
        w.step(10.0);
        tige = tige.max(w.sim.rods[0]);
        pire = pire.max(recouvrement(w));
    }
    (tige, pire)
}

#[test]
fn verin_sans_superposition() {
    // Un vérin pousse vers un convoyeur dont la file est arrêtée par une butée. Tant qu'il y a de la place, la tige sort
    // en entier ; ensuite elle s'arrête contre la file, et aucune caisse n'entre dans une autre.
    let sc = "learnio-scene 5\nsol 12 8\nsrc 0.5 1.5 0 0 carton cadence 2000\nconv 4 1.5 0 0 M1 long 6\nbin 7.5 1.5 0 0\npush 5 0.5 0 90 V1\nconv 5 3.5 0 90 M2 long 3\nstop 5 3.5 0 90 B1\nbin 5 5.5 0 0\nsens 5 1.5 0 0 opt S\nbtn vert POUSSE\nbtn vert OUVRE\n";
    let mut w = monde(sc, "M1 := NOT S; M2 := TRUE; B1 := NOT OUVRE; V1 := POUSSE;");
    let mut tiges = Vec::new();
    for _ in 0..5 {
        let (t, pire) = pousse(&mut w);
        assert!(pire < 0.005, "recouvrement de {} m après {:?}", pire, tiges);
        tiges.push(t);
    }
    assert!(tiges[0] >= 0.98 && tiges[1] >= 0.98, "place libre : la tige sort en entier {:?}", tiges);
    assert!(tiges[3] < 0.9 && tiges[4] < 0.9, "file pleine : la tige s'arrête contre elle {:?}", tiges);
    assert_eq!(w.sim.bins[1][0], 0);
    // Butée abaissée : la file part, la tige sort de nouveau en entier
    let ouvre = w.button_index("OUVRE").unwrap();
    w.set_button(ouvre, true);
    for _ in 0..600 {
        w.step(10.0);
    }
    let (t, pire) = pousse(&mut w);
    assert!(t >= 0.98 && pire < 0.005, "tige {} recouvrement {}", t, pire);
    for _ in 0..600 {
        w.step(10.0);
    }
    assert!(w.sim.bins[1][0] >= 3, "{:?}", w.sim.bins);
}
