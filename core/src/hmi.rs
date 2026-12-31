//! L'écran opérateur (IHM) : ce que l'opérateur voit et commande sans fil, directement dans les variables du
//! programme, et la liste d'alarmes. Il est décrit dans le texte de la scène, à côté du pupitre :
//! ```text
//! ecran titre Ligne de tri
//! ecran voyant rouge H_DEFAUT Défaut général
//! ecran valeur DB_LIGNE.COMPTE Caisses triées
//! ecran reglage DB_LIGNE.CONSIGNE 0 100 Consigne (%)
//! ecran bouton vert DB_LIGNE.MARCHE Marche
//! ecran choix DB_LIGNE.MODE Mode = Arrêt | Auto | Manuel
//! alarme defaut DB_ALARMES.MOTEUR Moteur M1 : pas de retour de marche
//! alarme avert DB_ALARMES.NIVEAU Niveau bas
//! ```
//! Une alarme de classe « defaut » reste dans la liste tant qu'elle n'est pas acquittée ET disparue ; un
//! avertissement s'efface tout seul quand sa cause disparaît. Acquitter veut dire « j'ai vu » : cela ne change
//! aucune variable du programme.

use std::collections::VecDeque;

pub const MAX_ITEMS: usize = 12;
pub const MAX_ALARMS: usize = 24;
pub const MAX_CHOICES: usize = 6;
const MAX_LABEL: usize = 30;
const MAX_TEXT: usize = 80;
/// Nombre d'événements gardés dans le journal des alarmes.
pub const MAX_JOURNAL: usize = 100;
const COLORS: [&str; 5] = ["vert", "rouge", "jaune", "bleu", "blanc"];

#[derive(Clone, PartialEq, Debug)]
pub enum ItemKind {
    Lamp,
    Value,
    /// Réglage : un nombre, de `lo` à `hi`
    Set { lo: i32, hi: i32 },
    /// À 1 tant qu'on appuie
    Button,
    /// Écrit le numéro du choix : 0 pour le premier
    Choice(usize),
}

#[derive(Clone, Debug)]
pub struct Item {
    pub kind: ItemKind,
    pub var: String,
    /// La ligne telle qu'elle s'écrit au format courant
    text: String,
}

#[derive(Clone, Debug)]
pub struct Alarm {
    pub var: String,
    /// Classe « défaut » : à acquitter
    pub fault: bool,
    text: String,
}

/// Description de l'écran, lue dans la scène.
#[derive(Clone, Default, Debug)]
pub struct Hmi {
    title: Option<String>,
    pub items: Vec<Item>,
    pub alarms: Vec<Alarm>,
}

/// Nom d'une variable du programme : segments séparés par des points (DB_LIGNE.MOTEUR.VITESSE, T1.Q).
fn var_name(raw: &str) -> Result<String, String> {
    let n = raw.to_ascii_uppercase();
    let ok = n.len() <= crate::MAX_NAME
        && n.split('.').all(|s| {
            let mut c = s.chars();
            matches!(c.next(), Some(x) if x.is_ascii_alphabetic() || x == '_') && c.all(|x| x.is_ascii_alphanumeric() || x == '_')
        });
    if ok {
        Ok(n)
    } else {
        Err(format!("nom de variable « {} » invalide, exemple : DB_LIGNE.MODE", raw.chars().take(40).collect::<String>()))
    }
}

/// Texte affiché : sans caractère de contrôle, espaces resserrés, longueur bornée.
fn label(words: &[&str], max: usize, what: &str) -> Result<String, String> {
    let s = words.join(" ");
    if s.is_empty() {
        return Err(format!("{} attendu à la fin de la ligne", what));
    }
    if s.chars().count() > max {
        return Err(format!("{} trop long ({} caractères au plus)", what, max));
    }
    if s.chars().any(|c| c.is_control()) {
        return Err(format!("{} : caractère interdit", what));
    }
    Ok(s)
}

impl Hmi {
    /// Lit une ligne « ecran ... » ou « alarme ... », déjà découpée en mots.
    pub fn line(&mut self, t: &[&str]) -> Result<(), String> {
        let get = |k: usize| t.get(k).copied().unwrap_or("");
        let rest = |k: usize| -> &[&str] { if k < t.len() { &t[k..] } else { &[] } };
        if t[0] == "alarme" {
            let fault = match get(1) {
                "defaut" => true,
                "avert" => false,
                _ => return Err("une alarme s'écrit : alarme defaut|avert VARIABLE Texte affiché".to_string()),
            };
            if self.alarms.len() >= MAX_ALARMS {
                return Err(format!("trop d'alarmes ({} au plus)", MAX_ALARMS));
            }
            let var = var_name(get(2))?;
            if self.alarms.iter().any(|a| a.var == var) {
                return Err(format!("« {} » a déjà son alarme", var));
            }
            let l = label(rest(3), MAX_TEXT, "texte de l'alarme")?;
            let text = format!("alarme {} {} {}", get(1), var, l);
            self.alarms.push(Alarm { var, fault, text });
            return Ok(());
        }
        if get(1) == "titre" {
            if self.title.is_some() {
                return Err("un seul titre pour l'écran".to_string());
            }
            self.title = Some(label(rest(2), MAX_LABEL, "titre de l'écran")?);
            return Ok(());
        }
        if self.items.len() >= MAX_ITEMS {
            return Err(format!("trop d'éléments sur l'écran ({} au plus)", MAX_ITEMS));
        }
        let colored = |k: usize| -> Result<&str, String> {
            let c = get(k);
            if COLORS.contains(&c) {
                Ok(c)
            } else {
                Err("couleur attendue : vert, rouge, jaune, bleu ou blanc".to_string())
            }
        };
        let (kind, var, text) = match get(1) {
            "voyant" | "bouton" => {
                let (c, v) = (colored(2)?, var_name(get(3))?);
                let l = label(rest(4), MAX_LABEL, "libellé")?;
                let k = if get(1) == "voyant" { ItemKind::Lamp } else { ItemKind::Button };
                let text = format!("ecran {} {} {} {}", get(1), c, v, l);
                (k, v, text)
            }
            "valeur" => {
                let v = var_name(get(2))?;
                let l = label(rest(3), MAX_LABEL, "libellé")?;
                let text = format!("ecran valeur {} {}", v, l);
                (ItemKind::Value, v, text)
            }
            "reglage" => {
                let v = var_name(get(2))?;
                let (lo, hi) = match (get(3).parse::<i32>(), get(4).parse::<i32>()) {
                    (Ok(a), Ok(b)) if a < b && a >= -1_000_000 && b <= 3_600_000 => (a, b),
                    _ => return Err("un réglage s'écrit : ecran reglage VARIABLE MIN MAX Libellé (MIN plus petit que MAX)".to_string()),
                };
                let l = label(rest(5), MAX_LABEL, "libellé")?;
                let text = format!("ecran reglage {} {} {} {}", v, lo, hi, l);
                (ItemKind::Set { lo, hi }, v, text)
            }
            "choix" => {
                let v = var_name(get(2))?;
                let bad = || "un choix s'écrit : ecran choix VARIABLE Libellé = Premier | Deuxième | ...".to_string();
                let eq = t.iter().skip(3).position(|w| *w == "=").map(|p| p + 3).ok_or_else(bad)?;
                let l = label(&t[3..eq], MAX_LABEL, "libellé")?;
                let mut names = Vec::new();
                for c in rest(eq + 1).join(" ").split('|') {
                    let w: Vec<&str> = c.split_whitespace().collect();
                    names.push(label(&w, 16, "nom d'un choix")?);
                }
                if names.len() < 2 || names.len() > MAX_CHOICES {
                    return Err(format!("un choix a de 2 à {} possibilités, séparées par |", MAX_CHOICES));
                }
                let text = format!("ecran choix {} {} = {}", v, l, names.join(" | "));
                (ItemKind::Choice(names.len()), v, text)
            }
            _ => return Err("élément d'écran inconnu : titre, voyant, valeur, reglage, bouton ou choix".to_string()),
        };
        self.items.push(Item { kind, var, text });
        Ok(())
    }

    /// Les lignes de la scène, prêtes à être réécrites.
    pub fn to_text(&self) -> String {
        let mut s = String::new();
        if let Some(t) = &self.title {
            s.push_str(&format!("ecran titre {}\n", t));
        }
        for i in &self.items {
            s.push_str(&i.text);
            s.push('\n');
        }
        for a in &self.alarms {
            s.push_str(&a.text);
            s.push('\n');
        }
        s
    }
}

/// Ce qui arrive à une alarme, dans le journal.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Event {
    On,
    Off,
    Ack,
}

/// Une alarme en marche. Dans la liste tant qu'elle est présente ou pas encore acquittée.
#[derive(Clone, Copy, Debug)]
pub struct AlarmState {
    pub active: bool,
    pub acked: bool,
    pub t_on: u32,
    pub t_off: u32,
}
impl Default for AlarmState {
    fn default() -> Self {
        AlarmState { active: false, acked: true, t_on: 0, t_off: 0 }
    }
}
impl AlarmState {
    pub fn shown(&self) -> bool {
        self.active || !self.acked
    }
}

/// La liste d'alarmes et son journal.
#[derive(Default, Debug)]
pub struct AlarmList {
    pub st: Vec<AlarmState>,
    pub journal: VecDeque<(u32, usize, Event)>,
    /// Temps écoulé depuis la remise à zéro, en ms
    pub clock: u32,
}

impl AlarmList {
    pub fn new(n: usize) -> AlarmList {
        AlarmList { st: vec![AlarmState::default(); n], journal: VecDeque::new(), clock: 0 }
    }
    fn log(&mut self, k: usize, e: Event) {
        if self.journal.len() >= MAX_JOURNAL {
            self.journal.pop_front();
        }
        self.journal.push_back((self.clock, k, e));
    }
    /// Un cycle : `on` dit si la variable de l'alarme n° k est à 1.
    pub fn update(&mut self, k: usize, on: bool, fault: bool) {
        let t = self.clock;
        if on == self.st[k].active {
            return;
        }
        let a = &mut self.st[k];
        a.active = on;
        if on {
            a.t_on = t;
            a.acked = !fault; // un avertissement n'attend pas d'acquittement
        } else {
            a.t_off = t;
        }
        self.log(k, if on { Event::On } else { Event::Off });
    }
    /// Acquitte une alarme : « j'ai vu ». Sans effet si elle l'est déjà.
    pub fn ack(&mut self, k: usize) {
        if k < self.st.len() && !self.st[k].acked {
            self.st[k].acked = true;
            self.log(k, Event::Ack);
        }
    }
    pub fn count(&self) -> usize {
        self.st.iter().filter(|a| a.shown()).count()
    }
}
