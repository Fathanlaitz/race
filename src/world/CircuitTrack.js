import * as THREE from 'three';
import { getCircuitById } from '../data/f1Circuits.js';

const ROAD_WIDTH = 22;
const CURB_WIDTH = 1.05;
const RUNOFF_WIDTH = 2.4;
const DEFAULT_WALL_OFFSET = ROAD_WIDTH * 0.5 + CURB_WIDTH + RUNOFF_WIDTH; // 14.45m
const WALL_HEIGHT = 1.7;
const SAMPLES = 420;

export class CircuitTrack {
  constructor(scene, initialCircuitId = 'monza') {
    this.scene = scene;
    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.samples = [];
    this.targetSpeeds = new Float32Array(SAMPLES);
    this.wallHalfWidth = DEFAULT_WALL_OFFSET;
    this.circuit = null;
    this.racingLineVisible = true;
    this.racingLineMesh = null;
    this.racingLineColorAttr = null;

    this._createSharedMaterials();
    this.loadCircuit(initialCircuitId);
  }

  _createSharedMaterials() {
    // Detailed 512x512 realistic F1 tarmac texture (aggregate grain + rubber groove + crisp white lines)
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle dark rubber racing tire grooves
    ctx.fillStyle = 'rgba(18, 20, 24, 0.28)';
    ctx.fillRect(108, 0, 68, 512);
    ctx.fillRect(336, 0, 68, 512);

    // Fine realistic asphalt stone aggregate grain
    for (let i = 0; i < 6500; i++) {
      const gx = Math.random() * 512;
      const gy = Math.random() * 512;
      const v = 32 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(gx, gy, 2, 2);
    }

    // Crisp F1 white track-limit lines
    ctx.fillStyle = '#f5f7fa';
    ctx.fillRect(14, 0, 10, 512);
    ctx.fillRect(488, 0, 10, 512);

    // Subtle center seam
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(255, 0, 2, 512);

    const roadTex = new THREE.CanvasTexture(canvas);
    roadTex.wrapS = THREE.ClampToEdgeWrapping;
    roadTex.wrapT = THREE.RepeatWrapping;
    roadTex.minFilter = THREE.LinearMipmapLinearFilter;
    roadTex.magFilter = THREE.LinearFilter;
    roadTex.generateMipmaps = true;
    roadTex.anisotropy = 4;

    const checkCanvas = document.createElement('canvas');
    checkCanvas.width = 256;
    checkCanvas.height = 64;
    const cctx = checkCanvas.getContext('2d');
    const sq = 16;
    for (let y = 0; y < 64; y += sq) {
      for (let x = 0; x < 256; x += sq) {
        cctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f5f7fa' : '#181a1f';
        cctx.fillRect(x, y, sq, sq);
      }
    }

    this.mats = {
      road: new THREE.MeshPhongMaterial({ map: roadTex, specular: 0x22262e, shininess: 16 }),
      runoff: new THREE.MeshLambertMaterial({ color: 0x4b515c }),
      bridgeDeck: new THREE.MeshLambertMaterial({ color: 0x9ca3af }),
      vertexLambert: new THREE.MeshLambertMaterial({ vertexColors: true }),
      checkered: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(checkCanvas) }),
      gantryFrame: new THREE.MeshPhongMaterial({ color: 0x1f232a, specular: 0x444b57, shininess: 40 }),
      gantryRed: new THREE.MeshBasicMaterial({ color: 0xd92626 }),
      fencePost: new THREE.MeshLambertMaterial({ color: 0x64748b }),
      trunk: new THREE.MeshLambertMaterial({ color: 0x6b4f3a }),
      crownA: new THREE.MeshLambertMaterial({ color: 0x357a3e }),
      crownB: new THREE.MeshLambertMaterial({ color: 0x438f4c }),
      standConcrete: new THREE.MeshLambertMaterial({ color: 0xd1d5db }),
      standRoof: new THREE.MeshPhongMaterial({ color: 0x1f242b, specular: 0x444c58, shininess: 35 }),
      standSeatsRed: new THREE.MeshLambertMaterial({ color: 0xdc2626 }),
      standSeatsBlue: new THREE.MeshLambertMaterial({ color: 0x2563eb }),
      standSeatsYellow: new THREE.MeshLambertMaterial({ color: 0xeab308 }),
      pitWall: new THREE.MeshPhongMaterial({ color: 0xf1f5f9, specular: 0x555c68, shininess: 30 }),
      pitDark: new THREE.MeshLambertMaterial({ color: 0x181b20 })
    };
  }

  _clearTrackMeshes() {
    while (this.rootGroup.children.length > 0) {
      const child = this.rootGroup.children.pop();
      this.rootGroup.remove(child);
      child.traverse((obj) => {
        if (obj.isMesh && obj.geometry) {
          obj.geometry.dispose();
        }
      });
    }
    this.racingLineMesh = null;
    this.racingLineColorAttr = null;
    this._lastLineIdx = -999;
    this._lastLineSpeed = -999;
    this._lastLineHidden = false;
  }

  loadCircuit(circuitId) {
    const nextCircuit = getCircuitById(circuitId);
    if (this.circuit && this.circuit.id === nextCircuit.id) return this.circuit;

    this.circuit = nextCircuit;
    this.samples = [];
    this._clearTrackMeshes();

    this._buildSamples(nextCircuit.points);
    this._computeAdaptiveOffsets();
    this._buildRoadCurbsAndRunoff();
    this._buildF1RacingLine();
    this._buildF1BarrierWalls();
    this._buildStartFinishGantry();
    this._buildF1GrandstandsAndPitBuilding();
    this._buildInstancedTrees();

    return this.circuit;
  }

  setRacingLineVisible(visible) {
    this.racingLineVisible = Boolean(visible);
    if (this.racingLineMesh) {
      this.racingLineMesh.visible = this.racingLineVisible;
    }
  }

  _buildSamples(rawPoints) {
    // Centripetal Catmull-Rom guarantees zero spline cusps or self-loops!
    const controlPoints = rawPoints.map((p) => new THREE.Vector3(p[0], p[2] || 0, p[1]));
    const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'centripetal');
    const pts = curve.getSpacedPoints(SAMPLES);

    for (let i = 0; i < SAMPLES; i++) {
      const p = pts[i];
      const next = pts[(i + 1) % SAMPLES];
      const prev = pts[(i - 1 + SAMPLES) % SAMPLES];

      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      const fx = tx / len;
      const fz = tz / len;

      const heading = Math.atan2(fx, -fz);
      const rx = -fz;
      const rz = fx;

      this.samples.push({
        index: i,
        x: p.x,
        y: p.y,
        z: p.z,
        fx,
        fz,
        rx,
        rz,
        heading,
        halfRoad: ROAD_WIDTH * 0.5,
        wallLeft: DEFAULT_WALL_OFFSET,
        wallRight: DEFAULT_WALL_OFFSET
      });
    }
  }

  _computeAdaptiveOffsets() {
    const minWindow = 22;
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      let minLeft = DEFAULT_WALL_OFFSET;
      let minRight = DEFAULT_WALL_OFFSET;

      // 1) Anti-bowtie curvature clamp on BOTH a and b around tight hairpins
      let dH = b.heading - a.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      const segLen = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const absDH = Math.abs(dH);
      if (absDH > 0.04) {
        const radius = segLen / absDH;
        const maxInner = Math.max(3.2, radius * 0.62);
        if (dH > 0) {
          minRight = Math.min(minRight, maxInner);
        } else {
          minLeft = Math.min(minLeft, maxInner);
        }
      }
      // Also check curvature entering a from prev
      const prevS = this.samples[(i - 1 + SAMPLES) % SAMPLES];
      let dHPrev = a.heading - prevS.heading;
      while (dHPrev > Math.PI) dHPrev -= Math.PI * 2;
      while (dHPrev < -Math.PI) dHPrev += Math.PI * 2;
      const prevLen = Math.hypot(a.x - prevS.x, a.z - prevS.z) || 1;
      if (Math.abs(dHPrev) > 0.04) {
        const maxInPrev = Math.max(3.2, (prevLen / Math.abs(dHPrev)) * 0.62);
        if (dHPrev > 0) minRight = Math.min(minRight, maxInPrev);
        else minLeft = Math.min(minLeft, maxInPrev);
      }

      // 2) Parallel street clearance clamp (e.g. Baku boulevard, Monaco harbour)
      for (let j = 0; j < SAMPLES; j++) {
        let diff = Math.abs(i - j);
        if (diff > SAMPLES / 2) diff = SAMPLES - diff;
        if (diff < minWindow) continue;

        const other = this.samples[j];
        if (Math.abs(a.y - other.y) > 3.5) continue;

        const dx = other.x - a.x;
        const dz = other.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist > DEFAULT_WALL_OFFSET * 2.15) continue;

        const sideDot = dx * a.rx + dz * a.rz;
        const safeHalf = Math.max(5.5, dist * 0.44);
        if (sideDot > 0) {
          if (safeHalf < minRight) minRight = safeHalf;
        } else {
          if (safeHalf < minLeft) minLeft = safeHalf;
        }
      }

      a.wallLeft = minLeft;
      a.wallRight = minRight;
      a.halfRoad = Math.min(ROAD_WIDTH * 0.5, Math.min(minLeft, minRight) - 0.75);
    }

    // Smooth offsets lightly so wall transitions flow naturally
    for (let pass = 0; pass < 2; pass++) {
      const origL = this.samples.map((s) => s.wallLeft);
      const origR = this.samples.map((s) => s.wallRight);
      const origH = this.samples.map((s) => s.halfRoad);
      for (let i = 0; i < SAMPLES; i++) {
        const p = (i - 1 + SAMPLES) % SAMPLES;
        const n = (i + 1) % SAMPLES;
        this.samples[i].wallLeft = Math.min(origL[i], (origL[p] + origL[i] * 2 + origL[n]) * 0.25);
        this.samples[i].wallRight = Math.min(origR[i], (origR[p] + origR[i] * 2 + origR[n]) * 0.25);
        this.samples[i].halfRoad = Math.min(origH[i], (origH[p] + origH[i] * 2 + origH[n]) * 0.25);
      }
    }
  }

  _buildRoadCurbsAndRunoff() {
    // 1) Runoff tarmac
    const runoffPos = [];
    const runoffIdx = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const s = this.samples[i % SAMPLES];
      const y = s.y + 0.03;
      runoffPos.push(
        s.x - s.rx * s.wallLeft, y, s.z - s.rz * s.wallLeft,
        s.x + s.rx * s.wallRight, y, s.z + s.rz * s.wallRight
      );
      if (i < SAMPLES) {
        const b = i * 2;
        runoffIdx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      }
    }
    const runoffGeo = new THREE.BufferGeometry();
    runoffGeo.setAttribute('position', new THREE.Float32BufferAttribute(runoffPos, 3));
    runoffGeo.setIndex(runoffIdx);
    runoffGeo.computeVertexNormals();
    const runoffMesh = new THREE.Mesh(runoffGeo, this.mats.runoff);
    runoffMesh.receiveShadow = true;
    this.rootGroup.add(runoffMesh);

    // Bridge deck underside for Suzuka overpass
    if (this.circuit.hasOverpass) {
      const underPos = [];
      const underIdx = [];
      let vCount = 0;
      for (let i = 0; i < SAMPLES; i++) {
        const a = this.samples[i];
        const b = this.samples[(i + 1) % SAMPLES];
        if (a.y < 0.2 && b.y < 0.2) continue;
        const ay = Math.max(0, a.y - 0.85);
        const by = Math.max(0, b.y - 0.85);
        underPos.push(
          a.x - a.rx * a.wallLeft, ay, a.z - a.rz * a.wallLeft,
          a.x + a.rx * a.wallRight, ay, a.z + a.rz * a.wallRight,
          b.x - b.rx * b.wallLeft, by, b.z - b.rz * b.wallLeft,
          b.x + b.rx * b.wallRight, by, b.z + b.rz * b.wallRight
        );
        underIdx.push(vCount + 1, vCount, vCount + 3, vCount + 3, vCount, vCount + 2);
        vCount += 4;
      }
      if (underPos.length > 0) {
        const uGeo = new THREE.BufferGeometry();
        uGeo.setAttribute('position', new THREE.Float32BufferAttribute(underPos, 3));
        uGeo.setIndex(underIdx);
        uGeo.computeVertexNormals();
        this.rootGroup.add(new THREE.Mesh(uGeo, this.mats.bridgeDeck));
      }
    }

    // 2) Main Asphalt Ribbon
    const roadPositions = [];
    const roadUvs = [];
    const roadIndices = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const s = this.samples[i % SAMPLES];
      const y = s.y + 0.06;
      roadPositions.push(
        s.x - s.rx * s.halfRoad, y, s.z - s.rz * s.halfRoad,
        s.x + s.rx * s.halfRoad, y, s.z + s.rz * s.halfRoad
      );
      const v = i * 0.48;
      roadUvs.push(0, v, 1, v);
      if (i < SAMPLES) {
        const b = i * 2;
        roadIndices.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      }
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
    roadGeo.setIndex(roadIndices);
    roadGeo.computeVertexNormals();
    const roadMesh = new THREE.Mesh(roadGeo, this.mats.road);
    roadMesh.receiveShadow = true;
    this.rootGroup.add(roadMesh);

    // 3) F1 Red & White Kerbs
    const curbPos = [];
    const curbColors = [];
    const colRed = new THREE.Color(0xd92626);
    const colWhite = new THREE.Color(0xf2f4f7);

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      const c = i % 2 === 0 ? colRed : colWhite;

      [-1, 1].forEach((side) => {
        const aMax = side > 0 ? a.wallRight : a.wallLeft;
        const bMax = side > 0 ? b.wallRight : b.wallLeft;
        const aInner = a.halfRoad * side;
        const aOuter = Math.min(aMax, a.halfRoad + CURB_WIDTH) * side;
        const bInner = b.halfRoad * side;
        const bOuter = Math.min(bMax, b.halfRoad + CURB_WIDTH) * side;

        const p0 = [a.x + a.rx * aInner, a.y + 0.09, a.z + a.rz * aInner];
        const p1 = [a.x + a.rx * aOuter, a.y + 0.09, a.z + a.rz * aOuter];
        const p2 = [b.x + b.rx * bInner, b.y + 0.09, b.z + b.rz * bInner];
        const p3 = [b.x + b.rx * bOuter, b.y + 0.09, b.z + b.rz * bOuter];

        const tris = side > 0 ? [p0, p1, p2, p2, p1, p3] : [p1, p0, p3, p3, p0, p2];
        for (const p of tris) {
          curbPos.push(p[0], p[1], p[2]);
          curbColors.push(c.r, c.g, c.b);
        }
      });
    }

    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
    curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbColors, 3));
    curbGeo.computeVertexNormals();
    const curbMesh = new THREE.Mesh(curbGeo, this.mats.vertexLambert);
    curbMesh.receiveShadow = true;
    this.rootGroup.add(curbMesh);
  }

  _buildF1RacingLine() {
    // Compute physically accurate F1 target cornering & braking envelope per sample!
    const curv = new Float32Array(SAMPLES);
    const signedCurv = new Float32Array(SAMPLES);
    const segLens = new Float32Array(SAMPLES);

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      segLens[i] = Math.hypot(b.x - a.x, b.z - a.z) || 1;

      const prev = this.samples[(i - 2 + SAMPLES) % SAMPLES];
      const next = this.samples[(i + 2) % SAMPLES];
      let dH = next.heading - prev.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      const dist = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
      signedCurv[i] = dH / dist;
      curv[i] = Math.abs(signedCurv[i]);
    }

    // 1) Ideal lateral racing offset (outside -> apex -> outside)
    const rawLat = new Float32Array(SAMPLES);
    for (let i = 0; i < SAMPLES; i++) {
      const s = this.samples[i];
      const maxShift = Math.max(1.2, s.halfRoad * 0.54);
      const lookAhead = signedCurv[(i + 4) % SAMPLES];
      const apexPull = THREE.MathUtils.clamp(signedCurv[i] * 240, -1, 1);
      const entryWide = THREE.MathUtils.clamp(-lookAhead * 130, -0.6, 0.6);
      rawLat[i] = THREE.MathUtils.clamp(apexPull + entryWide * 0.55, -1, 1) * maxShift;
    }

    const latOffset = new Float32Array(rawLat);
    for (let pass = 0; pass < 4; pass++) {
      const copy = new Float32Array(latOffset);
      for (let i = 0; i < SAMPLES; i++) {
        const p = (i - 1 + SAMPLES) % SAMPLES;
        const n = (i + 1) % SAMPLES;
        latOffset[i] = (copy[p] + copy[i] * 2 + copy[n]) * 0.25;
      }
    }

    // 2) Compute real F1 Target Speed Envelope (m/s) with backward braking propagation!
    // Matches our car's max speed (88 m/s) and cornering/braking limits!
    const maxTrackSpeed = 88;
    const latAccelLimit = 36; // Safe F1 cornering lateral G
    const brakeDecel = 34;    // Comfortable braking deceleration envelope

    for (let i = 0; i < SAMPLES; i++) {
      const k = Math.max(0.0001, curv[i]);
      const vCorner = Math.sqrt(latAccelLimit / k);
      this.targetSpeeds[i] = Math.min(maxTrackSpeed, Math.max(20, vCorner));
    }

    // Propagate braking zones backward around the closed loop (2 full passes)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = SAMPLES - 1; i >= 0; i--) {
        const nextIdx = (i + 1) % SAMPLES;
        const vNext = this.targetSpeeds[nextIdx];
        const vAllowed = Math.sqrt(vNext * vNext + 2 * brakeDecel * segLens[i]);
        if (vAllowed < this.targetSpeeds[i]) {
          this.targetSpeeds[i] = vAllowed;
        }
      }
    }

    // 3) Build single BufferGeometry with dynamic per-vertex RGBA colors
    // (RGB = live speed-reactive Green/Yellow/Red, Alpha = vanishes immediately once passed!)
    const pos = [];
    const colors = [];
    const halfLineW = 0.68;

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];

      const ax = a.x + a.rx * latOffset[i];
      const az = a.z + a.rz * latOffset[i];
      const bxFull = b.x + b.rx * latOffset[(i + 1) % SAMPLES];
      const bzFull = b.z + b.rz * latOffset[(i + 1) % SAMPLES];

      const bx = ax + (bxFull - ax) * 0.72;
      const bz = az + (bzFull - az) * 0.72;
      const ay = a.y + 0.088;
      const by = a.y + (b.y - a.y) * 0.72 + 0.088;

      const p0 = [ax - a.rx * halfLineW, ay, az - a.rz * halfLineW];
      const p1 = [ax + a.rx * halfLineW, ay, az + a.rz * halfLineW];
      const p2 = [bx - b.rx * halfLineW, by, bz - b.rz * halfLineW];
      const p3 = [bx + b.rx * halfLineW, by, bz + b.rz * halfLineW];

      const tris = [p0, p1, p2, p2, p1, p3];
      for (const p of tris) {
        pos.push(p[0], p[1], p[2]);
        colors.push(0.133, 0.773, 0.369, 0.0); // Start hidden until ahead of player
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const colorAttr = new THREE.Float32BufferAttribute(colors, 4);
    colorAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('color', colorAttr);

    const lineMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 color;
        varying vec4 vColor;
        void main() {
          vColor = color;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec4 vColor;
        void main() {
          if (vColor.a <= 0.01) discard;
          gl_FragColor = vColor;
        }
      `
    });

    this.racingLineColorAttr = colorAttr;
    this.racingLineMesh = new THREE.Mesh(geo, lineMat);
    this.racingLineMesh.visible = this.racingLineVisible;
    this.rootGroup.add(this.racingLineMesh);

    this.updateRacingLineForSpeed(0, 0);
  }

  // Personal Dynamic F1 Racing Line (client-local only, invisible to other players):
  // - Disappears immediately behind your car as you pass each segment (alpha = 0).
  // - Shows up to ~48 segments ahead of you and dynamically fades RED -> YELLOW -> GREEN as you slow down!
  updateRacingLineForSpeed(carSpeed, currentSampleIdx, hideAll = false) {
    if (!this.racingLineVisible || !this.racingLineColorAttr) return;
    if (hideAll && this._lastLineHidden) return;
    if (!hideAll && !this._lastLineHidden
      && currentSampleIdx === this._lastLineIdx
      && Math.abs(carSpeed - this._lastLineSpeed) < 1.2) {
      return;
    }
    this._lastLineHidden = hideAll;
    this._lastLineIdx = currentSampleIdx;
    this._lastLineSpeed = carSpeed;

    const arr = this.racingLineColorAttr.array;
    const vertsPerSeg = 6;
    const aheadVisible = 54;
    const fadeStart = 40;

    for (let i = 0; i < SAMPLES; i++) {
      // Forward distance in samples ahead of the player (0 .. SAMPLES-1)
      const ahead = (i - currentSampleIdx + SAMPLES) % SAMPLES;
      const base = i * vertsPerSeg * 4;

      // Behind or already passed by player (ahead === 0 or ahead > aheadVisible) => hidden!
      if (hideAll || ahead < 1 || ahead > aheadVisible) {
        for (let v = 0; v < vertsPerSeg; v++) {
          arr[base + v * 4 + 3] = 0.0;
        }
        continue;
      }

      // Compute smooth alpha: disappears right as car passes, fades in smoothly at horizon
      let alpha = 0.92;
      if (ahead === 1) alpha = 0.55;
      else if (ahead > fadeStart) {
        alpha = 0.92 * (1 - (ahead - fadeStart) / (aheadVisible - fadeStart));
      }

      const targetV = this.targetSpeeds[i];
      const excess = carSpeed - targetV;
      const t = Math.max(0, Math.min(1, (excess + 3.0) / 16.0));

      let r, g, b;
      if (t < 0.5) {
        const k = t * 2.0;
        r = 0.133 + (0.918 - 0.133) * k;
        g = 0.773 + (0.702 - 0.773) * k;
        b = 0.369 + (0.031 - 0.369) * k;
      } else {
        const k = (t - 0.5) * 2.0;
        r = 0.918 + (0.937 - 0.918) * k;
        g = 0.702 + (0.267 - 0.702) * k;
        b = 0.031 + (0.267 - 0.031) * k;
      }

      for (let v = 0; v < vertsPerSeg; v++) {
        const o = base + v * 4;
        arr[o] = r;
        arr[o + 1] = g;
        arr[o + 2] = b;
        arr[o + 3] = alpha;
      }
    }

    this.racingLineColorAttr.needsUpdate = true;
  }

  _buildF1BarrierWalls() {
    const pos = [];
    const colors = [];
    const wallThickness = 0.75;

    const colConcrete = new THREE.Color(0xd0d5dd);
    const colRed = new THREE.Color(0xd92626);
    const colWhite = new THREE.Color(0xf5f7fa);

    const pushQuad = (p0, p1, p2, p3, color) => {
      const verts = [p0, p1, p2, p2, p1, p3];
      for (const p of verts) {
        pos.push(p[0], p[1], p[2]);
        colors.push(color.r, color.g, color.b);
      }
    };

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      const panelColor = Math.floor(i / 3) % 2 === 0 ? colRed : colWhite;

      [-1, 1].forEach((side) => {
        const aOff = (side > 0 ? a.wallRight : a.wallLeft) * side;
        const bOff = (side > 0 ? b.wallRight : b.wallLeft) * side;
        const aOut = aOff + wallThickness * side;
        const bOut = bOff + wallThickness * side;

        const aInBot = [a.x + a.rx * aOff, a.y + 0.03, a.z + a.rz * aOff];
        const aInTop = [a.x + a.rx * aOff, a.y + WALL_HEIGHT, a.z + a.rz * aOff];
        const bInBot = [b.x + b.rx * bOff, b.y + 0.03, b.z + b.rz * bOff];
        const bInTop = [b.x + b.rx * bOff, b.y + WALL_HEIGHT, b.z + b.rz * bOff];

        const aOutBot = [a.x + a.rx * aOut, a.y + 0.03, a.z + a.rz * aOut];
        const aOutTop = [a.x + a.rx * aOut, a.y + WALL_HEIGHT, a.z + a.rz * aOut];
        const bOutBot = [b.x + b.rx * bOut, b.y + 0.03, b.z + b.rz * bOut];
        const bOutTop = [b.x + b.rx * bOut, b.y + WALL_HEIGHT, b.z + b.rz * bOut];

        if (side > 0) {
          pushQuad(aInBot, aInTop, bInBot, bInTop, panelColor);
          pushQuad(aInTop, aOutTop, bInTop, bOutTop, colConcrete);
          pushQuad(aOutTop, aOutBot, bOutTop, bOutBot, colConcrete);
        } else {
          pushQuad(aInTop, aInBot, bInTop, bInBot, panelColor);
          pushQuad(aOutTop, aInTop, bOutTop, bInTop, colConcrete);
          pushQuad(aOutBot, aOutTop, bOutBot, bOutTop, colConcrete);
        }
      });
    }

    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    wallGeo.computeVertexNormals();
    const wallMesh = new THREE.Mesh(wallGeo, this.mats.vertexLambert);
    wallMesh.castShadow = false;
    this.rootGroup.add(wallMesh);
  }

  _buildStartFinishGantry() {
    const start = this.samples[0];
    const gantry = new THREE.Group();
    gantry.position.set(start.x, start.y, start.z);
    gantry.rotation.y = -start.heading;

    const lineMesh = new THREE.Mesh(new THREE.PlaneGeometry(start.halfRoad * 2, 4.0), this.mats.checkered);
    lineMesh.rotation.x = -Math.PI / 2;
    lineMesh.position.y = 0.085;
    gantry.add(lineMesh);

    const leftSpan = start.wallLeft + 0.6;
    const rightSpan = start.wallRight + 0.6;
    const totalSpan = leftSpan + rightSpan;
    const midX = (rightSpan - leftSpan) * 0.5;

    [-leftSpan, rightSpan].forEach((px) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 10.2, 1.1), this.mats.gantryFrame);
      pillar.position.set(px, 5.1, 0);
      pillar.castShadow = true;
      gantry.add(pillar);
    });

    const beam = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 1.6, 1.9, 1.3), this.mats.gantryFrame);
    beam.position.set(midX, 9.6, 0);
    beam.castShadow = true;
    gantry.add(beam);

    for (let i = -2; i <= 2; i++) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 0.2), this.mats.gantryRed);
      pod.position.set(midX + i * 2.1, 9.6, 0.72);
      gantry.add(pod);
    }

    this.rootGroup.add(gantry);
  }

  _isClearOfTrack(x, z, minClearance) {
    const minSq = minClearance * minClearance;
    for (let i = 0; i < SAMPLES; i += 2) {
      const s = this.samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  }

  _buildF1GrandstandsAndPitBuilding() {
    const standSpots = [];
    const pitSpots = [];

    const mainStraightIndices = [SAMPLES - 22, SAMPLES - 13, SAMPLES - 4, 4, 13, 22];
    for (const idx of mainStraightIndices) {
      const s = this.samples[idx];
      if (s.y > 0.3) continue;

      const gx = s.x - s.rx * (s.wallLeft + 11.5);
      const gz = s.z - s.rz * (s.wallLeft + 11.5);
      if (this._isClearOfTrack(gx, gz, DEFAULT_WALL_OFFSET + 6)) {
        standSpots.push({ x: gx, z: gz, rotY: -s.heading, side: -1 });
      }

      const px = s.x + s.rx * (s.wallRight + 11);
      const pz = s.z + s.rz * (s.wallRight + 11);
      if (this._isClearOfTrack(px, pz, DEFAULT_WALL_OFFSET + 5.5)) {
        pitSpots.push({ x: px, z: pz, rotY: -s.heading });
      }
    }

    for (let i = 36; i < SAMPLES - 34; i += 21) {
      const s = this.samples[i];
      if (s.y > 0.5) continue;

      const next = this.samples[(i + 4) % SAMPLES];
      let dH = next.heading - s.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      const prefSide = dH >= 0 ? -1 : 1;

      for (const side of [prefSide, -prefSide]) {
        const wallOff = side > 0 ? s.wallRight : s.wallLeft;
        const gx = s.x + s.rx * (wallOff + 12.5) * side;
        const gz = s.z + s.rz * (wallOff + 12.5) * side;
        if (this._isClearOfTrack(gx, gz, DEFAULT_WALL_OFFSET + 7.5)) {
          standSpots.push({ x: gx, z: gz, rotY: -s.heading, side });
          break;
        }
      }
    }

    if (standSpots.length > 0) {
      const count = standSpots.length;
      const len = 34;

      const baseInst = new THREE.InstancedMesh(new THREE.BoxGeometry(11, 2.2, len), this.mats.standConcrete, count);
      const backInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 9.5, len), this.mats.standConcrete, count);
      const tier1Inst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1.4, len - 1), this.mats.standSeatsRed, count);
      const tier2Inst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1.4, len - 1), this.mats.standSeatsBlue, count);
      const tier3Inst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1.4, len - 1), this.mats.standSeatsYellow, count);
      const roofInst = new THREE.InstancedMesh(new THREE.BoxGeometry(12.5, 0.65, len + 1), this.mats.standRoof, count);

      const parent = new THREE.Object3D();
      const child = new THREE.Object3D();
      parent.add(child);

      const placePart = (inst, idx, lx, ly, lz, rotZ = 0) => {
        child.position.set(lx, ly, lz);
        child.rotation.set(0, 0, rotZ);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        inst.setMatrixAt(idx, child.matrixWorld);
      };

      standSpots.forEach((st, idx) => {
        parent.position.set(st.x, 0, st.z);
        parent.rotation.set(0, st.rotY + (st.side > 0 ? 0 : Math.PI), 0);
        parent.updateMatrix();

        placePart(baseInst, idx, 0, 1.1, 0);
        placePart(backInst, idx, 4.9, 4.75, 0);
        placePart(tier1Inst, idx, -3.2, 2.6, 0);
        placePart(tier2Inst, idx, 0.0, 4.1, 0);
        placePart(tier3Inst, idx, 3.0, 5.6, 0);
        placePart(roofInst, idx, -0.5, 9.8, 0, -0.1);
      });

      // Only roof casts shadow for huge GPU savings while keeping realistic shade
      roofInst.castShadow = true;
      this.rootGroup.add(baseInst, backInst, tier1Inst, tier2Inst, tier3Inst, roofInst);
    }

    if (pitSpots.length > 0) {
      const count = pitSpots.length;
      const bodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(11, 7.2, 32), this.mats.pitWall, count);
      const roofInst = new THREE.InstancedMesh(new THREE.BoxGeometry(12.2, 0.9, 33), this.mats.pitDark, count);
      const bayInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 3.4, 28), this.mats.pitDark, count);

      const parent = new THREE.Object3D();
      const child = new THREE.Object3D();
      parent.add(child);

      pitSpots.forEach((p, idx) => {
        parent.position.set(p.x, 0, p.z);
        parent.rotation.set(0, p.rotY, 0);
        parent.updateMatrix();

        child.position.set(0, 3.6, 0);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        bodyInst.setMatrixAt(idx, child.matrixWorld);

        child.position.set(0, 7.6, 0);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        roofInst.setMatrixAt(idx, child.matrixWorld);

        child.position.set(-5.4, 1.7, 0);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        bayInst.setMatrixAt(idx, child.matrixWorld);
      });

      bodyInst.castShadow = true;
      this.rootGroup.add(bodyInst, roofInst, bayInst);
    }
  }

  _buildInstancedTrees() {
    // Lush, smooth rounded multi-canopy trees (NOT pointy low-poly cones!) + F1 catch-fence posts
    const treeTrunks = [];

    for (let i = 0; i < SAMPLES; i += 14) {
      const s = this.samples[i];
      const hash = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const side = hash > 0.5 ? 1 : -1;
      const dist = DEFAULT_WALL_OFFSET + 24 + hash * 36;
      const px = s.x + s.rx * dist * side;
      const pz = s.z + s.rz * dist * side;

      if (this._isClearOfTrack(px, pz, DEFAULT_WALL_OFFSET + 18)) {
        const sc = 0.95 + hash * 0.65;
        treeTrunks.push({ x: px, z: pz, scale: sc });
      }
    }

    const dummy = new THREE.Object3D();

    // Smooth F1 safety catch-fence poles along barrier tops (1 InstancedMesh draw call)
    const fencePosts = [];
    for (let i = 0; i < SAMPLES; i += 5) {
      const s = this.samples[i];
      fencePosts.push({ x: s.x - s.rx * (s.wallLeft + 0.3), y: s.y, z: s.z - s.rz * (s.wallLeft + 0.3) });
      fencePosts.push({ x: s.x + s.rx * (s.wallRight + 0.3), y: s.y, z: s.z + s.rz * (s.wallRight + 0.3) });
    }
    const postInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.06, 0.06, 2.1, 6),
      this.mats.fencePost,
      fencePosts.length
    );
    fencePosts.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + WALL_HEIGHT + 1.0, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);
    });
    this.rootGroup.add(postInst);

    if (treeTrunks.length === 0) return;

    const trunkInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.28, 0.42, 3.2, 8),
      this.mats.trunk,
      treeTrunks.length
    );
    const canopyLower = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(2.6, 1),
      this.mats.crownA,
      treeTrunks.length
    );
    const canopyUpper = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1.9, 1),
      this.mats.crownB,
      treeTrunks.length
    );

    treeTrunks.forEach((p, idx) => {
      dummy.position.set(p.x, 1.6 * p.scale, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 4.4 * p.scale, p.z);
      dummy.rotation.set(0, idx * 0.7, 0);
      dummy.scale.set(p.scale * 1.12, p.scale * 0.88, p.scale * 1.12);
      dummy.updateMatrix();
      canopyLower.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x + 0.35 * p.scale, 6.2 * p.scale, p.z - 0.25 * p.scale);
      dummy.rotation.set(0, idx * 1.3, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      canopyUpper.setMatrixAt(idx, dummy.matrix);
    });

    this.rootGroup.add(trunkInst, canopyLower, canopyUpper);
  }

  getStartTransform(slotIndex = 0) {
    const row = Math.floor(slotIndex / 2);
    const sIdx = (SAMPLES - 3 - row * 3 + SAMPLES) % SAMPLES;
    const s = this.samples[sIdx];
    const laneOffset = (slotIndex % 2 === 0 ? -3.4 : 3.4);
    return {
      x: s.x + s.rx * laneOffset,
      y: s.y,
      z: s.z + s.rz * laneOffset,
      heading: s.heading,
      sampleIndex: sIdx
    };
  }

  getCircuitBounds() {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of this.samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const radius = Math.max(120, Math.hypot(maxX - minX, maxZ - minZ) * 0.5);
    return { centerX, centerZ, radius };
  }

  getNearestTrackInfo(x, z, hintIndex = -1) {
    let bestDistSq = Infinity;
    let bestIdx = 0;
    let bestT = 0;

    const testSegment = (i) => {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz || 1;
      const apx = x - a.x;
      const apz = z - a.z;
      const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / abLenSq));
      const cx = a.x + abx * t;
      const cz = a.z + abz * t;
      const dx = x - cx;
      const dz = z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
        bestT = t;
      }
    };

    if (hintIndex >= 0 && hintIndex < SAMPLES) {
      const window = 34;
      for (let off = -window; off <= window; off++) {
        testSegment((hintIndex + off + SAMPLES) % SAMPLES);
      }
    }

    if (bestDistSq > 900) {
      bestDistSq = Infinity;
      for (let i = 0; i < SAMPLES; i++) {
        testSegment(i);
      }
    }

    const a = this.samples[bestIdx];
    const b = this.samples[(bestIdx + 1) % SAMPLES];
    const t = bestT;

    // Smooth continuous interpolation along [a, b] -> zero staircase stuttering on ramps & corners!
    const cx = a.x + (b.x - a.x) * t;
    const cy = a.y + (b.y - a.y) * t;
    const cz = a.z + (b.z - a.z) * t;

    let rix = a.rx + (b.rx - a.rx) * t;
    let riz = a.rz + (b.rz - a.rz) * t;
    const rLen = Math.hypot(rix, riz) || 1;
    rix /= rLen;
    riz /= rLen;

    const fx = riz;
    const fz = -rix;
    const heading = Math.atan2(fx, -fz);

    const halfRoad = a.halfRoad + (b.halfRoad - a.halfRoad) * t;
    const wallLeft = a.wallLeft + (b.wallLeft - a.wallLeft) * t;
    const wallRight = a.wallRight + (b.wallRight - a.wallRight) * t;

    const dx = x - cx;
    const dz = z - cz;
    const lateralOffset = dx * rix + dz * riz;
    const absLat = Math.abs(lateralOffset);
    const onRoad = absLat <= halfRoad + CURB_WIDTH;
    const onKerb = absLat > halfRoad - 0.35 && absLat <= halfRoad + CURB_WIDTH + 0.5;

    const interpSample = {
      index: bestIdx,
      x: cx,
      y: cy,
      z: cz,
      fx,
      fz,
      rx: rix,
      rz: riz,
      heading,
      halfRoad,
      wallLeft,
      wallRight
    };

    return {
      sample: interpSample,
      sampleIndex: bestIdx,
      progress: (bestIdx + t) / SAMPLES,
      lateralOffset,
      distanceFromCenter: Math.sqrt(bestDistSq),
      onRoad,
      onKerb
    };
  }

  resolveWallCollision(car, trackInfo) {
    const s = trackInfo.sample;
    const lat = trackInfo.lateralOffset;
    const limit = (lat >= 0 ? s.wallRight : s.wallLeft) - 1.35;

    // Smoothly track road elevation without discrete stair-stepping
    car.y = s.y;

    if (Math.abs(lat) <= limit) return null;

    const sign = lat > 0 ? 1 : -1;
    const penetration = Math.abs(lat) - limit;

    // Push car cleanly away from barrier with small anti-stick clearance
    car.x -= s.rx * sign * (penetration + 0.14);
    car.z -= s.rz * sign * (penetration + 0.14);

    // Decompose velocity into wall tangent (forward along track) & outward normal
    const vTan = car.vx * s.fx + car.vz * s.fz;
    const vOut = (car.vx * s.rx + car.vz * s.rz) * sign;

    const impactSpeed = Math.max(0, vOut);
    // Clean gentle rebound inward so the car NEVER glues or gets wedged into walls
    const reboundIn = Math.max(2.4, Math.min(11, impactSpeed * 0.32));
    const keptTan = vTan * (impactSpeed > 14 ? 0.82 : 0.94);

    car.vx = s.fx * keptTan - s.rx * sign * reboundIn;
    car.vz = s.fz * keptTan - s.rz * sign * reboundIn;

    // Gently deflect car nose away from the wall back along the track heading (unless reversing out)
    let hDiff = s.heading - car.heading;
    while (hDiff > Math.PI) hDiff -= Math.PI * 2;
    while (hDiff < -Math.PI) hDiff += Math.PI * 2;
    const noseIntoWall = (Math.sin(car.heading) * s.rx - Math.cos(car.heading) * s.rz) * sign;
    if (noseIntoWall > 0.05 && (car.forwardSpeed ?? 0) >= -0.5) {
      car.heading += hDiff * Math.min(0.48, 0.2 + noseIntoWall * 0.3);
      car.angularVel *= 0.35;
    }

    const cfx = Math.sin(car.heading);
    const cfz = -Math.cos(car.heading);
    car.speed = Math.hypot(car.vx, car.vz);
    car.forwardSpeed = car.vx * cfx + car.vz * cfz;

    return {
      hit: true,
      impactSpeed,
      contactX: car.x + s.rx * sign * 1.05,
      contactY: car.y + 0.55,
      contactZ: car.z + s.rz * sign * 1.05,
      normalX: -s.rx * sign,
      normalZ: -s.rz * sign
    };
  }
}
