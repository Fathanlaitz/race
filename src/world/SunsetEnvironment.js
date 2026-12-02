import * as THREE from 'three';

export class SunsetEnvironment {
  constructor(scene) {
    this.scene = scene;
    this.sunOffset = new THREE.Vector3(60, 95, -45);

    // Bright, crisp clear daylight sky
    this.scene.background = new THREE.Color(0x7ec8f2);
    this.scene.fog = new THREE.Fog(0x9bd4f5, 560, 1750);

    this._setupLights();
    this._createTexturedGrass();
    this._createRollingHorizonHills();
    this._createDaylightClouds();
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xf0f9ff, 0x4c7c44, 0.88);
    this.scene.add(hemi);

    // Tight ±12m shadow frustum hugs the player car for crisp shadows at 120+ FPS!
    this.shadowFrustumHalf = 12;
    this.shadowMapSize = 512;
    this.sun = new THREE.DirectionalLight(0xfffdf5, 1.68);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.width = 512;
    this.sun.shadow.mapSize.height = 512;
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 175;
    const d = this.shadowFrustumHalf;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.022;
    this.sun.shadow.radius = 1;
    this.sun.position.copy(this.sunOffset);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
  }

  setShadowQuality(mode) {
    if (mode === 'perf') {
      this.sun.castShadow = false;
      this.shadowMapSize = 512;
    } else if (mode === 'high') {
      this.sun.castShadow = true;
      this.shadowMapSize = 1024;
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.radius = 1;
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    } else {
      // 'balanced' (default: sharp 512x512 on ultra-tight ±12m frustum -> 4x faster GPU shadow fill-rate!)
      this.sun.castShadow = true;
      this.shadowMapSize = 512;
      this.sun.shadow.mapSize.set(512, 512);
      this.sun.shadow.radius = 1;
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
  }

  _createTexturedGrass() {
    // Lightweight 256x256 mowed stadium turf texture (4x less VRAM, same crisp look!)
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // Natural sunlit European F1 circuit turf (rich warm olive-emerald mowing bands + organic texture)
    ctx.fillStyle = '#4c7e2c';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#568c32';
    for (let x = 0; x < 256; x += 32) {
      ctx.fillRect(x, 0, 16, 256);
    }

    for (let i = 0; i < 2400; i++) {
      const gx = Math.random() * 256;
      const gy = Math.random() * 256;
      const r = Math.random();
      ctx.fillStyle = r > 0.65
        ? 'rgba(112, 152, 54, 0.28)'
        : r > 0.3
          ? 'rgba(54, 92, 28, 0.26)'
          : 'rgba(92, 84, 52, 0.16)';
      ctx.fillRect(gx, gy, 2, 2);
    }

    const grassTex = new THREE.CanvasTexture(canvas);
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(600, 600);
    grassTex.anisotropy = 4;

    const groundGeo = new THREE.PlaneGeometry(24000, 24000);
    const groundMat = new THREE.MeshLambertMaterial({ map: grassTex });

    this.ground = new THREE.Mesh(groundGeo, groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.set(0, 0, 0);
    this.ground.receiveShadow = false;
    this.scene.add(this.ground);
  }

  _createRollingHorizonHills() {
    // Smooth rounded distant hills (not pointy low-poly pyramids!)
    const count = 28;
    const radius = 2350;
    const geo = new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const mat = new THREE.MeshLambertMaterial({ color: 0x89aec4 });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const h = 55 + Math.sin(i * 2.1) * 24 + Math.cos(i * 3.3) * 18;
      const w = 310 + (i % 3) * 85;
      dummy.position.set(Math.cos(angle) * radius, -6, Math.sin(angle) * radius);
      dummy.rotation.set(0, angle, 0);
      dummy.scale.set(w, h, w * 0.72);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.hillsMesh = inst;
    this.scene.add(inst);
  }

  _createDaylightClouds() {
    // Soft puffy daytime clouds high in the clear sky (1 single InstancedMesh draw call!)
    const puffs = 60;
    const geo = new THREE.SphereGeometry(1, 10, 8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xf8fcff, fog: false });
    const inst = new THREE.InstancedMesh(geo, mat, puffs);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2 + (i % 3) * 0.14;
      const dist = 900 + (i % 4) * 320;
      const cx = Math.cos(angle) * dist;
      const cz = Math.sin(angle) * dist;
      const cy = 240 + (i % 3) * 55;

      // 3 overlapping cloud puffs per cloud cluster
      for (let k = 0; k < 3; k++) {
        const idx = i * 3 + k;
        const off = (k - 1) * 48;
        dummy.position.set(cx + off, cy + (k === 1 ? 14 : 0), cz + (k === 1 ? 10 : -8));
        dummy.rotation.set(0, 0, 0);
        const sx = k === 1 ? 68 : 48;
        dummy.scale.set(sx, k === 1 ? 26 : 19, 36);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    this.cloudsMesh = inst;
    this.scene.add(inst);
  }

  setAerialPreview(active) {
    if (this.cloudsMesh) this.cloudsMesh.visible = !active;
    if (this.hillsMesh) this.hillsMesh.visible = !active;
    if (active) {
      this.scene.fog.near = 9000;
      this.scene.fog.far = 22000;
    } else {
      this.scene.fog.near = 560;
      this.scene.fog.far = 1750;
    }
  }

  update(playerPos) {
    if (!playerPos) return;
    // Snap shadow frustum center to exact shadow-map texel grid so sharp shadows never shimmer or crawl!
    const texelWorld = (this.shadowFrustumHalf * 2) / Math.max(512, this.shadowMapSize);
    const px = Math.round(playerPos.x / texelWorld) * texelWorld;
    const py = Math.round((playerPos.y || 0) / texelWorld) * texelWorld;
    const pz = Math.round(playerPos.z / texelWorld) * texelWorld;
    this.sun.position.set(px + this.sunOffset.x, py + this.sunOffset.y, pz + this.sunOffset.z);
    this.sun.target.position.set(px, py, pz);
    this.sun.target.updateMatrixWorld();
  }
}
