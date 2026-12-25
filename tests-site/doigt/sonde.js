// Sonde des essais au doigt (chargée dans la copie d'essai seulement) : empreinte de la page, pour savoir si un geste a
// eu un effet. Rien ici ne modifie le site.
(() => {
  const log = [];
  window.__LOG = log;
  // effets hors de la page : presse-papiers, téléchargement, fenêtre, plein écran, impression, partage, choix de fichier
  const wrap = (obj, name, tag) => { try { const f = obj[name]; if (typeof f !== 'function') return; obj[name] = function (...a) { log.push(tag); try { return f.apply(this, a); } catch (e) { log.push(tag + ' erreur'); } }; } catch (e) { /* non modifiable */ } };
  if (navigator.clipboard) wrap(navigator.clipboard, 'writeText', 'presse-papiers');
  wrap(URL, 'createObjectURL', 'fichier');
  wrap(window, 'open', 'fenêtre'); wrap(window, 'print', 'impression');
  wrap(Element.prototype, 'requestFullscreen', 'plein écran'); wrap(document, 'exitFullscreen', 'plein écran');
  if (navigator.share) wrap(navigator, 'share', 'partage');
  const ic = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file') log.push('choix de fichier'); return ic.apply(this, arguments); };
  wrap(HTMLElement.prototype, 'showPicker', 'sélecteur');

  const key = (el) => {
    const p = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentNode) {
      if (e.id) { p.unshift('#' + e.id); break; }
      let n = 0; for (let s = e; s; s = s.previousElementSibling) n++;
      p.unshift(e.tagName.toLowerCase() + ':' + n);
    }
    return p.join('>');
  };
  window.__KEY = key;
  // Empreinte : chaque élément visible (texte propre, états), l'état interne, les défilements, le journal des effets
  window.__FP = () => {
    const o = {};
    const walk = (el) => {
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'DATALIST') return;
      const k = key(el);
      if (el.hidden || getComputedStyle(el).display === 'none') { o[k] = 'caché'; return; }
      if (tag === 'CANVAS') { o[k] = 'toile ' + el.clientWidth + 'x' + el.clientHeight; return; }
      let own = ''; for (const n of el.childNodes) if (n.nodeType === 3) own += n.nodeValue.trim() + ' ';
      let v = own.trim();
      for (const a of ['aria-pressed', 'aria-expanded', 'aria-selected', 'aria-checked', 'class', 'open', 'disabled', 'd', 'x', 'y', 'cx', 'cy', 'x1', 'y1', 'x2', 'y2', 'transform', 'width', 'height', 'style', 'data-k']) { const q = el.getAttribute(a); if (q != null) v += '|' + a + '=' + q; }
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') v += '|v=' + (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value);
      if (el.scrollTop || el.scrollLeft) v += '|défilé ' + Math.round(el.scrollLeft) + ',' + Math.round(el.scrollTop);
      o[k] = v;
      for (const c of el.children) walk(c);
    };
    walk(document.body);
    const D = window.__D || {};
    for (const n of Object.keys(D)) { try { o['~' + n] = String(D[n]()); } catch (e) { o['~' + n] = 'erreur'; } }
    const h3 = document.getElementById('scene3d');
    if (h3 && h3.learnioPos3d) { try { o['~cam3d'] = [h3.learnioPos3d(2, 2, 0), h3.learnioPos3d(6, 2, 0), h3.learnioPos3d(2, 5, 0)].map((p) => p.map((x) => Math.round(x)).join(',')).join(' '); } catch (e) { /* vue fermée */ } }
    o['~page'] = Math.round(scrollX) + ',' + Math.round(scrollY);
    o['~actif'] = document.activeElement ? key(document.activeElement) : '';
    o['~plein'] = document.fullscreenElement ? key(document.fullscreenElement) : '';
    try { let s = 0; const t = JSON.stringify(Object.keys(localStorage).sort().map((k2) => [k2, localStorage.getItem(k2)])); for (let i = 0; i < t.length; i++) s = (s * 31 + t.charCodeAt(i)) | 0; o['~stockage'] = String(s); } catch (e) { /* pas de stockage */ }
    o['~effets'] = log.join(',');
    return o;
  };
  // Les commandes à toucher sous une racine : visibles, actives
  window.__CTL = (roots) => {
    const out = [], seen = new Set();
    const sel = 'button, summary, select, input[type=checkbox], input[type=radio], input[type=range], input[type=button], a[href], [role=button], [role=tab], [role=switch]';
    for (const r of roots) for (const root of document.querySelectorAll(r)) for (const el of root.querySelectorAll(sel)) {
      if (seen.has(el)) continue; seen.add(el);
      const cs = getComputedStyle(el), b = el.getBoundingClientRect();
      if (el.disabled || cs.visibility === 'hidden' || cs.display === 'none' || b.width < 1 || b.height < 1) continue;
      let hid = false; for (let e = el; e && e.nodeType === 1; e = e.parentNode) { if (e.hidden || getComputedStyle(e).display === 'none') { hid = true; break; } }
      if (hid) continue;
      // dans un volet replié (details fermé) : pas à l'écran, sauf le titre du volet lui-même
      const d = el.closest('details:not([open])'); if (d && !(el.tagName === 'SUMMARY' && el.parentNode === d)) continue;
      const cur = el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') != null || el.classList.contains('cur');
      out.push({ cur, k: key(el), tag: el.tagName, type: el.type || '', txt: (el.getAttribute('aria-label') || el.textContent || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 40), w: Math.round(b.width), h: Math.round(b.height) });
    }
    return out;
  };
  window.__AT = (k) => { // élément désigné par sa clé
    let el = null;
    for (const p of k.split('>')) {
      if (p[0] === '#') el = document.getElementById(p.slice(1));
      else {
        const [t, n] = p.split(':');
        let c = (el || document.documentElement).firstElementChild;
        for (let i = 1; c && i < Number(n); i++) c = c.nextElementSibling;
        el = c && c.tagName.toLowerCase() === t ? c : null;
      }
      if (!el) return null;
    }
    return el;
  };
  // Prépare un toucher : amène l'élément à l'écran et rend son centre, et ce qui le recouvre le cas échéant
  window.__AIM = (k) => {
    const el = window.__AT(k); if (!el) return { gone: true };
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { off: true, x, y };
    const top = document.elementFromPoint(x, y);
    const ok = top && (top === el || el.contains(top) || top.contains(el) || (top.closest('label') && top.closest('label').contains(el)));
    return { x, y, w: Math.round(b.width), h: Math.round(b.height), cover: ok ? '' : (top ? key(top) + ' « ' + (top.textContent || '').trim().slice(0, 30) + ' »' : 'rien') };
  };
})();
