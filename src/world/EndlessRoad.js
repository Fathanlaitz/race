import * as THREE from 'three';

const SEGMENT_LENGTH = 7;
const ROAD_WIDTH = 17;
const CURB_WIDTH = 0.85;
const SEGMENTS_AHEAD = 95;
const SEGMENTS_BEHIND = 30;

export class EndlessRoad {
  constructor(scene) {
    this.scene = scene;
    this.nodes = [];
    this.segments = [];
    this.totalDist = 0;
    this.nextNodeIndex = 0;

    // Starting heading: driving toward -Z (into the sunset)
    this.cursor = {
      x: 0,
      z: 20,
      heading: 0 // 0 means forward along -Z
    };

    this._createMaterialsAndGeometries();

    // Generate initial stretch of road
    for (let i = 0; i < SEGMENTS_AHEAD + SEGMENTS_BEHIND; i++) {
      this._appendSegment();
    }
  }

  _createMaterialsAndGeometries() {
    // Procedural asphalt + lane markings texture
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // Dark warm twilight asphalt
    ctx.fillStyle = '#24202b';
    ctx.fillRect(0, 0, 512, 512);

    // Asphalt grain
    for (let i = 0; i < 6500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const shade = 26 + Math.floor(Math.random() * 24);
      ctx.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade + 8})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Subtle tire wear tracks
    ctx.fillStyle = 'rgba(15, 12, 20, 0.28)';
    ctx.fillRect(105, 0, 52, 512);
    ctx.fillRect(355, 0, 52, 512);

    // Crisp white shoulder lines
    ctx.fillStyle = 'rgba(255, 240, 225, 0.85)';
    ctx.fillRect(18, 0, 10, 512);
    ctx.fillRect(484, 0, 10, 512);

    // Dashed sunset-amber center line
    ctx.fillStyle = '#ffb347';
    ctx.fillRect(250, 40, 12, 220);

    const roadTex = new THREE.CanvasTexture(canvas);
    roadTex.wrapS = THREE.ClampToEdgeWrapping;
    roadTex.wrapT = THREE.RepeatWrapping;
    roadTex.anisotropy = 8;

    this.roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.82,
      metalness: 0.08
    });

    this.curbMatA = new THREE.MeshStandardMaterial({ color: 0xe85d4a, roughness: 0.7 });
    this.curbMatB = new THREE.MeshStandardMaterial({ color: 0xffe8d6, roughness: 0.7 });

    // Shared prop geometries & materials for high performance
    this.trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b242c, roughness: 0.9 });
    this.leafMat = new THREE.MeshStandardMaterial({ color: 0x263338, roughness: 0.85 });
    this.pineMat = new THREE.MeshStandardMaterial({ color: 0x2a243b, roughness: 0.88 });
    this.rockMat = new THREE.MeshStandardMaterial({ color: 0x5c3743, roughness: 0.95 });
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0x2d2438, metalness: 0.6, roughness: 0.4 });
    this.lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffc978 });
    this.signPostMat = new THREE.MeshStandardMaterial({ color: 0x44394f, metalness: 0.5 });
    this.signFaceMat = new THREE.MeshBasicMaterial({ color: 0xffa63b });

    this.palmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 7.5, 6);
    this.palmFrondGeo = new THREE.ConeGeometry(1.15, 3.8, 4);
    this.pineConeGeo = new THREE.ConeGeometry(2.1, 6.2, 6);
    this.pineTrunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 2.2, 5);
    this.rockGeo = new THREE.DodecahedronGeometry(2.4, 0);
    this.poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 8.5, 6);
    this.armGeo = new THREE.BoxGeometry(2.4, 0.14, 0.14);
    this.bulbGeo = new THREE.BoxGeometry(0.75, 0.22, 0.38);
    this.chevronGeo = new THREE.BoxGeometry(1.3, 1.3, 0.15);
  }

  _getCurvatureAt(dist) {
    // Keep the very first 70 units mostly straight for a clean launch
    if (dist < 70) return 0;
    const fade = Math.min(1, (dist - 70) / 80);

    // Layered smooth waves: sweeping bends + occasional tighter drift curves
    const wave1 = Math.sin(dist * 0.0042) * 0.011;
    const wave2 = Math.sin(dist * 0.0115 + 1.4) * 0.014;
    const wave3 = Math.cos(dist * 0.0021) * 0.007;
    const driftPeak = Math.pow(Math.sin(dist * 0.0068), 3) * 0.022;

    return (wave1 + wave2 + wave3 + driftPeak) * fade;
  }

  _appendSegment() {
    const idx = this.nextNodeIndex++;
    const prev = this.nodes.length > 0 ? this.nodes[this.nodes.length - 1] : null;

    if (!prev) {
      const startNode = {
        index: idx,
        x: this.cursor.x,
        z: this.cursor.z,
        heading: this.cursor.heading,
        dist: 0,
        curvature: 0
      };
      this.nodes.push(startNode);
      return;
    }

    const dist = prev.dist + SEGMENT_LENGTH;
    const curvature = this._getCurvatureAt(dist);
    const heading = prev.heading + curvature * SEGMENT_LENGTH;

    // Forward direction: heading 0 => (0, -1)
    const midHeading = (prev.heading + heading) * 0.5;
    const nx = prev.x + Math.sin(midHeading) * SEGMENT_LENGTH;
    const nz = prev.z - Math.cos(midHeading) * SEGMENT_LENGTH;

    const node = {
      index: idx,
      x: nx,
      z: nz,
      heading,
      dist,
      curvature
    };
    this.nodes.push(node);

    const segGroup = this._buildSegmentMesh(prev, node, idx);
    this.scene.add(segGroup);
    this.segments.push({ nodeIndex: idx, group: segGroup, nodeA: prev, nodeB: node });
  }

  _buildSegmentMesh(a, b, idx) {
    const group = new THREE.Group();
    const halfW = ROAD_WIDTH * 0.5;
    const curbOuter = halfW + CURB_WIDTH;

    // Right vectors perpendicular to heading
    const rAx = Math.cos(a.heading);
    const rAz = Math.sin(a.heading);
    const rBx = Math.cos(b.heading);
    const rBz = Math.sin(b.heading);

    // Asphalt quad (2 triangles)
    const roadVerts = new Float32Array([
      a.x - rAx * halfW, 0.06, a.z - rAz * halfW,
      a.x + rAx * halfW, 0.06, a.z + rAz * halfW,
      b.x - rBx * halfW, 0.06, b.z - rBz * halfW,
      b.x + rBx * halfW, 0.06, b.z + rBz * halfW
    ]);
    const roadUvs = new Float32Array([
      0, 0,
      1, 0,
      0, 1,
      1, 1
    ]);
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(roadVerts, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUvs, 2));
    roadGeo.setIndex([0, 1, 2, 2, 1, 3]);
    roadGeo.computeVertexNormals();

    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // Left & Right rumble curbs
    const curbMat = idx % 2 === 0 ? this.curbMatA : this.curbMatB;
    const addCurb = (side) => {
      const inner = halfW * side;
      const outer = curbOuter * side;
      const verts = new Float32Array([
        a.x + rAx * inner, 0.09, a.z + rAz * inner,
        a.x + rAx * outer, 0.09, a.z + rAz * outer,
        b.x + rBx * inner, 0.09, b.z + rBz * inner,
        b.x + rBx * outer, 0.09, b.z + rBz * outer
      ]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      geo.setIndex(side > 0 ? [0, 1, 2, 2, 1, 3] : [1, 0, 3, 3, 0, 2]);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, curbMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    };
    addCurb(-1);
    addCurb(1);

    // Scenic roadside props (placed safely outside the drift shoulder)
    this._populateProps(group, b, rBx, rBz, idx);

    return group;
  }

  _populateProps(group, node, rx, rz, idx) {
    // Streetlamps every 7 segments, alternating sides
    if (idx % 7 === 0) {
      const side = (idx / 7) % 2 === 0 ? 1 : -1;
      const offset = ROAD_WIDTH * 0.5 + 3.2;
      const lamp = new THREE.Group();
      const pole = new THREE.Mesh(this.poleGeo, this.poleMat);
      pole.position.y = 4.25;
      pole.castShadow = true;
      lamp.add(pole);

      const arm = new THREE.Mesh(this.armGeo, this.poleMat);
      arm.position.set(-side * 1.1, 8.3, 0);
      lamp.add(arm);

      const bulb = new THREE.Mesh(this.bulbGeo, this.lampGlowMat);
      bulb.position.set(-side * 2.0, 8.15, 0);
      lamp.add(bulb);

      lamp.position.set(node.x + rx * offset * side, 0, node.z + rz * offset * side);
      lamp.rotation.y = -node.heading;
      group.add(lamp);
    }

    // Palm trees & pines along both sides (pseudo-random deterministic by idx)
    const hash = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
    if (idx % 3 === 0) {
      const side = hash > 0.5 ? 1 : -1;
      const distOut = ROAD_WIDTH * 0.5 + 8 + (hash * 22);
      const px = node.x + rx * distOut * side;
      const pz = node.z + rz * distOut * side;

      if (idx % 6 === 0) {
        group.add(this._makePalmTree(px, pz, hash));
      } else {
        group.add(this._makePineTree(px, pz, 0.85 + hash * 0.65));
      }
    }

    // Occasional desert rock formations further out
    if (idx % 5 === 2) {
      const side = idx % 2 === 0 ? -1 : 1;
      const distOut = ROAD_WIDTH * 0.5 + 14 + (hash * 28);
      const rock = new THREE.Mesh(this.rockGeo, this.rockMat);
      const s = 0.8 + hash * 1.8;
      rock.scale.set(s * 1.3, s * 0.75, s);
      rock.position.set(node.x + rx * distOut * side, s * 0.6, node.z + rz * distOut * side);
      rock.rotation.set(hash * 2, hash * 4, 0);
      rock.castShadow = true;
      group.add(rock);
    }

    // Curve warning chevron posts on sharper drift corners
    if (Math.abs(node.curvature) > 0.017 && idx % 3 === 0) {
      const outerSide = node.curvature > 0 ? -1 : 1;
      const distOut = ROAD_WIDTH * 0.5 + 2.4;
      const signGroup = new THREE.Group();
      const post = new THREE.Mesh(this.pineTrunkGeo, this.signPostMat);
      post.position.y = 1.1;
      signGroup.add(post);

      const board = new THREE.Mesh(this.chevronGeo, this.signFaceMat);
      board.position.y = 2.4;
      signGroup.add(board);

      signGroup.position.set(node.x + rx * distOut * outerSide, 0, node.z + rz * distOut * outerSide);
      signGroup.rotation.y = -node.heading;
      group.add(signGroup);
    }
  }

  _makePalmTree(x, z, seed) {
    const palm = new THREE.Group();
    const trunk = new THREE.Mesh(this.palmTrunkGeo, this.trunkMat);
    trunk.position.y = 3.7;
    trunk.rotation.z = (seed - 0.5) * 0.25;
    trunk.castShadow = true;
    palm.add(trunk);

    for (let i = 0; i < 6; i++) {
      const frond = new THREE.Mesh(this.palmFrondGeo, this.leafMat);
      const a = (i / 6) * Math.PI * 2;
      frond.position.set(Math.cos(a) * 1.3, 7.2, Math.sin(a) * 1.3);
      frond.rotation.order = 'YXZ';
      frond.rotation.y = -a + Math.PI * 0.5;
      frond.rotation.x = 1.15;
      palm.add(frond);
    }

    palm.position.set(x, 0, z);
    const scale = 0.85 + seed * 0.45;
    palm.scale.setScalar(scale);
    return palm;
  }

  _makePineTree(x, z, scale) {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(this.pineTrunkGeo, this.trunkMat);
    trunk.position.y = 1.1;
    tree.add(trunk);

    const cone1 = new THREE.Mesh(this.pineConeGeo, this.pineMat);
    cone1.position.y = 4.2;
    cone1.castShadow = true;
    tree.add(cone1);

    const cone2 = new THREE.Mesh(this.pineConeGeo, this.pineMat);
    cone2.scale.setScalar(0.75);
    cone2.position.y = 6.8;
    tree.add(cone2);

    tree.position.set(x, 0, z);
    tree.scale.setScalar(scale);
    return tree;
  }

  getNearestRoadInfo(x, z) {
    let bestDistSq = Infinity;
    let bestIdx = 0;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const dx = x - n.x;
      const dz = z - n.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    const node = this.nodes[bestIdx];
    const dist = Math.sqrt(bestDistSq);
    const onRoad = dist <= ROAD_WIDTH * 0.5 + CURB_WIDTH + 0.6;

    return {
      node,
      arrayIndex: bestIdx,
      distanceFromCenter: dist,
      onRoad
    };
  }

  update(playerPos) {
    const info = this.getNearestRoadInfo(playerPos.x, playerPos.z);

    // Ensure enough segments ahead of player
    const remainingAhead = this.nodes.length - 1 - info.arrayIndex;
    const toAdd = Math.max(0, SEGMENTS_AHEAD - remainingAhead);
    for (let i = 0; i < toAdd; i++) {
      this._appendSegment();
    }

    // Trim far-behind segments to keep memory & draw calls constant
    while (this.nodes.length > SEGMENTS_AHEAD + SEGMENTS_BEHIND + 15 && info.arrayIndex > SEGMENTS_BEHIND) {
      const removedNode = this.nodes.shift();
      info.arrayIndex--;

      if (this.segments.length > 0 && this.segments[0].nodeA.index === removedNode.index) {
        const seg = this.segments.shift();
        this.scene.remove(seg.group);
        // Dispose unique per-segment road/curb BufferGeometries
        seg.group.traverse((obj) => {
          if (
            obj.isMesh &&
            obj.geometry !== this.palmTrunkGeo &&
            obj.geometry !== this.palmFrondGeo &&
            obj.geometry !== this.pineConeGeo &&
            obj.geometry !== this.pineTrunkGeo &&
            obj.geometry !== this.rockGeo &&
            obj.geometry !== this.poleGeo &&
            obj.geometry !== this.armGeo &&
            obj.geometry !== this.bulbGeo &&
            obj.geometry !== this.chevronGeo
          ) {
            obj.geometry.dispose();
          }
        });
      }
    }

    return info;
  }
}
