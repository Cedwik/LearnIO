//! Le catalogue des symboles : ceux du tableau 2.23 du Livre 1 du RGIE (chapitre 2.13), redessinés trait par trait,
//! plus deux symboles hors tableau (à expliquer dans la légende) et les dessins propres au schéma unifilaire.
//! Fichier fabriqué par `courtjus/outils/symboles.py` : ne pas le modifier à la main.

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Role {
    /// Reçoit un numéro dans son circuit (prise, point lumineux, appareil, source).
    Num,
    /// Porte le numéro de ce qu'il commande (interrupteur, bouton, unité de commande).
    Cmd,
    /// Boîte de connexion ou de dérivation : la lettre du circuit seulement.
    Boite,
    /// Avant le tableau (compteur, coffret, terre) : n'appartient à aucun circuit.
    Amont,
    /// Dessin du schéma unifilaire, jamais posé sur le plan.
    Tech,
}

pub struct Sym {
    pub id: &'static str,
    pub groupe: &'static str,
    pub role: Role,
    /// Ce que la marque du point veut dire : '-' rien, 'n' un nombre, 't' une technologie, 'd' la domotique, 'c' un code libre.
    pub marque: char,
    /// Hors du tableau 2.23 : doit figurer dans la légende.
    pub hors: bool,
    /// Où le trait du circuit arrive sur le symbole, par rapport à son centre.
    pub gx: f32,
    pub gy: f32,
    pub nom: &'static str,
    pub dessin: &'static str,
}

pub const SYMBOLES: &[Sym] = &[
    Sym { id: "boite", groupe: "boites", role: Role::Boite, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Boîte (symbole général)", dessin: "pM-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" },
    Sym { id: "boite_d", groupe: "boites", role: Role::Boite, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Boîte de connexion, de dérivation, de raccordement", dessin: "pM-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0;fM-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0" },
    Sym { id: "coffret", groupe: "amont", role: Role::Amont, marque: '-', hors: false, gx: -15.0, gy: 0.0, nom: "Coffret de branchement", dessin: "pM-12 -4H12V4H-12ZM-15 0L15 0;fM-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0 -3.6 0" },
    Sym { id: "sect_terre", groupe: "amont", role: Role::Amont, marque: '-', hors: false, gx: -14.0, gy: 0.0, nom: "Sectionneur de terre", dessin: "pM-14 0L-7 0M-7 -5L-7 5M-5 -5L-5 5M-5 0L5 0M5 -5L5 5M7 -5L7 5M7 0L14 0" },
    Sym { id: "terre", groupe: "amont", role: Role::Amont, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Prise de terre, mise à la terre", dessin: "pM0 -10L0 0M-10 0L10 0M-6 4L6 4M-2.5 8L2.5 8" },
    Sym { id: "inter", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -8.0, gy: 0.0, nom: "Interrupteur (symbole général)", dessin: "pM-8.2 7a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M-3.3 4.3L5 -9" },
    Sym { id: "inter_temoin", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Interrupteur à lampe témoin", dessin: "pM-8.6 7a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0M-7.5 4.5L-2.5 9.5M-2.5 4.5L-7.5 9.5M-3 4L5 -9" },
    Sym { id: "inter_retard", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -8.0, gy: 0.0, nom: "Interrupteur unipolaire à ouverture retardée", dessin: "pM-8.2 7a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M-3.3 4.3L5 -9M5 -9L8.39 -6.88;t10,0,8,t" },
    Sym { id: "inter_bi", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -8.0, gy: 0.0, nom: "Interrupteur bipolaire", dessin: "pM-8.2 7a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M-3.3 4.3L5 -9M5 -9L8.39 -6.88M3.41 -6.45L6.81 -4.34" },
    Sym { id: "inter_tri", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -8.0, gy: 0.0, nom: "Interrupteur tripolaire", dessin: "pM-8.2 7a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M-3.3 4.3L5 -9M5 -9L8.39 -6.88M3.41 -6.45L6.81 -4.34M1.82 -3.91L5.22 -1.79" },
    Sym { id: "inter_double", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Commutateur unipolaire (double allumage)", dessin: "pM-3.2 8a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M-1.6 5.2L-6 -7M-6 -7L-9.76 -5.64M1.6 5.2L6 -7M6 -7L9.76 -5.64" },
    Sym { id: "vv", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Interrupteur unipolaire va-et-vient (deux directions)", dessin: "pM-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M1.7 -2.7L6 -10M6 -10L9.45 -7.97M-1.7 2.7L-6 10M-6 10L-9.45 7.97" },
    Sym { id: "vv_bi", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Interrupteur bipolaire va-et-vient (deux directions)", dessin: "pM-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M1.7 -2.7L6 -10M6 -10L9.45 -7.97M4.48 -7.42L7.92 -5.38M-1.7 2.7L-6 10M-6 10L-9.45 7.97M-4.48 7.42L-7.92 5.38" },
    Sym { id: "permut", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Commutateur intermédiaire pour va-et-vient", dessin: "pM-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M1.7 -2.7L6 -10M6 -10L9.45 -7.97M-1.7 2.7L-6 10M-6 10L-9.45 7.97M-1.7 -2.7L-6 -10M-6 -10L-9.45 -7.97M1.7 2.7L6 10M6 10L9.45 7.97" },
    Sym { id: "gradateur", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -8.0, gy: 0.0, nom: "Gradateur", dessin: "pM-8.2 7a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M-3.3 4.3L3.5 -6.6M3.5 -6.6L11 -10L11 -4Z" },
    Sym { id: "tirette", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -8.0, gy: 0.0, nom: "Interrupteur unipolaire à tirette", dessin: "pM-8.2 7a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M-3.3 4.3L5 -9M5 -9L8.39 -6.88M8.4 -6.9L8.4 -1;fM6.4 -2.2L8.4 1.6L10.4 -2.2Z" },
    Sym { id: "inter_signal", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -12.0, gy: 0.0, nom: "Interrupteur unipolaire à lampe de signalisation", dessin: "pM-12.4 6a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0M-11.4 3.6L-6.6 8.4M-6.6 3.6L-11.4 8.4M-5.6 6L-1.2 6M-1.2 6a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M3.7 3.3L9 -8M9 -8L12.62 -6.3" },
    Sym { id: "bp", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Bouton-poussoir", dessin: "pM-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" },
    Sym { id: "bp_temoin", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Bouton-poussoir à lampe témoin", dessin: "pM-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M-3.6 0a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0M-2.5 -2.5L2.5 2.5M2.5 -2.5L-2.5 2.5" },
    Sym { id: "bp_protege", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Bouton-poussoir à accès protégé (glace à briser)", dessin: "pM-11 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M-5 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M6 -9L10 -9L10 9L6 9" },
    Sym { id: "minuterie", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -13.0, gy: 0.0, nom: "Minuterie", dessin: "pM-13 -6H13V6H-13Z;t0,0,9,t" },
    Sym { id: "horaire", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -13.0, gy: 0.0, nom: "Interrupteur horaire", dessin: "pM-13 -6H13V6H-13ZM-10.1 0a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0M-6.5 0L-6.5 -2.6M-6.5 0L-4.6 0M-0.5 1.2L2.5 1.2L7 -1.8M7.5 1.2L11 1.2" },
    Sym { id: "telerupteur", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -13.0, gy: 0.0, nom: "Télérupteur", dessin: "pM-13 -6H13V6H-13ZM-8 2L-4 2L-4 -2M4 -2L4 2L8 2" },
    Sym { id: "thermostat", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -13.0, gy: 0.0, nom: "Thermostat", dessin: "pM-13 -6H13V6H-13ZM-3.8 0a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0 -7.6 0M-3.8 0L3.8 0" },
    Sym { id: "ronde", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Contrôleur de ronde ou verrouillage électrique par serrure", dessin: "pM-9 -9H9V9H-9Z;fM-3 -3a3 3 0 1 0 6 0a3 3 0 1 0 -6 0;fM-1.5 -1.5L-3.6 6L3.6 6L1.5 -1.5Z" },
    Sym { id: "detecteur", groupe: "commandes", role: Role::Cmd, marque: 't', hors: false, gx: -8.0, gy: 0.0, nom: "Détecteur de mouvement", dessin: "pM-8 -12H8V12H-8ZM-8 5L8 5M-3-7.4a5 5 0 0 1 0 7M1-8.6a6.6 6.6 0 0 1 0 9.4;m0,8.6,6" },
    Sym { id: "inter_tab", groupe: "commandes", role: Role::Cmd, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Interrupteur installé dans un tableau", dessin: "pM-11 -12H11V10H-11ZM-11 12L11 12M-5.6 5a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M-1.6 2.8L3 -6M3 -6L6.54 -4.15" },
    Sym { id: "prise", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Socle de prise de courant (symbole général)", dessin: "pM0-10V-1M-6 5A6 6 0 0 1 6 5" },
    Sym { id: "prise_multi", groupe: "prises", role: Role::Num, marque: 'n', hors: false, gx: 0.0, gy: -10.0, nom: "Socle pour plusieurs prises de courant", dessin: "pM0-10V-1M-6 5A6 6 0 0 1 6 5M3 1.8L7.4 -2.8;m10.5,-6,9" },
    Sym { id: "prise_etanche", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Socle de prise de courant semi-étanche, étanche ou hermétique", dessin: "pM0-10V-1M-6 5A6 6 0 0 1 6 5;t10,-3,10,h" },
    Sym { id: "prise_t", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Socle de prise de courant avec contact de protection (terre)", dessin: "pM0-10V-1M-8 -1L8 -1M-6 5A6 6 0 0 1 6 5" },
    Sym { id: "prise_e", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Socle de prise de courant avec protection « enfant »", dessin: "pM0-10V-1M-6 5A6 6 0 0 1 6 5M-10 5L-6 5M6 5L10 5" },
    Sym { id: "prise_te", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Socle de prise de courant avec terre et protection « enfant »", dessin: "pM0-10V-1M-8 -1L8 -1M-6 5A6 6 0 0 1 6 5M-10 5L-6 5M6 5L10 5" },
    Sym { id: "prise_inter", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Socle de prise de courant avec interrupteur bipolaire", dessin: "pM0-10V-1M-6 5A6 6 0 0 1 6 5M0 -1L7 -11M7 -11L10.28 -8.71M5.28 -8.54L8.56 -6.25" },
    Sym { id: "prise_verrou", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -10.0, nom: "Socle de prise de courant avec interrupteur bipolaire de verrouillage", dessin: "pM0-10V-1M-6 5A6 6 0 0 1 6 5M0 -1L7 -11M7 -11L10.28 -8.71M5.28 -8.54L8.56 -6.25;fM-2.2 -1a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0" },
    Sym { id: "prise_transfo", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: -12.0, nom: "Socle de prise de courant avec transformateur de séparation (rasoir)", dessin: "pM0 -12L0 -8M-3.6 -4.4a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0M-3.6 0.4a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0M-6 10A6 6 0 0 1 6 10" },
    Sym { id: "prise_data", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Socle de prise data", dessin: "pM-10 0L-2 0M6 -7L-2 -7L-2 7L6 7" },
    Sym { id: "prise_tab", groupe: "prises", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Socle de prise de courant avec interrupteur, installé dans un tableau", dessin: "pM-11 -12H11V10H-11ZM-11 12L11 12M-8 -8L-1 -8L-1 1M-6 1L6 1M-4.5 6A4.5 4.5 0 0 1 4.5 6M-7 6L-4.5 6M4.5 6L7 6M-1 1L5 -8M5 -8L8.33 -5.78" },
    Sym { id: "lumiere", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Point lumineux", dessin: "pM-7 -7L7 7M7 -7L-7 7" },
    Sym { id: "applique", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: -4.0, gy: 0.0, nom: "Point d'attente d'appareil d'éclairage en applique murale", dessin: "pM-10 -6L2 6M2 -6L-10 6M8 -10L8 10" },
    Sym { id: "fluo", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Appareil d'éclairage à fluorescence", dessin: "pM-11 0L11 0M-11 -5L-11 5M11 -5L11 5" },
    Sym { id: "fluo_multi", groupe: "lumieres", role: Role::Num, marque: 'n', hors: false, gx: -11.0, gy: 0.0, nom: "Appareil d'éclairage à plusieurs tubes fluorescents", dessin: "pM-11 0L11 0M-11 -5L-11 5M11 -5L11 5M-2 3.5L2 -3.5;m5,-6.5,8" },
    Sym { id: "projecteur", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Projecteur (symbole général)", dessin: "pM-5 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M-2.9 -4.9L6.9 4.9M6.9 -4.9L-2.9 4.9M-3.5-9.5A11 11 0 0 0-3.5 9.5" },
    Sym { id: "proj_peu", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: -12.5, gy: 0.0, nom: "Projecteur à faisceau peu divergent", dessin: "pM-9 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M-7.2 -4.2L1.2 4.2M1.2 -4.2L-7.2 4.2M-7.8-8.2A9.5 9.5 0 0 0-7.8 8.2;pM5 -3.5L7.84 -3.5;fM12 -3.5L7.84 -1.68L7.84 -5.32Z;pM5 3.5L7.84 3.5;fM12 3.5L7.84 5.32L7.84 1.68Z" },
    Sym { id: "proj_div", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: -12.5, gy: 0.0, nom: "Projecteur à faisceau divergent", dessin: "pM-9 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M-7.2 -4.2L1.2 4.2M1.2 -4.2L-7.2 4.2M-7.8-8.2A9.5 9.5 0 0 0-7.8 8.2;pM4.5 -2.5L8.45 -6.17;fM11.5 -9L9.69 -4.84L7.21 -7.5Z;pM4.5 2.5L8.45 6.17;fM11.5 9L7.21 7.5L9.69 4.84Z" },
    Sym { id: "lum_inter", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Luminaire avec interrupteur unipolaire incorporé", dessin: "pM-7 -7L7 7M7 -7L-7 7M7 -7L10.5 -3.5" },
    Sym { id: "lum_secu", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Appareil d'éclairage de sécurité sur circuit de sécurité", dessin: "pM-7 -7L7 7M7 -7L-7 7;fM-2.6 0a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0" },
    Sym { id: "bloc_auto", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Bloc autonome d'éclairage de sécurité", dessin: "pM-11 -11H11V11H-11ZM-8 -8L8 8M8 -8L-8 8;fM-2.6 0a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0" },
    Sym { id: "aux_decharge", groupe: "lumieres", role: Role::Num, marque: '-', hors: false, gx: -12.0, gy: 0.0, nom: "Appareil auxiliaire pour lampe à décharge", dessin: "pM-12 -6H12V6H-12ZM-8 -2.5H8V2.5H-8Z" },
    Sym { id: "sonnerie", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -2.0, gy: 0.0, nom: "Sonnerie", dessin: "pM-2-8V8A8 8 0 0 0-2-8Z" },
    Sym { id: "vibreur", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -4.0, gy: 0.0, nom: "Vibreur, trembleur", dessin: "pM4-8V8A8 8 0 0 1 4-8Z" },
    Sym { id: "trompe", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -8.0, gy: 0.0, nom: "Trompe, corne", dessin: "pM-8 -5H2V5H-8ZM2 0L11 -4L11 4Z" },
    Sym { id: "sirene", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -4.0, gy: 0.0, nom: "Sirène", dessin: "pM-4 -7L-4 7L9 0Z" },
    Sym { id: "horloge", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Horloge", dessin: "pM-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M0 0L0 -7M0 0L-6 0;fM-1.4 0a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0" },
    Sym { id: "horloge_mere", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.5, gy: 0.0, nom: "Horloge mère", dessin: "pM-10.5 0a10.5 10.5 0 1 0 21 0a10.5 10.5 0 1 0 -21 0M-7.5 0a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0M0 0L0 -5.5M0 0L-4.5 0;fM-1.4 0a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0" },
    Sym { id: "gache", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Gâche électrique (ouverture et fermeture de porte)", dessin: "pM-11 -5H5V7H-11ZM5 -5L11 7L5 7M-11 1L-9 1M-9 1c0-4.5 3-4.5 3 0c0-4.5 3-4.5 3 0c0-4.5 3-4.5 3 0c0-4.5 3-4.5 3 0M3 1L5 1M-3 -10L-3 -5" },
    Sym { id: "ventilateur", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Ventilateur", dessin: "pM-9 -9H9V9H-9ZM-7 0a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0M0.2 0a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0" },
    Sym { id: "chauffage", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Appareil de chauffage", dessin: "pM-9 -9H9V9H-9Z;gM-6 -9L-6 9M-3 -9L-3 9M0 -9L0 9M3 -9L3 9M6 -9L6 9" },
    Sym { id: "chauffage_acc", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -12.0, gy: 0.0, nom: "Appareil de chauffage à accumulation", dessin: "pM-12 -9H12V9H-12ZM-8 -5.5H8V5.5H-8Z;gM-5.3 -5.5L-5.3 5.5M-2.7 -5.5L-2.7 5.5M0 -5.5L0 5.5M2.7 -5.5L2.7 5.5M5.3 -5.5L5.3 5.5" },
    Sym { id: "chauffage_acc_v", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -13.0, gy: 0.0, nom: "Appareil de chauffage à accumulation avec ventilateur incorporé", dessin: "pM-13 -7H13V7H-13ZM-10 -3.5H-1V3.5H-10ZM1.2 0a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M6.4 0a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0;gM-7.8 -3.5L-7.8 3.5M-5.5 -3.5L-5.5 3.5M-3.2 -3.5L-3.2 3.5" },
    Sym { id: "chauffe_eau", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Chauffe-eau électrique", dessin: "pM-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0;gM-6 -8L-6 8M-3 -9.54L-3 9.54M0 -10L0 10M3 -9.54L3 9.54M6 -8L6 8" },
    Sym { id: "chauffe_eau_acc", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Chauffe-eau à accumulation", dessin: "pM-11 0a11 11 0 1 0 22 0a11 11 0 1 0 -22 0M-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0;gM-4 -5.74L-4 5.74M-2 -6.71L-2 6.71M0 -7L0 7M2 -6.71L2 6.71M4 -5.74L4 5.74" },
    Sym { id: "appareil", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Appareil électrodomestique fixe (symbole général)", dessin: "pM-9 -9H9V9H-9Z" },
    Sym { id: "cuisiniere", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Cuisinière électrique, taque de cuisson", dessin: "pM-10 -10H10V10H-10Z;fM-6.8 -4.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0M2.2 -4.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0M2.2 4.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0" },
    Sym { id: "micro_ondes", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Four à micro-ondes", dessin: "pM-10 -10H10V10H-10ZM-5 -5c1.7 -3 3.3 -3 5 0s3.3 3 5 0M-5 0c1.7 -3 3.3 -3 5 0s3.3 3 5 0M-5 5c1.7 -3 3.3 -3 5 0s3.3 3 5 0" },
    Sym { id: "four", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Four électrique", dessin: "pM-10 -10H10V10H-10ZM-10 -6L10 -6;fM-2.3 2.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0" },
    Sym { id: "lave_linge", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Lave-linge", dessin: "pM-10 -10H10V10H-10ZM-6.5 0a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0;fM-2.3 0a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0" },
    Sym { id: "seche_linge", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Sèche-linge", dessin: "pM-10 -10H10V10H-10ZM-5 -4a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0M0.2 -4a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0;fM-2.3 4.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0" },
    Sym { id: "lave_vaisselle", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Lave-vaisselle", dessin: "pM-10 -10H10V10H-10ZM-10 -10L10 10M10 -10L-10 10;wM-3.6 0a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0" },
    Sym { id: "frigo", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Frigo", dessin: "pM-10 -10H10V10H-10ZM0 -6.5L0 6.5M-5.63 -3.25L5.63 3.25M-5.63 3.25L5.63 -3.25" },
    Sym { id: "congelateur", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -14.0, gy: 0.0, nom: "Congélateur, surgélateur", dessin: "pM-14 -7H14V7H-14ZM-8.5 -3.4L-8.5 3.4M-11.44 -1.7L-5.56 1.7M-11.44 1.7L-5.56 -1.7M0 -3.4L0 3.4M-2.94 -1.7L2.94 1.7M-2.94 1.7L2.94 -1.7M8.5 -3.4L8.5 3.4M5.56 -1.7L11.44 1.7M5.56 1.7L11.44 -1.7" },
    Sym { id: "moteur", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Moteur", dessin: "pM-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0;t0,0.5,11,M" },
    Sym { id: "borne", groupe: "appareils", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Borne de charge pour véhicules électriques", dessin: "pM-8 -11H3V9H-8ZM-10 9H5V12H-10ZM-6 -9H1V-4.5H-6ZM-2.5 -2.5L-2.5 8M8 -6L8 8L5 8;fM7 -11H9V-6H7Z;t-5.3,0.5,4.5,V;t0.3,0.5,4.5,E;t-5.3,5.5,4.5,E;t0.3,5.5,4.5,V" },
    Sym { id: "compteur", groupe: "amont", role: Role::Amont, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Compteur kWh", dessin: "pM-10 -10H10V10H-10ZM-10 -7L10 -7;t0,2.5,7,kWh" },
    Sym { id: "transfo", groupe: "sources", role: Role::Num, marque: '-', hors: false, gx: -14.0, gy: 0.0, nom: "Transformateur", dessin: "pM-11 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M-3 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M-14 0L-11 0M11 0L14 0" },
    Sym { id: "pv", groupe: "sources", role: Role::Num, marque: '-', hors: false, gx: -10.0, gy: 0.0, nom: "Panneau solaire", dessin: "pM-10 -10H10V10H-10ZM-10 2L10 2;pM-5 -8L-2.76 -5.76;fM-0.5 -3.5L-3.75 -4.77L-1.77 -6.75Z;pM-0.5 -8L1.74 -5.76;fM4 -3.5L0.75 -4.77L2.73 -6.75Z" },
    Sym { id: "pv2", groupe: "sources", role: Role::Num, marque: '-', hors: false, gx: -9.0, gy: 0.0, nom: "Panneau solaire (autre figuré)", dessin: "pM-9 -11H9V11H-9ZM-9 -11L0 0L9 -11" },
    Sym { id: "onduleur_bi", groupe: "sources", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Redresseur / onduleur (alternatif et continu, dans les deux sens)", dessin: "pM-11 -11H11V11H-11ZM-11 11L11 -11M-9 -6c1.53 -2.6 2.97 -2.6 4.5 0s2.97 2.6 4.5 0M2 3L9.5 3M2 5.6L3.5 5.6M5 5.6L6.5 5.6M8 5.6L9.5 5.6;pM-4.5 8.5L-3.36 8.5;fM-0.8 8.5L-3.36 9.62L-3.36 7.38Z;pM-4.5 8.5L-6.04 8.5;fM-8.6 8.5L-6.04 7.38L-6.04 9.62Z" },
    Sym { id: "onduleur", groupe: "sources", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Onduleur (du continu vers l'alternatif)", dessin: "pM-11 -11H11V11H-11ZM-11 11L11 -11M-9 -8L-1.5 -8M-9 -5.4L-7.5 -5.4M-6 -5.4L-4.5 -5.4M-3 -5.4L-1.5 -5.4M1 6.5c1.53 -2.6 2.97 -2.6 4.5 0s2.97 2.6 4.5 0" },
    Sym { id: "hacheur", groupe: "sources", role: Role::Num, marque: '-', hors: false, gx: -11.0, gy: 0.0, nom: "Hacheur (du continu vers le continu)", dessin: "pM-11 -11H11V11H-11ZM-11 11L11 -11M-9 -8L-1.5 -8M-9 -5.4L-7.5 -5.4M-6 -5.4L-4.5 -5.4M-3 -5.4L-1.5 -5.4M2 5L9.5 5M2 7.6L3.5 7.6M5 7.6L6.5 7.6M8 7.6L9.5 7.6" },
    Sym { id: "domo_i", groupe: "commandes", role: Role::Cmd, marque: 'd', hors: false, gx: -11.0, gy: 0.0, nom: "Unité de commande domotique : interrupteur", dessin: "pM-11 -13H11V13H-11ZM-11 -4L11 -4M-6.8 8a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0M-2.5 5.6L3 -1.5M3 -1.5L6.16 0.95;?LM-10.1 -8.5a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M-8.6 -8.5a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0;?SM-4.4 -8.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0M-2.6-10.3a2.6 2.6 0 0 1 0 3.6M-1.2-11.4a4.2 4.2 0 0 1 0 5.8;?PM0.2 -8.5a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M2.8 -8.5L2.8 -10.4M2.8 -8.5L1.2 -8.5;?DM6.2-10.6a3 3 0 0 1 0 4.2M8.2-11a3.6 3.6 0 0 1 0 5;?EM11 -8.5L14.5 -8.5M14.5 -8.5a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0M16 -8.5a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0" },
    Sym { id: "domo_p", groupe: "prises", role: Role::Num, marque: 'd', hors: false, gx: -11.0, gy: 0.0, nom: "Unité de commande domotique : socle de prise avec interrupteur", dessin: "pM-11 -13H11V13H-11ZM-11 -4L11 -4M0 -2L0 3.5M-5.5 3.5L5.5 3.5M-4.2 8.5A4.2 4.2 0 0 1 4.2 8.5M0 3.5L5 -2M5 -2L7.96 0.69;?LM-10.1 -8.5a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M-8.6 -8.5a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0;?SM-4.4 -8.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0M-2.6-10.3a2.6 2.6 0 0 1 0 3.6M-1.2-11.4a4.2 4.2 0 0 1 0 5.8;?PM0.2 -8.5a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M2.8 -8.5L2.8 -10.4M2.8 -8.5L1.2 -8.5;?DM6.2-10.6a3 3 0 0 1 0 4.2M8.2-11a3.6 3.6 0 0 1 0 5;?EM11 -8.5L14.5 -8.5M14.5 -8.5a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0M16 -8.5a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0" },
    Sym { id: "batterie", groupe: "sources", role: Role::Num, marque: '-', hors: true, gx: -12.0, gy: 0.0, nom: "Batterie", dessin: "pM-12 0L-5 0M-5 -7L-5 7M1 -7L1 7M7 0L12 0;fM-2.6 -3.8H-1.2V3.8H-2.6ZM3.6 -3.8H5V3.8H3.6Z;pM-1.2 0L1 0M5 0L7 0" },
    Sym { id: "autre", groupe: "appareils", role: Role::Num, marque: 'c', hors: true, gx: -11.0, gy: 0.0, nom: "Autre symbole (à décrire dans la légende)", dessin: "pM-11 -8H11V8H-11Z;m0,0.5,8" },
    Sym { id: "disj", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Disjoncteur", dessin: "pM0 -14L0 -6M0 14L0 6L-6 -6.5;fM-6 -6.5L-8.4 -5.2L-7.1 -2.9L-4.7 -4.2Z" },
    Sym { id: "fus", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Coupe-circuit à fusible", dessin: "pM0 -14L0 14M-4 -8H4V8H-4Z" },
    Sym { id: "pose_encastre", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Canalisation encastrée dans une paroi", dessin: "pM-7 -12L-7 -4M-7 -12L-3 -12M-7 -8L-3 -8M-7 -4L-3 -4M-7 4L-7 12M-7 4L-3 4M-7 8L-3 8M-7 12L-3 12" },
    Sym { id: "pose_apparent", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Canalisation apparente posée sur une paroi", dessin: "pM3 -12L3 -4M3 -12L7 -12M3 -8L7 -8M3 -4L7 -4M3 4L3 12M3 4L7 4M3 8L7 8M3 12L7 12" },
    Sym { id: "pose_conduit", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Canalisation dans un conduit", dessin: "pM-9.5 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" },
    Sym { id: "pose_conduit_encastre", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Canalisation dans un conduit encastré dans une paroi", dessin: "pM-7 -11L-7 -3M-7 -11L-3 -11M-7 -7L-3 -7M-7 -3L-3 -3M-9.5 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" },
    Sym { id: "pose_souterrain", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Canalisation souterraine", dessin: "pM-4 -6L-4 6M-7 -4L-7 4M-10 -1.5L-10 1.5" },
    Sym { id: "pose_aerien", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Canalisation aérienne", dessin: "wM-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0" },
    Sym { id: "ca1", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Courant alternatif monophasé", dessin: "pM-6 0c2.72 -7 5.28 -7 8 0s5.28 7 8 0;t-10.5,-3,10,1" },
    Sym { id: "ca3", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Courant alternatif triphasé", dessin: "pM-6 0c2.72 -7 5.28 -7 8 0s5.28 7 8 0;t-10.5,-3,10,3" },
    Sym { id: "cc", groupe: "tech", role: Role::Tech, marque: '-', hors: false, gx: 0.0, gy: 0.0, nom: "Courant continu", dessin: "pM-9 0L9 0" },
];

impl PartialEq for Sym {
    fn eq(&self, o: &Sym) -> bool {
        self.id == o.id
    }
}

impl std::fmt::Debug for Sym {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(self.id)
    }
}

pub fn trouve(id: &str) -> Option<&'static Sym> {
    SYMBOLES.iter().find(|s| s.id == id)
}

/// Le catalogue pour le site : une ligne par symbole, champs séparés par des tabulations.
///   identifiant groupe rôle marque hors accroche-x accroche-y nom dessin
pub fn catalogue() -> String {
    let mut o = String::new();
    for s in SYMBOLES {
        let role = match s.role {
            Role::Num => "num",
            Role::Cmd => "cmd",
            Role::Boite => "boite",
            Role::Amont => "amont",
            Role::Tech => "tech",
        };
        o.push_str(&format!("{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n", s.id, s.groupe, role, s.marque, s.hors as u8, s.gx, s.gy, s.nom, s.dessin));
    }
    o
}
