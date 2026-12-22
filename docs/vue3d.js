// Vue 3D de Learn I/O (three.js, copié dans docs/vendor/three).
// Elle ne fait qu'afficher : elle lit la scène et l'état calculés par le cœur Rust, sans rien modifier.
// Positions en mètres ; repère : X vers l'est, Z vers le sud, Y vers le haut ; le centre du sol est à l'origine.
import * as THREE from './vendor/three/three.module.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';
import { TransformControls } from './vendor/three/addons/controls/TransformControls.js';

const ROT = { E: 0, S: -Math.PI / 2, O: Math.PI, N: Math.PI / 2 };  // le modèle regarde vers +X
const DV = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] };
const BELT = 0.60;                          // dessus de la bande (REGLES.md)
const BOX_H = [0.24, 0.40, 0.58];           // petite, moyenne, grande
const BOX_W = 0.52;
const BEAM = { bas: 0.70, milieu: 0.92, haut: 1.09 };
const LV = { bas: 0, milieu: 1, haut: 2 }; // hauteur des faisceaux : entre les hauts de caisses
const MAX_BOXES = 24;
const nameOf = (n) => THREE.PropertyBinding.sanitizeNodeName(n);

let api = null, host = null, renderer = null, scene3 = null, camera = null, controls = null;
let root = null, models = null, key = '', live = [], boxes = [], running = false, raf = 0, ro = null;
let layer = null, tags = [];  // étiquettes (noms des pièces), en HTML par-dessus la 3D
let card = null, picked = -1, pickAt = 0; // fiche de la pièce touchée
let keyL = null, TX = null, MAT = null; // lumière principale (ombres), textures et matières
const ray = new THREE.Raycaster(), P2 = new THREE.Vector2();
const V3 = new THREE.Vector3();
const shared = {};

function mat(color, opts) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, metalness: 0.1 }, opts || {})); }
function geoBox(w, h, d) { const k = 'b' + w + ',' + h + ',' + d; return shared[k] || (shared[k] = new THREE.BoxGeometry(w, h, d)); }
function mesh(g, m, x, y, z) { const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); return o; }

// Textures reprises d'Open Industry Project (licence MIT, voir THIRD_PARTY_NOTICES.md)
async function loadTextures(v) {
  const ld = new THREE.TextureLoader(), q = '?v=' + encodeURIComponent(v);
  const names = ['BeltFabric', 'BoxCardboard', 'BoxCardboardNormal', 'BoxCardboardRoughness', 'BuildingFloor', 'Metal', 'TreadPlate', 'TreadPlateNormal', 'PalletWood', 'PalletWoodNormal'];
  const list = await Promise.all(names.map((n) => ld.loadAsync('textures/' + n + '.webp' + q)));
  const t = {};
  names.forEach((n, k) => {
    const x = list[k]; x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 4;
    if (!/Normal|Roughness/.test(n)) x.colorSpace = THREE.SRGBColorSpace;
    t[n] = x;
  });
  return t;
}
function makeMaterials() {
  return {
    belt: new THREE.MeshStandardMaterial({ map: TX.BeltFabric, roughness: 0.85 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x3f7fc4, metalness: 0.35, roughness: 0.45 }),
    steel: new THREE.MeshStandardMaterial({ map: TX.Metal, color: 0xc9ced4, metalness: 0.85, roughness: 0.35 }),
    roller: new THREE.MeshStandardMaterial({ color: 0xd6dadf, metalness: 0.9, roughness: 0.28 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.4, roughness: 0.6 }),
    tread: new THREE.MeshStandardMaterial({ map: TX.TreadPlate, normalMap: TX.TreadPlateNormal, metalness: 0.75, roughness: 0.4 }),
    wood: new THREE.MeshStandardMaterial({ map: TX.PalletWood, normalMap: TX.PalletWoodNormal, roughness: 0.85 }),
    card: new THREE.MeshStandardMaterial({ map: TX.BoxCardboard, normalMap: TX.BoxCardboardNormal, roughnessMap: TX.BoxCardboardRoughness }),
    metalBox: new THREE.MeshStandardMaterial({ map: TX.Metal, color: 0xb8c2cc, metalness: 0.8, roughness: 0.3 }),
  };
}
// Les modèles gardent leurs formes ; leurs matières passent au nouveau style
function restyle(o, map) {
  const byName = {}; Object.keys(map).forEach((k) => { byName[nameOf(k)] = map[k]; });
  o.traverse((m) => { if (m.isMesh && byName[m.name]) m.material = byName[m.name]; });
}

async function loadModels(v) {
  const ld = new GLTFLoader(), q = '?v=' + encodeURIComponent(v);
  const [conv, verin, citerne] = await Promise.all(['convoyeur', 'verin', 'citerne'].map((n) => ld.loadAsync('modeles3d/' + n + '.glb' + q)));
  return { conv: conv.scene, verin: verin.scene, citerne: citerne.scene };
}

function setup() {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft n'existe plus dans cette version de three.js
  host.appendChild(renderer.domElement);
  layer = document.createElement('div'); layer.className = 'l3d'; layer.setAttribute('aria-hidden', 'true'); host.appendChild(layer);
  renderer.domElement.setAttribute('aria-label', "Vue 3D de l'usine");
  renderer.domElement.setAttribute('role', 'img');
  scene3 = new THREE.Scene();
  scene3.background = new THREE.Color(0x9fb1c4);
  // Ciel en dégradé (clair en haut, sol chaud en bas) : les métaux le reflètent
  const ew = 64, eh = 32, px = new Uint8Array(ew * eh * 4);
  for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) { const c = y < eh / 2 ? [196, 207, 220] : [154, 148, 138], k = (y * ew + x) * 4; px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255; }
  const eq = new THREE.DataTexture(px, ew, eh); eq.mapping = THREE.EquirectangularReflectionMapping; eq.colorSpace = THREE.SRGBColorSpace; eq.needsUpdate = true;
  const pm = new THREE.PMREMGenerator(renderer); scene3.environment = pm.fromEquirectangular(eq).texture; scene3.environmentIntensity = 0.6; pm.dispose(); eq.dispose();
  scene3.add(new THREE.HemisphereLight(0xc4cfdc, 0x9a948a, 0.8));
  keyL = new THREE.DirectionalLight(0xfff3e0, 2.1); keyL.castShadow = true;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  keyL.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); keyL.shadow.bias = -0.0005; keyL.shadow.normalBias = 0.02;
  scene3.add(keyL); scene3.add(keyL.target);
  const fill = new THREE.DirectionalLight(0xdde6f2, 1.0); fill.position.set(8, 6, -6); scene3.add(fill);
  camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.maxPolarAngle = Math.PI / 2 - 0.04; controls.minDistance = 1.5; controls.maxDistance = 60;
  ro = new ResizeObserver(resize); ro.observe(host);
  // Un clic (ou un toucher) sans glisser sur une pièce ouvre sa fiche ; glisser fait tourner la vue.
  card = document.createElement('div'); card.className = 'pick3d'; card.hidden = true; host.appendChild(card);
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; if (editing()) edDown(e); });
  renderer.domElement.addEventListener('pointermove', (e) => { if (editing()) edMove(e); });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (editing()) { edUp(e); down = null; return; }
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), long = performance.now() - down.t;
    down = null;
    if (moved < 8 && long < 500) pick(e.clientX, e.clientY);
  });
  renderer.domElement.addEventListener('pointercancel', () => { ed = null; touches.clear(); });
  renderer.domElement.addEventListener('pointerleave', () => { if (!ed) showMarks(null); });
  renderer.domElement.addEventListener('contextmenu', (e) => { if (editing()) e.preventDefault(); });
  // Clic de la molette : il sert à la vue 3D, pas au défilement automatique du navigateur (Windows)
  for (const ev of ['mousedown', 'auxclick']) renderer.domElement.addEventListener(ev, (e) => { if (e.button === 1) e.preventDefault(); });
  marks = new THREE.Group(); scene3.add(marks);
  setupGizmo();
  // Position à l'écran d'un point du sol (x, y en mètres), à la hauteur h (sert aux essais automatiques)
  host.learnioPos3d = (x, y, h) => {
    const sc = api.scene, r = renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector3(x - sc.w / 2, h || 0, y - sc.h / 2).project(camera);
    return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
  };
}

// ---------- Modifier l'usine en 3D (comme en CAO) ----------
// Mêmes outils et mêmes règles qu'en 2D : la vue 3D donne un point du sol en mètres et le site fait le reste (le cœur
// revérifie chaque modification). Avec « Sélection », une poignée à flèches déplace la sélection sur X, Y (le sol) et
// en hauteur, ou la fait tourner autour de l'axe vertical. Clic droit ou deux doigts : la vue.
let marks = null, ed = null, camMode = '', gridLines = null, tc = null, pivot = null, gizKey = '', gizMode = 'translate', gizUsed = false, gizStart = null, bar3 = null;
const touches = new Map();
const editing = () => !!(api && api.editing && api.editing());
const PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
// Point du sol visé, en mètres (sur une pièce : à l'aplomb du point touché), et la pièce touchée.
function pointAt(e) {
  const r = renderer.domElement.getBoundingClientRect(), sc = api.scene;
  P2.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(P2, camera);
  let part = -1, hit = null;
  for (const h of ray.intersectObjects(root.children, true)) {
    let o = h.object;
    while (o && o !== root && o.userData.part == null) o = o.parent;
    if (o && o !== root && o.userData.part != null) { part = o.userData.part; hit = h.point; break; }
  }
  const pt = hit || ray.ray.intersectPlane(PLANE, V3);
  if (!pt) return null;
  const x = pt.x + sc.w / 2, y = pt.z + sc.h / 2;
  return x < 0 || y < 0 || x > sc.w || y > sc.h ? null : { x, y, part };
}
// Emprise d'une pièce au sol, pour les repères : rectangle tourné, ou bande en arc pour une courbe.
const MK = {};
function markMat(c) { return MK[c] || (MK[c] = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide })); }
function footprint(p, color, hgt) {
  const sc = api.scene, z = (p.z || 0) + 0.02;
  if (p.t === 'courbe') {
    const g = api.curveGeo(p), n = Math.max(8, Math.ceil(Math.abs(g.sw) / 0.12)), pos = [], idx = [];
    for (let k = 0; k <= n; k++) {
      const ph = g.phi0 + k / n * g.sw;
      for (const rr of [g.r - 0.5, g.r + 0.5]) pos.push(g.cx + rr * Math.cos(ph) - sc.w / 2, z + (hgt || 0.06), g.cy + rr * Math.sin(ph) - sc.h / 2);
      if (k) { const b = (k - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
    marks.add(new THREE.Mesh(geo, markMat(color)));
    return;
  }
  const L = p.t === 'conv' ? (p.len || 1) : p.t === 'sens' || p.t === 'stop' || p.t === 'vfd' || p.t === 'div' ? 0.6 : 0.96, W = 0.96, H = hgt || 0.06;
  const o = new THREE.Mesh(new THREE.BoxGeometry(L, H, W), markMat(color)); o.position.set(p.x - sc.w / 2, z + H / 2, p.y - sc.h / 2); o.rotation.y = -(p.a || 0) * Math.PI / 180; marks.add(o);
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry), new THREE.LineBasicMaterial({ color })); e.position.copy(o.position); e.rotation.copy(o.rotation); marks.add(e);
}
function showMarks(gh) {
  marks.clear();
  if (!api) return;
  for (const i of api.selected()) { const p = api.scene.parts[i]; if (p && p.x != null) footprint(p, 0xf2c200, 0.08); }
  if (gh && gh.specs) for (const sp of gh.specs) footprint(sp, gh.ok ? 0x4ccb7f : 0xff6b5e, api.tool() === 'erase' ? 0.06 : api.tool() === 'sel' ? 0.08 : 0.5);
}
function edDown(e) {
  touches.set(e.pointerId, true);
  if (touches.size > 1 || (e.pointerType === 'mouse' && e.button !== 0)) { ed = null; showMarks(null); return; } // deux doigts ou clic droit : la vue
  const pt = pointAt(e), t = api.tool();
  ed = { pt, x: e.clientX, y: e.clientY, moved: false, touch: e.pointerType !== 'mouse' };
  gizUsed = false;
  if (!pt) return;
  if (t === 'conv') { api.convStart(pt); showMarks(api.convTo(pt)); }
  else if (t !== 'sel' && t !== 'move') showMarks(api.hover(pt));
}
function edMove(e) {
  if (!ed) { if (e.pointerType === 'mouse' && e.buttons === 0) { const pt = pointAt(e), t = api.tool(); showMarks(pt && t !== 'sel' && t !== 'move' ? api.hover(pt) : null); } return; }
  if (touches.size > 1) { ed = null; return; }
  if (Math.hypot(e.clientX - ed.x, e.clientY - ed.y) > 8) ed.moved = true;
  const pt = pointAt(e), t = api.tool();
  if (!pt) return;
  if (t === 'conv') showMarks(api.convTo(pt));
  else if (t !== 'sel' && t !== 'move' && ed.touch) { ed.pt = pt; showMarks(api.hover(pt)); } // au doigt : l'aperçu suit, lâcher pose
}
function edUp(e) {
  touches.delete(e.pointerId);
  const g = ed; ed = null;
  if (!g) return;
  const t = api.tool(), pt = pointAt(e) || g.pt;
  if (gizUsed) { gizUsed = false; return; } // la poignée a servi : rien d'autre
  if (t === 'conv') api.convEnd(g.moved ? pt : null);
  else if (t === 'sel') { if (!g.moved) { const q = pointAt(e); api.pickPart(q ? q.part : -1, e.shiftKey); } }
  else if (t !== 'move' && pt && (!g.moved || g.touch)) api.tap(pt);
  showMarks(e.pointerType === 'mouse' && pt && t !== 'sel' && t !== 'move' ? api.hover(pt) : null);
}
// Poignée de déplacement : posée au centre de la sélection, refaite quand la sélection ou la scène change.
function syncGizmo() {
  const list = editing() && api.tool() === 'sel' ? api.selected() : [];
  const k = list.join(',') + '|' + key + '|' + gizMode;
  if (bar3) bar3.hidden = !list.length;
  if (k === gizKey || (tc && tc.dragging)) return;
  gizKey = k;
  if (!list.length) { tc.detach(); return; }
  const c = api.centerOf(), sc = api.scene, p0 = sc.parts[list[0]];
  // Au-dessus de la pièce, pour que l'anneau ne passe pas dans la bande
  pivot.position.set(c[0] - sc.w / 2, (p0.z || 0) + (gizMode === 'rotate' ? 1.0 : 0.65), c[1] - sc.h / 2); pivot.rotation.set(0, 0, 0);
  tc.attach(pivot); tc.setMode(gizMode); tc.setSize(gizMode === 'rotate' ? 1.4 : 0.9);
  tc.showX = true; tc.showZ = true; tc.showY = true;
  if (gizMode === 'rotate') { tc.showX = false; tc.showZ = false; } // les pièces tournent autour de l'axe vertical
  const sn = api.snap();
  tc.setTranslationSnap(sn.len > 0 ? sn.len : null); tc.setRotationSnap(sn.ang * Math.PI / 180);
}
function setupGizmo() {
  pivot = new THREE.Object3D(); scene3.add(pivot);
  tc = new TransformControls(camera, renderer.domElement);
  tc.setSpace('world'); tc.setSize(0.9);
  scene3.add(tc.getHelper());
  // Anneau de rotation : un cercle complet et plus épais à la place du demi-cercle fin d'origine (sans modifier le fichier de three.js)
  const gz = tc._gizmo && tc._gizmo.gizmo && tc._gizmo.gizmo.rotate;
  if (gz) gz.traverse((h) => {
    if (h.isMesh && h.name === 'Y') { const g = new THREE.TorusGeometry(0.5, 0.022, 6, 96); g.rotateY(Math.PI / 2); g.rotateX(Math.PI / 2); g.rotateZ(-Math.PI / 2); h.geometry = g; }
  });
  // Déplacement en direct : les pièces suivent la poignée, et leur emprise d'arrivée s'affiche en vert (permis) ou en rouge (refusé).
  const sn0 = () => api.snap(), qv = (v) => { const sn = sn0(); return sn.len > 0 ? Math.round(v / sn.len) * sn.len : Math.round(v * 100) / 100; };
  const deltas = () => ({ dx: qv(pivot.position.x - gizStart.p.x), dy: qv(pivot.position.z - gizStart.p.z), dz: Math.round((pivot.position.y - gizStart.p.y) * 100) / 100, da: Math.round(-(pivot.rotation.y - gizStart.r) * 180 / Math.PI) });
  tc.addEventListener('dragging-changed', (ev) => {
    controls.enabled = !ev.value;
    if (ev.value) {
      gizUsed = true; pivot.updateMatrixWorld(true);
      const pl = api.plan3d(0, 0, 0, 0), set = new Set(pl ? pl.list : []);
      const objs = root.children.filter((o) => set.has(o.userData.part));
      gizStart = { p: pivot.position.clone(), r: pivot.rotation.y, inv: pivot.matrixWorld.clone().invert(), objs: objs.map((o) => ({ o, m: o.matrix.clone() })), last: '' };
      return;
    }
    if (!gizStart) return;
    const d = deltas(), objs = gizStart.objs;
    gizStart = null; gizKey = ''; showMarks(null);
    const done = (d.dx || d.dy || d.dz || d.da) ? api.transform(d.dx, d.dy, d.dz, d.da) : false;
    if (!done) { for (const it of objs) it.m.decompose(it.o.position, it.o.quaternion, it.o.scale); } // refusé : tout revient en place
  });
  tc.addEventListener('objectChange', () => {
    if (!gizStart) return;
    pivot.updateMatrixWorld(true);
    const T = new THREE.Matrix4().multiplyMatrices(pivot.matrixWorld, gizStart.inv);
    for (const it of gizStart.objs) new THREE.Matrix4().multiplyMatrices(T, it.m).decompose(it.o.position, it.o.quaternion, it.o.scale);
    const d = deltas(), k = d.dx + ',' + d.dy + ',' + d.dz + ',' + d.da;
    if (k === gizStart.last) return;
    gizStart.last = k;
    const pl = api.plan3d(d.dx, d.dy, d.dz, d.da);
    showMarks(pl ? { specs: pl.specs.filter((sp) => sp.t !== 'sens' && sp.t !== 'stop' && sp.t !== 'vfd' && sp.t !== 'div'), ok: pl.ok } : null);
  });
  // Petite barre : déplacer ou tourner
  bar3 = document.createElement('div'); bar3.className = 'bar3d'; bar3.hidden = true;
  for (const [m, label] of [['translate', 'Déplacer (X, Y, hauteur)'], ['rotate', 'Rotation']]) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.dataset.m = m; b.setAttribute('aria-pressed', String(m === gizMode));
    b.addEventListener('click', () => { gizMode = m; bar3.querySelectorAll('button[data-m]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.m === m))); gizKey = ''; });
    bar3.appendChild(b);
  }
  // Rotation d'un cran (le pas d'accrochage des angles) dans un sens ou dans l'autre
  for (const [d, label, aria] of [[-1, '↺', 'Rotation d\'un cran à gauche'], [1, '↻', 'Rotation d\'un cran à droite']]) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.dataset.r = String(d); b.setAttribute('aria-label', aria);
    b.addEventListener('click', () => { api.rotate(d); gizKey = ''; });
    bar3.appendChild(b);
  }
  host.appendChild(bar3);
}
// Boutons de la souris et gestes selon le mode : en Édition, le clic gauche et un doigt servent aux outils.
function syncControls() {
  const m = editing() ? 'edit' : 'view';
  if (m === camMode) return;
  camMode = m;
  if (m === 'edit') {
    controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
    showCard(-1);
  } else {
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    showMarks(null); if (tc) tc.detach(); gizKey = '';
  }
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

// Bande en arc autour du centre (cx, cy) d'une courbe : de r0 à r1 (horizontale) ou paroi verticale (r0 = r1, de y0 à y1).
// u suit la courbe en mètres, pour que la toile défile au même pas que sur une bande droite.
function arcStrip(sc, g, r0, r1, y0, y1) {
  const n = Math.max(8, Math.ceil(Math.abs(g.sw) / 0.1)), pos = [], uv = [], idx = [];
  for (let k = 0; k <= n; k++) {
    const ph = g.phi0 + k / n * g.sw, u = k / n * Math.abs(g.sw) * g.r;
    pos.push(g.cx + r0 * Math.cos(ph) - sc.w / 2, y0, g.cy + r0 * Math.sin(ph) - sc.h / 2, g.cx + r1 * Math.cos(ph) - sc.w / 2, y1, g.cy + r1 * Math.sin(ph) - sc.h / 2);
    uv.push(u, 0, u, 1);
    if (k) { const b = (k - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}
let hatch = null; // texture du marquage au sol (bandes jaunes et noires), dessinée une fois
function hatchTex() {
  if (hatch) return hatch;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#1d1d1b'; x.fillRect(0, 0, 64, 64); x.strokeStyle = '#f2c200'; x.lineWidth = 11;
  for (let k = -64; k <= 128; k += 32) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + 64, 64); x.stroke(); }
  hatch = new THREE.CanvasTexture(c); hatch.colorSpace = THREE.SRGBColorSpace; hatch.wrapS = hatch.wrapT = THREE.RepeatWrapping;
  return hatch;
}

function build() {
  const sc = api.scene, IO = api.IO;
  if (root) scene3.remove(root);
  root = new THREE.Group(); live = []; tags = []; layer.textContent = '';
  // Étiquette accrochée à un point de la scène ; `up` décale vers le haut à l'écran (cellules superposées).
  const tag = (text, x, y, z, up) => { const el = document.createElement('span'); el.textContent = text; layer.appendChild(el); const t = { el, p: new THREE.Vector3(x, y, z), up: up || 0, text, cls: '' }; tags.push(t); return t; };
  const world = (o, x, y, z) => { o.updateMatrixWorld(true); return o.localToWorld(new THREE.Vector3(x, y, z)); };
  // Sol et quadrillage (un trait par mètre)
  const ft = TX.BuildingFloor.clone(); ft.repeat.set(sc.w / 3, sc.h / 3); ft.needsUpdate = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(sc.w + 6, sc.h + 6), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.92 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; floor.userData.floor = true; root.add(floor);
  // Lumière principale : son ombre couvre toute l'usine
  const S = Math.max(sc.w, sc.h) / 2 + 2;
  keyL.position.set(-S * 0.7, S * 1.4, S * 0.9); keyL.target.position.set(0, 0, 0);
  Object.assign(keyL.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 0.5, far: S * 5 }); keyL.shadow.camera.updateProjectionMatrix();
  const pts = [];
  for (let i = 0; i <= sc.w; i++) pts.push(i - sc.w / 2, 0.001, -sc.h / 2, i - sc.w / 2, 0.001, sc.h / 2);
  for (let j = 0; j <= sc.h; j++) pts.push(-sc.w / 2, 0.001, j - sc.h / 2, sc.w / 2, 0.001, j - sc.h / 2);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  gridLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x5d646d, transparent: true, opacity: 0.35 }));
  gridLines.visible = !api.grid || api.grid(); root.add(gridLines);
  // Bandes portant un variateur (leur moteur est dessiné), ascenseurs (numéro), moteurs déjà montrés
  const vfdOn = new Set(), liftNo = {}, shown = new Set(); let nl = 0;
  sc.parts.forEach((p, i) => { if (p.t === 'lift') liftNo[i] = nl++; if (p.t === 'vfd') { const h = api.beltAt(p.x, p.y); if (h) vfdOn.add(h.i); } });
  const ioOf = (i, kind) => IO.findIndex((d) => d.part === i && (!kind || d.kind === kind));
  const motorIo = (name) => IO.findIndex((d) => d.name === name && d.kind === 'motor');
  const UP = 1.2 * BELT; // un étage (0,72 m)
  let kPush = 0, kTank = 0, kLift = 0, kTurn = 0, kPal = 0;
  const M = {
    src: MAT.frame, srcDark: MAT.dark, bin: MAT.tread, post: MAT.steel,
    stop: mat(0xf2b53a), vfd: mat(0xd9a43a), ind: mat(0x5aa9ff), red: mat(0xff6b5e),
  };
  let tgt = root; // groupe qui reçoit les objets de la pièce en cours
  sc.parts.forEach((p, i) => {
    if (p.x == null) return;
    const n0 = root.children.length, t0 = tags.length;
    if (p.t === 'conv') conv3d(p, i);
    else if (p.t === 'courbe') curve3d(p, i);
    else {
      // La pièce est construite à l'origine, tournée vers +X, puis posée à sa place, à son angle et à sa hauteur.
      const g = new THREE.Group(); root.add(g); tgt = g;
      part3d(p, i); tgt = root;
      g.position.set(p.x - sc.w / 2, p.z || 0, p.y - sc.h / 2); g.rotation.y = -(p.a || 0) * Math.PI / 180; g.updateMatrixWorld(true);
      for (let j = t0; j < tags.length; j++) tags[j].p.applyMatrix4(g.matrixWorld);
      // Capteur fixé à la plate-forme d'un ascenseur : il monte et descend avec elle
      if (p.t === 'sens') { const h = api.beltAt(p.x, p.y, true); if (h && h.p.t === 'lift') live.push({ t: 'liftsens', k: liftNo[h.i], objs: [g], base: [g.position.y], tg: tags.slice(t0), tbase: tags.slice(t0).map((t) => t.p.y) }); }
    }
    for (let j = n0; j < root.children.length; j++) root.children[j].userData.part = i;
  });
  // Pieds d'une bande en hauteur, posés au sol
  function legs(g, list, h) { for (const [a2, b2] of list) g.add(mesh(geoBox(0.05, h, 0.05), MAT.steel, a2, -h / 2 + BELT - 0.16, b2)); }
  function conv3d(p, i) {
    const L = p.len || 1, n = Math.max(1, Math.round(L)), z = p.z || 0;
    const g = new THREE.Group(); g.position.set(p.x - sc.w / 2, z, p.y - sc.h / 2); g.rotation.y = -(p.a || 0) * Math.PI / 180; root.add(g);
    // Le châssis : le modèle d'un mètre, répété (et étiré un peu si la longueur n'est pas un nombre entier de mètres)
    for (let k = 0; k < n; k++) {
      const o = models.conv.clone(true); o.scale.x = L / n; o.position.x = -L / 2 + (k + 0.5) * L / n; g.add(o);
      // Les deux rouleaux d'extrémité du modèle d'un mètre affleurent la toile : entre deux mètres, ils dépassaient
      // (dessus et bouts visibles). La toile continue (ou les rouleaux dessinés à part) les remplace.
      const rl = o.getObjectByName(nameOf('Rouleaux')); if (rl) rl.visible = false;
      const mot = o.getObjectByName(nameOf('Moteur'));
      if (!mot) continue;
      // Un seul moteur dessiné par nom de moteur (sur la première bande), ou sous un variateur.
      mot.visible = k === 0 && ((!shown.has(p.name) && motorIo(p.name) >= 0) || vfdOn.has(i));
      if (mot.visible) {
        shown.add(p.name);
        mot.material = mot.material.clone(); const c0 = mot.material.color.getHex();
        const v = sc.parts.find((q) => q.t === 'vfd' && api.beltAt(q.x, q.y) && api.beltAt(q.x, q.y).i === i);
        const iv = v ? IO.findIndex((dd) => dd.name === v.name + '_VIT') : -1, im = v ? -1 : motorIo(p.name);
        live.push({ t: 'motor', m: mot.material, c0, im, iv, tg: im >= 0 ? tag(p.name, ...world(o, 0.33, 0.75, 0.40).toArray()) : null });
      }
    }
    if (z > 0.01) legs(g, [[-L / 2 + 0.08, -0.36], [-L / 2 + 0.08, 0.36], [L / 2 - 0.08, -0.36], [L / 2 - 0.08, 0.36]], z);
    if (p.rol) { for (let a = -L / 2 + 0.125; a < L / 2; a += 0.25) { const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 16), MAT.roller); r2.rotation.x = Math.PI / 2; r2.position.set(a, BELT - 0.015, 0); g.add(r2); } }
    else {
      // Bande en toile qui défile au rythme réel du tapis (texture décalée)
      const bt = TX.BeltFabric.clone(); bt.repeat.set(L, 0.6); bt.needsUpdate = true;
      const bm = MAT.belt.clone(); bm.map = bt;
      g.add(mesh(geoBox(L, 0.04, 0.6), bm, 0, BELT - 0.02, 0));
      live.push({ t: 'belt', name: p.name, tex: bt });
    }
  }
  function curve3d(p, i) {
    const z = p.z || 0, cg = api.curveGeo(p), g = new THREE.Group(); g.position.y = z; root.add(g);
    const bt = TX.BeltFabric.clone(); bt.repeat.set(1, 0.6); bt.needsUpdate = true;
    const bm = MAT.belt.clone(); bm.map = bt; bm.side = THREE.DoubleSide;
    g.add(new THREE.Mesh(arcStrip(sc, cg, cg.r - 0.3, cg.r + 0.3, BELT, BELT), bm));
    const fm = MAT.frame.clone(); fm.side = THREE.DoubleSide;
    for (const r of [cg.r - 0.33, cg.r + 0.33]) g.add(new THREE.Mesh(arcStrip(sc, cg, r, r, BELT - 0.16, BELT + 0.03), fm));
    g.add(new THREE.Mesh(arcStrip(sc, cg, cg.r - 0.33, cg.r + 0.33, BELT - 0.16, BELT - 0.16), fm)); // dessous
    const at = (t, l) => { const ph = cg.phi0 + t * cg.sw; return [cg.cx + (cg.r + l) * Math.cos(ph) - sc.w / 2, cg.cy + (cg.r + l) * Math.sin(ph) - sc.h / 2]; };
    for (const t of [0.06, 0.94]) for (const l of [-0.3, 0.3]) { const q2 = at(t, l), h = BELT - 0.16 + z; g.add(mesh(geoBox(0.05, h, 0.05), MAT.steel, q2[0], -z + h / 2, q2[1])); }
    live.push({ t: 'belt', name: p.name, tex: bt });
    if (!shown.has(p.name) && motorIo(p.name) >= 0) {
      shown.add(p.name);
      const m = at(0.5, 0.45), mm = MAT.frame.clone(); mm.color.setHex(0x5f6873);
      g.add(mesh(geoBox(0.16, 0.16, 0.16), mm, m[0], BELT - 0.1, m[1]));
      live.push({ t: 'motor', m: mm, c0: 0x5f6873, im: motorIo(p.name), iv: -1, tg: tag(p.name, m[0], z + BELT + 0.2, m[1]) });
    }
    void i;
  }
  function part3d(p, i) {
    const cx = 0, cz = 0, rot = 0, dv = [1, 0], q = [0, 1];
    if (p.t === 'lift') {
      // Ascenseur : quatre montants et un plateau à bande qui monte d'un étage
      const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot; tgt.add(g);
      const top = (p.floors || 2) - 1, H = BELT + top * UP + 0.25;
      for (const [a2, b2] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) g.add(mesh(geoBox(0.06, H, 0.06), M.post, a2, H / 2, b2));
      for (let k = 1; k <= top; k++) for (const b2 of [-0.45, 0.45]) g.add(mesh(geoBox(0.9, 0.04, 0.04), M.post, 0, BELT + k * UP + 0.12, b2)); // traverses à chaque étage
      const plat = mesh(geoBox(0.8, 0.08, 0.8), MAT.tread.clone(), 0, BELT - 0.04, 0); g.add(plat);
      live.push({ t: 'lift', k: kLift++, top, plat, im: ioOf(i, 'lm'), name: p.name, tg: tag(p.name, cx, H + 0.3, cz) });
    } else if (p.t === 'light') {
      // Colonne lumineuse : vert, orange, rouge, et la sonnerie au sommet
      const g = new THREE.Group(); g.position.set(cx, 0, cz); tgt.add(g);
      g.add(mesh(geoBox(0.3, 0.06, 0.3), MAT.dark, 0, 0.03, 0));
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 12), MAT.steel); pole.position.y = 0.68; g.add(pole);
      const cyl = new THREE.CylinderGeometry(0.075, 0.075, 0.16, 24), ms = [];
      [0x4ccb7f, 0xf2a23a, 0xff6b5e].forEach((c, k) => {
        const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, transparent: true, opacity: 0.9, emissive: c, emissiveIntensity: 0 });
        const o = new THREE.Mesh(cyl, m); o.position.y = 1.42 + k * 0.17; g.add(o); ms.push(m);
      });
      const bz = new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.1, 24), bz); cap.position.y = 1.97; g.add(cap);
      const io = (s2) => IO.findIndex((dd) => dd.name === p.name + s2);
      live.push({ t: 'light', ms, bz, ios: [io('_V'), io('_O'), io('_R')], is: io('_S'), name: p.name, tg: tag(p.name, cx, 2.2, cz) });
    } else if (p.t === 'deco') {
      deco3d(p, cx, cz, rot, dv, q);
    } else if (p.t === 'turn') {
      // Table tournante : un socle et un plateau carré qui tourne d'un quart de tour
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, BELT - 0.06, 32), MAT.dark); base.position.set(cx, (BELT - 0.06) / 2, cz); tgt.add(base);
      const top = new THREE.Group(); top.position.set(cx, BELT - 0.04, cz); tgt.add(top);
      top.add(mesh(geoBox(0.9, 0.06, 0.9), MAT.tread, 0, 0, 0));
      top.add(mesh(geoBox(0.3, 0.02, 0.08), mat(0xe6e9ed), 0.2, 0.04, 0)); // flèche du sens de la bande
      live.push({ t: 'turn', k: kTurn++, top, rot, im: ioOf(i, 'tm'), name: p.name, tg: tag(p.name, cx, BELT + 0.6, cz) });
    } else if (p.t === 'pal') {
      const g = new THREE.Group(); g.position.set(cx, 0, cz); tgt.add(g);
      const wood = MAT.wood;
      g.add(mesh(geoBox(0.9, 0.03, 0.9), wood, 0, 0.13, 0));
      for (const b2 of [-0.38, 0, 0.38]) g.add(mesh(geoBox(0.9, 0.1, 0.1), wood, 0, 0.06, b2));
      live.push({ t: 'pal', k: kPal++, g, name: p.name, tg: tag(p.name, cx, 0.9, cz) });
    } else if (p.t === 'push') {
      const o = models.verin.clone(true); o.position.set(cx, 0, cz); o.rotation.y = rot; tgt.add(o);
      const et = o.getObjectByName(nameOf('Etage 1')), tige = o.getObjectByName(nameOf('Tige'));
      const fr = o.getObjectByName(nameOf('Fin de course rentré')), fs = o.getObjectByName(nameOf('Fin de course sorti'));
      [fr, fs].forEach((f) => { if (f && f.material) f.material = f.material.clone(); });
      live.push({ t: 'push', k: kPush++, et, tige, fr, fs, ir: ioOf(i, 'rentre'), is: ioOf(i, 'sorti'), iv: ioOf(i, 'push'), tg: tag(p.name, ...world(o, -0.12, 1.02, 0).toArray()) });
    } else if (p.t === 'src') {
      const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot;
      g.add(mesh(geoBox(0.8, 0.75, 0.8), M.src, 0, 0.83, 0));
      for (const [a2, b2] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]]) g.add(mesh(geoBox(0.06, 0.46, 0.06), MAT.steel, a2, 0.23, b2));
      g.add(mesh(geoBox(0.7, 0.04, 0.7), MAT.steel, 0, 0.47, 0));
      g.add(mesh(geoBox(0.04, 0.42, 0.56), M.srcDark, 0.40, 0.84, 0)); // ouverture de sortie, vers le convoyeur
      tgt.add(g);
    } else if (p.t === 'bin') {
      const g = new THREE.Group(); g.position.set(cx, 0, cz);
      g.add(mesh(geoBox(0.9, 0.03, 0.9), MAT.tread, 0, 0.015, 0));
      for (const [x, z, w, dd] of [[0, -0.435, 0.9, 0.03], [0, 0.435, 0.9, 0.03], [-0.435, 0, 0.03, 0.9], [0.435, 0, 0.03, 0.9]]) g.add(mesh(geoBox(w, 0.36, dd), M.bin, x, 0.18, z));
      tgt.add(g);
    } else if (p.t === 'sens' && p.kind === 'col') {
      // Capteur de couleur : tête au-dessus de la bande, sa diode prend la couleur lue
      tgt.add(mesh(geoBox(0.04, 1.05, 0.04), M.post, cx + q[0] * 0.45, 0.52, cz + q[1] * 0.45));
      tgt.add(mesh(geoBox(0.04, 0.04, 0.45), M.post, cx + q[0] * 0.22, 1.03, cz + q[1] * 0.22).rotateY(rot));
      tgt.add(mesh(geoBox(0.14, 0.1, 0.14), mat(0x2b3138), cx, 0.98, cz));
      const led = new THREE.MeshStandardMaterial({ color: 0xe6e9ed, emissive: 0xffffff, emissiveIntensity: 0 });
      tgt.add(mesh(geoBox(0.08, 0.02, 0.08), led, cx, 0.92, cz));
      live.push({ t: 'colsens', io: ioOf(i), led, name: p.name, tg: tag(p.name, cx + q[0] * 0.45, 1.2, cz + q[1] * 0.45) });
    } else if (p.t === 'div') {
      // Aiguillage : bras pivotant au coin d'entrée, du côté opposé à la sortie
      const s2 = p.side === 'gauche' ? -1 : 1, qs = [q[0] * s2, q[1] * s2];
      const px = cx - dv[0] * 0.42 - qs[0] * 0.42, pz = cz - dv[1] * 0.42 - qs[1] * 0.42;
      tgt.add(mesh(geoBox(0.1, BELT + 0.12, 0.1), MAT.dark, px, (BELT + 0.12) / 2, pz));
      const arm = new THREE.Group(); arm.position.set(px, BELT + 0.07, pz); tgt.add(arm);
      const bar = mesh(geoBox(0.8, 0.09, 0.03), mat(0xf2b53a, { roughness: 0.5 }), 0.4, 0, 0); arm.add(bar);
      const a0 = Math.atan2(-dv[1], dv[0]), a1 = Math.atan2(-(dv[1] + qs[1]), dv[0] + qs[0]); // repos : le long de la bande ; pivoté : en biais
      live.push({ t: 'div', io: ioOf(i), arm, a0, a1, m: bar.material, name: p.name, tg: tag(p.name, px, BELT + 0.45, pz) });
    } else if (p.t === 'door') {
      // Porte de sécurité : deux montants et un panneau grillagé qui pivote d'un quart de tour
      const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot; tgt.add(g);
      const dk2 = mat(0x2b3138), yl = mat(0xf2c200, { roughness: 0.5 });
      for (const b2 of [-0.48, 0.48]) g.add(mesh(geoBox(0.06, 1.6, 0.06), dk2, 0.45, 0.8, b2));
      g.add(mesh(geoBox(0.06, 0.06, 1.0), dk2, 0.45, 1.6, 0));
      const hinge = new THREE.Group(); hinge.position.set(0.45, 0, -0.45); g.add(hinge);
      const pm = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.5, metalness: 0.4, transparent: true, opacity: 0.45 });
      hinge.add(mesh(geoBox(0.02, 1.3, 0.88), pm, 0, 0.75, 0.45));
      for (const [y2, h2] of [[0.1, 0.04], [1.4, 0.04]]) hinge.add(mesh(geoBox(0.035, h2, 0.9), yl, 0, y2, 0.45));
      for (const z2 of [0.02, 0.88]) hinge.add(mesh(geoBox(0.035, 1.34, 0.04), yl, 0, 0.75, z2));
      live.push({ t: 'door', io: ioOf(i), hinge, name: p.name, tg: tag(p.name, cx + dv[0] * 0.45, 1.85, cz + dv[1] * 0.45) });
    } else if (p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code')) {
      const io = ioOf(i);
      if (p.kind === 'bal') { // plateau de pesée et petit afficheur sur le côté
        tgt.add(mesh(geoBox(0.96, 0.02, 0.96), mat(0x9aa4b2, { metalness: 0.6 }), cx, 0.02, cz));
        tgt.add(mesh(geoBox(0.04, 0.5, 0.04), M.post, cx + q[0] * 0.48, 0.25, cz + q[1] * 0.48));
        tgt.add(mesh(geoBox(0.16, 0.1, 0.06), mat(0x1c2128), cx + q[0] * 0.48, 0.55, cz + q[1] * 0.48));
      } else { // lecteur au-dessus de la bande
        tgt.add(mesh(geoBox(0.04, 1.2, 0.04), M.post, cx + q[0] * 0.45, 0.6, cz + q[1] * 0.45));
        tgt.add(mesh(geoBox(0.04, 0.04, 0.45), M.post, cx + q[0] * 0.22, 1.18, cz + q[1] * 0.22).rotateY(rot));
        tgt.add(mesh(geoBox(0.18, 0.1, 0.18), mat(0x2b3a48), cx, 1.12, cz));
      }
      live.push({ t: 'meas', io, name: p.name, bal: p.kind === 'bal', tg: tag(p.name, cx + q[0] * 0.48, p.kind === 'bal' ? 0.75 : 1.35, cz + q[1] * 0.48) });
    } else if (p.t === 'sens') {
      const ex = cx, ez = cz, y = p.kind === 'las' ? 0.85 : (BEAM[p.lvl || 'bas'] || BEAM.bas), io = ioOf(i);
      const hm = api.beltAt(p.x, p.y, true), off = hm && hm.mach ? 0.47 : 0.38; // sur une plate-forme : les montants passent à côté du plateau
      const side = (s) => [ex + q[0] * off * s, ez + q[1] * off * s];
      if (p.kind === 'opt') {
        for (const s of [-1, 1]) { const [x, z] = side(s); tgt.add(mesh(geoBox(0.04, y + 0.08, 0.04), M.post, x, (y + 0.08) / 2, z)); }
        const bm = new THREE.MeshBasicMaterial({ color: 0xff6b5e, transparent: true, opacity: 0.8 });
        const beam = mesh(geoBox(0.012, 0.012, 0.76), bm, ex, y, ez); beam.rotation.y = rot;
        tgt.add(beam); const [lx, lz] = side(1); live.push({ t: 'opt', io, bm, nf: !!p.nf, tg: tag(p.name, lx, y + 0.16, lz, LV[p.lvl] || 0) });
      } else if (p.kind === 'ind') {
        const [x, z] = side(1);
        tgt.add(mesh(geoBox(0.04, y, 0.04), M.post, x, y / 2, z));
        const head = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 16), M.ind.clone());
        head.rotation.x = Math.PI / 2; const hold = new THREE.Group(); hold.add(head);
        hold.position.set(ex + q[0] * 0.33, y, ez + q[1] * 0.33); hold.rotation.y = rot; tgt.add(hold);
        live.push({ t: 'ind', io, m: head.material, nf: !!p.nf, tg: tag(p.name, x, y + 0.16, z, LV[p.lvl] || 0) });
      } else {
        // Laser : il vise vers l'amont du convoyeur, sur 5 cases au plus.
        const [x, z] = side(1);
        tgt.add(mesh(geoBox(0.05, y + 0.06, 0.05), M.post, x, (y + 0.06) / 2, z));
        const bm = new THREE.MeshBasicMaterial({ color: 0xff3b2e, transparent: true, opacity: 0.85 });
        const beam = new THREE.Mesh(geoBox(1, 0.01, 0.01), bm); beam.geometry = beam.geometry.clone(); beam.geometry.translate(-0.5, 0, 0);
        const g = new THREE.Group(); g.position.set(ex, y, ez); g.rotation.y = rot; g.add(beam); tgt.add(g);
        live.push({ t: 'las', io, beam, name: p.name, tg: tag(p.name, x, y + 0.16, z) });
      }
    } else if (p.t === 'stop') {
      const io = ioOf(i);
      const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot;
      for (const s of [-1, 1]) g.add(mesh(geoBox(0.05, 0.62, 0.05), M.post, 0, 0.31, 0.36 * s));
      const bar = mesh(geoBox(0.05, 0.12, 0.66), M.stop, 0, 0.5, 0); g.add(bar); tgt.add(g);
      live.push({ t: 'stop', io, bar, tg: tag(p.name, ...world(g, 0, 0.95, 0.36).toArray()) });
    } else if (p.t === 'tank') {
      // Citerne : le liquide suit le niveau (échelle Y), les vannes s'allument quand elles laissent passer.
      const o = models.citerne.clone(true); o.position.set(cx, 0, cz); o.scale.setScalar(0.92); tgt.add(o);
      const liq = o.getObjectByName('Liquide');
      const vm = (n) => { const v = o.getObjectByName(n); if (!v || !v.material) return null; v.material = v.material.clone(); return v.material; };
      live.push({ t: 'tank', k: kTank++, liq, vin: vm('Vanne remplissage'), vout: vm('Vanne vidange'), name: p.name, tg: tag(p.name, cx, 2.25, cz) });
    } else if (p.t === 'vfd') {
      const g = new THREE.Group(); g.position.set(cx + q[0] * 0.43, 0, cz + q[1] * 0.43); g.rotation.y = rot;
      const box = mesh(geoBox(0.3, 0.5, 0.12), M.vfd.clone(), 0, 0.8, 0); g.add(box);
      g.add(mesh(geoBox(0.04, 0.55, 0.04), M.post, 0, 0.275, 0)); tgt.add(g);
      live.push({ t: 'vfd', io: IO.findIndex((dd) => dd.name === p.name + '_ETAT'), iv: IO.findIndex((dd) => dd.name === p.name + '_VIT'), m: box.material, name: p.name, tg: tag(p.name, ...world(g, 0, 1.18, 0).toArray()) });
    }
  }
  function deco3d(p, cx, cz, rot, dv, q) {
    const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rot; tgt.add(g); // +X : la direction de la pièce
    if (p.kind === 'marquage') {
      const t = hatchTex(), m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
      const o = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96), m); o.rotation.x = -Math.PI / 2; o.position.y = 0.004; g.add(o);
      o.userData.floor = true;
    } else if (p.kind === 'barriere') {
      const y = mat(0xf2c200, { roughness: 0.5 }), dk = mat(0x2b3138);
      for (const b2 of [-0.48, 0, 0.48]) g.add(mesh(geoBox(0.05, 1.1, 0.05), dk, 0.45, 0.55, b2));
      for (const h of [0.55, 1.05]) g.add(mesh(geoBox(0.04, 0.06, 1.0), y, 0.45, h, 0));
      g.add(mesh(geoBox(0.02, 0.18, 1.0), y, 0.45, 0.12, 0)); // plinthe
    } else if (p.kind === 'rayonnage') {
      const bl = mat(0x3f7fc4, { roughness: 0.5 }), or = mat(0xf2a23a, { roughness: 0.5 });
      for (const a2 of [-0.45, -0.05]) for (const b2 of [-0.46, 0.46]) g.add(mesh(geoBox(0.05, 2.6, 0.05), bl, a2, 1.3, b2));
      for (const h of [0.2, 1.05, 1.85, 2.55]) {
        for (const a2 of [-0.45, -0.05]) g.add(mesh(geoBox(0.04, 0.07, 0.96), or, a2, h, 0));
        g.add(mesh(geoBox(0.42, 0.03, 0.94), MAT.wood, -0.25, h + 0.03, 0));
        if (h < 2.5) { g.add(mesh(geoBox(0.34, 0.36, 0.4), MAT.card, -0.25, h + 0.23, -0.22)); if (h > 1) g.add(mesh(geoBox(0.34, 0.26, 0.34), MAT.card, -0.25, h + 0.18, 0.24)); }
      }
    } else if (p.kind === 'armoire') {
      const c = mat(0xc3cad4, { roughness: 0.55, metalness: 0.3 });
      g.add(mesh(geoBox(0.4, 2.0, 0.8), c, -0.2, 1.0, 0));
      g.add(mesh(geoBox(0.01, 1.9, 0.01), mat(0x5f6873), 0.005, 1.0, 0)); // fente entre les deux portes
      for (const b2 of [-0.06, 0.06]) g.add(mesh(geoBox(0.03, 0.18, 0.025), mat(0x2b3138), 0.015, 1.1, b2)); // poignées
      g.add(mesh(geoBox(0.01, 0.12, 0.12), mat(0xf2c200), 0.005, 1.65, 0.25)); // signe « danger électrique »
      g.add(mesh(geoBox(0.4, 0.1, 0.8), mat(0x2b3138), -0.2, 0.05, 0)); // socle
    } else {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 24), mat(0xff7a1a, { roughness: 0.6 })); c.position.y = 0.37; g.add(c);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.1, 24), mat(0xf2f2f2, { roughness: 0.4 })); band.position.y = 0.42; g.add(band);
      g.add(mesh(geoBox(0.36, 0.04, 0.36), mat(0x2b3138), 0, 0.02, 0));
    }
    void dv; void q;
  }
  // Caisses : une réserve de 24, réutilisées à chaque image
  boxes = [];
  for (let b = 0; b < MAX_BOXES; b++) {
    const ms = [MAT.card.clone(), MAT.metalBox.clone()];
    for (const c of [0xd64541, 0x3fae5a, 0x3f7fd6]) { const m = MAT.card.clone(); m.color.setHex(c); ms.push(m); } // caisses peintes
    ms.forEach((m) => { m.transparent = true; });
    const o = new THREE.Mesh(geoBox(BOX_W, 1, BOX_W), ms[0]); o.visible = false; o.userData.ms = ms; root.add(o); boxes.push(o);
  }
  // Ombres : tout projette et reçoit, sauf les faisceaux, le verre et le sol (qui reçoit seulement)
  root.traverse((o) => {
    if (!o.isMesh) return;
    const see = o.material && !o.material.isMeshBasicMaterial && !(o.material.transparent && o.material.opacity < 0.9 && !boxes.includes(o));
    o.castShadow = see && !o.userData.floor; o.receiveShadow = !!(o.material && !o.material.isMeshBasicMaterial);
  });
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
      if (it.tex) it.tex.offset.x = -api.beltPhase(it.name);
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
    } else if (it.t === 'colsens') {
      const v = it.io >= 0 ? Math.round(st[ST.IO + it.io]) : 0, C = [0, 0xd64541, 0x3fae5a, 0x3f7fd6, 0xe6e9ed];
      it.led.emissive.setHex(C[v] || 0); it.led.emissiveIntensity = v ? 1.4 : 0;
      setTag(it.tg, it.name + ' ' + v, v ? 'on' : '');
    } else if (it.t === 'div') {
      const o2 = on(it.io); it.arm.rotation.y = o2 ? it.a1 : it.a0;
      setTag(it.tg, it.tg.text, o2 ? 'on' : '');
    } else if (it.t === 'door') {
      const op = !on(it.io); it.hinge.rotation.y = op ? -Math.PI / 2 : 0; // s'ouvre vers l'intérieur de la case
      setTag(it.tg, it.name + (op ? ' ouverte' : ''), op ? 'bad' : '');
    } else if (it.t === 'stop') {
      it.bar.position.y = on(it.io) ? 0.72 : 0.5;
    } else if (it.t === 'liftsens') {
      const dy = Math.max(0, Math.min(3, st[ST.LIFTS + it.k] || 0)) * 1.2 * BELT;
      it.objs.forEach((o, j) => { o.position.y = it.base[j] + dy; });
      it.tg.forEach((t, j) => { t.p.y = it.tbase[j] + dy; });
    } else if (it.t === 'lift') {
      const pos = Math.max(0, Math.min(it.top, st[ST.LIFTS + it.k] || 0)), at = Math.abs(pos - Math.round(pos)) <= 0.02;
      it.plat.position.y = BELT - 0.04 + pos * 1.2 * BELT;
      const m = on(it.im); it.plat.material.color.setHex(m ? 0xf2c46a : 0xffffff);
      setTag(it.tg, it.name + (!at ? ' …' : it.top === 1 ? (pos < 0.5 ? ' bas' : ' haut') : ' étage ' + Math.round(pos)), at ? '' : 'on');
    } else if (it.t === 'light') {
      const lit = it.ios.map((io) => on(io)), s2 = on(it.is);
      it.ms.forEach((m, k) => { m.emissiveIntensity = lit[k] ? 1.6 : 0; m.opacity = lit[k] ? 1 : 0.55; });
      it.bz.emissiveIntensity = s2 && (performance.now() % 600) < 300 ? 0.6 : 0;
      setTag(it.tg, it.name + (s2 ? ' ♪' : ''), lit[2] ? 'bad' : lit.some((v) => v) || s2 ? 'on' : '');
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
    const k = ST.BOXES + b * ST.BF, code = Math.round(st[k + 4]), h = BOX_H[(code >> 1) & 3] || BOX_H[1], pc = (code >> 3) & 3;
    const m = o.userData.ms[pc ? 1 + pc : code & 1];
    if (o.material !== m) o.material = m;
    m.opacity = Math.max(0, Math.min(1, st[k + 3]));
    o.visible = m.opacity > 0.02;
    o.scale.y = h;
    const stacked = (st[k + 5] || 0) >= 16; // posée sur une palette : plus petite (2 × 2 places)
    o.scale.x = o.scale.z = stacked ? 0.75 : 1;
    // Le cœur donne la position en cases et la hauteur en « niveaux » : 1 = posée sur la bande.
    o.position.set(st[k] - sc.w / 2, st[k + 2] * BELT + h / 2, st[k + 1] - sc.h / 2);
    const under = api.beltAt(st[k], st[k + 1]); o.rotation.y = under ? -under.ang * Math.PI / 180 : 0; // dans le sens de la bande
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
  if (k !== key) { key = k; build(); if (picked >= 0) fillCard(); if (camMode === 'edit' && !ed) showMarks(null); }
  syncControls(); if (camMode === 'edit') syncGizmo();
  if (gridLines && api.grid) gridLines.visible = api.grid(); // bouton « Grille »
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
    TX = await loadTextures(api.ver);
    MAT = makeMaterials();
    models = await loadModels(api.ver);
    restyle(models.conv, { 'Châssis': MAT.frame, 'Pieds': MAT.steel, 'Rouleaux': MAT.roller });
    const bande = models.conv.getObjectByName(nameOf('Bande transporteuse')); if (bande) bande.visible = false; // remplacée par la toile
    restyle(models.verin, { 'Corps': MAT.steel, 'Support': MAT.dark, 'Etage 1': MAT.roller, 'Tige': MAT.roller });
    restyle(models.citerne, { 'Pieds': MAT.steel, 'Cerclage': MAT.steel });
    key = ''; resize(); resetCamera();
  } else resize();
  running = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
}

export function stop() { running = false; cancelAnimationFrame(raf); }
