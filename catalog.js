import * as THREE from './three.module.min.js';

/**
 * Palette defaults for warm minimal neoclassical furniture & decor.
 */
const PALETTE = {
  ivory: '#EDE7DC',
  linen: '#F3EFE6',
  oatmeal: '#E4DCD0',
  travertine: '#EFE9DF',
  smokedOak: '#4A3A2F',
  oakDark: '#3D2F26',
  taupe: '#9C8E7E',
  brass: '#C8A86B',
  sage: '#5B6E57',
  olive: '#4C5E48',
  soil: '#2D251F',
  espresso: '#3B2416',
  wick: '#231F1D',
  flame: '#FFAD42',
  bulb: '#FFE4B5',
};

/**
 * Resolve an optional CSS hex string into a THREE.Color, falling back cleanly.
 */
function resolveColor(color, fallbackHex) {
  if (typeof color === 'string') {
    const trimmed = color.trim();
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
      const hex = trimmed.length === 9 ? trimmed.slice(0, 7) : trimmed;
      return new THREE.Color(hex);
    }
  }
  return new THREE.Color(fallbackHex);
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Standard material factory helpers.
 */
function matMatte(color, roughness = 0.82, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.02,
    ...extra,
  });
}

function matOak(color, roughness = 0.58) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.04,
  });
}

function matStone(color, roughness = 0.52) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.03,
  });
}

function matBrass() {
  return new THREE.MeshStandardMaterial({
    color: PALETTE.brass,
    roughness: 0.28,
    metalness: 0.86,
  });
}

function matEmissive(color, intensity = 0.9) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.35,
    metalness: 0.0,
  });
}

/**
 * Merge multiple BufferGeometries sharing the same material into one drawcall.
 */
function mergeGeometries(geometries) {
  let totalVerts = 0;
  let totalIndices = 0;
  const prepared = [];

  for (const g of geometries) {
    const pos = g.getAttribute('position');
    if (!pos || pos.count === 0) continue;
    let norm = g.getAttribute('normal');
    if (!norm) {
      g.computeVertexNormals();
      norm = g.getAttribute('normal');
    }
    const uv = g.getAttribute('uv');
    const idx = g.getIndex();
    const count = pos.count;
    totalVerts += count;
    totalIndices += idx ? idx.count : count;
    prepared.push({ pos, norm, uv, idx, count });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices =
    totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const p of prepared) {
    const { pos, norm, uv, idx, count } = p;
    for (let i = 0; i < count; i++) {
      const vi = (vOffset + i) * 3;
      positions[vi] = pos.getX(i);
      positions[vi + 1] = pos.getY(i);
      positions[vi + 2] = pos.getZ(i);
      normals[vi] = norm.getX(i);
      normals[vi + 1] = norm.getY(i);
      normals[vi + 2] = norm.getZ(i);
      if (uv) {
        const ui = (vOffset + i) * 2;
        uvs[ui] = uv.getX(i);
        uvs[ui + 1] = uv.getY(i);
      }
    }
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[iOffset + i] = idx.getX(i) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }
    vOffset += count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Collects parts per material and per collider group, grounds everything at y=0,
 * builds minimal merged Meshes, and computes plain {c, s} collider boxes.
 */
class AssetAssembler {
  constructor(name) {
    this.name = name;
    this.buckets = new Map();
    this.parts = new Map();
    this.allGeoms = new Set();
    this.noCastMaterials = new Set();
  }

  add(matKey, geom, partKey = 'main') {
    if (!this.buckets.has(matKey)) this.buckets.set(matKey, []);
    this.buckets.get(matKey).push(geom);

    if (partKey) {
      if (!this.parts.has(partKey)) this.parts.set(partKey, []);
      this.parts.get(partKey).push(geom);
    }
    this.allGeoms.add(geom);
    return geom;
  }

  disableShadowCast(matKey) {
    this.noCastMaterials.add(matKey);
  }

  finalize(materials) {
    let minY = Infinity;
    for (const g of this.allGeoms) {
      g.computeBoundingBox();
      if (g.boundingBox && g.boundingBox.min.y < minY) {
        minY = g.boundingBox.min.y;
      }
    }

    if (Number.isFinite(minY) && Math.abs(minY) > 1e-7) {
      const shiftY = -minY;
      for (const g of this.allGeoms) {
        g.translate(0, shiftY, 0);
        g.computeBoundingBox();
      }
    }

    const group = new THREE.Group();
    group.name = this.name;

    for (const [matKey, geoms] of this.buckets.entries()) {
      const merged = mergeGeometries(geoms);
      const mesh = new THREE.Mesh(merged, materials[matKey]);
      mesh.name = `${this.name}_${matKey}`;
      mesh.castShadow = !this.noCastMaterials.has(matKey);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    const boxes = [];
    for (const geoms of this.parts.values()) {
      const box = new THREE.Box3();
      for (const g of geoms) {
        if (!g.boundingBox) g.computeBoundingBox();
        box.union(g.boundingBox);
      }
      if (!box.isEmpty()) {
        boxes.push({
          c: [
            round4((box.min.x + box.max.x) * 0.5),
            round4((box.min.y + box.max.y) * 0.5),
            round4((box.min.z + box.max.z) * 0.5),
          ],
          s: [
            round4(box.max.x - box.min.x),
            round4(box.max.y - box.min.y),
            round4(box.max.z - box.min.z),
          ],
        });
      }
    }
    group.userData.boxes = boxes;
    return group;
  }
}

/**
 * Create a 2D rounded rectangle THREE.Shape centered at (0, 0).
 */
function roundedRectShape(width, depth, radius) {
  const w = width * 0.5;
  const d = depth * 0.5;
  const r = Math.min(radius, w * 0.99, d * 0.99);
  const s = new THREE.Shape();
  s.moveTo(-w + r, -d);
  s.lineTo(w - r, -d);
  s.absarc(w - r, -d + r, r, -Math.PI * 0.5, 0, false);
  s.lineTo(w, d - r);
  s.absarc(w - r, d - r, r, 0, Math.PI * 0.5, false);
  s.lineTo(-w + r, d);
  s.absarc(-w + r, d - r, r, Math.PI * 0.5, Math.PI, false);
  s.lineTo(-w, -d + r);
  s.absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/**
 * Create a horizontal slab extruded along +Y from a 2D Shape (which lies in XZ).
 */
function extrudeSlab(shape, height, bevel = 0, bevelSegs = 2, curveSegs = 20) {
  const innerH = Math.max(0.001, height - bevel * 2);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerH,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: bevelSegs,
    curveSegments: curveSegs,
  });
  geom.rotateX(-Math.PI * 0.5);
  return geom;
}

/**
 * Create a fluted cylindrical column geometry oriented along +Y.
 */
function flutedColumnGeom(radius, height, flutes = 16, fluteDepth = 0.006) {
  const shape = new THREE.Shape();
  const steps = flutes * 4;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const scallop = Math.cos(a * flutes) * 0.5 + 0.5;
    const r = radius - fluteDepth * scallop;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geom.rotateX(-Math.PI * 0.5);
  return geom;
}

/**
 * Create a lathe geometry from [r, y] pairs (ordered bottom to top).
 */
function latheFromPairs(pairs, segments = 32) {
  const pts = pairs.map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, segments);
}

/**
 * Create a curved botanical leaf BufferGeometry extending along +Z.
 */
function createLeafGeometry(length = 0.14, width = 0.055, camber = 0.018, droop = 0.025) {
  const segU = 7;
  const segV = 4;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU;
    const halfW = width * 0.5 * Math.sin(Math.pow(u, 0.72) * Math.PI);
    const yBase = Math.sin(u * Math.PI) * camber - u * u * droop;
    const z = u * length;
    for (let iv = 0; iv <= segV; iv++) {
      const v = (iv / segV) * 2 - 1;
      const x = v * halfW;
      const y = yBase + Math.abs(v) * width * 0.11;
      positions.push(x, y, z);
      uvs.push(iv / segV, u);
    }
  }

  const row = segV + 1;
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = iu * row + iv;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Create a plump softly pinched square cushion centered in XZ.
 */
function createCushionGeometry(width, height, depth) {
  const geom = new THREE.BoxGeometry(width, height, depth, 14, 4, 14);
  const pos = geom.getAttribute('position');
  const hw = width * 0.5;
  const hh = height * 0.5;
  const hd = depth * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = x / hw;
    const ny = y / hh;
    const nz = z / hd;

    const puff =
      Math.cos(nx * Math.PI * 0.45) * Math.cos(nz * Math.PI * 0.45);
    const cornerFlare = 1 + 0.045 * (nx * nx * nz * nz);
    const yScale = 0.14 + 0.86 * Math.pow(Math.max(0, puff), 0.72);
    const gravityFlat = ny < 0 ? 0.78 : 1.05;

    pos.setXYZ(
      i,
      x * cornerFlare,
      ny * hh * yScale * gravityFlat,
      z * cornerFlare
    );
  }
  geom.computeVertexNormals();
  return geom;
}

/* -------------------------------------------------------------------------- */
/*                               Asset Builders                               */
/* -------------------------------------------------------------------------- */

function buildThinRug(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const borderColor = mainColor.clone().lerp(new THREE.Color(PALETTE.taupe), 0.35);

  const a = new AssetAssembler('thin_rug');
  a.disableShadowCast('main');
  a.disableShadowCast('border');

  const outerShape = roundedRectShape(2.4, 1.6, 0.045);
  a.add('main', extrudeSlab(outerShape, 0.007, 0.0015, 2, 12), 'rug');

  // Subtle woven recessed border frame
  const borderShape = roundedRectShape(2.26, 1.46, 0.03);
  const hole = roundedRectShape(2.08, 1.28, 0.02);
  borderShape.holes.push(hole);
  const borderGeom = extrudeSlab(borderShape, 0.004, 0.001, 1, 10);
  borderGeom.translate(0, 0.0055, 0);
  a.add('border', borderGeom, 'rug');

  return a.finalize({
    main: matMatte(mainColor, 0.92),
    border: matMatte(borderColor, 0.94),
  });
}

function buildRoundRug(color) {
  const mainColor = resolveColor(color, PALETTE.oatmeal);
  const trimColor = mainColor.clone().lerp(new THREE.Color(PALETTE.taupe), 0.32);

  const a = new AssetAssembler('round_rug');
  a.disableShadowCast('main');
  a.disableShadowCast('trim');

  const base = latheFromPairs(
    [
      [0, 0],
      [0.885, 0],
      [0.9, 0.003],
      [0.892, 0.008],
      [0.86, 0.009],
      [0, 0.009],
    ],
    48
  );
  a.add('main', base, 'rug');

  const outerRing = new THREE.TorusGeometry(0.84, 0.012, 8, 48);
  outerRing.rotateX(Math.PI * 0.5);
  outerRing.scale(1, 0.35, 1);
  outerRing.computeVertexNormals();
  outerRing.translate(0, 0.008, 0);
  a.add('trim', outerRing, 'rug');

  const innerRing = new THREE.TorusGeometry(0.72, 0.007, 8, 48);
  innerRing.rotateX(Math.PI * 0.5);
  innerRing.scale(1, 0.35, 1);
  innerRing.computeVertexNormals();
  innerRing.translate(0, 0.008, 0);
  a.add('trim', innerRing, 'rug');

  return a.finalize({
    main: matMatte(mainColor, 0.92),
    trim: matMatte(trimColor, 0.94),
  });
}

function buildCoffeeTable(color) {
  const mainColor = resolveColor(color, PALETTE.travertine);
  const a = new AssetAssembler('coffee_table');

  // Pill-shaped top (1.16m x 0.64m)
  const topShape = roundedRectShape(1.16, 0.64, 0.315);
  const top = extrudeSlab(topShape, 0.036, 0.006, 3, 24);
  top.translate(0, 0.344, 0);
  a.add('main', top, 'top');

  // Recessed smoked oak shadow apron
  const apronShape = roundedRectShape(0.96, 0.44, 0.215);
  const apron = extrudeSlab(apronShape, 0.018, 0.002, 1, 18);
  apron.translate(0, 0.328, 0);
  a.add('oak', apron, 'top');

  // Twin fluted pedestals + brass plinth rings
  for (const [idx, x] of [
    ['left_leg', -0.34],
    ['right_leg', 0.34],
  ]) {
    const col = flutedColumnGeom(0.115, 0.31, 18, 0.006);
    col.translate(x, 0.02, 0);
    a.add('oak', col, idx);

    const ring = latheFromPairs(
      [
        [0.09, 0],
        [0.125, 0],
        [0.125, 0.012],
        [0.116, 0.022],
        [0.08, 0.022],
      ],
      28
    );
    ring.translate(x, 0, 0);
    a.add('brass', ring, idx);
  }

  return a.finalize({
    main: matStone(mainColor, 0.48),
    oak: matOak(PALETTE.smokedOak),
    brass: matBrass(),
  });
}

function buildDiningTable(color) {
  const mainColor = resolveColor(color, PALETTE.smokedOak);
  const a = new AssetAssembler('dining_table');

  // Rounded-corner tabletop (1.85m x 0.96m)
  const topShape = roundedRectShape(1.85, 0.96, 0.11);
  const top = extrudeSlab(topShape, 0.036, 0.008, 3, 18);
  top.translate(0, 0.714, 0);
  a.add('main', top, 'top');

  // Under-table apron frame
  const apronShape = roundedRectShape(1.48, 0.64, 0.06);
  const apron = extrudeSlab(apronShape, 0.032, 0.003, 1, 12);
  apron.translate(0, 0.684, 0);
  a.add('main', apron, 'top');

  // Twin stadium-profile pillar legs
  const pillarShape = roundedRectShape(0.14, 0.54, 0.069);
  const shoeShape = roundedRectShape(0.152, 0.556, 0.075);

  for (const [partKey, x] of [
    ['left_base', -0.56],
    ['right_base', 0.56],
  ]) {
    const shoe = extrudeSlab(shoeShape, 0.024, 0.002, 2, 14);
    shoe.translate(x, 0, 0);
    a.add('brass', shoe, partKey);

    const pillar = extrudeSlab(pillarShape, 0.665, 0.004, 2, 14);
    pillar.translate(x, 0.022, 0);
    a.add('main', pillar, partKey);
  }

  // Lower stretcher beam + brass collar inlays
  const stretcher = new THREE.BoxGeometry(1.02, 0.048, 0.075);
  stretcher.translate(0, 0.17, 0);
  a.add('main', stretcher, 'stretcher');

  for (const x of [-0.47, 0.47]) {
    const collar = new THREE.BoxGeometry(0.022, 0.052, 0.08);
    collar.translate(x, 0.17, 0);
    a.add('brass', collar, 'stretcher');
  }

  return a.finalize({
    main: matOak(mainColor),
    brass: matBrass(),
  });
}

function buildDiningChair(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const a = new AssetAssembler('dining_chair');

  // 4 tapered splayed legs + brass sabots
  const legSpecs = [
    [-0.195, -0.195, -0.05, -0.06],
    [0.195, -0.195, 0.05, -0.06],
    [-0.205, 0.19, -0.05, 0.05],
    [0.205, 0.19, 0.05, 0.05],
  ];
  for (const [lx, lz, tiltZ, tiltX] of legSpecs) {
    const leg = new THREE.CylinderGeometry(0.017, 0.012, 0.41, 14);
    leg.translate(0, 0.23, 0);
    leg.rotateZ(tiltZ);
    leg.rotateX(tiltX);
    leg.translate(lx, 0, lz);
    a.add('oak', leg, 'legs');

    const sabot = new THREE.CylinderGeometry(0.013, 0.0115, 0.048, 14);
    sabot.translate(0, 0.024, 0);
    sabot.rotateZ(tiltZ);
    sabot.rotateX(tiltX);
    sabot.translate(lx, 0, lz);
    a.add('brass', sabot, 'legs');
  }

  // Under-seat rail ring
  const railShape = roundedRectShape(0.41, 0.39, 0.09);
  const rail = extrudeSlab(railShape, 0.026, 0.002, 1, 12);
  rail.translate(0, 0.405, 0.005);
  a.add('oak', rail, 'legs');

  // Curved plush seat cushion
  const seatShape = roundedRectShape(0.45, 0.43, 0.11);
  const seat = extrudeSlab(seatShape, 0.052, 0.014, 3, 16);
  seat.translate(0, 0.428, 0.015);
  a.add('main', seat, 'seat');

  // Curved rear backrest support posts (rising from rear legs to crescent back)
  for (const sx of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.19, 0.42, -0.19),
      new THREE.Vector3(sx * 0.205, 0.56, -0.225),
      new THREE.Vector3(sx * 0.21, 0.7, -0.185),
    ]);
    const post = new THREE.TubeGeometry(curve, 14, 0.013, 10, false);
    a.add('oak', post, 'backrest');

    const cap = new THREE.SphereGeometry(0.015, 10, 8);
    cap.translate(sx * 0.21, 0.695, -0.185);
    a.add('brass', cap, 'backrest');
  }

  // Crescent neoclassical upholstered backrest (extruded arc in XZ)
  const backShape = new THREE.Shape();
  const rOut = 0.255;
  const rIn = 0.195;
  const startA = Math.PI * 0.12;
  const endA = Math.PI * 0.88;
  backShape.absarc(0, 0, rOut, startA, endA, false);
  backShape.absarc(0, 0, rIn, endA, startA, true);
  backShape.closePath();

  const backrest = extrudeSlab(backShape, 0.2, 0.014, 3, 24);
  backrest.translate(0, 0.6, 0.025);
  a.add('main', backrest, 'backrest');

  return a.finalize({
    main: matMatte(mainColor, 0.88),
    oak: matOak(PALETTE.smokedOak),
    brass: matBrass(),
  });
}

function buildPouf(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const pipingColor = mainColor.clone().lerp(new THREE.Color(PALETTE.taupe), 0.35);

  const a = new AssetAssembler('pouf');

  // Recessed brushed brass plinth ring
  const plinth = latheFromPairs(
    [
      [0.16, 0],
      [0.215, 0],
      [0.215, 0.036],
      [0.2, 0.044],
      [0.16, 0.044],
    ],
    36
  );
  a.add('brass', plinth, 'base');

  // Sculpted double-tier bouclé pouf body
  const body = latheFromPairs(
    [
      [0.16, 0.04],
      [0.225, 0.046],
      [0.242, 0.12],
      [0.238, 0.22],
      [0.228, 0.27],
      [0.24, 0.32],
      [0.238, 0.385],
      [0.21, 0.415],
      [0.14, 0.428],
      [0, 0.432],
    ],
    36
  );
  a.add('main', body, 'body');

  // Tailored piping seam rings
  for (const [r, y] of [
    [0.23, 0.27],
    [0.238, 0.385],
  ]) {
    const pipe = new THREE.TorusGeometry(r, 0.0055, 8, 36);
    pipe.rotateX(Math.PI * 0.5);
    pipe.translate(0, y, 0);
    a.add('piping', pipe, 'body');
  }

  return a.finalize({
    main: matMatte(mainColor, 0.9),
    piping: matMatte(pipingColor, 0.85),
    brass: matBrass(),
  });
}

function buildSideboard(color) {
  const mainColor = resolveColor(color, PALETTE.smokedOak);
  const a = new AssetAssembler('sideboard');

  // 5 tapered legs (4 outer + 1 central support) with brass tips
  const legPositions = [
    [-0.71, 0.17],
    [0.71, 0.17],
    [-0.71, -0.17],
    [0.71, -0.17],
    [0, 0],
  ];
  for (const [lx, lz] of legPositions) {
    const sabot = new THREE.CylinderGeometry(0.0155, 0.013, 0.045, 14);
    sabot.translate(lx, 0.0225, lz);
    a.add('brass', sabot, 'legs');

    const leg = new THREE.CylinderGeometry(0.022, 0.0155, 0.138, 14);
    leg.translate(lx, 0.114, lz);
    a.add('main', leg, 'legs');
  }

  // Cabinet main body (1.56m x 0.57m x 0.42m)
  const body = new THREE.BoxGeometry(1.52, 0.57, 0.42);
  body.translate(0, 0.468, 0);
  a.add('main', body, 'body');

  // Rounded fluted corner pilasters
  for (const [px, pz] of [
    [-0.76, 0.17],
    [0.76, 0.17],
    [-0.76, -0.17],
    [0.76, -0.17],
  ]) {
    const pilaster = new THREE.CylinderGeometry(0.04, 0.04, 0.57, 16);
    pilaster.translate(px, 0.468, pz);
    a.add('main', pilaster, 'body');
  }

  // 4 recessed reeded doors on +Z front + slender brass vertical pulls
  for (let i = 0; i < 4; i++) {
    const cx = -0.555 + i * 0.37;
    const door = new THREE.BoxGeometry(0.354, 0.535, 0.014);
    door.translate(cx, 0.468, 0.214);
    a.add('main', door, 'body');

    // Vertical neoclassical reeding ribs
    for (let r = -3; r <= 3; r++) {
      const rib = new THREE.CylinderGeometry(0.0045, 0.0045, 0.49, 6);
      rib.translate(cx + r * 0.042, 0.468, 0.222);
      a.add('main', rib, 'body');
    }

    // Brass handle pull (paired toward center of each double door)
    const handleOffset = i % 2 === 0 ? 0.138 : -0.138;
    const pull = new THREE.CylinderGeometry(0.0045, 0.0045, 0.15, 10);
    pull.translate(cx + handleOffset, 0.5, 0.236);
    a.add('brass', pull, 'body');

    for (const dy of [-0.055, 0.055]) {
      const standoff = new THREE.CylinderGeometry(0.0035, 0.0035, 0.016, 8);
      standoff.rotateX(Math.PI * 0.5);
      standoff.translate(cx + handleOffset, 0.5 + dy, 0.228);
      a.add('brass', standoff, 'body');
    }
  }

  // Honed ivory travertine top slab (1.62m x 0.028m x 0.45m)
  const topShape = roundedRectShape(1.62, 0.45, 0.042);
  const topSlab = extrudeSlab(topShape, 0.028, 0.004, 2, 14);
  topSlab.translate(0, 0.753, 0);
  a.add('stone', topSlab, 'top');

  return a.finalize({
    main: matOak(mainColor),
    stone: matStone(PALETTE.travertine, 0.46),
    brass: matBrass(),
  });
}

function buildShelf(color) {
  const mainColor = resolveColor(color, PALETTE.smokedOak);
  const a = new AssetAssembler('shelf');

  // Twin arched brushed brass side frames
  for (const [partKey, sx] of [
    ['left_frame', -0.435],
    ['right_frame', 0.435],
  ]) {
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.01, 0.165),
      new THREE.Vector3(sx, 1.66, 0.165),
      new THREE.Vector3(sx, 1.805, 0.115),
      new THREE.Vector3(sx, 1.85, 0),
      new THREE.Vector3(sx, 1.805, -0.115),
      new THREE.Vector3(sx, 1.66, -0.165),
      new THREE.Vector3(sx, 0.01, -0.165),
    ]);
    const frameTube = new THREE.TubeGeometry(archCurve, 44, 0.011, 10, false);
    a.add('brass', frameTube, partKey);

    for (const fz of [-0.165, 0.165]) {
      const foot = new THREE.CylinderGeometry(0.016, 0.018, 0.014, 12);
      foot.translate(sx, 0.007, fz);
      a.add('brass', foot, partKey);
    }

    for (const sy of [0.16, 0.54, 0.92, 1.3, 1.67]) {
      const rung = new THREE.CylinderGeometry(0.0075, 0.0075, 0.33, 8);
      rung.rotateX(Math.PI * 0.5);
      rung.translate(sx, sy, 0);
      a.add('brass', rung, partKey);
    }
  }

  // 5 smoked oak shelves
  const shelfShape = roundedRectShape(0.848, 0.33, 0.016);
  const shelfHeights = [0.162, 0.542, 0.922, 1.302, 1.672];
  shelfHeights.forEach((sy, idx) => {
    const shelf = extrudeSlab(shelfShape, 0.024, 0.0025, 2, 10);
    shelf.translate(0, sy, 0);
    a.add('main', shelf, `shelf_${idx}`);
  });

  // Back brass X-stability crossbars on lower tier
  for (const dir of [-1, 1]) {
    const braceCurve = new THREE.LineCurve3(
      new THREE.Vector3(-0.425, dir > 0 ? 0.18 : 0.53, -0.165),
      new THREE.Vector3(0.425, dir > 0 ? 0.53 : 0.18, -0.165)
    );
    const brace = new THREE.TubeGeometry(braceCurve, 4, 0.0055, 8, false);
    a.add('brass', brace, 'shelf_0');
  }

  return a.finalize({
    main: matOak(mainColor),
    brass: matBrass(),
  });
}

function buildFloorLamp(color) {
  const mainColor = resolveColor(color, PALETTE.linen);
  const a = new AssetAssembler('floor_lamp');

  // Stepped travertine circular base centered slightly back (-Z) to balance +Z arch
  const baseZ = -0.1;
  const base = latheFromPairs(
    [
      [0, 0],
      [0.165, 0],
      [0.165, 0.028],
      [0.145, 0.046],
      [0, 0.046],
    ],
    32
  );
  base.translate(0, 0, baseZ);
  a.add('stone', base, 'base');

  const collar = latheFromPairs(
    [
      [0.015, 0.046],
      [0.036, 0.046],
      [0.026, 0.075],
      [0.015, 0.08],
    ],
    20
  );
  collar.translate(0, 0, baseZ);
  a.add('brass', collar, 'base');

  // Gracefully arching brass stem toward +Z
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.075, baseZ),
    new THREE.Vector3(0, 0.9, baseZ - 0.03),
    new THREE.Vector3(0, 1.48, -0.02),
    new THREE.Vector3(0, 1.66, 0.08),
    new THREE.Vector3(0, 1.56, 0.18),
    new THREE.Vector3(0, 1.49, 0.19),
  ]);
  const stem = new THREE.TubeGeometry(stemCurve, 36, 0.01, 10, false);
  a.add('brass', stem, 'stem');

  // Tapered linen drum lampshade (double-walled profile)
  const shadeZ = 0.19;
  const shade = latheFromPairs(
    [
      [0.172, 1.27],
      [0.18, 1.27],
      [0.132, 1.52],
      [0.125, 1.52],
      [0.172, 1.27],
    ],
    36
  );
  shade.translate(0, 0, shadeZ);
  a.add('main', shade, 'shade');

  // Brass top finial & inner glowing bulb
  const finial = new THREE.CylinderGeometry(0.012, 0.018, 0.03, 14);
  finial.translate(0, 1.505, shadeZ);
  a.add('brass', finial, 'shade');

  const bulb = new THREE.SphereGeometry(0.038, 14, 12);
  bulb.translate(0, 1.4, shadeZ);
  a.add('bulb', bulb, 'shade');

  return a.finalize({
    main: matMatte(mainColor, 0.88, { side: THREE.DoubleSide }),
    stone: matStone(PALETTE.travertine),
    brass: matBrass(),
    bulb: matEmissive(PALETTE.bulb, 0.95),
  });
}

function buildSmallDeskLamp(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const a = new AssetAssembler('small_desk_lamp');

  // Turned neoclassical hourglass ceramic base
  const base = latheFromPairs(
    [
      [0, 0],
      [0.075, 0],
      [0.075, 0.018],
      [0.056, 0.035],
      [0.03, 0.11],
      [0.052, 0.19],
      [0.028, 0.225],
      [0, 0.225],
    ],
    32
  );
  a.add('main', base, 'base');

  // Brass neck collar & stem
  const neck = latheFromPairs(
    [
      [0.026, 0.224],
      [0.032, 0.224],
      [0.032, 0.242],
      [0.014, 0.252],
      [0.014, 0.35],
    ],
    20
  );
  a.add('brass', neck, 'base');

  // Mushroom / bell dome shade (outer + inner surface)
  const shade = latheFromPairs(
    [
      [0.115, 0.218],
      [0.122, 0.22],
      [0.116, 0.265],
      [0.095, 0.308],
      [0.056, 0.338],
      [0.018, 0.348],
      [0.018, 0.341],
      [0.053, 0.331],
      [0.09, 0.302],
      [0.11, 0.262],
      [0.115, 0.218],
    ],
    36
  );
  a.add('main', shade, 'shade');

  // Brass finial knob on dome top
  const finial = latheFromPairs(
    [
      [0, 0.346],
      [0.018, 0.346],
      [0.012, 0.358],
      [0.014, 0.368],
      [0, 0.374],
    ],
    16
  );
  a.add('brass', finial, 'shade');

  // Warm inner diffuser bulb
  const bulb = new THREE.SphereGeometry(0.03, 14, 10);
  bulb.translate(0, 0.275, 0);
  a.add('bulb', bulb, 'shade');

  return a.finalize({
    main: matMatte(mainColor, 0.45),
    brass: matBrass(),
    bulb: matEmissive(PALETTE.bulb, 0.9),
  });
}

function buildVaseWithLeaves(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const a = new AssetAssembler('vase_with_leaves');

  // Sculpted amphora ceramic vase with thick rim
  const vase = latheFromPairs(
    [
      [0, 0],
      [0.054, 0],
      [0.068, 0.045],
      [0.088, 0.12],
      [0.078, 0.185],
      [0.042, 0.23],
      [0.036, 0.258],
      [0.046, 0.28],
      [0.04, 0.282],
      [0.03, 0.258],
      [0.032, 0.22],
    ],
    32
  );
  a.add('main', vase, 'vase');

  // Subtle brass collar ring at vase waist/neck
  const neckRing = new THREE.TorusGeometry(0.039, 0.004, 8, 28);
  neckRing.rotateX(Math.PI * 0.5);
  neckRing.translate(0, 0.248, 0);
  a.add('brass', neckRing, 'vase');

  // 3 arching eucalyptus/olive branches with cambered leaves
  const branchSpecs = [
    {
      pts: [
        [0, 0.22, 0],
        [0.02, 0.34, 0.015],
        [0.065, 0.46, 0.04],
        [0.11, 0.55, 0.055],
      ],
      leaves: 6,
    },
    {
      pts: [
        [0, 0.22, 0],
        [-0.025, 0.35, -0.01],
        [-0.08, 0.45, -0.035],
        [-0.125, 0.52, -0.045],
      ],
      leaves: 6,
    },
    {
      pts: [
        [0, 0.22, 0],
        [0.01, 0.36, -0.02],
        [0.025, 0.47, -0.065],
        [0.035, 0.54, -0.095],
      ],
      leaves: 5,
    },
  ];

  for (const spec of branchSpecs) {
    const curve = new THREE.CatmullRomCurve3(
      spec.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))
    );
    const stem = new THREE.TubeGeometry(curve, 16, 0.0035, 6, false);
    a.add('stem', stem, 'foliage');

    for (let i = 1; i <= spec.leaves; i++) {
      const t = 0.32 + (i / spec.leaves) * 0.65;
      const p = curve.getPoint(t);
      const leaf = createLeafGeometry(0.088, 0.036, 0.01, 0.012);
      leaf.rotateX(-0.35 - (i % 2) * 0.2);
      leaf.rotateY((i % 2 === 0 ? 1 : -1) * 1.1 + t * 2.4);
      leaf.translate(p.x, p.y, p.z);
      a.add('foliage', leaf, 'foliage');
    }
  }

  return a.finalize({
    main: matMatte(mainColor, 0.62),
    brass: matBrass(),
    stem: matOak(PALETTE.oakDark, 0.8),
    foliage: matMatte(PALETTE.sage, 0.68, { side: THREE.DoubleSide }),
  });
}

function buildBookStack(color) {
  const topColor = resolveColor(color, PALETTE.ivory);
  const a = new AssetAssembler('book_stack');

  const specs = [
    { key: 'book1', part: 'book_bottom', w: 0.27, h: 0.032, d: 0.205, y: 0, yaw: 0.02 },
    { key: 'book2', part: 'book_middle', w: 0.245, h: 0.028, d: 0.188, y: 0.032, yaw: -0.11 },
    { key: 'main', part: 'book_top', w: 0.22, h: 0.025, d: 0.17, y: 0.06, yaw: 0.08 },
  ];

  for (const b of specs) {
    const coverThick = 0.0035;
    const pageH = b.h - coverThick * 2;

    // Bottom & top overhanging covers
    for (const cy of [coverThick * 0.5, b.h - coverThick * 0.5]) {
      const cov = new THREE.BoxGeometry(b.w, coverThick, b.d);
      cov.translate(0, b.y + cy, 0);
      cov.rotateY(b.yaw);
      a.add(b.key, cov, b.part);
    }

    // Rounded spine on -X side
    const spine = new THREE.CylinderGeometry(b.h * 0.5, b.h * 0.5, b.d, 12, 1, false, Math.PI, Math.PI);
    spine.rotateX(Math.PI * 0.5);
    spine.translate(-b.w * 0.5, b.y + b.h * 0.5, 0);
    spine.rotateY(b.yaw);
    a.add(b.key, spine, b.part);

    // Recessed cream paper block
    const pages = new THREE.BoxGeometry(b.w - 0.012, pageH, b.d - 0.012);
    pages.translate(0.002, b.y + b.h * 0.5, 0);
    pages.rotateY(b.yaw);
    a.add('pages', pages, b.part);
  }

  // Brass foil plaque & ribbon bookmark on top book
  const topSpec = specs[2];
  const plaque = new THREE.BoxGeometry(0.07, 0.0015, 0.045);
  plaque.translate(0.01, topSpec.y + topSpec.h + 0.0005, 0);
  plaque.rotateY(topSpec.yaw);
  a.add('brass', plaque, 'book_top');

  const ribbon = new THREE.BoxGeometry(0.03, 0.002, 0.012);
  ribbon.translate(topSpec.w * 0.5 + 0.006, topSpec.y + topSpec.h * 0.5, 0.03);
  ribbon.rotateY(topSpec.yaw);
  a.add('brass', ribbon, 'book_top');

  return a.finalize({
    book1: matMatte(PALETTE.smokedOak, 0.8),
    book2: matMatte(PALETTE.taupe, 0.82),
    main: matMatte(topColor, 0.8),
    pages: matMatte(PALETTE.linen, 0.9),
    brass: matBrass(),
  });
}

function buildCoffeeCup(color) {
  const mainColor = resolveColor(color, PALETTE.linen);
  const a = new AssetAssembler('coffee_cup');

  // Curved porcelain saucer
  const saucer = latheFromPairs(
    [
      [0, 0.004],
      [0.032, 0.004],
      [0.036, 0],
      [0.04, 0],
      [0.042, 0.005],
      [0.073, 0.016],
      [0.075, 0.02],
      [0.071, 0.021],
      [0.038, 0.009],
      [0, 0.009],
    ],
    32
  );
  a.add('main', saucer, 'saucer');

  // Porcelain cup seated in saucer well
  const cup = latheFromPairs(
    [
      [0, 0.009],
      [0.024, 0.009],
      [0.03, 0.02],
      [0.042, 0.055],
      [0.045, 0.082],
      [0.041, 0.083],
      [0.038, 0.055],
      [0.026, 0.022],
      [0, 0.016],
    ],
    32
  );
  a.add('main', cup, 'cup');

  // Curved ear handle on +X
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.038, 0.072, 0),
    new THREE.Vector3(0.066, 0.074, 0),
    new THREE.Vector3(0.069, 0.05, 0),
    new THREE.Vector3(0.052, 0.032, 0),
    new THREE.Vector3(0.032, 0.028, 0),
  ]);
  const handle = new THREE.TubeGeometry(handleCurve, 18, 0.0045, 8, false);
  a.add('main', handle, 'cup');

  // Subtle brass rim ring
  const rim = new THREE.TorusGeometry(0.043, 0.0018, 6, 32);
  rim.rotateX(Math.PI * 0.5);
  rim.translate(0, 0.0825, 0);
  a.add('brass', rim, 'cup');

  // Coffee surface
  const coffee = new THREE.CylinderGeometry(0.039, 0.039, 0.004, 24);
  coffee.translate(0, 0.068, 0);
  a.add('coffee', coffee, 'cup');

  return a.finalize({
    main: matStone(mainColor, 0.22),
    brass: matBrass(),
    coffee: matMatte(PALETTE.espresso, 0.15),
  });
}

function buildBowl(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const a = new AssetAssembler('bowl');

  // Stepped brushed brass pedestal foot
  const foot = latheFromPairs(
    [
      [0, 0],
      [0.062, 0],
      [0.062, 0.012],
      [0.052, 0.022],
      [0.058, 0.032],
      [0, 0.032],
    ],
    32
  );
  a.add('brass', foot, 'foot');

  // Sculpted flared travertine bowl with realistic wall thickness
  const bowl = latheFromPairs(
    [
      [0, 0.028],
      [0.056, 0.028],
      [0.105, 0.054],
      [0.135, 0.092],
      [0.142, 0.124],
      [0.134, 0.126],
      [0.126, 0.094],
      [0.096, 0.06],
      [0.048, 0.04],
      [0, 0.038],
    ],
    36
  );
  a.add('main', bowl, 'bowl');

  return a.finalize({
    main: matStone(mainColor, 0.5),
    brass: matBrass(),
  });
}

function buildCushion(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const pipingColor = mainColor.clone().lerp(new THREE.Color(PALETTE.taupe), 0.35);

  const a = new AssetAssembler('cushion');
  const pillow = createCushionGeometry(0.43, 0.145, 0.43);
  a.add('main', pillow, 'cushion');

  // Tailored perimeter piping cord tracing pinched seam
  const seamPts = [];
  const steps = 32;
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    // Superellipse square perimeter with slight corner ear flare
    const r = Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(s), 4), -0.25);
    const px = c * r * 0.218;
    const pz = s * r * 0.218;
    seamPts.push(new THREE.Vector3(px, 0, pz));
  }
  const seamCurve = new THREE.CatmullRomCurve3(seamPts, true);
  const piping = new THREE.TubeGeometry(seamCurve, 44, 0.005, 8, true);
  a.add('piping', piping, 'cushion');

  return a.finalize({
    main: matMatte(mainColor, 0.9),
    piping: matMatte(pipingColor, 0.85),
  });
}

function buildCandle(color) {
  const mainColor = resolveColor(color, PALETTE.linen);
  const a = new AssetAssembler('candle');

  // Brushed brass chamberstick saucer
  const holder = latheFromPairs(
    [
      [0, 0],
      [0.056, 0],
      [0.062, 0.008],
      [0.062, 0.018],
      [0.057, 0.02],
      [0.054, 0.012],
      [0.036, 0.008],
      [0.036, 0.02],
      [0, 0.014],
    ],
    28
  );
  a.add('brass', holder, 'holder');

  // Brass finger-loop handle on +X side
  const loopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.058, 0.013, 0),
    new THREE.Vector3(0.088, 0.022, 0),
    new THREE.Vector3(0.094, 0.044, 0),
    new THREE.Vector3(0.074, 0.052, 0),
    new THREE.Vector3(0.058, 0.032, 0),
    new THREE.Vector3(0.058, 0.015, 0),
  ]);
  const handle = new THREE.TubeGeometry(loopCurve, 18, 0.0038, 8, false);
  a.add('brass', handle, 'holder');

  // Thick pillar candle with dished melted crater top
  const wax = latheFromPairs(
    [
      [0, 0.014],
      [0.032, 0.014],
      [0.032, 0.178],
      [0.027, 0.184],
      [0.022, 0.179],
      [0.008, 0.174],
      [0, 0.174],
    ],
    28
  );
  a.add('main', wax, 'candle');

  // Wick
  const wick = new THREE.CylinderGeometry(0.0014, 0.0018, 0.018, 6);
  wick.translate(0, 0.183, 0);
  a.add('wick', wick, 'candle');

  // Teardrop flame
  const flame = latheFromPairs(
    [
      [0, 0.188],
      [0.0055, 0.194],
      [0.0062, 0.203],
      [0.0032, 0.215],
      [0, 0.225],
    ],
    14
  );
  a.add('flame', flame, 'candle');

  return a.finalize({
    brass: matBrass(),
    main: matMatte(mainColor, 0.52),
    wick: matMatte(PALETTE.wick, 0.95),
    flame: matEmissive(PALETTE.flame, 1.25),
  });
}

function buildPlant(color) {
  const mainColor = resolveColor(color, PALETTE.ivory);
  const a = new AssetAssembler('plant');

  // Low smoked oak cross-stand with brass foot tips
  for (const rot of [0, Math.PI * 0.5]) {
    const bar = new THREE.BoxGeometry(0.255, 0.022, 0.022);
    bar.translate(0, 0.065, 0);
    bar.rotateY(rot);
    a.add('oak', bar, 'pot');
  }

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const lx = Math.cos(ang) * 0.118;
    const lz = Math.sin(ang) * 0.118;

    const foot = new THREE.CylinderGeometry(0.011, 0.009, 0.022, 10);
    foot.translate(lx, 0.011, lz);
    a.add('brass', foot, 'pot');

    const post = new THREE.CylinderGeometry(0.011, 0.011, 0.11, 12);
    post.translate(lx, 0.077, lz);
    a.add('oak', post, 'pot');
  }

  // Sculpted ceramic planter pot
  const pot = latheFromPairs(
    [
      [0, 0.055],
      [0.095, 0.055],
      [0.122, 0.14],
      [0.128, 0.25],
      [0.134, 0.278],
      [0.122, 0.28],
      [0.116, 0.245],
      [0, 0.245],
    ],
    32
  );
  a.add('main', pot, 'pot');

  // Dark soil mound
  const soil = new THREE.SphereGeometry(0.115, 16, 8);
  soil.scale(1, 0.22, 1);
  soil.computeVertexNormals();
  soil.translate(0, 0.25, 0);
  a.add('soil', soil, 'pot');

  // 6 arching stems with broad sculptural leaves
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.25;
    const reach = 0.13 + (i % 2) * 0.045;
    const topY = 0.56 + (i % 3) * 0.055;
    const dx = Math.sin(angle);
    const dz = Math.cos(angle);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx * 0.02, 0.25, dz * 0.02),
      new THREE.Vector3(dx * (reach * 0.45), 0.41, dz * (reach * 0.45)),
      new THREE.Vector3(dx * reach, topY, dz * reach),
    ]);
    const stem = new THREE.TubeGeometry(curve, 12, 0.0055, 6, false);
    a.add('stem', stem, 'foliage');

    // Main terminal leaf + smaller side leaf
    const tip = curve.getPoint(1);
    const mainLeaf = createLeafGeometry(0.175, 0.088, 0.024, 0.036);
    mainLeaf.rotateX(-0.28);
    mainLeaf.rotateY(angle);
    mainLeaf.translate(tip.x, tip.y, tip.z);
    a.add('foliage', mainLeaf, 'foliage');

    const mid = curve.getPoint(0.62);
    const sideLeaf = createLeafGeometry(0.125, 0.064, 0.018, 0.024);
    sideLeaf.rotateX(-0.35);
    sideLeaf.rotateY(angle + (i % 2 === 0 ? 0.65 : -0.65));
    sideLeaf.translate(mid.x, mid.y, mid.z);
    a.add('foliage', sideLeaf, 'foliage');
  }

  return a.finalize({
    main: matMatte(mainColor, 0.64),
    oak: matOak(PALETTE.smokedOak),
    brass: matBrass(),
    soil: matMatte(PALETTE.soil, 0.95),
    stem: matMatte(PALETTE.olive, 0.72),
    foliage: matMatte(PALETTE.sage, 0.62, { side: THREE.DoubleSide }),
  });
}

function buildPictureStand(color) {
  const mainColor = resolveColor(color, PALETTE.smokedOak);
  const a = new AssetAssembler('picture_stand');

  // Brass tabletop easel stand (grounded at y=0, facing +Z)
  for (const sx of [-0.085, 0.085]) {
    // Front angled upright + cradle lip
    const cradle = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.008, 0.055),
      new THREE.Vector3(sx, 0.038, 0.055),
      new THREE.Vector3(sx, 0.035, 0.028),
      new THREE.Vector3(sx, 0.27, -0.02),
    ]);
    a.add('brass', new THREE.TubeGeometry(cradle, 16, 0.005, 8, false), 'stand');

    // Rear prop leg
    const rearLeg = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.85, 0.22, -0.01),
      new THREE.Vector3(sx * 0.95, 0.005, -0.085),
    ]);
    a.add('brass', new THREE.TubeGeometry(rearLeg, 8, 0.0045, 8, false), 'stand');
  }

  // Horizontal brass cradle bar
  const bar = new THREE.CylinderGeometry(0.0048, 0.0048, 0.18, 8);
  bar.rotateZ(Math.PI * 0.5);
  bar.translate(0, 0.037, 0.055);
  a.add('brass', bar, 'stand');

  // Tilted picture frame (-11 deg tilt back, facing +Z)
  const tilt = -0.19;
  const frameZ = 0.005;
  const frameY = 0.21;

  const placeOnFrame = (geom, dx = 0, dy = 0, dz = 0) => {
    geom.translate(dx, dy, dz);
    geom.rotateX(tilt);
    geom.translate(0, frameY, frameZ);
    return geom;
  };

  // Frame perimeter bars (0.28m x 0.35m)
  const fw = 0.28;
  const fh = 0.35;
  const rim = 0.016;
  const depth = 0.022;

  a.add('main', placeOnFrame(new THREE.BoxGeometry(fw, rim, depth), 0, (fh - rim) * 0.5, 0), 'frame');
  a.add('main', placeOnFrame(new THREE.BoxGeometry(fw, rim, depth), 0, -(fh - rim) * 0.5, 0), 'frame');
  a.add('main', placeOnFrame(new THREE.BoxGeometry(rim, fh - rim * 2, depth), -(fw - rim) * 0.5, 0, 0), 'frame');
  a.add('main', placeOnFrame(new THREE.BoxGeometry(rim, fh - rim * 2, depth), (fw - rim) * 0.5, 0, 0), 'frame');

  // Ivory mat & backing board
  a.add('mat', placeOnFrame(new THREE.BoxGeometry(fw - rim * 1.6, fh - rim * 1.6, 0.008), 0, 0, -0.003), 'frame');

  // Neoclassical sculptural arch relief + brass sun disc
  const archShape = new THREE.Shape();
  archShape.moveTo(-0.055, -0.085);
  archShape.lineTo(0.055, -0.085);
  archShape.lineTo(0.055, 0.015);
  archShape.absarc(0, 0.015, 0.055, 0, Math.PI, false);
  archShape.closePath();

  const archGeom = new THREE.ExtrudeGeometry(archShape, {
    depth: 0.005,
    bevelEnabled: true,
    bevelThickness: 0.001,
    bevelSize: 0.001,
    bevelSegments: 2,
    curveSegments: 16,
  });
  a.add('relief', placeOnFrame(archGeom, 0, -0.015, 0.002), 'frame');

  const sunDisc = new THREE.CylinderGeometry(0.022, 0.022, 0.004, 24);
  sunDisc.rotateX(Math.PI * 0.5);
  a.add('brass', placeOnFrame(sunDisc, 0, 0.065, 0.004), 'frame');

  return a.finalize({
    main: matOak(mainColor),
    mat: matMatte(PALETTE.linen, 0.9),
    relief: matMatte(PALETTE.taupe, 0.85),
    brass: matBrass(),
  });
}

/* -------------------------------------------------------------------------- */
/*                               Catalog Export                               */
/* -------------------------------------------------------------------------- */

export const catalog = [
  {
    id: 'thin_rug',
    name: 'Тонкий ковёр',
    category: 'Текстиль',
    kind: 'furniture',
    build: buildThinRug,
  },
  {
    id: 'round_rug',
    name: 'Круглый ковёр',
    category: 'Текстиль',
    kind: 'furniture',
    build: buildRoundRug,
  },
  {
    id: 'coffee_table',
    name: 'Журнальный столик',
    category: 'Столы',
    kind: 'furniture',
    build: buildCoffeeTable,
  },
  {
    id: 'dining_table',
    name: 'Обеденный стол',
    category: 'Столы',
    kind: 'furniture',
    build: buildDiningTable,
  },
  {
    id: 'dining_chair',
    name: 'Обеденный стул',
    category: 'Сиденья',
    kind: 'furniture',
    build: buildDiningChair,
  },
  {
    id: 'pouf',
    name: 'Пуф',
    category: 'Сиденья',
    kind: 'furniture',
    build: buildPouf,
  },
  {
    id: 'sideboard',
    name: 'Комод',
    category: 'Хранение',
    kind: 'furniture',
    build: buildSideboard,
  },
  {
    id: 'shelf',
    name: 'Стеллаж',
    category: 'Хранение',
    kind: 'furniture',
    build: buildShelf,
  },
  {
    id: 'floor_lamp',
    name: 'Торшер',
    category: 'Освещение',
    kind: 'furniture',
    build: buildFloorLamp,
  },
  {
    id: 'small_desk_lamp',
    name: 'Настольная лампа',
    category: 'Освещение',
    kind: 'prop',
    build: buildSmallDeskLamp,
  },
  {
    id: 'vase_with_leaves',
    name: 'Ваза с ветвями',
    category: 'Декор',
    kind: 'prop',
    build: buildVaseWithLeaves,
  },
  {
    id: 'book_stack',
    name: 'Стопка книг',
    category: 'Декор',
    kind: 'prop',
    build: buildBookStack,
  },
  {
    id: 'coffee_cup',
    name: 'Кофейная чашка',
    category: 'Посуда',
    kind: 'prop',
    build: buildCoffeeCup,
  },
  {
    id: 'bowl',
    name: 'Декоративная чаша',
    category: 'Посуда',
    kind: 'prop',
    build: buildBowl,
  },
  {
    id: 'cushion',
    name: 'Декоративная подушка',
    category: 'Текстиль',
    kind: 'prop',
    build: buildCushion,
  },
  {
    id: 'candle',
    name: 'Свеча в подсвечнике',
    category: 'Декор',
    kind: 'prop',
    build: buildCandle,
  },
  {
    id: 'plant',
    name: 'Растение в кашпо',
    category: 'Растения',
    kind: 'prop',
    build: buildPlant,
  },
  {
    id: 'picture_stand',
    name: 'Картина на подставке',
    category: 'Декор',
    kind: 'prop',
    build: buildPictureStand,
  },
];
