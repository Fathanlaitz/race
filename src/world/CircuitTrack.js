import * as THREE from 'three';
import { getCircuitById } from '../data/f1Circuits.js';

const ROAD_WIDTH = 22;
const CURB_WIDTH = 1.25;
const RUNOFF_WIDTH = 5.0;
const DEFAULT_WALL_OFFSET = ROAD_WIDTH * 0.5 + CURB_WIDTH + RUNOFF_WIDTH; // 17.25m
const WALL_HEIGHT = 1.75;
const SAMPLES = 420;

// Authentic real-world FIA color themes per F1 circuit (inspired by Spa Eau Rouge, Imola, Yas Marina, etc.)
function getCircuitTheme(id) {
  const spaYellow = new Set(['spa', 'spielberg', 'barcelona', 'mexico']);
  const italyTri = new Set(['imola', 'monza']);
  const blueModern = new Set(['abudhabi', 'miami', 'bahrain', 'lasvegas', 'austin']);
  const burgundyModern = new Set(['qatar', 'jeddah', 'baku', 'singapore']);
  const gravelClassic = new Set(['imola', 'monza', 'suzuka', 'silverstone', 'zandvoort', 'melbourne', 'interlagos', 'hungaroring']);

  let kerbA = 0xe11d26;
  let kerbB = 0xf5f7fa;
  let kerbC = null;
  let runoffMode = 'stripes'; // 'stripes' | 'gravel' | 'painted'
  let runoffAccentA = 0xe11d26;
  let runoffAccentB = 0xfacc15;
  let runoffBase = 0x454b54;

  if (spaYellow.has(id)) {
    kerbA = 0xe11d26;
    kerbB = 0xfacc15;
    runoffMode = 'stripes';
    runoffAccentA = 0xef233c;
    runoffAccentB = 0xfacc15;
    runoffBase = 0x434952;
  } else if (italyTri.has(id)) {
    kerbA = 0xdc2626;
    kerbB = 0xf5f7fa;
    kerbC = 0x16a34a;
    runoffMode = 'gravel';
    runoffAccentA = 0x8b1d41; // Iconic Imola/Qatar burgundy apron
    runoffAccentB = 0x16a34a;
    runoffBase = 0xc2b197;
  } else if (blueModern.has(id)) {
    kerbA = 0x0284c7;
    kerbB = 0xf5f7fa;
    runoffMode = 'painted';
    runoffAccentA = 0x0ea5e9; // Yas Marina / Miami blue painted runoff
    runoffAccentB = 0xe11d26;
    runoffBase = 0x3b4452;
  } else if (burgundyModern.has(id)) {
    kerbA = 0xdc2626;
    kerbB = 0xf5f7fa;
    runoffMode = 'painted';
    runoffAccentA = 0x8b1d41; // Deep burgundy FIA apron
    runoffAccentB = 0x0f766e;
    runoffBase = 0x3f4650;
  } else if (gravelClassic.has(id)) {
    kerbA = 0xdc2626;
    kerbB = 0xf5f7fa;
    runoffMode = 'gravel';
    runoffAccentA = 0xdc2626;
    runoffAccentB = 0x15803d;
    runoffBase = 0xc2b197;
  }

  return { kerbA, kerbB, kerbC, runoffMode, runoffAccentA, runoffAccentB, runoffBase };
}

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
    this.racingLine = [];
    this.cumDist = new Float32Array(SAMPLES);
    this.totalLengthM = 1000;
    this.turnMarkers = [];
    this._upcomingTurnResult = {
      dir: 'LEFT',
      severity: 'CORNER',
      distanceM: 0,
      brakeHint: false
    };

    this._createSharedMaterials();
    this.loadCircuit(initialCircuitId);
  }

  _createSharedMaterials() {
    // 1) Sunlit Weathered F1 Tarmac (512x512): charcoal aggregate + rubbered racing grooves + crisp FIA white lines
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#383d46';
    ctx.fillRect(0, 0, 512, 512);

    // Realistic dark rubbered-in racing line & tire grooves
    ctx.fillStyle = 'rgba(22, 24, 30, 0.32)';
    ctx.fillRect(92, 0, 84, 512);
    ctx.fillRect(336, 0, 84, 512);
    ctx.fillStyle = 'rgba(18, 20, 26, 0.22)';
    ctx.fillRect(118, 0, 32, 512);
    ctx.fillRect(362, 0, 32, 512);

    // Fine realistic asphalt stone aggregate micro-grain
    for (let i = 0; i < 8500; i++) {
      const gx = Math.random() * 512;
      const gy = Math.random() * 512;
      const v = 42 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(gx, gy, 2, 2);
    }

    // Subtle dark rubber marbles near track edges
    ctx.fillStyle = 'rgba(20, 22, 26, 0.35)';
    for (let i = 0; i < 650; i++) {
      const gx = Math.random() > 0.5 ? (26 + Math.random() * 44) : (442 + Math.random() * 44);
      const gy = Math.random() * 512;
      ctx.fillRect(gx, gy, 2, 3);
    }

    // Razor-crisp bright white FIA track-limit lines
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(10, 0, 12, 512);
    ctx.fillRect(490, 0, 12, 512);

    const roadTex = new THREE.CanvasTexture(canvas);
    roadTex.wrapS = THREE.ClampToEdgeWrapping;
    roadTex.wrapT = THREE.RepeatWrapping;
    roadTex.minFilter = THREE.LinearMipmapLinearFilter;
    roadTex.magFilter = THREE.LinearFilter;
    roadTex.generateMipmaps = true;
    roadTex.anisotropy = 4;

    // 2) Raked F1 Gravel Trap Texture (256x256)
    const gravelCanvas = document.createElement('canvas');
    gravelCanvas.width = 256;
    gravelCanvas.height = 256;
    const gctx = gravelCanvas.getContext('2d');
    gctx.fillStyle = '#c4b399';
    gctx.fillRect(0, 0, 256, 256);
    gctx.fillStyle = 'rgba(155, 136, 110, 0.35)';
    for (let x = 0; x < 256; x += 8) {
      gctx.fillRect(x, 0, 3, 256);
    }
    for (let i = 0; i < 3200; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      gctx.fillStyle = Math.random() > 0.5 ? 'rgba(230,218,198,0.45)' : 'rgba(120,104,84,0.4)';
      gctx.fillRect(x, y, 2, 2);
    }
    const gravelTex = new THREE.CanvasTexture(gravelCanvas);
    gravelTex.wrapS = THREE.RepeatWrapping;
    gravelTex.wrapT = THREE.RepeatWrapping;
    gravelTex.anisotropy = 4;

    // 3) Authentic F1 Trackside Sponsor Barrier Atlas (1024x128) — Emerald Green, Crimson, Burgundy, Teal, Navy
    const spCanvas = document.createElement('canvas');
    spCanvas.width = 1024;
    spCanvas.height = 128;
    const sctx = spCanvas.getContext('2d');
    const panels = [
      { bg: '#0b6623', fg: '#facc15', text: 'CHRONO GP' },
      { bg: '#dc2626', fg: '#ffffff', text: 'P-ZERO' },
      { bg: '#7f1d3a', fg: '#ffffff', text: 'AIRWAYS GP' },
      { bg: '#0f766e', fg: '#ffffff', text: 'APEX FUEL' },
      { bg: '#141821', fg: '#dc2626', text: 'RACE! F1' }
    ];
    const pw = 1024 / panels.length;
    panels.forEach((p, idx) => {
      const x0 = idx * pw;
      sctx.fillStyle = p.bg;
      sctx.fillRect(x0, 0, pw + 1, 128);
      sctx.fillStyle = 'rgba(255,255,255,0.14)';
      sctx.fillRect(x0, 0, pw, 8);
      sctx.fillStyle = 'rgba(0,0,0,0.22)';
      sctx.fillRect(x0, 118, pw, 10);
      sctx.fillStyle = '#ffffff';
      sctx.fillRect(x0, 0, 3, 128);
      sctx.font = '900 32px system-ui, sans-serif';
      sctx.fillStyle = p.fg;
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.fillText(p.text, x0 + pw * 0.5, 66);
    });
    const sponsorTex = new THREE.CanvasTexture(spCanvas);
    sponsorTex.wrapS = THREE.RepeatWrapping;
    sponsorTex.wrapT = THREE.ClampToEdgeWrapping;
    sponsorTex.anisotropy = 4;

    // 4) Crowded Grandstand Spectator Texture (256x128)
    const crCanvas = document.createElement('canvas');
    crCanvas.width = 256;
    crCanvas.height = 128;
    const crctx = crCanvas.getContext('2d');
    crctx.fillStyle = '#64748b';
    crctx.fillRect(0, 0, 256, 128);
    const fanColors = ['#dc2626', '#facc15', '#ffffff', '#2563eb', '#f97316', '#22c55e', '#1e293b', '#38bdf8'];
    for (let row = 0; row < 14; row++) {
      const ry = 4 + row * 9;
      crctx.fillStyle = '#475569';
      crctx.fillRect(0, ry + 5, 256, 2);
      for (let col = 0; col < 52; col++) {
        if (Math.random() < 0.14) continue;
        crctx.fillStyle = fanColors[Math.floor(Math.random() * fanColors.length)];
        crctx.fillRect(2 + col * 5 + (row % 2), ry, 3, 5);
      }
    }
    const crowdTex = new THREE.CanvasTexture(crCanvas);
    crowdTex.wrapS = THREE.RepeatWrapping;
    crowdTex.wrapT = THREE.RepeatWrapping;

    // 5) Overhead F1 Sponsor Bridge Banner Texture (512x64)
    const brCanvas = document.createElement('canvas');
    brCanvas.width = 512;
    brCanvas.height = 64;
    const bctx = brCanvas.getContext('2d');
    bctx.fillStyle = '#14161a';
    bctx.fillRect(0, 0, 512, 64);
    bctx.fillStyle = '#dc2626';
    bctx.fillRect(0, 0, 512, 7);
    bctx.fillRect(0, 57, 512, 7);
    bctx.font = '900 28px system-ui, sans-serif';
    bctx.fillStyle = '#ffffff';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText('RACE!   •   FORMULA 1 GRAND PRIX', 256, 33);
    const bridgeBannerTex = new THREE.CanvasTexture(brCanvas);

    // 6) Braking Marker Board Textures (150, 100, 50)
    const makeBrakeBoardMat = (num) => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 96;
      const x = c.getContext('2d');
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, 128, 96);
      x.strokeStyle = '#111317';
      x.lineWidth = 8;
      x.strokeRect(4, 4, 120, 88);
      x.font = '900 50px system-ui, sans-serif';
      x.fillStyle = '#111317';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(String(num), 64, 52);
      return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c) });
    };

    // 7) Tall FIA Wire-Mesh Debris Catch-Fence Texture (128x128 transparent chain-link + tension cables!)
    const fenceCanvas = document.createElement('canvas');
    fenceCanvas.width = 128;
    fenceCanvas.height = 128;
    const fctx = fenceCanvas.getContext('2d');
    fctx.clearRect(0, 0, 128, 128);
    // Fine metallic wire mesh grid
    fctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
    fctx.lineWidth = 1;
    for (let x = 0; x < 128; x += 8) {
      fctx.beginPath();
      fctx.moveTo(x, 0);
      fctx.lineTo(x, 128);
      fctx.stroke();
    }
    for (let y = 0; y < 128; y += 8) {
      fctx.beginPath();
      fctx.moveTo(0, y);
      fctx.lineTo(128, y);
      fctx.stroke();
    }
    // Thick FIA horizontal steel tension cables
    fctx.fillStyle = 'rgba(30, 36, 46, 0.72)';
    [8, 36, 64, 92, 120].forEach((cy) => fctx.fillRect(0, cy, 128, 3));
    const fenceTex = new THREE.CanvasTexture(fenceCanvas);
    fenceTex.wrapS = THREE.RepeatWrapping;
    fenceTex.wrapT = THREE.ClampToEdgeWrapping;

    // 8) Modern F1 Hospitality Suite / Paddock Club Glass Facade Texture (256x128)
    const suiteCanvas = document.createElement('canvas');
    suiteCanvas.width = 256;
    suiteCanvas.height = 128;
    const suctx = suiteCanvas.getContext('2d');
    suctx.fillStyle = '#e2e8f0';
    suctx.fillRect(0, 0, 256, 128);
    // 3 stories of dark tinted panoramic glass windows + white architectural balconies
    for (let fl = 0; fl < 3; fl++) {
      const fy = 10 + fl * 38;
      suctx.fillStyle = '#1e293b';
      suctx.fillRect(8, fy, 240, 26);
      suctx.fillStyle = '#334155';
      for (let w = 0; w < 8; w++) {
        suctx.fillRect(14 + w * 30, fy + 3, 22, 20);
      }
    }
    suctx.fillStyle = '#dc2626';
    suctx.fillRect(0, 0, 256, 6);
    const suiteTex = new THREE.CanvasTexture(suiteCanvas);
    suiteTex.wrapS = THREE.RepeatWrapping;
    suiteTex.wrapT = THREE.ClampToEdgeWrapping;

    // 9) Big Trackside LED Jumbotron Screen Texture (256x128)
    const jumboCanvas = document.createElement('canvas');
    jumboCanvas.width = 256;
    jumboCanvas.height = 128;
    const jctx = jumboCanvas.getContext('2d');
    jctx.fillStyle = '#0f172a';
    jctx.fillRect(0, 0, 256, 128);
    jctx.fillStyle = '#dc2626';
    jctx.fillRect(0, 0, 256, 22);
    jctx.font = '900 14px system-ui, sans-serif';
    jctx.fillStyle = '#ffffff';
    jctx.fillText('RACE!  •  LIVE GRAND PRIX', 14, 16);
    const rowCols = ['#dc2626', '#0600ef', '#00d2be', '#ff8700'];
    rowCols.forEach((col, idx) => {
      const ry = 32 + idx * 22;
      jctx.fillStyle = '#1e293b';
      jctx.fillRect(12, ry, 232, 16);
      jctx.fillStyle = col;
      jctx.fillRect(12, ry, 8, 16);
      jctx.fillStyle = '#f8fafc';
      jctx.fillRect(28, ry + 5, 90 - idx * 8, 6);
      jctx.fillStyle = '#22c55e';
      jctx.fillRect(186, ry + 5, 48, 6);
    });
    const jumboTex = new THREE.CanvasTexture(jumboCanvas);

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
      road: new THREE.MeshLambertMaterial({ map: roadTex }),
      runoff: new THREE.MeshLambertMaterial({ vertexColors: true }),
      gravel: new THREE.MeshLambertMaterial({ map: gravelTex }),
      bridgeDeck: new THREE.MeshLambertMaterial({ color: 0x9ca3af }),
      vertexLambert: new THREE.MeshLambertMaterial({ vertexColors: true }),
      wallSponsor: new THREE.MeshLambertMaterial({ map: sponsorTex }),
      wallConcrete: new THREE.MeshLambertMaterial({ color: 0xd0d5dd }),
      checkered: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(checkCanvas) }),
      gridPaint: new THREE.MeshBasicMaterial({ color: 0xf8fafc }),
      gantryFrame: new THREE.MeshLambertMaterial({ color: 0x1f232a }),
      gantryRed: new THREE.MeshBasicMaterial({ color: 0xd92626 }),
      bridgeBanner: new THREE.MeshBasicMaterial({ map: bridgeBannerTex }),
      brake150: makeBrakeBoardMat(150),
      brake100: makeBrakeBoardMat(100),
      brake50: makeBrakeBoardMat(50),
      fencePost: new THREE.MeshLambertMaterial({ color: 0x64748b }),
      trunk: new THREE.MeshLambertMaterial({ color: 0x5c4632 }),
      crownA: new THREE.MeshLambertMaterial({ color: 0x2f6b32 }),
      crownB: new THREE.MeshLambertMaterial({ color: 0x457f3b }),
      standConcrete: new THREE.MeshLambertMaterial({ color: 0xd1d5db }),
      standRoof: new THREE.MeshLambertMaterial({ color: 0x1f242b }),
      standCrowd: new THREE.MeshLambertMaterial({ map: crowdTex }),
      pitWall: new THREE.MeshLambertMaterial({ color: 0xf1f5f9 }),
      pitDark: new THREE.MeshLambertMaterial({ color: 0x181b20 }),
      paddockWhite: new THREE.MeshLambertMaterial({ color: 0xf8fafc }),
      paddockTruckRed: new THREE.MeshLambertMaterial({ color: 0xdc2626 }),
      paddockTruckBlue: new THREE.MeshLambertMaterial({ color: 0x1e3a8a }),
      paddockAsphalt: new THREE.MeshLambertMaterial({ color: 0x3b4049 }),
      catchFenceMesh: new THREE.MeshBasicMaterial({
        map: fenceTex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      fenceSteel: new THREE.MeshLambertMaterial({ color: 0x475569 }),
      suiteFacade: new THREE.MeshLambertMaterial({ map: suiteTex }),
      suiteRoof: new THREE.MeshLambertMaterial({ color: 0x262c36 }),
      tentWhite: new THREE.MeshLambertMaterial({ color: 0xf8fafc }),
      tentRed: new THREE.MeshLambertMaterial({ color: 0xdc2626 }),
      towerRed: new THREE.MeshLambertMaterial({ color: 0xc81e1e }),
      jumbotronScreen: new THREE.MeshBasicMaterial({ map: jumboTex })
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
    this.theme = getCircuitTheme(nextCircuit.id);
    this.samples = [];
    this._clearTrackMeshes();

    this._buildSamples(nextCircuit.points);
    this._computeAdaptiveOffsets();
    this._buildRoadCurbsAndRunoff();
    this._buildF1RacingLine();
    this._buildF1BarrierWalls();
    this._buildStartFinishGantry();
    this._buildOverheadSponsorBridges();
    this._buildBrakingMarkerBoards();
    this._buildF1GrandstandsAndPitBuilding();
    this._buildF1CampusBuildings();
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
        wallRight: DEFAULT_WALL_OFFSET,
        closeLeft: false,
        closeRight: false,
        essesLeft: false,
        essesRight: false,
        grassLeft: false,
        grassRight: false
      });
    }
  }

  _computeAdaptiveOffsets() {
    const minWindow = 22;

    // 1) Precompute smoothed signed corner curvature so outer gravel traps expand smoothly before apex & taper after exit!
    const rawCurv = new Float32Array(SAMPLES);
    for (let i = 0; i < SAMPLES; i++) {
      const prev = this.samples[(i - 3 + SAMPLES) % SAMPLES];
      const next = this.samples[(i + 3) % SAMPLES];
      let dH = next.heading - prev.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      rawCurv[i] = dH;
    }
    const smoothCurv = new Float32Array(rawCurv);
    for (let pass = 0; pass < 4; pass++) {
      const copy = new Float32Array(smoothCurv);
      for (let i = 0; i < SAMPLES; i++) {
        const p = (i - 1 + SAMPLES) % SAMPLES;
        const n = (i + 1) % SAMPLES;
        smoothCurv[i] = (copy[p] + copy[i] * 2 + copy[n]) * 0.25;
      }
    }

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      let minLeft = DEFAULT_WALL_OFFSET;
      let minRight = DEFAULT_WALL_OFFSET;

      // Push outer barrier WAY BACK at sharp corners to create realistic wide F1 sand/gravel traps!
      // Right turn (smoothCurv > 0) => left (-1) is outside; Left turn (smoothCurv < 0) => right (+1) is outside.
      const k = smoothCurv[i];
      const absK = Math.abs(k);

      // Selective natural grass verge on SOME straight sections only (Photo 2 style, skipping start/pit straight)
      const isMainStraight = i < 24 || i > SAMPLES - 24;
      if (absK <= 0.11 && !isMainStraight && a.y < 0.5) {
        if (Math.sin(i * 0.048 + 0.6) > 0.32) {
          a.grassLeft = true;
          minLeft += 5.5;
        }
        if (Math.sin(i * 0.048 + 3.4) > 0.32) {
          a.grassRight = true;
          minRight += 5.5;
        }
      }

      if (absK > 0.12 && a.y < 0.5) {
        const extraGravel = Math.min(20, (absK - 0.12) * 58);
        if (k > 0) minLeft += extraGravel;
        else minRight += extraGravel;
      }

      // 2) Anti-bowtie curvature clamp on inside of tight hairpins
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

      // 3) Parallel street clearance clamp (guarantees wide gravel traps NEVER overlap adjacent track legs!)
      const maxProbeDist = (DEFAULT_WALL_OFFSET + 20) * 2.15;
      for (let j = 0; j < SAMPLES; j++) {
        let diff = Math.abs(i - j);
        if (diff > SAMPLES / 2) diff = SAMPLES - diff;
        if (diff < minWindow) continue;

        const other = this.samples[j];
        if (Math.abs(a.y - other.y) > 3.5) continue;

        const dx = other.x - a.x;
        const dz = other.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist > maxProbeDist) continue;

        const sideDot = dx * a.rx + dz * a.rz;
        const safeHalf = Math.max(5.5, dist * 0.44);
        if (sideDot > 0) {
          if (safeHalf < minRight) minRight = safeHalf;
          if (dist < 46) a.closeRight = true;
        } else {
          if (safeHalf < minLeft) minLeft = safeHalf;
          if (dist < 46) a.closeLeft = true;
        }
      }

      a.wallLeft = minLeft;
      a.wallRight = minRight;
      a.halfRoad = Math.min(ROAD_WIDTH * 0.5, Math.min(minLeft, minRight) - 0.75);
    }

    // Smooth wall transitions gracefully into sweeping gravel trap basins (4 passes)
    for (let pass = 0; pass < 4; pass++) {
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
    const theme = this.theme || getCircuitTheme(this.circuit?.id);

    // Precompute signed corner curvature per sample so outside runoff gets sweeping FIA stripes/gravel
    // and inside apex gets emerald-green FIA astroturf (just like Spa Eau Rouge & Imola)!
    const turnCurv = new Float32Array(SAMPLES);
    for (let i = 0; i < SAMPLES; i++) {
      const prev = this.samples[(i - 3 + SAMPLES) % SAMPLES];
      const next = this.samples[(i + 3) % SAMPLES];
      let dH = next.heading - prev.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      turnCurv[i] = dH;
    }

    // 1) Multi-Band Painted FIA Runoff + Emerald Astroturf + Gravel Traps
    const runoffPos = [];
    const runoffColors = [];
    const gravelPos = [];
    const gravelUvs = [];

    const colBase = new THREE.Color(0x464c56);
    const colStripeA = new THREE.Color(theme.runoffAccentA);
    const colStripeB = new THREE.Color(theme.runoffAccentB);
    const colWhite = new THREE.Color(0xf5f7fa);
    const colAstro = new THREE.Color(0x16a34a);
    const colDarkBand = new THREE.Color(0x363b44);
    const colGrassVerge = new THREE.Color(0x568b32);
    const colServiceSand = new THREE.Color(0xc5b8a0);
    const colEssesRed = new THREE.Color(0xdc2626);
    const colEssesBlue = new THREE.Color(0x1d4ed8);

    const pushColoredQuad = (arrPos, arrCol, p0, p1, p2, p3, c, flip) => {
      const verts = flip ? [p1, p0, p3, p3, p0, p2] : [p0, p1, p2, p2, p1, p3];
      for (const p of verts) {
        arrPos.push(p[0], p[1], p[2]);
        arrCol.push(c.r, c.g, c.b);
      }
    };

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      const k = turnCurv[i];
      const absK = Math.abs(k);
      const isCorner = absK > 0.14;
      const isSharpCorner = absK > 0.24;

      // Center bed under road (prevents any seam under tarmac)
      const ay = a.y + 0.025;
      const by = b.y + 0.025;
      const cL0 = [a.x - a.rx * a.halfRoad, ay, a.z - a.rz * a.halfRoad];
      const cR0 = [a.x + a.rx * a.halfRoad, ay, a.z + a.rz * a.halfRoad];
      const cL1 = [b.x - b.rx * b.halfRoad, by, b.z - b.rz * b.halfRoad];
      const cR1 = [b.x + b.rx * b.halfRoad, by, b.z + b.rz * b.halfRoad];
      pushColoredQuad(runoffPos, runoffColors, cL0, cR0, cL1, cR1, colBase, false);

      [-1, 1].forEach((side) => {
        const aMax = side > 0 ? a.wallRight : a.wallLeft;
        const bMax = side > 0 ? b.wallRight : b.wallLeft;
        const aStart = Math.min(aMax, a.halfRoad + CURB_WIDTH * 0.85);
        const bStart = Math.min(bMax, b.halfRoad + CURB_WIDTH * 0.85);
        const aSpan = Math.max(0.1, aMax - aStart);
        const bSpan = Math.max(0.1, bMax - bStart);

        // Right turn (k > 0) => right (+1) is inside apex, left (-1) is outside runoff
        const isInsideApex = isCorner && ((k > 0 && side > 0) || (k < 0 && side < 0));
        const isOutsideCorner = isCorner && !isInsideApex;
        const isGrassStraight = !isCorner && (side > 0 ? a.grassRight : a.grassLeft);
        const flip = side < 0;

        if (isInsideApex) {
          // Iconic Emerald Green FIA Astroturf hugging the inside kerb + dark tarmac behind
          const split = 0.45;
          const aMid = aStart + aSpan * split;
          const bMid = bStart + bSpan * split;
          const p0 = [a.x + a.rx * aStart * side, ay + 0.01, a.z + a.rz * aStart * side];
          const p1 = [a.x + a.rx * aMid * side, ay + 0.01, a.z + a.rz * aMid * side];
          const p2 = [b.x + b.rx * bStart * side, by + 0.01, b.z + b.rz * bStart * side];
          const p3 = [b.x + b.rx * bMid * side, by + 0.01, b.z + b.rz * bMid * side];
          pushColoredQuad(runoffPos, runoffColors, p0, p1, p2, p3, colAstro, flip);

          const p4 = [a.x + a.rx * aMax * side, ay, a.z + a.rz * aMax * side];
          const p5 = [b.x + b.rx * bMax * side, by, b.z + b.rz * bMax * side];
          pushColoredQuad(runoffPos, runoffColors, p1, p4, p3, p5, colBase, flip);
        } else if (isOutsideCorner && (aSpan > 6.5 || (theme.runoffMode === 'gravel' && isSharpCorner && aSpan > 2.2))) {
          // Real-F1 wide sand/gravel trap on the outside of sharp corners so overshooting cars slow safely!
          const apronFrac = Math.min(0.28, 2.8 / aSpan);
          const aMid = aStart + aSpan * apronFrac;
          const bMid = bStart + bSpan * apronFrac;
          pushColoredQuad(
            runoffPos, runoffColors,
            [a.x + a.rx * aStart * side, ay + 0.008, a.z + a.rz * aStart * side],
            [a.x + a.rx * aMid * side, ay + 0.008, a.z + a.rz * aMid * side],
            [b.x + b.rx * bStart * side, by + 0.008, b.z + b.rz * bStart * side],
            [b.x + b.rx * bMid * side, by + 0.008, b.z + b.rz * bMid * side],
            colStripeA,
            flip
          );
          const g0 = [a.x + a.rx * aMid * side, ay + 0.012, a.z + a.rz * aMid * side];
          const g1 = [a.x + a.rx * aMax * side, ay + 0.012, a.z + a.rz * aMax * side];
          const g2 = [b.x + b.rx * bMid * side, by + 0.012, b.z + b.rz * bMid * side];
          const g3 = [b.x + b.rx * bMax * side, by + 0.012, b.z + b.rz * bMax * side];
          const gVerts = flip ? [g1, g0, g3, g3, g0, g2] : [g0, g1, g2, g2, g1, g3];
          const u0 = i * 0.55;
          const u1 = (i + 1) * 0.55;
          const gWidthTile = Math.max(1, aSpan * 0.18);
          const gUvList = flip
            ? [[gWidthTile, u0], [0, u0], [gWidthTile, u1], [gWidthTile, u1], [0, u0], [0, u1]]
            : [[0, u0], [gWidthTile, u0], [0, u1], [0, u1], [gWidthTile, u0], [gWidthTile, u1]];
          for (let g = 0; g < 6; g++) {
            gravelPos.push(gVerts[g][0], gVerts[g][1], gVerts[g][2]);
            gravelUvs.push(gUvList[g][0], gUvList[g][1]);
          }
        } else if (isOutsideCorner && theme.runoffMode === 'stripes') {
          // Dramatic Spa Eau Rouge / Austria sweeping 4-band FIA painted runoff stripes!
          const bands = [
            { f0: 0.0, f1: 0.22, col: colStripeA },
            { f0: 0.22, f1: 0.44, col: colDarkBand },
            { f0: 0.44, f1: 0.72, col: colStripeA },
            { f0: 0.72, f1: 0.86, col: colWhite },
            { f0: 0.86, f1: 1.0, col: colStripeB }
          ];
          for (const band of bands) {
            const a0 = (aStart + aSpan * band.f0) * side;
            const a1 = (aStart + aSpan * band.f1) * side;
            const b0 = (bStart + bSpan * band.f0) * side;
            const b1 = (bStart + bSpan * band.f1) * side;
            pushColoredQuad(
              runoffPos, runoffColors,
              [a.x + a.rx * a0, ay + 0.008, a.z + a.rz * a0],
              [a.x + a.rx * a1, ay + 0.008, a.z + a.rz * a1],
              [b.x + b.rx * b0, by + 0.008, b.z + b.rz * b0],
              [b.x + b.rx * b1, by + 0.008, b.z + b.rz * b1],
              band.col,
              flip
            );
          }
        } else if (isOutsideCorner) {
          // Modern Painted FIA Runoff (Yas Marina Blue / Burgundy / Teal) + crisp white inner accent
          const aMid = aStart + aSpan * 0.16;
          const bMid = bStart + bSpan * 0.16;
          pushColoredQuad(
            runoffPos, runoffColors,
            [a.x + a.rx * aStart * side, ay + 0.008, a.z + a.rz * aStart * side],
            [a.x + a.rx * aMid * side, ay + 0.008, a.z + a.rz * aMid * side],
            [b.x + b.rx * bStart * side, by + 0.008, b.z + b.rz * bStart * side],
            [b.x + b.rx * bMid * side, by + 0.008, b.z + b.rz * bMid * side],
            colWhite,
            flip
          );
          pushColoredQuad(
            runoffPos, runoffColors,
            [a.x + a.rx * aMid * side, ay + 0.008, a.z + a.rz * aMid * side],
            [a.x + a.rx * aMax * side, ay + 0.008, a.z + a.rz * aMax * side],
            [b.x + b.rx * bMid * side, by + 0.008, b.z + b.rz * bMid * side],
            [b.x + b.rx * bMax * side, by + 0.008, b.z + b.rz * bMax * side],
            colStripeA,
            flip
          );
        } else if (isGrassStraight) {
          // Photo 2 Style: Natural sunlit green grass lawn beside select straight sections
          // with a crisp narrow light gravel/concrete service strip right along the outer fence!
          const aMid = aStart + aSpan * 0.82;
          const bMid = bStart + bSpan * 0.82;
          pushColoredQuad(
            runoffPos, runoffColors,
            [a.x + a.rx * aStart * side, ay + 0.005, a.z + a.rz * aStart * side],
            [a.x + a.rx * aMid * side, ay + 0.005, a.z + a.rz * aMid * side],
            [b.x + b.rx * bStart * side, by + 0.005, b.z + b.rz * bStart * side],
            [b.x + b.rx * bMid * side, by + 0.005, b.z + b.rz * bMid * side],
            colGrassVerge,
            flip
          );
          pushColoredQuad(
            runoffPos, runoffColors,
            [a.x + a.rx * aMid * side, ay + 0.006, a.z + a.rz * aMid * side],
            [a.x + a.rx * aMax * side, ay + 0.006, a.z + a.rz * aMax * side],
            [b.x + b.rx * bMid * side, by + 0.006, b.z + b.rz * bMid * side],
            [b.x + b.rx * bMax * side, by + 0.006, b.z + b.rz * bMax * side],
            colServiceSand,
            flip
          );
        } else {
          // Clean straight runoff tarmac with subtle dark outer shoulder
          const aMid = aStart + aSpan * 0.72;
          const bMid = bStart + bSpan * 0.72;
          pushColoredQuad(
            runoffPos, runoffColors,
            [a.x + a.rx * aStart * side, ay, a.z + a.rz * aStart * side],
            [a.x + a.rx * aMid * side, ay, a.z + a.rz * aMid * side],
            [b.x + b.rx * bStart * side, by, b.z + b.rz * bStart * side],
            [b.x + b.rx * bMid * side, by, b.z + b.rz * bMid * side],
            colBase,
            flip
          );
          pushColoredQuad(
            runoffPos, runoffColors,
            [a.x + a.rx * aMid * side, ay, a.z + a.rz * aMid * side],
            [a.x + a.rx * aMax * side, ay, a.z + a.rz * aMax * side],
            [b.x + b.rx * bMid * side, by, b.z + b.rz * bMid * side],
            [b.x + b.rx * bMax * side, by, b.z + b.rz * bMax * side],
            colDarkBand,
            flip
          );
        }
      });
    }

    const runoffGeo = new THREE.BufferGeometry();
    runoffGeo.setAttribute('position', new THREE.Float32BufferAttribute(runoffPos, 3));
    runoffGeo.setAttribute('color', new THREE.Float32BufferAttribute(runoffColors, 3));
    runoffGeo.computeVertexNormals();
    const runoffMesh = new THREE.Mesh(runoffGeo, this.mats.runoff);
    runoffMesh.receiveShadow = true;
    this.rootGroup.add(runoffMesh);

    if (gravelPos.length > 0) {
      const gGeo = new THREE.BufferGeometry();
      gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gravelPos, 3));
      gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gravelUvs, 2));
      gGeo.computeVertexNormals();
      const gMesh = new THREE.Mesh(gGeo, this.mats.gravel);
      gMesh.receiveShadow = true;
      this.rootGroup.add(gMesh);
    }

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
      const v = i * 0.56;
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

    // 3) Authentic Per-Circuit FIA Striped Kerbs (Red/Yellow for Spa/Austria, Tricolore for Imola/Monza, Blue/White for Yas!)
    const curbPos = [];
    const curbColors = [];
    const colKerbA = new THREE.Color(theme.kerbA);
    const colKerbB = new THREE.Color(theme.kerbB);
    const colKerbC = theme.kerbC ? new THREE.Color(theme.kerbC) : null;

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      let c;
      if (colKerbC) {
        const m = i % 3;
        c = m === 0 ? colKerbA : m === 1 ? colKerbB : colKerbC;
      } else {
        c = i % 2 === 0 ? colKerbA : colKerbB;
      }

      [-1, 1].forEach((side) => {
        const aMax = side > 0 ? a.wallRight : a.wallLeft;
        const bMax = side > 0 ? b.wallRight : b.wallLeft;
        const aInner = a.halfRoad * side;
        const aOuter = Math.min(aMax, a.halfRoad + CURB_WIDTH) * side;
        const bInner = b.halfRoad * side;
        const bOuter = Math.min(bMax, b.halfRoad + CURB_WIDTH) * side;

        const p0 = [a.x + a.rx * aInner, a.y + 0.095, a.z + a.rz * aInner];
        const p1 = [a.x + a.rx * aOuter, a.y + 0.095, a.z + a.rz * aOuter];
        const p2 = [b.x + b.rx * bInner, b.y + 0.095, b.z + b.rz * bInner];
        const p3 = [b.x + b.rx * bOuter, b.y + 0.095, b.z + b.rz * bOuter];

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

    // 2b) Store exact Racing Line waypoints (for ultra-smooth post-finish autopilot)
    //     + cumulative distances + pre-computed Corner Markers for zero-cost Turn-Ahead HUD alerts!
    let accDist = 0;
    this.racingLine = new Array(SAMPLES);
    for (let i = 0; i < SAMPLES; i++) {
      this.cumDist[i] = accDist;
      accDist += segLens[i];
      const s = this.samples[i];
      this.racingLine[i] = {
        x: s.x + s.rx * latOffset[i],
        y: s.y,
        z: s.z + s.rz * latOffset[i],
        heading: s.heading,
        targetSpeed: this.targetSpeeds[i],
        latOffset: latOffset[i]
      };
    }
    this.totalLengthM = Math.max(1, accDist);
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.racingLine[i];
      const b = this.racingLine[(i + 1) % SAMPLES];
      a.heading = Math.atan2(b.x - a.x, -(b.z - a.z));
    }

    // Pre-compute upcoming corner markers around the circuit (runs once on circuit load)
    this.turnMarkers = [];
    const CURV_THRESH = 0.0085;
    let inCorner = false;
    let cDir = 0;
    let cStart = 0;
    let cAngle = 0;
    let cPeak = 0;
    let cApex = 0;
    let cMinSpeed = 999;

    const flushCorner = (endIdx) => {
      const absAng = Math.abs(cAngle);
      if (absAng >= 0.34 || cMinSpeed <= 58) {
        let severity = 'FAST';
        if (absAng >= 1.9 || cMinSpeed <= 27) severity = 'HAIRPIN';
        else if (absAng >= 1.05 || cMinSpeed <= 40) severity = 'SHARP';
        else if (absAng >= 0.52 || cMinSpeed <= 56) severity = 'CORNER';
        this.turnMarkers.push({
          startIdx: cStart,
          apexIdx: cApex,
          endIdx,
          dir: cDir > 0 ? 'RIGHT' : 'LEFT',
          severity,
          minSpeed: cMinSpeed
        });
      }
      inCorner = false;
    };

    for (let i = 0; i < SAMPLES; i++) {
      const sc = signedCurv[i];
      const ac = Math.abs(sc);
      const dirNow = sc >= 0 ? 1 : -1;

      if (ac > CURV_THRESH) {
        if (!inCorner) {
          inCorner = true;
          cDir = dirNow;
          cStart = i;
          cAngle = sc * segLens[i];
          cPeak = ac;
          cApex = i;
          cMinSpeed = this.targetSpeeds[i];
        } else if (dirNow === cDir) {
          cAngle += sc * segLens[i];
          if (ac > cPeak) {
            cPeak = ac;
            cApex = i;
          }
          if (this.targetSpeeds[i] < cMinSpeed) cMinSpeed = this.targetSpeeds[i];
        } else {
          flushCorner((i - 1 + SAMPLES) % SAMPLES);
          inCorner = true;
          cDir = dirNow;
          cStart = i;
          cAngle = sc * segLens[i];
          cPeak = ac;
          cApex = i;
          cMinSpeed = this.targetSpeeds[i];
        }
      } else if (inCorner) {
        flushCorner((i - 1 + SAMPLES) % SAMPLES);
      }
    }
    if (inCorner) flushCorner(SAMPLES - 1);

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

  // Zero-allocation O(corners) upcoming turn lookup for driver pre-corner HUD alert!
  getUpcomingTurn(sampleIndex, speedMs) {
    const markers = this.turnMarkers;
    if (!markers || markers.length === 0 || sampleIndex < 0) return null;

    const myDist = this.cumDist[sampleIndex % SAMPLES];
    const total = this.totalLengthM;
    // Dynamic warning lookahead (~2.8–3.4s ahead, clamped 85m..245m) so driver is NEVER surprised!
    const warnDist = Math.max(85, Math.min(245, speedMs * 3.1));

    let bestCorner = null;
    let bestDist = Infinity;

    for (let i = 0; i < markers.length; i++) {
      const c = markers[i];
      let dStart = this.cumDist[c.startIdx] - myDist;
      if (dStart < -total * 0.5) dStart += total;
      else if (dStart > total * 0.5) dStart -= total;

      let dApex = this.cumDist[c.apexIdx] - myDist;
      if (dApex < -total * 0.5) dApex += total;
      else if (dApex > total * 0.5) dApex -= total;

      // Alert while approaching start of turn OR just entering before the apex
      if (dStart <= warnDist && dApex >= 6) {
        const effDist = Math.max(0, dStart);
        if (effDist < bestDist) {
          bestDist = effDist;
          bestCorner = c;
        }
      }
    }

    if (!bestCorner) return null;

    const res = this._upcomingTurnResult;
    res.dir = bestCorner.dir;
    res.severity = bestCorner.severity;
    res.distanceM = Math.round(bestDist / 5) * 5;
    res.brakeHint = speedMs > bestCorner.minSpeed + 8 && (bestCorner.severity === 'SHARP' || bestCorner.severity === 'HAIRPIN' || speedMs > bestCorner.minSpeed + 16);
    return res;
  }

  _buildF1BarrierWalls() {
    // Inner face uses authentic F1 trackside sponsor boards (CHRONO GP green, P-ZERO red, AIRWAYS burgundy, etc.)
    // Top & outer faces use crisp FIA concrete barriers (only 2 single draw calls for the entire circuit!).
    const spPos = [];
    const spUvs = [];
    const concPos = [];
    const fencePos = [];
    const fenceUvs = [];
    const wallThickness = 0.78;
    const fenceHeight = 3.6; // Tall 3.6m FIA debris catch-fencing above the 1.75m barrier (5.35m total!)

    const pushUvQuad = (arrP, arrU, p0, p1, p2, p3, u0, u1) => {
      const verts = [p0, p1, p2, p2, p1, p3];
      const uvs = [[u0, 0], [u0, 1], [u1, 0], [u1, 0], [u0, 1], [u1, 1]];
      for (let k = 0; k < 6; k++) {
        arrP.push(verts[k][0], verts[k][1], verts[k][2]);
        arrU.push(uvs[k][0], uvs[k][1]);
      }
    };

    const pushConcQuad = (p0, p1, p2, p3) => {
      const verts = [p0, p1, p2, p2, p1, p3];
      for (const p of verts) concPos.push(p[0], p[1], p[2]);
    };

    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      const u0 = i * 0.14;
      const u1 = (i + 1) * 0.14;
      const fu0 = i * 0.9;
      const fu1 = (i + 1) * 0.9;

      [-1, 1].forEach((side) => {
        const aOff = (side > 0 ? a.wallRight : a.wallLeft) * side;
        const bOff = (side > 0 ? b.wallRight : b.wallLeft) * side;
        const aOut = aOff + wallThickness * side;
        const bOut = bOff + wallThickness * side;
        const aFence = aOff + 0.36 * side;
        const bFence = bOff + 0.36 * side;

        const aInBot = [a.x + a.rx * aOff, a.y + 0.03, a.z + a.rz * aOff];
        const aInTop = [a.x + a.rx * aOff, a.y + WALL_HEIGHT, a.z + a.rz * aOff];
        const bInBot = [b.x + b.rx * bOff, b.y + 0.03, b.z + b.rz * bOff];
        const bInTop = [b.x + b.rx * bOff, b.y + WALL_HEIGHT, b.z + b.rz * bOff];

        const aOutBot = [a.x + a.rx * aOut, a.y + 0.03, a.z + a.rz * aOut];
        const aOutTop = [a.x + a.rx * aOut, a.y + WALL_HEIGHT, a.z + a.rz * aOut];
        const bOutBot = [b.x + b.rx * bOut, b.y + 0.03, b.z + b.rz * bOut];
        const bOutTop = [b.x + b.rx * bOut, b.y + WALL_HEIGHT, b.z + b.rz * bOut];

        const aFBot = [a.x + a.rx * aFence, a.y + WALL_HEIGHT, a.z + a.rz * aFence];
        const aFTop = [a.x + a.rx * aFence, a.y + WALL_HEIGHT + fenceHeight, a.z + a.rz * aFence];
        const bFBot = [b.x + b.rx * bFence, b.y + WALL_HEIGHT, b.z + b.rz * bFence];
        const bFTop = [b.x + b.rx * bFence, b.y + WALL_HEIGHT + fenceHeight, b.z + b.rz * bFence];

        if (side > 0) {
          pushUvQuad(spPos, spUvs, aInBot, aInTop, bInBot, bInTop, u0, u1);
          pushConcQuad(aInTop, aOutTop, bInTop, bOutTop);
          pushConcQuad(aOutTop, aOutBot, bOutTop, bOutBot);
          pushUvQuad(fencePos, fenceUvs, aFBot, aFTop, bFBot, bFTop, fu0, fu1);
        } else {
          pushUvQuad(spPos, spUvs, bInBot, bInTop, aInBot, aInTop, u0, u1);
          pushConcQuad(aOutTop, aInTop, bOutTop, bInTop);
          pushConcQuad(aOutBot, aOutTop, bOutBot, bOutTop);
          pushUvQuad(fencePos, fenceUvs, bFBot, bFTop, aFBot, aFTop, fu0, fu1);
        }
      });
    }

    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.Float32BufferAttribute(spPos, 3));
    spGeo.setAttribute('uv', new THREE.Float32BufferAttribute(spUvs, 2));
    spGeo.computeVertexNormals();
    this.rootGroup.add(new THREE.Mesh(spGeo, this.mats.wallSponsor));

    const concGeo = new THREE.BufferGeometry();
    concGeo.setAttribute('position', new THREE.Float32BufferAttribute(concPos, 3));
    concGeo.computeVertexNormals();
    this.rootGroup.add(new THREE.Mesh(concGeo, this.mats.wallConcrete));

    // Single-draw-call tall FIA translucent wire-mesh catch-fence ribbon!
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fencePos, 3));
    fGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fenceUvs, 2));
    this.rootGroup.add(new THREE.Mesh(fGeo, this.mats.catchFenceMesh));
  }

  _buildStartFinishGantry() {
    const start = this.samples[0];
    const gantry = new THREE.Group();
    gantry.position.set(start.x, start.y, start.z);
    gantry.rotation.y = -start.heading;

    const lineMesh = new THREE.Mesh(new THREE.PlaneGeometry(start.halfRoad * 2, 4.0), this.mats.checkered);
    lineMesh.rotation.x = -Math.PI / 2;
    lineMesh.position.y = 0.088;
    gantry.add(lineMesh);

    const leftSpan = start.wallLeft + 0.6;
    const rightSpan = start.wallRight + 0.6;
    const totalSpan = leftSpan + rightSpan;
    const midX = (rightSpan - leftSpan) * 0.5;

    [-leftSpan, rightSpan].forEach((px) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 10.6, 1.1), this.mats.gantryFrame);
      pillar.position.set(px, 5.3, 0);
      pillar.castShadow = true;
      gantry.add(pillar);
    });

    const beam = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 1.6, 2.2, 1.4), this.mats.gantryFrame);
    beam.position.set(midX, 9.8, 0);
    beam.castShadow = true;
    gantry.add(beam);

    // Overhead RACE! F1 banner on gantry
    const bannerGeo = new THREE.PlaneGeometry(Math.min(totalSpan - 2, 26), 1.4);
    const bannerFront = new THREE.Mesh(bannerGeo, this.mats.bridgeBanner);
    bannerFront.position.set(midX, 10.4, 0.72);
    gantry.add(bannerFront);

    for (let i = -2; i <= 2; i++) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.55, 0.2), this.mats.gantryRed);
      pod.position.set(midX + i * 2.1, 9.05, 0.73);
      gantry.add(pod);
    }

    this.rootGroup.add(gantry);

    // Paint 8 crisp white FIA Starting Grid Boxes right on the tarmac!
    const gridBarGeo = new THREE.PlaneGeometry(2.6, 0.24);
    const gridSideGeo = new THREE.PlaneGeometry(0.22, 1.5);
    gridBarGeo.rotateX(-Math.PI / 2);
    gridSideGeo.rotateX(-Math.PI / 2);
    for (let slot = 0; slot < 8; slot++) {
      const st = this.getStartTransform(slot);
      const box = new THREE.Group();
      box.position.set(st.x, st.y + 0.085, st.z);
      box.rotation.y = -st.heading;
      const front = new THREE.Mesh(gridBarGeo, this.mats.gridPaint);
      front.position.set(0, 0, -2.9);
      const leftS = new THREE.Mesh(gridSideGeo, this.mats.gridPaint);
      leftS.position.set(-1.25, 0, -2.2);
      const rightS = new THREE.Mesh(gridSideGeo, this.mats.gridPaint);
      rightS.position.set(1.25, 0, -2.2);
      box.add(front, leftS, rightS);
      this.rootGroup.add(box);
    }
  }

  _buildOverheadSponsorBridges() {
    // 3 realistic F1 overhead pedestrian/sponsor bridges spaced around the circuit (like Imola Photo 2!)
    const fracs = [0.26, 0.54, 0.79];
    for (const f of fracs) {
      const idx = Math.floor(SAMPLES * f);
      const s = this.samples[idx];
      if (s.y > 0.5) continue; // skip Suzuka elevated overpass

      const bridge = new THREE.Group();
      bridge.position.set(s.x, s.y, s.z);
      bridge.rotation.y = -s.heading;

      const leftSpan = s.wallLeft + 0.8;
      const rightSpan = s.wallRight + 0.8;
      const totalSpan = leftSpan + rightSpan;
      const midX = (rightSpan - leftSpan) * 0.5;

      [-leftSpan, rightSpan].forEach((px) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.6, 1.6), this.mats.gantryFrame);
        leg.position.set(px, 4.3, 0);
        bridge.add(leg);
      });

      const spanDeck = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 1.8, 2.0, 2.2), this.mats.gantryFrame);
      spanDeck.position.set(midX, 8.2, 0);
      bridge.add(spanDeck);

      const signGeo = new THREE.PlaneGeometry(Math.min(totalSpan - 1, 24), 1.6);
      const signF = new THREE.Mesh(signGeo, this.mats.bridgeBanner);
      signF.position.set(midX, 8.2, 1.12);
      const signB = new THREE.Mesh(signGeo, this.mats.bridgeBanner);
      signB.position.set(midX, 8.2, -1.12);
      signB.rotation.y = Math.PI;
      bridge.add(signF, signB);

      this.rootGroup.add(bridge);
    }
  }

  _buildBrakingMarkerBoards() {
    // Authentic FIA 150m / 100m / 50m braking boards placed automatically before major heavy-braking corners!
    const boardGeo = new THREE.BoxGeometry(1.7, 1.25, 0.14);
    const mats = [this.mats.brake150, this.mats.brake100, this.mats.brake50];
    const offsets = [14, 9, 5]; // samples before corner apex

    let lastZone = -40;
    for (let i = 20; i < SAMPLES - 12; i++) {
      const vNow = this.targetSpeeds[i];
      const vPrev = this.targetSpeeds[(i - 10 + SAMPLES) % SAMPLES];
      if (vPrev - vNow > 22 && vNow < 42 && i - lastZone > 36) {
        lastZone = i;
        // Determine outside side of upcoming turn
        const a = this.samples[i];
        const b = this.samples[(i + 4) % SAMPLES];
        let dH = b.heading - a.heading;
        while (dH > Math.PI) dH -= Math.PI * 2;
        while (dH < -Math.PI) dH += Math.PI * 2;
        const outside = dH >= 0 ? -1 : 1;

        offsets.forEach((off, bIdx) => {
          const s = this.samples[(i - off + SAMPLES) % SAMPLES];
          if (s.y > 0.5) return;
          const wallOff = (outside > 0 ? s.wallRight : s.wallLeft) - 0.5;
          const board = new THREE.Mesh(boardGeo, mats[bIdx]);
          board.position.set(
            s.x + s.rx * wallOff * outside,
            s.y + WALL_HEIGHT + 0.65,
            s.z + s.rz * wallOff * outside
          );
          board.rotation.y = -s.heading;
          this.rootGroup.add(board);
        });
      }
    }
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
      const tier1Inst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1.5, len - 1), this.mats.standCrowd, count);
      const tier2Inst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1.5, len - 1), this.mats.standCrowd, count);
      const tier3Inst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1.5, len - 1), this.mats.standCrowd, count);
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

      // Distant grandstands skip shadow-map pass so 120+ FPS stays locked on all GPUs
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

      this.rootGroup.add(bodyInst, roofInst, bayInst);

      // Authentic F1 Paddock & Hospitality Compound behind the Pit Building (motorhomes + team trucks like Photo 2!)
      const motorhomeInst = new THREE.InstancedMesh(new THREE.BoxGeometry(8.5, 4.4, 14), this.mats.paddockWhite, count);
      const truckRedInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 3.6, 11), this.mats.paddockTruckRed, count);
      const truckBlueInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 3.6, 11), this.mats.paddockTruckBlue, count);
      const padApronInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(34, 34), this.mats.paddockAsphalt, count);

      pitSpots.forEach((p, idx) => {
        parent.position.set(p.x, 0, p.z);
        parent.rotation.set(0, p.rotY, 0);
        parent.updateMatrix();

        child.position.set(16, 0.04, 0);
        child.rotation.set(-Math.PI / 2, 0, 0);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        padApronInst.setMatrixAt(idx, child.matrixWorld);

        child.rotation.set(0, 0, 0);
        child.position.set(15, 2.2, -7.5);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        motorhomeInst.setMatrixAt(idx, child.matrixWorld);

        child.position.set(22, 1.8, 6.5);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        truckRedInst.setMatrixAt(idx, child.matrixWorld);

        child.position.set(27, 1.8, -5.5);
        child.updateMatrix();
        parent.updateMatrixWorld(true);
        truckBlueInst.setMatrixAt(idx, child.matrixWorld);
      });

      this.rootGroup.add(padApronInst, motorhomeInst, truckRedInst, truckBlueInst);
    }
  }

  _buildF1CampusBuildings() {
    // Rich real-world F1 Grand Prix campus outside the track (inspired by COTA map!):
    // - Iconic 42m F1 Observation Tower landmark
    // - Modern 3-story Glass Hospitality Suites / Paddock Club / Media & Support Paddock buildings
    // - Fan Plaza & Festival Hospitality Tents (white & red peaked roofs)
    // - Big Trackside LED Jumbotron Screens facing key corners & grandstands
    // All batched into lightweight InstancedMesh draw calls for effortless 120+ FPS!
    const suiteSpots = [];
    const tentSpots = [];
    const jumboSpots = [];

    for (let i = 10; i < SAMPLES - 10; i += 9) {
      const s = this.samples[i];
      if (s.y > 0.5) continue;
      const hash = Math.abs(Math.sin(i * 19.317) * 43758.5453) % 1;

      for (const side of [-1, 1]) {
        const wallOff = side > 0 ? s.wallRight : s.wallLeft;
        const dist = wallOff + 22 + hash * 26;
        const bx = s.x + s.rx * dist * side;
        const bz = s.z + s.rz * dist * side;
        if (!this._isClearOfTrack(bx, bz, DEFAULT_WALL_OFFSET + 14)) continue;

        const rotY = -s.heading + (side > 0 ? 0 : Math.PI);
        if (i % 27 === 10 || (hash > 0.52 && suiteSpots.length < 34)) {
          suiteSpots.push({
            x: bx,
            z: bz,
            rotY,
            w: 14 + (i % 3) * 5,
            h: 8 + (i % 3) * 3.5,
            d: 22 + (i % 4) * 6
          });
        } else if (hash > 0.16 && tentSpots.length < 48) {
          tentSpots.push({ x: bx, z: bz, rotY, isRed: (i % 3 === 0), scale: 0.9 + hash * 0.55 });
        }
      }

      // Place Big LED Jumbotrons near key corners facing the track
      if (i % 36 === 18 && jumboSpots.length < 10) {
        const side = hash > 0.5 ? 1 : -1;
        const wallOff = side > 0 ? s.wallRight : s.wallLeft;
        const jx = s.x + s.rx * (wallOff + 9.5) * side;
        const jz = s.z + s.rz * (wallOff + 9.5) * side;
        if (this._isClearOfTrack(jx, jz, DEFAULT_WALL_OFFSET + 6)) {
          jumboSpots.push({ x: jx, z: jz, rotY: -s.heading + (side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5) });
        }
      }
    }

    const dummy = new THREE.Object3D();

    // 1) Iconic F1 Observation Tower (like COTA's 42m sweeping red/white tower near Paddock Plaza!)
    for (let i = 16; i < SAMPLES - 16; i += 8) {
      const s = this.samples[i];
      const tx = s.x + s.rx * (s.wallRight + 32);
      const tz = s.z + s.rz * (s.wallRight + 32);
      if (this._isClearOfTrack(tx, tz, DEFAULT_WALL_OFFSET + 22)) {
        const tower = new THREE.Group();
        tower.position.set(tx, 0, tz);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3.2, 38, 10), this.mats.paddockWhite);
        shaft.position.y = 19;
        const deck = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 5.2, 3.2, 12), this.mats.suiteRoof);
        deck.position.y = 37;
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 7.5, 1.1, 12), this.mats.towerRed);
        ring.position.y = 38.8;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(1.1, 10, 8), this.mats.towerRed);
        spire.position.y = 44;
        tower.add(shaft, deck, ring, spire);
        this.rootGroup.add(tower);
        break;
      }
    }

    // 2) Modern 3-Story F1 Hospitality Suites / Media Center / Support Paddock Buildings
    if (suiteSpots.length > 0) {
      const bodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.mats.suiteFacade, suiteSpots.length);
      const roofInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.06, 0.9, 1.04), this.mats.suiteRoof, suiteSpots.length);

      suiteSpots.forEach((b, idx) => {
        dummy.position.set(b.x, b.h * 0.5, b.z);
        dummy.rotation.set(0, b.rotY, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        bodyInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(b.x, b.h + 0.45, b.z);
        dummy.scale.set(b.w, 1, b.d);
        dummy.updateMatrix();
        roofInst.setMatrixAt(idx, dummy.matrix);
      });
      this.rootGroup.add(bodyInst, roofInst);
    }

    // 3) Fan Plaza & Hospitality Festival Tents (peaked white & red gazebos!)
    if (tentSpots.length > 0) {
      const baseInst = new THREE.InstancedMesh(new THREE.BoxGeometry(7.2, 3.0, 7.2), this.mats.tentWhite, tentSpots.length);
      const whiteRoofs = tentSpots.filter((t) => !t.isRed);
      const redRoofs = tentSpots.filter((t) => t.isRed);
      const roofGeo = new THREE.ConeGeometry(5.6, 2.8, 4);
      roofGeo.rotateY(Math.PI / 4);

      tentSpots.forEach((t, idx) => {
        dummy.position.set(t.x, 1.5 * t.scale, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        baseInst.setMatrixAt(idx, dummy.matrix);
      });
      this.rootGroup.add(baseInst);

      if (whiteRoofs.length > 0) {
        const wInst = new THREE.InstancedMesh(roofGeo, this.mats.tentWhite, whiteRoofs.length);
        whiteRoofs.forEach((t, idx) => {
          dummy.position.set(t.x, 4.35 * t.scale, t.z);
          dummy.rotation.set(0, t.rotY, 0);
          dummy.scale.setScalar(t.scale);
          dummy.updateMatrix();
          wInst.setMatrixAt(idx, dummy.matrix);
        });
        this.rootGroup.add(wInst);
      }

      if (redRoofs.length > 0) {
        const rInst = new THREE.InstancedMesh(roofGeo, this.mats.tentRed, redRoofs.length);
        redRoofs.forEach((t, idx) => {
          dummy.position.set(t.x, 4.35 * t.scale, t.z);
          dummy.rotation.set(0, t.rotY, 0);
          dummy.scale.setScalar(t.scale);
          dummy.updateMatrix();
          rInst.setMatrixAt(idx, dummy.matrix);
        });
        this.rootGroup.add(rInst);
      }
    }

    // 4) Big Trackside LED Jumbotron Screens
    if (jumboSpots.length > 0) {
      const frameInst = new THREE.InstancedMesh(new THREE.BoxGeometry(10.6, 5.8, 0.8), this.mats.gantryFrame, jumboSpots.length);
      const poleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.45, 7.5, 6), this.mats.fenceSteel, jumboSpots.length);
      const screenInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(9.8, 5.0), this.mats.jumbotronScreen, jumboSpots.length);

      jumboSpots.forEach((j, idx) => {
        dummy.position.set(j.x, 3.75, j.z);
        dummy.rotation.set(0, j.rotY, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(j.x, 8.6, j.z);
        dummy.updateMatrix();
        frameInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(j.x + Math.sin(j.rotY) * 0.44, 8.6, j.z + Math.cos(j.rotY) * 0.44);
        dummy.updateMatrix();
        screenInst.setMatrixAt(idx, dummy.matrix);
      });
      this.rootGroup.add(poleInst, frameInst, screenInst);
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

    // Tall FIA safety catch-fence steel posts (3.7m tall above barrier + angled inward top overhang arms!)
    const fencePosts = [];
    for (let i = 0; i < SAMPLES; i += 3) {
      const s = this.samples[i];
      fencePosts.push({ x: s.x - s.rx * (s.wallLeft + 0.36), y: s.y, z: s.z - s.rz * (s.wallLeft + 0.36), rotY: -s.heading, side: -1 });
      fencePosts.push({ x: s.x + s.rx * (s.wallRight + 0.36), y: s.y, z: s.z + s.rz * (s.wallRight + 0.36), rotY: -s.heading, side: 1 });
    }
    const postInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.08, 0.09, 3.7, 6),
      this.mats.fenceSteel,
      fencePosts.length
    );
    const armInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.1, 0.1, 0.1),
      this.mats.fenceSteel,
      fencePosts.length
    );
    fencePosts.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + WALL_HEIGHT + 1.85, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);

      // Angled inward debris-catch overhang arm at top of every FIA fence post
      dummy.position.set(p.x, p.y + WALL_HEIGHT + 3.85, p.z);
      dummy.rotation.set(0, p.rotY, p.side > 0 ? 0.45 : -0.45);
      dummy.updateMatrix();
      armInst.setMatrixAt(idx, dummy.matrix);
    });
    this.rootGroup.add(postInst, armInst);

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
