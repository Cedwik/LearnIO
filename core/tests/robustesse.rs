// Robustesse : des scènes et des programmes abîmés ou tirés au hasard ne doivent jamais
// faire planter le cœur (dans le navigateur, un plantage arrête toute la page).
use learnio_core::world::World;

const SCENES: [&str; 7] = [
    include_str!("../../docs/modeles/tri.scene.txt"),
    include_str!("../../docs/modeles/metal.scene.txt"),
    include_str!("../../docs/modeles/variateur.scene.txt"),
    include_str!("../../docs/modeles/hauteur.scene.txt"),
    include_str!("../../docs/modeles/citerne.scene.txt"),
    include_str!("../../docs/modeles/machines.scene.txt"),
    include_str!("../../docs/modeles/vide.scene.txt"),
];
const PROGS: [&str; 6] = [
    include_str!("../../docs/exemples/tri.txt"),
    include_str!("../../docs/exemples/compteur.txt"),
    include_str!("../../docs/exemples/variateur.txt"),
    include_str!("../../docs/exemples/hauteur.txt"),
    include_str!("../../docs/exemples/citerne.txt"),
    include_str!("../../docs/exemples/machines.txt"),
];

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
}

const TOKENS: [&str; 40] = [
    "conv", "src", "lift", "turn", "pal", "sens", "push", "stop", "bin", "tank", "vfd", "btn", "lamp", "pot", "disp",
    "grid", "E", "S", "O", "N", "0", "1", "23", "15", "-1", "99999", "4294967296", "haut", "rouleaux", "bal", "code",
    "cadence", "hasard", "max", "nom", "M1", "X", "prop", "pompe", "carton",
];
const PTOKENS: [&str; 30] = [
    ":=", ";", "IF", "THEN", "END_IF", "(", ")", "AND", "NOT", "CTU", "CTD", "TOF", "F_TRIG", "R_TRIG", "TON",
    "CU", "PV", ":=", "32767", "-32768", "/", "0", "MOD", ".Q", ".CV", ".ET", "T#1s", "VAR", "END_VAR", "\n",
];

fn mutate(r: &mut Rng, base: &str, toks: &[&str]) -> String {
    let mut words: Vec<String> = base.split(' ').map(String::from).collect();
    for _ in 0..1 + r.below(6) {
        let i = r.below(words.len());
        match r.below(4) {
            0 => words[i] = toks[r.below(toks.len())].to_string(),
            1 => { words.remove(i); if words.is_empty() { words.push(String::new()); } }
            2 => words.insert(i, toks[r.below(toks.len())].to_string()),
            _ => {
                let j = r.below(words.len());
                words.swap(i, j);
            }
        }
    }
    words.join(" ")
}

fn shake(w: &mut World, r: &mut Rng, cycles: usize) {
    let n = w.lay.io.len();
    for c in 0..cycles {
        if c % 7 == 0 && n > 0 {
            let i = r.below(n);
            match r.below(6) {
                0 => w.set_button(i, r.below(2) == 0),
                1 => w.set_force(i, r.below(4) as u8),
                2 => w.set_force_int(i, r.below(2) == 0, r.next() as i32),
                3 => w.set_fault(i, r.below(4) as u8),
                4 => { w.set_source(r.below(4), r.next() as u32 % 70_000, r.next() as u32 % 70_000, r.next() as u32 % 1200); }
                _ => w.drop_box(r.below(4)),
            }
        }
        w.step(10.0 + (r.below(3) as f32) * 40.0);
    }
}

#[test]
fn scenes_et_programmes_abimes_sans_plantage() {
    let mut r = Rng(0x9E37_79B9_7F4A_7C15);
    let mut accepted = 0;
    for round in 0..1500 {
        let mut w = World::new();
        let sc = SCENES[round % SCENES.len()];
        let text = if round % 5 == 0 { sc.to_string() } else { mutate(&mut r, sc, &TOKENS) };
        if w.load_scene(&text).is_ok() {
            accepted += 1;
        }
        let pg = PROGS[r.below(PROGS.len())];
        let prog = if round % 3 == 0 { pg.to_string() } else { mutate(&mut r, pg, &PTOKENS) };
        let _ = w.load(&prog);
        w.set_run(true);
        shake(&mut w, &mut r, 120);
        let _ = w.vars_dump();
        let _ = w.io_dump();
        let _ = w.ladder_json();
        let _ = w.export_scl(&prog);
        let _ = w.history(50).count();
        let _ = w.history_int(50).count();
    }
    assert!(accepted > 300, "trop peu de scènes acceptées : {accepted}");
}

#[test]
fn modeles_avec_leur_programme_tournent_longtemps() {
    let mut r = Rng(42);
    for (sc, pg) in SCENES.iter().zip(PROGS.iter()) {
        let mut w = World::new();
        w.load_scene(sc).expect("modèle");
        let _ = w.load(pg);
        w.set_run(true);
        shake(&mut w, &mut r, 30_000); // 5 minutes simulées avec des pressions et forçages au hasard
    }
}

#[test]
fn scenarios_abimes_sans_plantage() {
    let base = "durée 5 s\nà 0,5 s : appuie BP_MARCHE pendant 0,3 s\nattendre M1 = 1 avant 1 s\njamais V1 = 1 et M1 = 0\nà 2 s : maintenir MARCHE = 1\nà 3 s : forcer S2 = 1\nà 4 s : relâcher S2\nà 4 s : vérifier H1 >= 1\ntoujours perdues <= 3\nà la fin : triées >= 0";
    const T: [&str; 24] = ["à", ":", "=", "<=", "avant", "pendant", "s", "ms", "min", "1,5", "-3", "99999999", "et", "jamais", "toujours", "attendre", "fin", "la", "appuie", "relâcher", "forcer", "maintenir", "M1.Q", "T#1s"];
    let mut r = Rng(7);
    let scene = SCENES[0];
    let prog = PROGS[0];
    for _ in 0..3000 {
        let t = mutate(&mut r, base, &T);
        if let Ok(s) = learnio_core::scenario::Scenario::parse(&t) {
            let _ = s.run(scene, prog).map(|rep| rep.text());
            let _ = learnio_core::scenario::compare(scene, prog, prog, &s);
        }
    }
}
