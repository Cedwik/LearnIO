  // ---------- Historique du programme : les 20 derniers programmes chargés ----------
  const K_HIST = 'learnio.historique.v1', HIST_MAX = 20, HIST_CHARS = 1200000;
  var progHist = (() => { // « var » : compile() peut l'appeler avant que ce morceau soit lu
    try {
      const a = JSON.parse(store.get(K_HIST) || '[]');
      return Array.isArray(a) ? a.filter((h) => h && typeof h.t === 'string' && h.t.length <= PROG_MAX && typeof h.d === 'string' && h.d.length <= 40).slice(0, HIST_MAX) : [];
    } catch (e) { return []; }
  })();
  // Appelé après chaque chargement réussi
  function histPush(text) {
    if (!progHist) return;
    if (progHist.length && progHist[0].t === text) return;
    progHist.unshift({ t: text, d: new Date().toISOString() });
    if (progHist.length > HIST_MAX) progHist.length = HIST_MAX;
    // De gros programmes rempliraient à eux seuls la mémoire du navigateur, et le programme en cours ne s'enregistrerait plus
    while (progHist.length > 1 && progHist.reduce((n, h) => n + h.t.length, 0) > HIST_CHARS) progHist.pop();
    // Si le navigateur manque de place, on garde moins de versions plutôt que rien
    while (progHist.length) { try { localStorage.setItem(K_HIST, JSON.stringify(progHist)); break; } catch (e) { progHist.pop(); } }
    if (!$('histBox').hidden) renderHist();
  }
  // Différences ligne par ligne (plus longue sous-suite commune), bornée pour rester rapide
  function lineDiff(a, b) {
    const A = a.split('\n').slice(0, 600), B = b.split('\n').slice(0, 600), n = A.length, m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out2 = []; let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out2.push([' ', A[i]]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) out2.push(['-', A[i++]]);
      else out2.push(['+', B[j++]]);
    }
    while (i < n) out2.push(['-', A[i++]]);
    while (j < m) out2.push(['+', B[j++]]);
    return out2;
  }
  function renderHist() {
    const ul = $('histList'); ul.textContent = '';
    if (!progHist.length) { ul.appendChild(mk('li', 'sub', 'Aucun programme chargé pour l\'instant.')); return; }
    progHist.forEach((h, k) => {
      const li = mk('li'), first = (h.t.split('\n').find((l) => l.trim()) || '').trim().slice(0, 60);
      const head = mk('div', 'histhead');
      head.append(mk('b', null, fmtDate(h.d) + (k === 0 ? ' · en cours' : '')), mk('span', 'sub mono', first));
      const acts = mk('div', 'row');
      const see = mk('button', null, 'Différences avec le programme affiché');
      const box = mk('pre', 'diff mono'); box.hidden = true;
      see.addEventListener('click', () => {
        if (!box.hidden) { box.hidden = true; return; }
        box.textContent = ''; let changed = 0;
        lineDiff(h.t, src.value).forEach(([s, l]) => { if (s !== ' ') changed++; const sp = mk('span', s === '+' ? 'add' : s === '-' ? 'del' : null, s + ' ' + l + '\n'); box.appendChild(sp); });
        if (!changed) box.textContent = 'Identique au programme affiché.';
        box.hidden = false;
      });
      acts.appendChild(see);
      if (k > 0) {
        const back = mk('button', null, 'Revenir à cette version');
        twoStep(back, 'Revenir à cette version', 'Confirmer : remplacer le programme', () => { src.value = h.t; compile(true); $('loadMsg').scrollIntoView({ block: 'center' }); });
        acts.appendChild(back);
      }
      li.append(head, acts, box); ul.appendChild(li);
    });
  }
  $('histBtn').addEventListener('click', () => { const b = $('histBox'); b.hidden = !b.hidden; $('histBtn').setAttribute('aria-expanded', String(!b.hidden)); if (!b.hidden) renderHist(); });

