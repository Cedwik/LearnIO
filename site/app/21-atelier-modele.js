  // ---------- Atelier de programmation (façon TIA Portal) : le projet ----------
  // Le programme reste UN texte source (comme une « source externe » TIA) : table des variables API (VAR globales),
  // blocs FUNCTION (FC), FUNCTION_BLOCK (FB) et ORGANIZATION_BLOCK (OB, le programme cyclique « Main »).
  // L'atelier découpe ce texte en blocs pour l'afficher, puis le réécrit à chaque modification.
  // Un bloc LAD ou FBD garde ses réseaux dans une ligne « // @reseaux {...} » au début de son corps ; le SCL qui suit
  // est produit à partir des réseaux. Tout ce qui est relu (texte, réseaux) est revérifié et borné.
  const AT_SECS = [['IN', 'VAR_INPUT', 'Input'], ['OUT', 'VAR_OUTPUT', 'Output'], ['INOUT', 'VAR_IN_OUT', 'InOut'], ['STAT', 'VAR', 'Static'], ['TEMP', 'VAR_TEMP', 'Temp']];
  const AT_BASE = ['BOOL', 'INT', 'DINT', 'TIME', 'TON', 'TOF', 'TP', 'R_TRIG', 'F_TRIG', 'CTU', 'CTD'];
  const AT_SIMPLE = ['BOOL', 'INT', 'DINT', 'TIME'];
  const AT_KW = new Set(['IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'VAR', 'END_VAR', 'TRUE', 'FALSE', 'AND', 'OR', 'XOR', 'NOT', 'MOD', 'BOOL', 'INT', 'TON', 'R_TRIG', 'TOF', 'F_TRIG', 'CTU', 'CTD', 'TP', 'DINT', 'TIME',
    'FUNCTION', 'FUNCTION_BLOCK', 'ORGANIZATION_BLOCK', 'END_FUNCTION', 'END_FUNCTION_BLOCK', 'END_ORGANIZATION_BLOCK', 'VAR_INPUT', 'VAR_OUTPUT', 'VAR_IN_OUT', 'VAR_TEMP', 'BEGIN', 'VOID']);
  const AT_NAME = /^[A-Z_][A-Z0-9_]{0,23}$/;
  const atOkName = (n) => AT_NAME.test(n) && !AT_KW.has(n);
  const atTxt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const AT_END = { FUNCTION: 'END_FUNCTION', FUNCTION_BLOCK: 'END_FUNCTION_BLOCK', ORGANIZATION_BLOCK: 'END_ORGANIZATION_BLOCK' };
  const AT_KIND = { FUNCTION: 'FC', FUNCTION_BLOCK: 'FB', ORGANIZATION_BLOCK: 'OB' };

  // Mots du texte (hors commentaires), avec leur position : de quoi repérer les blocs et les sections.
  function atWords(text) {
    const out2 = []; let i = 0, line = 1; const n = text.length;
    while (i < n) {
      const ch = text[i];
      if (ch === '\n') { line++; i++; continue; }
      if (ch === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      if (ch === '(' && text[i + 1] === '*') { i += 2; while (i < n && !(text[i] === '*' && text[i + 1] === ')')) { if (text[i] === '\n') line++; i++; } i += 2; continue; }
      if (/[A-Za-z_]/.test(ch) && !(i > 0 && /[A-Za-z0-9_#]/.test(text[i - 1]))) {
        const s = i; while (i < n && /[A-Za-z0-9_]/.test(text[i])) i++;
        out2.push({ w: text.slice(s, i).toUpperCase(), s, e: i, line });
        continue;
      }
      i++;
    }
    return out2;
  }
  // Déclarations d'une section : « a, b : TYPE; // commentaire » (plusieurs par ligne possibles).
  function atDecls(text) {
    const res = [];
    text.split('\n').forEach((ln) => {
      const k = ln.indexOf('//'), cmt = k >= 0 ? atTxt(ln.slice(k + 2), 80) : '', code = (k >= 0 ? ln.slice(0, k) : ln).replace(/\(\*[\s\S]*?\*\)/g, ' ');
      code.split(';').forEach((part) => {
        const m = /^\s*([A-Za-z_#"][A-Za-z0-9_",\s#]*?)(?:\s+AT\s+(%[IQMiqm][Ww]?[0-9]{1,5}(?:\.[0-7])?))?\s*:\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s*(?::=\s*([^:=;]{1,40}?)\s*)?$/i.exec(part.replace(/\b(VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|VAR|END_VAR)\b/gi, ' '));
        if (!m) return;
        m[1].split(',').map((x) => x.replace(/["#\s]/g, '').toUpperCase()).filter(Boolean).forEach((nm) => res.push({ n: nm, t: m[3].toUpperCase(), c: cmt, a: m[2] ? m[2].toUpperCase() : '', v: m[4] ? m[4].toUpperCase() : '' }));
      });
    });
    return res;
  }
  const atAuto = (c) => c === '@auto';
  // Texte → projet. Ne lance jamais d'erreur : un texte que l'atelier ne sait pas découper reste un bloc SCL.
  // opt.trust : ne pas comparer le texte de chaque schéma à ce que ce schéma produit (voir atDrift) ; pour un renommage,
  // où le texte vient d'être renommé et les réseaux pas encore.
  function atParse(text, opt) {
    const W = atWords(text), proj = { head: '', tags: [], autoTags: [], types: [], dbs: [], blocks: [] };
    const top = []; let cursor = 0, i = 0, ob = null;
    const pushTop = (a, b) => { if (b > a) top.push(text.slice(a, b)); };
    while (i < W.length) {
      const t = W[i];
      if (atIsDef(W, i, text)) { // type de données ou bloc de données (voir 21-atelier-donnees.js)
        const endW = t.w === 'TYPE' ? 'END_TYPE' : 'END_DATA_BLOCK';
        let e = i + 2; while (e < W.length && W[e].w !== endW) e++;
        if (e >= W.length) break;
        pushTop(cursor, t.s);
        const r = atDataParse(W, i, e, text); proj[r.kind].push(r.d);
        cursor = W[e].e; if (text[cursor] === ';') cursor++;
        i = e + 1; continue;
      }
      if (t.w === 'VAR') {
        let j = i + 1; while (j < W.length && W[j].w !== 'END_VAR' && !AT_END[W[j].w]) j++;
        if (j >= W.length || W[j].w !== 'END_VAR') break;
        pushTop(cursor, t.s);
        atDecls(text.slice(t.e, W[j].s)).forEach((d) => { if (atAuto(d.c)) proj.autoTags.push(d); else proj.tags.push(d); });
        cursor = W[j].e; if (text[cursor] === ';') cursor++;
        i = j + 1; continue;
      }
      if (AT_END[t.w]) {
        const endW = AT_END[t.w];
        let b = i + 1; while (b < W.length && W[b].w !== 'BEGIN' && W[b].w !== endW) b++;
        let e = b + 1; while (e < W.length && W[e].w !== endW) e++;
        if (b >= W.length || W[b].w !== 'BEGIN' || e >= W.length) break;
        pushTop(cursor, t.s);
        const head = text.slice(W[i + 1] ? W[i + 1].s : t.e, W[b].s), name = W[i + 1] ? W[i + 1].w : 'BLOC';
        const blk = { kind: AT_KIND[t.w], name, lang: 'SCL', iface: [], body: '', nets: [], cmt: '' };
        const lm = /\/\/\s*@learnio\s+(LAD|FBD)\b(?:[ \t]+v(\d{1,3}))?/.exec(head); if (lm) blk.lang = lm[1];
        const ver = lm && lm[2] ? parseInt(lm[2], 10) : 1;
        const cm = /\/\/\s*@titre\s+(.*)/.exec(head); if (cm) blk.cmt = atTxt(cm[1], 120);
        // Sections de l'interface, dans l'ordre du texte
        const hw = atWords(head);
        hw.forEach((h, k) => {
          const sec = AT_SECS.find((x) => x[1] === h.w); if (!sec) return;
          const endk = hw.slice(k + 1).find((x) => x.w === 'END_VAR'); if (!endk) return;
          atDecls(head.slice(h.e, endk.s)).forEach((d) => { blk.iface.push({ s: sec[0], n: d.n, t: d.t, v: d.v, c: atAuto(d.c) ? '' : d.c, auto: atAuto(d.c) }); });
        });
        const autoI = blk.iface.filter((v) => v.auto);
        blk.iface = blk.iface.filter((v) => !v.auto);
        let body = text.slice(W[b].e, W[e].s).replace(/^[ \t]*\n/, '').replace(/\s+$/, '');
        if (blk.lang !== 'SCL') {
          const rm = /^[ \t]*\/\/\s*@reseaux\s+(.*)$/m.exec(body);
          let nets = null; try { nets = rm ? atCleanNets(JSON.parse(rm[1])) : null; } catch (x) { nets = null; }
          if (nets) { blk.nets = nets; blk.kept = { body, autoI, ver }; if (blk.lang === 'LAD' && nets.some((nt) => atHasX(nt.s))) blk.lang = 'FBD'; } else blk.lang = 'SCL';
        }
        if (blk.lang === 'SCL') blk.body = body;
        proj.blocks.push(blk); if (blk.kind === 'OB' && !ob) ob = blk;
        cursor = W[e].e; if (text[cursor] === ';') cursor++;
        i = e + 1; continue;
      }
      i++;
    }
    if (i < W.length) {
      // Texte mal formé (bloc non terminé...) : on le garde tel quel comme corps de Main, le cœur dira où est l'erreur.
      return { head: '', tags: [], autoTags: [], types: [], dbs: [], blocks: [{ kind: 'OB', name: 'MAIN', lang: 'SCL', iface: [], body: text.replace(/\s+$/, ''), nets: [], cmt: '', raw: true }] };
    }
    pushTop(cursor, text.length);
    // Début du texte fait seulement de commentaires : l'en-tête du programme
    if (top.length && top[0] === text.slice(0, top[0].length) && !atWords(top[0]).length) proj.head = top.shift().replace(/^\s+|\s+$/g, '');
    const stray = top.map((x) => x.replace(/^\s*\n|\s+$/g, '')).filter((x) => x.trim()).join('\n');
    if (!ob) { ob = { kind: 'OB', name: 'MAIN', lang: 'SCL', iface: [], body: '', nets: [], cmt: '' }; proj.blocks.push(ob); }
    if (stray) { if (ob.lang === 'SCL') ob.body = stray + (ob.body ? '\n' + ob.body : ''); else proj.blocks.push({ kind: 'OB', name: 'MAIN_SUITE', lang: 'SCL', iface: [], body: stray, nets: [], cmt: '' }); }
    // Commentaires de la table des variables : ceux du texte, sinon ceux de la page Variables
    proj.tags.forEach((g) => { if (!g.c && comments[g.n]) g.c = comments[g.n]; });
    if (opt && opt.trust) proj.blocks.forEach((b) => { delete b.kept; }); else atDrift(proj);
    return proj;
  }
  // Le texte SCL rangé sous un schéma est-il bien celui que ce schéma produit ? Il a pu être retouché à la main (onglet
  // Programme), ou dépasser une limite. S'il diffère : pour un texte de la version courante (AT_GEN), c'est le texte qui fait foi, car
  // c'est lui que l'automate exécute, et le bloc s'ouvre en SCL (b.edited) ; pour un texte plus ancien, produit par une
  // version précédente, on garde le schéma et on signale que le texte est à recharger (proj.stale).
  const atCode = (lines) => lines.map((l) => l.replace(/\/\/.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  function atDrift(proj) {
    const before = atBuildProj; atBuildProj = proj; // les appels de blocs cherchent leur interface dans ce projet
    try {
      proj.blocks.forEach((b) => {
        const k = b.kept; delete b.kept;
        if (!k || b.lang === 'SCL') return;
        const ctx = { edge: 0, edgeName: (n2) => (b.kind === 'FB' ? '_F' + n2 : ('_' + b.name).slice(0, 18) + '_F' + n2) };
        const stored = k.body.split('\n').filter((l) => !/^[ \t]*\/\/\s*@reseaux\s/.test(l));
        if (atCode(b.nets.reduce((a, nt, j) => a.concat(atNetScl(nt, j, ctx)), [])) === atCode(stored)) return;
        if (k.ver < AT_GEN) { proj.stale = true; return; }
        // Le bloc redevient du SCL, avec ses variables internes (fronts, résultats intermédiaires) déclarées pour de bon
        b.lang = 'SCL'; b.nets = []; b.edited = true; b.body = stored.join('\n').replace(/^\s*\n|\s+$/g, '');
        k.autoI.forEach((d) => b.iface.push({ s: d.s, n: d.n, t: d.t, c: '' }));
        const pre = ('_' + b.name).slice(0, 18) + '_F';
        if (b.kind !== 'FB') proj.autoTags = proj.autoTags.filter((d) => { if (d.n.indexOf(pre) !== 0) return true; proj.tags.push({ n: d.n, t: d.t, c: 'front', a: '' }); return false; });
      });
    } finally { atBuildProj = before; }
  }

  // ---------- Réseaux (LAD et FBD partagent le même modèle) ----------
  // Réseau : { t: titre, c: commentaire, s: [éléments en série], o: [sorties] }
  // Élément : { k: 'no'|'nc'|'p'|'n'|'not', v } | { k: 'cmp', op, a, b } | { k: 'par', br: [[...], [...]] }
  // Un groupe 'par' est un OU ; avec x: 1 c'est un OU exclusif (porte X du logigramme, absente du schéma à contacts).
  // Sortie : { k: 'coil'|'ncoil'|'set'|'reset', v } | { k: 'box', f, i (instance), p: { paramètre: valeur }, q (bobine sur Q) }
  const AT_OPND = /^([#"]?[A-Z_][A-Z0-9_]{0,31}"?(\.(%X([0-9]|[12][0-9]|3[01])|[A-Z_][A-Z0-9_]{0,31}))*|%[IQM](W[0-9]{1,5}|[0-9]{1,5}\.[0-7]))$/;
  const AT_ADDR = /^%[IQM](W[0-9]{1,5}|[0-9]{1,5}\.[0-7])$/;
  // Ce que l'on tape parfois à la place d'un nom : une adresse (M2.1, %MW10...)
  const atLooksAddr = (n) => /^%?[IQM][WBD]?[0-9]+(\.[0-9])?$/i.test(String(n).trim());
  // Adresses : entrées et sorties de l'usine (même règle que le cœur), puis variables de la table
  function atAddrs(proj) {
    const byName = {}, byAddr = {}; let bi = 0, bq = 0, wi = 0, wq = 0;
    IO.forEach((d) => { let a; if (d.int) a = '%' + (d.input ? 'I' : 'Q') + 'W' + (64 + 2 * (d.input ? wi++ : wq++)); else { const k = d.input ? bi++ : bq++; a = '%' + (d.input ? 'I' : 'Q') + Math.floor(k / 8) + '.' + (k % 8); } byName[d.name] = a; byAddr[a] = d.name; });
    (proj ? proj.tags : []).forEach((d) => { if (d.a) { byName[d.n] = d.a; byAddr[d.a] = d.n; } });
    return { byName, byAddr };
  }
  // Bits occupés par une adresse de mémento : un seul pour %M2.1, seize pour un mot %MW10, trente-deux si la
  // variable est un DINT ou une durée (quatre octets). Même règle que le cœur, qui signale les recouvrements.
  function atSpan(a, type) {
    let m = /^%MW([0-9]{1,5})$/.exec(a || '');
    if (m) { const s0 = parseInt(m[1], 10) * 8; return [s0, s0 + (type === 'DINT' || type === 'TIME' ? 31 : 15)]; }
    m = /^%M([0-9]{1,5})\.([0-7])$/.exec(a || '');
    if (m) { const s0 = parseInt(m[1], 10) * 8 + parseInt(m[2], 10); return [s0, s0]; }
    return null;
  }
  // La variable de la table (autre que `self`) dont l'adresse occupe les mêmes octets que `a`, ou null.
  // Sur un vrai automate, les deux partageraient la même mémoire : %M10.0 est dans %MW10.
  function atOverlap(proj, a, type, self) {
    const sp = atSpan(a, type); if (!sp) return null;
    return proj.tags.find((d) => { if (d === self || !d.a) return false; const o = atSpan(d.a, d.t); return !!o && sp[0] <= o[1] && o[0] <= sp[1]; }) || null;
  }
  // Prochaine adresse libre, qui ne recouvre aucune autre : %M bit pour un BOOL, %MW mot pair pour un INT, un DINT ou une durée
  function atFreeAddr(proj, type, self) {
    if (type === 'BOOL') { for (let k = 0; k < 8192 * 8; k++) { const a = '%M' + Math.floor(k / 8) + '.' + (k % 8); if (!atOverlap(proj, a, type, self)) return a; } }
    if (type === 'INT' || type === 'DINT' || type === 'TIME') { for (let k = 100; k < 8190; k += 2) { const a = '%MW' + k; if (!atOverlap(proj, a, type, self)) return a; } }
    return '';
  }
  const AT_VAL = /^(TRUE|FALSE|-?[0-9]{1,10}|16#[0-9A-F]{1,8}|2#[01_]{1,40})$/;
  // Durée, lue comme le moteur : T#500MS, T#2S, T#1M30S, T#1S_500MS, T#1.5S (unités d, h, m, s, ms ; une heure au plus).
  // Rend la durée en millisecondes, ou null si le texte n'est pas une durée valable.
  function atDurMs(v) {
    const AT_DUR_K = { MS: 1, S: 1000, M: 60000, H: 3600000, D: 86400000 };
    const m = /^(?:T|TIME)#([0-9A-Z._]{1,40})$/.exec(String(v == null ? '' : v).toUpperCase()); if (!m) return null;
    let rest = m[1], ms = 0, parts = 0;
    while (rest) {
      const q = /^([0-9]{1,9})(?:\.([0-9]{1,3}))?(MS|D|H|M|S)(?:_(?=[0-9]))?/.exec(rest); if (!q) return null;
      const k = AT_DUR_K[q[3]];
      ms += parseInt(q[1], 10) * k + Math.floor(parseInt(((q[2] || '') + '000').slice(0, 3), 10) * k / 1000);
      if (ms > 3600000) return null;
      parts++; rest = rest.slice(q[0].length);
    }
    return parts ? ms : null;
  }
  // Expression de calcul (boîte CALCULATE) : noms, nombres, + - * / MOD et parenthèses, sans commentaire
  const atExpr = (v) => { const u = atTxt(v, 160).toUpperCase(); return /^[A-Z0-9_#".%+\-*\/() ]{1,160}$/.test(u) && u.indexOf('//') < 0 && u.indexOf('(*') < 0 && u.indexOf('*)') < 0 ? u : ''; };
  const atOpnd = (v) => { const u = atTxt(v, 100).toUpperCase().replace(/\s+/g, ''); return AT_OPND.test(u) || AT_VAL.test(u) || atDurMs(u) != null ? u : ''; };
  const AT_CMP = ['==', '<>', '<', '<=', '>', '>='];
  const AT_BOX = {
    TON: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TON' }, TOF: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TOF' }, TP: { ins: ['PT'], outs: ['ET'], q: true, inst: 'TP' },
    CTU: { ins: ['R', 'PV'], outs: ['CV'], q: true, inst: 'CTU' }, CTD: { ins: ['LD', 'PV'], outs: ['CV'], q: true, inst: 'CTD' },
    MOVE: { ins: ['IN'], outs: ['OUT'] }, ADD: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, SUB: { ins: ['IN1', 'IN2'], outs: ['OUT'] },
    MUL: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, DIV: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, MOD: { ins: ['IN1', 'IN2'], outs: ['OUT'] }, CALL: { ins: [], outs: [] },
    R_TRIG: { ins: [], outs: [], q: true, inst: 'R_TRIG' }, F_TRIG: { ins: [], outs: [], q: true, inst: 'F_TRIG' },
    CALC: { ins: ['EXPR'], outs: ['OUT'] },
  };
  // Limites d'un bloc en réseaux. Rien n'est jamais coupé sans le dire : l'éditeur refuse d'aller au-delà (avec un
  // message), la conversion du SCL aussi, et un texte qui dépasse quand même est repéré à la relecture (atDrift).
  const AT_MAX = { nets: 400, elems: 16, br: 8, depth: 6, outs: 8 };
  // Version du texte produit par un schéma (« // @learnio LAD v2 »). À AUGMENTER à chaque changement de ce que produit atNetScl :
  // un texte d'une version plus ancienne garde son schéma et est signalé « à recharger » ; sans cela, il serait pris pour
  // un texte retouché à la main (voir atDrift) et son bloc s'ouvrirait en SCL.
  const AT_GEN = 2;
  // Ce qui dépasse dans une liste de réseaux : null, ou { net, why }
  function atOver(nets) {
    if (nets.length > AT_MAX.nets) return { net: AT_MAX.nets, why: 'ce bloc donnerait ' + nets.length + ' réseaux : un bloc en schéma en compte ' + AT_MAX.nets + ' au plus (répartissez le programme dans plusieurs blocs, ou gardez celui-ci en SCL)' };
    const bad = (list, depth) => {
      if (depth > AT_MAX.depth) return 'parenthèses imbriquées sur plus de ' + (AT_MAX.depth + 1) + ' niveaux';
      if (list.length > AT_MAX.elems) return list.length + ' conditions en série : un réseau en compte ' + AT_MAX.elems + ' au plus';
      for (const e of list) {
        if (e.k !== 'par') continue;
        if (e.br.length > AT_MAX.br) return e.br.length + ' branches en parallèle : ' + AT_MAX.br + ' au plus';
        for (const b of e.br) { const w = bad(b, depth + 1); if (w) return w; }
      }
      return '';
    };
    for (let k = 0; k < nets.length; k++) {
      if ((nets[k].o || []).length > AT_MAX.outs) return { net: k, why: nets[k].o.length + ' sorties dans le même réseau : ' + AT_MAX.outs + ' au plus' };
      const w = bad(nets[k].s || [], 0); if (w) return { net: k, why: w };
    }
    return null;
  }
  function atCleanElems(a, depth) {
    if (!Array.isArray(a) || depth > AT_MAX.depth) return [];
    return a.slice(0, AT_MAX.elems).map((e) => {
      if (!e || typeof e !== 'object') return null;
      if (e.k === 'par') { const br = (Array.isArray(e.br) ? e.br : []).slice(0, AT_MAX.br).map((b) => atCleanElems(b, depth + 1)).filter((b) => b.length); return br.length > 1 ? (e.x ? { k: 'par', x: 1, br } : { k: 'par', br }) : br.length === 1 ? { k: 'grp', s: br[0] } : null; }
      if (e.k === 'cmp') return { k: 'cmp', op: AT_CMP.indexOf(e.op) >= 0 ? e.op : '==', a: atOpnd(e.a), b: atOpnd(e.b) };
      if (['no', 'nc', 'p', 'n'].indexOf(e.k) >= 0) return { k: e.k, v: atOpnd(e.v) };
      if (e.k === 'not') return { k: 'not' };
      return null;
    }).flatMap((e) => (e && e.k === 'grp' ? e.s : e ? [e] : []));
  }
  function atCleanNets(a) {
    if (!Array.isArray(a)) return null;
    return a.slice(0, AT_MAX.nets).map((nt) => {
      const o = nt && typeof nt === 'object' ? nt : {};
      const outs = (Array.isArray(o.o) ? o.o : []).slice(0, AT_MAX.outs).map((x) => {
        if (!x || typeof x !== 'object') return null;
        if (['coil', 'ncoil', 'set', 'reset'].indexOf(x.k) >= 0) return { k: x.k, v: atOpnd(x.v) };
        if (x.k === 'box' && AT_BOX[x.f]) {
          const p = {}; if (x.p && typeof x.p === 'object') Object.keys(x.p).slice(0, 16).forEach((k2) => { const kk = String(k2).toUpperCase(); if (AT_NAME.test(kk)) { const v = kk === 'EXPR' ? atExpr(x.p[k2]) : atOpnd(x.p[k2]); if (v) p[kk] = v; } });
          const r = { k: 'box', f: x.f, i: atOpnd(x.i), p, q: atOpnd(x.q) };
          if (x.f === 'CALL') r.b = AT_NAME.test(String(x.b || '').toUpperCase()) ? String(x.b).toUpperCase() : '';
          return r;
        }
        return null;
      }).filter(Boolean);
      return { t: atTxt(o.t, 80), c: atTxt(o.c, 300), s: atCleanElems(o.s, 0), o: outs };
    });
  }
  const atNewNet = () => ({ t: '', c: '', s: [], o: [] });

  // Réseaux → SCL. ctx : { edge (compteur de mémoires de fronts), edgeName, rlo, tmp / tmpMax (résultats intermédiaires _P1...) }
  // Règle du LAD de TIA : un NOT inverse le courant qui lui arrive. Dans une branche parallèle, ce courant est celui
  // d'avant le groupe (pin) : les branches d'un groupe qui contient un NOT partent donc toutes de lui.
  const atHasNot = (list) => list.some((e) => e.k === 'not' || (e.k === 'par' && e.br.some(atHasNot)));
  // Le réseau contient-il un OU exclusif ? (un tel réseau ne se dessine qu'en logigramme)
  const atHasX = (list) => list.some((e) => e.k === 'par' && (!!e.x || e.br.some(atHasX)));
  const atEdges = (list) => list.reduce((a, e) => a + (e.k === 'p' || e.k === 'n' ? 1 : e.k === 'par' ? e.br.reduce((x, b) => x + atEdges(b), 0) : 0), 0);
  const AT_ONE = /^[#"]?[A-Z_][A-Z0-9_]*"?(\.[A-Z_%][A-Z0-9_]*)?$/;
  function atExprOf(list, ctx, pre, pin) {
    let acc = pin || '';
    for (const e of list) {
      if (e.k === 'not') { acc = 'NOT (' + (acc || 'TRUE') + ')'; continue; }
      let x;
      if (e.k === 'no') x = e.v || '???';
      else if (e.k === 'nc') x = 'NOT ' + (e.v || '???');
      else if (e.k === 'p' || e.k === 'n') {
        ctx.edge++; const m = ctx.edgeName(ctx.edge, e.k);
        pre.push(m + '(CLK := ' + (e.v || '???') + ');'); x = m + '.Q';
      } else if (e.k === 'cmp') x = '(' + (e.a || '???') + ' ' + (e.op === '==' ? '=' : e.op) + ' ' + (e.b || '???') + ')';
      else if (e.k === 'par') {
        if (acc && e.br.some(atHasNot)) {
          let p = acc;
          if (!AT_ONE.test(p)) { ctx.tmp = (ctx.tmp || 0) + 1; ctx.tmpMax = Math.max(ctx.tmpMax || 0, ctx.tmp); p = '_P' + ctx.tmp; pre.push(p + ' := ' + acc + ';'); }
          const parts = e.br.map((b) => atExprOf(b, ctx, pre, p));
          acc = '(' + parts.map((q) => (/ AND /.test(q) ? '(' + q + ')' : q)).join(e.x ? ' XOR ' : ' OR ') + ')';
          continue;
        }
        const parts = e.br.map((b) => atExprOf(b, ctx, pre)); x = '(' + parts.map((p) => (/ AND /.test(p) ? '(' + p + ')' : p)).join(e.x ? ' XOR ' : ' OR ') + ')';
      }
      acc = acc ? acc + ' AND ' + x : x;
    }
    return acc || 'TRUE';
  }
  function atNetScl(nt, k, ctx) {
    const lines = ['// Réseau ' + (k + 1) + (nt.t ? ' : ' + nt.t : '')], pre = [];
    ctx.tmp = 0;
    let rlo = atExprOf(nt.s, ctx, pre);
    pre.forEach((l) => lines.push(l));
    // Plusieurs sorties : le résultat logique est calculé une seule fois (comme le RLO d'un réseau TIA). Une condition
    // faite d'une seule variable se relit telle quelle, sauf si une sortie l'écrit : les suivantes ne la verraient plus.
    const bare = (x) => String(x || '').replace(/[#"]/g, '').split('.')[0];
    const wrote = (o) => { const w = [o.v, o.q, o.i]; if (o.p) Object.keys(o.p).forEach((k2) => { if (['OUT', 'ET', 'CV'].indexOf(k2) >= 0 || o.f === 'CALL') w.push(o.p[k2]); }); return w.filter(Boolean); };
    const one = AT_ONE.test(rlo), before = nt.o.slice(0, -1).reduce((a, o) => a.concat(wrote(o)), []);
    const touched = one && before.some((w) => bare(w) === bare(rlo) || w[0] === '%');
    if (nt.o.length > 1 && rlo !== 'TRUE' && (!one || touched)) { lines.push('_RLO := ' + rlo + ';'); rlo = '_RLO'; ctx.rlo = true; }
    const cond = (body) => (rlo === 'TRUE' ? body : 'IF ' + rlo + ' THEN ' + body + ' END_IF;');
    nt.o.forEach((o) => {
      const v = o.v || '???';
      if (o.k === 'coil') lines.push(v + ' := ' + rlo + ';');
      else if (o.k === 'ncoil') lines.push(v + ' := NOT (' + rlo + ');');
      else if (o.k === 'set') lines.push(cond(v + ' := TRUE;'));
      else if (o.k === 'reset') lines.push(cond(v + ' := FALSE;'));
      else if (o.k === 'box') {
        const P = (n2, d) => o.p[n2] || d, inst = o.i || '???';
        if (['TON', 'TOF', 'TP'].indexOf(o.f) >= 0) {
          lines.push(inst + '(IN := ' + rlo + ', PT := ' + P('PT', 'T#1s') + ');');
          if (o.q) lines.push(o.q + ' := ' + inst + '.Q;'); if (o.p.ET) lines.push(o.p.ET + ' := ' + inst + '.ET;');
        } else if (o.f === 'CTU' || o.f === 'CTD') {
          const r = o.f === 'CTU' ? 'R' : 'LD';
          lines.push(inst + '(' + (o.f === 'CTU' ? 'CU' : 'CD') + ' := ' + rlo + (o.p[r] ? ', ' + r + ' := ' + o.p[r] : '') + ', PV := ' + P('PV', '1') + ');');
          if (o.q) lines.push(o.q + ' := ' + inst + '.Q;'); if (o.p.CV) lines.push(o.p.CV + ' := ' + inst + '.CV;');
        } else if (o.f === 'R_TRIG' || o.f === 'F_TRIG') {
          lines.push(inst + '(CLK := ' + rlo + ');'); if (o.q) lines.push(o.q + ' := ' + inst + '.Q;');
        } else if (o.f === 'MOVE') lines.push(cond(P('OUT', '???') + ' := ' + P('IN', '0') + ';'));
        else if (o.f === 'CALL') {
          const pj = atBuildProj || atProj, blk = pj && pj.blocks.find((b) => b.name === o.b), args = [];
          if (blk) blk.iface.forEach((d) => { const v2 = o.p[d.n]; if (!v2) return; if (d.s === 'OUT') args.push(d.n + ' => ' + v2); else if (d.s === 'IN' || d.s === 'INOUT') args.push(d.n + ' := ' + v2); });
          const who = blk && blk.kind === 'FB' ? inst : (o.b || '???');
          lines.push(cond(who + '(' + args.join(', ') + ');'));
        } else if (o.f === 'CALC') lines.push(cond(P('OUT', '???') + ' := ' + P('EXPR', '0') + ';'));
        else { const sym = { ADD: '+', SUB: '-', MUL: '*', DIV: '/', MOD: 'MOD' }[o.f]; lines.push(cond(P('OUT', '???') + ' := ' + P('IN1', '0') + ' ' + sym + ' ' + P('IN2', '0') + ';')); }
      }
    });
    if (!nt.o.length) lines.push('// (réseau sans sortie)');
    return lines;
  }

  // Projet → texte. Rend aussi où se trouve chaque bloc (et chaque réseau) dans le texte, pour situer les erreurs.
  let atBuildProj = null; // projet en cours d'écriture (les appels de blocs y cherchent leur interface)
  function atBuild(proj) {
    atBuildProj = proj;
    try { return atBuildIn(proj); } finally { atBuildProj = null; }
  }
  function atBuildIn(proj) {
    const L = [], map = { tags: null, blocks: [] };
    const decl = (d) => '  ' + d.n + (d.a ? ' AT ' + d.a : '') + ' : ' + d.t + (d.v ? ' := ' + d.v : '') + ';' + (d.c ? ' // ' + d.c : '');
    // Mémoires de fronts des réseaux : statiques dans un FB, globales ailleurs (créées automatiquement)
    const autoG = [], bodies = new Map();
    proj.blocks.forEach((b) => {
      if (b.lang === 'SCL') { bodies.set(b, null); return; }
      const autoS = [], ctx = { edge: 0, edgeName: (k, kind) => {
        if (b.kind === 'FB') { const n = '_F' + k; autoS.push({ n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG' }); return n; }
        const n = ('_' + b.name).slice(0, 18) + '_F' + k; autoG.push({ n, t: kind === 'p' ? 'R_TRIG' : 'F_TRIG' }); return n;
      } };
      const nets = b.nets.map((nt, k) => atNetScl(nt, k, ctx));
      bodies.set(b, { nets, autoS, autoT: (ctx.rlo ? [{ n: '_RLO', t: 'BOOL' }] : []).concat(Array.from({ length: ctx.tmpMax || 0 }, (_, j) => ({ n: '_P' + (j + 1), t: 'BOOL' }))) });
    });
    if (proj.head) proj.head.split('\n').forEach((l) => L.push(l));
    atDataBuild(proj, L, map);
    if (proj.tags.length || autoG.length) {
      if (L.length) L.push('');
      const l0 = L.length + 1; L.push('VAR');
      proj.tags.forEach((d) => L.push(decl(d)));
      autoG.forEach((d) => L.push('  ' + d.n + ' : ' + d.t + '; // @auto'));
      L.push('END_VAR'); map.tags = { l0, l1: L.length };
    }
    const main = proj.blocks.filter((b) => b.kind === 'OB'), others = proj.blocks.filter((b) => b.kind !== 'OB');
    const flat = !others.length && main.length === 1 && main[0].lang === 'SCL' && !main[0].iface.length && !main[0].cmt && main[0].name === 'MAIN';
    others.concat(main).forEach((b) => {
      if (L.length) L.push('');
      const info = { name: b.name, kind: b.kind, l0: L.length + 1, nets: [] };
      if (flat && b.kind === 'OB') {
        info.body0 = L.length + 1; (b.body || '').split('\n').forEach((l) => L.push(l)); info.body1 = L.length; info.l1 = L.length;
        map.blocks.push(info); return;
      }
      const kw = b.kind === 'FC' ? 'FUNCTION' : b.kind === 'FB' ? 'FUNCTION_BLOCK' : 'ORGANIZATION_BLOCK';
      L.push(kw + ' ' + b.name + (b.kind === 'FC' ? ' : Void' : ''));
      if (b.lang !== 'SCL') L.push('// @learnio ' + b.lang + ' v' + AT_GEN);
      if (b.cmt) L.push('// @titre ' + b.cmt);
      const gen = bodies.get(b), autoS = gen ? gen.autoS : [];
      info.decl0 = L.length + 1;
      AT_SECS.forEach(([s, kwd]) => {
        const list = b.iface.filter((d) => d.s === s), extra = s === 'STAT' ? autoS : s === 'TEMP' && gen ? gen.autoT : [];
        if (!list.length && !extra.length) return;
        L.push(kwd); list.forEach((d) => L.push(decl(d))); extra.forEach((d) => L.push('  ' + d.n + ' : ' + d.t + '; // @auto')); L.push('END_VAR');
      });
      info.decl1 = L.length;
      L.push('BEGIN');
      info.body0 = L.length + 1;
      if (gen) {
        L.push('// @reseaux ' + JSON.stringify(b.nets));
        gen.nets.forEach((lines) => { const n0 = L.length + 1; lines.forEach((l) => L.push(l)); info.nets.push({ l0: n0, l1: L.length }); });
      } else (b.body || '').split('\n').forEach((l) => L.push(l));
      info.body1 = L.length;
      L.push('END_' + kw); info.l1 = L.length;
      map.blocks.push(info);
    });
    return { text: L.join('\n') + '\n', map };
  }
  // Où est la ligne n du texte ? → { block (index dans proj.blocks), line (dans le corps), net } ou { tags: true }
  function atWhere(map, n) {
    if (map.tags && n >= map.tags.l0 && n <= map.tags.l1) return { tags: true };
    const dt = (map.data || []).find((d) => n >= d.l0 && n <= d.l1); if (dt) return { data: dt.kind, i: dt.i, line: n - dt.l0 + 1 };
    for (const info of map.blocks) {
      if (n < info.l0 || n > info.l1) continue;
      const bi = atProj.blocks.findIndex((b) => b.name === info.name);
      if (info.body0 && n >= info.body0 && n <= info.body1) {
        const net = info.nets.findIndex((r) => n >= r.l0 && n <= r.l1);
        return { block: bi, line: n - info.body0 + 1, net: net >= 0 ? net : null };
      }
      return { block: bi, iface: true };
    }
    return null;
  }
  let atProj = null;

  // ---------- SCL → réseaux (pour passer un bloc SCL en LAD ou FBD) ----------
  // Une instruction devient un réseau. Ce qui n'a pas d'équivalent simple en schéma est refusé, avec la ligne et la raison.
  // types : nom → 'BOOL' | 'INT' | type d'instance (TON, CTU, nom de FB...) ; blocks : FC/FB du projet
  // opt.lad : la conversion vise le schéma à contacts, qui n'a pas de OU exclusif
  function atSclToNets(body, types, proj, opt) {
    const T = [], cmts = []; let i = 0, line = 1; const n = body.length;
    while (i < n) {
      const ch = body[i];
      if (ch === '\n') { line++; i++; continue; }
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '/' && body[i + 1] === '/') { const e = body.indexOf('\n', i); const t = body.slice(i + 2, e < 0 ? n : e).trim(); cmts.push({ line, t }); i = e < 0 ? n : e; continue; }
      if (ch === '(' && body[i + 1] === '*') { const e = body.indexOf('*)', i + 2); const t = body.slice(i + 2, e < 0 ? n : e); line += (t.match(/\n/g) || []).length; i = e < 0 ? n : e + 2; continue; }
      let m;
      const rest = body.slice(i);
      if ((m = /^((?:T|TIME)#(?:[0-9]+(?:\.[0-9]{1,3})?(?:MS|[DHMS])(?:_(?=[0-9]))?)+|16#[0-9A-F_]+|2#[01_]+|[0-9]+)/i.exec(rest))) { T.push({ t: 'v', v: m[1].toUpperCase().replace(/_/g, ''), line }); i += m[1].length; continue; }
      if ((m = /^(%[IQMiqm](?:[Ww][0-9]+|[0-9]+\.[0-7]))/.exec(rest))) { T.push({ t: 'n', v: m[1].toUpperCase(), line }); i += m[1].length; continue; }
      if ((m = /^([#"]?[A-Za-z_][A-Za-z0-9_]*"?(?:\.(?:%[Xx][0-9]+|[A-Za-z_][A-Za-z0-9_]*))*)/.exec(rest))) {
        const raw = m[1].toUpperCase(), w = raw.replace(/[#"]/g, '');
        T.push(['IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF', 'AND', 'OR', 'XOR', 'NOT', 'MOD', 'TRUE', 'FALSE'].indexOf(w) >= 0 ? { t: 'k', v: w, line } : { t: 'n', v: raw, line });
        i += m[1].length; continue;
      }
      if ((m = /^(:=|=>|<>|<=|>=|[<>=();,+\-*/&])/.exec(rest))) { T.push({ t: 'o', v: m[1] === '&' ? 'AND' : m[1], line }); if (m[1] === '&') T[T.length - 1].t = 'k'; i += m[1].length; continue; }
      return { bad: [{ line, why: 'caractère « ' + ch + ' » non reconnu' }] };
    }
    let p = 0;
    const pk = () => T[p] || { t: 'eof', v: '', line };
    const is = (t, v) => pk().t === t && pk().v === v;
    class Fail { constructor(why) { this.why = why; } }
    const need = (t, v) => { if (!is(t, v)) throw new Fail('« ' + v + ' » attendu'); p++; };
    const bare = (x) => x.replace(/[#"]/g, '').split('.')[0];
    const typeOf = (x) => {
      if (/^%[IQM]W/.test(x)) return 'INT';
      if (/^%[IQM][0-9]/.test(x)) return 'BOOL';
      const u = x.replace(/[#"]/g, ''), parts = u.split('.');
      if (parts.length > 1) { const last = parts[parts.length - 1]; if (/^%X/.test(last) || last === 'Q') return 'BOOL'; if (last === 'ET' || last === 'CV') return 'INT'; }
      return types[u] || types[parts[0]] || (parts.length > 1 ? types[u] || 'BOOL' : 'BOOL');
    };
    const neg = (list) => {
      // NOT d'une série → OU des négations ; NOT d'un OU → série des négations (De Morgan)
      if (list.length === 1) {
        const e = list[0];
        if (e.k === 'no') return [{ k: 'nc', v: e.v }];
        if (e.k === 'nc') return [{ k: 'no', v: e.v }];
        if (e.k === 'cmp') return [{ k: 'cmp', op: { '==': '<>', '<>': '==', '<': '>=', '<=': '>', '>': '<=', '>=': '<' }[e.op], a: e.a, b: e.b }];
        if (e.k === 'par' && e.x) return [{ k: 'par', x: 1, br: [neg(e.br[0])].concat(e.br.slice(1)) }]; // NOT (a XOR b) = (NOT a) XOR b
        if (e.k === 'par') return e.br.map(neg).reduce((a2, b2) => a2.concat(b2), []);
        throw new Fail('front ou NOT impossible à inverser');
      }
      if (!list.length) throw new Fail('NOT TRUE n\'a pas d\'équivalent en schéma');
      return [{ k: 'par', br: list.map((e) => neg([e])) }];
    };
    const opnd = () => {
      const t = pk();
      if (t.t === 'n' || t.t === 'v') { p++; const v = atOpnd(t.v); if (!v) throw new Fail('opérande « ' + t.v + ' » non reconnu'); return v; }
      if (is('o', '-') && T[p + 1] && T[p + 1].t === 'v') { p += 2; return '-' + T[p - 1].v; }
      throw new Fail('opérande attendu');
    };
    const CMPO = { '=': '==', '<>': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
    function prim() {
      if (is('o', '(')) { p++; const r = orx(); need('o', ')'); return r; }
      if (is('k', 'TRUE')) { p++; return []; }
      if (is('k', 'FALSE')) throw new Fail('FALSE seul n\'a pas d\'équivalent en schéma');
      const a = opnd();
      if (pk().t === 'o' && CMPO[pk().v]) { const op = CMPO[pk().v]; p++; const b = opnd(); if (pk().t === 'o' && '+-*/'.indexOf(pk().v) >= 0) throw new Fail('calcul dans une comparaison : faites le calcul dans un réseau à part'); return [{ k: 'cmp', op, a, b }]; }
      if (pk().t === 'o' && '+-*/'.indexOf(pk().v) >= 0) throw new Fail('calcul dans une condition');
      if (typeOf(a) !== 'BOOL' && !/^TRUE|FALSE$/.test(a)) throw new Fail('« ' + a + ' » est un nombre : comparez-le (= 0, > 5...)');
      return [{ k: 'no', v: a }];
    }
    function una() { if (is('k', 'NOT')) { p++; return neg(una()); } return prim(); }
    function andx() { let s2 = una(); while (is('k', 'AND')) { p++; s2 = s2.concat(una()); } return s2; }
    // Priorités du langage : OR, puis XOR, puis AND
    function xorx() {
      const br = [andx()];
      while (is('k', 'XOR')) {
        if (opt && opt.lad) throw new Fail('XOR (OU exclusif) n\'existe pas en schéma à contacts : convertissez ce bloc en FBD (LOG)');
        p++; br.push(andx());
      }
      if (br.length === 1) return br[0];
      if (br.some((b2) => !b2.length)) throw new Fail('XOR avec TRUE n\'a pas d\'équivalent en schéma');
      return [{ k: 'par', x: 1, br }];
    }
    function orx() {
      const br = [xorx()];
      while (is('k', 'OR')) { p++; br.push(xorx()); }
      if (br.length === 1) return br[0];
      if (br.some((b2) => !b2.length)) return [];
      return [{ k: 'par', br }];
    }
    // Calcul entier simple → boîte MOVE / ADD / SUB / MUL / DIV / MOD
    function intBox(dst) {
      const a = opnd();
      if (is('o', ';')) return { k: 'box', f: 'MOVE', i: '', p: { IN: a, OUT: dst }, q: '' };
      const op = pk().v, f = { '+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV', MOD: 'MOD' }[op];
      if (!f) throw new Fail('calcul non reconnu');
      p++; const b = opnd();
      if (!is('o', ';')) throw new Fail('calcul à plusieurs opérations : découpez-le (une opération par réseau)');
      return { k: 'box', f, i: '', p: { IN1: a, IN2: b, OUT: dst }, q: '' };
    }
    // Une affectation dans un IF (ou seule) → sortie
    function assignOut(inIf) {
      const dst = opnd(); need('o', ':=');
      const ty = typeOf(dst);
      if (ty === 'BOOL') {
        if (inIf) {
          if (is('k', 'TRUE') || is('k', 'FALSE')) { const set = pk().v === 'TRUE'; p++; need('o', ';'); return { out: { k: set ? 'set' : 'reset', v: dst } }; }
          throw new Fail('dans un IF, une variable BOOL ne peut que passer à TRUE (S) ou FALSE (R)');
        }
        const s2 = orx(); need('o', ';');
        return { rlo: s2, out: { k: 'coil', v: dst } };
      }
      if (ty !== 'INT' && ty !== 'DINT' && ty !== 'TIME') throw new Fail('« ' + dst + ' » ne s\'affecte pas directement');
      const box = intBox(dst); need('o', ';'); return { out: box };
    }
    function callOut() {
      const nm = opnd(), base = bare(nm), ty = types[nm.replace(/[#"]/g, '')] || types[base] || '';
      need('o', '(');
      const args = {};
      while (!is('o', ')')) {
        const k = pk(); if (k.t !== 'n') throw new Fail('paramètre attendu'); p++;
        const dir = pk().v; if (dir !== ':=' && dir !== '=>') throw new Fail('« := » ou « => » attendu');
        p++;
        if (dir === ':=' && ['IN', 'CU', 'CD', 'CLK'].indexOf(k.v) >= 0) args[k.v] = { rlo: orx() };
        else args[k.v.replace(/[#"]/g, '')] = { v: opnd() };
        if (is('o', ',')) p++; else break;
      }
      need('o', ')'); need('o', ';');
      const timer = ['TON', 'TOF', 'TP'].indexOf(ty) >= 0, cnt = ty === 'CTU' || ty === 'CTD', edge = ty === 'R_TRIG' || ty === 'F_TRIG';
      if (timer || cnt || edge) {
        const main = timer ? 'IN' : edge ? 'CLK' : ty === 'CTU' ? 'CU' : 'CD';
        if (!args[main]) throw new Fail(ty + ' sans ' + main);
        const o = { k: 'box', f: ty, i: nm, p: {}, q: '' };
        Object.keys(args).forEach((k) => { if (k !== main) { if (!args[k].v) throw new Fail(k + ' doit être une variable ou une valeur'); o.p[k] = args[k].v; } });
        return { rlo: args[main].rlo, out: o };
      }
      const blk = proj.blocks.find((b) => b.name === base) || proj.blocks.find((b) => b.name === ty);
      if (!blk) throw new Fail('« ' + nm + ' » : appel non reconnu');
      const o = { k: 'box', f: 'CALL', b: blk.name, i: blk.kind === 'FB' ? nm : '', p: {}, q: '' };
      Object.keys(args).forEach((k) => { if (!args[k].v) throw new Fail('paramètre ' + k + ' : une variable ou une valeur seulement'); o.p[k] = args[k].v; });
      return { rlo: [], out: o };
    }
    // Noms lus par une condition, et noms écrits par un réseau (pour vérifier que l'ordre des réseaux garde le sens du SCL)
    const namesIn = (list, out2) => { list.forEach((e) => { if (e.k === 'par') e.br.forEach((b2) => namesIn(b2, out2)); else [e.v, e.a, e.b].forEach((x) => { if (x) out2.add(bare(x)); }); }); return out2; };
    const writes = (nt) => { const w = new Set(); nt.o.forEach((o) => { if (o.v) w.add(bare(o.v)); if (o.q) w.add(bare(o.q)); if (o.i) w.add(bare(o.i)); if (o.p) Object.keys(o.p).forEach((k) => { if (['OUT', 'ET', 'CV'].indexOf(k) >= 0 || o.f === 'CALL') w.add(bare(o.p[k])); }); }); return w; };
    const nets = [], bad = [];
    let lastLine = 0, title = '', curLine = 0;
    // Ajoute un réseau ; terms : conditions figées [{ elems, at }] (at = nombre de réseaux quand le SCL les évalue)
    function emit(terms, own, outs) {
      const k = nets.length;
      terms.forEach((t) => {
        const used = namesIn(t.elems, new Set());
        for (let j = t.at; j < k; j++) { for (const w of writes(nets[j])) if (used.has(w)) throw new Fail('« ' + w + ' » est modifié plus haut dans ce IF et sert aussi de condition : à garder en SCL'); }
      });
      nets.push({ t: title, c: '', s: terms.reduce((a2, t) => a2.concat(t.elems), []).concat(own || []), o: outs, line: curLine });
      title = '';
    }
    // Instructions d'une branche (corps d'un IF, ou le bloc entier) jusqu'à un des mots de fin
    function stmts(terms, enders) {
      let group = null; // sorties simples consécutives sous la même condition : un seul réseau
      // plus de sorties qu'un réseau n'en porte : plusieurs réseaux de suite, sous la même condition (emit vérifie qu'elle n'a pas changé)
      const flush = () => { if (group) for (let g0 = 0; g0 < group.length; g0 += AT_MAX.outs) emit(terms, [], group.slice(g0, g0 + AT_MAX.outs)); group = null; };
      while (pk().t !== 'eof' && !enders.some((e) => is('k', e))) {
        if (is('o', ';')) { p++; continue; }
        if (!terms.length && !group) { const l0 = pk().line; title = atTxt(cmts.filter((x) => x.line > lastLine && x.line <= l0).map((x) => x.t).join(' ') || (cmts.find((x) => x.line === l0) || {}).t || '', 80); }
        if (is('k', 'IF')) {
          flush(); p++;
          const at = nets.length, prev = [];
          for (;;) {
            const c = orx(); need('k', 'THEN');
            if (!c.length) throw new Fail('IF TRUE n\'a pas d\'équivalent en schéma');
            stmts(terms.concat(prev.map((e) => ({ elems: e, at })), [{ elems: c, at }]), ['ELSIF', 'ELSE', 'END_IF']);
            prev.push(neg(c));
            if (is('k', 'ELSIF')) { p++; continue; }
            if (is('k', 'ELSE')) { p++; stmts(terms.concat(prev.map((e) => ({ elems: e, at }))), ['END_IF']); }
            need('k', 'END_IF'); if (is('o', ';')) p++;
            break;
          }
          continue;
        }
        if (pk().t !== 'n') throw new Fail('instruction non reconnue');
        if (T[p + 1] && T[p + 1].v === '(') {
          const r = callOut();
          if (r.out.f !== 'CALL') { if (terms.length) throw new Fail('temporisation, compteur ou front appelé dans un IF : l\'appel serait sauté quand la condition est fausse'); flush(); emit([], r.rlo, [r.out]); }
          else (group = group || []).push(r.out);
          continue;
        }
        // Affectation
        const save = p, dst = opnd(); need('o', ':='); const ty = typeOf(dst);
        if (ty === 'BOOL') {
          if (is('k', 'TRUE') || is('k', 'FALSE')) { const set = pk().v === 'TRUE'; p++; need('o', ';'); (group = group || []).push({ k: set ? 'set' : 'reset', v: dst }); continue; }
          const e = orx(); need('o', ';'); flush();
          if (!terms.length) { emit([], e, [{ k: 'coil', v: dst }]); continue; }
          // Dans un IF : mise à 1 si l'expression est vraie, à 0 sinon (deux réseaux)
          if (!e.length) { emit(terms, [], [{ k: 'set', v: dst }]); continue; }
          if (namesIn(e, new Set()).has(bare(dst))) throw new Fail('« ' + dst + ' » dépend de lui-même dans un IF (exemple : x := NOT x) : à garder en SCL');
          const at = nets.length;
          emit(terms, e, [{ k: 'set', v: dst }]);
          emit(terms.concat([{ elems: e, at }]).slice(0, -1), neg(e), [{ k: 'reset', v: dst }]);
          continue;
        }
        p = save; opnd(); need('o', ':=');
        if (ty !== 'INT' && ty !== 'DINT' && ty !== 'TIME') throw new Fail('« ' + dst + ' » ne s\'affecte pas directement');
        // Calcul : MOVE, une opération (ADD...), sinon CALCULATE
        const e0 = p; let box = null;
        try { box = intBox(dst); } catch (x) { if (!(x instanceof Fail)) throw x; box = null; }
        if (!box || !is('o', ';')) {
          p = e0; const parts = [];
          while (pk().t !== 'eof' && !is('o', ';')) { const t = pk(); if (t.t === 'k' && t.v !== 'MOD') throw new Fail('calcul non reconnu'); parts.push(t.v); p++; }
          const ex = atExpr(parts.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')'));
          if (!ex) throw new Fail('calcul non reconnu');
          box = { k: 'box', f: 'CALC', i: '', p: { EXPR: ex, OUT: dst }, q: '' };
        }
        need('o', ';');
        (group = group || []).push(box);
      }
      flush();
    }
    // Chaque instruction du bloc est convertie à part : une erreur ne cache pas les suivantes
    while (p < T.length) {
      const l0 = pk().line, n0 = nets.length, sv = p;
      curLine = l0;
      // Limites de l'instruction (ou du IF complet)
      let depth = 0, e = p;
      while (e < T.length) { const t = T[e++]; if (t.v === 'IF') depth++; if (t.v === 'END_IF') { depth--; if (depth <= 0) { if (T[e] && T[e].v === ';') e++; break; } } if (t.v === ';' && depth <= 0) break; }
      const tail = T.splice(e);
      try {
        p = sv; stmts([], []);
      } catch (x) {
        if (!(x instanceof Fail)) { T.push(...tail); throw x; }
        nets.length = n0;
        bad.push({ line: l0, why: x.why });
      }
      T.push(...tail);
      p = e;
      lastLine = T[p - 1] ? T[p - 1].line : l0;
    }
    if (bad.length) return { bad };
    const over = atOver(nets);
    if (over) return { bad: [{ line: (nets[Math.min(over.net, nets.length - 1)] || {}).line || 0, why: over.why }] };
    return { nets: atCleanNets(nets) };
  }
