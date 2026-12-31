// 0.30.0 : le cours du « prof » (docs/lecons/N.txt). Chaque leçon donne une scène, un essai (scénario dont chaque
// vérification porte un libellé et une explication), une solution et des pièges (programmes faux courants).
//  - la solution réussit tout l'essai ;
//  - le programme de départ se charge ;
//  - chaque piège échoue, et la première vérification manquée est bien celle que la leçon annonce : c'est elle
//    que le prof explique à l'élève.
use learnio_core::scenario::Scenario;

struct Lecon {
    titre: String,
    scene: String,
    depart: String,
    solution: String,
    essai: String,                 // le scénario, sans les libellés
    labels: Vec<(u32, String)>,    // ligne du scénario, libellé
    pieges: Vec<(String, String)>, // libellé attendu, programme
    indices: usize,
    notion: bool,
    a_faire: bool,
}

fn lire(n: u32) -> Lecon {
    let path = format!("{}/../docs/lecons/{}.txt", env!("CARGO_MANIFEST_DIR"), n);
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{} : {}", path, e));
    assert!(text.len() <= 16_000, "leçon {} : plus de 16 000 caractères (le site ne lit pas plus)", n);
    let first = text.lines().next().unwrap_or("");
    assert!(first.starts_with("titre: "), "leçon {} : la première ligne doit être « titre: ... »", n);
    let mut l = Lecon { titre: first[7..].trim().to_string(), scene: String::new(), depart: String::new(), solution: String::new(), essai: String::new(), labels: vec![], pieges: vec![], indices: 0, notion: false, a_faire: false };
    for part in text.split("\n--- ").skip(1) {
        let (head, body) = part.split_once('\n').unwrap_or((part, ""));
        let head = head.trim();
        match head {
            "scene" => l.scene = body.to_string(),
            "depart" => l.depart = body.to_string(),
            "solution" => l.solution = body.to_string(),
            "indice" => l.indices += 1,
            "notion" => l.notion = !body.trim().is_empty(),
            "a-faire" => l.a_faire = !body.trim().is_empty(),
            "essai" => {
                for (k, raw) in body.lines().enumerate() {
                    let mut it = raw.splitn(3, " | ");
                    let rule = it.next().unwrap_or("");
                    l.essai.push_str(rule);
                    l.essai.push('\n');
                    if let Some(lab) = it.next() {
                        let why = it.next().unwrap_or("").trim();
                        assert!(!lab.trim().is_empty() && why.len() > 20, "leçon {} : la vérification « {} » doit avoir un libellé et une explication", n, rule);
                        assert!(!raw.contains("//"), "leçon {} : pas de // dans une ligne d'essai", n);
                        l.labels.push(((k + 1) as u32, lab.trim().to_string()));
                    }
                }
            }
            h if h.starts_with("piege | ") => l.pieges.push((h[8..].trim().to_string(), body.to_string())),
            other => panic!("leçon {} : section inconnue « {} »", n, other),
        }
    }
    l
}

/// Libellé de la première vérification manquée (None : tout est réussi).
fn premier_echec(l: &Lecon, prog: &str) -> Option<String> {
    let s = Scenario::parse(&l.essai).unwrap_or_else(|e| panic!("« {} » : essai illisible : {}", l.titre, e));
    let r = match s.run(&l.scene, prog) {
        Ok(r) => r,
        Err(e) => {
            // une vérification porte sur une variable que le programme n'a pas (bloc de données à créer) : le prof la
            // compte comme manquée et donne son explication (voir 26-prof.js)
            let n = e.strip_prefix("Scénario, ligne ").and_then(|t| t.split(' ').next()).and_then(|t| t.parse::<u32>().ok());
            match n.and_then(|n| l.labels.iter().find(|(k, _)| *k == n)) {
                Some((_, t)) => return Some(t.clone()),
                None => panic!("« {} » : programme ou scène refusés : {}\n{}", l.titre, e, prog),
            }
        }
    };
    for line in r.lines.iter().filter(|x| !x.ok) {
        return Some(l.labels.iter().find(|(k, _)| *k == line.line).map(|(_, t)| t.clone()).unwrap_or_else(|| format!("(ligne {} sans libellé : {})", line.line, line.text)));
    }
    None
}

const NB: u32 = 16;

#[test]
fn chaque_lecon_est_complete() {
    for n in 1..=NB {
        let l = lire(n);
        assert!(l.titre.starts_with(&format!("{}. ", n)), "leçon {} : le titre commence par son numéro", n);
        assert!(l.notion && l.a_faire, "leçon {} : il faut une notion et une consigne", n);
        assert!(!l.scene.trim().is_empty() && !l.solution.trim().is_empty(), "leçon {} : scène et solution", n);
        assert!(l.indices >= 2, "leçon {} : au moins deux indices", n);
        assert!(l.labels.len() >= 4, "leçon {} : au moins quatre vérifications expliquées", n);
        assert!(l.pieges.len() >= 3, "leçon {} : au moins trois pièges", n);
        // des libellés tous différents : chacun désigne une vérification
        for (i, a) in l.labels.iter().enumerate() {
            assert!(!l.labels[..i].iter().any(|b| b.1 == a.1), "leçon {} : libellé en double « {} »", n, a.1);
        }
    }
}

#[test]
fn la_solution_reussit_et_le_depart_se_charge() {
    for n in 1..=NB {
        let l = lire(n);
        assert_eq!(premier_echec(&l, &l.solution), None, "leçon {} : la solution du prof ne réussit pas son propre essai", n);
        // le programme de départ se charge (il échoue à l'essai, c'est normal : la leçon reste à faire)
        assert!(premier_echec(&l, &l.depart).is_some(), "leçon {} : le programme de départ réussit déjà l'essai", n);
    }
}

#[test]
fn chaque_piege_recoit_la_bonne_explication() {
    for n in 1..=NB {
        let l = lire(n);
        for (attendu, prog) in l.pieges.iter() {
            assert!(l.labels.iter().any(|(_, t)| t == attendu), "leçon {} : le piège annonce un libellé inconnu « {} »", n, attendu);
            let vu = premier_echec(&l, prog);
            assert_eq!(vu.as_deref(), Some(attendu.as_str()), "leçon {} : ce piège devrait buter sur « {} »\n{}", n, attendu, prog);
        }
    }
}
