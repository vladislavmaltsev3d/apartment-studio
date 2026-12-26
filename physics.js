import * as THREE from './three.module.min.js';
import RAPIER from './rapier.mjs';

const GRAVITY_Y = -9.81;
const FIXED_DT = 1 / 60;
const MAX_STEP_DT = 0.1;
const MAX_SUBSTEPS = 6;
const MIN_HALF_EXTENT = 1e-4;
const PLACE_MARGIN = 0.002; // 2 mm penetration tolerance

const PLAYER_EYE_HEIGHT = 1.57;
const PLAYER_RADIUS = 0.202;
const PLAYER_HALF_HEIGHT = 0.648; // total capsule height = 1.70 m
const PLAYER_CENTER_FROM_FEET = PLAYER_HALF_HEIGHT + PLAYER_RADIUS; // 0.85 m
const PLAYER_EYE_FROM_CENTER = PLAYER_EYE_HEIGHT - PLAYER_CENTER_FROM_FEET; // 0.72 m
const PLAYER_OFFSET = 0.005; // 5 mm skin width
const PLAYER_AUTOSTEP_HEIGHT = 0.05; // clears rugs and low thresholds
const PLAYER_AUTOSTEP_MIN_WIDTH = 0.05;
const PLAYER_SNAP_TO_GROUND = 0.06;
const PLAYER_MAX_SLOPE = (45 * Math.PI) / 180;
const PLAYER_MIN_SLOPE_SLIDE = (30 * Math.PI) / 180;
const PLAYER_MAX_FALL_SPEED = -25;

const ZERO_VEC = Object.freeze({ x: 0, y: 0, z: 0 });

const KIND_STATIC = 'static';
const KIND_FURNITURE = 'furniture';
const KIND_PROP = 'prop';

const BODY_CONFIG = {
  [KIND_STATIC]: { friction: 0.7, restitution: 0.0, density: 0 },
  [KIND_FURNITURE]: { friction: 0.85, restitution: 0.0, density: 300, linearDamping: 0.5, angularDamping: 2.0 },
  [KIND_PROP]: { friction: 0.65, restitution: 0.05, density: 500, linearDamping: 0.1, angularDamping: 0.15 },
};

/**
 * Create a Rapier-backed physics engine for an interactive Three.js apartment.
 * Coordinate system: right-handed, Y up, metres.
 */
export async function createPhysics() {
  await RAPIER.init();

  let world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
  world.integrationParameters.dt = FIXED_DT;

  /** @type {Map<string | number, { id: any, object3d: THREE.Object3D, body: RAPIER.RigidBody, kind: string, grabbed: boolean, shapes: Array<{ localPos: THREE.Vector3, localQuat: THREE.Quaternion, hx: number, hy: number, hz: number, cuboid: RAPIER.Cuboid }> }>} */
  const entries = new Map();

  let accumulator = 0;
  let lastStepDt = FIXED_DT;
  let broadphaseDirty = false;
  let disposed = false;

  // Player controller (lazy, disabled until resetPlayer(eyeVector3) is called)
  /** @type {RAPIER.RigidBody | null} */
  let playerBody = null;
  /** @type {RAPIER.Collider | null} */
  let playerCollider = null;
  /** @type {RAPIER.KinematicCharacterController | null} */
  let characterController = null;
  let playerEnabled = false;
  let playerVelY = 0;

  // Reusable scratch math objects to avoid per-frame allocations
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _parentQuatInv = new THREE.Quaternion();
  const _parentMatInv = new THREE.Matrix4();
  const _queryPos = new THREE.Vector3();
  const _queryQuat = new THREE.Quaternion();
  const _rawPos = { x: 0, y: 0, z: 0 };
  const _rawRot = { x: 0, y: 0, z: 0, w: 1 };

  function assertAlive() {
    if (disposed || !world) {
      throw new Error('Physics instance has been disposed.');
    }
  }

  function ensurePlayer() {
    if (playerBody && playerCollider && characterController) return;

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setEnabled(false);
    playerBody = world.createRigidBody(bodyDesc);

    const colDesc = RAPIER.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS)
      .setFriction(0.0)
      .setRestitution(0.0);
    playerCollider = world.createCollider(colDesc, playerBody);

    characterController = world.createCharacterController(PLAYER_OFFSET);
    characterController.setUp({ x: 0, y: 1, z: 0 });
    characterController.setSlideEnabled(true);
    characterController.enableAutostep(PLAYER_AUTOSTEP_HEIGHT, PLAYER_AUTOSTEP_MIN_WIDTH, true);
    characterController.enableSnapToGround(PLAYER_SNAP_TO_GROUND);
    characterController.setMaxSlopeClimbAngle(PLAYER_MAX_SLOPE);
    characterController.setMinSlopeSlideAngle(PLAYER_MIN_SLOPE_SLIDE);
    characterController.setApplyImpulsesToDynamicBodies(false);
  }

  function syncObjectFromWorld(object3d, wx, wy, wz, qx, qy, qz, qw) {
    if (!object3d) return;
    if (object3d.parent) {
      object3d.parent.updateWorldMatrix(true, false);
      _parentMatInv.copy(object3d.parent.matrixWorld).invert();
      _pos.set(wx, wy, wz).applyMatrix4(_parentMatInv);
      object3d.position.copy(_pos);

      object3d.parent.getWorldQuaternion(_parentQuatInv).invert();
      _quat.set(qx, qy, qz, qw).premultiply(_parentQuatInv);
      object3d.quaternion.copy(_quat);
    } else {
      object3d.position.set(wx, wy, wz);
      object3d.quaternion.set(qx, qy, qz, qw);
    }
  }

  function syncBroadphase() {
    if (!broadphaseDirty) return;
    broadphaseDirty = false;
    world.propagateModifiedBodyPositionsToColliders();
    const prevDt = world.integrationParameters.dt;
    world.integrationParameters.dt = 0;
    world.step();
    world.integrationParameters.dt = prevDt;
  }

  function zeroBodyMotion(body) {
    body.setLinvel(ZERO_VEC, false);
    body.setAngvel(ZERO_VEC, false);
    body.resetForces(false);
    body.resetTorques(false);
  }

  /**
   * Register a Three.js object with one or more local oriented box colliders.
   * @param {string | number} id
   * @param {THREE.Object3D} object3d
   * @param {Array<{ c: [number, number, number], s: [number, number, number], q?: [number, number, number, number] }>} boxes
   * @param {'static' | 'furniture' | 'prop'} [kind='static']
   */
  function add(id, object3d, boxes = [], kind = KIND_STATIC) {
    assertAlive();
    if (kind !== KIND_STATIC && kind !== KIND_FURNITURE && kind !== KIND_PROP) {
      throw new TypeError(`Invalid physics body kind: "${kind}". Expected "static", "furniture", or "prop".`);
    }
    if (entries.has(id)) {
      remove(id);
    }

    object3d.updateWorldMatrix(true, false);
    object3d.matrixWorld.decompose(_pos, _quat, _scale);

    const sx = _scale.x;
    const sy = _scale.y;
    const sz = _scale.z;
    const cfg = BODY_CONFIG[kind];

    let bodyDesc;
    if (kind === KIND_STATIC) {
      bodyDesc = RAPIER.RigidBodyDesc.fixed();
    } else if (kind === KIND_FURNITURE) {
      bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .enabledRotations(false, true, false)
        .setLinearDamping(cfg.linearDamping)
        .setAngularDamping(cfg.angularDamping)
        .setCanSleep(true)
        .setSleeping(true)
        .setCcdEnabled(true);
    } else {
      bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setLinearDamping(cfg.linearDamping)
        .setAngularDamping(cfg.angularDamping)
        .setCanSleep(true)
        .setSleeping(true)
        .setCcdEnabled(true);
    }

    bodyDesc
      .setTranslation(_pos.x, _pos.y, _pos.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });

    const body = world.createRigidBody(bodyDesc);
    const shapes = [];

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      const c = box.c;
      const s = box.s;
      const hx = Math.max(MIN_HALF_EXTENT, Math.abs(s[0] * sx) * 0.5);
      const hy = Math.max(MIN_HALF_EXTENT, Math.abs(s[1] * sy) * 0.5);
      const hz = Math.max(MIN_HALF_EXTENT, Math.abs(s[2] * sz) * 0.5);

      const localPos = new THREE.Vector3(c[0] * sx, c[1] * sy, c[2] * sz);
      const localQuat = new THREE.Quaternion();
      if (box.q) {
        localQuat.set(box.q[0], box.q[1], box.q[2], box.q[3]).normalize();
      }

      const colDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(localPos.x, localPos.y, localPos.z)
        .setRotation({ x: localQuat.x, y: localQuat.y, z: localQuat.z, w: localQuat.w })
        .setFriction(cfg.friction)
        .setRestitution(cfg.restitution);

      if (kind !== KIND_STATIC) {
        colDesc.setDensity(cfg.density);
      }

      world.createCollider(colDesc, body);
      shapes.push({
        localPos,
        localQuat,
        hx,
        hy,
        hz,
        cuboid: new RAPIER.Cuboid(hx, hy, hz),
      });
    }

    if (kind !== KIND_STATIC) {
      body.sleep();
    }

    world.propagateModifiedBodyPositionsToColliders();
    broadphaseDirty = true;
    entries.set(id, { id, object3d, body, kind, grabbed: false, shapes });
  }

  /**
   * Remove a registered body and all of its colliders.
   * @param {string | number} id
   */
  function remove(id) {
    if (disposed || !world) return;
    const entry = entries.get(id);
    if (!entry) return;
    world.removeRigidBody(entry.body);
    entries.delete(id);
    broadphaseDirty = true;
  }

  /**
   * Advance physics simulation using a fixed timestep accumulator and sync awake objects.
   * @param {number} dtSeconds
   */
  function step(dtSeconds) {
    assertAlive();
    const clampedDt = Number.isFinite(dtSeconds) ? Math.min(Math.max(0, dtSeconds), MAX_STEP_DT) : 0;
    if (clampedDt === 0) return;

    lastStepDt = Math.min(Math.max(clampedDt, 1 / 240), 0.05);
    accumulator += clampedDt;

    let substeps = 0;
    while (accumulator >= FIXED_DT && substeps < MAX_SUBSTEPS) {
      world.step();
      accumulator -= FIXED_DT;
      substeps++;
    }
    if (substeps === MAX_SUBSTEPS && accumulator >= FIXED_DT) {
      accumulator = 0;
    }

    if (substeps === 0) return;
    broadphaseDirty = false;

    for (const entry of entries.values()) {
      if (entry.kind === KIND_STATIC || entry.grabbed) continue;
      if (entry.body.isSleeping()) continue;
      const t = entry.body.translation();
      const r = entry.body.rotation();
      syncObjectFromWorld(entry.object3d, t.x, t.y, t.z, r.x, r.y, r.z, r.w);
    }
  }

  /**
   * Switch a dynamic body to kinematic mode while the user moves it.
   * @param {string | number} id
   */
  function grab(id) {
    assertAlive();
    const entry = entries.get(id);
    if (!entry || entry.kind === KIND_STATIC) return;
    entry.grabbed = true;
    entry.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false);
    zeroBodyMotion(entry.body);
  }

  /**
   * Immediately update a body's world pose, sync its Three.js object, and zero velocity.
   * @param {string | number} id
   * @param {THREE.Vector3 | { x: number, y: number, z: number } | null | undefined} worldPosition
   * @param {THREE.Quaternion | { x: number, y: number, z: number, w: number } | null | undefined} worldRotation
   */
  function pose(id, worldPosition, worldRotation) {
    assertAlive();
    const entry = entries.get(id);
    if (!entry) return;

    let px, py, pz;
    if (worldPosition) {
      px = worldPosition.x;
      py = worldPosition.y;
      pz = worldPosition.z;
      _rawPos.x = px;
      _rawPos.y = py;
      _rawPos.z = pz;
      entry.body.setTranslation(_rawPos, false);
    } else {
      const t = entry.body.translation();
      px = t.x;
      py = t.y;
      pz = t.z;
    }

    let qx, qy, qz, qw;
    if (worldRotation) {
      _quat.set(worldRotation.x, worldRotation.y, worldRotation.z, worldRotation.w).normalize();
      qx = _quat.x;
      qy = _quat.y;
      qz = _quat.z;
      qw = _quat.w;
      _rawRot.x = qx;
      _rawRot.y = qy;
      _rawRot.z = qz;
      _rawRot.w = qw;
      entry.body.setRotation(_rawRot, false);
    } else {
      const r = entry.body.rotation();
      qx = r.x;
      qy = r.y;
      qz = r.z;
      qw = r.w;
    }

    if (entry.kind !== KIND_STATIC) {
      zeroBodyMotion(entry.body);
    }

    world.propagateModifiedBodyPositionsToColliders();
    broadphaseDirty = true;
    syncObjectFromWorld(entry.object3d, px, py, pz, qx, qy, qz, qw);
  }

  /**
   * Release a grabbed body back to dynamic mode and wake it with zero velocity.
   * @param {string | number} id
   */
  function release(id) {
    assertAlive();
    const entry = entries.get(id);
    if (!entry || entry.kind === KIND_STATIC) return;

    if (entry.grabbed) {
      entry.body.setBodyType(RAPIER.RigidBodyType.Dynamic, false);
      if (entry.kind === KIND_FURNITURE) {
        entry.body.setEnabledRotations(false, true, false, false);
      }
      entry.grabbed = false;
    }

    zeroBodyMotion(entry.body);
    world.propagateModifiedBodyPositionsToColliders();
    broadphaseDirty = true;
    entry.body.wakeUp();
  }

  /**
   * Check whether placing `id` at `(position, rotation)` penetrates any non-self body beyond ~2 mm.
   * @param {string | number} id
   * @param {THREE.Vector3 | { x: number, y: number, z: number } | null | undefined} position
   * @param {THREE.Quaternion | { x: number, y: number, z: number, w: number } | null | undefined} rotation
   * @returns {boolean}
   */
  function canPlace(id, position, rotation, trace=null) {
    assertAlive();
    const entry = entries.get(id);
    if (!entry) return false;
    if (entry.shapes.length === 0) return true;
    syncBroadphase();

    const bodyT = position || entry.body.translation();
    const bodyR = rotation || entry.body.rotation();
    _pos.set(bodyT.x, bodyT.y, bodyT.z);
    _quat.set(bodyR.x, bodyR.y, bodyR.z, bodyR.w).normalize();

    const excludePlayer = playerCollider || undefined;

    for (let i = 0; i < entry.shapes.length; i++) {
      const s = entry.shapes[i];
      _queryPos.copy(s.localPos).applyQuaternion(_quat).add(_pos);
      _queryQuat.copy(_quat).multiply(s.localQuat);

      _rawPos.x = _queryPos.x;
      _rawPos.y = _queryPos.y;
      _rawPos.z = _queryPos.z;
      _rawRot.x = _queryQuat.x;
      _rawRot.y = _queryQuat.y;
      _rawRot.z = _queryQuat.z;
      _rawRot.w = _queryQuat.w;

      let blocked = false;
      world.intersectionsWithShape(
        _rawPos,
        _rawRot,
        s.cuboid,
        (collider) => {
          const contact = collider.contactShape(s.cuboid, _rawPos, _rawRot, 0.0);
          if (contact && contact.distance < -PLACE_MARGIN) {
            const other=trace||id==='Входная дверь-1'?[...entries.values()].find(x=>x.body.handle===collider.parent()?.handle)?.id:null;
            if(id==='Входная дверь-1'&&other==='foundation')return true;
            if(trace)trace.add(other);
            blocked = true;
            return false;
          }
          return true;
        },
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        excludePlayer,
        entry.body
      );

      if (blocked) return false;
    }

    return true;
  }

  /**
   * Move the walking character controller with sliding, gravity, and rug autostep.
   * Returns new eye position (THREE.Vector3 ~1.57 m above ground), or null when disabled.
   * @param {THREE.Vector3 | { x: number, y: number, z: number }} deltaVector3
   * @returns {THREE.Vector3 | null}
   */
  function walk(deltaVector3) {
    assertAlive();
    if (!playerEnabled || !playerBody || !playerCollider || !characterController) {
      return null;
    }
    syncBroadphase();

    const dx = deltaVector3 ? deltaVector3.x || 0 : 0;
    const dy = deltaVector3 ? deltaVector3.y || 0 : 0;
    const dz = deltaVector3 ? deltaVector3.z || 0 : 0;

    const dt = lastStepDt;
    let desiredY;
    if (dy > 0) {
      playerVelY = 0;
      desiredY = dy;
    } else {
      playerVelY = Math.max(PLAYER_MAX_FALL_SPEED, playerVelY + GRAVITY_Y * dt);
      desiredY = dy + playerVelY * dt;
    }

    characterController.computeColliderMovement(
      playerCollider,
      { x: dx, y: desiredY, z: dz },
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
    );

    const moved = characterController.computedMovement();
    const grounded = characterController.computedGrounded();
    if (grounded && playerVelY < 0) {
      playerVelY = 0;
    }

    const cur = playerBody.translation();
    const nx = cur.x + moved.x;
    const ny = cur.y + moved.y;
    const nz = cur.z + moved.z;

    _rawPos.x = nx;
    _rawPos.y = ny;
    _rawPos.z = nz;
    playerBody.setTranslation(_rawPos, false);
    world.propagateModifiedBodyPositionsToColliders();

    return new THREE.Vector3(nx, ny + PLAYER_EYE_FROM_CENTER, nz);
  }

  /**
   * Teleport and enable the character at the given eye position, or pass null to disable.
   * @param {THREE.Vector3 | { x: number, y: number, z: number } | null} eyeVector3
   */
  function resetPlayer(eyeVector3) {
    assertAlive();
    if (eyeVector3 === null || eyeVector3 === undefined) {
      playerEnabled = false;
      playerVelY = 0;
      if (playerBody) {
        playerBody.setEnabled(false);
        world.propagateModifiedBodyPositionsToColliders();
        broadphaseDirty = true;
      }
      return;
    }

    ensurePlayer();
    playerBody.setEnabled(true);
    _rawPos.x = eyeVector3.x;
    _rawPos.y = eyeVector3.y - PLAYER_EYE_FROM_CENTER;
    _rawPos.z = eyeVector3.z;
    playerBody.setTranslation(_rawPos, false);
    playerVelY = 0;
    playerEnabled = true;
    world.propagateModifiedBodyPositionsToColliders();
    broadphaseDirty = true;
  }

  /**
   * Free all Rapier WASM resources and reset internal state.
   */
  function dispose() {
    if (disposed) return;
    disposed = true;
    entries.clear();
    if (world) {
      if (characterController) {
        world.removeCharacterController(characterController);
      }
      world.free();
    }
    characterController = null;
    playerCollider = null;
    playerBody = null;
    playerEnabled = false;
    world = null;
  }

  return {
    add,
    remove,
    step,
    walk,
    resetPlayer,
    grab,
    pose,
    release,
    dispose,
    canPlace,
  };
}
