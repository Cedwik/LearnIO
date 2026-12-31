//! Lecture d'une archive .zip (un dossier d'export envoyé d'un coup) et d'un classeur .xlsx (table de variables).
//!
//! Décompression « deflate » écrite ici, sans bibliothèque. La taille décompressée est bornée : une archive piégée
//! (quelques octets qui en donnent des milliards) s'arrête à la limite.

struct Bits<'a> {
    d: &'a [u8],
    at: usize,
    bit: u32,
    n: u32,
}
impl Bits<'_> {
    fn need(&mut self, k: u32) -> Result<(), String> {
        while self.n < k {
            let b = *self.d.get(self.at).ok_or("archive incomplète")?;
            self.at += 1;
            self.bit |= (b as u32) << self.n;
            self.n += 8;
        }
        Ok(())
    }
    fn take(&mut self, k: u32) -> Result<u32, String> {
        if k == 0 {
            return Ok(0);
        }
        self.need(k)?;
        let v = self.bit & ((1u32 << k) - 1);
        self.bit >>= k;
        self.n -= k;
        Ok(v)
    }
}
/// Table de Huffman : nombre de codes par longueur, et symboles rangés.
struct Huff {
    count: [u16; 16],
    sym: Vec<u16>,
}
impl Huff {
    fn new(len: &[u8]) -> Huff {
        let mut count = [0u16; 16];
        for l in len {
            count[*l as usize & 15] += 1;
        }
        count[0] = 0;
        let mut off = [0usize; 16];
        for i in 1..16 {
            off[i] = off[i - 1] + count[i - 1] as usize;
        }
        let mut sym = vec![0u16; len.len()];
        for (s, l) in len.iter().enumerate() {
            if *l > 0 {
                sym[off[*l as usize & 15]] = s as u16;
                off[*l as usize & 15] += 1;
            }
        }
        Huff { count, sym }
    }
    fn read(&self, b: &mut Bits) -> Result<u16, String> {
        let (mut code, mut first, mut idx) = (0i32, 0i32, 0i32);
        for l in 1..16 {
            code |= b.take(1)? as i32;
            let c = self.count[l] as i32;
            if code - c < first {
                return self.sym.get((idx + code - first) as usize).copied().ok_or("archive abîmée".into());
            }
            idx += c;
            first = (first + c) << 1;
            code <<= 1;
        }
        Err("archive abîmée".into())
    }
}
const LBASE: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

pub fn inflate(d: &[u8], max: usize) -> Result<Vec<u8>, String> {
    let mut b = Bits { d, at: 0, bit: 0, n: 0 };
    let mut out: Vec<u8> = Vec::new();
    let big = || Err("fichier trop gros une fois décompressé".to_string());
    loop {
        let last = b.take(1)?;
        match b.take(2)? {
            0 => {
                b.bit = 0;
                b.n = 0;
                let h = d.get(b.at..b.at + 4).ok_or("archive incomplète")?;
                let n = u16::from_le_bytes([h[0], h[1]]) as usize;
                b.at += 4;
                out.extend_from_slice(d.get(b.at..b.at + n).ok_or("archive incomplète")?);
                b.at += n;
                if out.len() > max {
                    return big();
                }
            }
            k @ (1 | 2) => {
                let (lit, dist) = if k == 1 {
                    let mut l = [8u8; 288];
                    l[144..256].fill(9);
                    l[256..280].fill(7);
                    (Huff::new(&l), Huff::new(&[5u8; 30]))
                } else {
                    let (nl, nd, nc) = (b.take(5)? as usize + 257, b.take(5)? as usize + 1, b.take(4)? as usize + 4);
                    const ORD: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
                    let mut cl = [0u8; 19];
                    for o in ORD.iter().take(nc) {
                        cl[*o] = b.take(3)? as u8;
                    }
                    let ch = Huff::new(&cl);
                    let mut l: Vec<u8> = Vec::new();
                    while l.len() < nl + nd {
                        let s = ch.read(&mut b)?;
                        let (v, n) = match s {
                            0..=15 => (s as u8, 1),
                            16 => (*l.last().ok_or("archive abîmée")?, 3 + b.take(2)?),
                            17 => (0, 3 + b.take(3)?),
                            _ => (0, 11 + b.take(7)?),
                        };
                        for _ in 0..n {
                            l.push(v);
                        }
                    }
                    l.truncate(nl + nd);
                    (Huff::new(&l[..nl]), Huff::new(&l[nl..]))
                };
                loop {
                    let s = lit.read(&mut b)? as usize;
                    if s == 256 {
                        break;
                    }
                    if s < 256 {
                        out.push(s as u8);
                    } else {
                        let k = s - 257;
                        let n = *LBASE.get(k).ok_or("archive abîmée")? as usize + b.take(LEXT[k] as u32)? as usize;
                        let k = dist.read(&mut b)? as usize;
                        let back = *DBASE.get(k).ok_or("archive abîmée")? as usize + b.take(DEXT[k] as u32)? as usize;
                        let from = out.len().checked_sub(back).ok_or("archive abîmée")?;
                        for j in 0..n {
                            out.push(out[from + j]);
                        }
                    }
                    if out.len() > max {
                        return big();
                    }
                }
            }
            _ => return Err("archive abîmée".into()),
        }
        if last == 1 {
            return Ok(out);
        }
    }
}

/// Fichiers d'une archive : (nom, contenu). `want` choisit ceux à décompresser ; `max` borne le total.
pub fn files(d: &[u8], want: &dyn Fn(&str) -> bool, max: usize) -> Result<Vec<(String, Vec<u8>)>, String> {
    let u16_at = |a: usize| d.get(a..a + 2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize).ok_or("archive incomplète".to_string());
    let u32_at = |a: usize| d.get(a..a + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize).ok_or("archive incomplète".to_string());
    // Répertoire, à la fin de l'archive
    let tail = d.len().saturating_sub(66_000);
    let e = (tail..d.len().saturating_sub(21)).rev().find(|k| d[*k..].starts_with(b"PK\x05\x06")).ok_or("ce n'est pas une archive .zip")?;
    let (n, mut at) = (u16_at(e + 10)?, u32_at(e + 16)?);
    let mut out = Vec::new();
    let mut left = max;
    for _ in 0..n.min(5_000) {
        if !d.get(at..).is_some_and(|x| x.starts_with(b"PK\x01\x02")) {
            return Err("archive abîmée".into());
        }
        let (method, size, nl, xl, cl, local) = (u16_at(at + 10)?, u32_at(at + 20)?, u16_at(at + 28)?, u16_at(at + 30)?, u16_at(at + 32)?, u32_at(at + 42)?);
        let raw = d.get(at + 46..at + 46 + nl).ok_or("archive incomplète")?;
        let name = String::from_utf8_lossy(raw).to_string();
        at += 46 + nl + xl + cl;
        if name.ends_with('/') || !want(&name) {
            continue;
        }
        let from = local.checked_add(30 + u16_at(local.saturating_add(26))? + u16_at(local.saturating_add(28))?).ok_or("archive abîmée")?;
        let body = from.checked_add(size).and_then(|to| d.get(from..to)).ok_or("archive incomplète")?;
        let data = match method {
            0 if body.len() <= left => body.to_vec(),
            0 => return Err("fichier trop gros une fois décompressé".into()),
            8 => inflate(body, left)?,
            _ => return Err("compression non reconnue : refaites une archive .zip ordinaire".into()),
        };
        left -= data.len().min(left);
        out.push((name, data));
        if out.len() >= super::MAX_FILES {
            break;
        }
    }
    Ok(out)
}
