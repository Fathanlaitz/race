import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTeamById } from '../data/f1Teams.js';

function bakePartGeo(srcGeo, x, y, z, rx = 0) {
  const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  // Strip UVs/extra attrs so every geometry has identical (position, normal) layout for mergeGeometries
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

// High-craft smooth open-wheel Formula 1 geometries (shared across all cars for max FPS)
const SHARED = {
  // Sculpted carbon underfloor + diffuser
  floor: new THREE.BoxGeometry(1.82, 0.08, 3.6),
  diffuser: new THREE.BoxGeometry(1.32, 0.22, 0.45),
  // Smooth monocoque chassis & tapered cylindrical F1 nose cone
  monocoque: new THREE.BoxGeometry(0.74, 0.42, 2.15),
  noseCone: (() => {
    const g = new THREE.CylinderGeometry(0.14, 0.35, 1.95, 12);
    g.rotateX(-Math.PI / 2);
    g.scale(1.05, 0.62, 1.0);
    return g;
  })(),
  noseCap: new THREE.SphereGeometry(0.14, 10, 8),
  // Sculpted rounded sidepods (CapsuleGeometry for sleek curved F1 bodywork!)
  sidepodBody: (() => {
    const g = new THREE.CapsuleGeometry(0.28, 1.48, 6, 12);
    g.rotateX(Math.PI / 2);
    g.scale(1.12, 0.78, 1.0);
    return g;
  })(),
  sidepodIntake: new THREE.BoxGeometry(0.46, 0.24, 0.14),
  bargeboard: new THREE.BoxGeometry(0.05, 0.32, 0.68),
  mirrorArm: new THREE.BoxGeometry(0.32, 0.03, 0.04),
  mirrorPod: new THREE.BoxGeometry(0.18, 0.08, 0.14),
  // Tapered engine cover, smooth airbox roll hoop, shark fin, exhaust
  engineCover: (() => {
    const g = new THREE.CylinderGeometry(0.18, 0.36, 1.75, 14);
    g.rotateX(Math.PI / 2);
    g.scale(0.95, 0.85, 1.0);
    return g;
  })(),
  airbox: (() => {
    const g = new THREE.CylinderGeometry(0.16, 0.23, 0.56, 14);
    g.rotateX(Math.PI / 2);
    return g;
  })(),
  tCam: new THREE.BoxGeometry(0.52, 0.05, 0.08),
  tCamPost: new THREE.BoxGeometry(0.05, 0.18, 0.08),
  sharkFin: new THREE.BoxGeometry(0.04, 0.32, 1.28),
  exhaustPipe: (() => {
    const g = new THREE.CylinderGeometry(0.06, 0.06, 0.35, 12);
    g.rotateX(Math.PI / 2);
    return g;
  })(),
  // Multi-element Front Wing
  frontWingMain: new THREE.BoxGeometry(2.18, 0.05, 0.44),
  frontWingMid: new THREE.BoxGeometry(2.1, 0.045, 0.24),
  frontWingUpper: new THREE.BoxGeometry(2.02, 0.04, 0.18),
  frontEndplate: new THREE.BoxGeometry(0.05, 0.28, 0.56),
  frontPylon: new THREE.BoxGeometry(0.05, 0.22, 0.26),
  // Rear Wing with DRS actuator pod
  rearWingMain: new THREE.BoxGeometry(1.48, 0.065, 0.38),
  rearWingDrs: new THREE.BoxGeometry(1.44, 0.055, 0.24),
  rearEndplate: new THREE.BoxGeometry(0.05, 0.62, 0.52),
  rearPylon: new THREE.BoxGeometry(0.06, 0.56, 0.22),
  drsPod: new THREE.BoxGeometry(0.1, 0.14, 0.28),
  rainLight: new THREE.BoxGeometry(0.12, 0.18, 0.06),
  // Cockpit, smooth Halo & Driver Helmet (optimized segment counts for low-end GPUs)
  cockpitWell: new THREE.BoxGeometry(0.56, 0.18, 0.88),
  helmet: new THREE.SphereGeometry(0.19, 14, 10),
  visor: (() => {
    const g = new THREE.CylinderGeometry(0.195, 0.195, 0.1, 12, 1, true, -Math.PI * 0.38, Math.PI * 0.76);
    g.rotateY(Math.PI);
    return g;
  })(),
  haloPillar: new THREE.CylinderGeometry(0.028, 0.032, 0.28, 8),
  haloBar: new THREE.TorusGeometry(0.32, 0.032, 8, 16, Math.PI),
  // Double-wishbone carbon suspension arms
  wishboneF: new THREE.BoxGeometry(1.94, 0.035, 0.08),
  wishboneR: new THREE.BoxGeometry(2.0, 0.04, 0.09),
  // Smooth 16-segment F1 Slick Tires + iconic Pirelli Red Soft sidewall rings!
  frontTire: (() => {
    const g = new THREE.CylinderGeometry(0.37, 0.37, 0.35, 16);
    g.rotateZ(Math.PI / 2);
    return g;
  })(),
  rearTire: (() => {
    const g = new THREE.CylinderGeometry(0.39, 0.39, 0.45, 16);
    g.rotateZ(Math.PI / 2);
    return g;
  })(),
  pirelliRingFront: (() => {
    const g = new THREE.TorusGeometry(0.28, 0.018, 6, 16);
    g.rotateY(Math.PI / 2);
    return g;
  })(),
  pirelliRingRear: (() => {
    const g = new THREE.TorusGeometry(0.3, 0.019, 6, 16);
    g.rotateY(Math.PI / 2);
    return g;
  })(),
  rimFront: (() => {
    const g = new THREE.CylinderGeometry(0.22, 0.22, 0.365, 12);
    g.rotateZ(Math.PI / 2);
    return g;
  })(),
  rimRear: (() => {
    const g = new THREE.CylinderGeometry(0.23, 0.23, 0.465, 12);
    g.rotateZ(Math.PI / 2);
    return g;
  })(),
  wheelNut: (() => {
    const g = new THREE.CylinderGeometry(0.06, 0.06, 0.48, 10);
    g.rotateZ(Math.PI / 2);
    return g;
  })(),
  shadowPlane: (() => {
    const g = new THREE.PlaneGeometry(2.5, 5.4);
    g.rotateX(-Math.PI / 2);
    return g;
  })(),
  smokeGeo: new THREE.IcosahedronGeometry(0.32, 1),
  skidGeo: (() => {
    const g = new THREE.PlaneGeometry(0.38, 1.35);
    g.rotateX(-Math.PI / 2);
    return g;
  })(),
  debrisGeo: new THREE.BoxGeometry(0.22, 0.04, 0.16),
  sparkGeo: new THREE.BoxGeometry(0.07, 0.07, 0.42),
  nitroFlameGeo: (() => {
    const g = new THREE.ConeGeometry(0.14, 1.35, 8);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 0.68);
    return g;
  })(),
  // Glossy / Satin Phong materials (fast GPU cost, high visual sheen!)
  carbonMat: new THREE.MeshPhongMaterial({ color: 0x1a1d24, specular: 0x3b4252, shininess: 38 }),
  tireMat: new THREE.MeshPhongMaterial({ color: 0x16181d, specular: 0x262930, shininess: 14 }),
  rimMat: new THREE.MeshPhongMaterial({ color: 0x2d333f, specular: 0x8892a6, shininess: 70 }),
  chromeMat: new THREE.MeshPhongMaterial({ color: 0xd1d5db, specular: 0xffffff, shininess: 100 }),
  pirelliRedMat: new THREE.MeshBasicMaterial({ color: 0xef4444 }),
  visorMat: new THREE.MeshPhongMaterial({ color: 0x0b1020, specular: 0x93c5fd, shininess: 120 }),
  sparkMat: new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
  nitroFlameMat: new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }),
  skidMat: new THREE.MeshBasicMaterial({
    color: 0x111317,
    transparent: true,
    opacity: 0.5,
    depthWrite: false
  }),
  shadowMat: (() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(10, 12, 16, 0.24)');
    grad.addColorStop(1, 'rgba(10, 12, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthWrite: false
    });
  })()
};

let MERGED_BODY = null;
function getMergedBodyGeometries() {
  if (MERGED_BODY) return MERGED_BODY;
  const buckets = { primary: [], secondary: [], carbon: [], chrome: [], visor: [] };
  const add = (bucket, geo, x, y, z, rx = 0) => {
    buckets[bucket].push(bakePartGeo(geo, x, y, z, rx));
  };

  // Underfloor, diffuser & exhaust
  add('carbon', SHARED.floor, 0, 0.21, 0.32);
  add('carbon', SHARED.diffuser, 0, 0.26, 2.02, -0.15);
  add('chrome', SHARED.exhaustPipe, 0, 0.44, 2.15);

  // Sculpted Monocoque & Tapered Cylindrical Nose Cone
  add('primary', SHARED.monocoque, 0, 0.48, -0.1);
  add('primary', SHARED.noseCone, 0, 0.39, -1.85, 0.07);
  add('secondary', SHARED.noseCap, 0, 0.32, -2.8);

  // Multi-Element Sculpted Front Wing
  add('carbon', SHARED.frontWingMain, 0, 0.19, -2.68);
  add('primary', SHARED.frontWingMid, 0, 0.23, -2.54, -0.14);
  add('secondary', SHARED.frontWingUpper, 0, 0.28, -2.42, -0.22);
  add('primary', SHARED.frontEndplate, -1.09, 0.3, -2.62);
  add('primary', SHARED.frontEndplate, 1.09, 0.3, -2.62);
  add('carbon', SHARED.frontPylon, -0.14, 0.28, -2.52);
  add('carbon', SHARED.frontPylon, 0.14, 0.28, -2.52);

  // Rounded Sculpted Sidepods, Bargeboards & Wing Mirrors
  [-1, 1].forEach((side) => {
    add('primary', SHARED.sidepodBody, side * 0.62, 0.44, 0.56);
    add('carbon', SHARED.sidepodIntake, side * 0.6, 0.46, -0.32);
    add('carbon', SHARED.bargeboard, side * 0.72, 0.36, -0.78);
    add('carbon', SHARED.mirrorArm, side * 0.52, 0.68, -0.52);
    add('secondary', SHARED.mirrorPod, side * 0.68, 0.71, -0.52);
  });

  // Tapered Engine Cover, Airbox Roll Hoop, T-Cam & Shark Fin
  add('primary', SHARED.engineCover, 0, 0.56, 1.08, -0.06);
  add('secondary', SHARED.airbox, 0, 0.85, 0.42, -0.08);
  add('carbon', SHARED.tCamPost, 0, 1.02, 0.42);
  add('carbon', SHARED.tCam, 0, 1.11, 0.42);
  add('secondary', SHARED.sharkFin, 0, 0.88, 1.22);

  // Cockpit, Smooth Helmet, Glossy Visor & Halo
  add('carbon', SHARED.cockpitWell, 0, 0.66, -0.05);
  add('secondary', SHARED.helmet, 0, 0.82, 0.02);
  add('visor', SHARED.visor, 0, 0.83, 0.015);
  add('carbon', SHARED.haloPillar, 0, 0.84, -0.44, -0.34);
  add('carbon', SHARED.haloBar, 0, 0.94, -0.14, Math.PI / 2);

  // Rear Wing Assembly with DRS Pod
  add('carbon', SHARED.rearPylon, 0, 0.72, 2.12);
  add('carbon', SHARED.drsPod, 0, 1.04, 2.24);
  add('carbon', SHARED.rearWingMain, 0, 0.98, 2.24);
  add('secondary', SHARED.rearWingDrs, 0, 1.13, 2.33, -0.22);
  add('primary', SHARED.rearEndplate, -0.74, 0.95, 2.24);
  add('primary', SHARED.rearEndplate, 0.74, 0.95, 2.24);

  // Double-Wishbone Suspension Arms
  add('carbon', SHARED.wishboneF, 0, 0.44, -1.62);
  add('carbon', SHARED.wishboneF, 0, 0.3, -1.68);
  add('carbon', SHARED.wishboneR, 0, 0.45, 1.62);
  add('carbon', SHARED.wishboneR, 0, 0.31, 1.68);

  MERGED_BODY = {
    primary: mergeGeometries(buckets.primary, false),
    secondary: mergeGeometries(buckets.secondary, false),
    carbon: mergeGeometries(buckets.carbon, false),
    chrome: mergeGeometries(buckets.chrome, false),
    visor: mergeGeometries(buckets.visor, false)
  };
  for (const list of Object.values(buckets)) {
    for (const g of list) g.dispose();
  }
  return MERGED_BODY;
}

function createNameTagSprite(text, teamColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#14161a';
  ctx.fillRect(14, 12, 228, 40);

  ctx.fillStyle = teamColor || '#dc2626';
  ctx.fillRect(14, 12, 10, 40);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 12, 228, 40);

  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 134, 33);

  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sprite.scale.set(3.8, 0.95, 1);
  sprite.position.set(0, 2.35, 0);
  return sprite;
}

export class CarModel {
  constructor(scene, teamId = 'ferrari', { isRemote = false, label = '' } = {}) {
    this.scene = scene;
    this.isRemote = isRemote;
    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    this.frontWheelPivots = [];
    this.wheelMeshes = [];

    this.crashRecoilX = 0;
    this.crashRecoilZ = 0;
    this.crashYawJolt = 0;

    const team = getTeamById(teamId);
    this._buildF1Car(team);

    if (isRemote && label) {
      this.nameTag = createNameTagSprite(label, team.primary);
      this.root.add(this.nameTag);
    }

    if (!isRemote) {
      this._setupParticlesAndTracks();
    }

    this.scene.add(this.root);
  }

  _buildF1Car(team) {
    // Glossy metallic F1 livery materials
    this.primaryMat = new THREE.MeshPhongMaterial({
      color: new THREE.Color(team.primary),
      specular: 0x666e7a,
      shininess: 85
    });
    this.secondaryMat = new THREE.MeshPhongMaterial({
      color: new THREE.Color(team.secondary),
      specular: 0x555e6a,
      shininess: 75
    });
    this.accentMat = new THREE.MeshPhongMaterial({
      color: new THREE.Color(team.accent),
      specular: 0x444c58,
      shininess: 50
    });
    this.rainLightMat = new THREE.MeshBasicMaterial({ color: 0xff1e27 });

    const shadow = new THREE.Mesh(SHARED.shadowPlane, SHARED.shadowMat);
    shadow.position.y = 0.03;
    this.root.add(shadow);

    // 5 pre-merged static F1 body meshes (cuts per-car draw calls by ~3x for effortless 120+ FPS!)
    const merged = getMergedBodyGeometries();
    const primaryMesh = new THREE.Mesh(merged.primary, this.primaryMat);
    primaryMesh.castShadow = true;
    const secondaryMesh = new THREE.Mesh(merged.secondary, this.secondaryMat);
    const carbonMesh = new THREE.Mesh(merged.carbon, SHARED.carbonMat);
    carbonMesh.castShadow = true;
    const chromeMesh = new THREE.Mesh(merged.chrome, SHARED.chromeMat);
    const visorMesh = new THREE.Mesh(merged.visor, SHARED.visorMat);
    const rainLight = new THREE.Mesh(SHARED.rainLight, this.rainLightMat);
    rainLight.position.set(0, 0.36, 2.28);
    this.nitroFlame = new THREE.Mesh(SHARED.nitroFlameGeo, SHARED.nitroFlameMat);
    this.nitroFlame.position.set(0, 0.44, 2.3);
    this.nitroFlame.visible = false;
    this.bodyPivot.add(primaryMesh, secondaryMesh, carbonMesh, chromeMesh, visorMesh, rainLight, this.nitroFlame);

    // 4 Smooth Open-Wheel Pirelli F1 Slick Tires
    const wheelSpecs = [
      { x: -1.04, y: 0.37, z: -1.65, front: true, side: -1 },
      { x: 1.04, y: 0.37, z: -1.65, front: true, side: 1 },
      { x: -1.08, y: 0.39, z: 1.65, front: false, side: -1 },
      { x: 1.08, y: 0.39, z: 1.65, front: false, side: 1 }
    ];

    wheelSpecs.forEach((wp) => {
      const pivot = new THREE.Group();
      pivot.position.set(wp.x, wp.y, wp.z);

      const wheelGroup = new THREE.Group();
      const tire = new THREE.Mesh(wp.front ? SHARED.frontTire : SHARED.rearTire, SHARED.tireMat);
      tire.castShadow = true;
      wheelGroup.add(tire);
      wheelGroup.add(new THREE.Mesh(wp.front ? SHARED.rimFront : SHARED.rimRear, SHARED.rimMat));

      // Iconic Pirelli Red Soft sidewall ring on outer tire face
      const ring = new THREE.Mesh(
        wp.front ? SHARED.pirelliRingFront : SHARED.pirelliRingRear,
        SHARED.pirelliRedMat
      );
      ring.position.x = wp.side * (wp.front ? 0.178 : 0.228);
      wheelGroup.add(ring);

      pivot.add(wheelGroup);
      this.root.add(pivot);

      if (wp.front) this.frontWheelPivots.push(pivot);
      this.wheelMeshes.push(wheelGroup);
    });
  }

  _setupParticlesAndTracks() {
    this.smokePool = [];
    this.smokeIdx = 0;
    this.smokeAccum = 0;
    for (let i = 0; i < 30; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe5e7eb,
        transparent: true,
        opacity: 0
      });
      const mesh = new THREE.Mesh(SHARED.smokeGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.smokePool.push({ mesh, life: 0, maxLife: 0.55, vx: 0, vy: 0, vz: 0 });
    }

    this.skidPool = [];
    this.skidIdx = 0;
    this.skidTimer = 0;
    for (let i = 0; i < 150; i++) {
      const m = new THREE.Mesh(SHARED.skidGeo, SHARED.skidMat);
      m.visible = false;
      this.scene.add(m);
      this.skidPool.push(m);
    }

    this.debrisPool = [];
    this.debrisIdx = 0;
    for (let i = 0; i < 28; i++) {
      const isSpark = i >= 16;
      const mesh = new THREE.Mesh(
        isSpark ? SHARED.sparkGeo : SHARED.debrisGeo,
        isSpark ? SHARED.sparkMat : (i % 3 === 0 ? this.primaryMat : SHARED.carbonMat)
      );
      mesh.visible = false;
      this.scene.add(mesh);
      this.debrisPool.push({
        mesh,
        isSpark,
        life: 0,
        maxLife: 0.7,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        floorY: 0
      });
    }
  }

  _spawnSmoke(x, y, z, colorHex, intensity) {
    const p = this.smokePool[this.smokeIdx];
    this.smokeIdx = (this.smokeIdx + 1) % this.smokePool.length;
    p.mesh.visible = true;
    p.mesh.material.color.setHex(colorHex);
    p.mesh.position.set(x, y + 0.24, z);
    p.mesh.scale.setScalar(0.5 + Math.random() * 0.35);
    p.life = 0.001;
    p.maxLife = 0.45 + Math.random() * 0.3;
    p.vx = (Math.random() - 0.5) * 2.4;
    p.vy = 1.0 + Math.random() * 1.4;
    p.vz = (Math.random() - 0.5) * 2.4;
    p.mesh.material.opacity = Math.min(0.45, 0.22 + intensity * 0.25);
  }

  _spawnSkid(x, y, z, heading) {
    const m = this.skidPool[this.skidIdx];
    this.skidIdx = (this.skidIdx + 1) % this.skidPool.length;
    m.visible = true;
    m.position.set(x, y + 0.095, z);
    m.rotation.y = -heading;
  }

  clearTracks() {
    if (this.isRemote) return;
    for (const m of this.skidPool) m.visible = false;
    for (const p of this.smokePool) p.mesh.visible = false;
    for (const d of this.debrisPool) d.mesh.visible = false;
  }

  triggerCrash(contactX, contactY, contactZ, normalX, normalZ, intensity = 0.8) {
    if (this.isRemote) return;
    const clamped = Math.min(1.2, Math.max(0.25, intensity));

    this.crashRecoilX = (Math.random() > 0.5 ? 1 : -1) * 0.14 * clamped;
    this.crashRecoilZ = (Math.random() > 0.5 ? 1 : -1) * 0.22 * clamped;
    this.crashYawJolt = (Math.random() > 0.5 ? 1 : -1) * 0.12 * clamped;

    const count = Math.min(18, Math.round(7 + clamped * 10));
    for (let i = 0; i < count; i++) {
      const d = this.debrisPool[this.debrisIdx];
      this.debrisIdx = (this.debrisIdx + 1) % this.debrisPool.length;

      d.mesh.visible = true;
      d.mesh.position.set(
        contactX + (Math.random() - 0.5) * 0.6,
        contactY + Math.random() * 0.4,
        contactZ + (Math.random() - 0.5) * 0.6
      );
      d.floorY = Math.max(0, contactY - 0.5);
      d.life = 0.001;
      d.maxLife = d.isSpark ? (0.28 + Math.random() * 0.24) : (0.65 + Math.random() * 0.45);

      const speed = (d.isSpark ? 14 : 9) * (0.6 + clamped * 0.8);
      d.vx = normalX * speed + (Math.random() - 0.5) * speed * 1.1;
      d.vy = 3.5 + Math.random() * 7.5 * clamped;
      d.vz = normalZ * speed + (Math.random() - 0.5) * speed * 1.1;
      d.rx = (Math.random() - 0.5) * 16;
      d.ry = (Math.random() - 0.5) * 16;
    }

    for (let s = 0; s < 4; s++) {
      this._spawnSmoke(
        contactX + (Math.random() - 0.5) * 1.2,
        Math.max(0, contactY - 0.4),
        contactZ + (Math.random() - 0.5) * 1.2,
        0xd1d5db,
        clamped
      );
    }
  }

  setTeam(teamId) {
    const team = getTeamById(teamId);
    this.primaryMat.color.set(team.primary);
    this.secondaryMat.color.set(team.secondary);
    this.accentMat.color.set(team.accent);
  }

  updateVisuals(state, dt, { onRoad = true, tireScrub = 0, onKerb = false } = {}) {
    const cy = state.y ?? 0;
    this.root.position.set(state.x, cy + 0.06, state.z);
    this.root.rotation.y = -state.heading;

    const wheelSpin = (state.forwardSpeed ?? state.speed ?? 0) * dt * 2.5;
    for (const w of this.wheelMeshes) {
      w.rotation.x -= wheelSpin;
    }

    const steerVis = -(state.steerAngle ?? state.steer ?? 0) * 0.42;
    for (const pivot of this.frontWheelPivots) {
      pivot.rotation.y = steerVis;
    }

    this.rainLightMat.color.setHex(state.braking ? 0xff1e27 : 0x7f1d1d);

    if (this.nitroFlame) {
      const firing = Boolean(state.nitroActive);
      this.nitroFlame.visible = firing;
      if (firing) {
        const pulse = 0.85 + Math.random() * 0.45;
        this.nitroFlame.scale.set(0.9 + Math.random() * 0.25, 0.9 + Math.random() * 0.25, pulse);
      }
    }

    if (this.isRemote) return;

    const recoilDecay = Math.exp(-11 * dt);
    this.crashRecoilX *= recoilDecay;
    this.crashRecoilZ *= recoilDecay;
    this.crashYawJolt *= recoilDecay;

    const targetRoll = THREE.MathUtils.clamp(-state.steerAngle * Math.min(state.speed * 0.0022, 0.065), -0.065, 0.065);
    const targetPitch = state.braking ? -0.038 : state.accelerating ? 0.022 : 0;
    this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, targetRoll, dt * 12) + this.crashRecoilZ;
    this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, targetPitch, dt * 10) + this.crashRecoilX;
    this.bodyPivot.rotation.y = this.crashYawJolt;

    // Authentic F1 Titanium Skid-Block Sparks spraying under the rear plank at >235 km/h or over kerbs!
    const speedKmh = (state.speed || 0) * 3.6;
    const sparkChance = (onRoad && (speedKmh > 235 || state.nitroActive || (onKerb && speedKmh > 155)))
      ? (state.nitroActive ? 0.85 : onKerb ? 0.72 : 0.42)
      : 0;
    if (sparkChance > 0 && Math.random() < sparkChance) {
      const sinH = Math.sin(state.heading);
      const cosH = Math.cos(state.heading);
      // Spawn behind rear floor diffuser
      const sx = state.x - sinH * 1.8 + (Math.random() - 0.5) * 0.65;
      const sz = state.z + cosH * 1.8 + (Math.random() - 0.5) * 0.65;
      const d = this.debrisPool[this.debrisIdx];
      this.debrisIdx = (this.debrisIdx + 1) % this.debrisPool.length;
      if (d) {
        d.mesh.geometry = SHARED.sparkGeo;
        d.mesh.material = SHARED.sparkMat;
        d.mesh.position.set(sx, cy + 0.14, sz);
        d.mesh.rotation.set(0, -state.heading, 0);
        d.mesh.visible = true;
        const backSpd = (state.speed || 40) * 0.28 + Math.random() * 8;
        d.vx = -sinH * backSpd + (Math.random() - 0.5) * 5;
        d.vz = cosH * backSpd + (Math.random() - 0.5) * 5;
        d.vy = 1.6 + Math.random() * 3.2;
        d.rx = 6;
        d.ry = 8;
        d.floorY = cy;
        d.life = 0;
        d.maxLife = 0.22 + Math.random() * 0.18;
      }
    }

    const hardBrakeLockup = (state.braking && state.speed > 18) || (state.handbraking && state.speed > 9);
    const offRoadDust = !onRoad && state.speed > 10;
    const highGScrub = tireScrub > 0.28 && state.speed > 20;

    if (hardBrakeLockup || offRoadDust || highGScrub) {
      const cosH = Math.cos(state.heading);
      const sinH = Math.sin(state.heading);
      const smokeOffsets = (state.braking && !state.handbraking)
        ? [{ lx: -1.04, lz: -1.65 }, { lx: 1.04, lz: -1.65 }]
        : [{ lx: -1.08, lz: 1.65 }, { lx: 1.08, lz: 1.65 }];

      const smokeColor = offRoadDust ? 0xc2b29b : 0xe5e7eb;
      const intensity = Math.max(tireScrub, hardBrakeLockup ? 0.85 : 0.45);

      this.smokeAccum += dt * (18 + intensity * 24);
      while (this.smokeAccum >= 1) {
        this.smokeAccum -= 1;
        const ro = smokeOffsets[Math.random() > 0.5 ? 0 : 1];
        const wx = state.x + ro.lx * cosH + ro.lz * sinH;
        const wz = state.z + ro.lx * sinH - ro.lz * cosH;
        this._spawnSmoke(wx, cy, wz, smokeColor, intensity);
      }

      if (hardBrakeLockup || highGScrub) {
        this.skidTimer += dt;
        if (this.skidTimer > 0.026) {
          this.skidTimer = 0;
          const velHeading = Math.atan2(state.vx, -state.vz);
          const trackWheels = hardBrakeLockup
            ? [{ lx: -1.04, lz: -1.65 }, { lx: 1.04, lz: -1.65 }, { lx: -1.08, lz: 1.65 }, { lx: 1.08, lz: 1.65 }]
            : [{ lx: -1.08, lz: 1.65 }, { lx: 1.08, lz: 1.65 }];
          for (const tw of trackWheels) {
            const wx = state.x + tw.lx * cosH + tw.lz * sinH;
            const wz = state.z + tw.lx * sinH - tw.lz * cosH;
            this._spawnSkid(wx, cy, wz, velHeading);
          }
        }
      }
    }

    for (const p of this.smokePool) {
      if (!p.mesh.visible) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.mesh.visible = false;
        continue;
      }
      const t = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(0.55 + t * 2.1);
      p.mesh.material.opacity = (1 - t) * 0.36;
    }

    for (const d of this.debrisPool) {
      if (!d.mesh.visible) continue;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.mesh.visible = false;
        continue;
      }
      d.vy -= 22 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      if (d.mesh.position.y < d.floorY + 0.08) {
        d.mesh.position.y = d.floorY + 0.08;
        d.vy = Math.abs(d.vy) * 0.42;
        d.vx *= 0.72;
        d.vz *= 0.72;
      }
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
    }
  }

  dispose() {
    this.scene.remove(this.root);
    this.primaryMat.dispose();
    this.secondaryMat.dispose();
    this.accentMat.dispose();
    this.rainLightMat.dispose();
    if (this.nameTag) {
      this.nameTag.material.map.dispose();
      this.nameTag.material.dispose();
    }
    if (!this.isRemote) {
      for (const p of this.smokePool) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
      }
      for (const m of this.skidPool) this.scene.remove(m);
      for (const d of this.debrisPool) this.scene.remove(d.mesh);
    }
  }
}
