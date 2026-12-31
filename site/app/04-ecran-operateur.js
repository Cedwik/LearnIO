  // ---------- Écran opérateur (IHM) et alarmes ----------
  // Décrit dans le texte de la scène (lignes « ecran » et « alarme », vérifiées par le cœur, core/src/hmi.rs) et relié
  // directement aux variables du programme, sans câblage. Le cœur lit et écrit les variables, tient la liste d'alarmes
  // et son journal ; ici, on ne fait qu'afficher et transmettre.
  // Dans la scène : scene.hmi = { t: titre, i: [{ k, c, v, l, lo, hi, ch }], a: [{ k: 'defaut' | 'avert', v, l }] }
  const HMI_MAX = { i: 12, a: 24 };
  const HMI_KINDS = { voyant: 'Voyant', valeur: 'Valeur', reglage: 'Réglage', bouton: 'Bouton', choix: 'Choix' };
  const hmiEmpty = () => ({ t: '', i: [], a: [] });
  const hmiOf = (sc) => sc.hmi || (sc.hmi = hmiEmpty());
  const hmiAny = (h) => !!h && (h.i.length > 0 || h.a.length > 0);
  // Texte affiché : une ligne, espaces resserrés. Un « = » ou un « | » seuls serviraient de séparateurs : ils sont retirés.
  const hmiLbl = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f|]/g, ' ').replace(/(^|\s)=(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  function hmiText(h) {
    const L = []; if (!h) return L;
    if (h.t) L.push('ecran titre ' + h.t);
    h.i.forEach((x) => L.push('ecran ' + x.k + ' ' + (x.k === 'voyant' || x.k === 'bouton' ? x.c + ' ' : '') + x.v + (x.k === 'reglage' ? ' ' + x.lo + ' ' + x.hi : '') + ' ' + x.l + (x.k === 'choix' ? ' = ' + x.ch.join(' | ') : '')));
    h.a.forEach((x) => L.push('alarme ' + x.k + ' ' + x.v + ' ' + x.l));
    return L;
  }
  // Une ligne déjà vérifiée par le cœur → l'écran. t : les mots de la ligne.
  function hmiLine(sc, t) {
    const h = hmiOf(sc), V = (s) => String(s || '').toUpperCase(), rest = (n) => t.slice(n).join(' ');
    if (t[0] === 'alarme') { h.a.push({ k: t[1] === 'avert' ? 'avert' : 'defaut', v: V(t[2]), l: rest(3) }); return; }
    if (t[1] === 'titre') { h.t = rest(2); return; }
    if (t[1] === 'voyant' || t[1] === 'bouton') h.i.push({ k: t[1], c: okColor(t[2]), v: V(t[3]), l: rest(4) });
    else if (t[1] === 'valeur') h.i.push({ k: 'valeur', v: V(t[2]), l: rest(3) });
    else if (t[1] === 'reglage') h.i.push({ k: 'reglage', v: V(t[2]), lo: parseInt(t[3], 10) || 0, hi: parseInt(t[4], 10) || 0, l: rest(5) });
    else if (t[1] === 'choix') { const e = t.indexOf('=', 3); h.i.push({ k: 'choix', v: V(t[2]), l: t.slice(3, e).join(' '), ch: rest(e + 1).split('|').map((x) => x.trim()) }); }
  }

  // ---------- En simulation : l'écran ----------
  let hmiRows = [], hmiTab = 'cmd', hmiSeen = '', hmiJrn = '';
  const hmiTime = (ms) => { const s = Math.floor(ms / 100) / 10, m = Math.floor(s / 60); return m + ':' + (s - m * 60 < 10 ? '0' : '') + (s - m * 60).toFixed(1).replace('.', ','); };
  function buildHmi() {
    const box = $('hmi'), h = hmiOf(scene); box.textContent = ''; hmiRows = []; hmiSeen = ''; hmiJrn = '';
    box.hidden = !hmiAny(h) || DET; if (box.hidden) return;
    if (hmiTab !== 'cmd' && !h.a.length) hmiTab = 'cmd'; if (hmiTab === 'cmd' && !h.i.length) hmiTab = 'al';
    const head = mk('div', 'hmi-h'); head.append(mk('b', null, h.t || 'Écran opérateur'), mk('span', 'mono hmi-clk', '0:00,0')); box.appendChild(head);
    // Bandeau : la dernière alarme à acquitter reste visible quel que soit l'onglet
    const ban = mk('div', 'hmi-ban'); ban.id = 'hmiBan'; ban.hidden = true; ban.setAttribute('role', 'alert');
    const ack = mk('button', null, 'Acquitter'); ack.dataset.hmi = 'ack'; ban.append(mk('span', null, ''), ack); box.appendChild(ban);
    const tabs = [['cmd', 'Commandes', h.i.length], ['al', 'Alarmes', h.a.length], ['jr', 'Journal', h.a.length]].filter((x) => x[2]);
    if (tabs.length > 1) {
      const bar = mk('div', 'hmi-tabs'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Pages de l\'écran');
      tabs.forEach(([k, txt]) => { const b = mk('button', null, txt); b.dataset.tab = k; b.setAttribute('aria-pressed', String(k === hmiTab)); b.addEventListener('click', () => { hmiTab = k; hmiSeen = ''; hmiJrn = ''; hmiPage(); hmiLive(); }); bar.appendChild(b); });
      box.appendChild(bar);
    }
    const cmd = mk('div', 'hmi-p'); cmd.dataset.page = 'cmd';
    h.i.forEach((x, k) => {
      const r = mk('div', 'hmi-r k-' + x.k), lab = mk('span', 'hmi-l', x.l); r.appendChild(lab);
      const o = { x, r };
      if (x.k === 'voyant') { o.el = mk('span', 'hmi-v c-' + okColor(x.c)); o.el.setAttribute('role', 'img'); r.appendChild(o.el); }
      else if (x.k === 'valeur') { o.el = mk('span', 'mono hmi-n', '0'); r.appendChild(o.el); }
      else if (x.k === 'bouton') { lab.remove(); o.el = mk('button', 'hmi-b c-' + okColor(x.c), x.l); holdButton(o.el, (on) => X.hmi_set(k, on)); r.appendChild(o.el); }
      else if (x.k === 'choix') {
        o.el = mk('div', 'hmi-ch'); o.el.setAttribute('role', 'group'); o.el.setAttribute('aria-label', x.l);
        x.ch.forEach((c, j) => { const b = mk('button', null, c); b.addEventListener('click', () => { X.hmi_set(k, j); hmiLive(); }); o.el.appendChild(b); }); r.appendChild(o.el);
      } else { // réglage : − valeur +, ou la valeur tapée
        const w = mk('div', 'hmi-set'), dn = mk('button', 'mono', '−'), up = mk('button', 'mono', '+'), inp = mk('input', 'mono');
        inp.type = 'text'; inp.inputMode = x.lo < 0 ? 'text' : 'numeric'; inp.maxLength = 8; inp.setAttribute('aria-label', x.l + ', de ' + x.lo + ' à ' + x.hi);
        const st = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 10000, 60000].find((s) => (x.hi - x.lo) / s <= 25) || 60000;
        dn.setAttribute('aria-label', x.l + ' : moins ' + st); up.setAttribute('aria-label', x.l + ' : plus ' + st);
        const put = (v) => { X.hmi_set(k, Math.max(x.lo, Math.min(x.hi, v))); hmiLive(); };
        dn.addEventListener('click', () => put((o.v || 0) - st)); up.addEventListener('click', () => put((o.v || 0) + st));
        inp.addEventListener('change', () => { const v = parseInt(inp.value, 10); if (Number.isFinite(v)) put(v); inp.blur(); hmiLive(); });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
        w.append(dn, inp, up); o.el = inp; o.btns = [dn, up]; r.appendChild(w);
      }
      o.miss = mk('small', 'hmi-miss', x.v + ' : absente du programme'); o.miss.hidden = true; r.appendChild(o.miss);
      hmiRows.push(o); cmd.appendChild(r);
    });
    const al = mk('div', 'hmi-p'); al.dataset.page = 'al'; al.id = 'hmiAl';
    const jr = mk('div', 'hmi-p'); jr.dataset.page = 'jr'; jr.id = 'hmiJr';
    box.append(cmd, al, jr); hmiPage();
  }
  function hmiPage() {
    $('hmi').querySelectorAll('.hmi-p').forEach((p) => { p.hidden = p.dataset.page !== hmiTab; });
    $('hmi').querySelectorAll('.hmi-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === hmiTab)));
  }
  $('hmi').addEventListener('click', (e) => { const b = e.target.closest('button[data-hmi=ack]'); if (!b) return; X.hmi_ack(b.dataset.k == null || b.dataset.k === '' ? -1 : parseInt(b.dataset.k, 10)); hmiLive(); });
  // 10 fois par seconde : valeurs, bandeau, liste d'alarmes, journal
  function hmiLive() {
    const box = $('hmi'); if (box.hidden || DET) return;
    X.hmi_dump(); const text = out(); if (text === hmiSeen) return; hmiSeen = text;
    const h = hmiOf(scene), L = text.split('\n').map((l) => l.split('\t')), num = (s) => parseInt(s, 10) || 0;
    const clk = L.find((f) => f[0] === 'T'), I = L.filter((f) => f[0] === 'I'), A = L.filter((f) => f[0] === 'A'), set = (el, t) => { if (el.textContent !== t) el.textContent = t; };
    set(box.querySelector('.hmi-clk'), hmiTime(num(clk && clk[1])));
    hmiRows.forEach((o, k) => {
      const f = I[k]; if (!f) return; const st = num(f[1]), v = num(f[2]), x = o.x; o.v = v;
      const dead = st === 0 || (st < 2 && x.k !== 'voyant' && x.k !== 'valeur'); // absente, ou reliée à un signal que l'écran ne peut pas écrire
      if (o.miss.hidden === dead) { o.miss.hidden = !dead; o.miss.textContent = x.v + (st === 0 ? ' : absente du programme chargé' : ' : l\'écran ne peut pas l\'écrire (prenez une variable du programme)'); }
      if (x.k === 'voyant') { const on = v !== 0; if (o.el.classList.contains('on') !== on) o.el.classList.toggle('on', on); o.el.setAttribute('aria-label', x.l + (on ? ' : allumé' : ' : éteint')); }
      else if (x.k === 'valeur') set(o.el, st ? String(v) : '—');
      else if (x.k === 'bouton') { if (o.el.disabled !== dead) o.el.disabled = dead; }
      else if (x.k === 'choix') [...o.el.children].forEach((b, j) => { if (b.disabled !== dead) b.disabled = dead; b.setAttribute('aria-pressed', String(!dead && v === j)); });
      else { if (document.activeElement !== o.el && o.el.value !== String(v)) o.el.value = String(v); [o.el, ...o.btns].forEach((b) => { if (b.disabled !== dead) b.disabled = dead; }); }
    });
    // Alarmes dans la liste : présentes, ou disparues mais pas encore acquittées ; la plus récente en haut
    const list = A.map((f, k) => ({ k, link: num(f[1]), on: num(f[2]) === 1, ack: num(f[3]) === 1, t: num(f[4]), d: h.a[k] })).filter((a) => a.d && (a.on || !a.ack)).sort((a, b) => b.t - a.t || a.k - b.k);
    const wait = list.filter((a) => !a.ack), ban = $('hmiBan');
    ban.hidden = !wait.length; if (wait.length) set(ban.firstChild, wait[0].d.l + (wait.length > 1 ? ' (et ' + (wait.length - 1) + ' autre' + (wait.length > 2 ? 's' : '') + ')' : ''));
    if (wait.length) { const b = ban.lastChild; b.dataset.k = wait.length > 1 ? '' : String(wait[0].k); set(b, wait.length > 1 ? 'Tout acquitter' : 'Acquitter'); }
    const tb = box.querySelector('.hmi-tabs [data-tab=al]'); if (tb) { set(tb, 'Alarmes' + (list.length ? ' (' + list.length + ')' : '')); tb.classList.toggle('hot', wait.length > 0); }
    if (hmiTab === 'al') {
      const al = $('hmiAl'), key = list.map((a) => [a.k, a.on, a.ack, a.t].join()).join(';') + '|' + A.map((f) => f[1]).join('');
      if (al.dataset.key !== key || !al.childElementCount) {
        al.dataset.key = key; al.textContent = '';
        if (!list.length) al.appendChild(mk('p', 'hmi-none', 'Aucune alarme.'));
        list.forEach((a, j) => {
          const r = mk('div', 'hmi-a ' + a.d.k + (a.ack ? '' : ' new') + (a.on ? ' on' : '') + (j % 2 ? ' alt' : ''));
          r.append(mk('span', 'mono hmi-t', hmiTime(a.t)), mk('span', 'hmi-x', a.d.l), mk('small', null, (a.d.k === 'defaut' ? 'Défaut' : 'Avertissement') + ' · ' + (a.on ? 'présent' : 'disparu') + (a.d.k === 'defaut' ? (a.ack ? ', acquitté' : ', à acquitter') : '')));
          if (!a.ack) { const b = mk('button', null, 'Acquitter'); b.dataset.hmi = 'ack'; b.dataset.k = String(a.k); b.setAttribute('aria-label', 'Acquitter : ' + a.d.l); r.appendChild(b); }
          al.appendChild(r);
        });
        const lost = h.a.filter((d, k) => A[k] && A[k][1] === '0').map((d) => d.v);
        if (lost.length) al.appendChild(mk('p', 'hmi-miss', 'Sans variable dans le programme chargé : ' + lost.join(', ') + '.'));
      }
    } else if (hmiTab === 'jr') {
      const J = L.filter((f) => f[0] === 'J'), key = J.length + '|' + (J[0] || []).join();
      if (hmiJrn !== key) {
        hmiJrn = key; const jr = $('hmiJr'); jr.textContent = '';
        if (!J.length) jr.appendChild(mk('p', 'hmi-none', 'Rien pour l\'instant : chaque alarme y laissera son apparition, son acquittement et sa disparition.'));
        J.forEach((f, j) => { const d = h.a[num(f[2])]; if (!d) return; const r = mk('div', 'hmi-j e' + num(f[3]) + (j % 2 ? ' alt' : '')); r.append(mk('span', 'mono hmi-t', hmiTime(num(f[1]))), mk('span', 'hmi-e', { 1: 'apparue', 2: 'disparue', 3: 'acquittée' }[num(f[3])] || ''), mk('span', 'hmi-x', d.l)); jr.appendChild(r); });
      }
    }
  }

  // ---------- En édition : composer l'écran ----------
  // Variables du programme chargé qui conviennent : w (l'écran l'écrit), type 'b' (vrai/faux), 'n' (nombre) ou '' (les deux)
  function hmiVars(w, type) {
    X.vars_dump(); const res = [], add = (n, b) => { if ((!type || (type === 'b') === b) && res.indexOf(n) < 0) res.push(n); };
    out().split('\n').forEach((l) => { const f = l.split('\t'); if (f.length < 3 || /#|(^|\.)_/.test(f[0])) return; if (f[1] === 'BOOL') add(f[0], true); else if (f[1] === 'INT' || f[1] === 'DINT') add(f[0], false); else if (!w) { add(f[0] + '.Q', true); if (/ET=/.test(f[2])) add(f[0] + '.ET', false); if (/CV=/.test(f[2])) add(f[0] + '.CV', false); } });
    if (!w) IO.forEach((d) => add(d.name, !d.int));
    return res;
  }
  const hmiNeed = (k) => (k === 'bouton' ? [true, 'b'] : k === 'choix' || k === 'reglage' ? [true, 'n'] : k === 'valeur' ? [false, 'n'] : [false, 'b']);
  // Crée une variable pour l'écran, dans le bloc de données DB_ECRAN du programme (créé au besoin). Rend son nom, ou ''.
  function hmiNewVar(k) {
    const T = hmiNeed(k)[1] === 'b' ? 'BOOL' : 'INT', pre = { voyant: 'VOYANT', valeur: 'VALEUR', reglage: 'REGLAGE', bouton: 'CMD', choix: 'CHOIX', defaut: 'AL', avert: 'AL' }[k];
    const text = src.value, W = atWords(text); let at = -1, end = -1;
    for (let i = 0; i < W.length; i++) if (atIsDef(W, i, text) && W[i].w === 'DATA_BLOCK' && W[i + 1].w === 'DB_ECRAN') { at = i; end = W.findIndex((x, j) => j > i && x.w === 'END_VAR'); break; }
    const used = new Set(at >= 0 && end > at ? W.slice(at, end).map((x) => x.w) : []); let n = 1; while (used.has(pre + n)) n++;
    const line = '  ' + pre + n + ' : ' + T + ';\n';
    let next;
    if (at >= 0) { if (end < at) return ''; next = text.slice(0, W[end].s) + line.replace(/^ {2}/, /\n[ \t]*$/.test(text.slice(0, W[end].s)) ? '  ' : '\n  ') + text.slice(W[end].s); }
    else { const m = /^(?:[ \t]*(?:\/\/[^\n]*)?\n)*/.exec(text)[0]; next = m + 'DATA_BLOCK DB_ECRAN\nVAR\n' + line + 'END_VAR\nBEGIN\nEND_DATA_BLOCK\n\n' + text.slice(m.length); }
    const was = src.value; src.value = next; const [ok] = compile(false);
    if (!ok) { src.value = was; compile(false); return ''; }
    return 'DB_ECRAN.' + pre + n;
  }
  function hmiEditDo(fn) { // une modification de l'écran, programme compris : un seul Annuler pour les deux
    const snap = snapAll(toText(scene)), depth = undo.length;
    const ok = edit(() => fn(hmiOf(scene)));
    if (ok) { if (undo.length > depth) undo.pop(); pushUndo(snap); }
    return ok;
  }
  function hmiAdd(k) {
    const h = hmiOf(scene), alarm = k === 'defaut' || k === 'avert', list = alarm ? h.a : h.i, max = alarm ? HMI_MAX.a : HMI_MAX.i;
    if (list.length >= max) { edMsg('Pas plus de ' + max + (alarm ? ' alarmes.' : ' éléments sur l\'écran.'), true); return; }
    const snap = snapAll(toText(scene)), depth = undo.length, [w, type] = hmiNeed(k), used = new Set(h.i.concat(h.a).map((x) => x.v));
    // Une variable du programme qui convient et pas encore à l'écran ; sinon on en crée une.
    // Une commande ou un réglage ne prend qu'une variable que le programme n'écrit pas lui-même : il l'écraserait.
    const wrote = (n) => new RegExp('(^|[^A-Z0-9_.])"?' + n.replace(/\./g, '"?\\.') + '\\s*:=', 'i').test(src.value);
    let v = hmiVars(w, type).find((n) => !used.has(n) && (alarm ? /(^|[._])(AL|DEF|FAUTE)/.test(n) : !w || !wrote(n))) || hmiNewVar(k);
    if (!v) v = hmiVars(w, type)[0];
    if (!v) { edMsg('Le programme contient une erreur : corrigez-la d\'abord, puis ajoutez cet élément.', true); return; }
    const n = list.length + 1;
    const x = alarm ? { k, v, l: 'Alarme ' + n } : { k, c: k === 'bouton' ? 'blanc' : 'vert', v, l: HMI_KINDS[k] + ' ' + n, lo: 0, hi: 100, ch: ['Non', 'Oui'] };
    if (edit(() => { list.push(x); })) { if (undo.length > depth) undo.pop(); pushUndo(snap); const q = $('hmiList').querySelector('[data-row="' + (alarm ? 'a' : 'i') + (n - 1) + '"] input'); if (q && atFine()) q.focus(); }
  }
  function buildHmiEdit() {
    const box = $('hmiList'); if (!box) return; box.textContent = ''; const h = hmiOf(scene);
    $('hmiTitle').value = h.t || '';
    const row = (x, j, list, tag) => {
      const alarm = tag === 'a', r = mk('div', 'row hmi-er'); r.dataset.row = tag + j;
      const lab = mk('span', 'hmi-ek', alarm ? 'Alarme' : HMI_KINDS[x.k]);
      const inp = mk('input'); inp.type = 'text'; inp.maxLength = alarm ? 80 : 30; inp.value = x.l; inp.className = 'hmi-el'; inp.setAttribute('aria-label', alarm ? 'Texte de l\'alarme' : 'Libellé');
      inp.addEventListener('change', () => { const v = hmiLbl(inp.value, inp.maxLength); if (!v) { inp.value = x.l; return; } hmiEditDo(() => { list[j].l = v; }); });
      const sel2 = mk('select', 'mono hmi-ev'); sel2.setAttribute('aria-label', 'Variable'); const [w, type] = hmiNeed(x.k), vars = hmiVars(w, type);
      if (vars.indexOf(x.v) < 0) { const o = mk('option', null, x.v + ' (absente)'); o.value = x.v; sel2.appendChild(o); }
      vars.forEach((n) => { const o = mk('option', null, n); o.value = n; sel2.appendChild(o); });
      const nw = mk('option', null, '＋ Nouvelle variable'); nw.value = '+'; sel2.appendChild(nw); sel2.value = x.v;
      sel2.addEventListener('change', () => { const snap = snapAll(toText(scene)), depth = undo.length, v = sel2.value === '+' ? hmiNewVar(x.k) : sel2.value; if (!v) { edMsg('Le programme contient une erreur : corrigez-la avant de créer une variable.', true); sel2.value = x.v; return; } if (edit(() => { list[j].v = v; })) { if (undo.length > depth) undo.pop(); pushUndo(snap); } });
      r.append(lab, inp, sel2);
      if (alarm) { const s = mk('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', 'Classe'); [['defaut', 'Défaut'], ['avert', 'Avertissement']].forEach(([k, t]) => { const b = mk('button', null, t); b.setAttribute('aria-pressed', String(x.k === k)); b.addEventListener('click', () => { if (x.k !== k) hmiEditDo(() => { list[j].k = k; }); }); s.appendChild(b); }); r.appendChild(s); }
      if (x.k === 'voyant' || x.k === 'bouton') { const cs = mk('select'); cs.setAttribute('aria-label', 'Couleur'); COLORS.forEach((c) => { const o = mk('option', null, c); o.value = c; cs.appendChild(o); }); cs.value = okColor(x.c); cs.addEventListener('change', () => hmiEditDo(() => { list[j].c = okColor(cs.value); })); r.appendChild(cs); }
      if (x.k === 'reglage') [['lo', 'Minimum'], ['hi', 'Maximum']].forEach(([key, t]) => { const n = mk('input', 'mono hmi-em'); n.type = 'text'; n.inputMode = 'numeric'; n.maxLength = 8; n.value = String(x[key]); n.setAttribute('aria-label', t); n.title = t; n.addEventListener('change', () => { const v = parseInt(n.value, 10); if (!Number.isFinite(v) || !hmiEditDo(() => { list[j][key] = v; })) n.value = String(x[key]); }); r.appendChild(n); });
      if (x.k === 'choix') { const c = mk('input', 'hmi-ec'); c.type = 'text'; c.maxLength = 110; c.value = x.ch.join(' | '); c.setAttribute('aria-label', 'Possibilités, séparées par |'); c.title = 'De 2 à 6 possibilités, séparées par |. La première vaut 0.'; c.addEventListener('change', () => { const v = c.value.split('|').map((q) => hmiLbl(q, 16)).filter(Boolean); if (v.length < 2 || v.length > 6) { edMsg('Un choix a de 2 à 6 possibilités, séparées par | (exemple : Arrêt | Auto | Manuel).', true); c.value = x.ch.join(' | '); return; } hmiEditDo(() => { list[j].ch = v; }); }); r.appendChild(c); }
      if (j) { const up = mk('button', null, '↑'); up.setAttribute('aria-label', 'Monter ' + x.l); up.title = 'Monter'; up.addEventListener('click', () => hmiEditDo(() => { const [q] = list.splice(j, 1); list.splice(j - 1, 0, q); })); r.appendChild(up); }
      const del = mk('button', 'danger', '✕'); del.title = 'Supprimer'; del.setAttribute('aria-label', 'Supprimer ' + x.l); del.addEventListener('click', () => hmiEditDo(() => { list.splice(j, 1); })); r.appendChild(del);
      box.appendChild(r);
    };
    h.i.forEach((x, j) => row(x, j, h.i, 'i')); h.a.forEach((x, j) => row(x, j, h.a, 'a'));
    if (!box.childElementCount) box.appendChild(mk('p', 'sub', 'Pas d\'écran pour l\'instant. Ajoutez un élément : s\'il manque une variable, elle est créée dans le programme (bloc de données DB_ECRAN).'));
  }
  $('hmiTitle').addEventListener('change', () => { const v = hmiLbl($('hmiTitle').value, 30); hmiEditDo((h) => { h.t = v; }); });
  document.querySelectorAll('#hmiAdd button').forEach((b) => b.addEventListener('click', () => hmiAdd(b.dataset.k)));

  // ---------- Un nom change : l'écran suit ----------
  // pairs : [ancien, nouveau], noms simples ou chemins (DB_LIGNE.VIT)
  const hmiMove = (v, [a, b]) => (v === a ? b : v.indexOf(a + '.') === 0 ? b + v.slice(a.length) : v);
  function hmiRename(pairs) {
    const h = hmiOf(scene); let n = 0;
    h.i.concat(h.a).forEach((x) => { const v = pairs.reduce(hmiMove, x.v); if (v !== x.v) { x.v = v; n++; } });
    return n;
  }
  // Noms changés dans l'atelier : appliqués à l'écran quand le programme est chargé. Ils sont gardés avec le brouillon
  // (page rechargée entre les deux), et revérifiés à la lecture comme à l'arrivée de la fenêtre détachée.
  const K_NOMS = 'learnio.atelier.noms.v1', HMI_NAME = /^(?=.{1,100}$)[A-Z_][A-Z0-9_]*(\.[A-Z_][A-Z0-9_]*)*$/;
  const hmiPairsOk = (a) => (Array.isArray(a) ? a.filter((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'string' && HMI_NAME.test(n))).slice(-60) : []);
  let atHmiPairs = [];
  try { atHmiPairs = hmiPairsOk(JSON.parse(store.get(K_NOMS) || '[]')); } catch (e) { /* illisible : on repart de rien */ }
  function hmiNote(pairs) { atHmiPairs = hmiPairsOk(atHmiPairs.concat(pairs)); store.set(K_NOMS, atHmiPairs.length ? JSON.stringify(atHmiPairs) : ''); }
  // Seuls les éléments dont la variable a disparu du programme suivent, vers un nom qui y existe : un renommage annulé
  // dans l'atelier, ou fait en plusieurs fois, retombe donc juste.
  function atHmiFollow() {
    const pairs = atHmiPairs; atHmiPairs = []; store.set(K_NOMS, '');
    if (!pairs.length) return;
    if (DET) { detPost({ t: 'noms', p: pairs }); return; } // l'usine est dans la fenêtre principale
    if (!hmiAny(scene.hmi)) return;
    const all = new Set(hmiVars(false, '')); let n = 0;
    scene.hmi.i.concat(scene.hmi.a).forEach((x) => {
      if (all.has(x.v)) return;
      const seen = [x.v];
      for (let k = 0; k < seen.length && seen.length < 200; k++) {
        if (all.has(seen[k])) { x.v = seen[k]; n++; return; }
        for (let j = pairs.length - 1; j >= 0; j--) { const v = hmiMove(seen[k], pairs[j]); if (seen.indexOf(v) < 0) seen.push(v); }
      }
    });
    if (n) sync();
  }
