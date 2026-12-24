// 0.23.2 : ascenseur et table tournante. Une caisse posée sur un plateau qui bouge reste où elle est sur lui (elle
// n'est plus ramenée d'un coup au centre ni reposée d'un coup sur le convoyeur voisin) ; un plateau ne part pas tant
// qu'une caisse dépasse de son bord, et la bande voisine dégage cette caisse.
use learnio_core::scene::BoxState;
use learnio_core::world::World;

fn monde(scene: &str, prog: &str) -> World {
    let mut w = World::new();
    w.load_scene(scene).unwrap();
    w.load(prog).unwrap();
    w.set_run(true);
    w
}

/// Fait tourner l'usine `s` secondes. Renvoie le plus grand déplacement d'une caisse posée en un cycle (m) et le
/// plus grand recouvrement entre deux caisses posées au même niveau (m).
fn suivi(w: &mut World, s: f32) -> (f32, f32) {
    let (mut saut, mut rec) = (0.0f32, 0.0f32);
    let mut avant: Vec<(f32, f32, bool)> = Vec::new();
    for _ in 0..(s * 100.0) as usize {
        w.step(10.0);
        let b = &w.sim.boxes;
        if b.len() == avant.len() {
            for (c, a) in b.iter().zip(avant.iter()) {
                if a.2 && c.state == BoxState::On {
                    saut = saut.max((c.x - a.0).abs().max((c.y - a.1).abs()));
                }
            }
        }
        avant = b.iter().map(|c| (c.x, c.y, c.state == BoxState::On)).collect();
        let on: Vec<_> = b.iter().filter(|c| c.state == BoxState::On).collect();
        // Deux rectangles tournés se recouvrent s'ils se recouvrent sur chacun de leurs quatre axes ; le recouvrement
        // retenu est le plus petit des quatre (les caisses tournent avec la table).
        for i in 0..on.len() {
            for j in 0..i {
                if (on[i].z - on[j].z).abs() < 0.3 {
                    let mut pire = f32::MAX;
                    for c in [on[i], on[j]] {
                        for (ux, uy) in [(c.ang.cos(), c.ang.sin()), (-c.ang.sin(), c.ang.cos())] {
                            let d = ((on[i].x - on[j].x) * ux + (on[i].y - on[j].y) * uy).abs();
                            pire = pire.min(on[i].half(ux, uy) + on[j].half(ux, uy) - d);
                        }
                    }
                    rec = rec.max(pire);
                }
            }
        }
    }
    (saut, rec)
}

#[test]
fn modeles_sans_saut_ni_caisses_confondues() {
    // Les deux modèles à plateaux, trois minutes : aucune caisse ne saute, aucune n'entre dans une autre.
    for (nom, scene, prog) in [
        ("machines", include_str!("../../docs/modeles/machines.scene.txt"), include_str!("../../docs/exemples/machines.txt")),
        ("securite", include_str!("../../docs/modeles/securite.scene.txt"), include_str!("../../docs/exemples/securite.txt")),
    ] {
        let mut w = monde(scene, prog);
        let marche = w.button_index("BP_MARCHE").unwrap();
        for k in 0..80 {
            w.set_button(marche, (50..70).contains(&k));
            w.step(10.0);
        }
        let (saut, rec) = suivi(&mut w, 180.0);
        assert!(saut < 0.03, "{} : une caisse a sauté de {} m en un cycle", nom, saut);
        assert!(rec < 0.01, "{} : deux caisses se recouvrent de {} m", nom, rec);
        assert!(w.sim.sorted() >= 10 && w.sim.lost == 0, "{} : triées {}, perdues {}", nom, w.sim.sorted(), w.sim.lost);
        assert!(w.sim.held_for < 2.0, "{} : un plateau est resté retenu", nom);
    }
}

// En haut, on attend 0,6 s après la cellule avant de redescendre : quand elle ne voit plus la caisse, celle-ci est
// encore sur le plateau (une petite y tient tout entière), et il la remmènerait en bas.
const MONTE: &str = "VAR m : BOOL; t : TON; END_VAR\nM1 := NOT COUPE; M2 := TRUE;\nIF S_L AND L1_BAS THEN m := TRUE; END_IF;\nt(IN := L1_HAUT AND NOT S_L, PT := T#600ms);\nIF t.Q THEN m := FALSE; END_IF;\nL1_MONTE := m; L1_M := (L1_BAS AND NOT S_L) OR L1_HAUT;";

// Le même programme sans attente : il redescend dès que la cellule ne voit plus la caisse.
const TROP_TOT: &str = "VAR m : BOOL; END_VAR\nM1 := TRUE; M2 := TRUE;\nIF S_L AND L1_BAS THEN m := TRUE; END_IF;\nIF L1_HAUT AND NOT S_L THEN m := FALSE; END_IF;\nL1_MONTE := m; L1_M := (L1_BAS AND NOT S_L) OR L1_HAUT;";

fn ascenseur(taille: &str) -> String {
    format!("learnio-scene 1\ngrid 10 4\nsrc 0 1 E carton {} max 1\nconv 1 1 E M1\nconv 2 1 E\nlift 3 1 E L1\nsens 3 1 opt S_L\nconv 4 1 E M2 haut\nconv 5 1 E haut\nbin 6 1\nbtn rouge COUPE\n", taille)
}

#[test]
fn plateau_retenu_tant_qu_une_caisse_depasse() {
    // Le programme monte dès que la cellule du plateau voit la caisse et arrête alors la bande du plateau. Une grande
    // caisse (70 cm) dépasse encore de 10 cm à l'entrée : l'ascenseur attend, le convoyeur d'amenée finit de la pousser.
    for taille in ["petit", "moyen", "grand", "mesure 80x40x40"] {
        let mut w = monde(&ascenseur(taille), MONTE);
        let (mut saut, mut depart) = (0.0f32, None);
        let mut avant: Option<(f32, f32)> = None;
        for _ in 0..2000 {
            w.step(10.0);
            let c = w.sim.boxes.iter().find(|c| c.state == BoxState::On).map(|c| (c.x, c.y, c.half(1.0, 0.0)));
            if let (Some(c), Some(a)) = (c, avant) {
                saut = saut.max((c.0 - a.0).abs().max((c.1 - a.1).abs()));
            }
            avant = c.map(|c| (c.0, c.1));
            if depart.is_none() && w.sim.lift_pos[0] > 0.001 {
                depart = c.map(|c| c.0 - c.2);
            }
        }
        assert!(saut < 0.02, "{} : saut de {} m", taille, saut);
        // Au départ du plateau (de x = 3 à 4), l'arrière de la caisse est dessus, à 5 mm près
        assert!(depart.map(|x| x > 3.0 - 0.006).unwrap_or(false), "{} : arrière de la caisse à x = {:?} au départ", taille, depart);
        assert_eq!((w.sim.bins[0][0], w.sim.lost), (1, 0), "{}", taille);
    }
    // Redescendre trop tôt : la petite caisse, encore toute sur le plateau, repart en bas avec lui (avant : le moteur
    // la reposait d'un coup sur le convoyeur du haut). La moyenne, déjà engagée sur ce convoyeur, retient le plateau et sort.
    let mut w = monde(&ascenseur("petit"), TROP_TOT);
    let (saut, _) = suivi(&mut w, 20.0);
    assert!(saut < 0.02 && w.sim.bins[0][0] == 0 && w.sim.lost == 0, "saut {} m, bac {:?}", saut, w.sim.bins);
    assert!(w.sim.boxes.iter().any(|c| c.state == BoxState::On && c.x > 3.0 && c.x < 4.0 && c.z < 1.3), "la petite caisse est redescendue avec le plateau");
    let mut w = monde(&ascenseur("moyen"), TROP_TOT);
    let (saut, _) = suivi(&mut w, 20.0);
    assert!(saut < 0.02 && w.sim.bins[0][0] == 1, "saut {} m, bac {:?}", saut, w.sim.bins);
    // Convoyeur d'amenée coupé pendant que la grande caisse dépasse : le plateau reste retenu, et le moteur le dit.
    let mut w = monde(&ascenseur("grand"), MONTE);
    let coupe = w.button_index("COUPE").unwrap();
    for _ in 0..1500 {
        w.step(10.0);
        if w.io("S_L") {
            w.set_button(coupe, true);
        }
    }
    assert!(w.sim.lift_pos[0] == 0.0 && w.sim.held_for > 5.0, "plateau à {}, retenu depuis {} s", w.sim.lift_pos[0], w.sim.held_for);
    assert!(w.state[13] > 5.0, "la page lit la retenue dans l'état");
    // Convoyeur relancé : la caisse est dégagée, l'ascenseur part et la livre
    w.set_button(coupe, false);
    let (saut, _) = suivi(&mut w, 15.0);
    assert!(saut < 0.02 && w.sim.held_for == 0.0, "saut {} m, retenue {} s", saut, w.sim.held_for);
    assert_eq!((w.sim.bins[0][0], w.sim.lost), (1, 0));
}

#[test]
fn table_tournante_sans_saut() {
    // La caisse tourne avec la table, autour de son centre, puis sort sur le côté. La table ne tourne pas tant que la
    // caisse dépasse sur le convoyeur d'amenée, ni tant qu'elle n'a pas quitté la table à la sortie.
    for taille in ["petit", "moyen", "grand"] {
        let sc = format!("learnio-scene 1\ngrid 8 6\nsrc 0 1 E carton {} cadence 4000\nconv 1 1 E M1\nconv 2 1 E\nturn 3 1 E TT\nsens 3 1 opt S_T\nconv 3 2 S M2\nconv 3 3 S\nbin 3 4\n", taille);
        let prog = "VAR tourne : BOOL; t : TON; END_VAR\nM1 := TRUE; M2 := TRUE;\nIF S_T AND TT_A THEN tourne := TRUE; END_IF;\nt(IN := TT_B AND NOT S_T, PT := T#600ms);\nIF t.Q THEN tourne := FALSE; END_IF;\nTT_TOURNE := tourne;\nTT_M := (TT_A AND NOT S_T) OR TT_B;";
        let mut w = monde(&sc, prog);
        let (saut, rec) = suivi(&mut w, 60.0);
        assert!(saut < 0.03, "{} : saut de {} m", taille, saut);
        assert!(rec < 0.01, "{} : recouvrement de {} m", taille, rec);
        assert!(w.sim.bins[0][0] >= 8 && w.sim.lost == 0, "{} : au bac {:?}, perdues {}", taille, w.sim.bins, w.sim.lost);
    }
}
