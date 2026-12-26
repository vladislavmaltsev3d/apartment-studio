import * as T from './three.module.min.js';

const TARGET_SCREEN_PX = 95;
const HOVER_SPEED = 16;

const SHAFT_START = 0.06;
const SHAFT_LENGTH = 0.72;
const SHAFT_RADIUS = 0.022;
const CONE_START = 0.78;
const CONE_HEIGHT = 0.22;
const CONE_RADIUS = 0.064;
const CENTER_RADIUS = 0.055;

const RING_RADIUS = 0.62;
const RING_TUBE = 0.018;
const RING_SEGMENTS_RADIAL = 14;
const RING_SEGMENTS_TUBULAR = 72;

const ARROW_HIT_START = 0.1;
const ARROW_HIT_END = 1.04;
const ARROW_HIT_RADIUS = 0.088;
const RING_HIT_TUBE = 0.058;

const BASE_OPACITY = 0.9;
const DIM_OPACITY = 0.28;
const HIGHLIGHT_OPACITY = 1.0;

const AXIS_SPECS = [
  { key: 'x', axis: new T.Vector3(1, 0, 0), baseHex: 0xe5484d, hoverHex: 0xffa4a7 },
  { key: 'y', axis: new T.Vector3(0, 1, 0), baseHex: 0x30a46c, hoverHex: 0x8be2b6 },
  { key: 'z', axis: new T.Vector3(0, 0, 1), baseHex: 0x3b82f6, hoverHex: 0xa1c8ff },
];

const _box = new T.Box3();
const _corners = Array.from({ length: 8 }, () => new T.Vector3());
const _instanceMat = new T.Matrix4();
const _combinedMat = new T.Matrix4();
const _camDir = new T.Vector3();
const _camPos = new T.Vector3();
const _viewDir = new T.Vector3();
const _hitPoint = new T.Vector3();
const _v1 = new T.Vector3();
const _v2 = new T.Vector3();
const _v3 = new T.Vector3();
const _w0 = new T.Vector3();
const _deltaQuat = new T.Quaternion();

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function isFiniteVec3(v) {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function isFiniteQuat(q) {
  return (
    Number.isFinite(q.x) &&
    Number.isFinite(q.y) &&
    Number.isFinite(q.z) &&
    Number.isFinite(q.w)
  );
}

function expandBoxByLocalBox(targetBox, localBox, matrixWorld) {
  const min = localBox.min;
  const max = localBox.max;
  _corners[0].set(min.x, min.y, min.z);
  _corners[1].set(min.x, min.y, max.z);
  _corners[2].set(min.x, max.y, min.z);
  _corners[3].set(min.x, max.y, max.z);
  _corners[4].set(max.x, min.y, min.z);
  _corners[5].set(max.x, min.y, max.z);
  _corners[6].set(max.x, max.y, min.z);
  _corners[7].set(max.x, max.y, max.z);

  for (let i = 0; i < 8; i += 1) {
    _corners[i].applyMatrix4(matrixWorld);
    targetBox.expandByPoint(_corners[i]);
  }
}

function computeBBoxCenter(object, out) {
  object.updateWorldMatrix(true, true);
  _box.makeEmpty();
  let hasGeometry = false;

  const visit = (node) => {
    if (node !== object && !node.visible) return;

    if (node.isMesh) {
      const geom = node.geometry;
      const posAttr = geom && geom.attributes ? geom.attributes.position : null;
      if (posAttr && posAttr.count > 0) {
        if (!geom.boundingBox) {
          geom.computeBoundingBox();
        }
        if (geom.boundingBox && !geom.boundingBox.isEmpty()) {
          if (node.isInstancedMesh && node.count > 0) {
            for (let i = 0; i < node.count; i += 1) {
              node.getMatrixAt(i, _instanceMat);
              _combinedMat.multiplyMatrices(node.matrixWorld, _instanceMat);
              expandBoxByLocalBox(_box, geom.boundingBox, _combinedMat);
              hasGeometry = true;
            }
          } else {
            expandBoxByLocalBox(_box, geom.boundingBox, node.matrixWorld);
            hasGeometry = true;
          }
        }
      }
    }

    const children = node.children;
    for (let i = 0; i < children.length; i += 1) {
      visit(children[i]);
    }
  };

  visit(object);

  if (hasGeometry && !_box.isEmpty()) {
    return _box.getCenter(out);
  }
  return object.getWorldPosition(out);
}

function getViewDirToCamera(camera, point, out) {
  camera.getWorldDirection(_camDir);
  if (camera.isOrthographicCamera) {
    return out.copy(_camDir).negate().normalize();
  }
  camera.getWorldPosition(_camPos);
  out.subVectors(_camPos, point);
  if (out.lengthSq() < 1e-10) {
    return out.copy(_camDir).negate().normalize();
  }
  return out.normalize();
}

function computeGizmoScale(camera, pivot, viewportHeightPx) {
  const heightPx = viewportHeightPx > 0 ? viewportHeightPx : 800;
  let worldHeight = 0;

  if (camera.isOrthographicCamera) {
    const zoom = Math.max(1e-6, camera.zoom || 1);
    worldHeight = Math.abs(camera.top - camera.bottom) / zoom;
  } else if (camera.isPerspectiveCamera) {
    camera.getWorldDirection(_camDir);
    camera.getWorldPosition(_camPos);
    let dist = _v1.subVectors(pivot, _camPos).dot(_camDir);
    if (dist <= 1e-3) {
      dist = Math.max(1e-3, pivot.distanceTo(_camPos));
    }
    const zoom = Math.max(1e-6, camera.zoom || 1);
    const halfFovRad = T.MathUtils.degToRad((camera.fov || 50) * 0.5);
    worldHeight = 2 * dist * (Math.tan(halfFovRad) / zoom);
  } else {
    return 1;
  }

  const scale = (worldHeight / heightPx) * TARGET_SCREEN_PX;
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return Math.max(1e-4, scale);
}

function intersectRayPlaneSigned(ray, plane, out) {
  const denom = plane.normal.dot(ray.direction);
  if (Math.abs(denom) < 1e-6) {
    return { hit: false, t: 0, denom };
  }
  const t = -(ray.origin.dot(plane.normal) + plane.constant) / denom;
  out.copy(ray.direction).multiplyScalar(t).add(ray.origin);
  return { hit: true, t, denom };
}

function closestScalarOnAxis(ray, pivot, axis, camera) {
  _w0.subVectors(ray.origin, pivot);
  const b = ray.direction.dot(axis);
  const denom = 1 - b * b;
  if (denom < 1e-3) return null;
  const d = ray.direction.dot(_w0);
  const e = axis.dot(_w0);
  const s = (e - b * d) / denom;
  const t = s * b - d;
  if (!camera.isOrthographicCamera && t < 0) return null;
  if (!Number.isFinite(s)) return null;
  return s;
}

function makeVisualMaterial(colorHex) {
  return new T.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: BASE_OPACITY,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
}

function makeHitMaterial() {
  return new T.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    colorWrite: false,
    side: T.DoubleSide,
  });
}

export function createGizmo(scene) {
  const root = new T.Group();
  root.name = 'WorldTransformGizmo';
  root.visible = false;
  root.renderOrder = 999;

  const geometries = [];
  const materials = [];
  const handles = [];
  const hitMeshes = [];
  const hitToHandle = new Map();

  const trackGeom = (g) => {
    geometries.push(g);
    return g;
  };
  const trackMat = (m) => {
    materials.push(m);
    return m;
  };

  // Shared geometries
  const centerGeom = trackGeom(new T.SphereGeometry(CENTER_RADIUS, 16, 12));
  const shaftGeom = trackGeom(new T.CylinderGeometry(SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_LENGTH, 16));
  const coneGeom = trackGeom(new T.ConeGeometry(CONE_RADIUS, CONE_HEIGHT, 24));
  const ringGeom = trackGeom(
    new T.TorusGeometry(RING_RADIUS, RING_TUBE, RING_SEGMENTS_RADIAL, RING_SEGMENTS_TUBULAR)
  );
  const arrowHitGeom = trackGeom(
    new T.CylinderGeometry(ARROW_HIT_RADIUS, ARROW_HIT_RADIUS, ARROW_HIT_END - ARROW_HIT_START, 12)
  );
  const ringHitGeom = trackGeom(
    new T.TorusGeometry(RING_RADIUS, RING_HIT_TUBE, 8, 48)
  );

  const hitMaterial = trackMat(makeHitMaterial());
  const centerMaterial = trackMat(
    new T.MeshBasicMaterial({
      color: 0xd4d4d8,
      transparent: true,
      opacity: BASE_OPACITY,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    })
  );

  const centerMesh = new T.Mesh(centerGeom, centerMaterial);
  centerMesh.renderOrder = 1000;
  centerMesh.frustumCulled = false;
  root.add(centerMesh);

  for (let i = 0; i < AXIS_SPECS.length; i += 1) {
    const spec = AXIS_SPECS[i];

    // Translation arrow
    const arrowGroup = new T.Group();
    if (spec.key === 'x') arrowGroup.rotation.z = -Math.PI * 0.5;
    if (spec.key === 'z') arrowGroup.rotation.x = Math.PI * 0.5;

    const arrowMat = trackMat(makeVisualMaterial(spec.baseHex));

    const shaft = new T.Mesh(shaftGeom, arrowMat);
    shaft.position.y = SHAFT_START + SHAFT_LENGTH * 0.5;
    shaft.renderOrder = 1002;
    shaft.frustumCulled = false;

    const cone = new T.Mesh(coneGeom, arrowMat);
    cone.position.y = CONE_START + CONE_HEIGHT * 0.5;
    cone.renderOrder = 1003;
    cone.frustumCulled = false;

    const arrowHit = new T.Mesh(arrowHitGeom, hitMaterial);
    arrowHit.position.y = (ARROW_HIT_START + ARROW_HIT_END) * 0.5;
    arrowHit.frustumCulled = false;

    arrowGroup.add(shaft, cone, arrowHit);
    root.add(arrowGroup);

    const translateHandle = {
      id: `translate_${spec.key}`,
      mode: 'translate',
      axis: spec.axis,
      material: arrowMat,
      baseColor: new T.Color(spec.baseHex),
      hoverColor: new T.Color(spec.hoverHex),
      shaft,
      cone,
      ring: null,
      hoverT: 0,
      opacityT: BASE_OPACITY,
    };
    handles.push(translateHandle);
    hitMeshes.push(arrowHit);
    hitToHandle.set(arrowHit, translateHandle);

    // Rotation torus ring (default torus lies in XY plane, normal = +Z)
    const ringGroup = new T.Group();
    if (spec.key === 'x') ringGroup.rotation.y = Math.PI * 0.5;
    if (spec.key === 'y') ringGroup.rotation.x = -Math.PI * 0.5;

    const ringMat = trackMat(makeVisualMaterial(spec.baseHex));

    const ring = new T.Mesh(ringGeom, ringMat);
    ring.renderOrder = 1001;
    ring.frustumCulled = false;

    const ringHit = new T.Mesh(ringHitGeom, hitMaterial);
    ringHit.frustumCulled = false;

    ringGroup.add(ring, ringHit);
    root.add(ringGroup);

    const rotateHandle = {
      id: `rotate_${spec.key}`,
      mode: 'rotate',
      axis: spec.axis,
      material: ringMat,
      baseColor: new T.Color(spec.baseHex),
      hoverColor: new T.Color(spec.hoverHex),
      shaft: null,
      cone: null,
      ring,
      hoverT: 0,
      opacityT: BASE_OPACITY,
    };
    handles.push(rotateHandle);
    hitMeshes.push(ringHit);
    hitToHandle.set(ringHit, rotateHandle);
  }

  scene.add(root);

  let disposed = false;
  let target = null;
  let hoveredHandle = null;
  let activeHandle = null;
  let currentScale = 1;
  let lastUpdateMs = 0;

  // Drag snapshot state
  const startTargetPos = new T.Vector3();
  const startTargetQuat = new T.Quaternion();
  const startPivot = new T.Vector3();
  const dragAxis = new T.Vector3();
  const dragPlane = new T.Plane();
  const dragStartHit = new T.Vector3();
  const dragPrevVec = new T.Vector3();
  const dragTangent = new T.Vector3();
  let dragMode = null;
  let dragPlaneType = null; // 'plane' | 'line' | 'ringPlane' | 'viewTangent'
  let dragStartAxisOffset = 0;
  let dragAccumAngle = 0;
  let dragRadius = RING_RADIUS;

  function pickHandle(raycaster) {
    if (!raycaster || !raycaster.ray) return null;
    root.updateMatrixWorld(true);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    for (let i = 0; i < hits.length; i += 1) {
      const handle = hitToHandle.get(hits[i].object);
      if (handle) {
        return { handle, hit: hits[i] };
      }
    }
    return null;
  }

  function sampleTranslateOffset(ray, camera) {
    if (dragPlaneType === 'plane') {
      const res = intersectRayPlaneSigned(ray, dragPlane, _hitPoint);
      if (!res.hit || Math.abs(res.denom) < 0.05) return null;
      if (!camera.isOrthographicCamera && res.t < 0) return null;
      const offset = _hitPoint.sub(startPivot).dot(dragAxis);
      return Number.isFinite(offset) ? offset : null;
    }
    if (dragPlaneType === 'line') {
      return closestScalarOnAxis(ray, startPivot, dragAxis, camera);
    }
    return null;
  }

  function end() {
    activeHandle = null;
    dragMode = null;
    dragPlaneType = null;
    dragStartAxisOffset = 0;
    dragAccumAngle = 0;
  }

  function attach(object3D) {
    if (disposed) return;
    end();
    hoveredHandle = null;

    if (!object3D) {
      target = null;
      root.visible = false;
      return;
    }

    target = object3D;
    root.visible = true;
    computeBBoxCenter(target, root.position);
    root.quaternion.identity();
    root.updateMatrixWorld(true);
  }

  function update(camera, viewportHeightPx) {
    if (disposed || !target || !camera) return;

    // Keep gizmo pinned at chosen pivot during active rotation drag
    if (activeHandle && dragMode === 'rotate') {
      root.position.copy(startPivot);
    } else {
      computeBBoxCenter(target, root.position);
    }

    root.quaternion.identity();
    currentScale = computeGizmoScale(camera, root.position, viewportHeightPx);
    root.scale.setScalar(currentScale);
    root.updateMatrixWorld(true);

    // Smooth hover/active highlighting
    const now = nowMs();
    const dt = lastUpdateMs === 0 ? 1 / 60 : Math.min(0.1, Math.max(0, (now - lastUpdateMs) * 0.001));
    lastUpdateMs = now;
    const blend = 1 - Math.exp(-HOVER_SPEED * dt);

    for (let i = 0; i < handles.length; i += 1) {
      const h = handles[i];
      const isHighlighted = activeHandle ? activeHandle === h : hoveredHandle === h;
      const targetHover = isHighlighted ? 1 : 0;
      const targetOpacity = activeHandle
        ? (activeHandle === h ? HIGHLIGHT_OPACITY : DIM_OPACITY)
        : (hoveredHandle === h ? HIGHLIGHT_OPACITY : BASE_OPACITY);

      h.hoverT += (targetHover - h.hoverT) * blend;
      h.opacityT += (targetOpacity - h.opacityT) * blend;

      h.material.color.lerpColors(h.baseColor, h.hoverColor, h.hoverT);
      h.material.opacity = h.opacityT;

      if (h.shaft && h.cone) {
        const thick = 1 + 0.24 * h.hoverT;
        h.shaft.scale.set(thick, 1, thick);
        h.cone.scale.set(thick, 1 + 0.08 * h.hoverT, thick);
      } else if (h.ring) {
        const ringScale = 1 + 0.025 * h.hoverT;
        h.ring.scale.setScalar(ringScale);
      }
    }

    const centerTargetOpacity = activeHandle ? DIM_OPACITY : BASE_OPACITY;
    centerMaterial.opacity += (centerTargetOpacity - centerMaterial.opacity) * blend;
  }

  function hover(raycaster) {
    if (disposed || !target || !root.visible) {
      hoveredHandle = null;
      return false;
    }

    if (activeHandle) {
      hoveredHandle = activeHandle;
      return true;
    }

    const picked = pickHandle(raycaster);
    hoveredHandle = picked ? picked.handle : null;
    return Boolean(picked);
  }

  function start(raycaster, camera) {
    if (disposed || !target || !root.visible || !raycaster || !raycaster.ray || !camera) {
      return false;
    }

    const picked = pickHandle(raycaster);
    if (!picked) return false;

    const handle = picked.handle;
    const hit = picked.hit;
    const ray = raycaster.ray;

    target.updateWorldMatrix(true, true);
    target.getWorldPosition(startTargetPos);
    target.getWorldQuaternion(startTargetQuat);
    computeBBoxCenter(target, startPivot);

    dragAxis.copy(handle.axis).normalize();
    dragMode = handle.mode;
    dragStartHit.copy(hit.point);
    dragAccumAngle = 0;

    getViewDirToCamera(camera, startPivot, _viewDir);

    if (dragMode === 'translate') {
      const axisDot = Math.abs(_viewDir.dot(dragAxis));
      _v2.crossVectors(_viewDir, dragAxis);

      dragPlaneType = null;
      if (axisDot < 0.96 && _v2.lengthSq() > 1e-6) {
        _v3.crossVectors(dragAxis, _v2).normalize();
        dragPlane.setFromNormalAndCoplanarPoint(_v3, startPivot);
        dragPlaneType = 'plane';
        const initialOffset = sampleTranslateOffset(ray, camera);
        if (initialOffset === null) {
          dragPlaneType = null;
        } else {
          dragStartAxisOffset = initialOffset;
        }
      }

      if (dragPlaneType === null) {
        dragPlaneType = 'line';
        const initialOffset = sampleTranslateOffset(ray, camera);
        if (initialOffset === null) {
          end();
          return false;
        }
        dragStartAxisOffset = initialOffset;
      }
    } else {
      // Rotation: prefer ring plane when not edge-on, fallback to view-facing tangent plane
      const viewDot = Math.abs(_viewDir.dot(dragAxis));
      dragPlaneType = null;

      if (viewDot >= 0.2) {
        dragPlane.setFromNormalAndCoplanarPoint(dragAxis, startPivot);
        const res = intersectRayPlaneSigned(ray, dragPlane, _hitPoint);
        const validT = camera.isOrthographicCamera || res.t >= 0;
        if (res.hit && validT && Math.abs(res.denom) >= 0.08) {
          _v2.subVectors(_hitPoint, startPivot);
          if (_v2.lengthSq() > 1e-8) {
            dragPrevVec.copy(_v2).normalize();
            dragPlaneType = 'ringPlane';
          }
        }
      }

      if (dragPlaneType === null) {
        dragPlane.setFromNormalAndCoplanarPoint(_viewDir, dragStartHit);
        _v2.subVectors(dragStartHit, startPivot);
        _v2.addScaledVector(dragAxis, -_v2.dot(dragAxis));

        let tangentValid = false;
        if (_v2.lengthSq() > 1e-8) {
          _v3.crossVectors(dragAxis, _v2).normalize();
          // Project tangent onto view plane for stable screen-space response
          _v3.addScaledVector(_viewDir, -_v3.dot(_viewDir));
          if (_v3.length() > 0.25) {
            dragTangent.copy(_v3).normalize();
            tangentValid = true;
          }
        }

        if (!tangentValid) {
          dragTangent.crossVectors(dragAxis, _viewDir);
          if (dragTangent.lengthSq() < 1e-8) {
            end();
            return false;
          }
          dragTangent.normalize();
        }

        dragRadius = Math.max(1e-4, RING_RADIUS * currentScale);
        dragPlaneType = 'viewTangent';
      }
    }

    activeHandle = handle;
    hoveredHandle = handle;
    return true;
  }

  function move(raycaster, camera) {
    if (disposed || !activeHandle || !target || !raycaster || !raycaster.ray || !camera) {
      return null;
    }

    const ray = raycaster.ray;

    if (dragMode === 'translate') {
      const currentOffset = sampleTranslateOffset(ray, camera);
      if (currentOffset === null) return null;

      const deltaS = currentOffset - dragStartAxisOffset;
      const proposedPos = new T.Vector3().copy(startTargetPos).addScaledVector(dragAxis, deltaS);
      const proposedQuat = new T.Quaternion().copy(startTargetQuat);

      if (!isFiniteVec3(proposedPos) || !isFiniteQuat(proposedQuat)) return null;
      return { position: proposedPos, quaternion: proposedQuat };
    }

    if (dragMode === 'rotate') {
      let angle = 0;

      if (dragPlaneType === 'ringPlane') {
        const res = intersectRayPlaneSigned(ray, dragPlane, _hitPoint);
        if (!res.hit || Math.abs(res.denom) < 0.05) return null;
        if (!camera.isOrthographicCamera && res.t < 0) return null;

        _v2.subVectors(_hitPoint, startPivot);
        if (_v2.lengthSq() < 1e-8) return null;
        _v2.normalize();

        _v3.crossVectors(dragPrevVec, _v2);
        const stepAngle = Math.atan2(_v3.dot(dragAxis), dragPrevVec.dot(_v2));
        if (!Number.isFinite(stepAngle)) return null;

        dragAccumAngle += stepAngle;
        dragPrevVec.copy(_v2);
        angle = dragAccumAngle;
      } else if (dragPlaneType === 'viewTangent') {
        const res = intersectRayPlaneSigned(ray, dragPlane, _hitPoint);
        if (!res.hit || Math.abs(res.denom) < 0.05) return null;
        if (!camera.isOrthographicCamera && res.t < 0) return null;

        const deltaDist = _v2.subVectors(_hitPoint, dragStartHit).dot(dragTangent);
        angle = deltaDist / dragRadius;
        if (!Number.isFinite(angle)) return null;
      } else {
        return null;
      }

      _deltaQuat.setFromAxisAngle(dragAxis, angle);

      const proposedQuat = new T.Quaternion()
        .multiplyQuaternions(_deltaQuat, startTargetQuat)
        .normalize();

      const proposedPos = new T.Vector3()
        .subVectors(startTargetPos, startPivot)
        .applyQuaternion(_deltaQuat)
        .add(startPivot);

      if (!isFiniteVec3(proposedPos) || !isFiniteQuat(proposedQuat)) return null;
      return { position: proposedPos, quaternion: proposedQuat };
    }

    return null;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    end();
    target = null;
    hoveredHandle = null;

    if (root.parent) {
      root.parent.remove(root);
    }

    for (let i = 0; i < geometries.length; i += 1) {
      geometries[i].dispose();
    }
    for (let i = 0; i < materials.length; i += 1) {
      materials[i].dispose();
    }
    geometries.length = 0;
    materials.length = 0;
    hitMeshes.length = 0;
    hitToHandle.clear();
  }

  return {
    attach,
    update,
    hover,
    start,
    move,
    end,
    dispose,
  };
}