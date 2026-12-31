  // ---------- Tables des variables ----------
  let rows = [];
  const KIND_TXT = { bal: 'Balance : poids en grammes', code: 'Lecteur de code : 1 à 3, 0 sans caisse', lbas: 'Ascenseur en bas', lhaut: 'Ascenseur en haut', ta: 'Table tournante en position A', tb: 'Table tournante en position B',
    pfull: 'Palette pleine (4 caisses)', pn: 'Caisses sur la palette', lm: "Bande de l'ascenseur", lup: "Monter l'ascenseur (0 : descendre)", tm: 'Bande de la table tournante', trot: 'Tourner en position B (0 : position A)', pevac: 'Évacuer la palette', srcon: 'Autoriser les arrivées de caisses', tnb: 'Sonde de niveau bas (10 %)', tnh: 'Sonde de niveau haut (90 %)', tniv: 'Niveau mesuré : 0 à 27648 pour vide à plein', tve: "Vanne d'entrée", tvs: 'Vanne de sortie', tp: 'Pompe de vidange', las: 'Laser de distance : 0 à 27648 pour 0 à 5 m', pot: 'Potentiomètre : 0 à 27648', detat: "Mot d'état du variateur", dvit: 'Vitesse réelle : 16384 = 100 %',
    dcmd: 'Mot de commande du variateur', dcons: 'Consigne de vitesse : 16384 = 100 %', disp: 'Afficheur du pupitre', rentre: 'Vérin rentré', sorti: 'Vérin sorti à fond', btn: 'Bouton du pupitre', motor: 'Moteur de convoyeur', push: 'Sortir le vérin', stop: 'Lever la butée', lamp: 'Voyant du pupitre',
    aru: "Arrêt d'urgence (contact à ouverture : 1 au repos, 0 enfoncé)", door: 'Porte de sécurité (1 fermée, 0 ouverte)', immat: 'Barrière immatérielle (1 libre, 0 franchie)', dlock: 'Déverrouiller la porte (à 1, elle peut s\'ouvrir)', div: "Pivoter l'aiguillage (la caisse part sur le côté)", col: 'Couleur : 0 rien, 1 rouge, 2 vert, 3 bleu, 4 sans couleur', lflr: "Ascenseur arrêté à cet étage", ldn: "Descendre l'ascenseur (avec MONTE : aucun ou les deux = frein serré)",
    kr: 'Colonne lumineuse : rouge', ko: 'Colonne lumineuse : orange', kv: 'Colonne lumineuse : verte', ks: 'Colonne lumineuse : sonnerie' };
  // Petit bouton ✎ qui ouvre un champ pour renommer, sous la ligne.
  function renameBtn(cur, label, apply) {
    const b2 = mk('button', 'ic ren', '✎'); b2.setAttribute('aria-label', label); b2.title = label;
    b2.addEventListener('click', () => {
      const row = b2.closest('.io'), old = row.nextElementSibling;
      if (old && old.classList.contains('renbox')) { old.remove(); return; }
      const box = mk('div', 'renbox'), inp = mk('input', 'mono'), ok = mk('button', 'primary', 'Renommer'), msg = mk('p', 'sub');
      inp.type = 'text'; inp.maxLength = 24; inp.value = cur; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('autocapitalize', 'characters'); inp.setAttribute('aria-label', label);
      const say = (t, bad) => { msg.textContent = t; msg.className = bad ? 'err' : 'okmsg'; };
      // La table est reconstruite après un renommage : en cas de refus, on rouvre le champ sur la nouvelle ligne avec le message.
      const go = () => {
        const typed = inp.value;
        apply(typed, (t, bad) => {
          if (!bad) { box.remove(); $('varMsg').textContent = t; $('varMsg').className = 'okmsg'; return; }
          if (box.isConnected) { say(t, true); return; }
          const again = Array.from(document.querySelectorAll('#tab-vars .io')).find((r) => { const bb = r.querySelector('b'); return bb && bb.textContent === b2.closest('.io').querySelector('b').textContent; });
          const btn = again && again.querySelector('button.ren');
          if (!btn) { $('varMsg').textContent = t; $('varMsg').className = 'err'; return; }
          btn.click();
          const nb = again.nextElementSibling;
          if (nb && nb.classList.contains('renbox')) { nb.querySelector('input').value = typed; const m2 = nb.querySelector('p'); m2.textContent = t; m2.className = 'err'; }
        });
      };
      ok.addEventListener('click', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') box.remove(); });
      box.append(inp, ok, msg); row.after(box); inp.focus(); inp.select();
    });
    return b2;
  }
  // Commentaires des variables (table des mémentos, comme dans TIA) : gardés dans ce navigateur, revérifiés à la lecture.
  function cmtField(name) {
    const inp = mk('input', 'cmt'); inp.type = 'text'; inp.maxLength = 80; inp.value = comments[name] || ''; inp.placeholder = 'commentaire…'; inp.autocomplete = 'off';
    inp.setAttribute('aria-label', 'Commentaire de ' + name);
    inp.addEventListener('change', () => { const v = okCmt(inp.value); inp.value = v; if (v) comments[name] = v; else delete comments[name]; store.set(K_CMT, JSON.stringify(comments)); });
    return inp;
  }
  function buildTables() {
    $('ins').textContent = ''; $('outs').textContent = ''; rows = [];
    let ki = 0, kq = 0, wi = 0, wq = 0, kd = 0;
    $('drives').textContent = '';
    IO.forEach((v, i) => {
      // Adresses façon Siemens : bits %I0.0, %Q0.0 ; mots %IW64, %QW64 et suivants
      let addr;
      if (v.int) { const k = v.input ? wi++ : wq++; addr = (v.input ? '%IW' : '%QW') + (64 + 2 * k); }
      else { const k = v.input ? ki++ : kq++; addr = (v.input ? '%I' : '%Q') + (k >> 3) + '.' + (k & 7); }
      if (v.kind === 'dcmd') {
        const k = kd++, nm = v.name.replace(/_CMD$/, '');
        const b = mk('button', null, 'Mettre ' + nm + ' en défaut');
        b.addEventListener('click', () => X.drive_trip(k));
        $('drives').appendChild(b);
      }
      const part = scene.parts[v.part];
      const desc = v.kind === 'sens' ? (part ? sensName(part) : 'Capteur optique') : KIND_TXT[v.kind] || '';
      const row = mk('div', 'io'), nm = mk('div', 'nm');
      nm.append(mk('b', 'mono', v.name), mk('small', null, addr + ' · ' + desc), cmtField(v.name));
      const owner = scene.parts[v.part];
      if (owner && owner.name) row.appendChild(renameBtn(owner.name, v.name !== owner.name ? v.name + ' vient de ' + owner.name + ' : renommer ' + owner.name : 'Renommer ' + v.name, (nv, say) => renamePart(v.part, nv, say)));
      if (v.int) { // un mot : valeur affichée en clair, forçage par saisie
        row.classList.add('w');
        const val = mk('span', 'valw mono', '0');
        const inp = mk('input', 'mono'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 6; inp.placeholder = 'valeur';
        inp.setAttribute('aria-label', 'Valeur à forcer pour ' + v.name);
        const bt = mk('button', null, 'Forcer'); bt.setAttribute('aria-pressed', 'false');
        const apply = (on) => { const n = parseInt(inp.value, 10); if (on && !(n >= -32768 && n <= 65535)) { inp.value = ''; return; } X.set_force_int(i, on ? 1 : 0, on ? n : 0); };
        bt.addEventListener('click', () => apply(bt.getAttribute('aria-pressed') !== 'true'));
        inp.addEventListener('change', () => { if (bt.getAttribute('aria-pressed') === 'true') apply(true); });
        const f = mk('div', 'forcew'); f.append(inp, bt);
        row.append(nm, val, f);
        $(v.input ? 'ins' : 'outs').appendChild(row);
        rows.push({ val, int: true, bt, hex: v.kind === 'dcmd' || v.kind === 'detat' });
        return;
      }
      const val = mk('span', 'val mono', '0');
      const f = mk('div', 'force'); f.setAttribute('role', 'group'); f.setAttribute('aria-label', 'Forçage de ' + v.name);
      const fb = ['—', '0', '1'].map((t, m) => {
        const bt = mk('button', 'mono', t);
        bt.setAttribute('aria-label', m === 0 ? 'Ne pas forcer ' + v.name : 'Forcer ' + v.name + ' à ' + t);
        bt.addEventListener('click', () => X.set_force(i, m));
        f.appendChild(bt); return bt;
      });
      row.append(nm, val, f);
      $(v.input ? 'ins' : 'outs').appendChild(row);
      rows.push({ val, fb });
    });
    const fg = $('fGuess'); fg.textContent = '';
    IO.forEach((d, i) => { if (FTXT[d.kind]) { const o = mk('option', null, (d.kind === 'dcmd' ? d.name.replace(/_CMD$/, '') + ' (variateur)' : d.name + ' (' + (KIND_TXT[d.kind] || 'capteur').toLowerCase() + ')')); o.value = String(i); fg.appendChild(o); } });
    $('drivesBox').hidden = !$('drives').childElementCount;
    for (const id of ['ins', 'outs']) if (!$(id).childElementCount) $(id).appendChild(mk('p', 'sub', 'Aucune pour le moment.'));
  }

  // ---------- Pupitre ----------
  let lamps = [], arus = [];
  // Bouton à impulsion : à 1 tant qu'on le tient (pupitre et écran opérateur). put(1 ou 0) transmet au cœur.
  function holdButton(b, put) {
    let t0 = 0, timer = 0, held = false;
    const down = () => { if (held || b.disabled) return; held = true; clearTimeout(timer); t0 = performance.now(); put(1); b.classList.add('down'); };
    const up = () => {
      if (!held) return; held = false;
      // Un appui très bref reste visible au moins 150 ms, pour que l'automate le voie.
      timer = setTimeout(() => { put(0); b.classList.remove('down'); }, Math.max(0, 150 - (performance.now() - t0)));
    };
    b.addEventListener('pointerdown', (e) => { try { b.setPointerCapture(e.pointerId); } catch (x) { /* sans capture */ } down(); });
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); down(); } });
    b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
    b.addEventListener('blur', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const COLORS = ['vert', 'rouge', 'jaune', 'bleu', 'blanc'];
  const okColor = (c) => (COLORS.includes(c) ? c : 'blanc');
  const potVals = {};
  let disps = [];
  // Panneau des arrivées de caisses (en simulation) : réglages en marche, compteur, bouton « une caisse ».
  let srcCounts = [];
  function buildSrcPanel() {
    const box = $('srcPanel'); box.textContent = ''; srcCounts = [];
    const srcs = scene.parts.filter((q) => q.t === 'src');
    box.hidden = !srcs.length;
    if (!srcs.length) return;
    const det = mk('details'); det.open = store.get('learnio.arrivees.ouvert') === '1';
    det.addEventListener('toggle', () => store.set('learnio.arrivees.ouvert', det.open ? '1' : '0'));
    const sm = mk('summary', null, srcs.length > 1 ? 'Arrivées de caisses (' + srcs.length + ')' : 'Arrivée de caisses'); det.appendChild(sm);
    srcs.forEach((p, k) => {
      const card = mk('div', 'srccard'), head = mk('div', 'row');
      const cnt = mk('span', 'sub mono', '0 sortie'); srcCounts.push(cnt);
      const one = mk('button', null, 'Une caisse'); one.dataset.src = 'drop'; one.setAttribute('aria-label', 'Faire tomber une caisse, arrivée ' + (k + 1));
      // La caisse demandée tombe dès que la place est libre devant l'arrivée : si rien ne tombe tout de suite, on le dit
      // (sinon le bouton semblerait mort). Lecture seule de l'état : combien de caisses, et combien près de l'arrivée.
      const say = mk('p', 'sub'); say.setAttribute('role', 'status'); say.hidden = true;
      const boxes = () => { const st2 = state(), nb = Math.min(24, Math.round(st2[5])); let near = 0; for (let b = 0; b < nb; b++) { const o = ST.BOXES + b * ST.BF; if (Math.hypot(st2[o] - p.x, st2[o + 1] - p.y) < 1.4) near++; } return [nb, near]; };
      one.addEventListener('click', () => {
        const [n0, c0] = boxes(); X.drop_box(k); say.hidden = true;
        setTimeout(() => {
          if (!say.isConnected) return;
          const [n1, c1] = boxes(); if (n1 > n0 || c1 > c0) return;
          say.textContent = paused ? 'Simulation en pause : la caisse tombera à la reprise.' : document.querySelector('.aru.down') ? 'Arrêt d\'urgence enfoncé ou porte ouverte : la caisse tombera quand la puissance reviendra.' : n1 >= 24 ? 'Il y a déjà 24 caisses dans l\'usine : la caisse tombera quand l\'une d\'elles sera sortie.' : 'Pas de place devant l\'arrivée pour l\'instant : la caisse tombera dès qu\'elle se libère.';
          say.hidden = false;
        }, 450);
      });
      head.append(mk('b', null, 'Arrivée ' + (k + 1) + ' · ' + ({ carton: 'carton', metal: 'métal', mix: 'mélange' }[p.kind] || '') + (p.name ? ' · commandée par ' + p.name : '')), cnt, one);
      card.append(head, say);
      srcControls(card, p, k, false);
      det.appendChild(card);
    });
    box.appendChild(det);
  }
  // Libellé du bouton d'une porte ou d'une barrière immatérielle sur le pupitre.
  const DOOR_TXT = (p, open, locked) => (p.kind === 'immat' ? (open ? 'Barrière franchie' : 'Barrière libre') : open ? 'Porte ouverte' : p.kind === 'verrou' && locked ? 'Porte verrouillée' : 'Porte fermée');
  // Porte verrouillée : le bouton dit non (il tremble un instant) au lieu de ne rien faire.
  let sayTimer = 0, sayFor = null; // sayFor : le bouton de porte dont parle le message du pupitre
  function flash(b, name) {
    b.classList.remove('refus'); void b.offsetWidth; b.classList.add('refus');
    const s = $('deskSay'); s.textContent = name + ' est verrouillée. Elle se libère quand le programme met ' + name + '_DEV à 1.'; s.hidden = false;
    sayFor = b; clearTimeout(sayTimer); sayTimer = setTimeout(() => { s.hidden = true; sayFor = null; }, 5000);
  }
  function buildDesk() {
    $('deskBtns').textContent = ''; $('deskLamps').textContent = ''; lamps = []; disps = []; arus = []; $('deskSay').hidden = true; sayFor = null;
    let nb = 0, np = 0;
    scene.parts.forEach((p) => {
      if (p.t === 'door') {
        // Porte de sécurité : un appui l'ouvre, un autre la referme (comme si on entrait dans la zone).
        // Barrière immatérielle : un appui la franchit, un autre la libère. Porte à verrou : le cœur refuse de l'ouvrir tant qu'elle est verrouillée.
        const k = nb++, box = mk('div', 'pb wide'), b = mk('button', 'door', DOOR_TXT(p, false, true)); // wide : le bouton de porte est plus large que les autres
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => {
          const open = b.classList.contains('down');
          if (!open && b.classList.contains('locked')) { flash(b, p.name); return; }
          X.set_button(k, open ? 0 : 1);
        });
        box.append(b, mk('span', 'mono', p.name)); $('deskBtns').appendChild(box);
        arus.push({ el: b, i: ioIndex(p.name), door: p });
      } else if (p.t === 'aru') {
        // Arrêt d'urgence coup de poing : un appui l'enfonce et il y reste ; un second appui le réarme (on le tire).
        const k = nb++, box = mk('div', 'pb'), b = mk('button', 'aru');
        b.setAttribute('aria-label', "Arrêt d'urgence " + p.name + ' : appuyer pour enfoncer, appuyer encore pour réarmer');
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => X.set_button(k, b.classList.contains('down') ? 0 : 1));
        box.append(b, mk('span', 'mono', p.name)); $('deskBtns').appendChild(box);
        arus.push({ el: b, i: ioIndex(p.name) });
      } else if (p.t === 'btn') {
        const box = mk('div', 'pb'), b = mk('button', 'push c-' + okColor(p.color));
        b.setAttribute('aria-label', 'Bouton ' + p.name);
        const k = nb++; holdButton(b, (on) => X.set_button(k, on));
        box.append(b, mk('span', 'mono', p.name)); $('deskBtns').appendChild(box);
      } else if (p.t === 'lamp') {
        const box = mk('div', 'pb'), l = mk('div', 'lamp c-' + okColor(p.color));
        box.append(l, mk('span', 'mono', p.name)); $('deskLamps').appendChild(box);
        lamps.push({ el: l, i: ioIndex(p.name) });
      } else if (p.t === 'pot') {
        const k = np++, box = mk('div', 'potbox'), sl = mk('input'), lab = mk('span', 'mono');
        sl.type = 'range'; sl.min = '0'; sl.max = '27648'; sl.step = '1';
        sl.value = String(potVals[p.name] != null ? potVals[p.name] : 13824);
        sl.setAttribute('aria-label', 'Potentiomètre ' + p.name);
        const set = () => { const v = Math.max(0, Math.min(27648, parseInt(sl.value, 10) || 0)); potVals[p.name] = v; X.set_analog(k, v); lab.textContent = p.name + ' ' + Math.round(v / 276.48) + ' %'; };
        sl.addEventListener('input', set); set();
        box.append(sl, lab); $('deskBtns').appendChild(box);
      } else if (p.t === 'disp') {
        const box = mk('div', 'pb'), d = mk('div', 'dispv mono', '0');
        box.append(d, mk('span', 'mono', p.name)); $('deskLamps').appendChild(box);
        disps.push({ el: d, i: ioIndex(p.name) });
      }
    });
    if (scene.parts.some((p) => p.t === 'light')) { const box = mk('div', 'pb'); box.append(soundBtn(), mk('span', null, 'Sonnerie')); $('deskLamps').appendChild(box); }
  }
  function buildDeskList() {
    const box = $('deskList'); box.textContent = '';
    scene.parts.forEach((p, i) => {
      if (p.x != null) return;
      const row = mk('div', 'row');
      row.appendChild(mk('span', null, { btn: 'Bouton', lamp: 'Voyant', pot: 'Potentiomètre', disp: 'Afficheur', aru: "Arrêt d'urgence" }[p.t] || ''));
      const cs = mk('select'); cs.setAttribute('aria-label', 'Couleur');
      COLORS.forEach((c) => { const o = mk('option', null, c); o.value = c; cs.appendChild(o); });
      cs.value = okColor(p.color);
      cs.hidden = p.t !== 'btn' && p.t !== 'lamp';
      cs.addEventListener('change', () => edit(() => { scene.parts[i].color = cs.value; }));
      const inp = mk('input', 'mono'); inp.type = 'text'; inp.maxLength = 20; inp.value = p.name; inp.spellcheck = false;
      inp.setAttribute('aria-label', 'Nom'); inp.setAttribute('autocapitalize', 'characters'); inp.setAttribute('autocomplete', 'off');
      inp.addEventListener('change', () => { if (!renamePart(i, inp.value, edMsg)) inp.value = scene.parts[i] ? scene.parts[i].name : inp.value; });
      const del = mk('button', 'danger', 'Supprimer');
      del.addEventListener('click', () => edit(() => { scene.parts.splice(i, 1); sel = -1; }));
      row.append(cs, inp, del); box.appendChild(row);
    });
    if (!box.childElementCount) box.appendChild(mk('p', 'sub', 'Le pupitre est vide.'));
  }

