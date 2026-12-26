import * as T from './three.module.min.js';

const NOOP = () => {};
const ZERO_COLOR = new T.Color(0, 0, 0);
const SIDES = [T.FrontSide, T.BackSide, T.DoubleSide];
const MASK_COLORS = [
  new T.Color(1, 0, 0), // selected only
  new T.Color(0, 1, 0), // hover only
  new T.Color(1, 1, 0), // selected + hover
];

const COMPOSITE_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tMask;
uniform vec2 uTexelSize;
uniform float uScale;
uniform float uTime;

varying vec2 vUv;

void main() {
  vec2 center = texture2D(tMask, vUv).rg;

  float s = clamp(uScale, 1.0, 2.0);
  vec2 stepInner = uTexelSize * (1.0 + 0.4 * (s - 1.0));
  vec2 stepOuter = uTexelSize * (2.0 + 0.8 * (s - 1.0));

  vec2 maxInner = vec2(0.0);
  vec2 maxOuter = vec2(0.0);

  maxInner = max(maxInner, texture2D(tMask, vUv + vec2( 1.0,       0.0)      * stepInner).rg);
  maxInner = max(maxInner, texture2D(tMask, vUv + vec2(-1.0,       0.0)      * stepInner).rg);
  maxInner = max(maxInner, texture2D(tMask, vUv + vec2( 0.0,       1.0)      * stepInner).rg);
  maxInner = max(maxInner, texture2D(tMask, vUv + vec2( 0.0,      -1.0)      * stepInner).rg);
  maxInner = max(maxInner, texture2D(tMask, vUv + vec2( 0.707107,  0.707107) * stepInner).rg);
  maxInner = max(maxInner, texture2D(tMask, vUv + vec2(-0.707107,  0.707107) * stepInner).rg);
  maxInner = max(maxInner, texture2D(tMask, vUv + vec2( 0.707107, -0.707107) * stepInner).rg);
  maxInner = max(maxInner, texture2D(tMask, vUv + vec2(-0.707107, -0.707107) * stepInner).rg);

  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2( 0.923880,  0.382683) * stepOuter).rg);
  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2( 0.382683,  0.923880) * stepOuter).rg);
  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2(-0.382683,  0.923880) * stepOuter).rg);
  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2(-0.923880,  0.382683) * stepOuter).rg);
  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2(-0.923880, -0.382683) * stepOuter).rg);
  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2(-0.382683, -0.923880) * stepOuter).rg);
  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2( 0.382683, -0.923880) * stepOuter).rg);
  maxOuter = max(maxOuter, texture2D(tMask, vUv + vec2( 0.923880, -0.382683) * stepOuter).rg);

  float pulse = 0.5 + 0.5 * sin(uTime * 3.2);

  float selReach = max(maxInner.r, maxOuter.r * (0.45 + 0.25 * pulse));
  float hovReach = max(maxInner.g, maxOuter.g * 0.42);

  float selEdge = clamp(selReach * (1.0 - center.r), 0.0, 1.0);
  float hovEdge = clamp(hovReach * (1.0 - center.g), 0.0, 1.0);

  float selA = selEdge * mix(0.74, 1.0, pulse);
  float hovA = hovEdge * 0.78;

  float outA = selA + hovA * (1.0 - selA);
  if (outA <= 0.001) discard;

  vec3 selColor = mix(vec3(0.08, 0.72, 0.70), vec3(0.24, 0.96, 0.88), pulse);
  vec3 hovColor = vec3(0.82, 0.67, 0.36);

  vec3 outRgb = (selColor * selA + hovColor * hovA * (1.0 - selA)) / outA;
  gl_FragColor = vec4(outRgb, outA);
}
`;

function normalizeInput(items) {
  if (!items) return [];
  if (Array.isArray(items)) return items.filter(Boolean);
  if (items instanceof Set) return Array.from(items).filter(Boolean);
  return [items];
}

function isHierarchyVisible(obj) {
  for (let cur = obj; cur; cur = cur.parent) {
    if (!cur.visible) return false;
  }
  return true;
}

function collectMeshes(roots, bit, stateMap) {
  for (let i = 0; i < roots.length; i++) {
    const root = roots[i];
    if (!isHierarchyVisible(root)) continue;
    root.traverseVisible((node) => {
      if (node.isMesh) {
        stateMap.set(node, (stateMap.get(node) || 0) | bit);
      }
    });
  }
}

function findScene(stateMap) {
  for (const mesh of stateMap.keys()) {
    let cur = mesh;
    while (cur.parent) cur = cur.parent;
    if (cur.isScene) return cur;
  }
  return null;
}

function isOccluder(mat) {
  return Boolean(mat && mat.visible !== false && mat.depthWrite !== false && !mat.transparent);
}

export function createHighlight(renderer) {
  let disposed = false;
  let selectedRoots = [];
  let hoverRoots = [];

  const sizeVec = new T.Vector2();
  const prevClearColor = new T.Color();
  const stateMap = new Map();

  const maxSamples = renderer.capabilities?.maxSamples || 0;
  const rt = new T.WebGLRenderTarget(1, 1, {
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    format: T.RGBAFormat,
    type: T.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
    samples: Math.min(4, maxSamples),
  });

  const hiddenMat = new T.MeshBasicMaterial({ visible: false });
  const depthMaterials = SIDES.map(
    (side) =>
      new T.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        side,
        fog: false,
        toneMapped: false,
      })
  );

  const maskMaterials = [];
  for (let c = 0; c < MASK_COLORS.length; c++) {
    for (let s = 0; s < SIDES.length; s++) {
      maskMaterials.push(
        new T.MeshBasicMaterial({
          color: MASK_COLORS[c],
          side: SIDES[s],
          depthTest: true,
          depthWrite: true,
          depthFunc: T.LessEqualDepth,
          blending: T.NoBlending,
          transparent: false,
          fog: false,
          toneMapped: false,
        })
      );
    }
  }

  const quadGeo = new T.PlaneGeometry(2, 2);
  const quadMat = new T.ShaderMaterial({
    uniforms: {
      tMask: { value: rt.texture },
      uTexelSize: { value: new T.Vector2(1, 1) },
      uScale: { value: 1 },
      uTime: { value: 0 },
    },
    vertexShader: COMPOSITE_VERT,
    fragmentShader: COMPOSITE_FRAG,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: T.NormalBlending,
    toneMapped: false,
  });
  const quadMesh = new T.Mesh(quadGeo, quadMat);
  quadMesh.frustumCulled = false;
  const quadScene = new T.Scene();
  quadScene.add(quadMesh);
  const quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  function getDepthMat(side) {
    if (side === T.DoubleSide) return depthMaterials[2];
    if (side === T.BackSide) return depthMaterials[1];
    return depthMaterials[0];
  }

  function getMaskMat(state, side) {
    const s = side === T.DoubleSide ? 2 : side === T.BackSide ? 1 : 0;
    return maskMaterials[(state - 1) * 3 + s];
  }

  function toDepthMaterial(orig) {
    if (!orig) return hiddenMat;
    if (Array.isArray(orig)) {
      return orig.map((m) => (isOccluder(m) ? getDepthMat(m.side) : hiddenMat));
    }
    return isOccluder(orig) ? getDepthMat(orig.side) : hiddenMat;
  }

  function toMaskMaterial(state, orig) {
    if (!orig) return hiddenMat;
    if (Array.isArray(orig)) {
      return orig.map((m) => (m && m.visible !== false ? getMaskMat(state, m.side) : hiddenMat));
    }
    return orig.visible !== false ? getMaskMat(state, orig.side) : hiddenMat;
  }

  function select(arrayOfMeshesOrGroups) {
    if (disposed) return;
    selectedRoots = normalizeInput(arrayOfMeshesOrGroups);
  }

  function hover(arrayOfMeshesOrGroups) {
    if (disposed) return;
    hoverRoots = normalizeInput(arrayOfMeshesOrGroups);
  }

  function renderWithSceneOcclusion(scene, camera) {
    const matObjs = [];
    const matOrigs = [];
    const visObjs = [];
    const visOrigs = [];

    const prevBg = scene.background;
    const prevEnv = scene.environment;
    const prevFog = scene.fog;
    const prevOverride = scene.overrideMaterial;
    const prevBefore = scene.onBeforeRender;
    const prevAfter = scene.onAfterRender;

    try {
      scene.background = null;
      scene.environment = null;
      scene.fog = null;
      scene.overrideMaterial = null;
      scene.onBeforeRender = NOOP;
      scene.onAfterRender = NOOP;

      scene.traverseVisible((obj) => {
        if (obj.isMesh) {
          const orig = obj.material;
          matObjs.push(obj);
          matOrigs.push(orig);
          obj.material = stateMap.has(obj) ? hiddenMat : toDepthMaterial(orig);
        } else if (obj.isLine || obj.isPoints || obj.isSprite) {
          visObjs.push(obj);
          visOrigs.push(obj.visible);
        }
      });

      for (let i = 0; i < visObjs.length; i++) {
        visObjs[i].visible = false;
      }

      // Pass 1: occluder depth into render target
      renderer.render(scene, camera);

      // Pass 2: silhouette mask of selected/hovered meshes against occluder depth
      for (let i = 0; i < matObjs.length; i++) {
        const obj = matObjs[i];
        const st = stateMap.get(obj);
        obj.material = st ? toMaskMaterial(st, matOrigs[i]) : hiddenMat;
      }

      renderer.render(scene, camera);
    } finally {
      for (let i = 0; i < matObjs.length; i++) {
        matObjs[i].material = matOrigs[i];
      }
      for (let i = 0; i < visObjs.length; i++) {
        visObjs[i].visible = visOrigs[i];
      }
      scene.background = prevBg;
      scene.environment = prevEnv;
      scene.fog = prevFog;
      scene.overrideMaterial = prevOverride;
      scene.onBeforeRender = prevBefore;
      scene.onAfterRender = prevAfter;
    }
  }

  function renderDetachedMeshes(camera) {
    for (const [mesh, st] of stateMap.entries()) {
      const origMat = mesh.material;
      const hiddenChildren = [];
      for (let i = 0; i < mesh.children.length; i++) {
        const child = mesh.children[i];
        if (child.visible) {
          hiddenChildren.push(child);
          child.visible = false;
        }
      }
      try {
        mesh.material = toMaskMaterial(st, origMat);
        renderer.render(mesh, camera);
      } finally {
        mesh.material = origMat;
        for (let i = 0; i < hiddenChildren.length; i++) {
          hiddenChildren[i].visible = true;
        }
      }
    }
  }

  function draw(camera, timeInSeconds) {
    if (disposed || !camera) return;
    if (selectedRoots.length === 0 && hoverRoots.length === 0) return;

    stateMap.clear();
    collectMeshes(selectedRoots, 1, stateMap);
    collectMeshes(hoverRoots, 2, stateMap);
    if (stateMap.size === 0) return;

    renderer.getDrawingBufferSize(sizeVec);
    const width = Math.floor(sizeVec.x);
    const height = Math.floor(sizeVec.y);
    if (width <= 0 || height <= 0) return;

    if (rt.width !== width || rt.height !== height) {
      rt.setSize(width, height);
    }

    const scene = findScene(stateMap);

    const prevTarget = renderer.getRenderTarget();
    const prevCubeFace = renderer.getActiveCubeFace();
    const prevMipmapLevel = renderer.getActiveMipmapLevel();
    const prevAutoClear = renderer.autoClear;
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const prevXrEnabled = renderer.xr.enabled;

    try {
      renderer.shadowMap.autoUpdate = false;
      renderer.xr.enabled = false;
      renderer.autoClear = false;

      renderer.setRenderTarget(rt);
      renderer.setClearColor(ZERO_COLOR, 0);
      renderer.clear(true, true, false);

      if (scene) {
        renderWithSceneOcclusion(scene, camera);
      } else {
        renderDetachedMeshes(camera);
      }

      if (prevTarget) {
        renderer.setRenderTarget(prevTarget, prevCubeFace, prevMipmapLevel);
      } else {
        renderer.setRenderTarget(null);
      }

      quadMat.uniforms.tMask.value = rt.texture;
      quadMat.uniforms.uTexelSize.value.set(1 / width, 1 / height);
      quadMat.uniforms.uScale.value = renderer.getPixelRatio();
      quadMat.uniforms.uTime.value = Number.isFinite(timeInSeconds) ? timeInSeconds : 0;

      renderer.render(quadScene, quadCamera);
    } finally {
      if (prevTarget) {
        renderer.setRenderTarget(prevTarget, prevCubeFace, prevMipmapLevel);
      } else {
        renderer.setRenderTarget(null);
      }
      renderer.autoClear = prevAutoClear;
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
      renderer.xr.enabled = prevXrEnabled;
      stateMap.clear();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    selectedRoots = [];
    hoverRoots = [];
    stateMap.clear();

    rt.dispose();
    hiddenMat.dispose();
    for (let i = 0; i < depthMaterials.length; i++) {
      depthMaterials[i].dispose();
    }
    for (let i = 0; i < maskMaterials.length; i++) {
      maskMaterials[i].dispose();
    }
    quadGeo.dispose();
    quadMat.dispose();
  }

  return {
    select,
    hover,
    draw,
    dispose,
  };
}