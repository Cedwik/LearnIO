// Banc d'essai de Learn I/O (copie de contrôle faite par banc.sh, jamais publiée) : partie commune.
(function () {
  'use strict';
  const A = (window.__A = {});
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  A.ready = async () => { for (let i = 0; i < 400 && !window.__L; i++) await wait(50); return !!window.__L; };
  // Hasard reproductible
  A.rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const NB = 8, NL = 8;
  A.NB = NB; A.NL = NL;
  A.SCENE = 'learnio-scene 1\ngrid 12 8\n' + Array.from({ length: NB }, (_, i) => 'btn vert B' + i).join('\n') + '\npot P0\n'
    + Array.from({ length: NL }, (_, i) => 'lamp jaune L' + i).join('\n') + '\ndisp D0\n';
  A.init = (scene) => { const L = window.__L; L.pause(true); const e = L.setScene(scene || A.SCENE); return { err: e || '', io: L.io().map((d) => d.name + (d.input ? ':I' : ':Q') + (d.int ? 'W' : '')) }; };
  A.load = (text) => { const L = window.__L; L.src.value = text; const r = L.compile(true); return { ok: r[0], msg: r[1] }; };
  A.start = () => { const X = window.__L.X; X.reset(); for (let i = 0; i < 12; i++) X.set_button(i, 0); X.set_analog(0, 0); X.set_run(1); };
  A.btn = (i, v) => window.__L.X.set_button(i, v ? 1 : 0);
  A.pot = (v) => window.__L.X.set_analog(0, v);
  A.step = (n) => { const X = window.__L.X; for (let k = 0; k < (n || 1); k++) X.step(10); };
  A.vals = () => { const L = window.__L, V = L.watchValues(L.state()), o = {}; Object.keys(V).forEach((k) => { o[k] = V[k].v; }); return o; };
  A.err = () => { const L = window.__L; L.X.error_dump(); return L.out(); };
  A.write = (name, value) => { const L = window.__L; const r = L.send((n) => L.X.var_write(n, 0), name + '=' + value); return r; };
  A.scans = () => Math.round(window.__L.state()[2]);
  A.runErr = () => window.__L.state()[1] > 0.5;
})();
