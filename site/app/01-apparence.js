  // ---------- Thèmes : trois visages au choix (Pupitre, Folio, Atelier). Voir DESIGN.md ----------
  // Le thème est gardé dans ce navigateur. docs/theme.js le met avant le premier affichage ; ici on le relit et on le vérifie.
  const K_THEME = 'learnio.theme.v1';
  const THEMES = [['pupitre', 'Pupitre'], ['folio', 'Folio (clair)'], ['atelier', 'Atelier']];
  const okTheme = (t) => (THEMES.some((x) => x[0] === t) ? t : 'pupitre');
  let theme = okTheme(store.get(K_THEME) || document.documentElement.dataset.theme);
  document.documentElement.dataset.theme = theme;
  // Le plan 2D garde ses couleurs d'origine dans le code ; chaque thème les traduit ici selon leur rôle (remplissage,
  // trait ou texte). Pupitre : aucune traduction. Atelier : le sol et les étiquettes. Folio : tout, comme un dessin à l'encre.
  const PAL_EXACT = {
    pupitre: { fill: {}, stroke: {}, text: {} },
    folio: { fill: { '#1b2027': '#ffffff', '#4ccb7f': '#0a7d44', '#ff6b5e': '#c0392b' }, stroke: { '#4ccb7f': '#0a7d44', '#ff6b5e': '#c0392b', '#e0584c': '#c0392b' }, text: {} },
    atelier: { fill: { '#1b2027': '#d8d6cf', '#232a33': '#16181a' }, stroke: { '#2c333d': '#b3afa4', '#313a46': '#c2beb3', '#222932': '#c8c5bb' }, text: { '#e6e9ed': '#f2b705' } },
  };
  function folioColor(c, role) {
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) return c;
    const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    let h = 0;
    if (d) { h = (mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; if (h < 0) h += 360; }
    const hsl = (hh, ss, ll) => 'hsl(' + Math.round(hh) + ',' + Math.round(ss * 100) + '%,' + Math.round(ll * 100) + '%)';
    if (s < 0.35) { // gris et gris bleutés : la feuille s'inverse (le sombre devient papier, le clair devient encre)
      if (role === 'text') return l > 0.5 ? '#14263a' : '#ffffff';
      if (role === 'stroke') return l < 0.1 || l > 0.5 ? '#14263a' : hsl(210, 0.22, Math.max(0.3, Math.min(0.8, 0.95 - 1.5 * l)));
      return hsl(210, 0.16, 1 - 0.4 * l);
    }
    // Couleurs franches : même teinte, assez foncée pour se lire sur du blanc
    return role === 'fill' ? hsl(h, Math.min(s, 0.75), Math.min(l, 0.6)) : hsl(h, Math.min(s, 0.8), Math.min(l, 0.4));
  }
  const palCache = new Map();
  function palette(c, role) {
    if (theme === 'pupitre' || typeof c !== 'string') return c;
    const k = role + c;
    let v = palCache.get(k);
    if (v === undefined) {
      const lc = c.toLowerCase();
      v = PAL_EXACT[theme][role][lc] || (role === 'text' && PAL_EXACT[theme].fill[lc]) || (theme === 'folio' ? folioColor(lc, role) : c);
      palCache.set(k, v);
    }
    return v;
  }
  // Contexte de dessin « à thème » : il traduit les couleurs qu'on lui donne (remplissage, trait, et texte au moment d'écrire).
  function themed(ctx) {
    const fns = new Map(), raw = { fillStyle: '#000000', strokeStyle: '#000000' }, stack = [];
    return new Proxy(ctx, {
      get(t, k) {
        if (k === 'fillStyle' || k === 'strokeStyle') return raw[k];
        const v = t[k];
        if (typeof v !== 'function') return v;
        let f = fns.get(k);
        if (!f) {
          if (k === 'fillText') f = (...a) => { const keep = t.fillStyle; t.fillStyle = palette(raw.fillStyle, 'text'); t.fillText(...a); t.fillStyle = keep; };
          else if (k === 'save') f = () => { stack.push([raw.fillStyle, raw.strokeStyle]); t.save(); };
          else if (k === 'restore') f = () => { const s = stack.pop(); if (s) { raw.fillStyle = s[0]; raw.strokeStyle = s[1]; } t.restore(); };
          else f = v.bind(t);
          fns.set(k, f);
        }
        return f;
      },
      set(t, k, v) {
        if (k === 'fillStyle' || k === 'strokeStyle') { raw[k] = v; t[k] = palette(v, k === 'fillStyle' ? 'fill' : 'stroke'); } else t[k] = v;
        return true;
      },
    });
  }
  // Cartouche du thème Folio : ce que l'on sait de la scène, comme au bas d'un plan
  function cartouche() {
    $('ctSol').textContent = fnum(scene.w) + ' × ' + fnum(scene.h) + ' m';
    $('ctN').textContent = String(scene.parts.filter((p) => POSED(p)).length);
    $('ctVer').textContent = VERSION; $('ctMaj').textContent = BUILD;
  }
  function setTheme(t) {
    theme = okTheme(t);
    store.set(K_THEME, theme); document.documentElement.dataset.theme = theme; palCache.clear();
    $('themeSel').value = theme;
    const mc = document.querySelector('meta[name=theme-color]');
    if (mc) mc.setAttribute('content', theme === 'folio' ? '#f5f6f4' : theme === 'atelier' ? '#16181a' : '#1c2024');
    if (started) { cartouche(); layout(); } // la bordure de l'usine change de largeur selon le thème
  }
  THEMES.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; $('themeSel').appendChild(o); });
  $('themeSel').value = theme;
  $('themeSel').addEventListener('change', () => setTheme($('themeSel').value));
  // Thème changé dans une autre fenêtre du site (programmation détachée) : celle-ci suit
  window.addEventListener('storage', (e) => { if (e.key === K_THEME && okTheme(e.newValue) === e.newValue && e.newValue !== theme) setTheme(e.newValue); });
