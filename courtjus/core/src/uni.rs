//! Le schéma unifilaire, dessiné à partir de la description, comme l'exemple du RGIE (Livre 1, figure 3.1) :
//! alimentation (tension, nature du courant, compteur, terre), différentiels, protection et canalisation de
//! chaque circuit, puis ses éléments dans l'ordre de leurs numéros, chacun avec ce qui le commande.
//! Le cœur rend une liste de traits, de textes et de symboles à poser ; le site ne fait que les afficher.
//!
//! Une ligne par élément :
//!   taille L H                      dimensions du dessin
//!   bande Y H                       une rangée de circuits (une page à l'impression)
//!   ligne X1 Y1 X2 Y2               un trait
//!   noeud X Y                       un point de raccordement
//!   disque X Y R                    un rond blanc (cache le trait sous une boîte)
//!   symbole NOM X Y MARQUE          un symbole du catalogue, centré ; MARQUE vaut « - » s'il n'y en a pas
//!   texte X Y TAILLE GRAS ANCRE CONTENU     ANCRE : d (début), m (milieu), f (fin)

use crate::doc::{Doc, Point, Pose};
use crate::sym::Role;

/// Circuits par rangée : au-delà, une nouvelle rangée commence.
pub const PAR_BANDE: usize = 7;
const CW: i32 = 168; // largeur d'une colonne de circuit
const X0: i32 = 84; // première colonne
const TETE0: i32 = 136; // hauteur de l'alimentation, en haut de la première rangée
const TETE: i32 = 30;
const NIV: i32 = 66; // d'une barre à la suivante
const RH: i32 = 50; // hauteur d'une ligne d'élément

struct Barre {
    diff: usize,
    niveau: u8,
    col: usize,
    prises: Vec<usize>,
}

struct Dessin(Vec<String>);

impl Dessin {
    fn ligne(&mut self, x1: i32, y1: i32, x2: i32, y2: i32) {
        self.0.push(format!("ligne {} {} {} {}", x1, y1, x2, y2));
    }
    fn noeud(&mut self, x: i32, y: i32) {
        self.0.push(format!("noeud {} {}", x, y));
    }
    fn sym(&mut self, nom: &str, x: i32, y: i32, marque: &str) {
        self.0.push(format!("symbole {} {} {} {}", nom, x, y, if marque.is_empty() { "-" } else { marque }));
    }
    fn txt(&mut self, x: i32, y: i32, taille: i32, gras: bool, ancre: char, s: &str) {
        if !s.is_empty() {
            self.0.push(format!("texte {} {} {} {} {} {}", x, y, taille, gras as u8, ancre, s));
        }
    }
    /// La canalisation : le symbole de son mode de pose, puis ses conducteurs (un trait par conducteur
    /// jusqu'à trois, sinon un trait et le nombre), comme dans la partie C du tableau 2.23.
    fn canalisation(&mut self, x: i32, y: i32, cond: u8, pose: Pose) {
        if let Some(s) = pose.symbole() {
            self.sym(s, x, y, "");
        }
        let yc = y + 26;
        if cond <= 3 {
            for i in 0..cond as i32 {
                let dy = (2 * i - (cond as i32 - 1)) * 3;
                self.ligne(x - 5, yc + 3 + dy, x + 5, yc - 3 + dy);
            }
        } else {
            self.ligne(x - 5, yc + 3, x + 5, yc - 3);
            self.txt(x - 8, yc + 4, 10, false, 'f', &cond.to_string());
        }
    }
}

pub fn dessin(d: &Doc) -> String {
    let mut o = Dessin(Vec::new());
    // Les colonnes, de gauche à droite : chaque différentiel placé sur l'alimentation, ses circuits, puis les
    // différentiels placés derrière lui avec les leurs. Un différentiel sans circuit garde une colonne vide.
    let mut cols: Vec<Option<usize>> = Vec::new();
    let mut niv_col: Vec<u8> = Vec::new();
    let mut barres: Vec<Barre> = Vec::new();
    let mut tetes: Vec<usize> = Vec::new();
    for (t, dt) in d.diffs.iter().enumerate().filter(|(_, x)| x.amont == 0) {
        let debut = cols.len();
        let mut prises = Vec::new();
        for (i, _) in d.circuits.iter().enumerate().filter(|(_, c)| c.diff == dt.id) {
            prises.push(cols.len());
            cols.push(Some(i));
            niv_col.push(1);
        }
        for (e, de) in d.diffs.iter().enumerate().filter(|(_, x)| x.amont == dt.id) {
            let d2 = cols.len();
            let mut p2 = Vec::new();
            for (i, _) in d.circuits.iter().enumerate().filter(|(_, c)| c.diff == de.id) {
                p2.push(cols.len());
                cols.push(Some(i));
                niv_col.push(2);
            }
            if p2.is_empty() {
                cols.push(None);
                niv_col.push(2);
            }
            prises.push(d2);
            barres.push(Barre { diff: e, niveau: 2, col: d2, prises: p2 });
        }
        if cols.len() == debut {
            cols.push(None);
            niv_col.push(1);
        }
        tetes.push(debut);
        barres.push(Barre { diff: t, niveau: 1, col: debut, prises });
    }
    let plusieurs = tetes.len() > 1;
    let etage2 = barres.iter().any(|b| b.niveau == 2);
    let n = cols.len();
    let nb = n.div_ceil(PAR_BANDE).max(1);
    let large = X0 + (n.min(PAR_BANDE) as i32) * CW + 20;
    let large = if nb > 1 { X0 + PAR_BANDE as i32 * CW + 20 } else { large.max(460) };
    let mut y = 0;
    for b in 0..nb {
        let deb = b * PAR_BANDE;
        let fin = (deb + PAR_BANDE).min(n);
        let x = |j: usize| X0 + (j - deb) as i32 * CW;
        let yb = y + if b == 0 { TETE0 } else { TETE };
        let y1 = yb + NIV;
        let y2 = y1 + if etage2 { NIV } else { 0 };
        let ydisj = y2 + 36;
        if b == 0 {
            // L'alimentation : nature du courant, tension, compteur, canalisation, terre
            o.sym(d.nature.symbole(), X0 + 34, y + 16, "");
            o.txt(X0 + 54, y + 20, 12, true, 'd', &d.tension);
            if d.compteur {
                o.ligne(X0, y + 12, X0, y + 34);
                o.sym("compteur", X0, y + 44, "");
                o.ligne(X0, y + 54, X0, yb);
            } else {
                o.ligne(X0, y + 12, X0, yb);
            }
            if let Some(a) = &d.alim {
                o.canalisation(X0, y + 70, a.cond, a.pose);
                o.txt(X0 + 14, y + 80, 10, false, 'd', &a.cable);
            }
            if d.terre {
                o.noeud(X0, y + 112);
                o.ligne(X0, y + 112, X0 + 34, y + 112);
                o.sym("sect_terre", X0 + 48, y + 112, "");
                o.ligne(X0 + 62, y + 112, X0 + 84, y + 112);
                o.sym("terre", X0 + 84, y + 122, "");
            }
        }
        // Une barre dans cette rangée : de sa première à sa dernière prise, ou d'un bord à l'autre si elle
        // vient de la rangée d'avant ou continue dans la suivante (on l'écrit alors à côté).
        let barre = |o: &mut Dessin, yy: i32, prises: &[usize], nom: &str| {
            let ici: Vec<usize> = prises.iter().copied().filter(|&p| p >= deb && p < fin).collect();
            let avant = prises.iter().any(|&p| p < deb);
            let apres = prises.iter().any(|&p| p >= fin);
            if ici.is_empty() && !(avant && apres) {
                return;
            }
            let xs = if avant { X0 - 50 } else { x(ici[0]) };
            let xe = if apres { x(fin - 1) + CW - 46 } else { x(*ici.last().unwrap_or(&deb)) };
            if xe > xs {
                o.ligne(xs, yy, xe, yy);
            }
            if avant {
                o.txt(xs, yy - 6, 9, false, 'd', &format!("suite de {}", nom));
            }
            if apres {
                o.txt(xe, yy - 6, 9, false, 'f', "suite page suivante");
            }
            if prises.len() > 1 {
                for p in ici {
                    o.noeud(x(p), yy);
                }
            }
        };
        if plusieurs {
            barre(&mut o, yb, &tetes, "l'alimentation");
        }
        for br in &barres {
            let dt = &d.diffs[br.diff];
            let (haut, bas) = if br.niveau == 1 { (yb, y1) } else { (y1, y2) };
            barre(&mut o, bas, &br.prises, &format!("DIFF {}", dt.id));
            if br.col >= deb && br.col < fin {
                let cx = x(br.col);
                let m = (haut + bas) / 2;
                o.ligne(cx, haut, cx, m - 14);
                o.sym("disj", cx, m, "");
                o.ligne(cx, m + 14, cx, bas);
                o.txt(cx + 12, m - 7, 11, true, 'd', &format!("DIFF {}", dt.id));
                o.txt(cx + 12, m + 5, 10, false, 'd', &dt.etiquette());
                o.txt(cx + 12, m + 16, 10, false, 'd', &format!("type {}", dt.typ));
            }
        }
        let mut bas_bande = ydisj + 40;
        for j in deb..fin {
            let Some(ci) = cols[j] else { continue };
            let c = &d.circuits[ci];
            let cx = x(j);
            let ybarre = if niv_col[j] == 2 { y2 } else { y1 };
            o.ligne(cx, ybarre, cx, ydisj - 14);
            o.sym(if c.fusible { "fus" } else { "disj" }, cx, ydisj, "");
            o.txt(cx + 12, ydisj - 3, 16, true, 'd', &c.lettre.to_string());
            o.txt(cx + 30, ydisj - 3, 11, false, 'd', &c.protection());
            let trait_ici = o.0.len(); // le trait du circuit se dessine ici, sous la canalisation et les boîtes
            o.canalisation(cx, ydisj + 34, c.cond, c.pose);
            o.txt(cx + 14, ydisj + 30, 10, false, 'd', &c.cable);
            o.txt(cx + 14, ydisj + 42, 10, false, 'd', &c.nom);
            if c.ancien {
                o.txt(cx + 14, ydisj + 54, 10, true, 'd', "partie ancienne");
            }
            // Les éléments du circuit, dans l'ordre de leurs numéros. Des points de même numéro, de même
            // symbole et de même mention ne font qu'une ligne, avec leur nombre (« x4 »).
            let du: Vec<&Point> = d.points.iter().filter(|p| p.circuit == c.lettre).collect();
            let max = du.iter().filter(|p| p.sym.role == Role::Num).map(|p| p.n).max().unwrap_or(0);
            let mut yy = ydisj + 96;
            let mut bas = ydisj + 14;
            let boites = |o: &mut Dessin, yy: &mut i32, bas: &mut i32, avant: u16| {
                for p in du.iter().filter(|p| p.sym.role == Role::Boite && p.n == avant) {
                    o.0.push(format!("disque {} {} 9", cx, *yy - 18));
                    o.sym(p.sym.id, cx, *yy - 18, &p.marque);
                    o.txt(cx + 14, *yy - 14, 9, false, 'd', &p.texte);
                    *bas = *yy - 9;
                    *yy += 26;
                }
            };
            for k in 1..=max {
                boites(&mut o, &mut yy, &mut bas, k);
                let mut vus: Vec<(&'static str, &str)> = Vec::new();
                for p in du.iter().filter(|p| p.sym.role == Role::Num && p.n == k) {
                    if vus.contains(&(p.sym.id, p.marque.as_str())) {
                        continue;
                    }
                    let premier = vus.is_empty();
                    vus.push((p.sym.id, p.marque.as_str()));
                    let pareils: Vec<&&Point> = du.iter().filter(|q| q.sym.role == Role::Num && q.n == k && q.sym.id == p.sym.id && q.marque == p.marque).collect();
                    let ex = cx + 26;
                    let (sx, sy) = (ex - p.sym.gx.round() as i32, yy - p.sym.gy.round() as i32);
                    o.ligne(cx, yy, ex, yy);
                    o.sym(p.sym.id, sx, sy, &p.marque);
                    if premier {
                        o.txt(cx - 6, yy + 4, 12, true, 'f', &k.to_string());
                    }
                    if pareils.len() > 1 {
                        o.txt(sx + 3, yy - 12, 10, true, 'd', &format!("x{}", pareils.len()));
                    }
                    let t = pareils.iter().map(|q| q.texte.as_str()).find(|t| !t.is_empty()).unwrap_or("");
                    o.txt(cx + 12, yy + 27, 9, false, 'd', t);
                    bas = yy;
                    let mut lignes = 0;
                    if premier {
                        // Ce qui commande cet élément, à sa suite sur la même ligne (trois par ligne)
                        let cmds: Vec<&&Point> = du.iter().filter(|q| q.sym.role == Role::Cmd && (q.n == k || q.n2 == k)).collect();
                        let x0 = sx + 26;
                        for (i, q) in cmds.iter().enumerate() {
                            let (col, lig) = ((i % 3) as i32, (i / 3) as i32);
                            let (qx, qy) = (x0 + col * 26, sy + lig * 28);
                            if col > 0 || lig == 0 {
                                o.ligne(qx - 15, qy, qx - 11, qy);
                            } else {
                                o.ligne(x0 - 15, qy - 28, x0 - 15, qy);
                                o.ligne(x0 - 15, qy, qx - 11, qy);
                            }
                            o.sym(q.sym.id, qx, qy, &q.marque);
                            lignes = lig;
                        }
                    }
                    yy += RH + lignes * 28;
                }
            }
            boites(&mut o, &mut yy, &mut bas, 0);
            // Les commandes qui ne commandent encore rien : en fin de circuit, avec un « ? »
            for q in du.iter().filter(|q| q.sym.role == Role::Cmd && q.n == 0) {
                o.ligne(cx, yy, cx + 26, yy);
                o.sym(q.sym.id, cx + 26 - q.sym.gx.round() as i32, yy, &q.marque);
                o.txt(cx - 6, yy + 4, 12, true, 'f', "?");
                o.txt(cx + 12, yy + 27, 9, false, 'd', &q.texte);
                bas = yy;
                yy += RH;
            }
            o.0.insert(trait_ici, format!("ligne {} {} {} {}", cx, ydisj + 14, cx, bas.max(ydisj + 70)));
            bas_bande = bas_bande.max(yy - 6);
        }
        if n == 1 && cols[0].is_none() && d.circuits.is_empty() {
            o.txt(X0 + 16, ydisj, 12, false, 'd', "Aucun circuit pour l'instant.");
        }
        let h = bas_bande - y + 10;
        o.0.push(format!("bande {} {}", y, h));
        y += h;
    }
    format!("taille {} {}\n{}\n", large, y, o.0.join("\n"))
}
