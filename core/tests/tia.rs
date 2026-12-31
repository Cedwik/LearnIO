//! Ouverture des programmes de TIA Portal (core/src/tia). Les fichiers d'exemple de `tests/tia/` sont écrits à la main
//! d'après les formats publics : aucun ne vient d'un projet réel.

use learnio_core::plc::compile;
use learnio_core::tia::{import, File};

const XML: &str = include_str!("tia/moteur.xml");
const SD: &str = include_str!("tia/moteur.s7dcl");
const RES: &str = include_str!("tia/moteur.s7res");
const SCL: &str = include_str!("tia/ligne.scl");
const TAGS: &str = include_str!("tia/variables.xml");

/// Le navigateur donne environ 1 Mo de pile au cœur : ici quatre fois moins (sans optimisation, un appel en prend bien plus).
const PILE: usize = if cfg!(debug_assertions) { 16 << 20 } else { 256 << 10 };

fn f(n: &str, t: &str) -> File {
    File { name: n.into(), data: t.as_bytes().to_vec() }
}
/// Valeur texte d'un champ « "cle":"..." » du résultat (le premier).
fn champ(j: &str, k: &str) -> String {
    let a = j.find(&format!("\"{}\":\"", k)).unwrap_or_else(|| panic!("{} absent", k)) + k.len() + 4;
    let (mut o, mut c) = (String::new(), j[a..].chars());
    while let Some(x) = c.next() {
        match x {
            '"' => return o,
            '\\' => match c.next() {
                Some('n') => o.push('\n'),
                Some(y) => o.push(y),
                None => break,
            },
            _ => o.push(x),
        }
    }
    o
}
fn ouvre(files: &[File], io: &[(String, bool, bool)]) -> (String, String) {
    let j = import(files, io).unwrap();
    let t = champ(&j, "text");
    (j, t)
}
fn reseaux(t: &str) -> Vec<String> {
    t.lines().filter(|l| l.starts_with("// @reseaux ")).map(|l| l[12..].to_string()).collect()
}

#[test]
fn un_bloc_lad_en_xml_et_en_texte_donne_le_meme_programme() {
    let (jx, x) = ouvre(&[f("Moteur.xml", XML)], &[]);
    let (_, s) = ouvre(&[f("Moteur.s7res", RES), f("Moteur.s7dcl", SD)], &[]);
    assert_eq!(x, s, "les deux formats de TIA décrivent le même bloc");
    let r = &reseaux(&x)[0];
    // Auto-maintien : (DEPART ou MOTEUR) et pas ARRET ; titre en français ; accents et espaces retirés des noms
    assert!(r.starts_with(r#"[{"t":"Auto-maintien & arrêt","c":"","s":[{"k":"par","br":[[{"k":"no","v":"DEPART"}],[{"k":"no","v":"MOTEUR"}]]},{"k":"nc","v":"ARRET"}],"o":[{"k":"coil","v":"MOTEUR"}]}"#), "{}", r);
    // Temporisation, puis deux branches sur sa sortie ; PAS[2] devient PAS.E2, SEUIL sa valeur
    assert!(r.contains(r#""o":[{"k":"box","f":"TON","i":"TEMPO","p":{"PT":"T#2S500MS"},"q":""}]"#), "{}", r);
    assert!(r.contains(r#""s":[{"k":"no","v":"TEMPO.Q"}],"o":[{"k":"set","v":"PAS.E2"}]"#), "{}", r);
    assert!(r.contains(r#""s":[{"k":"no","v":"TEMPO.Q"},{"k":"cmp","op":"<","a":"NB","b":"10"}],"o":[{"k":"box","f":"ADD","i":"","p":{"IN1":"NB","IN2":"1","OUT":"NB"},"q":""}]"#), "{}", r);
    // Le réseau en REAL reste à sa place, vide, avec sa raison et son contenu
    assert!(r.contains("À refaire : réseau 3 de TIA") && r.contains("REAL (nombre à virgule)") && r.contains("Gt(IN1=Vitesse, IN2=50.5)"), "{}", r);
    assert!(jx.contains(r#""bad":[{"i":3,"at":4,"#), "{}", jx);
    for s in ["FUNCTION_BLOCK MOTEUR_CONVOYEUR", "// @titre Commande d'un moteur", "DEPART : BOOL; // bouton de marche", "NB : INT := 3;", "TEMPO : TON;"] {
        assert!(x.contains(s), "« {} » absent de :\n{}", s, x);
    }
    assert!(!x.contains("VITESSE"), "une donnée REAL n'est pas déclarée");
    // Sans OB : MAIN appelle le bloc, ses paramètres reliés à des variables
    assert!(reseaux(&x)[1].contains(r#""f":"CALL","i":"MOTEUR_CONVOYEUR_DB","p":{"DEPART":"DEPART","ARRET":"ARRET","MOTEUR":"MOTEUR"}"#), "{}", reseaux(&x)[1]);
}

#[test]
fn une_source_scl_avec_ses_donnees() {
    let io = [("S1".to_string(), true, false), ("M1".to_string(), false, false)];
    let (j, t) = ouvre(&[f("Ligne.scl", SCL), f("Variables.xml", TAGS)], &io);
    let ok = compile(&t, &io);
    assert!(ok.is_ok(), "{:?}\n{}", ok.err(), t);
    for s in [
        "TYPE UDT_MOTEUR",
        "VITESSE_REELLE : INT := 12;",
        "PAS : INT := 10;", // la valeur donnée après BEGIN l'emporte
        "TEMPO : TOF;",     // IEC_TIMER : le type vient de l'instruction qui l'utilise
        "DATA_BLOCK SEQUENCE_DB SEQUENCE",
        "ETAPE = 10 THEN",
        "ETAPE = 20 OR (ETAPE >= 30 AND ETAPE <= 35) THEN",
        "DB_LIGNE_1.M.VITESSE_REELLE := DB_LIGNE_1.M.VITESSE_REELLE + (",
        "DB_LIGNE_1.ACTIF.E2 := T1.Q",
        "// REGION",
        "MEMENTOS_TIA();", // Clock_1Hz : l'automate simulé ne l'a pas, un bloc ajouté le fait
        "\"f\":\"TON\",\"i\":\"H_CLOCK_1HZ\",\"p\":{\"PT\":\"T#500MS\"}",
        "SEQUENCE_DB(START := BOUTON_MARCHE, ARRET := S1, SORTIE => M1);",
        "X := 16 + 5;",
        "BOUTON_MARCHE : BOOL; // %I0.0 BP vert",
    ] {
        assert!(t.contains(s), "« {} » absent de :\n{}", s, t);
    }
    // S1 et M1 existent dans l'usine : reliés, donc pas déclarés
    assert!(!t.contains("  S1") && !t.contains("  M1"), "{}", t);
    assert!(j.contains(r#""n":"S1","o":"S1","t":"BOOL","a":"%I0.1","in":true,"c":"","lie":true,"ecr":false"#), "{}", j);
    // La fonction en REAL est gardée en commentaire, avec sa raison
    assert!(t.contains("// Non repris : REAL") && t.contains("#Moyenne := #a / 2.0;"), "{}", t);
}

#[test]
fn les_types_se_devinent_quand_la_table_des_variables_manque() {
    let src = "ORGANIZATION_BLOCK \"Main\"\nBEGIN\nIF \"Marche\" AND NOT \"Defaut\" THEN \"Etat\" := 3; \"Moteur\" := TRUE; END_IF;\n\"Pret\" := \"Niveau\" > 100;\n\"T1\".TON(IN := \"Pret\", PT := \"Duree\", Q => \"Fini\", ET => \"Ecoule\");\nIF \"Seul\" THEN \"DB9\".Ligne[2].Vitesse := 5; \"DB9\".Ligne[2].Auto := FALSE; END_IF;\n\"Copie\" := \"Moteur\";\nEND_ORGANIZATION_BLOCK";
    let (j, t) = ouvre(&[f("m.scl", src)], &[]);
    assert!(compile(&t, &[]).is_ok(), "{:?}\n{}", compile(&t, &[]).err(), t);
    for s in ["MARCHE : BOOL", "DEFAUT : BOOL", "ETAT : INT", "MOTEUR : BOOL", "PRET : BOOL", "NIVEAU : INT", "DUREE : TIME", "FINI : BOOL", "ECOULE : TIME", "SEUL : BOOL", "COPIE : BOOL", "T1 : TON", "VITESSE : INT", "AUTO : BOOL"] {
        assert!(t.contains(&format!("  {}", s)), "« {} » absent de :\n{}", s, t);
    }
    assert!(!t.contains("Non repris"), "{}", t);
    // Seulement lues : des entrées probables ; seulement écrites : des sorties ; lues et écrites : ni l'une ni l'autre
    assert!(j.contains(r#""n":"MARCHE","o":"Marche","t":"BOOL","a":"","in":true"#) && j.contains(r#""n":"ETAT","o":"Etat","t":"INT","a":"","in":false"#) && !j.contains(r#""n":"PRET","o""#), "{}", j);
}

/// Un réseau seul, en texte SIMATIC SD, dans un OB.
fn un(net: &str) -> String {
    let src = format!("ORGANIZATION_BLOCK \"Main\"\n{{ S7_Language := \"LAD\" }}\nNETWORK\n{}\nEND_NETWORK\nEND_ORGANIZATION_BLOCK\n", net);
    let (_, t) = ouvre(&[f("Main.s7dcl", &src)], &[]);
    reseaux(&t)[0].clone()
}

#[test]
fn une_sortie_qui_change_sa_propre_condition_garde_le_sens_de_tia() {
    // Pas à pas : l'étape 1 s'efface, puis l'étape 2 s'allume si B. TIA a lu l'étape avant de l'effacer.
    let r = un("RUNG wire#powerrail Contact( \"E1\" ) wire#w1 R_Coil( \"E1\" ) END_RUNG RUNG wire#w1 Contact( \"B\" ) S_Coil( \"E2\" ) END_RUNG");
    assert_eq!(
        r,
        r#"[{"t":"","c":"","s":[{"k":"no","v":"E1"}],"o":[{"k":"coil","v":"TMP_1"}]},{"t":"(suite)","c":"","s":[{"k":"no","v":"TMP_1"}],"o":[{"k":"reset","v":"E1"}]},{"t":"(suite)","c":"","s":[{"k":"no","v":"TMP_1"},{"k":"no","v":"B"}],"o":[{"k":"set","v":"E2"}]}]"#
    );
    // Sur le même nœud, un seul réseau suffit : l'atelier calcule la condition une seule fois
    let r = un("RUNG wire#powerrail Contact( \"E1\" ) wire#w1 R_Coil( \"E1\" ) END_RUNG RUNG wire#w1 S_Coil( \"E2\" ) END_RUNG");
    assert_eq!(r, r#"[{"t":"","c":"","s":[{"k":"no","v":"E1"}],"o":[{"k":"reset","v":"E1"},{"k":"set","v":"E2"}]}]"#);
}

#[test]
fn un_front_dans_un_fc_appele_deux_fois_garde_la_memoire_de_tia() {
    let fc = "FUNCTION \"Impulsion\" : Void\nVAR_INPUT\n E : Bool;\nEND_VAR\nVAR_OUTPUT\n S : Bool;\nEND_VAR\nVAR_IN_OUT\n Mem : Bool;\nEND_VAR\n{ S7_Language := \"LAD\" }\nNETWORK\nRUNG wire#powerrail P_Contact( operand := #E, bit := #Mem ) Coil( #S ) END_RUNG\nEND_NETWORK\nEND_FUNCTION\n";
    let ob = |n: usize| format!("ORGANIZATION_BLOCK \"Main\"\n{{ S7_Language := \"LAD\" }}\nNETWORK\n{}\nEND_NETWORK\nEND_ORGANIZATION_BLOCK", (0..n).map(|k| format!("RUNG wire#powerrail \"Impulsion\"( E := \"A{k}\", S => \"B{k}\", Mem := \"M{k}\" ) END_RUNG ")).collect::<String>());
    // Un seul appel : le contact P de l'atelier suffit
    let (_, t) = ouvre(&[f("f.s7dcl", fc), f("m.s7dcl", &ob(1))], &[]);
    assert!(reseaux(&t)[0].contains(r#""s":[{"k":"p","v":"E"}]"#), "{}", t);
    // Deux appels par cycle : chaque appel garde sa propre mémoire, donnée en IN_OUT
    let (_, t) = ouvre(&[f("f.s7dcl", fc), f("m.s7dcl", &ob(2))], &[]);
    let r = &reseaux(&t)[0];
    assert!(!r.contains(r#""k":"p""#) && r.contains(r#""s":[{"k":"no","v":"E"},{"k":"nc","v":"MEM"}],"o":[{"k":"coil","v":"TMP_1"}]"#) && r.contains(r#""s":[{"k":"no","v":"E"}],"o":[{"k":"coil","v":"MEM"}]"#), "{}", r);
}

#[test]
fn les_noms_ne_se_melangent_pas() {
    // Une variable locale et une variable globale du même nom, dans le même bloc : l'une des deux change de nom
    let src = "FUNCTION \"F\" : Void\nVAR_INPUT\n Marche : Bool;\nEND_VAR\n{ S7_Language := \"LAD\" }\nNETWORK\nRUNG wire#powerrail Contact( #Marche ) Contact( \"Marche\" ) Coil( \"Sortie n°1\" ) END_RUNG\nEND_NETWORK\nEND_FUNCTION\n";
    let (j, t) = ouvre(&[f("F.s7dcl", src)], &[]);
    assert!(reseaux(&t)[0].contains(r#"[{"k":"no","v":"MARCHE_LOC"},{"k":"no","v":"MARCHE"}],"o":[{"k":"coil","v":"SORTIE_N1"}]"#), "{}", t);
    assert!(j.contains(r#"["F · #Marche","MARCHE_LOC"]"#), "{}", j);
    // Un paramètre de FB au nom d'une entrée, que ce FB n'utilise pas : l'entrée peut devenir une pièce de l'usine
    let src = "FUNCTION_BLOCK \"Moteur\"\nVAR_INPUT\n Start : Bool;\nEND_VAR\nVAR_OUTPUT\n Q1 : Bool;\nEND_VAR\nBEGIN\n#Q1 := #Start;\nEND_FUNCTION_BLOCK\nDATA_BLOCK \"Moteur_DB\" \"Moteur\"\nBEGIN\nEND_DATA_BLOCK\nORGANIZATION_BLOCK \"Main\"\nBEGIN\n\"Moteur_DB\"(Start := \"Start\", Q1 => \"KM1\");\nEND_ORGANIZATION_BLOCK";
    let (_, t) = ouvre(&[f("m.scl", src)], &[]);
    assert!(t.contains("MOTEUR_DB(START_LOC := START, Q1 => KM1);") && t.contains("Q1 := START_LOC;"), "{}", t);
    let sans = t.replace("  START : BOOL;\n", "").replace("  KM1 : BOOL;\n", "");
    assert!(compile(&sans, &[("START".into(), true, false), ("KM1".into(), false, false)]).is_ok(), "{:?}\n{}", compile(&sans, &[("START".into(), true, false), ("KM1".into(), false, false)]).err(), sans);
    // Mots réservés, chiffres, noms longs
    let (_, t) = ouvre(&[f("a.udt", "TYPE \"1er type\" VERSION : 0.1 STRUCT \"Int\" : Bool; \"Capteur de présence côté opérateur avant\" : Bool; \"Capteur de présence côté opérateur arrière\" : Bool; END_STRUCT; END_TYPE")], &[]);
    assert!(t.contains("TYPE N1ER_TYPE") && t.contains("  INT_1 : BOOL"), "{}", t);
    assert!(compile(&t, &[]).is_ok(), "{}", t);
}

fn zip(files: &[(&str, &[u8], bool)]) -> Vec<u8> {
    // Archive écrite à la main : (nom, contenu déjà compressé ou non, compressé ?)
    let (mut o, mut dir) = (Vec::new(), Vec::new());
    for (n, d, z) in files {
        let at = o.len() as u32;
        let m: u16 = if *z { 8 } else { 0 };
        let mut h = Vec::new();
        h.extend([20u8, 0, 0, 0]);
        h.extend(m.to_le_bytes());
        h.extend([0u8; 8]);
        h.extend((d.len() as u32).to_le_bytes());
        h.extend((d.len() as u32).to_le_bytes());
        h.extend((n.len() as u16).to_le_bytes());
        h.extend([0u8, 0]);
        o.extend(b"PK\x03\x04");
        o.extend(&h);
        o.extend(n.as_bytes());
        o.extend(*d);
        dir.extend(b"PK\x01\x02\x14\x00");
        dir.extend(&h);
        dir.extend([0u8; 10]);
        dir.extend(at.to_le_bytes());
        dir.extend(n.as_bytes());
    }
    let (at, n) = (o.len() as u32, files.len() as u16);
    o.extend(&dir);
    o.extend(b"PK\x05\x06\0\0\0\0");
    o.extend(n.to_le_bytes());
    o.extend(n.to_le_bytes());
    o.extend((dir.len() as u32).to_le_bytes());
    o.extend(at.to_le_bytes());
    o.extend([0u8, 0]);
    o
}

#[test]
fn une_archive_et_un_classeur() {
    let z = zip(&[("export/Moteur.xml", XML.as_bytes(), false), ("export/lisez-moi.txt", b"rien", false)]);
    let (_, t) = ouvre(&[File { name: "export.zip".into(), data: z }], &[]);
    assert!(t.contains("FUNCTION_BLOCK MOTEUR_CONVOYEUR"));
    // Table de variables en .xlsx (deux feuilles XML dans une archive)
    let strs = "<sst><si><t>Name</t></si><si><t>BP Départ</t></si><si><r><t>Bo</t></r><r><t>ol</t></r></si><si><t>%I0.4</t></si></sst>";
    let sheet = "<worksheet><sheetData><row><c t=\"s\"><v>0</v></c></row><row><c t=\"s\"><v>1</v></c><c t=\"s\"><v>2</v></c><c t=\"s\"><v>3</v></c><c t=\"inlineStr\"><is><t>vert</t></is></c></row></sheetData></worksheet>";
    let x = zip(&[("xl/sharedStrings.xml", strs.as_bytes(), false), ("xl/worksheets/sheet1.xml", sheet.as_bytes(), false)]);
    let main = "ORGANIZATION_BLOCK \"Main\"\nBEGIN\n\"H1\" := \"BP Départ\";\nEND_ORGANIZATION_BLOCK";
    let (j, t) = ouvre(&[f("Main.scl", main), File { name: "PLCTags.xlsx".into(), data: x }], &[]);
    assert!(j.contains(r#""n":"BP_DEPART","o":"BP Départ","t":"BOOL","a":"%I0.4","in":true,"c":"vert""#), "{}", j);
    assert!(t.contains("H1 := BP_DEPART;"), "{}", t);
    // Une archive piégée (décompression sans fin) s'arrête à la limite : 24 Mo de zéros en quelques octets, répétés
    // Bloc « deflate » à codes fixes : un zéro, puis des répétitions de 258 octets à la distance 1
    let mut bits: Vec<u8> = vec![1, 1, 0]; // dernier bloc, codes fixes
    let push = |v: u32, n: u32, bits: &mut Vec<u8>| (0..n).rev().for_each(|k| bits.push((v >> k & 1) as u8));
    push(0x30, 8, &mut bits);
    for _ in 0..200_000 {
        push(0b1100_0101, 8, &mut bits); // longueur 258
        push(0, 5, &mut bits); // distance 1
    }
    let d: Vec<u8> = bits.chunks(8).map(|c| c.iter().enumerate().map(|(i, b)| b << i).sum()).collect();
    let e = import(&[File { name: "bombe.zip".into(), data: zip(&[("a.xml", &d, true)]) }], &[]).unwrap_err();
    assert!(e.contains("trop gros"), "{}", e);
}

#[test]
fn ce_qui_n_est_pas_un_export_est_refuse_clairement() {
    let e = |n: &str, t: &str| import(&[f(n, t)], &[]).unwrap_err();
    assert!(e("Machine.ap18", "x").contains("projet TIA complet"));
    assert!(e("page.xml", "<html><body/></html>").contains("ne vient pas d'un export"));
    assert!(e("a.scl", "bonjour").contains("aucun bloc reconnu"));
    assert!(e("a.xml", "<!DOCTYPE x [<!ENTITY a \"b\">]><Document/>").contains("DTD"));
    assert!(e("a.xml", &"<a>".repeat(500)).contains("trop de niveaux"));
    assert!(e("a.xml", "<Document><SW.Blocks.FB>").contains("incomplet"));
    assert!(import(&[], &[]).is_err());
}

/// Hasard simple et répétable.
struct Rng(u64);
impl Rng {
    fn n(&mut self, m: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % m.max(1) as u64) as usize
    }
}

#[test]
fn des_fichiers_abimes_ne_font_jamais_tomber_le_coeur() {
    std::thread::Builder::new()
        .stack_size(PILE)
        .spawn(|| {
            let src: [(&str, &str); 4] = [("m.xml", XML), ("m.s7dcl", SD), ("l.scl", SCL), ("v.xml", TAGS)];
            let mut r = Rng(0x2026_1231);
            for k in 0..4000 {
                let (n, t) = src[k % 4];
                let mut d = t.as_bytes().to_vec();
                for _ in 0..1 + r.n(6) {
                    let a = r.n(d.len());
                    match r.n(6) {
                        0 => d.truncate(a),
                        1 => d[a] = r.n(256) as u8,
                        2 => {
                            let b = (a + r.n(200)).min(d.len());
                            d.drain(a..b);
                        }
                        3 => {
                            // Un morceau recopié ailleurs : noms en double, fils qui reviennent en arrière...
                            let b = (a + r.n(400)).min(d.len());
                            let c = d[a..b].to_vec();
                            let at = r.n(d.len());
                            d.splice(at..at, c);
                        }
                        4 => {
                            // Un numéro d'élément en remplace un autre
                            let at: Vec<usize> = (0..d.len().saturating_sub(8)).filter(|i| d[*i..].starts_with(b"UId=\"")).collect();
                            if at.len() > 1 {
                                let (x, y) = (at[r.n(at.len())] + 5, at[r.n(at.len())] + 5);
                                d[x] = d[y];
                                d[x + 1] = d[y + 1];
                            }
                        }
                        _ => {
                            for (i, w) in [&b"END_"[..], b"wire#", b"Contact", b"\"", b"BEGIN"].iter().enumerate() {
                                if i == r.n(5) {
                                    d.splice(a..a, w.iter().copied());
                                }
                            }
                        }
                    }
                    if d.is_empty() {
                        break;
                    }
                }
                let _ = import(&[File { name: n.into(), data: d }, f("v.xml", TAGS)], &[("S1".into(), true, false)]);
            }
            let z = zip(&[("a/v.xml", TAGS.as_bytes(), false), ("m.s7dcl", &[0x4b, 0x4c, 0x4a, 0x06, 0x00], true)]);
            for k in 0..4000 {
                let mut d = z.clone();
                for _ in 0..1 + r.n(5) {
                    let a = if k % 2 == 0 { r.n(d.len()) } else { d.len() - 1 - r.n(160) };
                    d[a] = r.n(256) as u8;
                }
                let _ = import(&[File { name: if k % 3 == 0 { "t.xlsx".into() } else { "a.zip".into() }, data: d }], &[]);
            }
        })
        .unwrap()
        .join()
        .unwrap();
}

#[test]
fn les_reseaux_tres_longs_restent_bornes() {
    std::thread::Builder::new()
        .stack_size(PILE)
        .spawn(|| {
            // 300 contacts en série : découpés par des variables temporaires, sans dépasser 16 éléments par réseau
            let s: String = (0..300).map(|k| format!("Contact( \"B{}\" ) ", k)).collect();
            let r = un(&format!("RUNG wire#powerrail {} Coil( \"Q\" ) END_RUNG", s));
            assert!(r.contains("À refaire") || r.matches("TMP_").count() > 10, "{}", &r[..400]);
            // 700 contacts, ou un réseau qui revient sur lui-même : refusé, sans épuiser la pile
            let s: String = (0..700).map(|k| format!("Contact( \"B{}\" ) ", k)).collect();
            assert!(un(&format!("RUNG wire#powerrail {} Coil( \"Q\" ) END_RUNG", s)).contains("Non repris"));
            assert!(un("RUNG wire#w1 Contact( \"A\" ) wire#w2 Coil( \"Q\" ) END_RUNG RUNG wire#w2 Contact( \"B\" ) END_RUNG wire#w1").contains("Non repris"));
            // Des parallèles qui se doublent à chaque étage : la taille explose, le réseau est refusé
            let mut t = String::from("RUNG wire#powerrail Contact( \"A\" ) END_RUNG wire#n0 ");
            for k in 0..60 {
                t += &format!("RUNG wire#n{k} Contact( \"X\" ) END_RUNG wire#n{} RUNG wire#n{k} Contact( \"Y\" ) Not() END_RUNG wire#n{} ", k + 1, k + 1);
            }
            assert!(un(&format!("{} RUNG wire#n60 Coil( \"Q\" ) END_RUNG", t)).contains("Non repris"));
        })
        .unwrap()
        .join()
        .unwrap();
}
