//! Le schéma unifilaire, dessiné à partir de la description : arrivée, différentiel général, protections,
//! circuits et points, avec les mêmes repères que le schéma de position. Le cœur rend une liste de traits,
//! de textes et de symboles à poser ; le site ne fait que les afficher et les imprimer.
//!
//! Une ligne par élément :
//!   taille L H            dimensions du dessin
//!   bande Y H             une rangée de circuits (une page à l'impression)
//!   ligne X1 Y1 X2 Y2     un trait
//!   noeud X Y             un point de raccordement
//!   symbole NOM X Y       un symbole centré (diff, disj, prise, lumiere, inter, appareil)
//!   texte X Y TAILLE GRAS CONTENU

use crate::doc::Doc;

/// Circuits par rangée : au-delà, une nouvelle rangée commence, reliée à la précédente.
pub const PAR_BANDE: usize = 8;
const CW: i32 = 140; // largeur d'une colonne de circuit
const X0: i32 = 70; // première colonne
const ML: i32 = 28; // trait de liaison, à gauche, entre deux rangées
const RM: i32 = X0 + (PAR_BANDE as i32 - 1) * CW + 100; // trait de liaison, à droite
const BUS1: i32 = 100; // barre sous le différentiel général
const BUS2: i32 = 160; // barre sous le différentiel 30 mA
const DISJ: i32 = 200;
const PTS: i32 = 276;
const RH: i32 = 44;

pub fn dessin(d: &Doc) -> String {
    let mut o: Vec<String> = Vec::new();
    let lig = |o: &mut Vec<String>, x1: i32, y1: i32, x2: i32, y2: i32| o.push(format!("ligne {} {} {} {}", x1, y1, x2, y2));
    let txt = |o: &mut Vec<String>, x: i32, y: i32, t: i32, gras: bool, s: &str| {
        if !s.is_empty() {
            o.push(format!("texte {} {} {} {} {}", x, y, t, gras as u8, s))
        }
    };
    // Les circuits directement sous le différentiel général d'abord, puis ceux du différentiel 30 mA.
    let mut cols: Vec<usize> = (0..d.circuits.len()).filter(|&i| !d.circuits[i].diff30).collect();
    let f2 = cols.len(); // rang de la première colonne sous le 30 mA
    cols.extend((0..d.circuits.len()).filter(|&i| d.circuits[i].diff30));
    let reperes = d.reperes();
    let n = cols.len();
    let nb = if n == 0 { 1 } else { n.div_ceil(PAR_BANDE) };
    let large = if nb > 1 { RM + 30 } else { (X0 + n as i32 * CW + 40).max(420) };
    let mut y = 0;
    let mut prec: (i32, i32) = (0, 0); // barres de la rangée précédente
    for b in 0..nb {
        let deb = b * PAR_BANDE;
        let fin = (deb + PAR_BANDE).min(n);
        let x = |j: usize| X0 + (j - deb) as i32 * CW;
        let (b1, b2) = (y + BUS1, y + BUS2);
        if b == 0 {
            txt(&mut o, X0 - 42, y + 16, 12, false, &format!("Arrivée : {}", d.arrivee));
            lig(&mut o, X0, y + 26, X0, y + 48);
            o.push(format!("symbole diff {} {}", X0, y + 62));
            txt(&mut o, X0 + 16, y + 58, 11, true, &format!("{} mA", d.general.0));
            txt(&mut o, X0 + 16, y + 71, 11, false, &format!("{} A", d.general.1));
            lig(&mut o, X0, y + 76, X0, b1);
            if n == 0 {
                txt(&mut o, X0 + 16, b1 + 30, 12, false, "Aucun circuit pour l'instant.");
            }
        } else if deb >= f2 && deb > f2 {
            // la barre du 30 mA continue : liaison à droite
            lig(&mut o, RM, prec.1, RM, b2);
            lig(&mut o, x(fin - 1), b2, RM, b2);
        } else {
            // la barre du différentiel général continue : liaison à gauche
            lig(&mut o, ML, prec.0, ML, b1);
            lig(&mut o, ML, b1, X0, b1);
        }
        // Barre du différentiel général : jusqu'au dernier circuit qu'elle alimente dans cette rangée,
        // ou jusqu'au différentiel 30 mA s'il commence ici.
        let g1_fin = fin.min(f2);
        let d30_ici = f2 < n && f2 >= deb && f2 < fin;
        if deb < f2 || d30_ici {
            let a = X0;
            let z = if d30_ici { x(f2) } else { x(g1_fin - 1) };
            if z > a {
                lig(&mut o, a, b1, z, b1);
            }
            if b + 1 < nb && fin <= f2 {
                lig(&mut o, ML, b1, X0, b1); // elle repart vers la rangée suivante
            } else if b + 1 < nb && f2 == fin {
                lig(&mut o, ML, b1, X0, b1); // le 30 mA commence au début de la rangée suivante
            }
        }
        if d30_ici {
            let xf = x(f2);
            o.push(format!("noeud {} {}", xf, b1));
            lig(&mut o, xf, b1, xf, y + 116);
            o.push(format!("symbole diff {} {}", xf, y + 130));
            txt(&mut o, xf + 16, y + 134, 11, true, "30 mA");
            lig(&mut o, xf, y + 144, xf, b2);
        }
        if fin > f2 && f2 < n {
            let a = x(f2.max(deb));
            let z = x(fin - 1);
            if z > a {
                lig(&mut o, a, b2, z, b2);
            }
            if b + 1 < nb {
                lig(&mut o, z, b2, RM, b2); // elle repart vers la rangée suivante
            }
        }
        let mut haut = 1;
        for j in deb..fin {
            let c = &d.circuits[cols[j]];
            let cx = x(j);
            let bus = if j >= f2 { b2 } else { b1 };
            o.push(format!("noeud {} {}", cx, bus));
            lig(&mut o, cx, bus, cx, y + DISJ - 14);
            o.push(format!("symbole disj {} {}", cx, y + DISJ));
            txt(&mut o, cx + 14, y + DISJ - 2, 16, true, &c.lettre.to_string());
            txt(&mut o, cx + 14, y + DISJ + 12, 11, false, &format!("{} A", c.calibre));
            txt(&mut o, cx + 10, y + DISJ + 34, 10, false, &c.cable);
            txt(&mut o, cx + 10, y + DISJ + 46, 10, false, &c.nom);
            let mut r = 0;
            for (k, p) in d.points.iter().enumerate() {
                if p.circuit != c.lettre {
                    continue;
                }
                let py = y + PTS + r * RH;
                lig(&mut o, cx, py, cx + 18, py);
                o.push(format!("symbole {} {} {}", p.genre.mot(), cx + 32, py));
                txt(&mut o, cx + 48, py - 1, 12, true, &reperes[k]);
                txt(&mut o, cx + 48, py + 11, 10, false, &p.texte);
                r += 1;
            }
            let bas = if r == 0 { y + DISJ + 54 } else { y + PTS + (r - 1) * RH };
            lig(&mut o, cx, y + DISJ + 14, cx, bas);
            haut = haut.max(r);
        }
        let h = PTS + haut * RH + 10;
        o.push(format!("bande {} {}", y, h));
        prec = (b1, b2);
        y += h;
    }
    format!("taille {} {}\n{}\n", large, y, o.join("\n"))
}
