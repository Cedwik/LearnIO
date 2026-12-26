//! La description d'une installation : pièces, circuits, points. C'est le seul endroit où un fichier est lu,
//! et tout y est vérifié : rien de ce qui vient d'un fichier, du stockage ou d'une saisie n'est utilisé sans
//! être passé par `Doc::lire`.

/// Taille maximale d'un fichier, en octets.
pub const MAX_TEXTE: usize = 60_000;
pub const MAX_PIECES: usize = 80;
pub const MAX_CIRCUITS: usize = 26;
pub const MAX_POINTS: usize = 500;
/// Le plan fait au plus 60 m de côté ; les cotes sont en centimètres.
pub const COTE_MAX: i32 = 6000;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Genre {
    Prise,
    Lumiere,
    Inter,
    Appareil,
}

impl Genre {
    pub fn mot(self) -> &'static str {
        match self {
            Genre::Prise => "prise",
            Genre::Lumiere => "lumiere",
            Genre::Inter => "inter",
            Genre::Appareil => "appareil",
        }
    }
    fn lire(s: &str) -> Option<Genre> {
        Some(match s {
            "prise" => Genre::Prise,
            "lumiere" => Genre::Lumiere,
            "inter" => Genre::Inter,
            "appareil" => Genre::Appareil,
            _ => return None,
        })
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

#[derive(Clone, Debug, PartialEq)]
pub struct Circuit {
    pub lettre: char,
    /// Intensité nominale de la protection, en ampères
    pub calibre: u32,
    /// Vrai si le circuit est sous le différentiel 30 mA, faux s'il est directement sous le différentiel général
    pub diff30: bool,
    pub cable: String,
    pub nom: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Point {
    pub circuit: char,
    pub genre: Genre,
    pub x: i32,
    pub y: i32,
    pub texte: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Doc {
    pub titre: String,
    pub adresse: String,
    pub responsable: String,
    pub date: String,
    pub arrivee: String,
    /// Différentiel général : sensibilité en mA et intensité en A
    pub general: (u32, u32),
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

/// Le premier mot et le reste de la ligne.
fn mot(s: &str) -> (&str, &str) {
    let s = s.trim_start();
    match s.find(char::is_whitespace) {
        Some(i) => (&s[..i], s[i..].trim_start()),
        None => (s, ""),
    }
}

impl Doc {
    pub fn vide() -> Doc {
        Doc {
            titre: String::new(),
            adresse: String::new(),
            responsable: String::new(),
            date: String::new(),
            arrivee: "230 V monophasé".to_string(),
            general: (300, 40),
            pieces: Vec::new(),
            circuits: Vec::new(),
            points: Vec::new(),
            tableau: None,
        }
    }

    /// Lit et vérifie un fichier Court-Jus. Toute ligne inconnue ou hors limite est refusée, avec son numéro.
    pub fn lire(src: &str) -> Result<Doc, String> {
        if src.len() > MAX_TEXTE {
            return Err(format!("Fichier trop long ({} caractères au plus).", MAX_TEXTE));
        }
        let mut d = Doc::vide();
        let mut vu = false;
        for (i, brute) in src.lines().enumerate() {
            let n = i + 1;
            let l = brute.trim();
            if l.is_empty() || l.starts_with('#') {
                continue;
            }
            let (cle, reste) = mot(l);
            if !vu {
                if cle != "courtjus" || reste != "1" {
                    return err(n, "ce n'est pas un fichier Court-Jus (première ligne attendue : « courtjus 1 »)");
                }
                vu = true;
                continue;
            }
            match cle {
                "titre" => d.titre = texte(reste, 60, n, "titre")?,
                "adresse" => d.adresse = texte(reste, 90, n, "adresse")?,
                "responsable" => d.responsable = texte(reste, 60, n, "responsable")?,
                "date" => d.date = texte(reste, 20, n, "date")?,
                "arrivee" => d.arrivee = texte(reste, 40, n, "arrivée")?,
                "general" => {
                    let mut m = reste.split_whitespace();
                    let ma = entier(m.next(), 10, 1000, n, "sensibilité du différentiel général (mA)")?;
                    let a = entier(m.next(), 1, 125, n, "intensité du différentiel général (A)")?;
                    if m.next().is_some() {
                        return err(n, "différentiel général : deux nombres attendus");
                    }
                    d.general = (ma as u32, a as u32);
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
                    let (b, r) = mot(r);
                    let (c, r) = mot(r);
                    let mut ch = a.chars();
                    let lettre = match (ch.next(), ch.next()) {
                        (Some(c1), None) if c1.is_ascii_uppercase() => c1,
                        _ => return err(n, "un circuit porte une lettre majuscule, de A à Z"),
                    };
                    if d.circuits.iter().any(|k| k.lettre == lettre) {
                        return err(n, &format!("le circuit {} existe déjà", lettre));
                    }
                    let calibre = entier(Some(b), 1, 125, n, "calibre du circuit (A)")? as u32;
                    let diff30 = match c {
                        "30" => true,
                        "300" => false,
                        _ => return err(n, "différentiel du circuit : 300 (général) ou 30"),
                    };
                    let (cable, nom) = match r.split_once('|') {
                        Some((x, y)) => (x, y),
                        None => (r, ""),
                    };
                    d.circuits.push(Circuit { lettre, calibre, diff30, cable: texte(cable, 24, n, "câble")?, nom: texte(nom, 24, n, "nom du circuit")? });
                }
                "point" => {
                    if d.points.len() >= MAX_POINTS {
                        return err(n, &format!("trop de points ({} au plus)", MAX_POINTS));
                    }
                    let (a, r) = mot(reste);
                    let (b, r) = mot(r);
                    let (c, r) = mot(r);
                    let (e, r) = mot(r);
                    let mut ch = a.chars();
                    let circuit = match (ch.next(), ch.next()) {
                        (Some(c1), None) if d.circuits.iter().any(|k| k.lettre == c1) => c1,
                        _ => return err(n, &format!("le circuit « {} » n'existe pas", a.chars().take(8).collect::<String>())),
                    };
                    let genre = match Genre::lire(b) {
                        Some(g) => g,
                        None => return err(n, "genre de point inconnu (prise, lumiere, inter ou appareil)"),
                    };
                    let x = entier(Some(c), 0, COTE_MAX, n, "point, position x")?;
                    let y = entier(Some(e), 0, COTE_MAX, n, "point, position y")?;
                    d.points.push(Point { circuit, genre, x, y, texte: texte(r, 30, n, "texte du point")? });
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
                _ => return err(n, &format!("ligne inconnue « {} »", cle.chars().take(16).collect::<String>())),
            }
        }
        if !vu {
            return Err("Fichier vide : ce n'est pas un fichier Court-Jus.".to_string());
        }
        Ok(d)
    }

    /// Le fichier, toujours écrit de la même façon : ce que `lire` relit à l'identique.
    pub fn texte(&self) -> String {
        let mut s = String::from("courtjus 1\n");
        for (cle, v) in [("titre", &self.titre), ("adresse", &self.adresse), ("responsable", &self.responsable), ("date", &self.date), ("arrivee", &self.arrivee)] {
            if !v.is_empty() {
                s.push_str(&format!("{} {}\n", cle, v));
            }
        }
        s.push_str(&format!("general {} {}\n", self.general.0, self.general.1));
        for p in &self.pieces {
            s.push_str(format!("piece {} {} {} {} {}", p.x, p.y, p.l, p.h, p.nom).trim_end());
            s.push('\n');
        }
        for c in &self.circuits {
            s.push_str(format!("circuit {} {} {} {} | {}", c.lettre, c.calibre, if c.diff30 { 30 } else { 300 }, c.cable, c.nom).trim_end());
            s.push('\n');
        }
        for p in &self.points {
            s.push_str(format!("point {} {} {} {} {}", p.circuit, p.genre.mot(), p.x, p.y, p.texte).trim_end());
            s.push('\n');
        }
        if let Some((x, y)) = self.tableau {
            s.push_str(&format!("tableau {} {}\n", x, y));
        }
        s
    }

    /// Le repère de chaque point, dans l'ordre du fichier : la lettre de son circuit et son rang dans ce
    /// circuit (A1, A2, B1…). Le même repère sert sur le schéma de position et sur le schéma unifilaire.
    pub fn reperes(&self) -> Vec<String> {
        let mut rang = [0u32; 26];
        self.points
            .iter()
            .map(|p| {
                let i = (p.circuit as u8 - b'A') as usize;
                rang[i] += 1;
                format!("{}{}", p.circuit, rang[i])
            })
            .collect()
    }

    /// La même installation pour le site, une ligne par élément et des tabulations entre les champs (aucun
    /// texte ne peut en contenir) : le site n'a ainsi rien à analyser ni à vérifier lui-même.
    ///   I titre adresse responsable date arrivée mA A
    ///   P x y largeur hauteur nom
    ///   C lettre calibre 0|1 câble nom nombre-de-points
    ///   X circuit genre x y texte repère
    ///   B x y
    pub fn donnees(&self) -> String {
        let mut s = format!("I\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n", self.titre, self.adresse, self.responsable, self.date, self.arrivee, self.general.0, self.general.1);
        for p in &self.pieces {
            s.push_str(&format!("P\t{}\t{}\t{}\t{}\t{}\n", p.x, p.y, p.l, p.h, p.nom));
        }
        for c in &self.circuits {
            let n = self.points.iter().filter(|p| p.circuit == c.lettre).count();
            s.push_str(&format!("C\t{}\t{}\t{}\t{}\t{}\t{}\n", c.lettre, c.calibre, c.diff30 as u8, c.cable, c.nom, n));
        }
        for (p, r) in self.points.iter().zip(self.reperes()) {
            s.push_str(&format!("X\t{}\t{}\t{}\t{}\t{}\t{}\n", p.circuit, p.genre.mot(), p.x, p.y, p.texte, r));
        }
        if let Some((x, y)) = self.tableau {
            s.push_str(&format!("B\t{}\t{}\n", x, y));
        }
        s
    }

    pub fn resume(&self) -> String {
        let s = |n: usize| if n > 1 { "s" } else { "" };
        format!(
            "{} pièce{}, {} circuit{}, {} point{}",
            self.pieces.len(),
            s(self.pieces.len()),
            self.circuits.len(),
            s(self.circuits.len()),
            self.points.len(),
            s(self.points.len())
        )
    }
}

/// La maison d'exemple, montrée à la première visite.
pub const EXEMPLE: &str = "courtjus 1
titre Maison d'exemple
arrivee 230 V monophasé
general 300 40
piece 0 0 480 890 Séjour
piece 480 0 370 380 Cuisine
piece 480 380 370 220 Hall
piece 480 600 370 290 Salle de bain
circuit A 10 300 XVB 3G1,5 | Éclairage
circuit B 20 300 XVB 3G2,5 | Prises séjour
circuit C 20 300 XVB 3G2,5 | Prises cuisine
circuit D 20 300 XVB 3G2,5 | Four
circuit E 16 30 XVB 3G2,5 | Salle de bain
point A lumiere 240 400
point A inter 430 500
point A lumiere 660 180
point A inter 700 330
point B prise 30 150
point B prise 30 620
point B prise 250 30
point C prise 640 30
point C prise 820 200
point D appareil 530 30 Four
point E lumiere 660 740
point E prise 820 790
tableau 800 490
";
