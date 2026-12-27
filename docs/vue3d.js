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
const BOX_TOP = 0.60;                       // hauteur de la plus grande caisse possible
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
    nose: new THREE.MeshStandardMaterial({ color: 0x302a29, roughness: 0.85 }), // la toile enroulée sur son tambour (teinte moyenne de la toile)
  };
}
// Les modèles gardent leurs formes ; leurs matières passent au nouveau style
function restyle(o, map) {
  const byName = {}; Object.keys(map).forEach((k) => { byName[nameOf(k)] = map[k]; });
  o.traverse((m) => { if (m.isMesh && byName[m.name]) m.material = byName[m.name]; });
}

// Styles de convoyeur, au choix dans la vue (réglage du site, gardé dans le navigateur). f : le modèle ; haut : hauteur des
// flancs, pour dessiner les courbes pareil ; tube : flancs en tubes ; acier : pieds en acier brossé ; bande : teinte de la
// toile (facteurs appliqués à sa texture, qui garde son tissage) ; nez : la même teinte, unie, pour ses bouts enroulés.
const STYLES = {
  tole: { f: 'convoyeur', haut: 0.10, acier: true },
  tube: { f: 'convoyeur-tube', haut: 0.10, tube: true },
  atelier: { f: 'convoyeur-atelier', haut: 0.16 },
  classique: { f: 'convoyeur-classique', haut: 0.13, bande: [0.92, 11.1, 4.3], nez: 0x2e8b57 },
};
let styleId = 'tole';
const convModels = {}, stylePending = {}, styleMats = {};
// Toile et nez du style en cours (la toile teintée garde la texture commune)
function toileOf(S) { if (!S.bande) return MAT.belt; const k = 't' + S.f; if (!styleMats[k]) { styleMats[k] = MAT.belt.clone(); styleMats[k].color.setRGB(S.bande[0], S.bande[1], S.bande[2]); } return styleMats[k]; }
function nezOf(S) { if (!S.nez) return MAT.nose; const k = 'n' + S.f; return styleMats[k] || (styleMats[k] = new THREE.MeshStandardMaterial({ color: S.nez, roughness: 0.85 })); }
// Prépare un modèle de convoyeur : sa bande de catalogue est cachée (dans l'usine, la toile la remplace), ses pieds passent
// à l'acier brossé si le style le veut, et l'on note leur hauteur (pour les étirer quand la bande est en hauteur).
function prepConv(id) {
  const m = convModels[id];
  if (STYLES[id].acier) restyle(m, { 'Pieds': MAT.steel });
  const bande = node(m, 'Bande transporteuse'); if (bande) bande.visible = false;
  const pd = node(m, 'Pieds'); m.userData.pied = pd ? new THREE.Box3().setFromObject(pd).max.y : 0.44;
}
function loadStyle(id) {
  if (!stylePending[id]) stylePending[id] = new GLTFLoader().loadAsync('modeles3d/' + STYLES[id].f + '.glb?v=' + encodeURIComponent(api.ver))
    .then((g) => { convModels[id] = g.scene; prepConv(id); return true; }).catch(() => { stylePending[id] = null; return false; });
  return stylePending[id];
}
// Change le style des convoyeurs : charge son modèle au besoin, puis l'usine se redessine. Renvoie false si le style est
// inconnu ou si son modèle n'a pas pu être chargé (hors connexion, par exemple) : rien ne change alors.
export async function setStyle(id) {
  if (!Object.prototype.hasOwnProperty.call(STYLES, id) || !models) return false;
  if (!(await loadStyle(id))) return false;
  styleId = id; models.conv = convModels[id]; key = '';
  return true;
}
// Modèles fabriqués par docs/modeles3d/fabrique/blender_pieces.py, avec Blender
const MODELES = { conv: 'convoyeur', verin: 'verin', citerne: 'citerne', arrivee: 'arrivee', bac: 'bac', ascenseur: 'ascenseur', table: 'table', palette: 'palette',
  butee: 'butee', variateur: 'variateur', aiguillage: 'aiguillage', porte: 'porte', immaterielle: 'immaterielle', colonne: 'colonne', capteurs: 'capteurs', balance: 'balance',
  code: 'capteur-code', couleur: 'capteur-couleur', barriere: 'barriere', rayonnage: 'rayonnage', armoire: 'armoire', cone: 'cone' };
async function loadModels(v) {
  const ld = new GLTFLoader(), q = '?v=' + encodeURIComponent(v), keys = Object.keys(MODELES);
  const list = await Promise.all(keys.map((k) => ld.loadAsync('modeles3d/' + MODELES[k] + '.glb' + q)));
  const out = {}; keys.forEach((k, j) => { out[k] = list[j].scene; });
  return out;
}
// Copie d'un modèle (ou d'un de ses éléments), avec ses propres matières pour celles qui changent de couleur
function copie(o, own) {
  const c = o.clone(true);
  if (own) c.traverse((m) => { if (m.isMesh && own.indexOf(m.name) >= 0) m.material = m.material.clone(); });
  return c;
}
const node = (o, n) => o.getObjectByName(nameOf(n));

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
  controls.screenSpacePanning = false; // déplacer la vue, c'est glisser le long du sol : le point visé reste sur le sol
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
  // Clic droit (sans glisser) ou appui long au doigt sur une pièce : son menu
  let rDown = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { rDown = { x: e.clientX, y: e.clientY }; }, true);
  const menuAt = (x, y, finger) => {
    const i = partUnder(x, y);
    if (i < 0 || !api.partMenu) return;
    // au doigt, le geste en cours s'arrête là : le doigt qui se lève ne pose rien et ne choisit rien de plus
    if (finger) { if (ed) { ed = null; showMarks(null); showGhost(null); } down = null; }
    showCard(-1); api.partMenu(i, x, y);
  };
  renderer.domElement.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (rDown && Math.hypot(e.clientX - rDown.x, e.clientY - rDown.y) > 6) return;
    menuAt(e.clientX, e.clientY);
  });
  // Au doigt : appui long (compté par le site, voir longPress), sauf pendant qu'on pose une pièce
  if (api.longPress) api.longPress(renderer.domElement, (x, y) => { const t = api.tool(); if (!editing() || t === 'sel' || t === 'move') menuAt(x, y, true); });
  // Deux doigts qui tournent l'un autour de l'autre : la vue tourne du même angle autour du point visé (le geste des cartes),
  // en plus de pincer (zoomer) et de glisser à deux doigts (tourner et incliner), que gère OrbitControls.
  const tw = new Map(), UP = new THREE.Vector3(0, 1, 0);
  let twA = null;
  const twAngle = () => { const p = [...tw.values()]; return Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x); };
  renderer.domElement.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; tw.set(e.pointerId, { x: e.clientX, y: e.clientY }); twA = tw.size === 2 ? twAngle() : null; });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!tw.has(e.pointerId)) return;
    tw.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (tw.size !== 2 || twA == null || !controls.enabled) return;
    const a = twAngle(); let d = a - twA; twA = a;
    if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(d) > 0.6) return; // saut d'angle (un doigt relevé puis reposé) : ignoré
    camera.position.sub(controls.target).applyAxisAngle(UP, d).add(controls.target);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) renderer.domElement.addEventListener(ev, (e) => { tw.delete(e.pointerId); twA = null; });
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
  else if (t !== 'sel' && t !== 'move') showGhost(api.hover(pt));
}
function edMove(e) {
  if (!ed) { if (e.pointerType === 'mouse' && e.buttons === 0) { const pt = pointAt(e), t = api.tool(); showGhost(pt && t !== 'sel' && t !== 'move' ? api.hover(pt) : null); } return; }
  if (touches.size > 1) { ed = null; return; }
  if (Math.hypot(e.clientX - ed.x, e.clientY - ed.y) > 8) ed.moved = true;
  const pt = pointAt(e), t = api.tool();
  if (!pt) return;
  if (t === 'conv') showMarks(api.convTo(pt));
  else if (t !== 'sel' && t !== 'move' && ed.touch) { ed.pt = pt; showGhost(api.hover(pt)); } // au doigt : l'aperçu suit, lâcher pose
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
  showGhost(e.pointerType === 'mouse' && pt && t !== 'sel' && t !== 'move' ? api.hover(pt) : null);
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
// Boutons de la souris et gestes selon le mode et l'outil.
// Au doigt, partout : un doigt glissé déplace la vue (comme sur le plan 2D), deux doigts la font tourner, pincer zoome.
// Seule exception : en Édition avec un outil de pose (convoyeur, pièce, gomme), un doigt et le clic gauche servent à l'outil.
// camMode : 'view' (hors Édition), 'edit-free' (Édition avec « Sélection » ou « Déplacer la vue »), 'edit' (outil de pose).
function syncControls() {
  const t = editing() ? api.tool() : '';
  const m = !editing() ? 'view' : (t === 'sel' || t === 'move') ? 'edit-free' : 'edit';
  if (m === camMode) return;
  const was = camMode; camMode = m;
  if (m === 'view') {
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    showMarks(null); if (tc) tc.detach(); gizKey = '';
  } else {
    const free = m === 'edit-free';
    controls.mouseButtons = { LEFT: free ? THREE.MOUSE.PAN : null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    controls.touches = { ONE: free ? THREE.TOUCH.PAN : null, TWO: THREE.TOUCH.DOLLY_ROTATE };
    if (was === 'view' || was === '') showCard(-1);
  }
}

// Pièce sous le doigt : la première pièce touchée par le rayon (les caisses n'en sont pas).
function partUnder(cx, cy) {
  const r = renderer.domElement.getBoundingClientRect();
  P2.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(P2, camera);
  for (const h of ray.intersectObjects(root.children, true)) {
    let o = h.object;
    while (o && o !== root && o.userData.part == null) o = o.parent;
    if (o && o !== root && o.userData.part != null) return o.userData.part;
  }
  return -1;
}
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

// La vue est-elle à sa place de départ ? (« Recentrer » ne s'offre que si elle a bougé)
export function atHome() {
  if (!camera || !controls) return true;
  const sc = api.scene, s = Math.max(sc.w, sc.h), p = camera.position, g = controls.target;
  return Math.abs(p.x - s * 0.32) + Math.abs(p.y - s * 0.52) + Math.abs(p.z - s * 0.62) + Math.abs(g.x) + Math.abs(g.y - 0.5) + Math.abs(g.z) < 0.02;
}
export function resetCamera() {
  const sc = api.scene, s = Math.max(sc.w, sc.h), damp = controls.enableDamping;
  // L'élan d'un geste encore en cours est d'abord vidé : sinon il déplacerait la vue juste après l'avoir recentrée
  controls.enableDamping = false; controls.update();
  controls.target.set(0, 0.5, 0);
  camera.position.set(s * 0.32, s * 0.52, s * 0.62);
  controls.update();
  controls.enableDamping = damp;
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
// Tube rond le long d'une courbe (flancs du style tubulaire) : au rayon r, à la hauteur y.
function arcTube(sc, g, r, y, rad) {
  const n = Math.max(8, Math.ceil(Math.abs(g.sw) / 0.1)), m = 8, pos = [], idx = [];
  for (let k = 0; k <= n; k++) {
    const ph = g.phi0 + k / n * g.sw, c = Math.cos(ph), s = Math.sin(ph);
    for (let j = 0; j < m; j++) { const a = j / m * 2 * Math.PI, rr = r + rad * Math.cos(a); pos.push(g.cx + rr * c - sc.w / 2, y + rad * Math.sin(a), g.cy + rr * s - sc.h / 2); }
    if (k) for (let j = 0; j < m; j++) { const a0 = (k - 1) * m + j, a1 = (k - 1) * m + (j + 1) % m; idx.push(a0, a0 + m, a1, a1, a0 + m, a1 + m); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}
// Décor de la vue 3D pour chaque thème du site : fond, teinte du sol (plain : sol uni), quadrillage, marquage jaune
const DECO = {
  pupitre: { bg: 0x1c2024, floor: 0x767d86, grid: 0xaab2bb, gridA: 0.22 },
  folio: { bg: 0xf5f6f4, floor: 0xffffff, plain: true, grid: 0x14263a, gridA: 0.3 },
  atelier: { bg: 0x9fb1c4, floor: 0xffffff, grid: 0x5d646d, gridA: 0.35, mark: true },
};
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
  // Ambiance selon le thème du site : Pupitre, studio sombre ; Folio, maquette blanche ; Atelier, jour et marquage jaune au sol
  const deco = DECO[api.theme ? api.theme() : 'pupitre'] || DECO.pupitre;
  scene3.background.set(deco.bg); floor.material.color.set(deco.floor);
  if (deco.plain) { floor.material.map = null; floor.material.needsUpdate = true; }
  if (deco.mark) {
    const mm = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.85 }), e = 0.14, t = 0.09;
    for (const [bw, bh, bx, bz] of [[sc.w - 2 * e, t, 0, -sc.h / 2 + e], [sc.w - 2 * e, t, 0, sc.h / 2 - e], [t, sc.h - 2 * e, -sc.w / 2 + e, 0], [t, sc.h - 2 * e, sc.w / 2 - e, 0]]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), mm); b.rotation.x = -Math.PI / 2; b.position.set(bx, 0.003, bz); b.userData.floor = true; root.add(b);
    }
  }
  // Lumière principale : son ombre couvre toute l'usine
  const S = Math.max(sc.w, sc.h) / 2 + 2;
  keyL.position.set(-S * 0.7, S * 1.4, S * 0.9); keyL.target.position.set(0, 0, 0);
  Object.assign(keyL.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 0.5, far: S * 5 }); keyL.shadow.camera.updateProjectionMatrix();
  const pts = [];
  for (let i = 0; i <= sc.w; i++) pts.push(i - sc.w / 2, 0.001, -sc.h / 2, i - sc.w / 2, 0.001, sc.h / 2);
  for (let j = 0; j <= sc.h; j++) pts.push(-sc.w / 2, 0.001, j - sc.h / 2, sc.w / 2, 0.001, j - sc.h / 2);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  gridLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: deco.grid, transparent: true, opacity: deco.gridA }));
  gridLines.visible = !api.grid || api.grid(); root.add(gridLines);
  // Bandes portant un variateur (leur moteur est dessiné), ascenseurs (numéro)
  const vfdOn = new Set(), liftNo = {}; let nl = 0;
  sc.parts.forEach((p, i) => { if (p.t === 'lift') liftNo[i] = nl++; if (p.t === 'vfd') { const h = api.beltAt(p.x, p.y); if (h) vfdOn.add(h.i); } });
  const ioOf = (i, kind) => IO.findIndex((d) => d.part === i && (!kind || d.kind === kind));
  const motorIo = (name) => IO.findIndex((d) => d.name === name && d.kind === 'motor');
  // Le motoréducteur d'un moteur se dessine en tête de ligne : sur la bande qu'aucune autre bande du même moteur ne suit
  // (à défaut, sur la première bande ou la première courbe de ce moteur).
  const motorAt = {};
  sc.parts.forEach((p, i) => {
    if ((p.t !== 'conv' && p.t !== 'courbe') || motorIo(p.name) < 0) return;
    let head = false;
    if (p.t === 'conv') { const w = api.worldOf(p, (p.len || 1) / 2 + 0.12, 0), h = api.beltAt(w[0], w[1]); head = !(h && h.i !== i && h.p.name === p.name); }
    const cur = motorAt[p.name];
    if (!cur || (head && !cur.head)) motorAt[p.name] = { i, head };
  });
  const CS = STYLES[styleId], H0 = models.conv.userData.pied || 0.44; // style des convoyeurs, hauteur de ses pieds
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
  function conv3d(p, i) {
    const L = p.len || 1, n = Math.max(1, Math.round(L)), z = p.z || 0;
    const g = new THREE.Group(); g.position.set(p.x - sc.w / 2, z, p.y - sc.h / 2); g.rotation.y = -(p.a || 0) * Math.PI / 180; root.add(g);
    // Bout libre : rien ne continue la ligne à ce bout (ni bande ou courbe à la même hauteur, ni ascenseur, ni table tournante)
    const libre = (s) => { const w = api.worldOf(p, s * (L / 2 + 0.12), 0), h = api.beltAt(w[0], w[1], true); return !(h && h.i !== i && (h.mach || Math.abs((h.z || 0) - z) < 0.05)); };
    const tete = libre(1), queue = libre(-1);
    // Le châssis : le modèle d'un mètre, répété (et étiré un peu si la longueur n'est pas un nombre entier de mètres)
    for (let k = 0; k < n; k++) {
      const o = models.conv.clone(true); o.scale.x = L / n; o.position.x = -L / 2 + (k + 0.5) * L / n; g.add(o);
      // Les tambours du modèle servent au catalogue : dans l'usine, la toile continue d'un mètre à l'autre
      const rl = node(o, 'Rouleaux'); if (rl) rl.visible = false;
      // Paliers du tambour : seulement aux bouts libres (le modèle les donne au bout +X ; retournés pour le bout -X)
      const bo = node(o, 'Bouts');
      if (bo) { bo.visible = tete && k === n - 1; if (queue && k === 0) { const b2 = bo.clone(true); b2.visible = true; b2.rotation.y = Math.PI; o.add(b2); } }
      // Bande en hauteur : ses piétements s'allongent jusqu'au sol (le modèle les donne pour une bande posée)
      const pd = node(o, 'Pieds'); if (pd && z > 0.01) { pd.scale.y = (H0 + z) / H0; pd.position.y = -z; }
      const mot = node(o, 'Moteur');
      if (!mot) continue;
      // Un seul motoréducteur par moteur, en tête de ligne (au bout +X), ou sous un variateur.
      mot.visible = k === n - 1 && ((motorAt[p.name] && motorAt[p.name].i === i) || vfdOn.has(i));
      if (mot.visible) {
        mot.material = mot.material.clone(); const c0 = mot.material.color.getHex();
        const v = sc.parts.find((q) => q.t === 'vfd' && api.beltAt(q.x, q.y) && api.beltAt(q.x, q.y).i === i);
        const iv = v ? IO.findIndex((dd) => dd.name === v.name + '_VIT') : -1, im = v ? -1 : motorIo(p.name);
        live.push({ t: 'motor', m: mot.material, c0, im, iv, tg: im >= 0 ? tag(p.name, ...world(o, 0.33, 0.75, 0.40).toArray()) : null });
      }
    }
    if (p.rol) { for (let a = -L / 2 + 0.125; a < L / 2; a += 0.25) { const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 16), MAT.roller); r2.rotation.x = Math.PI / 2; r2.position.set(a, BELT - 0.015, 0); g.add(r2); } }
    else {
      // Bande en toile qui défile au rythme réel du tapis (texture décalée). À un bout libre, elle s'arrête 5 cm plus tôt
      // et s'enroule sur son tambour ; dessous, la sole qui la porte et le brin de retour.
      const e0 = queue ? 0.05 : 0, e1 = tete ? 0.05 : 0, Lb = L - e0 - e1, xb = (e0 - e1) / 2, nm = nezOf(CS);
      const bt = TX.BeltFabric.clone(); bt.repeat.set(Lb, 0.6); bt.needsUpdate = true;
      const bm = toileOf(CS).clone(); bm.map = bt;
      g.add(mesh(geoBox(Lb, 0.04, 0.6), bm, xb, BELT - 0.02, 0));
      g.add(mesh(geoBox(Lb, 0.05, 0.596), MAT.dark, xb, BELT - 0.065, 0)); g.add(mesh(geoBox(Lb, 0.006, 0.6), nm, xb, BELT - 0.097, 0));
      for (const s of [-1, 1]) {
        if (!(s > 0 ? tete : queue)) continue;
        const kn = 'nez' + s, nz = new THREE.Mesh(shared[kn] || (shared[kn] = new THREE.CylinderGeometry(0.05, 0.05, 0.6, 16, 1, false, s > 0 ? 0 : Math.PI, Math.PI)), nm);
        nz.rotation.x = Math.PI / 2; nz.position.set(s * (L / 2 - 0.05), BELT - 0.05, 0); g.add(nz);
      }
      live.push({ t: 'belt', name: p.name, tex: bt });
    }
  }
  function curve3d(p, i) {
    const z = p.z || 0, cg = api.curveGeo(p), g = new THREE.Group(); g.position.y = z; root.add(g);
    const bt = TX.BeltFabric.clone(); bt.repeat.set(1, 0.6); bt.needsUpdate = true;
    const bm = toileOf(CS).clone(); bm.map = bt; bm.side = THREE.DoubleSide;
    g.add(new THREE.Mesh(arcStrip(sc, cg, cg.r - 0.3, cg.r + 0.3, BELT, BELT), bm));
    // Longerons comme ceux des bandes droites du style choisi, dans la même matière
    const chassis = node(models.conv, 'Châssis'), fm = (chassis && chassis.material ? chassis.material : MAT.frame).clone(); fm.side = THREE.DoubleSide;
    if (CS.tube) {
      // deux tubes par côté ; la sole se voit entre eux
      for (const d of [-1, 1]) { g.add(new THREE.Mesh(arcTube(sc, cg, cg.r + d * 0.325, BELT - 0.023, 0.021), fm)); g.add(new THREE.Mesh(arcTube(sc, cg, cg.r + d * 0.325, BELT - 0.103, 0.015), fm)); }
      const dm = MAT.dark.clone(); dm.side = THREE.DoubleSide;
      g.add(new THREE.Mesh(arcStrip(sc, cg, cg.r - 0.3, cg.r + 0.3, BELT - 0.09, BELT - 0.09), dm));
    } else {
      // âme dehors, aile du dessus au ras de la toile, fond dessous
      for (const d of [-1, 1]) {
        g.add(new THREE.Mesh(arcStrip(sc, cg, cg.r + d * 0.335, cg.r + d * 0.335, BELT - CS.haut, BELT - 0.002), fm));
        g.add(new THREE.Mesh(arcStrip(sc, cg, cg.r + d * 0.302, cg.r + d * 0.335, BELT - 0.002, BELT - 0.002), fm));
      }
      g.add(new THREE.Mesh(arcStrip(sc, cg, cg.r - 0.335, cg.r + 0.335, BELT - CS.haut, BELT - CS.haut), fm)); // dessous
    }
    const at = (t, l) => { const ph = cg.phi0 + t * cg.sw; return [cg.cx + (cg.r + l) * Math.cos(ph) - sc.w / 2, cg.cy + (cg.r + l) * Math.sin(ph) - sc.h / 2]; };
    // Un repère posé sur la courbe : son axe X suit la bande, son axe Z part vers l'extérieur du virage
    const onArc = (t) => { const q2 = at(t, 0), h = new THREE.Group(); h.position.set(q2[0], 0, q2[1]); h.rotation.y = Math.PI / 2 - (cg.phi0 + t * cg.sw); g.add(h); return h; };
    // Piétements et motoréducteur : ceux du modèle de convoyeur, posés le long de la courbe
    const pied = models.conv.getObjectByName(nameOf('Pieds')), moteur = models.conv.getObjectByName(nameOf('Moteur'));
    if (pied) for (const t of Math.abs(cg.sw) * cg.r > 1.2 ? [0.2, 0.8] : [0.5]) {
      const pd = pied.clone(); pd.scale.y = (H0 + z) / H0; pd.position.y = -z; onArc(t).add(pd);
    }
    if (CS.tube) for (const t of [0.1, 0.5, 0.9]) for (const d of [-1, 1]) onArc(t).add(mesh(geoBox(0.016, 0.07, 0.016), fm, 0, BELT - 0.065, d * 0.325)); // montants entre les deux tubes
    live.push({ t: 'belt', name: p.name, tex: bt });
    if (moteur && motorAt[p.name] && motorAt[p.name].i === i) {
      const m = at(0.5, 0.45), mot = moteur.clone(); mot.material = mot.material.clone(); mot.visible = true;
      mot.position.x = -0.43; onArc(0.5).add(mot); // le réducteur touche le longeron au milieu du virage
      live.push({ t: 'motor', m: mot.material, c0: mot.material.color.getHex(), im: motorIo(p.name), iv: -1, tg: tag(p.name, m[0], z + BELT + 0.2, m[1]) });
    }
    void i;
  }
  function part3d(p, i) {
    const cx = 0, cz = 0, q = [0, 1];
    const add = (o, x, y, z) => { o.position.set(x || 0, y || 0, z || 0); tgt.add(o); return o; };
    const own = (o, n) => { const m = node(o, n); if (!m) return null; m.material = m.material.clone(); return m.material; };
    if (p.t === 'lift') {
      // Ascenseur : montants et chaînes à la hauteur des étages, une traverse par étage, plateau à bande
      const o = add(copie(models.ascenseur)), top = (p.floors || 2) - 1, H = BELT + top * UP + BOX_TOP + 0.12; // tête au-dessus de la plus grande caisse au dernier étage
      for (const n of ['Montants', 'Chaînes']) node(o, n).scale.y = H;
      for (const n of ['Tête', 'Moteur']) node(o, n).position.y = H;
      const tr = node(o, 'Traverse');
      for (let k = 1; k <= top; k++) { const t = k === 1 ? tr : tr.clone(true); t.position.y = BELT + k * UP + 0.12; if (k > 1) o.add(t); }
      const plat = node(o, 'Plateau'), pm = own(o, 'Châssis du plateau');
      live.push({ t: 'lift', k: kLift++, top, plat, pm, im: ioOf(i, 'lm'), name: p.name, tg: tag(p.name, cx, H + 0.4, cz) });
    } else if (p.t === 'light') {
      // Colonne lumineuse : vert, orange, rouge, et la sonnerie au sommet
      const o = add(copie(models.colonne));
      const ms = ['Feu vert', 'Feu orange', 'Feu rouge'].map((n) => { const m = own(o, n); m.emissive = m.color.clone(); m.emissiveIntensity = 0; return m; });
      const bz = own(o, 'Sonnerie'); bz.emissive = new THREE.Color(0xffffff); bz.emissiveIntensity = 0;
      const io = (s2) => IO.findIndex((dd) => dd.name === p.name + s2);
      live.push({ t: 'light', ms, bz, ios: [io('_V'), io('_O'), io('_R')], is: io('_S'), name: p.name, tg: tag(p.name, cx, 2.25, cz) });
    } else if (p.t === 'deco') {
      if (p.kind === 'marquage') {
        const t = hatchTex(), m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
        const o = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96), m); o.rotation.x = -Math.PI / 2; o.position.y = 0.004; o.userData.floor = true; tgt.add(o);
      } else add(copie(models[p.kind] || models.cone));
    } else if (p.t === 'turn') {
      const o = add(copie(models.table)), top = node(o, 'Plateau');
      live.push({ t: 'turn', k: kTurn++, top, rot: 0, im: ioOf(i, 'tm'), name: p.name, tg: tag(p.name, cx, BELT + 0.6, cz) });
    } else if (p.t === 'pal') {
      const g = add(copie(models.palette));
      live.push({ t: 'pal', k: kPal++, g, name: p.name, tg: tag(p.name, cx, 0.9, cz) });
    } else if (p.t === 'push') {
      const o = models.verin.clone(true); tgt.add(o);
      const et = o.getObjectByName(nameOf('Etage 1')), tige = o.getObjectByName(nameOf('Tige'));
      const fr = o.getObjectByName(nameOf('Fin de course rentré')), fs = o.getObjectByName(nameOf('Fin de course sorti'));
      [fr, fs].forEach((f) => { if (f && f.material) f.material = f.material.clone(); });
      live.push({ t: 'push', k: kPush++, et, tige, fr, fs, ir: ioOf(i, 'rentre'), is: ioOf(i, 'sorti'), iv: ioOf(i, 'push'), tg: tag(p.name, ...world(o, -0.12, 1.02, 0).toArray()) });
    } else if (p.t === 'src') {
      add(copie(models.arrivee));
    } else if (p.t === 'bin') {
      add(copie(models.bac));
    } else if (p.t === 'sens' && p.kind === 'col') {
      // Capteur de couleur : tête au-dessus de la bande, sa diode prend la couleur lue
      const o = add(copie(models.couleur)), led = own(o, 'Diode'); led.emissive = new THREE.Color(0xffffff); led.emissiveIntensity = 0;
      live.push({ t: 'colsens', io: ioOf(i), led, name: p.name, tg: tag(p.name, cx + q[0] * 0.45, 1.25, cz + q[1] * 0.45) });
    } else if (p.t === 'div') {
      // Aiguillage : bras pivotant au coin d'entrée, du côté opposé à la sortie (modèle retourné pour un aiguillage à gauche)
      const o = add(copie(models.aiguillage)), left = p.side === 'gauche';
      if (left) o.scale.z = -1;
      const arm = node(o, 'Bras');
      live.push({ t: 'div', io: ioOf(i), arm, a0: 0, a1: -Math.PI / 4, name: p.name, tg: tag(p.name, -0.42, BELT + 0.5, left ? 0.42 : -0.42) });
    } else if (p.t === 'door') {
      // Porte, porte à verrou (boîtier sur le montant, voyant rouge tant qu'il la retient) ou barrière immatérielle (colonnes et faisceaux)
      const it = { t: 'door', io: ioOf(i), name: p.name, kind: p.kind || '', tg: tag(p.name, cx + 0.45, 1.9, cz) };
      if (p.kind === 'immat') {
        const o = add(copie(models.immaterielle));
        it.led = own(o, 'Voyant barrière'); it.ray = own(o, 'Faisceaux');
      } else {
        const o = add(copie(models.porte)), lock = node(o, 'Verrou');
        it.hinge = node(o, 'Battant');
        if (p.kind === 'verrou') { it.led = own(o, 'Voyant verrou'); it.bolt = node(o, 'Pêne'); it.k = Math.max(0, api.scene.parts.filter((q) => q.t === 'door' && q.kind === 'verrou').indexOf(p)); }
        else if (lock) lock.visible = false;
      }
      if (it.led) it.led.emissive = new THREE.Color(0x000000);
      if (it.ray) it.ray.emissive = new THREE.Color(0xff3b2f);
      live.push(it);
    } else if (p.t === 'sens' && (p.kind === 'bal' || p.kind === 'code')) {
      add(copie(p.kind === 'bal' ? models.balance : models.code));
      live.push({ t: 'meas', io: ioOf(i), name: p.name, bal: p.kind === 'bal', tg: tag(p.name, cx + q[0] * 0.48, p.kind === 'bal' ? 0.8 : 1.4, cz + q[1] * 0.48) });
    } else if (p.t === 'sens') {
      // Cellules : poteau et pied de chaque côté de la bande, têtes tournées vers la bande
      const y = p.kind === 'las' ? BEAM.bas : (BEAM[p.lvl || 'bas'] || BEAM.bas), io = ioOf(i);
      const hm = api.beltAt(p.x, p.y, true), off = hm && hm.mach ? 0.47 : 0.38; // sur une plate-forme : les montants passent à côté du plateau
      const piece = (n) => copie(node(models.capteurs, n));
      const post = (s, h) => { const po = piece('Poteau'); po.scale.y = h; add(po, 0, 0, off * s); add(piece('Pied'), 0, 0, off * s); };
      const head = (n, s, own2) => { const h = copie(node(models.capteurs, n), own2); h.rotation.y = s > 0 ? 0 : Math.PI; add(h, 0, y, off * s); const e = piece('Équerre'); e.rotation.y = h.rotation.y; add(e, 0, y, off * s); return h; };
      const look = api.sensLook ? api.sensLook(p) : p.kind === 'ind' ? 'inductif' : p.kind === 'las' ? 'las' : 'travers';
      if (look === 'visee') {
        // Détection directe : une tête sur un poteau au bord de la bande, sans réflecteur en face. Le faisceau part du
        // bord de la bande (30 cm de l'axe, comme dans le cœur) et la traverse sur la portée réglée.
        post(1, y + 0.08); head('Tête optique', 1);
        const bm = new THREE.MeshBasicMaterial({ color: 0x3fc1b0, transparent: true, opacity: 0.6 });
        const len = Math.max(0.1, Math.min(5, (p.reach || 60) / 100));
        tgt.add(mesh(geoBox(0.012, 0.012, len), bm, cx, y, cz + 0.30 - len / 2));
        live.push({ t: 'opt', io, bm, nf: !!p.nf, tg: tag(p.name, cx, y + 0.16, off, LV[p.lvl] || 0) });
      } else if (look === 'travers' && p.kind !== 'las') {
        for (const s of [-1, 1]) post(s, y + 0.08);
        head('Tête optique', 1); head('Réflecteur', -1);
        const bm = new THREE.MeshBasicMaterial({ color: 0xff6b5e, transparent: true, opacity: 0.8 });
        tgt.add(mesh(geoBox(0.012, 0.012, off * 2 - 0.2), bm, cx, y, cz));
        live.push({ t: 'opt', io, bm, nf: !!p.nf, tg: tag(p.name, cx, y + 0.16, off, LV[p.lvl] || 0) });
      } else if (look === 'inductif') {
        post(1, y + 0.04);
        const h = head('Tête inductive', 1, [nameOf('Bout inductif')]);
        const tip = h.getObjectByName(nameOf('Bout inductif')), m = tip.material; m.emissive = new THREE.Color(0x000000);
        live.push({ t: 'ind', io, m, nf: !!p.nf, tg: tag(p.name, cx, y + 0.16, off, LV[p.lvl] || 0) });
      } else {
        // Laser : il vise vers l'amont du convoyeur, sur 5 m au plus.
        post(1, y + 0.06); head('Tête laser', 1);
        const bm = new THREE.MeshBasicMaterial({ color: 0xff3b2e, transparent: true, opacity: 0.85 });
        const beam = new THREE.Mesh(geoBox(1, 0.01, 0.01), bm); beam.geometry = beam.geometry.clone(); beam.geometry.translate(-0.5, 0, 0);
        const g = new THREE.Group(); g.position.set(cx, y + 0.005, cz); g.add(beam); tgt.add(g);
        live.push({ t: 'las', io, beam, name: p.name, tg: tag(p.name, cx, y + 0.16, off) });
      }
    } else if (p.t === 'stop') {
      const o = add(copie(models.butee)), bar = node(o, 'Lame');
      live.push({ t: 'stop', io: ioOf(i), bar, tg: tag(p.name, ...world(o, 0, 0.95, 0.36).toArray()) });
    } else if (p.t === 'tank') {
      // Citerne : le liquide suit le niveau (échelle Y), les vannes s'allument quand elles laissent passer.
      const o = models.citerne.clone(true); o.scale.setScalar(0.92); tgt.add(o);
      const liq = node(o, 'Liquide');
      const vm = (n) => { const v = node(o, n); if (!v || !v.material) return null; v.material = v.material.clone(); return v.material; }; // node() : le chargeur remplace l'espace du nom par un tiret bas
      live.push({ t: 'tank', k: kTank++, liq, vin: vm('Vanne remplissage'), vout: vm('Vanne vidange'), name: p.name, tg: tag(p.name, cx, 2.25, cz) });
    } else if (p.t === 'vfd') {
      // Variateur : boîtier au bord de la bande ; sa couleur dit son état
      const o = add(copie(models.variateur)), m = own(o, 'Boîtier');
      live.push({ t: 'vfd', io: IO.findIndex((dd) => dd.name === p.name + '_ETAT'), iv: IO.findIndex((dd) => dd.name === p.name + '_VIT'), m, name: p.name, tg: tag(p.name, ...world(o, 0, 1.25, 0.43).toArray()) });
    }
  }
  // Caisses : une réserve de 24, réutilisées à chaque image
  boxes = [];
  for (let b = 0; b < MAX_BOXES; b++) {
    const ms = [MAT.card.clone(), MAT.metalBox.clone()];
    for (const c of [0xd64541, 0x3fae5a, 0x3f7fd6]) { const m = MAT.card.clone(); m.color.setHex(c); ms.push(m); } // caisses peintes
    ms.forEach((m) => { m.transparent = true; });
    const o = new THREE.Mesh(geoBox(1, 1, 1), ms[0]); o.visible = false; o.userData.ms = ms; root.add(o); boxes.push(o);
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
      // En Édition l'usine est à l'arrêt : la porte se montre fermée, sans dire d'état.
      const ed = editing(), op = !ed && !on(it.io), lk = it.kind === 'verrou' && !op && (ed || !(((st[14] || 0) >> it.k) & 1));
      if (it.hinge) it.hinge.rotation.y = op ? -Math.PI / 2 : 0; // s'ouvre vers l'intérieur de la case
      if (it.ray) { it.ray.opacity = op ? 0.95 : 0.3; it.ray.emissiveIntensity = op ? 1.4 : 0.25; } // faisceaux vifs quand quelqu'un les coupe
      if (it.led) { const c = (it.ray ? op : lk) ? 0xff5a4d : 0x4ccb7f; it.led.color.setHex(c); it.led.emissive.setHex(c); it.led.emissiveIntensity = 1.2; }
      if (it.bolt) it.bolt.visible = lk;
      setTag(it.tg, it.name + (ed ? '' : it.ray ? (op ? ' franchie' : '') : op ? ' ouverte' : lk ? ' verrouillée' : ''), op ? 'bad' : '');
    } else if (it.t === 'stop') {
      it.bar.position.y = on(it.io) ? 0.72 : 0.5;
    } else if (it.t === 'liftsens') {
      const dy = Math.max(0, Math.min(3, st[ST.LIFTS + it.k] || 0)) * 1.2 * BELT;
      it.objs.forEach((o, j) => { o.position.y = it.base[j] + dy; });
      it.tg.forEach((t, j) => { t.p.y = it.tbase[j] + dy; });
    } else if (it.t === 'lift') {
      const pos = Math.max(0, Math.min(it.top, st[ST.LIFTS + it.k] || 0)), at = Math.abs(pos - Math.round(pos)) <= 0.02;
      it.plat.position.y = BELT - 0.04 + pos * 1.2 * BELT;
      const m = on(it.im); if (it.pm) it.pm.color.setHex(m ? 0xf2c46a : 0xffffff);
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
    const k = ST.BOXES + b * ST.BF, code = Math.round(st[k + 4]), pc = (code >> 3) & 3;
    const m = o.userData.ms[pc ? 1 + pc : code & 1];
    if (o.material !== m) o.material = m;
    m.opacity = Math.max(0, Math.min(1, st[k + 3]));
    o.visible = m.opacity > 0.02;
    const stacked = (st[k + 5] || 0) >= 16; // posée sur une palette : plus petite (2 × 2 places)
    // Vraies dimensions, données par le moteur (sur une palette : réduites pour tenir dans leur place)
    const len = st[k + 6] || 0.5, wid = st[k + 7] || 0.4, sk = stacked ? Math.min(1, 0.42 / Math.max(len, wid)) : 1, h = (st[k + 8] || 0.4) * sk;
    o.scale.set(len * sk, h, wid * sk);
    // Le cœur donne la position en cases et la hauteur en « niveaux » : 1 = posée sur la bande.
    o.position.set(st[k] - sc.w / 2, st[k + 2] * BELT + h / 2, st[k + 1] - sc.h / 2);
    o.rotation.y = -(st[k + 9] || 0);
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
  if (k !== key) { key = k; build(); if (picked >= 0) fillCard(); if (camMode !== 'view' && !ed) showMarks(null); }
  syncControls(); if (camMode !== 'view') syncGizmo();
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
    convModels.tole = models.conv; stylePending.tole = Promise.resolve(true); prepConv('tole');
    // Style des convoyeurs choisi dans le site (revérifié ici) ; les autres styles se chargent ensuite, sans faire attendre,
    // pour qu'en changer soit immédiat et marche hors connexion.
    const s0 = api.style ? api.style() : 'tole';
    if (s0 !== 'tole' && Object.prototype.hasOwnProperty.call(STYLES, s0) && await loadStyle(s0)) { styleId = s0; models.conv = convModels[s0]; }
    for (const id of Object.keys(STYLES)) loadStyle(id);
    restyle(models.verin, { 'Corps': MAT.steel, 'Support': MAT.dark, 'Etage 1': MAT.roller, 'Tige': MAT.roller });
    restyle(models.citerne, { 'Pieds': MAT.steel, 'Cerclage': MAT.steel });
    restyle(models.arrivee, { 'Caisson': MAT.frame });
    restyle(models.ascenseur, { 'Montants': MAT.frame, 'Traverse': MAT.frame, 'Tête': MAT.frame, 'Châssis du plateau': MAT.tread, 'Bande du plateau': MAT.belt });
    restyle(models.table, { 'Jupe': MAT.frame, 'Plateau tournant': MAT.tread, 'Rouleaux du plateau': MAT.roller });
    restyle(models.bac, { 'Fond': MAT.tread }); // les parois gardent leur tôle peinte : larmée, elle serait trop chargée
    restyle(models.palette, { 'Palette': MAT.wood });
    restyle(models.rayonnage, { 'Bois': MAT.wood, 'Carton': MAT.card });
    restyle(models.balance, { 'Plateau de pesée': MAT.tread });
    key = ''; resize(); resetCamera();
  } else resize();
  running = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
}

export function stop() { running = false; cancelAnimationFrame(raf); }

// ---------- Catalogue de l'éditeur : petites images des pièces, et pièce fantôme pendant un glisser-déposer ----------
// Outil de l'éditeur → modèle, et les éléments à cacher (les têtes des autres capteurs).
const CATA = { conv: ['conv'], courbe: ['conv'], src: ['arrivee'], bin: ['bac'], push: ['verin'], stop: ['butee'], vfd: ['variateur'], tank: ['citerne'],
  lift: ['ascenseur'], turn: ['table'], pal: ['palette'], bal: ['balance'], code: ['code'], col: ['couleur'], div: ['aiguillage'], door: ['porte', ['Verrou']], immat: ['immaterielle'],
  light: ['colonne'], deco: ['rayonnage'], opt: ['capteurs', ['Tête inductive', 'Tête laser']], ind: ['capteurs', ['Tête optique', 'Réflecteur', 'Tête laser']],
  las: ['capteurs', ['Tête optique', 'Réflecteur', 'Tête inductive']] };
function catalogObject(id, kind) {
  const c = id === 'deco' && kind ? [kind] : CATA[id]; if (!c || !models || !models[c[0]]) return null;
  const o = models[c[0]].clone(true);
  for (const n of c[1] || []) { const m = node(o, n); if (m) m.visible = false; }
  const band = node(o, 'Bande transporteuse'); if (band) { band.visible = true; band.traverse((m) => { if (m.isMesh) m.material = c[0] === 'conv' ? toileOf(STYLES[styleId]) : MAT.belt; }); }
  const bo = c[0] === 'conv' ? node(o, 'Bouts') : null; if (bo) { const b2 = bo.clone(true); b2.rotation.y = Math.PI; o.add(b2); } // les paliers aux deux bouts
  if (id === 'lift') { for (const n of ['Montants', 'Chaînes']) { const m = node(o, n); if (m) m.scale.y = 2.1; } for (const n of ['Tête', 'Moteur']) { const m = node(o, n); if (m) m.position.y = 2.1; } }
  return o;
}
// Images des pièces (toiles 2D, sans adresse data: ni HTML) : rendues une fois, dans un petit rendu à part.
export function thumbnails(ids, w, h) {
  if (!models) return {};
  const out = {}, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(w, h, false); r.outputColorSpace = renderer.outputColorSpace; r.toneMapping = renderer.toneMapping; r.toneMappingExposure = renderer.toneMappingExposure;
  const sc = new THREE.Scene(); sc.environment = scene3.environment;
  sc.add(new THREE.HemisphereLight(0xffffff, 0x8a8f96, 1.6));
  const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(3, 5, 4); sc.add(dl);
  const cam = new THREE.PerspectiveCamera(30, w / h, 0.01, 50), box = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3();
  for (const id of ids) {
    const o = catalogObject(id); if (!o) continue;
    if (CATA[id] && CATA[id][0] === 'capteurs') for (const n of ['Poteau', 'Pied']) { const m = node(o, n); if (m) m.visible = false; } // l'image montre la tête du capteur
    sc.add(o); o.updateMatrixWorld(true);
    box.makeEmpty(); o.traverseVisible((m) => { if (m.isMesh) box.expandByObject(m); });
    box.getSize(size); box.getCenter(mid);
    const d = Math.max(size.x, size.y * 1.2, size.z) * 2.1 + 0.2;
    cam.position.set(mid.x + d * 0.62, mid.y + d * 0.5, mid.z + d * 0.6); cam.lookAt(mid); cam.updateProjectionMatrix();
    r.render(sc, cam);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(r.domElement, 0, 0);
    out[id] = c; sc.remove(o);
  }
  r.dispose(); r.forceContextLoss();
  return out;
}
// Point du sol sous un point de l'écran (pour poser une pièce glissée depuis le catalogue), ou null hors de la vue.
export function floorAt(x, y) {
  if (!renderer || !running) return null;
  const rc = renderer.domElement.getBoundingClientRect();
  if (x < rc.left || x > rc.right || y < rc.top || y > rc.bottom) return null;
  return pointAt({ clientX: x, clientY: y });
}
// Aperçu d'une pose : emprise verte ou rouge, et la pièce elle-même en transparence.
const ghostCache = {};
function ghostOf(id, kind) {
  const k = id + ':' + (kind || '');
  if (ghostCache[k] !== undefined) return ghostCache[k];
  const o = id === 'conv' || id === 'courbe' ? null : catalogObject(id, kind);
  if (o) o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0.55; m.material.depthWrite = false; m.castShadow = false; } });
  return (ghostCache[k] = o);
}
export function showGhost(gh) {
  if (!marks) return;
  showMarks(gh);
  const t = api.tool();
  if (!gh || !gh.specs || t === 'erase' || t === 'sel') return;
  const sc = api.scene;
  for (const sp of gh.specs) {
    const g = ghostOf(t, t === 'deco' ? sp.kind : ''); if (!g) continue;
    g.position.set(sp.x - sc.w / 2, sp.z || 0, sp.y - sc.h / 2); g.rotation.set(0, -(sp.a || 0) * Math.PI / 180, 0);
    marks.add(g);
  }
}
