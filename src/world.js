// ============================================================
// VESPER BAY — world: procedural island city, sky, water,
// day/night cycle, weather, collision & road infrastructure
// ============================================================
import * as THREE from 'three';
import {
  WORLD_SIZE, WORLD_HALF, LINES, ROAD_HALF, SIDEWALK_W,
  clamp, lerp, rand, randInt, pick, districtAt,
} from './config.js';

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function canvasTex(cv, srgb = true) {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------- procedural facade textures (day map + night emissive windows) ----------
function facadeTextures({ base, winColors, cols, rows, litRatio = 0.45, lines = null, door = false }) {
  const [c1, x1] = makeCanvas(128, 256);
  const [c2, x2] = makeCanvas(128, 256);
  x1.fillStyle = base; x1.fillRect(0, 0, 128, 256);
  x2.fillStyle = '#000'; x2.fillRect(0, 0, 128, 256);
  const ww = 128 / cols, wh = 256 / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const px = i * ww + ww * 0.24, py = j * wh + wh * 0.24, pw = ww * 0.52, ph = wh * 0.52;
    const lit = Math.random() < litRatio;
    x1.fillStyle = pick(winColors);
    x1.fillRect(px, py, pw, ph);
    if (lit) { x2.fillStyle = `rgba(255,${randInt(165, 215)},110,1)`; x2.fillRect(px, py, pw, ph); }
  }
  if (lines) { x1.strokeStyle = lines; x1.lineWidth = 2; for (let j = 1; j < rows; j++) { x1.beginPath(); x1.moveTo(0, j * wh); x1.lineTo(128, j * wh); x1.stroke(); } }
  if (door) { x1.fillStyle = '#3a2c1c'; x1.fillRect(52, 226, 24, 30); }
  return { map: canvasTex(c1), emissive: canvasTex(c2) };
}

function softCircleCanvas(size = 128, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const [c, x] = makeCanvas(size, size);
  const g = x.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  return c;
}

function makeSign(text, bg = '#101820', fg = '#ffb300', w = 256, h = 64) {
  const [c, x] = makeCanvas(w, h);
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.strokeStyle = fg; x.lineWidth = 4; x.strokeRect(4, 4, w - 8, h - 8);
  x.fillStyle = fg; x.font = `bold ${Math.floor(h * 0.42)}px Arial`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  return canvasTex(c);
}

// ============================================================
export function createWorld(scene, renderer) {
  const world = {};
  world.nightFactor = 0;
  world.lightT = 0;
  world._lastSeg = -1;

  // ---------------- lights ----------------
  const hemi = new THREE.HemisphereLight(0xbdd8f0, 0x3a3f35, 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -110; sun.shadow.camera.right = 110;
  sun.shadow.camera.top = 110; sun.shadow.camera.bottom = -110;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 500;
  sun.shadow.bias = -0.0006;
  scene.add(sun); scene.add(sun.target);
  world.sun = sun; world.hemi = hemi;

  // ---------------- sky dome ----------------
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: new THREE.Color(0x2f6fd0) },
      horizonColor: { value: new THREE.Color(0xcfe8f5) },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color(0xfff2d8) },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 sunDir; uniform vec3 sunColor;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.5));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(s, 700.0) * 1.4 + pow(s, 20.0) * 0.30 + pow(s, 3.0) * 0.10);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 24, 16), skyMat);
  scene.add(sky);
  world.skyMat = skyMat;

  // stars
  {
    const n = 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rand(Math.PI * 2), e = Math.acos(rand(0.05, 1));
      const r = 1300;
      pos[i * 3] = Math.cos(a) * Math.sin(e) * r;
      pos[i * 3 + 1] = Math.cos(e) * r;
      pos[i * 3 + 2] = Math.sin(a) * Math.sin(e) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xcfe0ff, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const stars = new THREE.Points(g, m);
    scene.add(stars); world.starsMat = m;
  }

  // clouds
  const cloudTex = canvasTex(softCircleCanvas(256, 'rgba(255,255,255,0.85)', 'rgba(255,255,255,0)'));
  world.clouds = [];
  for (let i = 0; i < 22; i++) {
    const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.3, depthWrite: false });
    const s = new THREE.Sprite(m);
    s.position.set(rand(-850, 850), rand(130, 200), rand(-850, 850));
    const sc = rand(140, 300);
    s.scale.set(sc, sc * 0.42, 1);
    scene.add(s); world.clouds.push(s);
  }

  // ---------------- ground (single textured plane: roads, districts, runway…) ----------------
  const groundMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  world.groundMat = groundMat;

  function islandPath(g, S, scaleR = 1) {
    g.beginPath();
    for (let i = 0; i <= 80; i++) {
      const a = (i / 80) * Math.PI * 2;
      const r = 640 * scaleR * (1 + 0.05 * Math.sin(3 * a + 1.3) + 0.035 * Math.sin(7 * a + 0.5) + 0.02 * Math.sin(13 * a));
      const x = Math.cos(a) * r, z = 40 + Math.sin(a) * r;
      const px = (x + WORLD_HALF) * S, pz = (z + WORLD_HALF) * S;
      if (i === 0) g.moveTo(px, pz); else g.lineTo(px, pz);
    }
    g.closePath();
  }

  const PARK_BLOCKS = new Set(['-350,150', '250,350']);
  const PARKING_BLOCKS = new Set(['-250,250', '350,250', '-50,-250']);
  const GAS_BLOCKS = new Set(['450,350', '-350,-250', '50,-450']);
  const SPECIAL_BLOCKS = new Set(['-150,50', '250,150', '150,250', '350,-50', '-50,450', '250,50', '350,150', '50,150']);

  function buildGroundCanvas(size) {
    const [cv, g] = makeCanvas(size, size);
    const S = size / WORLD_SIZE;
    const X = x => (x + WORLD_HALF) * S, Z = z => (z + WORLD_HALF) * S, W = m => m * S;

    g.fillStyle = '#274b57'; g.fillRect(0, 0, size, size);           // sea floor
    islandPath(g, S); g.fillStyle = '#5d6b58'; g.fill();            // island base
    g.save(); islandPath(g, S); g.clip();
    g.fillStyle = '#c2b280'; g.fillRect(0, Z(330), size, size - Z(330)); // beach sand (south)

    // district tints per block
    const tint = { downtown: '#7d8288', commercial: '#7a7e82', residential: '#5f7a52', suburb: '#64805a', industrial: '#6e7276', mixed: '#6a7264', airport: '#5a7a48', port: '#7a7d80', beach: '#c2b280', mountains: '#6a6a62' };
    for (let ix = 0; ix < LINES.length - 1; ix++) for (let iz = 0; iz < LINES.length - 1; iz++) {
      const cx = (LINES[ix] + LINES[ix + 1]) / 2, cz = (LINES[iz] + LINES[iz + 1]) / 2;
      const key = `${cx},${cz}`;
      const d = PARK_BLOCKS.has(key) ? 'park' : PARKING_BLOCKS.has(key) ? 'parking' : GAS_BLOCKS.has(key) ? 'gas' : districtAt(cx, cz);
      g.fillStyle = d === 'park' ? '#4e7a3a' : d === 'parking' ? '#565a5e' : d === 'gas' ? '#8a8d90' : (tint[d] || tint.mixed);
      g.globalAlpha = 0.85;
      g.fillRect(X(cx - 50), Z(cz - 50), W(100), W(100));
      g.globalAlpha = 1;
    }

    // parking stall lines
    for (const key of PARKING_BLOCKS) {
      const [cx, cz] = key.split(',').map(Number);
      g.strokeStyle = 'rgba(240,240,240,0.7)'; g.lineWidth = Math.max(1, W(0.3));
      for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(X(cx + i * 6), Z(cz - 14)); g.lineTo(X(cx + i * 6), Z(cz - 4)); g.stroke(); }
    }
    // plaza paving + fountain
    g.fillStyle = '#a8a49a'; g.fillRect(X(14), Z(114), W(72), W(72));
    g.fillStyle = '#3f8fb5'; g.beginPath(); g.arc(X(50), Z(150), W(7), 0, 7); g.fill();
    g.fillStyle = '#cfd4d8'; g.beginPath(); g.arc(X(50), Z(150), W(9), 0, 7); g.stroke();

    // airport runway + apron + taxiway
    g.fillStyle = '#2c2f33'; g.fillRect(X(300), Z(-473), W(260), W(26));
    g.fillStyle = '#e8e8e8';
    for (let x = 312; x < 552; x += 16) g.fillRect(X(x), Z(-461), W(7), W(2));
    for (let i = 0; i < 6; i++) g.fillRect(X(304), Z(-470 + i * 4), W(10), W(2));
    g.fillStyle = '#7a7d80'; g.fillRect(X(380), Z(-432), W(150), W(34));   // apron
    g.fillStyle = '#3a3e42'; g.fillRect(X(424), Z(-447), W(12), W(15));    // taxiway

    // port yard
    g.fillStyle = '#6d7074'; g.fillRect(X(-640), Z(-120), W(140), W(340));

    // ---- roads: sidewalks, asphalt, markings ----
    const sw = ROAD_HALF + SIDEWALK_W;
    g.fillStyle = '#9aa0a3';
    for (const L of LINES) {
      g.fillRect(X(L - sw), 0, W(sw * 2), size);
      g.fillRect(0, Z(L - sw), size, W(sw * 2));
    }
    g.fillStyle = '#33373b';
    for (const L of LINES) {
      g.fillRect(X(L - ROAD_HALF), 0, W(ROAD_HALF * 2), size);
      g.fillRect(0, Z(L - ROAD_HALF), size, W(ROAD_HALF * 2));
    }
    // centre dashes
    g.fillStyle = '#d8d8d8';
    for (const L of LINES) {
      for (let p = -495; p < 495; p += 12) {
        g.fillRect(X(L - 0.15), Z(p), W(0.3), W(5));
        g.fillRect(X(p), Z(L - 0.15), W(5), W(0.3));
      }
    }
    // crosswalks
    g.fillStyle = 'rgba(235,235,235,0.85)';
    for (const lx of LINES) for (const lz of LINES) {
      for (let i = -2; i <= 2; i++) {
        g.fillRect(X(lx + i * 2.4 - 0.5), Z(lz - ROAD_HALF - 1.6), W(1), W(1.4));
        g.fillRect(X(lx + i * 2.4 - 0.5), Z(lz + ROAD_HALF + 0.2), W(1), W(1.4));
        g.fillRect(X(lx - ROAD_HALF - 1.6), Z(lz + i * 2.4 - 0.5), W(1.4), W(1));
        g.fillRect(X(lx + ROAD_HALF + 0.2), Z(lz + i * 2.4 - 0.5), W(1.4), W(1));
      }
    }
    g.restore();
    return cv;
  }

  let groundTex = null;
  world.setGroundTextureSize = px => {
    const cv = buildGroundCanvas(px);
    const t = canvasTex(cv);
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    if (groundTex) groundTex.dispose();
    groundTex = t;
    groundMat.map = t;
    groundMat.needsUpdate = true;
  };
  world.setGroundTextureSize(2048);

  // ---------------- water ----------------
  const [wc, wx] = makeCanvas(256, 256);
  wx.fillStyle = '#808080'; wx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    wx.fillStyle = `rgba(${randInt(90, 170)},${randInt(90, 170)},${randInt(90, 170)},0.5)`;
    wx.beginPath(); wx.arc(rand(256), rand(256), rand(2, 9), 0, 7); wx.fill();
  }
  const waterTex = canvasTex(wc);
  waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
  waterTex.repeat.set(70, 70);
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(2600, 2600),
    new THREE.MeshPhongMaterial({ color: 0x1b6a8a, map: waterTex, transparent: true, opacity: 0.88, shininess: 180, specular: 0xbfe3ff })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -1.4;
  scene.add(water);
  world.waterTex = waterTex;

  // ---------------- collision (spatial hash of building AABBs) ----------------
  const CELL = 50;
  const hash = new Map();
  const colliders = [];
  function addCollider(minX, maxX, minZ, maxZ) {
    const box = { minX, maxX, minZ, maxZ };
    colliders.push(box);
    const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
    const z0 = Math.floor(minZ / CELL), z1 = Math.floor(maxZ / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = cx + ',' + cz;
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push(box);
    }
  }
  function boxesNear(x, z) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    const out = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const arr = hash.get((cx + i) + ',' + (cz + j));
      if (arr) out.push(...arr);
    }
    return out;
  }
  world.pointInBuilding = (x, z) => {
    for (const b of boxesNear(x, z)) if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
    return false;
  };
  world.collideCircle = (pos, r) => {
    let hit = false;
    for (const b of boxesNear(pos.x, pos.z)) {
      const nx = clamp(pos.x, b.minX, b.maxX), nz = clamp(pos.z, b.minZ, b.maxZ);
      let dx = pos.x - nx, dz = pos.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        hit = true;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          pos.x = nx + (dx / d) * r; pos.z = nz + (dz / d) * r;
        } else {
          // centre inside box: push out along smallest penetration axis
          const pl = pos.x - b.minX, pr = b.maxX - pos.x, pt = pos.z - b.minZ, pb = b.maxZ - pos.z;
          const m = Math.min(pl, pr, pt, pb);
          if (m === pl) pos.x = b.minX - r; else if (m === pr) pos.x = b.maxX + r;
          else if (m === pt) pos.z = b.minZ - r; else pos.z = b.maxZ + r;
        }
      }
    }
    return hit;
  };
  world.cameraClear = (from, dir, maxDist) => {
    const step = 1.5;
    for (let d = step; d < maxDist; d += step) {
      if (world.pointInBuilding(from.x + dir.x * d, from.z + dir.z * d)) return d - step * 0.5;
    }
    return maxDist;
  };
  world.clampToWorld = (pos, r) => {
    const rx = 655, rz = 625, cz = 40;
    const dx = pos.x, dz = pos.z - cz;
    const d = (dx / rx) * (dx / rx) + (dz / rz) * (dz / rz);
    if (d > 1) {
      const s = 1 / Math.sqrt(d);
      pos.x = dx * s; pos.z = cz + dz * s;
      return true;
    }
    return false;
  };

  // ---------------- buildings (instanced, per-district) ----------------
  const glass = facadeTextures({ base: '#5d7d96', winColors: ['#bfe3f2', '#9fd0e8', '#d8f0fa', '#7fb2cc'], cols: 6, rows: 14, litRatio: 0.5 });
  const brick = facadeTextures({ base: '#8a5a44', winColors: ['#d8c9a8', '#c9b48a', '#e8dcc0'], cols: 5, rows: 8, litRatio: 0.4, lines: 'rgba(60,35,25,0.5)' });
  const house = facadeTextures({ base: '#cbb89a', winColors: ['#8fb2cc', '#a8c8dc'], cols: 2, rows: 2, litRatio: 0.35, door: true });
  const ware = facadeTextures({ base: '#7a7f84', winColors: ['#a8c0cc'], cols: 8, rows: 2, litRatio: 0.2, lines: 'rgba(40,44,48,0.6)' });
  const buildingMats = [];
  function buildingMaterial(fac) {
    const m = new THREE.MeshStandardMaterial({ map: fac.map, emissiveMap: fac.emissive, emissive: new THREE.Color(0xffc37a), emissiveIntensity: 0, roughness: 0.85, metalness: 0.05 });
    buildingMats.push(m);
    return m;
  }
  const cats = { tower: [], mid: [], house: [], ware: [], roof: [] };
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  function addBuilding(cat, x, z, w, h, d, rotY = 0, tint = 1) {
    cats[cat].push({ x, z, w, h, d, rotY, tint });
    const hw = Math.abs(Math.cos(rotY)) * w / 2 + Math.abs(Math.sin(rotY)) * d / 2;
    const hd = Math.abs(Math.sin(rotY)) * w / 2 + Math.abs(Math.cos(rotY)) * d / 2;
    addCollider(x - hw, x + hw, z - hd, z + hd);
  }

  for (let ix = 0; ix < LINES.length - 1; ix++) for (let iz = 0; iz < LINES.length - 1; iz++) {
    const cx = (LINES[ix] + LINES[ix + 1]) / 2, cz = (LINES[iz] + LINES[iz + 1]) / 2;
    const key = `${cx},${cz}`;
    if (PARK_BLOCKS.has(key) || PARKING_BLOCKS.has(key) || GAS_BLOCKS.has(key) || SPECIAL_BLOCKS.has(key)) continue;
    const d = districtAt(cx, cz);
    if (d === 'beach' || d === 'mountains' || d === 'airport' || d === 'port') continue;
    const inset = 12, half = 50 - inset;
    if (d === 'downtown') {
      const n = Math.random() < 0.4 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const ox = n === 2 ? (i === 0 ? -17 : 17) : 0, oz = n === 2 ? rand(-8, 8) : 0;
        addBuilding('tower', cx + ox, cz + oz, rand(34, 50), rand(55, 150), rand(34, 50), rand(-0.06, 0.06), rand(0.85, 1.1));
      }
    } else if (d === 'commercial') {
      const n = randInt(2, 4);
      for (let i = 0; i < n; i++) addBuilding('mid', cx + rand(-half + 12, half - 12), cz + rand(-half + 12, half - 12), rand(16, 28), rand(14, 38), rand(16, 28), 0, rand(0.85, 1.1));
    } else if (d === 'residential' || d === 'suburb') {
      const spots = [[-19, -19], [19, -19], [-19, 19], [19, 19], [0, -20], [0, 20]];
      const n = randInt(4, 6);
      for (let i = 0; i < n; i++) {
        const [ox, oz] = spots[i];
        const w = rand(10, 14), dep = rand(10, 13), h = rand(6, 8.5);
        addBuilding('house', cx + ox + rand(-2, 2), cz + oz + rand(-2, 2), w, h, dep, 0, rand(0.85, 1.1));
        cats.roof.push({ x: cx + ox, z: cz + oz, w: w + 1.6, h: 1.4, d: dep + 1.6, tint: pick([0x9a4a3a, 0x6a6f75, 0x7a5a3a, 0x4a5a6a]) });
      }
    } else if (d === 'industrial') {
      const n = randInt(1, 2);
      for (let i = 0; i < n; i++) addBuilding('ware', cx + (n === 2 ? (i === 0 ? -16 : 16) : 0), cz + rand(-10, 10), rand(30, 44), rand(10, 15), rand(20, 28), 0, rand(0.9, 1.05));
    } else {
      const n = randInt(2, 3);
      for (let i = 0; i < n; i++) addBuilding('mid', cx + rand(-half + 12, half - 12), cz + rand(-half + 12, half - 12), rand(16, 26), rand(10, 24), rand(16, 26), 0, rand(0.85, 1.1));
    }
  }

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  function makeInstanced(list, mat, { roof = false } = {}) {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(boxGeo, mat, list.length);
    list.forEach((b, i) => {
      dummy.position.set(b.x, roof ? b.h + 0.6 : b.h / 2, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.rotation.set(0, b.rotY || 0, 0);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      tmpColor.setScalar(1).multiplyScalar(b.tint ?? 1);
      if (roof) tmpColor.setHex(b.tint);
      im.setColorAt(i, tmpColor);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = true; im.receiveShadow = true;
    scene.add(im);
    return im;
  }
  makeInstanced(cats.tower, buildingMaterial(glass));
  makeInstanced(cats.mid, buildingMaterial(brick));
  makeInstanced(cats.house, buildingMaterial(house));
  makeInstanced(cats.ware, buildingMaterial(ware));
  makeInstanced(cats.roof, new THREE.MeshStandardMaterial({ roughness: 0.9 }), { roof: true });
  world.buildingMats = buildingMats;

  // ---------------- special buildings & signs ----------------
  const signMat = t => new THREE.MeshBasicMaterial({ map: t });
  function specialBuilding(x, z, w, h, d, color, signText, signColor = '#ffb300', rotY = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
    m.position.set(x, h / 2, z); m.rotation.y = rotY; m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.8, 26), 4.5), signMat(makeSign(signText, '#101820', signColor)));
    s.position.set(x, h + 2.5, z + d / 2 + 0.3); s.rotation.y = rotY;
    scene.add(s);
    const hw = Math.abs(Math.cos(rotY)) * w / 2 + Math.abs(Math.sin(rotY)) * d / 2;
    const hd = Math.abs(Math.sin(rotY)) * w / 2 + Math.abs(Math.cos(rotY)) * d / 2;
    addCollider(x - hw, x + hw, z - hd, z + hd);
    return m;
  }
  specialBuilding(-150, 50, 36, 14, 24, 0xd8dde2, 'VPD HEADQUARTERS', '#35c4ff');
  specialBuilding(250, 150, 40, 18, 26, 0xf0f2f4, 'HOSPITAL', '#ff5252');
  specialBuilding(150, 250, 30, 8, 20, 0x9fd0e8, 'VESPER MOTORS', '#ffb300');
  specialBuilding(350, -50, 24, 7, 16, 0x8a4a3a, 'TUNER GARAGE', '#ff8c42');
  specialBuilding(-50, 440, 16, 5, 10, 0xe8dcc0, "ROSA'S DINER", '#ff6b9d');
  specialBuilding(250, 50, 20, 10, 16, 0x5a4a7a, 'THREADS & CO', '#c39bd3');
  specialBuilding(350, 150, 20, 8, 16, 0x3a7a5a, '24H MART', '#7ee787');
  // hospital cross
  {
    const cm = new THREE.MeshBasicMaterial({ color: 0xff2222 });
    const a = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 0.4), cm); a.position.set(250, 21, 163.4); scene.add(a);
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 0.4), cm); b.position.set(250, 21, 163.4); scene.add(b);
  }
  // fountain
  {
    const f = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.5, 1.2, 20), new THREE.MeshStandardMaterial({ color: 0xcfd4d8, roughness: 0.6 }));
    f.position.set(50, 0.6, 150); f.castShadow = true; scene.add(f);
    addCollider(43, 57, 143, 157);
  }
  // gas stations
  world.gasStations = [];
  for (const key of GAS_BLOCKS) {
    const [cx, cz] = key.split(',').map(Number);
    const b = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 8), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.7 }));
    b.position.set(cx - 14, 2, cz - 14); b.castShadow = true; scene.add(b);
    addCollider(cx - 20, cx - 8, cz - 18, cz - 10);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(16, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0xd43a2a, roughness: 0.5 }));
    canopy.position.set(cx + 8, 5.2, cz + 6); canopy.castShadow = true; scene.add(canopy);
    for (const [ox, oz] of [[-6, -4], [6, -4], [-6, 4], [6, 4]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5, 0.4), new THREE.MeshStandardMaterial({ color: 0x888888 }));
      p.position.set(cx + 8 + ox, 2.5, cz + 6 + oz); scene.add(p);
    }
    for (const ox of [-3, 3]) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.4, 0.6), new THREE.MeshStandardMaterial({ color: 0xd43a2a, roughness: 0.4 }));
      pump.position.set(cx + 8 + ox, 0.7, cz + 6); scene.add(pump);
    }
    const s = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), signMat(makeSign('FUEL 24H', '#101820', '#ff5252')));
    s.position.set(cx + 8, 6.4, cz + 12.3); scene.add(s);
    world.gasStations.push({ x: cx + 8, z: cz + 6, r: 13 });
  }
  // airport hangars
  for (const [hx, hz] of [[400, -415], [480, -415]]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(34, 10, 20), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.8 }));
    h.position.set(hx, 5, hz); h.castShadow = true; scene.add(h);
    addCollider(hx - 17, hx + 17, hz - 10, hz + 10);
  }
  // parked planes
  for (const [px, pz, rot] of [[410, -425, 0.3], [470, -425, -0.2], [445, -408, 1.2]]) {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xe8ecf0, roughness: 0.4, metalness: 0.3 });
    const fus = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 13, 10), white);
    fus.rotation.z = Math.PI / 2; g.add(fus);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 11), white); wing.position.y = 0.4; g.add(wing);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.2), white); tail.position.set(-5.8, 1, 0); g.add(tail);
    g.position.set(px, 1.4, pz); g.rotation.y = rot;
    g.traverse(o => { o.castShadow = true; });
    scene.add(g);
  }
  // port cranes
  for (const cz of [-40, 60, 160]) {
    const g = new THREE.Group();
    const ym = new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.7 });
    const leg = new THREE.Mesh(new THREE.BoxGeometry(3, 26, 3), ym); leg.position.y = 13; g.add(leg);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(26, 1.6, 1.6), ym); boom.position.set(10, 26, 0); g.add(boom);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 3), ym); cab.position.y = 24; g.add(cab);
    g.position.set(-525, 0, cz);
    g.traverse(o => { o.castShadow = true; });
    scene.add(g);
    addCollider(-527, -523, cz - 2, cz + 2);
  }
  // containers (instanced)
  {
    const palette = [0xb03a2a, 0x2e6da4, 0x27ae60, 0xd4a017, 0x7d3c98, 0x616a6b, 0x935116];
    const spots = [];
    for (let gx = -625; gx <= -520; gx += 13) for (let gz = -100; gz <= 200; gz += 8) {
      if (Math.random() < 0.55) spots.push({ x: gx + rand(-1, 1), z: gz, y: Math.random() < 0.3 ? 2.6 : 0, c: pick(palette) });
    }
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 2.6, 2.4), new THREE.MeshStandardMaterial({ roughness: 0.75 }), spots.length);
    spots.forEach((s, i) => {
      dummy.position.set(s.x, 1.3 + s.y, s.z); dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(s.c); im.setColorAt(i, tmpColor);
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = true; im.receiveShadow = true;
    scene.add(im);
  }

  // ---------------- streetlights + light pools ----------------
  const lampSpots = [];
  for (const L of LINES) {
    let side = 1;
    for (let p = -475; p <= 475; p += 47) {
      lampSpots.push({ x: L + side * (ROAD_HALF + 1.2), z: p, dir: -side });
      lampSpots.push({ x: p, z: L + side * (ROAD_HALF + 1.2), dir: -side, horiz: true });
      side *= -1;
    }
  }
  {
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 7, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.6, metalness: 0.6 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampSpots.length);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x555555, emissive: new THREE.Color(0xffd9a0), emissiveIntensity: 0 });
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.16, 0.28), headMat, lampSpots.length);
    lampSpots.forEach((s, i) => {
      dummy.position.set(s.x, 3.5, s.z); dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); poles.setMatrixAt(i, dummy.matrix);
      const hx = s.horiz ? s.x : s.x + s.dir * 0.9, hz = s.horiz ? s.z + s.dir * 0.9 : s.z;
      dummy.position.set(hx, 7, hz); dummy.rotation.set(0, s.horiz ? Math.PI / 2 : 0, 0);
      dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true;
    scene.add(poles); scene.add(heads);
    world.lampHeadMat = headMat;
    // light pools on the ground
    const poolMat = new THREE.MeshBasicMaterial({ map: canvasTex(softCircleCanvas(128)), color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(8, 8), poolMat, lampSpots.length);
    lampSpots.forEach((s, i) => {
      const hx = s.horiz ? s.x : s.x + s.dir * 0.9, hz = s.horiz ? s.z + s.dir * 0.9 : s.z;
      dummy.position.set(hx, 0.03, hz); dummy.scale.set(1, 1, 1); dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix(); pools.setMatrixAt(i, dummy.matrix);
    });
    pools.instanceMatrix.needsUpdate = true;
    scene.add(pools);
    world.poolMat = poolMat;
  }

  // ---------------- traffic lights ----------------
  const nodeCount = LINES.length * LINES.length;
  {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.6 });
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 5.4, 6), poleMat, nodeCount);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.5 });
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 1.15, 0.4), headMat, nodeCount);
    const lampGeo = new THREE.CircleGeometry(0.13, 10);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, nodeCount * 6);
    world._tlLamps = lamps;
    let li = 0;
    for (let ix = 0; ix < LINES.length; ix++) for (let iz = 0; iz < LINES.length; iz++) {
      const x = LINES[ix], z = LINES[iz];
      const px = x + ROAD_HALF + 1.4, pz = z - ROAD_HALF - 1.4;
      const ni = ix * LINES.length + iz;
      dummy.position.set(px, 2.7, pz); dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); poles.setMatrixAt(ni, dummy.matrix);
      dummy.position.set(px, 5.5, pz); dummy.updateMatrix(); heads.setMatrixAt(ni, dummy.matrix);
      // NS face (normal -z) + EW face (normal -x), 3 lamps each
      for (let f = 0; f < 2; f++) for (let l = 0; l < 3; l++) {
        const off = 0.3 - l * 0.3;
        if (f === 0) dummy.position.set(px, 5.5 + off, pz - 0.21), dummy.rotation.set(0, Math.PI, 0);
        else dummy.position.set(px - 0.21, 5.5 + off, pz), dummy.rotation.set(0, -Math.PI / 2, 0);
        dummy.updateMatrix(); lamps.setMatrixAt(li++, dummy.matrix);
      }
    }
    poles.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true; lamps.instanceMatrix.needsUpdate = true;
    scene.add(poles); scene.add(heads); scene.add(lamps);
  }
  const TL_COLORS = { R: [new THREE.Color(0xff2222), new THREE.Color(0x3a1010)], Y: [new THREE.Color(0xffcc00), new THREE.Color(0x3a2f10)], G: [new THREE.Color(0x22ff44), new THREE.Color(0x103a18)] };
  function tlState() {
    const t = world.lightT % 28;
    if (t < 11) return ['G', 'R'];
    if (t < 13) return ['Y', 'R'];
    if (t < 14) return ['R', 'R'];
    if (t < 25) return ['R', 'G'];
    if (t < 27) return ['R', 'Y'];
    return ['R', 'R'];
  }
  world.getLight = axis => {
    const [ns, ew] = tlState();
    const s = axis === 'NS' ? ns : ew;
    return s === 'G' ? 'green' : s === 'Y' ? 'yellow' : 'red';
  };
  function updateTrafficLightLamps() {
    const [ns, ew] = tlState();
    const lamps = world._tlLamps;
    for (let ni = 0; ni < nodeCount; ni++) {
      for (let f = 0; f < 2; f++) {
        const st = f === 0 ? ns : ew;
        for (let l = 0; l < 3; l++) {
          const lampState = ['R', 'Y', 'G'][l];
          const on = lampState === st;
          lamps.setColorAt(ni * 6 + f * 3 + l, TL_COLORS[lampState][on ? 0 : 1]);
        }
      }
    }
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }
  updateTrafficLightLamps();

  // ---------------- trees ----------------
  const treeSpots = [];
  for (const key of PARK_BLOCKS) {
    const [cx, cz] = key.split(',').map(Number);
    for (let i = 0; i < 16; i++) treeSpots.push({ x: cx + rand(-42, 42), z: cz + rand(-42, 42), s: rand(0.8, 1.4), palm: false });
  }
  for (let ix = 0; ix < LINES.length - 1; ix++) for (let iz = 0; iz < LINES.length - 1; iz++) {
    const cx = (LINES[ix] + LINES[ix + 1]) / 2, cz = (LINES[iz] + LINES[iz + 1]) / 2;
    const d = districtAt(cx, cz);
    if (d === 'residential' || d === 'suburb') for (let i = 0; i < 3; i++) treeSpots.push({ x: cx + rand(-40, 40), z: cz + rand(-40, 40), s: rand(0.7, 1.1), palm: false });
  }
  for (let x = -420; x <= 420; x += 28) treeSpots.push({ x: x + rand(-6, 6), z: rand(465, 540), s: rand(0.9, 1.3), palm: true });
  for (let i = 0; i < 60; i++) {
    const L = pick(LINES), p = rand(-480, 480);
    treeSpots.push(Math.random() < 0.5 ? { x: L + 10.5, z: p, s: rand(0.6, 0.9), palm: false } : { x: p, z: L + 10.5, s: rand(0.6, 0.9), palm: false });
  }
  {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.22, 2.4, 6), trunkMat, treeSpots.length);
    const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 0), leafMat, treeSpots.length);
    const greens = [0x3f7a34, 0x4e8a3a, 0x356b2e, 0x5a9a42, 0x2e5a28];
    treeSpots.forEach((t, i) => {
      const th = t.palm ? 5.2 * t.s : 2.4 * t.s;
      dummy.position.set(t.x, th / 2, t.z); dummy.scale.set(t.s, th / 2.4, t.s); dummy.rotation.set(0, rand(Math.PI * 2), 0);
      dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
      const ls = t.palm ? 0.75 * t.s : 1.15 * t.s;
      dummy.position.set(t.x, th + ls * 0.7, t.z); dummy.scale.set(ls, ls * (t.palm ? 0.55 : 1.15), ls);
      dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(t.palm ? 0x3f8a3a : pick(greens)); leaves.setColorAt(i, tmpColor);
    });
    trunks.instanceMatrix.needsUpdate = true; leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    trunks.castShadow = true; leaves.castShadow = true;
    scene.add(trunks); scene.add(leaves);
  }

  // ---------------- mountains (north ridge) ----------------
  {
    const geo = new THREE.PlaneGeometry(1500, 240, 70, 10);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const h = Math.max(0, Math.sin(x * 0.008 + 1) * 0.5 + Math.sin(x * 0.02) * 0.3 + Math.sin(y * 0.05) * 0.2) * 95;
      pos.setZ(i, h);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x5a6a52, roughness: 1, flatShading: true }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0, -640);
    scene.add(m);
  }

  // ---------------- rain ----------------
  const RAIN_MAX = 1800;
  const rainPos = new Float32Array(RAIN_MAX * 3);
  for (let i = 0; i < RAIN_MAX; i++) { rainPos[i * 3] = rand(-38, 38); rainPos[i * 3 + 1] = rand(0, 45); rainPos[i * 3 + 2] = rand(-38, 38); }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const [rc, rx] = makeCanvas(8, 32);
  rx.fillStyle = 'rgba(200,220,240,0.9)'; rx.fillRect(3, 0, 2, 32);
  const rainMat = new THREE.PointsMaterial({ size: 0.55, map: canvasTex(rc), transparent: true, opacity: 0.55, depthWrite: false, color: 0xaebfd0 });
  const rain = new THREE.Points(rainGeo, rainMat);
  rain.visible = false; rain.frustumCulled = false;
  scene.add(rain);
  world.rain = rain; world.rainGeo = rainGeo; world.rainMat = rainMat;

  // ---------------- named locations ----------------
  const v = (x, z) => new THREE.Vector3(x, 0, z);
  world.locations = {
    plaza: v(50, 185), police: v(-150, 92), hospital: v(250, 192), dealership: v(150, 292),
    garage: v(350, -8), diner: v(-50, 478), port: v(-492, 50), portPickup: v(-575, 120),
    airport: v(430, -392), clothing: v(250, 92), mart: v(350, 192),
  };
  world.parkingSpots = [];
  for (const key of PARKING_BLOCKS) {
    const [cx, cz] = key.split(',').map(Number);
    for (let i = -3; i <= 3; i++) world.parkingSpots.push({ x: cx + i * 6, z: cz - 9, heading: Math.PI });
  }

  // ---------------- quality ----------------
  world.setQuality = q => {
    if (q.shadow === 0) { sun.castShadow = false; }
    else {
      sun.castShadow = true;
      if (sun.shadow.mapSize.x !== q.shadow) {
        sun.shadow.mapSize.set(q.shadow, q.shadow);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    }
    world.setGroundTextureSize(q.groundTex);
    rainGeo.setDrawRange(0, q.rain);
  };

  // ---------------- per-frame update ----------------
  const cDay = { top: new THREE.Color(0x2f6fd0), hor: new THREE.Color(0xcfe8f5), sun: new THREE.Color(0xfff2d8), sunI: 2.6, hemiI: 0.85 };
  const cDusk = { top: new THREE.Color(0x35406e), hor: new THREE.Color(0xff9a56), sun: new THREE.Color(0xff8c3a), sunI: 1.1, hemiI: 0.45 };
  const cNight = { top: new THREE.Color(0x050914), hor: new THREE.Color(0x0c1424), sun: new THREE.Color(0x8fb2ff), sunI: 0.16, hemiI: 0.16 };
  const gray = new THREE.Color(0x707880);
  const tmpC = new THREE.Color(), tmpC2 = new THREE.Color();
  const WEATHER = {
    Clear: { fog: 0.00085, sunMul: 1.0, gray: 0.0, cloud: 0.22, grip: 1.0 },
    Cloudy: { fog: 0.0014, sunMul: 0.55, gray: 0.45, cloud: 0.6, grip: 0.95 },
    Rain: { fog: 0.0026, sunMul: 0.4, gray: 0.7, cloud: 0.85, grip: 0.8 },
    Storm: { fog: 0.0038, sunMul: 0.3, gray: 0.85, cloud: 0.95, grip: 0.7 },
    Fog: { fog: 0.0075, sunMul: 0.7, gray: 0.6, cloud: 0.5, grip: 0.9 },
  };
  world.WEATHER = WEATHER;
  world.weatherGrip = 1;

  world.update = (dt, tod, weatherName, playerPos) => {
    const w = WEATHER[weatherName] || WEATHER.Clear;
    world.weatherGrip = w.grip;
    world.lightT += dt;
    const seg = Math.floor(world.lightT % 28 / 1);
    if (seg !== world._lastSeg) { world._lastSeg = seg; updateTrafficLightLamps(); }

    // sun path
    const dayT = (tod - 6) / 12;
    const sunH = Math.sin(dayT * Math.PI);              // >0 during day
    const dayF = clamp((sunH - 0.02) / 0.2, 0, 1);
    const duskF = clamp(1 - Math.abs(sunH - 0.06) / 0.14, 0, 1) * (sunH > -0.06 ? 1 : 0);
    const nightF = clamp(1 - dayF - duskF * 0.4, 0, 1);
    world.nightFactor = nightF;

    const az = lerp(0, Math.PI, clamp(dayT, 0, 1));
    const el = Math.max(sunH, 0.02) * 1.05;
    const sunDir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), 0.35 * Math.cos(el)).normalize();
    const moonAz = lerp(0, Math.PI, clamp(((tod + 24 - 18) % 24) / 12, 0, 1));
    const moonEl = Math.max(-sunH, 0.02) * 1.0;
    const moonDir = new THREE.Vector3(Math.cos(moonAz) * Math.cos(moonEl), Math.sin(moonEl), -0.3).normalize();
    const useMoon = nightF > 0.55;
    const dir = useMoon ? moonDir : sunDir;

    // colour blending: day -> dusk -> night
    tmpC.copy(cDay.top).lerp(cDusk.top, duskF).lerp(cNight.top, nightF);
    tmpC.lerp(gray, w.gray * (1 - nightF * 0.5));
    skyMat.uniforms.topColor.value.copy(tmpC);
    tmpC2.copy(cDay.hor).lerp(cDusk.hor, duskF).lerp(cNight.hor, nightF);
    tmpC2.lerp(gray, w.gray * 0.8);
    skyMat.uniforms.horizonColor.value.copy(tmpC2);
    skyMat.uniforms.sunDir.value.copy(dir);
    tmpC.copy(cDay.sun).lerp(cDusk.sun, duskF).lerp(cNight.sun, nightF);
    skyMat.uniforms.sunColor.value.copy(tmpC);

    scene.fog.color.copy(tmpC2);
    scene.fog.density = w.fog * (1 + nightF * 0.25);

    const sunI = lerp(cDay.sunI, cDusk.sunI, duskF);
    sun.intensity = lerp(sunI, cNight.sunI, nightF) * w.sunMul * (useMoon ? 1 : 1);
    sun.color.copy(tmpC);
    hemi.intensity = lerp(lerp(cDay.hemiI, cDusk.hemiI, duskF), cNight.hemiI, nightF) * (1 - w.gray * 0.3);
    hemi.color.copy(skyMat.uniforms.topColor.value).lerp(new THREE.Color(0xffffff), 0.4);
    hemi.groundColor.setHex(0x3a3f35).lerp(new THREE.Color(0x0a0d12), nightF);

    sun.position.copy(playerPos).addScaledVector(dir, 220);
    sun.target.position.copy(playerPos);

    // night lights
    world.poolMat.opacity = nightF * 0.38;
    world.lampHeadMat.emissiveIntensity = nightF * 2.2;
    for (const m of buildingMats) m.emissiveIntensity = nightF * 1.35;
    world.starsMat.opacity = nightF * 0.9;

    // clouds drift + tint
    for (const c of world.clouds) {
      c.position.x += dt * 2.2;
      if (c.position.x > 900) c.position.x = -900;
      c.material.opacity = w.cloud * (0.55 + 0.45 * dayF);
      c.material.color.setHex(0xffffff).lerp(new THREE.Color(0x2a3242), nightF).lerp(gray, w.gray * 0.5);
    }

    // water scroll + wet roads
    waterTex.offset.x += dt * 0.008;
    waterTex.offset.y += dt * 0.005;
    groundMat.roughness = (weatherName === 'Rain' || weatherName === 'Storm') ? 0.55 : 0.95;

    // rain particles
    const raining = weatherName === 'Rain' || weatherName === 'Storm';
    rain.visible = raining;
    if (raining) {
      rain.position.set(playerPos.x, 0, playerPos.z);
      const p = rainGeo.attributes.position;
      const fall = (weatherName === 'Storm' ? 34 : 26) * dt;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - fall;
        if (y < 0) y = 45;
        p.setY(i, y);
      }
      p.needsUpdate = true;
      rainMat.opacity = weatherName === 'Storm' ? 0.75 : 0.55;
    }
  };

  return world;
}
