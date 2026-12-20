// Vue 3D de Learn I/O (three.js, copié dans docs/vendor/three).
// Elle ne fait qu'afficher : elle lit la scène et l'état calculés par le cœur Rust, sans rien modifier.
// Une case = 1 m ; repère : X vers l'est, Z vers le sud, Y vers le haut ; le centre de la grille est à l'origine.
import * as THREE from './vendor/three/three.module.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';

const ROT = { E: 0, S: -Math.PI / 2, O: Math.PI, N: Math.PI / 2 };  // le modèle regarde vers +X
const DV = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] };
const BELT = 0.60;                          // dessus de la bande (REGLES.md)
const BOX_H = [0.24, 0.40, 0.58];           // petite, moyenne, grande
const BOX_W = 0.52;
const BEAM = { bas: 0.70, milieu: 0.92, haut: 1.09 };
const LV = { bas: 0, milieu: 1, haut: 2 }; // hauteur des faisceaux : entre les hauts de caisses
const MAX_BOXES = 24;
const SLATS = 4;               // lattes par case de convoyeur
const nameOf = (n) => THREE.PropertyBinding.sanitizeNodeName(n);

let api = null, host = null, renderer = null, scene3 = null, camera = null, controls = null;
let root = null, models = null, key = '', live = [], boxes = [], running = false, raf = 0, ro = null;
let layer = null, tags = [];  // étiquettes (noms des pièces), en HTML par-dessus la 3D
let card = null, picked = -1, pickAt = 0; // fiche de la pièce touchée
const ray = new THREE.Raycaster(), P2 = new THREE.Vector2();
const V3 = new THREE.Vector3();
const shared = {};

function mat(color, opts) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, metalness: 0.1 }, opts || {})); }
function geoBox(w, h, d) { const k = 'b' + w + ',' + h + ',' + d; return shared[k] || (shared[k] = new THREE.BoxGeometry(w, h, d)); }
function mesh(g, m, x, y, z) { const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); return o; }

async function loadModels(v) {
  const ld = new GLTFLoader(), q = '?v=' + encodeURIComponent(v);
  const [conv, verin, citerne] = await Promise.all(['convoyeur', 'verin', 'citerne'].map((n) => ld.loadAsync('modeles3d/' + n + '.glb' + q)));
  return { conv: conv.scene, verin: verin.scene, citerne: citerne.scene };
}

function setup() {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x14181d);
  host.appendChild(renderer.domElement);
  layer = document.createElement('div'); layer.className = 'l3d'; layer.setAttribute('aria-hidden', 'true'); host.appendChild(layer);
  renderer.domElement.setAttribute('aria-label', "Vue 3D de l'usine");
  renderer.domElement.setAttribute('role', 'img');
  scene3 = new THREE.Scene();
  scene3.add(new THREE.HemisphereLight(0xdfe8f2, 0x1a1f26, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(6, 10, 4); scene3.add(sun);
  camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.maxPolarAngle = Math.PI / 2 - 0.04; controls.minDistance = 1.5; controls.maxDistance = 60;
  ro = new ResizeObserver(resize); ro.observe(host);
  // Un clic (ou un toucher) sans glisser sur une pièce ouvre sa fiche ; glisser fait tourner la vue.
  card = document.createElement('div'); card.className = 'pick3d'; card.hidden = true; host.appendChild(card);
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), long = performance.now() - down.t;
    down = null;
    if (moved < 8 && long < 500) pick(e.clientX, e.clientY);
  });
}

// Pièce sous le doigt : la première pièce touchée par le rayon (les caisses n'en sont pas).
function pick(cx, cy) {
  const r = renderer.domElement.getBoundingClientRect();
  P2.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(P2, camera);
  for (const h of ray.intersectObjects(root.children, true)) {
    let o = h.object;
    while (o && o !== root && o.userData.part == null) o = o.parent;
    if (o && o !== root && o.userData.part != null) { showCard(o.userData.part); return; }
  }
  showCard(-1);
}
function showCard(i) { picked = i; pickAt = 0; card.hidden = i < 0; card.dataset.k = ''; if (i >= 0) fillCard(); }
// La fiche est construite élément par élément (jamais de HTML venu d'ailleurs). Ensuite, 5 fois par seconde,
// seules les valeurs changent : le bouton ✕ reste le même sous le doigt.
function fillCard() {
  const d = api.describe(picked);
  if (!d) { showCard(-1); return; }
  const k = picked + '|' + d.title + '|' + d.where + '|' + d.rows.map((r) => r.name).join(',');
  if (card.dataset.k === k) {
    card.querySelectorAll('td.val').forEach((td, j) => { const r = d.rows[j]; if (!r) return; if (td.textContent !== r.val) td.textContent = r.val; td.classList.toggle('on', !!r.on); });
    return;
  }
  card.dataset.k = k; card.textContent = '';
  const head = document.createElement('div'); head.className = 'pkhead';
  const b = document.createElement('b'); b.textContent = d.title;
  const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Fermer la fiche');
  x.addEventListener('click', () => showCard(-1));
  head.append(b, x); card.appendChild(head);
  const w = document.createElement('p'); w.className = 'pkwhere'; w.textContent = d.where; card.appendChild(w);
  if (!d.rows.length) { const n = document.createElement('p'); n.className = 'pkwhere'; n.textContent = d.none; card.appendChild(n); return; }
  const t = document.createElement('table');
  for (const r of d.rows) {
    const tr = document.createElement('tr');
    for (const [txt, cls] of [[r.name, 'mono'], [r.dir, ''], [r.val, 'mono val' + (r.on ? ' on' : '')]]) { const td = document.createElement('td'); td.textContent = txt; if (cls) td.className = cls; tr.appendChild(td); }
    if (r.txt) tr.title = r.txt;
    t.appendChild(tr);
  }
  card.appendChild(t);
}

function resize() {
  const w = Math.max(200, host.clientWidth), h = Math.max(200, host.clientHeight);
  renderer.setSize(w, h, false); renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

export function resetCamera() {
  const sc = api.scene, s = Math.max(sc.w, sc.h);
  controls.target.set(0, 0.5, 0);
  camera.position.set(s * 0.32, s * 0.52, s * 0.62);
  controls.update();
}

// Repère : centre de la case (x, y) de la grille.
function cell(sc, x, y) { return [x + 0.5 - sc.w / 2, y + 0.5 - sc.h / 2]; }

function build() {
  const sc = api.scene, IO = api.IO;
  if (root) scene3.remove(root);
  root = new THREE.Group(); live = []; tags = []; layer.textContent = '';
  // Étiquette accrochée à un point de la scène ; `up` décale vers le haut à l'écran (cellules superposées).
  const tag = (text, x, y, z, up) => { const el = document.createElement('span'); el.textContent = text; layer.appendChild(el); const t = { el, p: new THREE.Vector3(x, y, z), up: up || 0, text, cls: '' }; tags.push(t); return t; };
  const world = (o, x, y, z) => { o.updateMatrixWorld(true); return o.localToWorld(new THREE.Vector3(x, y, z)); };
  // Sol et quadrillage
  const floor = mesh(geoBox(sc.w, 0.02, sc.h), mat(0x1c2128, { roughness: 0.95 }), 0, -0.011, 0);
  root.add(floor);
  const pts = [];
  for (let i = 0; i <= sc.w; i++) pts.push(i - sc.w / 2, 0.001, -sc.h / 2, i - sc.w / 2, 0.001, sc.h / 2);
  for (let j = 0; j <= sc.h; j++) pts.push(-sc.w / 2, 0.001, j - sc.h / 2, sc.w / 2, 0.001, j - sc.h / 2);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  root.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2c333d })));
  // Direction du convoyeur sur chaque case (les capteurs, butées et variateurs s'alignent dessus)
  const dirAt = {}, vfdAt = {}, upAt = {};
  const liftAt = {}, machAt = {}; let nl = 0;
  sc.parts.forEach((p) => { if (p.t === 'lift') liftAt[p.x + ',' + p.y] = nl++; if (p.t === 'lift' || p.t === 'turn') machAt[p.x + ',' + p.y] = true; });
  sc.parts.forEach((p) => { if (p.t === 'conv' || p.t === 'lift' || p.t === 'turn') dirAt[p.x + ',' + p.y] = p.d; if (p.t === 'conv' && p.up) upAt[p.x + ',' + p.y] = true; if (p.t === 'vfd') vfdAt[p.x + ',' + p.y] = true; });
  const UP = 1.2 * BELT; // un étage
  const ioOf = (i, kind) => IO.findIndex((d) => d.part === i && (!kind || d.kind === kind));
  let kPush = 0, kTank = 0, kLift = 0, kTurn = 0, kPal = 0;
  const slatMat = mat(0x8a95a3, { roughness: 0.6 });
  const M = {
    src: mat(0x2b3f57), srcDark: mat(0x0f1216), bin: mat(0x2b3a48, { side: THREE.DoubleSide }), post: mat(0x9aa4b2, { metalness: 0.5, roughness: 0.4 }),
    stop: mat(0xf2b53a), vfd: mat(0xd9a43a), ind: mat(0x5aa9ff), red: mat(0xff6b5e),
  };
  sc.parts.forEach((p, i) => {
    if (p.x == null) return;
    // Pièce posée sur un convoyeur en hauteur (capteur, butée...) : tout ce qu'elle ajoute monte d'un étage
    const lift0 = p.t !== 'conv' && upAt[p.x + ',' + p.y] ? UP : 0, n0 = root.children.length, t0 = tags.length;
    part3d(p, i);
    for (let j = n0; j < root.children.length; j++) root.children[j].userData.part = i;
    // Capteur fixé à la plate-forme d'un ascenseur : il monte et descend avec elle
    if (p.t === 'sens' && liftAt[p.x + ',' + p.y] != null) {
      const objs = root.children.slice(n0), tg = tags.slice(t0);
      live.push({ t: 'liftsens', k: liftAt[p.x + ',' + p.y], objs, base: objs.map((o) => o.position.y), tg, tbase: tg.map((t) => t.p.y) });
    }
    if (lift0) { for (let j = n0; j < root.children.length; j++) root.children[j].position.y += lift0; for (let j = t0; j < tags.length; j++) tags[j].p.y += lift0; }
  });
  function part3d(p, i) {
    const [cx, cz] = cell(sc, p.x, p.y);
    const d = p.d || dirAt[p.x + ',' + p.y] || 'E', rot = ROT[d] || 0, dv = DV[d] || [1, 0], q = [-dv[1], dv[0]];
    if (p.t === 'conv') {
      const o = models.conv.clone(true); o.position.set(cx, p.up ? UP : 0, cz); o.rotation.y = rot; root.add(o);
      if (p.up) for (const [a2, b2] of [[-0.42, -0.36], [0.42, -0.36], [-0.42, 0.36], [0.42, 0.36]]) o.add(mesh(geoBox(0.05, UP, 0.05), M.post, a2, -UP / 2, b2)); // pieds
      if (p.rol) { for (let k = 0; k < 4; k++) { const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 12), M.post); r2.rotation.x = Math.PI / 2; r2.position.set(-0.375 + k * 0.25, BELT + 0.02, 0); o.add(r2); } }
      // Un seul moteur par tronçon : sur la case de tête (celle qui porte le nom du moteur), ou sous un variateur.
      const mot = o.getObjectByName(nameOf('Moteur'));
      if (mot) mot.visible = !!p.name || vfdAt[p.x + ',' + p.y] === true;
      if (mot && mot.visible) {
        // Le moteur passe au vert quand il tourne : sortie du moteur à 1, ou vitesse du variateur au-dessus de 0.
        mot.material = mot.material.clone(); const c0 = mot.material.color.getHex();
        const vfd = sc.parts.find((v) => v.t === 'vfd' && v.x === p.x && v.y === p.y);
        const im = p.name ? ioOf(i, 'motor') : -1, iv = vfd ? IO.findIndex((dd) => dd.name === vfd.name + '_VIT') : -1;
        const tg = p.name ? tag(p.name, ...world(o, 0.33, 0.75, 0.40).toArray()) : null;
        live.push({ t: 'motor', m: mot.material, c0, im, iv, tg });
      }
      // Lattes claires qui défilent sur la bande : 4 par case, au rythme réel du tapis.
      const slats = [];
      for (let k = 0; k < SLATS; k++) { const sl = mesh(geoBox(0.035, 0.004, 0.58), slatMat, 0, BELT + 0.002, 0); o.add(sl); slats.push(sl); }
      if (p.rol) slats.forEach((sl) => { sl.visible = false; });
      live.push({ t: 'belt', x: p.x, y: p.y, slats: p.rol ? [] : slats });
    } else if (p.t === 'lift') {
      // Ascenseur : quatre montants et un plateau à bande qui monte d'un étage
      const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot; root.add(g);
      for (const [a2, b2] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) g.add(mesh(geoBox(0.06, BELT + UP + 0.25, 0.06), M.post, a2, (BELT + UP + 0.25) / 2, b2));
      const plat = mesh(geoBox(0.8, 0.08, 0.8), mat(0x2f3742), 0, BELT - 0.04, 0); g.add(plat);
      live.push({ t: 'lift', k: kLift++, plat, im: ioOf(i, 'lm'), name: p.name, tg: tag(p.name, cx, BELT + UP + 0.55, cz) });
    } else if (p.t === 'turn') {
      // Table tournante : un socle et un plateau carré qui tourne d'un quart de tour
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, BELT - 0.06, 24), mat(0x3d4754)); base.position.set(cx, (BELT - 0.06) / 2, cz); root.add(base);
      const top = new THREE.Group(); top.position.set(cx, BELT - 0.04, cz); root.add(top);
      top.add(mesh(geoBox(0.9, 0.06, 0.9), mat(0x2f3742), 0, 0, 0));
      top.add(mesh(geoBox(0.3, 0.02, 0.08), mat(0xe6e9ed), 0.2, 0.04, 0)); // flèche du sens de la bande
      live.push({ t: 'turn', k: kTurn++, top, rot, im: ioOf(i, 'tm'), name: p.name, tg: tag(p.name, cx, BELT + 0.6, cz) });
    } else if (p.t === 'pal') {
      const g = new THREE.Group(); g.position.set(cx, 0, cz); root.add(g);
      const wood = mat(0xb88a4a, { roughness: 0.9 });
      g.add(mesh(geoBox(0.9, 0.03, 0.9), wood, 0, 0.13, 0));
      for (const b2 of [-0.38, 0, 0.38]) g.add(mesh(geoBox(0.9, 0.1, 0.1), wood, 0, 0.06, b2));
      live.push({ t: 'pal', k: kPal++, g, name: p.name, tg: tag(p.name, cx, 0.9, cz) });
    } else if (p.t === 'push') {
      const o = models.verin.clone(true); o.position.set(cx, 0, cz); o.rotation.y = rot; root.add(o);
      const et = o.getObjectByName(nameOf('Etage 1')), tige = o.getObjectByName(nameOf('Tige'));
      const fr = o.getObjectByName(nameOf('Fin de course rentré')), fs = o.getObjectByName(nameOf('Fin de course sorti'));
      [fr, fs].forEach((f) => { if (f && f.material) f.material = f.material.clone(); });
      live.push({ t: 'push', k: kPush++, et, tige, fr, fs, ir: ioOf(i, 'rentre'), is: ioOf(i, 'sorti'), iv: ioOf(i, 'push'), tg: tag(p.name, ...world(o, -0.12, 1.02, 0).toArray()) });
    } else if (p.t === 'src') {
      const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot;
      g.add(mesh(geoBox(0.8, 1.2, 0.8), M.src, 0, 0.6, 0));
      g.add(mesh(geoBox(0.04, 0.42, 0.56), M.srcDark, 0.40, 0.84, 0)); // ouverture de sortie, vers le convoyeur
      root.add(g);
    } else if (p.t === 'bin') {
      const g = new THREE.Group(); g.position.set(cx, 0, cz);
      g.add(mesh(geoBox(0.9, 0.03, 0.9), M.bin, 0, 0.015, 0));
      for (const [x, z, w, dd] of [[0, -0.435, 0.9, 0.03], [0, 0.435, 0.9, 0.03], [-0.435, 0, 0.03, 0.9], [0.435, 0, 0.03, 0.9]]) g.add(mesh(geoBox(w, 0.36, dd), M.bin, x, 0.18, z));
      root.add(g);
    } else if (p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code')) {
      const io = ioOf(i);
      if (p.kind === 'bal') { // plateau de pesée et petit afficheur sur le côté
        root.add(mesh(geoBox(0.96, 0.02, 0.96), mat(0x9aa4b2, { metalness: 0.6 }), cx, 0.02, cz));
        root.add(mesh(geoBox(0.04, 0.5, 0.04), M.post, cx + q[0] * 0.48, 0.25, cz + q[1] * 0.48));
        root.add(mesh(geoBox(0.16, 0.1, 0.06), mat(0x1c2128), cx + q[0] * 0.48, 0.55, cz + q[1] * 0.48));
      } else { // lecteur au-dessus de la bande
        root.add(mesh(geoBox(0.04, 1.2, 0.04), M.post, cx + q[0] * 0.45, 0.6, cz + q[1] * 0.45));
        root.add(mesh(geoBox(0.04, 0.04, 0.45), M.post, cx + q[0] * 0.22, 1.18, cz + q[1] * 0.22).rotateY(rot));
        root.add(mesh(geoBox(0.18, 0.1, 0.18), mat(0x2b3a48), cx, 1.12, cz));
      }
      live.push({ t: 'meas', io, name: p.name, bal: p.kind === 'bal', tg: tag(p.name, cx + q[0] * 0.48, p.kind === 'bal' ? 0.75 : 1.35, cz + q[1] * 0.48) });
    } else if (p.t === 'sens') {
      const ex = cx, ez = cz, y = p.kind === 'las' ? 0.85 : (BEAM[p.lvl || 'bas'] || BEAM.bas), io = ioOf(i);
      const off = machAt[p.x + ',' + p.y] ? 0.47 : 0.38; // sur une plate-forme : les montants passent à côté du plateau
      const side = (s) => [ex + q[0] * off * s, ez + q[1] * off * s];
      if (p.kind === 'opt') {
        for (const s of [-1, 1]) { const [x, z] = side(s); root.add(mesh(geoBox(0.04, y + 0.08, 0.04), M.post, x, (y + 0.08) / 2, z)); }
        const bm = new THREE.MeshBasicMaterial({ color: 0xff6b5e, transparent: true, opacity: 0.8 });
        const beam = mesh(geoBox(0.012, 0.012, 0.76), bm, ex, y, ez); beam.rotation.y = rot;
        root.add(beam); const [lx, lz] = side(1); live.push({ t: 'opt', io, bm, nf: !!p.nf, tg: tag(p.name, lx, y + 0.16, lz, LV[p.lvl] || 0) });
      } else if (p.kind === 'ind') {
        const [x, z] = side(1);
        root.add(mesh(geoBox(0.04, y, 0.04), M.post, x, y / 2, z));
        const head = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 16), M.ind.clone());
        head.rotation.x = Math.PI / 2; const hold = new THREE.Group(); hold.add(head);
        hold.position.set(ex + q[0] * 0.33, y, ez + q[1] * 0.33); hold.rotation.y = rot; root.add(hold);
        live.push({ t: 'ind', io, m: head.material, nf: !!p.nf, tg: tag(p.name, x, y + 0.16, z, LV[p.lvl] || 0) });
      } else {
        // Laser : il vise vers l'amont du convoyeur, sur 5 cases au plus.
        const [x, z] = side(1);
        root.add(mesh(geoBox(0.05, y + 0.06, 0.05), M.post, x, (y + 0.06) / 2, z));
        const bm = new THREE.MeshBasicMaterial({ color: 0xff3b2e, transparent: true, opacity: 0.85 });
        const beam = new THREE.Mesh(geoBox(1, 0.01, 0.01), bm); beam.geometry = beam.geometry.clone(); beam.geometry.translate(-0.5, 0, 0);
        const g = new THREE.Group(); g.position.set(ex, y, ez); g.rotation.y = rot; g.add(beam); root.add(g);
        live.push({ t: 'las', io, beam, name: p.name, tg: tag(p.name, x, y + 0.16, z) });
      }
    } else if (p.t === 'stop') {
      const io = ioOf(i);
      const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot;
      for (const s of [-1, 1]) g.add(mesh(geoBox(0.05, 0.62, 0.05), M.post, 0, 0.31, 0.36 * s));
      const bar = mesh(geoBox(0.05, 0.12, 0.66), M.stop, 0, 0.5, 0); g.add(bar); root.add(g);
      live.push({ t: 'stop', io, bar, tg: tag(p.name, ...world(g, 0, 0.95, 0.36).toArray()) });
    } else if (p.t === 'tank') {
      // Citerne : le liquide suit le niveau (échelle Y), les vannes s'allument quand elles laissent passer.
      const o = models.citerne.clone(true); o.position.set(cx, 0, cz); o.scale.setScalar(0.92); root.add(o);
      const liq = o.getObjectByName('Liquide');
      const vm = (n) => { const v = o.getObjectByName(n); if (!v || !v.material) return null; v.material = v.material.clone(); return v.material; };
      live.push({ t: 'tank', k: kTank++, liq, vin: vm('Vanne remplissage'), vout: vm('Vanne vidange'), name: p.name, tg: tag(p.name, cx, 2.25, cz) });
    } else if (p.t === 'vfd') {
      const g = new THREE.Group(); g.position.set(cx + q[0] * 0.43, 0, cz + q[1] * 0.43); g.rotation.y = rot;
      const box = mesh(geoBox(0.3, 0.5, 0.12), M.vfd.clone(), 0, 0.8, 0); g.add(box);
      g.add(mesh(geoBox(0.04, 0.55, 0.04), M.post, 0, 0.275, 0)); root.add(g);
      live.push({ t: 'vfd', io: IO.findIndex((dd) => dd.name === p.name + '_ETAT'), iv: IO.findIndex((dd) => dd.name === p.name + '_VIT'), m: box.material, name: p.name, tg: tag(p.name, ...world(g, 0, 1.18, 0).toArray()) });
    }
  }
  // Caisses : une réserve de 24, réutilisées à chaque image
  boxes = [];
  const cm = [mat(0xd9a442, { roughness: 0.85 }), mat(0x8e9aa6, { metalness: 0.7, roughness: 0.35 })];
  for (let b = 0; b < MAX_BOXES; b++) {
    const ms = [mat(cm[0].color.getHex(), { roughness: 0.85, transparent: true }), mat(cm[1].color.getHex(), { metalness: 0.7, roughness: 0.35, transparent: true })];
    const o = new THREE.Mesh(geoBox(BOX_W, 1, BOX_W), ms[0]); o.visible = false; o.userData.ms = ms; root.add(o); boxes.push(o);
  }
  scene3.add(root);
}

function update() {
  const st = api.state(), ST = api.ST, sc = api.scene;
  const on = (i) => i >= 0 && st[ST.IO + i] > 0.5;
  for (const it of live) {
    if (it.t === 'motor') {
      const runs = on(it.im) || (it.iv >= 0 && st[ST.IO + it.iv] > 0);
      it.m.color.setHex(runs ? 0x4ccb7f : it.c0);
      if (it.tg) setTag(it.tg, it.tg.text, runs ? 'on' : '');
      continue;
    }
    if (it.tg && (it.t === 'opt' || it.t === 'ind' || it.t === 'stop')) setTag(it.tg, it.tg.text, on(it.io) ? 'on' : '');
    if (it.t === 'belt') {
      const ph = api.beltPhase(it.x, it.y);
      if (it.slats && it.slats.length === SLATS) for (let k = 0; k < SLATS; k++) {
        const p = ((k / SLATS + ph) % 1) - 0.5, sl = it.slats[k];
        sl.position.x = p; sl.visible = Math.abs(p) < 0.43; // pas de latte sur les rouleaux
      }
    } else if (it.t === 'push') {
      const r = Math.max(0, Math.min(1, st[ST.RODS + it.k] || 0));
      if (it.et) it.et.position.x = r * 0.575;
      if (it.tige) it.tige.position.x = r * 1.15;
      for (const [o, io] of [[it.fr, it.ir], [it.fs, it.is]]) if (o && o.material) o.material.emissive.setHex(on(io) ? 0x2fbf6a : 0x000000);
      setTag(it.tg, it.tg.text, on(it.iv) ? 'on' : '');
    } else if (it.t === 'opt') {
      const sees = on(it.io) !== it.nf; // contact inversé : à 1 quand il ne voit rien
      it.bm.color.setHex(sees ? 0x4ccb7f : 0xff6b5e); it.bm.opacity = sees ? 0.95 : 0.5;
    } else if (it.t === 'ind') {
      it.m.emissive.setHex(on(it.io) !== it.nf ? 0x2fbf6a : 0x000000);
    } else if (it.t === 'las') {
      const v = it.io >= 0 ? st[ST.IO + it.io] : 27648;
      it.beam.scale.x = Math.max(0.02, Math.min(5, v / 27648 * 5));
      setTag(it.tg, it.name + ' ' + Math.round(v), v < 27648 ? 'on' : '');
    } else if (it.t === 'stop') {
      it.bar.position.y = on(it.io) ? 0.72 : 0.5;
    } else if (it.t === 'liftsens') {
      const dy = Math.max(0, Math.min(1, st[ST.LIFTS + it.k] || 0)) * 1.2 * BELT;
      it.objs.forEach((o, j) => { o.position.y = it.base[j] + dy; });
      it.tg.forEach((t, j) => { t.p.y = it.tbase[j] + dy; });
    } else if (it.t === 'lift') {
      const pos = Math.max(0, Math.min(1, st[ST.LIFTS + it.k] || 0));
      it.plat.position.y = BELT - 0.04 + pos * 1.2 * BELT;
      const m = on(it.im); it.plat.material.color.setHex(m ? 0xb98a2c : 0x2f3742);
      setTag(it.tg, it.name + (pos <= 0.001 ? ' bas' : pos >= 0.999 ? ' haut' : ' …'), pos > 0.001 && pos < 0.999 ? 'on' : '');
    } else if (it.t === 'turn') {
      const a = Math.max(0, Math.min(1, st[ST.TURNS + it.k] || 0));
      it.top.rotation.y = it.rot - a * Math.PI / 2;
      setTag(it.tg, it.name + (a <= 0.001 ? ' A' : a >= 0.999 ? ' B' : ' …'), a > 0.001 && a < 0.999 ? 'on' : on(it.im) ? 'on' : '');
    } else if (it.t === 'pal') {
      const n = Math.round(st[ST.PALS + it.k * 2] || 0), ev = st[ST.PALS + it.k * 2 + 1] || 0;
      it.g.visible = ev < 0.95;
      setTag(it.tg, it.name + ' ' + n + '/4', n >= 4 ? 'on' : '');
    } else if (it.t === 'meas') {
      const v = it.io >= 0 ? st[ST.IO + it.io] : 0;
      setTag(it.tg, it.name + ' ' + (it.bal ? (v / 1000).toFixed(1).replace('.', ',') + ' kg' : v), v > 0 ? 'on' : '');
    } else if (it.t === 'tank') {
      const o = ST.TANKS + it.k * ST.TF, lvl = Math.max(0, Math.min(1, st[o] || 0)), alarm = Math.round(st[o + 4] || 0);
      if (it.liq) { it.liq.scale.y = Math.max(0.001, lvl); it.liq.visible = lvl > 0.002; }
      if (it.vin) it.vin.emissive.setHex(st[o + 1] > 0.01 ? 0x2fbf6a : 0x000000);
      if (it.vout) it.vout.emissive.setHex(st[o + 2] > 0.01 ? 0x2fbf6a : 0x000000);
      setTag(it.tg, it.name + ' ' + Math.round(lvl * 100) + ' %' + (alarm === 1 ? ' DÉBORDE' : alarm === 2 ? ' À SEC' : ''), alarm ? 'bad' : st[o + 1] > 0.01 || st[o + 2] > 0.01 ? 'on' : '');
    } else if (it.t === 'vfd') {
      const e = it.io >= 0 ? st[ST.IO + it.io] : 0;
      it.m.color.setHex(e & 8 ? 0xff6b5e : e & 4 ? 0x4ccb7f : 0xd9a43a);
      const pc = it.iv >= 0 ? Math.round(st[ST.IO + it.iv] / 163.84) : 0;
      setTag(it.tg, it.name + ' ' + (e & 8 ? 'DÉFAUT' : pc + ' %'), e & 8 ? 'bad' : e & 4 ? 'on' : '');
    }
  }
  const nb = Math.min(MAX_BOXES, Math.round(st[5]) || 0);
  for (let b = 0; b < MAX_BOXES; b++) {
    const o = boxes[b];
    if (b >= nb) { o.visible = false; continue; }
    const k = ST.BOXES + b * ST.BF, code = Math.round(st[k + 4]), h = BOX_H[code >> 1] || BOX_H[1];
    const m = o.userData.ms[code & 1];
    if (o.material !== m) o.material = m;
    m.opacity = Math.max(0, Math.min(1, st[k + 3]));
    o.visible = m.opacity > 0.02;
    o.scale.y = h;
    const stacked = (st[k + 5] || 0) >= 16; // posée sur une palette : plus petite (2 × 2 places)
    o.scale.x = o.scale.z = stacked ? 0.75 : 1;
    // Le cœur donne la position en cases et la hauteur en « niveaux » : 1 = posée sur la bande.
    o.position.set(st[k] - sc.w / 2, st[k + 2] * BELT + h / 2, st[k + 1] - sc.h / 2);
  }
}

function setTag(t, text, cls) {
  if (t.text !== text) { t.text = text; t.el.textContent = text; }
  if (t.cls !== cls) { t.cls = cls; t.el.className = cls; }
}
// Place chaque étiquette à l'écran, au-dessus de son point d'accroche.
function placeTags() {
  const w = host.clientWidth, h = host.clientHeight;
  for (const t of tags) {
    V3.copy(t.p).project(camera);
    const hide = V3.z > 1 || V3.x < -1.1 || V3.x > 1.1 || V3.y < -1.1 || V3.y > 1.1;
    if (hide) { if (!t.hid) { t.el.style.visibility = 'hidden'; t.hid = true; } continue; }
    if (t.hid) { t.el.style.visibility = ''; t.hid = false; }
    const x = Math.round((V3.x + 1) / 2 * w), y = Math.round((1 - V3.y) / 2 * h) - t.up * 20;
    const tr = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-100%)';
    if (t.tr !== tr) { t.tr = tr; t.el.style.transform = tr; }
  }
}

function loop() {
  if (!running) return;
  const k = api.sceneKey();
  if (k !== key) { key = k; build(); if (picked >= 0) fillCard(); }
  update(); controls.update(); renderer.render(scene3, camera); placeTags();
  if (picked >= 0) { const now = performance.now(); if (now - pickAt > 200) { pickAt = now; fillCard(); } }
  raf = requestAnimationFrame(loop);
}

// Démarre la vue 3D dans `el`. Renvoie une promesse ; une erreur (WebGL absent, fichier manquant) est remontée.
export async function start(a, el) {
  api = a; host = el;
  if (!renderer) {
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error("Ce navigateur n'affiche pas la 3D (WebGL indisponible).");
    setup();
    models = await loadModels(api.ver);
    key = ''; resize(); resetCamera();
  } else resize();
  running = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
}

export function stop() { running = false; cancelAnimationFrame(raf); }
