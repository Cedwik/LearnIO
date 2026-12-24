// 0.19 : placement libre (format 2) — positions en mètres, angles quelconques, convoyeurs à longueur libre, courbes.
use learnio_core::scene::{BoxState, Layout};
use learnio_core::world::World;

fn secs(w: &mut World, s: f32) {
    for _ in 0..(s * 100.0) as usize {
        w.step(10.0);
    }
}

fn monde(scene: &str, prog: &str) -> World {
    let mut w = World::new();
    w.load_scene(scene).unwrap();
    w.load(prog).unwrap();
    w.set_run(true);
    w
}

/// Fait tourner une scène et son programme en gardant MARCHE appuyé ; renvoie (caisses triées, perdues, sorties).
fn run(scene: &str, prog: &str, s: f32) -> (u32, u32, Vec<u32>) {
    let mut w = monde(scene, prog);
    w.set_analog(0, 20000);
    secs(&mut w, 0.5);
    let m = w.button_index("BP_MARCHE").unwrap_or(0);
    w.set_button(m, true);
    secs(&mut w, 0.3);
    w.set_button(m, false);
    secs(&mut w, s);
    (w.sim.sorted(), w.sim.lost, w.sim.bins.iter().map(|b| b[0] + b[1]).collect())
}

#[test]
fn anciennes_usines_traduites_a_l_identique() {
    // Chaque modèle, traduit au format 2, donne le même résultat que l'original.
    let models = [
        (include_str!("../../docs/modeles/tri.scene.txt"), include_str!("../../docs/exemples/tri.txt")),
        (include_str!("../../docs/modeles/metal.scene.txt"), include_str!("../../docs/exemples/metal.txt")),
        (include_str!("../../docs/modeles/variateur.scene.txt"), include_str!("../../docs/exemples/variateur.txt")),
        (include_str!("../../docs/modeles/hauteur.scene.txt"), include_str!("../../docs/exemples/hauteur.txt")),
        (include_str!("../../docs/modeles/machines.scene.txt"), include_str!("../../docs/exemples/machines.txt")),
        (include_str!("../../docs/modeles/securite.scene.txt"), include_str!("../../docs/exemples/securite.txt")),
    ];
    for (sc, prog) in models {
        let v2 = Layout::parse(sc).unwrap().v2;
        assert!(v2.starts_with("learnio-scene 4\nsol "), "{}", v2);
        let l1 = Layout::parse(sc).unwrap();
        let l2 = Layout::parse(&v2).unwrap_or_else(|e| panic!("{}\n{}", e, v2));
        let n1: Vec<&str> = l1.io.iter().map(|d| d.name.as_str()).collect();
        let n2: Vec<&str> = l2.io.iter().map(|d| d.name.as_str()).collect();
        let (mut s1, mut s2) = (n1.clone(), n2.clone());
        s1.sort();
        s2.sort();
        assert_eq!(s1, s2, "mêmes entrées et sorties\n{}", v2);
        let a = run(sc, prog, 60.0);
        let b = run(&v2, prog, 60.0);
        assert_eq!(a, b, "même résultat après traduction\n{}", v2);
        assert!(a.0 > 0 || a.2.iter().sum::<u32>() > 0, "le modèle trie des caisses : {:?}\n{}", a, sc);
        // Traduire une deuxième fois ne change plus rien
        assert_eq!(Layout::parse(&v2).unwrap().v2, v2);
    }
}

#[test]
fn convoyeur_en_biais_et_longueur_libre() {
    // Un convoyeur de 4 m à 30° : la caisse le suit et tombe dans le bac au bout.
    let (c, s) = (30f32.to_radians().cos(), 30f32.to_radians().sin());
    let (x0, y0) = (4.0, 3.0);
    let src = (x0 - 2.5 * c, y0 - 2.5 * s);
    let bin = (x0 + 2.5 * c, y0 + 2.5 * s);
    let sc = format!(
        "learnio-scene 2\nsol 10 8\nsrc {:.3} {:.3} 0 30 carton max 3 cadence 1500\nconv {} {} 0 30 M1 long 4\nbin {:.3} {:.3} 0 30\n",
        src.0 + 0.0, src.1 + 0.0, x0, y0, bin.0, bin.1
    );
    // La source est à 1 m du début du convoyeur (centre de la source à 0,5 + 1 m = 2,5 m du centre)
    let sc = sc.replace(&format!("src {:.3} {:.3}", src.0, src.1), &format!("src {:.3} {:.3}", x0 - 2.5 * c, y0 - 2.5 * s));
    let mut w = monde(&sc, "M1 := TRUE;");
    let mut max_off = 0f32;
    for _ in 0..1500 {
        w.step(10.0);
        for b in w.sim.boxes.iter().filter(|b| b.state == BoxState::On) {
            // Distance à la ligne médiane du convoyeur
            let off = (-(b.x - x0) * s + (b.y - y0) * c).abs();
            max_off = max_off.max(off);
        }
    }
    assert_eq!(w.sim.bins[0][0], 3, "trois caisses au bout du convoyeur en biais\n{}", sc);
    assert_eq!(w.sim.lost, 0);
    assert!(max_off < 0.02, "les caisses restent sur la ligne médiane : {}", max_off);
}

#[test]
fn courbe_libre_et_moteur_partage() {
    // conv (est) → courbe de 135° à droite, rayon 1,5 → conv (direction 135°) → bac. Un seul moteur M1.
    let r = 1.5f32;
    let (ex, ey) = (3.0f32, 2.0f32); // fin du premier convoyeur = entrée de la courbe
    let (cx, cy) = (ex, ey + r);
    let a_end = -90f32.to_radians() + 135f32.to_radians();
    let (xx, xy) = (cx + r * a_end.cos(), cy + r * a_end.sin());
    let (tx, ty) = (-a_end.sin(), a_end.cos()); // direction de sortie
    let c2 = (xx + tx, xy + ty); // centre du convoyeur suivant (2 m)
    let bin = (xx + tx * 2.5, xy + ty * 2.5);
    let sc = format!(
        "learnio-scene 2\nsol 12 10\nsrc 0.5 2 0 0 carton max 4 cadence 1500\nconv 2 2 0 0 M1 long 2\ncourbe {ex} {ey} 0 0 M1 rayon {r} angle 135\nconv {:.4} {:.4} 0 135 M1 long 2\nbin {:.4} {:.4} 0 135\n",
        c2.0, c2.1, bin.0, bin.1
    );
    let l = Layout::parse(&sc).unwrap_or_else(|e| panic!("{}\n{}", e, sc));
    let outs: Vec<&str> = l.io.iter().filter(|d| !d.input).map(|d| d.name.as_str()).collect();
    assert_eq!(outs, vec!["M1"], "un seul moteur pour les trois convoyeurs");
    let mut w = monde(&sc, "M1 := TRUE;");
    let mut on_curve = 0;
    for _ in 0..2500 {
        w.step(10.0);
        for b in w.sim.boxes.iter().filter(|b| b.state == BoxState::On) {
            let d = ((b.x - cx).powi(2) + (b.y - cy).powi(2)).sqrt();
            let ang = (b.y - cy).atan2(b.x - cx);
            if b.y > ey + 0.2 && ang > -1.4 && ang < a_end - 0.2 {
                assert!((d - r).abs() < 0.05, "sur la courbe, à {:.3} du centre", d);
                on_curve += 1;
            }
        }
    }
    assert!(on_curve > 20);
    assert_eq!(w.sim.bins[0][0], 4, "{}", sc);
    assert_eq!(w.sim.lost, 0);
}

#[test]
fn hauteurs_libres_et_recouvrements() {
    let h = "learnio-scene 2\nsol 10 8\n";
    let ok = |s: &str| Layout::parse(&format!("{h}{s}")).unwrap_or_else(|e| panic!("{}: {}", s, e));
    let bad = |s: &str| Layout::parse(&format!("{h}{s}")).unwrap_err();
    // Un convoyeur au-dessus d'un autre (un étage d'écart) : permis ; au même niveau : refusé
    ok("conv 4 4 0 0 M1 long 4\nconv 4 4 0.72 90 M2 long 4\n");
    assert!(bad("conv 4 4 0 0 M1 long 4\nconv 4 4 0.2 90 M2 long 4\n").contains("déjà une pièce"));
    // Pièces qui se touchent : permis ; qui se chevauchent de 10 cm : refusé
    ok("conv 2 2 0 0 M1 long 2\nconv 4 2 0 0 M1 long 2\n");
    assert!(bad("conv 2 2 0 0 M1 long 2\nconv 3.9 2 0 0 M1 long 2\n").contains("déjà une pièce"));
    // En biais : un bac contre le côté d'un convoyeur tourné
    ok("conv 5 4 0 45 M1 long 3\nbin 4.293 4.707 0 45\n");
    assert!(bad("conv 5 4 0 45 M1 long 3\nbin 4.434 4.566 0 45\n").contains("déjà une pièce"));
    // Erreurs de saisie
    assert!(bad("conv 2 2 0 0 M1 long 25\n").contains("longueur"));
    assert!(bad("conv 2 2 0 0 M1\n").contains("longueur"));
    assert!(bad("conv 12 2 0 0 M1 long 2\n").contains("dehors"));
    assert!(bad("conv 9.5 2 0 0 M1 long 2\n").contains("dépasse"));
    assert!(bad("courbe 9.5 2 0 0 M1 rayon 1 angle 90\n").contains("dépasse"));
    assert!(bad("conv 2 2 9 0 M1 long 2\n").contains("hauteur"));
    assert!(bad("conv 2 2 0 x M1 long 2\n").contains("position"));
    assert!(bad("courbe 2 2 0 0 M1 rayon 0.2 angle 90\n").contains("rayon"));
    assert!(bad("courbe 2 2 0 0 M1 rayon 1 angle 270\n").contains("angle"));
    assert!(bad("conv 2 2 0 0 M1 long 2\nbtn vert M1\n").contains("déjà utilisé"));
    assert!(bad("btn vert M1\nconv 2 2 0 0 M1 long 2\n").contains("déjà utilisé"));
    assert!(bad("sens 2 2 0 0 opt S1\n").contains("convoyeur"));
    // Butée dans une courbe : refusée ; capteur dans une courbe : permis
    assert!(bad("courbe 2 2 0 0 M1 rayon 1 angle 90\nstop 2.71 2.29 0 45 B1\n").contains("virage"));
    ok("courbe 2 2 0 0 M1 rayon 1 angle 90\nsens 2.71 2.29 0 45 opt S1\n");
}

#[test]
fn etages_par_la_hauteur() {
    // Un convoyeur posé à 1,44 m (étage 2) se raccorde à l'étage 2 d'un ascenseur à 3 étages.
    let sc = "learnio-scene 2\nsol 10 4\nsrc 0.5 1.5 0 0 carton cadence 4000\nconv 2 1.5 0 0 M1 long 2\nlift 3.5 1.5 0 0 ASC etages 3\nsens 3.5 1.5 0 0 opt S_ASC\nconv 5 1.5 1.44 0 M2 long 2\nbin 6.5 1.5 0 0\n";
    let prog = "VAR etat : INT; t : TON; END_VAR
M1 := TRUE; M2 := TRUE;
ASC_M := FALSE; ASC_MONTE := FALSE; ASC_DESCEND := FALSE;
IF etat = 0 THEN ASC_DESCEND := NOT ASC_E0; ASC_M := ASC_E0; IF S_ASC AND ASC_E0 THEN etat := 1; END_IF; END_IF;
t(IN := etat = 1, PT := T#300ms);
IF etat = 1 THEN ASC_M := NOT t.Q; IF t.Q THEN etat := 2; END_IF; END_IF;
IF etat = 2 THEN ASC_MONTE := NOT ASC_E2; IF ASC_E2 THEN etat := 3; END_IF; END_IF;
IF etat = 3 THEN ASC_M := TRUE; IF NOT S_ASC THEN etat := 0; END_IF; END_IF;";
    let mut w = monde(sc, prog);
    secs(&mut w, 40.0);
    assert!(w.sim.sorted() >= 3, "caisses montées : {}", w.sim.sorted());
    assert_eq!(w.sim.lost, 0);
}
