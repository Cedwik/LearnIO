  // ---------- Rangement du panneau de droite ----------
  // Les cadres (Modèles, Mes créations, Automate simulé, Programme et onglets) se replient sur leur nom
  // et se rangent dans l'ordre voulu ; les boutons d'onglets aussi. Tout est gardé dans ce navigateur.
  const K_BLK = 'learnio.panneau.ordre.v2', K_BLK1 = 'learnio.panneau.ordre', K_FOLD = 'learnio.panneau.replies', K_TABORD = 'learnio.onglets.ordre', K_TABLINE = 'learnio.onglets.ligne';
  // Ordre de départ : RUN et STOP d'abord (juste sous le pupitre sur un téléphone), puis les modèles, le programme, les créations
  const BLK_IDS = ['plc', 'mod', 'prog', 'crea'];
  const readList = (k, allowed) => { try { const a2 = JSON.parse(store.get(k) || '[]'); return Array.isArray(a2) ? a2.filter((x, i) => allowed.indexOf(x) >= 0 && a2.indexOf(x) === i) : []; } catch (e) { return []; } };
  let blkOrder = readList(K_BLK, BLK_IDS);
  // Un ordre choisi avant la 0.23.2 est gardé ; l'ancien ordre de départ (Modèles, Mes créations, Automate, Programme) laisse place au nouveau
  if (!blkOrder.length) { const old = readList(K_BLK1, BLK_IDS); if (old.length && old.join() !== 'mod,crea,plc,prog') blkOrder = old; }
  BLK_IDS.forEach((id) => { if (blkOrder.indexOf(id) < 0) blkOrder.push(id); });
  let blkFold = readList(K_FOLD, BLK_IDS);
  // Glisser à la souris : appuyer, déplacer de quelques pixels, lâcher sur un autre élément du même groupe.
  // Le clic qui suit un glissement est ignoré (le bouton n'est pas « cliqué » par erreur).
  function mouseSort(el, pick, onDrop) {
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY; let moving = false, over = null;
      const mv = (ev) => {
        if (!moving && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) { moving = true; el.classList.add('dragging'); document.body.style.cursor = 'grabbing'; }
        if (!moving) return;
        const t = pick(document.elementFromPoint(ev.clientX, ev.clientY));
        if (over && over !== t) over.classList.remove('over');
        over = t && t !== el ? t : null; if (over) over.classList.add('over');
      };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        el.classList.remove('dragging'); document.body.style.cursor = '';
        if (over) over.classList.remove('over');
        if (!moving) return;
        const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        document.addEventListener('click', eat, true); setTimeout(() => document.removeEventListener('click', eat, true), 0);
        if (over) onDrop(over);
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
  }
  const blkEl = (id) => document.querySelector('.right [data-blk="' + id + '"]');
  document.querySelectorAll('.right > [id^="tab-"]').forEach((c) => c.classList.add('inprog'));
  $('fsDeskSlot').style.order = '-100';
  function applyBlocks() {
    blkOrder.forEach((id, k) => {
      const el = blkEl(id); if (!el) return;
      el.style.order = String(k * 10);
      if (id === 'prog') document.querySelectorAll('.right > .inprog').forEach((x) => { x.style.order = String(k * 10); });
      const folded = !DET && blkFold.indexOf(id) >= 0;
      if (id === 'prog') document.body.classList.toggle('blkfold-prog', folded); else el.classList.toggle('folded', folded);
      if (id === 'prog') el.classList.toggle('folded', folded);
      const f = el.querySelector('.blkfold'); if (f) f.setAttribute('aria-expanded', String(!folded));
      const up = el.querySelector('.mv.up'), dn = el.querySelector('.mv.dn');
      if (up) up.disabled = k === 0; if (dn) dn.disabled = k === blkOrder.length - 1;
    });
  }
  const saveBlocks = () => { store.set(K_BLK, JSON.stringify(blkOrder)); store.set(K_FOLD, JSON.stringify(blkFold)); applyBlocks(); };
  BLK_IDS.forEach((id) => {
    const el = blkEl(id); if (!el) return;
    const h2 = el.querySelector(':scope > h2'), title = h2 ? h2.textContent : id;
    const head = mk('div', 'blkhead'), fold = mk('button', 'blkfold'), arr = mk('span', 'arr', '▾');
    fold.setAttribute('aria-label', 'Replier ou déplier ' + title);
    if (h2) { fold.append(arr, h2); } else fold.append(arr, mk('h2', null, title));
    const up = mk('button', 'mv up', '↑'), dn = mk('button', 'mv dn', '↓');
    up.setAttribute('aria-label', 'Monter ' + title); dn.setAttribute('aria-label', 'Descendre ' + title);
    head.append(fold, up, dn);
    el.insertBefore(head, el.firstChild);
    fold.addEventListener('click', () => { const k = blkFold.indexOf(id); if (k >= 0) blkFold.splice(k, 1); else blkFold.push(id); saveBlocks(); });
    const move = (d) => { const k = blkOrder.indexOf(id), j = k + d; if (j < 0 || j >= blkOrder.length) return; blkOrder.splice(j, 0, blkOrder.splice(k, 1)[0]); saveBlocks(); };
    up.addEventListener('click', () => move(-1)); dn.addEventListener('click', () => move(1));
    // À la souris : glisser le titre d'un cadre sur un autre pour le placer avant lui
    mouseSort(head, (t) => (t ? t.closest('.right .blkhead') : null), (tgt) => {
      const to = tgt.parentNode.dataset.blk || (tgt.closest('[data-blk]') || {}).dataset.blk;
      if (!to || to === id) return;
      blkOrder.splice(blkOrder.indexOf(id), 1); blkOrder.splice(blkOrder.indexOf(to), 0, id); saveBlocks();
    });
  });
  applyBlocks();

  // Boutons d'onglets : ordre, une seule ligne, et mode « Ranger » (◀ ▶ sur chaque bouton, pratique au doigt)
  const tabBar = document.querySelector('.tabs');
  const tabBtn = (t) => tabBar.querySelector('button[data-tab="' + t + '"]');
  let tabOrder = readList(K_TABORD, TABS); TABS.forEach((t) => { if (tabOrder.indexOf(t) < 0) tabOrder.push(t); });
  function applyTabs() {
    tabOrder.forEach((t) => { const b = tabBtn(t); if (b) tabBar.appendChild(b); });
    const line = store.get(K_TABLINE) === '1';
    tabBar.classList.toggle('line', line);
    $('tabGrid').setAttribute('aria-pressed', String(!line)); $('tabLine').setAttribute('aria-pressed', String(line));
  }
  const saveTabs = () => { store.set(K_TABORD, JSON.stringify(tabOrder)); applyTabs(); };
  TABS.forEach((t) => {
    const b = tabBtn(t); if (!b) return;
    const name = b.textContent;
    const l = mk('span', 'tmv', '◀'), r = mk('span', 'tmv', '▶');
    l.setAttribute('aria-hidden', 'true'); r.setAttribute('aria-hidden', 'true');
    b.insertBefore(l, b.firstChild); b.appendChild(r);
    const move = (d, e) => { e.stopPropagation(); e.preventDefault(); const k = tabOrder.indexOf(t), j = k + d; if (j < 0 || j >= tabOrder.length) return; tabOrder.splice(j, 0, tabOrder.splice(k, 1)[0]); saveTabs(); };
    l.addEventListener('click', (e) => move(-1, e)); r.addEventListener('click', (e) => move(1, e));
    b.title = name;
    mouseSort(b, (x) => (x ? x.closest('.tabs button') : null), (tgt) => {
      const to = tgt.dataset.tab; if (!to || to === t) return;
      tabOrder.splice(tabOrder.indexOf(t), 1); tabOrder.splice(tabOrder.indexOf(to), 0, t); saveTabs();
    });
  });
  $('tabGrid').addEventListener('click', () => { store.set(K_TABLINE, '0'); applyTabs(); });
  $('tabLine').addEventListener('click', () => { store.set(K_TABLINE, '1'); applyTabs(); });
  $('tabSort').addEventListener('click', () => { const on = !tabBar.classList.contains('sorting'); tabBar.classList.toggle('sorting', on); $('tabSort').setAttribute('aria-pressed', String(on)); $('tabSort').textContent = on ? 'Terminé' : 'Ranger'; });
  applyTabs();

