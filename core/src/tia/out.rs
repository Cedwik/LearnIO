//! Programme de Learn I/O obtenu : bloc MAIN complété, texte, compte rendu.

use super::build::{clock_ms, is_inst, one, Build, Gk, Nt, Ob, Role, VARS_FULL};
use super::names::{self, key};
use super::{js, Kind, Sec};
use std::collections::{HashMap, HashSet};

fn el(k: &str, v: &str) -> String {
    format!("{{\"k\":\"{}\",\"v\":{}}}", k, js(v))
}
fn net(t: &str, c: &str, s: &[String], o: &[String]) -> String {
    format!("{{\"t\":{},\"c\":{},\"s\":[{}],\"o\":[{}]}}", js(&one(t, 80)), js(&one(c, 300)), s.join(","), o.join(","))
}
fn call(b: &str, i: &str) -> String {
    callp(b, i, &[])
}
fn callp(b: &str, i: &str, p: &[(String, String)]) -> String {
    let p: Vec<String> = p.iter().map(|(k, v)| format!("{}:{}", js(k), js(v))).collect();
    format!("{{\"k\":\"box\",\"f\":\"CALL\",\"i\":{},\"p\":{{{}}},\"q\":\"\",\"b\":{}}}", js(i), p.join(","), js(b))
}

/// Complète le programme cyclique : appels des autres OB, mémentos système et de cadence, MAIN créé s'il n'y en a pas.
pub fn main(b: &mut Build, main: Option<usize>, roles: &[(usize, Role)]) -> usize {
    let mut pre: Vec<(String, String)> = Vec::new(); // (réseau, même chose en SCL)
    let mut post: Vec<(String, String)> = Vec::new();
    let had = main.is_some();
    let m = main.unwrap_or_else(|| {
        b.names.insert("MAIN".into());
        b.blocks.push(Ob {
            name: "MAIN".into(),
            orig: "Main".into(),
            kind: Kind::Ob,
            stub: false,
            lang: "LAD",
            title: "Programme principal".into(),
            loc: HashMap::new(),
            order: Vec::new(),
            consts: HashMap::new(),
            tmps: 0,
            tmp_pre: "TMP_".into(),
            nets: Vec::new(),
            body: String::new(),
            total: 0,
            bad: Vec::new(),
            scl: Vec::new(),
            called: true,
            multi: false,
        });
        b.blocks.len() - 1
    });
    // Mémentos système de TIA (AlwaysTRUE, FirstScan) et de cadence (Clock_1Hz...) : l'automate simulé ne les a pas, un réseau les fait
    let mut memo: Vec<(String, String)> = Vec::new();
    let mut once = b.first || roles.iter().any(|r| r.1 == Role::Start);
    let sys: Vec<(String, String)> = b.order.iter().filter_map(|k| b.globs.get(k)).filter(|g| g.used && g.kind == Gk::Tag && g.ty == Nt::S("BOOL")).map(|g| (g.orig.clone(), g.new.clone())).collect();
    for (o, n) in &sys {
        match key(o).as_str() {
            "ALWAYSTRUE" => memo.push((net("Toujours à 1 (mémento système de TIA)", "", &[], &[el("coil", n)]), format!("{} := TRUE;", n))),
            "FIRSTSCAN" => {
                once = true;
                memo.push((net("Vrai au premier cycle (mémento système de TIA)", "", &[el("nc", "CYCLE_FAIT")], &[el("coil", n)]), format!("{} := NOT CYCLE_FAIT;", n)));
            }
            _ => {
                let Some(ms) = clock_ms(o) else { continue };
                let t = names::take(&format!("H_{}", n), &mut b.names);
                b.extra.push((t.clone(), "TON".into(), "cadence".into()));
                let q = format!("{}.Q", t);
                let pt = names::show_dur(ms);
                let bx = format!("{{\"k\":\"box\",\"f\":\"TON\",\"i\":{},\"p\":{{\"PT\":{}}},\"q\":\"\"}}", js(&t), js(&pt));
                let title = format!("Mémento de cadence de TIA : {}", o);
                memo.push((net(&title, "", &[el("nc", &q)], &[bx]), format!("{}(IN := NOT {}, PT := {});", t, q, pt)));
                let par = format!("{{\"k\":\"par\",\"br\":[[{},{}],[{},{}]]}}", el("no", &q), el("nc", n), el("nc", &q), el("no", n));
                memo.push((net(&format!("{} (suite)", title), "", &[par], &[el("coil", n)]), format!("IF {} THEN {} := NOT {}; END_IF;", q, n, n)));
            }
        }
    }
    // L'automate les écrit : ce ne sont pas des entrées, même si la table des variables n'est pas fournie
    for (o, _) in &sys {
        if clock_ms(o).is_some() || matches!(key(o).as_str(), "ALWAYSTRUE" | "ALWAYSFALSE" | "FIRSTSCAN" | "DIAGSTATUSUPDATE") {
            if let Some(g) = b.globs.get_mut(&key(o)) {
                g.system = true;
            }
        }
    }
    if !memo.is_empty() {
        let name = names::take("MEMENTOS_TIA", &mut b.names);
        b.blocks.push(Ob { name: name.clone(), orig: name.clone(), kind: Kind::Fc, stub: false, lang: "LAD", title: "Mémentos système et de cadence, que TIA fournit".into(), loc: HashMap::new(), order: Vec::new(), consts: HashMap::new(), tmps: 0, tmp_pre: "TMP_".into(), nets: memo.into_iter().map(|p| p.0).collect(), body: String::new(), total: 0, bad: Vec::new(), scl: Vec::new(), called: true, multi: false });
        pre.push((net("Mémentos système et de cadence de TIA", "", &[], &[call(&name, "")]), format!("{}();", name)));
    }
    if b.first {
        b.extra.push(("PREMIER_CYCLE".into(), "BOOL".into(), "vrai au premier cycle".into()));
        pre.insert(0, (net("Premier cycle", "", &[el("nc", "CYCLE_FAIT")], &[el("coil", "PREMIER_CYCLE")]), "PREMIER_CYCLE := NOT CYCLE_FAIT;".into()));
    }
    for (k, r) in roles {
        let (n, o) = (b.blocks[*k].name.clone(), b.blocks[*k].orig.clone());
        match r {
            Role::Start => {
                pre.push((net(&format!("Démarrage : {}", o), "Dans TIA, cet OB est exécuté une fois à la mise en RUN.", &[el("nc", "CYCLE_FAIT")], &[call(&n, "")]), format!("IF NOT CYCLE_FAIT THEN {}(); END_IF;", n)));
                b.notes.push(format!("« {} » (OB de démarrage) est devenu un FC, appelé au premier cycle.", o));
            }
            Role::Main => {
                post.push((net(&format!("Suite du programme : {}", o), "", &[], &[call(&n, "")]), format!("{}();", n)));
                b.notes.push(format!("« {} » (deuxième OB cyclique) est devenu un FC, appelé à la fin de MAIN.", o));
            }
            Role::Cyclic => {
                post.push((net(&format!("Alarme cyclique : {}", o), "Dans TIA, cet OB a sa propre période ; ici il est exécuté à chaque cycle.", &[], &[call(&n, "")]), format!("{}();", n)));
                b.notes.push(format!("« {} » (alarme cyclique) est exécuté à chaque cycle, sans sa période.", o));
            }
            Role::Other => {
                b.notes.push(format!("« {} » (OB d'événement) est devenu un FC qui n'est appelé nulle part.", o));
                continue;
            }
        }
        b.blocks[*k].called = true;
    }
    if !had {
        // Pas d'OB dans les fichiers : MAIN appelle les blocs que personne n'appelle
        let mut left = Vec::new();
        for k in 0..b.blocks.len() {
            let x = &b.blocks[k];
            if x.called || x.stub || k == m || roles.iter().any(|r| r.0 == k) {
                continue;
            }
            let (kind, name, orig) = (x.kind, x.name.clone(), x.orig.clone());
            // Ses paramètres sont reliés à des variables du même nom, pour pouvoir l'essayer tout de suite
            let par: Vec<(String, String, String)> = x.order.iter().map(|o| &x.loc[o]).filter(|l| matches!(l.sec, Sec::In | Sec::Out | Sec::InOut)).filter_map(|l| b.ty_name(&l.ty).map(|t| (l.new.clone(), t, l.cmt.clone()))).collect();
            if par.len() > 60 {
                left.push(orig);
                continue;
            }
            let mut insts: Vec<String> = if kind == Kind::Fb { b.order.iter().filter_map(|o| b.globs.get(o)).filter(|g| g.kind == Gk::Db && g.ty == Nt::Fb(k)).map(|g| g.new.clone()).collect() } else { vec![String::new()] };
            if insts.is_empty() {
                let i = names::take(&format!("{}_DB", name), &mut b.names);
                b.extra.push((i.clone(), name.clone(), String::new()));
                insts.push(i);
            }
            for i in insts {
                let mut p = Vec::new();
                for (n, t, c) in &par {
                    let v = names::take(n, &mut b.names);
                    b.extra.push((v.clone(), t.clone(), if c.is_empty() { orig.clone() } else { c.clone() }));
                    p.push((n.clone(), v));
                }
                post.push((net(&format!("Appel de {}", orig), "", &[], &[callp(&name, &i, &p)]), String::new()));
            }
        }
        b.notes.push("Aucun OB cyclique dans ces fichiers : un bloc MAIN a été créé, il appelle vos blocs (leurs paramètres sont reliés à des variables du même nom).".into());
        if !left.is_empty() {
            b.notes.push(format!("Pas appelés par MAIN (trop de paramètres) : {}.", left.join(", ")));
        }
    }
    if once {
        b.extra.push(("CYCLE_FAIT".into(), "BOOL".into(), "mis à 1 à la fin du premier cycle".into()));
        post.push((net("Fin du premier cycle", "", &[], &[el("set", "CYCLE_FAIT")]), "CYCLE_FAIT := TRUE;".into()));
    }
    let x = &mut b.blocks[m];
    if x.lang == "SCL" {
        let f = |v: &[(String, String)]| v.iter().map(|p| format!("{}\n", p.1)).collect::<String>();
        x.body = format!("{}{}{}", f(&pre), x.body, f(&post));
    } else {
        for y in x.bad.iter_mut() {
            y.1 += pre.len();
        }
        for y in x.scl.iter_mut() {
            y.0 += pre.len();
        }
        let old = std::mem::take(&mut x.nets);
        x.nets = pre.into_iter().map(|p| p.0).chain(old).chain(post.into_iter().map(|p| p.0)).collect();
    }
    m
}

fn decl(n: &str, at: &str, t: &str, v: &str, c: &str) -> String {
    let at = if at.is_empty() { String::new() } else { format!(" AT {}", at) };
    let v = if v.is_empty() { String::new() } else { format!(" := {}", v) };
    let c = if c.is_empty() { String::new() } else { format!(" // {}", c) };
    format!("  {}{} : {}{};{}\n", n, at, t, v, c)
}

/// Nombre de variables que prend un type.
fn size(b: &Build, t: &Nt, d: usize) -> usize {
    match t {
        Nt::St(s) if d < 12 => b.sts[*s].f.iter().map(|f| size(b, &f.ty, d + 1)).sum(),
        Nt::Fb(k) if d < 12 => b.blocks[*k].loc.values().filter(|l| !matches!(l.sec, Sec::Temp | Sec::InOut)).map(|l| size(b, &l.ty, d + 1)).sum(),
        Nt::Lost(_) => 0,
        _ => 1,
    }
}
fn reach(b: &Build, t: &Nt, out: &mut HashSet<usize>) {
    if let Nt::St(s) = t {
        if out.insert(*s) {
            for f in &b.sts[*s].f {
                reach(b, &f.ty, out);
            }
        }
    }
}

pub fn write(mut b: Build, main: usize, files: Vec<(String, Result<usize, String>)>) -> String {
    // Un MOVE de structure entière touche tous ses champs : ils comptent comme utilisés si aucun ne l'est
    let total: usize = b.globs.values().filter(|g| g.used || (g.kind == Gk::Db && !g.missing)).map(|g| size(&b, &g.ty, 0)).sum();
    if total > VARS_FULL {
        let mut cut = 0;
        for g in b.globs.values() {
            if g.kind != Gk::Db {
                continue;
            }
            if let Nt::St(s) = g.ty {
                if b.sts[s].name.is_empty() && b.sts[s].f.iter().any(|f| f.used) {
                    let x = &mut b.sts[s].f;
                    let n = x.len();
                    x.retain(|f| f.used);
                    cut += n - x.len();
                }
            }
        }
        let gone: Vec<String> = b.globs.iter().filter(|(_, g)| g.kind == Gk::Db && !g.used).map(|(k, _)| k.clone()).collect();
        for k in &gone {
            b.globs.remove(k);
        }
        if cut + gone.len() > 0 {
            b.notes.push(format!("Programme volumineux : {} champs et {} blocs de données que ces blocs n'utilisent pas ne sont pas repris.", cut, gone.len()));
        }
    }
    let order: Vec<String> = b.order.iter().filter(|k| b.globs.contains_key(*k)).cloned().collect();

    // ---- Types ----
    let mut need: HashSet<usize> = b.tyidx.values().copied().collect();
    for g in b.globs.values().filter(|g| g.used || (g.kind == Gk::Db && !g.missing)) {
        reach(&b, &g.ty, &mut need);
    }
    for s in need.clone() {
        for f in &b.sts[s].f {
            reach(&b, &f.ty, &mut need);
        }
    }
    for l in b.blocks.iter().flat_map(|x| x.loc.values()) {
        reach(&b, &l.ty, &mut need);
    }
    let mut empty = Vec::new();
    let fields = |b: &Build, s: usize| -> String { b.sts[s].f.iter().filter_map(|f| b.ty_name(&f.ty).map(|t| decl(&f.new, "", &t, &f.init, &f.cmt))).collect() };
    let mut head = String::new();
    for s in 0..b.sts.len() {
        if !need.contains(&s) || b.sts[s].name.is_empty() {
            continue;
        }
        let f = fields(&b, s);
        if f.is_empty() {
            empty.push(b.sts[s].name.clone());
            continue;
        }
        head.push_str(&format!("TYPE {}\nSTRUCT\n{}END_STRUCT;\nEND_TYPE\n\n", b.sts[s].name, f));
    }
    // ---- Blocs de données ----
    for k in &order {
        let g = &b.globs[k];
        if g.kind != Gk::Db || (g.missing && !g.used) {
            continue;
        }
        match &g.ty {
            Nt::St(s) if b.sts[*s].name.is_empty() => {
                let f = fields(&b, *s);
                if f.is_empty() {
                    empty.push(g.orig.clone());
                } else {
                    head.push_str(&format!("DATA_BLOCK {}\nVAR\n{}END_VAR\nBEGIN\nEND_DATA_BLOCK\n\n", g.new, f));
                }
            }
            t => {
                if let Some(t) = b.ty_name(t) {
                    head.push_str(&format!("DATA_BLOCK {} {}\nBEGIN\nEND_DATA_BLOCK\n\n", g.new, t));
                }
            }
        }
    }
    // ---- Table des variables ----
    let mut vars = String::new();
    let mut io: Vec<String> = Vec::new();
    let mut spans: Vec<(u32, u32, String)> = Vec::new();
    let mut shared: Vec<String> = Vec::new();
    let mut idle = 0;
    for k in &order {
        let g = &b.globs[k];
        if g.kind != Gk::Tag {
            continue;
        }
        if !g.used {
            idle += !g.missing as usize;
            continue;
        }
        let Some(t) = b.ty_name(&g.ty) else { continue };
        let sp = names::span(&g.addr);
        let mut at = String::new();
        let mut c = g.cmt.clone();
        if g.missing && !g.system && sp.is_none() && g.read != g.written && matches!(t.as_str(), "BOOL" | "INT" | "DINT") {
            // Variable absente des fichiers : seulement lue, c'est sans doute une entrée ; seulement écrite, une sortie
            io.push(format!("{{\"n\":{},\"o\":{},\"t\":{},\"a\":\"\",\"in\":{},\"c\":\"\",\"lie\":false,\"dev\":true}}", js(&g.new), js(&g.orig), js(&t), !g.written));
        }
        if let (Some((z, bits, from)), false) = (sp, is_inst(&g.ty)) {
            if z == 'M' {
                // Deux variables de TIA peuvent partager leurs octets ; ici chacune a sa mémoire
                let w = if t == "DINT" || t == "TIME" { 32 } else if t == "INT" { 16 } else { 1 };
                let hit = spans.iter().find(|s| from < s.1 && s.0 < from + bits.max(w)).map(|s| s.2.clone());
                if let Some(o) = &hit {
                    shared.push(format!("{} et {}", o, g.orig));
                }
                spans.push((from, from + bits, g.orig.clone()));
                if hit.is_none() && w == bits && from / 8 < 8190 {
                    at = if w == 1 { format!("%M{}.{}", from / 8, from % 8) } else { format!("%MW{}", from / 8) };
                }
            } else {
                io.push(format!("{{\"n\":{},\"o\":{},\"t\":{},\"a\":{},\"in\":{},\"c\":{},\"lie\":{},\"ecr\":{}}}", js(&g.new), js(&g.orig), js(&t), js(&g.addr), z == 'I', js(&g.cmt), g.linked, g.written));
                if g.linked {
                    continue;
                }
                c = one(&format!("{} {}", g.addr, c), 80);
            }
        }
        vars.push_str(&decl(&g.new, &at, &t, "", &c));
    }
    for (n, t, c) in &b.extra {
        vars.push_str(&decl(n, "", t, "", c));
    }
    if !vars.is_empty() {
        vars = format!("VAR\n{}END_VAR\n\n", vars);
    }
    if idle > 0 {
        b.notes.push(format!("{} variables des tables ne servent dans aucun bloc ouvert : elles ne sont pas reprises.", idle));
    }
    if !shared.is_empty() {
        b.notes.push(format!("Partagent les mêmes octets dans TIA, mais sont séparées ici : {}{}.", shared.iter().take(6).cloned().collect::<Vec<_>>().join(" ; "), if shared.len() > 6 { "…" } else { "" }));
    }
    if !empty.is_empty() {
        b.notes.push(format!("Sans aucune donnée reprise : {}.", empty.join(", ")));
    }
    if b.globs.values().any(|g| g.missing && g.used) {
        let m: Vec<String> = order.iter().map(|k| &b.globs[k]).filter(|g| g.missing && g.used && !g.system && names::span(&g.addr).is_none()).map(|g| g.orig.clone()).collect();
        if !m.is_empty() {
            b.notes.push(format!("Absents des fichiers, types devinés d'après leur usage : {}{}.", m.iter().take(12).cloned().collect::<Vec<_>>().join(", "), if m.len() > 12 { format!(" et {} autres", m.len() - 12) } else { String::new() }));
        }
    }
    for (x, pin) in b.skipped.iter().take(20) {
        b.notes.push(format!("Appel de « {} » : le paramètre {} est d'un type qui n'est pas encore repris, il est laissé de côté.", x, pin));
    }

    // ---- Blocs ----
    let last = main;
    let idx: Vec<usize> = (0..b.blocks.len()).filter(|k| *k != last && (!b.blocks[*k].stub || b.blocks[*k].called)).chain([last]).collect();
    let sections = |b: &Build, x: &Ob| -> String {
        let mut o = String::new();
        for (s, kw) in [(Sec::In, "VAR_INPUT"), (Sec::Out, "VAR_OUTPUT"), (Sec::InOut, "VAR_IN_OUT"), (Sec::Stat, "VAR"), (Sec::Temp, "VAR_TEMP")] {
            let mut l: String = x.order.iter().map(|k| &x.loc[k]).filter(|l| l.sec == s).filter_map(|l| b.ty_name(&l.ty).map(|t| decl(&l.new, "", &t, &l.init, &l.cmt))).collect();
            if s == Sec::Temp {
                for k in 1..=x.tmps {
                    l.push_str(&decl(&format!("{}{}", x.tmp_pre, k), "", "BOOL", "", "intermédiaire"));
                }
            }
            if !l.is_empty() {
                o.push_str(&format!("{}\n{}END_VAR\n", kw, l));
            }
        }
        o
    };
    let kw = |x: &Ob| match x.kind {
        Kind::Fc => ("FUNCTION", " : Void"),
        Kind::Fb => ("FUNCTION_BLOCK", ""),
        Kind::Ob => ("ORGANIZATION_BLOCK", ""),
    };
    // Chaque bloc SCL est vérifié seul par le compilateur : ce qu'il refuse est gardé en commentaire, avec la raison
    let shells: Vec<String> = idx.iter().map(|k| { let x = &b.blocks[*k]; let (w, v) = kw(x); format!("{} {}{}\n{}BEGIN\n", w, x.name, v, sections(&b, x)) }).collect();
    let ends: Vec<String> = idx.iter().map(|k| format!("END_{}\n\n", kw(&b.blocks[*k]).0)).collect();
    for (i, k) in idx.iter().enumerate() {
        if b.blocks[*k].lang != "SCL" || b.blocks[*k].body.trim().is_empty() {
            continue;
        }
        let mut t = format!("{}{}", head, vars);
        for j in 0..idx.len() {
            t.push_str(&shells[j]);
            if i == j {
                t.push_str(&b.blocks[*k].body);
                t.push('\n');
            }
            t.push_str(&ends[j]);
        }
        if let Err(e) = crate::plc::compile(&t, &b.io) {
            // « Ligne 123 : raison » : le numéro est celui d'un texte que l'utilisateur ne voit pas
            let e = e.split_once(" : ").filter(|x| x.0.starts_with("Ligne ")).map(|x| x.1.to_string()).unwrap_or(e);
            let x = &mut b.blocks[*k];
            x.bad.push((0, 0, String::new(), e.clone()));
            x.body = format!("// Non repris : {}\n{}", one(&e, 200), super::scl::comment(&x.body));
        }
    }
    let mut text = format!("// Programme ouvert depuis TIA Portal\n\n{}{}", head, vars);
    let mut rep = Vec::new();
    for (i, k) in idx.iter().enumerate() {
        let x = &b.blocks[*k];
        let (w, v) = kw(x);
        text.push_str(&format!("{} {}{}\n", w, x.name, v));
        if x.lang != "SCL" {
            text.push_str(&format!("// @learnio {} v1\n", x.lang));
        }
        if !x.title.is_empty() && x.title != x.name {
            text.push_str(&format!("// @titre {}\n", x.title));
        }
        text.push_str(&sections(&b, x));
        text.push_str("BEGIN\n");
        if x.lang != "SCL" {
            text.push_str(&format!("// @reseaux [{}]\n", x.nets.join(",")));
        } else {
            text.push_str(x.body.trim_end());
            text.push('\n');
        }
        text.push_str(&ends[i]);
        let bad: Vec<String> = x.bad.iter().map(|(i, at, t, w)| format!("{{\"i\":{},\"at\":{},\"t\":{},\"w\":{}}}", i + 1, at, js(t), js(w))).collect();
        let scl: Vec<String> = x.scl.iter().map(|(at, s)| format!("{{\"at\":{},\"c\":{}}}", at, js(s))).collect();
        rep.push(format!("{{\"n\":{},\"o\":{},\"k\":\"{}\",\"l\":\"{}\",\"total\":{},\"nets\":{},\"stub\":{},\"bad\":[{}],\"scl\":[{}]}}", js(&x.name), js(&x.orig), match x.kind { Kind::Fc => "FC", Kind::Fb => "FB", Kind::Ob => "OB" }, x.lang, x.total, x.nets.len(), x.stub, bad.join(","), scl.join(",")));
    }
    let lost: Vec<String> = b.lost.iter().map(|(n, w)| format!("[{},{}]", js(n), js(w))).collect();
    let mut ren: Vec<String> = Vec::new();
    for k in &order {
        let g = &b.globs[k];
        if (g.used || g.kind == Gk::Db) && key(&g.orig) != g.new {
            ren.push(format!("[{},{}]", js(&g.orig), js(&g.new)));
        }
    }
    for k in &idx {
        let x = &b.blocks[*k];
        if key(&x.orig) != x.name {
            ren.push(format!("[{},{}]", js(&x.orig), js(&x.name)));
        }
        for l in x.order.iter().map(|o| &x.loc[o]).filter(|l| key(&l.orig) != l.new) {
            ren.push(format!("[{},{}]", js(&format!("{} · #{}", x.orig, l.orig)), js(&l.new)));
        }
    }
    let files: Vec<String> = files.iter().map(|(n, r)| match r {
        Ok(k) => format!("{{\"n\":{},\"ok\":{}}}", js(n), k),
        Err(e) => format!("{{\"n\":{},\"e\":{}}}", js(n), js(e)),
    }).collect();
    let notes: Vec<String> = b.notes.iter().map(|n| js(n)).collect();
    format!("{{\"text\":{},\"io\":[{}],\"names\":[{}],\"blocks\":[{}],\"lost\":[{}],\"notes\":[{}],\"files\":[{}]}}", js(&text), io.join(","), ren.join(","), rep.join(","), lost.join(","), notes.join(","), files.join(","))
}
