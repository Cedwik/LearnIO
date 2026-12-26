//! La description d'une installation : pièces, différentiels, circuits, points. C'est le seul endroit où un
//! fichier est lu, et tout y est vérifié : rien de ce qui vient d'un fichier, du stockage ou d'une saisie n'est
//! utilisé sans être passé par `Doc::lire`.
//!
//! Les règles suivies sont celles du Livre 1 du RGIE (version 2026), sous-sections 3.1.2.1 à 3.1.2.3 :
//! - un circuit porte une lettre majuscule ;
//! - chaque point lumineux, socle de prise ou appareil porte un numéro, dans l'ordre où on le rencontre en
//!   partant de la protection du circuit ; plusieurs points commandés ensemble peuvent partager un numéro ;
//! - un interrupteur porte la lettre du circuit et le numéro de ce qu'il commande ;
//! - les mêmes repères servent sur le schéma unifilaire et sur le plan de position.

use crate::sym::{self, Role, Sym};

/// Taille maximale d'un fichier, en octets.
pub const MAX_TEXTE: usize = 60_000;
pub const MAX_PIECES: usize = 80;
pub const MAX_CIRCUITS: usize = 26;
pub const MAX_POINTS: usize = 500;
pub const MAX_DIFFS: usize = 8;
/// Le plan fait au plus 60 m de côté ; les cotes sont en centimètres.
pub const COTE_MAX: i32 = 6000;

/// Mode de pose d'une canalisation (tableau 2.23, partie C).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pose {
    Inconnu,
    Encastre,
    Apparent,
    Conduit,
    ConduitEncastre,
    Souterrain,
    Aerien,
}

impl Pose {
    pub fn mot(self) -> &'static str {
        match self {
            Pose::Inconnu => "?",
            Pose::Encastre => "encastre",
            Pose::Apparent => "apparent",
            Pose::Conduit => "conduit",
            Pose::ConduitEncastre => "conduit_encastre",
            Pose::Souterrain => "souterrain",
            Pose::Aerien => "aerien",
        }
    }
    fn lire(s: &str) -> Option<Pose> {
        [Pose::Inconnu, Pose::Encastre, Pose::Apparent, Pose::Conduit, Pose::ConduitEncastre, Pose::Souterrain, Pose::Aerien].into_iter().find(|p| p.mot() == s)
    }
    /// Le symbole à dessiner sur la canalisation, s'il y en a un.
    pub fn symbole(self) -> Option<&'static str> {
        match self {
            Pose::Inconnu => None,
            Pose::Encastre => Some("pose_encastre"),
            Pose::Apparent => Some("pose_apparent"),
            Pose::Conduit => Some("pose_conduit"),
            Pose::ConduitEncastre => Some("pose_conduit_encastre"),
            Pose::Souterrain => Some("pose_souterrain"),
            Pose::Aerien => Some("pose_aerien"),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Nature {
    Mono,
    Tri,
    Continu,
}

impl Nature {
    pub fn mot(self) -> &'static str {
        match self {
            Nature::Mono => "mono",
            Nature::Tri => "tri",
            Nature::Continu => "continu",
        }
    }
    pub fn nom(self) -> &'static str {
        match self {
            Nature::Mono => "alternatif monophasé",
            Nature::Tri => "alternatif triphasé",
            Nature::Continu => "continu",
        }
    }
    pub fn symbole(self) -> &'static str {
        match self {
            Nature::Mono => "ca1",
            Nature::Tri => "ca3",
            Nature::Continu => "cc",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Piece {
    pub x: i32,
    pub y: i32,
    pub l: i32,
    pub h: i32,
    pub nom: String,
}

/// Un dispositif de protection à courant différentiel-résiduel.
#[derive(Clone, Debug, PartialEq)]
pub struct Diff {
    pub id: u8,
    /// Intensité nominale, en ampères
    pub a: u32,
    /// Sensibilité, en milliampères
    pub ma: u32,
    /// Type : A, AC, B ou F
    pub typ: String,
    /// Le différentiel placé avant celui-ci, ou 0 s'il est directement sur l'alimentation
    pub amont: u8,
}

impl Diff {
    /// L'écriture du tableau 2.23 : intensité / sensibilité en ampères (« 40/0.03A »).
    pub fn etiquette(&self) -> String {
        let s = format!("{:.3}", self.ma as f64 / 1000.0);
        let s = s.trim_end_matches('0').trim_end_matches('.');
        format!("{}/{}A", self.a, if s.is_empty() { "0" } else { s })
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Circuit {
    pub lettre: char,
    /// Vrai : coupe-circuit à fusible ; faux : disjoncteur
    pub fusible: bool,
    /// Courbe du disjoncteur (B, C, D) ou type du fusible (gG, aM)
    pub courbe: String,
    /// Intensité nominale de la protection, en ampères
    pub calibre: u32,
    /// Le différentiel qui protège ce circuit
    pub diff: u8,
    /// Nombre total de conducteurs de la canalisation
    pub cond: u8,
    pub pose: Pose,
    /// Partie de l'installation commencée avant le 1/10/1981
    pub ancien: bool,
    pub cable: String,
    pub nom: String,
}

impl Circuit {
    /// L'écriture du tableau 2.23 : « C20 » pour un disjoncteur, « gG 16A » pour un fusible.
    pub fn protection(&self) -> String {
        if self.fusible {
            format!("{} {}A", self.courbe, self.calibre)
        } else {
            format!("{}{}", self.courbe, self.calibre)
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Point {
    /// La lettre du circuit, ou '-' pour ce qui est avant le tableau (compteur, terre…)
    pub circuit: char,
    /// Numéro du point ; pour une commande, numéro de ce qu'elle commande ; pour une boîte, numéro de
    /// l'élément qu'elle précède. 0 : pas encore dit (commande), en fin de circuit (boîte).
    pub n: u16,
    /// Deuxième élément commandé (double allumage), ou 0
    pub n2: u16,
    pub sym: &'static Sym,
    /// Mention courte portée par le symbole : nombre de prises, technologie, code de légende…
    pub marque: String,
    pub x: i32,
    pub y: i32,
    pub texte: String,
}

/// La canalisation qui alimente le tableau.
#[derive(Clone, Debug, PartialEq)]
pub struct Alim {
    pub cond: u8,
    pub pose: Pose,
    pub cable: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Doc {
    pub titre: String,
    pub adresse: String,
    pub responsable: String,
    pub qualite: String,
    pub tva: String,
    pub numero: String,
    pub version: String,
    pub date: String,
    pub tension: String,
    pub nature: Nature,
    pub alim: Option<Alim>,
    /// Dessiner le compteur kWh sur le schéma unifilaire
    pub compteur: bool,
    /// Dessiner le sectionneur de terre et la prise de terre sur le schéma unifilaire
    pub terre: bool,
    pub diffs: Vec<Diff>,
    pub pieces: Vec<Piece>,
    pub circuits: Vec<Circuit>,
    pub points: Vec<Point>,
    pub tableau: Option<(i32, i32)>,
}

fn err<T>(ligne: usize, quoi: &str) -> Result<T, String> {
    Err(format!("Ligne {} : {}.", ligne, quoi))
}

/// Un texte libre : sans caractère de commande ni « | » (qui sépare deux textes sur une ligne), borné.
fn texte(s: &str, max: usize, ligne: usize, quoi: &str) -> Result<String, String> {
    let t = s.trim();
    if t.chars().count() > max {
        return err(ligne, &format!("{} trop long ({} caractères au plus)", quoi, max));
    }
    if t.chars().any(|c| c.is_control() || c == '|') {
        return err(ligne, &format!("{} : caractère non permis", quoi));
    }
    Ok(t.to_string())
}

fn entier(s: Option<&str>, min: i32, max: i32, ligne: usize, quoi: &str) -> Result<i32, String> {
    let v = match s.and_then(|t| if t.len() <= 6 { t.parse::<i32>().ok() } else { None }) {
        Some(v) => v,
        None => return err(ligne, &format!("{} : nombre attendu", quoi)),
    };
    if v < min || v > max {
        return err(ligne, &format!("{} : entre {} et {}", quoi, min, max));
    }
    Ok(v)
}

fn oui_non(s: &str, ligne: usize, quoi: &str) -> Result<bool, String> {
    match s {
        "0" => Ok(false),
        "1" => Ok(true),
        _ => err(ligne, &format!("{} : 0 ou 1", quoi)),
    }
}

/// Le premier mot et le reste de la ligne.
fn mot(s: &str) -> (&str, &str) {
    let s = s.trim_start();
    match s.find(char::is_whitespace) {
        Some(i) => (&s[..i], s[i..].trim_start()),
        None => (s, ""),
    }
}

fn court(s: &str) -> String {
    s.chars().take(16).collect()
}

/// Le nombre de conducteurs écrit dans un nom de câble (« 3G2,5 », « 4x10 »), s'il y est.
fn conducteurs_du(cable: &str) -> Option<u8> {
    let b = cable.as_bytes();
    for i in 1..b.len() {
        if matches!(b[i], b'G' | b'g' | b'x' | b'X') && b[i - 1].is_ascii_digit() && (i < 2 || !b[i - 2].is_ascii_digit()) && b.get(i + 1).map_or(false, |c| c.is_ascii_digit()) {
            let n = b[i - 1] - b'0';
            if (2..=7).contains(&n) {
                return Some(n);
            }
        }
    }
    None
}

fn marque_valide(s: &Sym, m: &str) -> bool {
    match s.marque {
        'n' => m == "-" || matches!(m.parse::<u8>(), Ok(2..=9)) && m.len() == 1,
        't' => matches!(m, "-" | "IR" | "RAD" | "MIX"),
        'd' => m == "-" || (m.len() <= 5 && m.chars().all(|c| "LSPDE".contains(c)) && m.chars().enumerate().all(|(i, c)| !m[..i].contains(c))),
        'c' => m == "-" || (m.chars().count() <= 4 && m.chars().all(|c| c.is_alphanumeric())),
        _ => m == "-",
    }
}

impl Doc {
    pub fn vide() -> Doc {
        Doc {
            titre: String::new(),
            adresse: String::new(),
            responsable: String::new(),
            qualite: String::new(),
            tva: String::new(),
            numero: String::new(),
            version: String::new(),
            date: String::new(),
            tension: "230 V".to_string(),
            nature: Nature::Mono,
            alim: None,
            compteur: true,
            terre: true,
            diffs: vec![Diff { id: 1, a: 40, ma: 300, typ: "A".to_string(), amont: 0 }],
            pieces: Vec::new(),
            circuits: Vec::new(),
            points: Vec::new(),
            tableau: None,
        }
    }

    /// Lit et vérifie un fichier Court-Jus (format 2, ou format 1 de la version 0.1, traduit sans rien perdre).
    /// Toute ligne inconnue ou hors limite est refusée, avec son numéro.
    pub fn lire(src: &str) -> Result<Doc, String> {
        if src.len() > MAX_TEXTE {
            return Err(format!("Fichier trop long ({} caractères au plus).", MAX_TEXTE));
        }
        let mut d = Doc::vide();
        d.diffs.clear();
        let mut format = 0;
        let mut v1_general: Option<(u32, u32)> = None;
        let mut v1_diff30: Vec<char> = Vec::new();
        for (i, brute) in src.lines().enumerate() {
            let n = i + 1;
            let l = brute.trim();
            if l.is_empty() || l.starts_with('#') {
                continue;
            }
            let (cle, reste) = mot(l);
            if format == 0 {
                format = match (cle, reste) {
                    ("courtjus", "1") => 1,
                    ("courtjus", "2") => 2,
                    _ => return err(n, "ce n'est pas un fichier Court-Jus (première ligne attendue : « courtjus 2 »)"),
                };
                if format == 1 {
                    // La version 0.1 ne dessinait ni compteur ni terre : un ancien schéma n'en reçoit pas d'office.
                    d.compteur = false;
                    d.terre = false;
                }
                continue;
            }
            match cle {
                "titre" => d.titre = texte(reste, 60, n, "titre")?,
                "adresse" => d.adresse = texte(reste, 90, n, "adresse")?,
                "responsable" => d.responsable = texte(reste, 60, n, "responsable")?,
                "date" => d.date = texte(reste, 20, n, "date")?,
                "qualite" if format == 2 => d.qualite = texte(reste, 40, n, "qualité du responsable")?,
                "tva" if format == 2 => d.tva = texte(reste, 24, n, "numéro de TVA")?,
                "numero" if format == 2 => d.numero = texte(reste, 24, n, "numéro du schéma")?,
                "version" if format == 2 => d.version = texte(reste, 12, n, "version")?,
                "tension" if format == 2 => d.tension = texte(reste, 24, n, "tension")?,
                "nature" if format == 2 => {
                    d.nature = match reste {
                        "mono" => Nature::Mono,
                        "tri" => Nature::Tri,
                        "continu" => Nature::Continu,
                        _ => return err(n, "nature du courant : mono, tri ou continu"),
                    }
                }
                "compteur" if format == 2 => d.compteur = oui_non(reste, n, "compteur")?,
                "terre" if format == 2 => d.terre = oui_non(reste, n, "prise de terre")?,
                "alim" if format == 2 => {
                    let (a, r) = mot(reste);
                    let (b, r) = mot(r);
                    let cond = entier(Some(a), 2, 7, n, "alimentation, nombre de conducteurs")? as u8;
                    let pose = match Pose::lire(b) {
                        Some(p) => p,
                        None => return err(n, "alimentation : mode de pose inconnu"),
                    };
                    d.alim = Some(Alim { cond, pose, cable: texte(r, 24, n, "câble d'alimentation")? });
                }
                "diff" if format == 2 => {
                    if d.diffs.len() >= MAX_DIFFS {
                        return err(n, &format!("trop de différentiels ({} au plus)", MAX_DIFFS));
                    }
                    let mut m = reste.split_whitespace();
                    let id = entier(m.next(), 1, MAX_DIFFS as i32, n, "numéro du différentiel")? as u8;
                    let a = entier(m.next(), 1, 125, n, "intensité du différentiel (A)")? as u32;
                    let ma = entier(m.next(), 10, 1000, n, "sensibilité du différentiel (mA)")? as u32;
                    let typ = match m.next() {
                        Some(t @ ("A" | "AC" | "B" | "F")) => t.to_string(),
                        _ => return err(n, "type du différentiel : A, AC, B ou F"),
                    };
                    let amont = entier(m.next(), 0, MAX_DIFFS as i32, n, "différentiel placé avant")? as u8;
                    if m.next().is_some() {
                        return err(n, "différentiel : cinq valeurs attendues");
                    }
                    if d.diffs.iter().any(|x| x.id == id) {
                        return err(n, &format!("le différentiel {} existe déjà", id));
                    }
                    d.diffs.push(Diff { id, a, ma, typ, amont });
                }
                "arrivee" if format == 1 => {
                    // « 230 V monophasé » devient une tension et une nature de courant.
                    let t = texte(reste, 40, n, "arrivée")?;
                    let bas = t.to_lowercase();
                    d.nature = if bas.contains("tri") { Nature::Tri } else if bas.contains("continu") { Nature::Continu } else { Nature::Mono };
                    let sans: Vec<&str> = t.split_whitespace().filter(|w| { let w = w.to_lowercase(); !(w.contains("mono") || w.contains("tri") || w.contains("continu") || w == "alternatif") }).collect();
                    let sans = sans.join(" ");
                    d.tension = if sans.is_empty() { t.chars().take(24).collect() } else { sans.chars().take(24).collect() };
                }
                "general" if format == 1 => {
                    let mut m = reste.split_whitespace();
                    let ma = entier(m.next(), 10, 1000, n, "sensibilité du différentiel général (mA)")?;
                    let a = entier(m.next(), 1, 125, n, "intensité du différentiel général (A)")?;
                    if m.next().is_some() {
                        return err(n, "différentiel général : deux nombres attendus");
                    }
                    v1_general = Some((ma as u32, a as u32));
                }
                "piece" => {
                    if d.pieces.len() >= MAX_PIECES {
                        return err(n, &format!("trop de pièces ({} au plus)", MAX_PIECES));
                    }
                    let (a, r) = mot(reste);
                    let (b, r) = mot(r);
                    let (c, r) = mot(r);
                    let (e, r) = mot(r);
                    let x = entier(Some(a), 0, COTE_MAX, n, "pièce, position x")?;
                    let y = entier(Some(b), 0, COTE_MAX, n, "pièce, position y")?;
                    let lg = entier(Some(c), 50, 3000, n, "pièce, largeur")?;
                    let h = entier(Some(e), 50, 3000, n, "pièce, hauteur")?;
                    if x + lg > COTE_MAX || y + h > COTE_MAX {
                        return err(n, "la pièce sort du plan");
                    }
                    d.pieces.push(Piece { x, y, l: lg, h, nom: texte(r, 30, n, "nom de la pièce")? });
                }
                "circuit" => {
                    if d.circuits.len() >= MAX_CIRCUITS {
                        return err(n, &format!("trop de circuits ({} au plus)", MAX_CIRCUITS));
                    }
                    let (a, r) = mot(reste);
                    let mut ch = a.chars();
                    let lettre = match (ch.next(), ch.next()) {
                        (Some(c1), None) if c1.is_ascii_uppercase() => c1,
                        _ => return err(n, "un circuit porte une lettre majuscule, de A à Z"),
                    };
                    if d.circuits.iter().any(|k| k.lettre == lettre) {
                        return err(n, &format!("le circuit {} existe déjà", lettre));
                    }
                    let mut k = Circuit { lettre, fusible: false, courbe: "C".to_string(), calibre: 16, diff: 1, cond: 3, pose: Pose::Inconnu, ancien: false, cable: String::new(), nom: String::new() };
                    let suite;
                    if format == 1 {
                        let (b, r) = mot(r);
                        let (c, r) = mot(r);
                        k.calibre = entier(Some(b), 1, 125, n, "calibre du circuit (A)")? as u32;
                        match c {
                            "30" => v1_diff30.push(lettre),
                            "300" => {}
                            _ => return err(n, "différentiel du circuit : 300 (général) ou 30"),
                        }
                        suite = r;
                    } else {
                        let (p, r) = mot(r);
                        let (cb, r) = mot(r);
                        let (ca, r) = mot(r);
                        let (df, r) = mot(r);
                        let (co, r) = mot(r);
                        let (po, r) = mot(r);
                        let (an, r) = mot(r);
                        k.fusible = match p {
                            "disj" => false,
                            "fus" => true,
                            _ => return err(n, "protection du circuit : disj (disjoncteur) ou fus (fusible)"),
                        };
                        k.courbe = match (k.fusible, cb) {
                            (false, "B" | "C" | "D") | (true, "gG" | "aM") => cb.to_string(),
                            (false, _) => return err(n, "courbe du disjoncteur : B, C ou D"),
                            (true, _) => return err(n, "type du fusible : gG ou aM"),
                        };
                        k.calibre = entier(Some(ca), 1, 125, n, "calibre du circuit (A)")? as u32;
                        k.diff = entier(Some(df), 1, MAX_DIFFS as i32, n, "différentiel du circuit")? as u8;
                        k.cond = entier(Some(co), 2, 7, n, "nombre de conducteurs")? as u8;
                        k.pose = match Pose::lire(po) {
                            Some(p) => p,
                            None => return err(n, "mode de pose inconnu"),
                        };
                        k.ancien = oui_non(an, n, "partie ancienne")?;
                        suite = r;
                    }
                    let (cable, nom) = match suite.split_once('|') {
                        Some((x, y)) => (x, y),
                        None => (suite, ""),
                    };
                    k.cable = texte(cable, 24, n, "câble")?;
                    k.nom = texte(nom, 24, n, "nom du circuit")?;
                    if format == 1 {
                        k.cond = conducteurs_du(&k.cable).unwrap_or(3);
                    }
                    d.circuits.push(k);
                }
                "point" => {
                    if d.points.len() >= MAX_POINTS {
                        return err(n, &format!("trop de points ({} au plus)", MAX_POINTS));
                    }
                    let (a, r) = mot(reste);
                    let mut ch = a.chars();
                    let circuit = match (ch.next(), ch.next()) {
                        (Some('-'), None) if format == 2 => '-',
                        (Some(c1), None) if d.circuits.iter().any(|k| k.lettre == c1) => c1,
                        _ => return err(n, &format!("le circuit « {} » n'existe pas", court(a))),
                    };
                    let (mut n1, mut n2) = (0u16, 0u16);
                    let (g, mq, r) = if format == 1 {
                        let (g, r) = mot(r);
                        let g = match g {
                            "prise" => "prise_te",
                            "lumiere" => "lumiere",
                            "inter" => "inter",
                            "appareil" => "appareil",
                            _ => return err(n, "genre de point inconnu (prise, lumiere, inter ou appareil)"),
                        };
                        (g, "-", r)
                    } else {
                        let (num, r) = mot(r);
                        let (g, r) = mot(r);
                        let (mq, r) = mot(r);
                        let (p1, p2) = match num.split_once('+') {
                            Some((x, y)) => (x, Some(y)),
                            None => (num, None),
                        };
                        n1 = entier(Some(p1), 0, MAX_POINTS as i32, n, "numéro du point")? as u16;
                        if let Some(p2) = p2 {
                            n2 = entier(Some(p2), 1, MAX_POINTS as i32, n, "deuxième numéro commandé")? as u16;
                        }
                        (g, mq, r)
                    };
                    let s = match sym::trouve(g) {
                        Some(s) if s.role != Role::Tech => s,
                        _ => return err(n, &format!("symbole inconnu « {} »", court(g))),
                    };
                    if (s.role == Role::Amont) != (circuit == '-') {
                        return err(n, if circuit == '-' { "ce symbole doit appartenir à un circuit" } else { "ce symbole se place avant le tableau : son circuit s'écrit « - »" });
                    }
                    if n2 != 0 && s.role != Role::Cmd {
                        return err(n, "seule une commande peut porter deux numéros");
                    }
                    if !marque_valide(s, mq) {
                        return err(n, &format!("mention « {} » non permise pour ce symbole", court(mq)));
                    }
                    let (c, r) = mot(r);
                    let (e, r) = mot(r);
                    let x = entier(Some(c), 0, COTE_MAX, n, "point, position x")?;
                    let y = entier(Some(e), 0, COTE_MAX, n, "point, position y")?;
                    let marque = if mq == "-" { String::new() } else { mq.to_string() };
                    d.points.push(Point { circuit, n: n1, n2, sym: s, marque, x, y, texte: texte(r, 30, n, "texte du point")? });
                }
                "tableau" => {
                    let mut m = reste.split_whitespace();
                    let x = entier(m.next(), 0, COTE_MAX, n, "tableau, position x")?;
                    let y = entier(m.next(), 0, COTE_MAX, n, "tableau, position y")?;
                    if m.next().is_some() {
                        return err(n, "tableau : deux nombres attendus");
                    }
                    d.tableau = Some((x, y));
                }
                _ => return err(n, &format!("ligne inconnue « {} »", court(cle))),
            }
        }
        if format == 0 {
            return Err("Fichier vide : ce n'est pas un fichier Court-Jus.".to_string());
        }
        if format == 1 {
            // Format 1 : un différentiel général, et un différentiel 30 mA derrière lui pour les circuits qui le demandaient.
            let (ma, a) = v1_general.unwrap_or((300, 40));
            d.diffs.push(Diff { id: 1, a, ma, typ: "A".to_string(), amont: 0 });
            if !v1_diff30.is_empty() {
                d.diffs.push(Diff { id: 2, a: 40, ma: 30, typ: "A".to_string(), amont: 1 });
                for k in d.circuits.iter_mut().filter(|k| v1_diff30.contains(&k.lettre)) {
                    k.diff = 2;
                }
            }
        }
        if d.diffs.is_empty() {
            d.diffs.push(Diff { id: 1, a: 40, ma: 300, typ: "A".to_string(), amont: 0 });
        }
        for x in &d.diffs {
            if x.amont != 0 {
                match d.diffs.iter().find(|y| y.id == x.amont) {
                    Some(y) if y.id != x.id && y.amont == 0 => {}
                    Some(_) => return Err(format!("Différentiel {} : celui placé avant lui doit être directement sur l'alimentation.", x.id)),
                    None => return Err(format!("Différentiel {} : le différentiel {} placé avant lui n'existe pas.", x.id, x.amont)),
                }
            }
        }
        if let Some(k) = d.circuits.iter().find(|k| !d.diffs.iter().any(|x| x.id == k.diff)) {
            return Err(format!("Circuit {} : le différentiel {} n'existe pas.", k.lettre, k.diff));
        }
        d.normalise();
        Ok(d)
    }

    /// Remet les numéros en ordre dans chaque circuit : 1, 2, 3… sans trou, les nouveaux points (numéro 0) à la
    /// suite. Les commandes et les boîtes suivent le numéro de ce qu'elles commandent ou précèdent ; si cet
    /// élément a disparu, la commande redevient « à relier » (0) et la boîte passe en fin de circuit (0).
    fn normalise(&mut self) {
        for c in 0..26u8 {
            let l = (b'A' + c) as char;
            let mut vus: Vec<u16> = self.points.iter().filter(|p| p.circuit == l && p.sym.role == Role::Num && p.n > 0).map(|p| p.n).collect();
            vus.sort_unstable();
            vus.dedup();
            let rang = |n: u16| vus.iter().position(|&v| v == n).map_or(0, |i| i as u16 + 1);
            let mut suivant = vus.len() as u16;
            for p in self.points.iter_mut().filter(|p| p.circuit == l) {
                match p.sym.role {
                    Role::Num => {
                        p.n2 = 0;
                        if p.n == 0 {
                            suivant += 1;
                            p.n = suivant;
                        } else {
                            p.n = rang(p.n);
                        }
                    }
                    Role::Cmd => {
                        let (a, b) = (rang(p.n), rang(p.n2));
                        let (a, b) = if a == 0 { (b, 0) } else if a == b { (a, 0) } else { (a, b) };
                        let (a, b) = if b != 0 && b < a { (b, a) } else { (a, b) };
                        p.n = a;
                        p.n2 = b;
                    }
                    _ => {
                        p.n = rang(p.n);
                        p.n2 = 0;
                    }
                }
            }
        }
        for p in self.points.iter_mut().filter(|p| p.circuit == '-') {
            p.n = 0;
            p.n2 = 0;
        }
    }

    /// Le fichier, toujours écrit de la même façon : ce que `lire` relit à l'identique.
    pub fn texte(&self) -> String {
        let mut s = String::from("courtjus 2\n");
        for (cle, v) in [
            ("titre", &self.titre),
            ("adresse", &self.adresse),
            ("responsable", &self.responsable),
            ("qualite", &self.qualite),
            ("tva", &self.tva),
            ("numero", &self.numero),
            ("version", &self.version),
            ("date", &self.date),
            ("tension", &self.tension),
        ] {
            if !v.is_empty() {
                s.push_str(&format!("{} {}\n", cle, v));
            }
        }
        s.push_str(&format!("nature {}\ncompteur {}\nterre {}\n", self.nature.mot(), self.compteur as u8, self.terre as u8));
        if let Some(a) = &self.alim {
            s.push_str(format!("alim {} {} {}", a.cond, a.pose.mot(), a.cable).trim_end());
            s.push('\n');
        }
        for x in &self.diffs {
            s.push_str(&format!("diff {} {} {} {} {}\n", x.id, x.a, x.ma, x.typ, x.amont));
        }
        for p in &self.pieces {
            s.push_str(format!("piece {} {} {} {} {}", p.x, p.y, p.l, p.h, p.nom).trim_end());
            s.push('\n');
        }
        for c in &self.circuits {
            s.push_str(
                format!("circuit {} {} {} {} {} {} {} {} {} | {}", c.lettre, if c.fusible { "fus" } else { "disj" }, c.courbe, c.calibre, c.diff, c.cond, c.pose.mot(), c.ancien as u8, c.cable, c.nom).trim_end(),
            );
            s.push('\n');
        }
        for p in &self.points {
            let num = if p.n2 != 0 { format!("{}+{}", p.n, p.n2) } else { p.n.to_string() };
            s.push_str(format!("point {} {} {} {} {} {} {}", p.circuit, num, p.sym.id, if p.marque.is_empty() { "-" } else { &p.marque }, p.x, p.y, p.texte).trim_end());
            s.push('\n');
        }
        if let Some((x, y)) = self.tableau {
            s.push_str(&format!("tableau {} {}\n", x, y));
        }
        s
    }

    /// Le repère d'un point, le même sur le plan de position et sur le schéma unifilaire.
    pub fn repere(&self, p: &Point) -> String {
        match p.sym.role {
            Role::Num => format!("{}{}", p.circuit, p.n),
            Role::Cmd if p.n == 0 => format!("{}?", p.circuit),
            Role::Cmd if p.n2 != 0 => format!("{}{}+{}", p.circuit, p.n, p.n2),
            Role::Cmd => format!("{}{}", p.circuit, p.n),
            Role::Boite => p.circuit.to_string(),
            _ => String::new(),
        }
    }

    /// La même installation pour le site, une ligne par élément et des tabulations entre les champs (aucun
    /// texte ne peut en contenir) : le site n'a ainsi rien à analyser ni à vérifier lui-même.
    ///   I titre adresse responsable qualité tva numéro version date tension nature compteur terre
    ///   A conducteurs pose câble
    ///   D numéro ampères mA type amont étiquette nombre-de-circuits
    ///   P x y largeur hauteur nom
    ///   C lettre fusible courbe calibre différentiel conducteurs pose ancien câble nom nombre-de-points protection
    ///   X circuit n n2 symbole marque x y texte repère
    ///   B x y
    pub fn donnees(&self) -> String {
        let mut s = format!(
            "I\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n",
            self.titre, self.adresse, self.responsable, self.qualite, self.tva, self.numero, self.version, self.date, self.tension, self.nature.mot(), self.compteur as u8, self.terre as u8
        );
        if let Some(a) = &self.alim {
            s.push_str(&format!("A\t{}\t{}\t{}\n", a.cond, a.pose.mot(), a.cable));
        }
        for x in &self.diffs {
            let n = self.circuits.iter().filter(|c| c.diff == x.id).count() + self.diffs.iter().filter(|y| y.amont == x.id).count();
            s.push_str(&format!("D\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n", x.id, x.a, x.ma, x.typ, x.amont, x.etiquette(), n));
        }
        for p in &self.pieces {
            s.push_str(&format!("P\t{}\t{}\t{}\t{}\t{}\n", p.x, p.y, p.l, p.h, p.nom));
        }
        for c in &self.circuits {
            let n = self.points.iter().filter(|p| p.circuit == c.lettre).count();
            s.push_str(&format!("C\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n", c.lettre, c.fusible as u8, c.courbe, c.calibre, c.diff, c.cond, c.pose.mot(), c.ancien as u8, c.cable, c.nom, n, c.protection()));
        }
        for p in &self.points {
            s.push_str(&format!("X\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n", p.circuit, p.n, p.n2, p.sym.id, p.marque, p.x, p.y, p.texte, self.repere(p)));
        }
        if let Some((x, y)) = self.tableau {
            s.push_str(&format!("B\t{}\t{}\n", x, y));
        }
        s
    }

    /// Ce qui manque encore pour que les deux schémas portent tout ce que le RGIE demande (sous-sections
    /// 3.1.2.1 à 3.1.2.3). Une ligne par manque : l'endroit à ouvrir, une tabulation, la phrase.
    /// Endroits : `cartouche`, `alim`, `tableau`, `circuit:A`, `point:12` (rang du point).
    pub fn controle(&self) -> String {
        let mut o: Vec<String> = Vec::new();
        let mut dis = |ou: &str, quoi: String| o.push(format!("{}\t{}", ou, quoi));
        if self.adresse.is_empty() {
            dis("cartouche", "L'adresse du lieu de l'installation manque.".into());
        }
        if self.responsable.is_empty() {
            dis("cartouche", "Le nom du responsable de l'exécution des travaux manque.".into());
        }
        if self.qualite.is_empty() {
            dis("cartouche", "La qualité du responsable manque (électricien, propriétaire…).".into());
        }
        if self.numero.is_empty() {
            dis("cartouche", "Le numéro du schéma manque.".into());
        }
        if self.version.is_empty() {
            dis("cartouche", "La version du schéma manque.".into());
        }
        if self.date.is_empty() {
            dis("cartouche", "La date de la version manque.".into());
        }
        if self.tension.is_empty() {
            dis("alim", "La tension manque.".into());
        }
        if self.circuits.is_empty() {
            dis("plan", "Aucun circuit n'est encore décrit.".into());
        }
        if self.tableau.is_none() {
            dis("tableau", "Le tableau n'est pas posé sur le plan.".into());
        }
        for c in &self.circuits {
            let ou = format!("circuit:{}", c.lettre);
            if c.cable.is_empty() {
                dis(&ou, format!("Circuit {} : le type et la section du câble manquent.", c.lettre));
            }
            if c.pose == Pose::Inconnu {
                dis(&ou, format!("Circuit {} : le mode de pose du câble n'est pas dit.", c.lettre));
            }
            if !self.points.iter().any(|p| p.circuit == c.lettre && p.sym.role == Role::Num) {
                dis(&ou, format!("Circuit {} : il n'alimente encore rien.", c.lettre));
            }
        }
        for (i, p) in self.points.iter().enumerate() {
            let ou = format!("point:{}", i);
            if p.sym.role == Role::Cmd && p.n == 0 {
                dis(&ou, format!("Circuit {} : dire ce que commande « {} ».", p.circuit, p.sym.nom));
            }
            if p.sym.marque == 'c' && p.marque.is_empty() {
                dis(&ou, format!("Circuit {} : donner un code au symbole hors tableau.", p.circuit));
            }
        }
        for (code, nom) in self.legende_brute() {
            if nom.is_empty() {
                dis("legende", format!("Légende : décrire le symbole « {} » (texte du point).", code));
            }
        }
        o.join("\n")
    }

    /// Les symboles hors du tableau 2.23 présents dans l'installation : (ce qui est écrit dans le symbole ou
    /// son identifiant, sa description). Un symbole libre prend la description du premier point qui en a une.
    fn legende_brute(&self) -> Vec<(String, String)> {
        let mut o: Vec<(String, String)> = Vec::new();
        for p in self.points.iter().filter(|p| p.sym.hors) {
            if p.sym.marque == 'c' {
                if p.marque.is_empty() {
                    continue;
                }
                match o.iter_mut().find(|(c, _)| *c == p.marque) {
                    Some(e) => {
                        if e.1.is_empty() {
                            e.1 = p.texte.clone();
                        }
                    }
                    None => o.push((p.marque.clone(), p.texte.clone())),
                }
            } else if !o.iter().any(|(c, _)| c == p.sym.id) {
                o.push((p.sym.id.to_string(), p.sym.nom.to_string()));
            }
        }
        o
    }

    /// La légende à imprimer : une ligne par symbole hors tableau.
    ///   symbole marque description
    pub fn legende(&self) -> String {
        self.legende_brute()
            .into_iter()
            .map(|(c, nom)| if sym::trouve(&c).map_or(false, |s| s.hors && s.marque != 'c') { format!("{}\t\t{}", c, nom) } else { format!("autre\t{}\t{}", c, nom) })
            .collect::<Vec<_>>()
            .join("\n")
    }

    pub fn resume(&self) -> String {
        let s = |n: usize| if n > 1 { "s" } else { "" };
        format!("{} pièce{}, {} circuit{}, {} point{}", self.pieces.len(), s(self.pieces.len()), self.circuits.len(), s(self.circuits.len()), self.points.len(), s(self.points.len()))
    }
}

/// La maison d'exemple, montrée à la première visite.
pub const EXEMPLE: &str = "courtjus 2
titre Maison d'exemple
tension 230 V
nature mono
compteur 1
terre 1
alim 3 encastre XVB Cca 3G10
diff 1 40 300 A 0
diff 2 40 30 A 1
piece 0 0 480 890 Séjour
piece 480 0 370 380 Cuisine
piece 480 380 370 220 Hall
piece 480 600 370 290 Salle de bain
circuit A disj C 16 1 3 encastre 0 XVB Cca 3G1,5 | Éclairage
circuit B disj C 20 1 3 encastre 0 XVB Cca 3G2,5 | Prises séjour
circuit C disj C 20 1 3 encastre 0 XVB Cca 3G2,5 | Prises cuisine
circuit D disj C 20 1 3 encastre 0 XVB Cca 3G2,5 | Four
circuit E disj C 16 2 3 encastre 0 XVB Cca 3G2,5 | Salle de bain
point A 1 lumiere - 240 400
point A 1 inter - 430 500
point A 2 lumiere - 660 180
point A 2 inter - 700 330
point B 1 prise_te - 30 150
point B 2 prise_te - 30 620
point B 3 prise_te - 250 30
point C 1 prise_te - 640 30
point C 2 prise_te - 820 200
point D 1 four - 530 30
point E 1 lumiere - 660 740
point E 1 inter - 560 630
point E 2 prise_te - 820 790
tableau 800 490
";
