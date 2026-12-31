//! Tables de variables exportées par le bouton « Exporter » de la table, dans toutes les versions de TIA : .xlsx, .xml et .sdf.

use super::{parse_ty, xml, Project, Tag};

/// `<Tagtable name='...'><Tag type='Bool' addr='%I0.0' remark='...'>Marche</Tag>...</Tagtable>`
pub fn read_xml(src: &str, p: &mut Project) -> Result<usize, String> {
    fn go(e: &xml::El, p: &mut Project, n: &mut usize) {
        let up = e.name.to_lowercase();
        let any = |ks: &[&str]| ks.iter().map(|k| e.attr(k)).find(|v| !v.is_empty()).unwrap_or("").to_string();
        let name = match any(&["name", "Name"]) {
            s if up == "tag" || up == "constant" => if e.text.trim().is_empty() { s } else { e.text.trim().to_string() },
            s => s,
        };
        if up == "tag" && !name.is_empty() {
            p.tags.push(Tag { name, ty: parse_ty(&any(&["type", "Type"])), addr: any(&["addr", "Addr", "address"]).to_uppercase(), cmt: any(&["remark", "Remark", "comment"]) });
            *n += 1;
        } else if up == "constant" && !name.is_empty() {
            p.consts.push((name, any(&["value", "Value"])));
            *n += 1;
        } else {
            for k in &e.kids {
                go(k, p, n);
            }
        }
    }
    let doc = xml::parse(src)?;
    let mut n = 0;
    for k in &doc.kids {
        go(k, p, &mut n);
    }
    if n == 0 {
        return Err("table de variables vide".into());
    }
    Ok(n)
}

/// Une ligne de table : le nom d'abord ; l'adresse et le type se reconnaissent à leur forme.
fn row(f: &[String], p: &mut Project) -> bool {
    let Some(a) = f.iter().position(|x| x.len() > 2 && x.starts_with('%') && x[1..].starts_with(['I', 'Q', 'M', 'E', 'A', 'i', 'q', 'm'])) else { return false };
    if a == 0 || f[0].is_empty() {
        return false;
    }
    let known = |s: &String| matches!(s.to_uppercase().as_str(), "BOOL" | "BYTE" | "WORD" | "DWORD" | "INT" | "UINT" | "SINT" | "USINT" | "DINT" | "UDINT" | "REAL" | "TIME" | "CHAR" | "TIMER" | "COUNTER");
    let Some(ty) = f.iter().skip(1).find(|s| known(s)) else { return false };
    let cmt = f.iter().skip(a + 1).find(|s| !s.is_empty() && !known(s) && !s.eq_ignore_ascii_case("true") && !s.eq_ignore_ascii_case("false")).cloned().unwrap_or_default();
    p.tags.push(Tag { name: f[0].clone(), ty: parse_ty(ty), addr: f[a].clone(), cmt });
    true
}

/// .sdf : une variable par ligne, champs entre guillemets séparés par des virgules.
pub fn read_sdf(src: &str, p: &mut Project) -> Result<usize, String> {
    let n = src.lines().take(20_000).filter(|l| row(&l.trim().trim_matches('"').split("\",\"").map(|x| x.trim().to_string()).collect::<Vec<_>>(), p)).count();
    if n == 0 {
        return Err("aucune variable reconnue dans ce fichier".into());
    }
    Ok(n)
}

/// .xlsx : le classeur que TIA propose pour une table de variables.
pub fn read_xlsx(d: &[u8], p: &mut Project) -> Result<usize, String> {
    let f = super::zip::files(d, &|n| n == "xl/sharedStrings.xml" || (n.starts_with("xl/worksheets/") && n.ends_with(".xml")), super::MAX_FILE)?;
    fn text(e: &xml::El, o: &mut String) {
        if e.name == "t" {
            o.push_str(&e.text);
        }
        e.kids.iter().for_each(|k| text(k, o));
    }
    let mut strs: Vec<String> = Vec::new();
    for (n, d) in &f {
        if n.ends_with("sharedStrings.xml") {
            for si in &xml::parse(std::str::from_utf8(d).map_err(|_| "classeur illisible")?)?.kids {
                let mut o = String::new();
                text(si, &mut o);
                strs.push(o);
            }
        }
    }
    let mut n = 0;
    for (name, d) in &f {
        if name.ends_with("sharedStrings.xml") {
            continue;
        }
        let doc = xml::parse(std::str::from_utf8(d).map_err(|_| "classeur illisible")?)?;
        let Some(data) = doc.kid("sheetData") else { continue };
        for r in data.kids.iter().take(20_000) {
            let cells: Vec<String> = r
                .kids
                .iter()
                .map(|c| {
                    let v = c.kid("v").map(|v| v.text.trim().to_string()).unwrap_or_default();
                    match c.attr("t") {
                        "s" => v.parse::<usize>().ok().and_then(|k| strs.get(k)).cloned().unwrap_or_default(),
                        "inlineStr" => {
                            let mut o = String::new();
                            text(c, &mut o);
                            o
                        }
                        _ => v,
                    }
                    .trim()
                    .to_string()
                })
                .collect();
            n += row(&cells, p) as usize;
        }
    }
    if n == 0 {
        return Err("aucune variable de l'automate dans ce classeur".into());
    }
    Ok(n)
}
