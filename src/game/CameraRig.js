import * as THREE from 'three';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 0; // 0: F1 Chase, 1: F1 Broadcast T-Cam, 2: Nose Cam
    this.currentPos = new THREE.Vector3(0, 5, 11);
    this.currentLook = new THREE.Vector3(0, 1.2, -10);
    this.smoothHeading = 0;
    this.menuAngle = 0.55;
    this.circuitOrbitAngle = 0.4;

    // Realistic camera physics state
    this.shakeTime = 0;
    this.impactShake = 0;
    this.gLongitudinal = 0; // +accel lag, -braking surge
    this.gLateral = 0;      // cornering G-force bank & offset
    this.smoothRoll = 0;

    // Reusable scratch vectors (zero per-frame GC allocations at 120+ FPS!)
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._toCar = new THREE.Vector3();
    this._screenRight = new THREE.Vector3();
  }

  _setFovSmooth(targetFov, alpha) {
    const next = THREE.MathUtils.lerp(this.camera.fov, targetFov, alpha);
    if (Math.abs(next - this.camera.fov) > 0.015) {
      this.camera.fov = next;
      this.camera.updateProjectionMatrix();
    }
  }

  cycleMode() {
    this.mode = (this.mode + 1) % 3;
    return this.mode;
  }

  triggerImpactShake(intensity = 0.7) {
    this.impactShake = Math.min(1.4, Math.max(this.impactShake, intensity));
  }

  // Front-facing showroom camera anchored strictly to carState.heading so the F1 car
  // NEVER appears backwards on any of the 24 circuits!
  updateMenuOrbit(carState, dt, dragYawOffset = 0, focusRight = false, spinPulse = 0) {
    const cy = carState.y || 0;
    this.menuAngle += dt * 0.45;

    // Heroic front-3/4 arc (±55 deg in front of nose) unless user manually drags 360°
    const localAlpha = (dragYawOffset !== 0)
      ? (0.52 + dragYawOffset + spinPulse)
      : (Math.sin(this.menuAngle) * 0.85 + spinPulse);

    const radius = focusRight ? 6.1 : 7.4;
    const fx = Math.sin(carState.heading);
    const fz = -Math.cos(carState.heading);
    const rx = Math.cos(carState.heading);
    const rz = Math.sin(carState.heading);

    // localAlpha = 0 => dead in front of the front wing!
    const camX = carState.x + (fx * Math.cos(localAlpha) + rx * Math.sin(localAlpha)) * radius;
    const camZ = carState.z + (fz * Math.cos(localAlpha) + rz * Math.sin(localAlpha)) * radius;

    this.camera.position.set(camX, cy + 2.05, camZ);

    const lookTarget = this._lookTarget.set(carState.x, cy + 0.65, carState.z);
    if (focusRight) {
      // Shift look target slightly screen-left so car frames cleanly in the open right area
      const toCar = this._toCar.set(carState.x - camX, 0, carState.z - camZ).normalize();
      const screenRight = this._screenRight.set(-toCar.z, 0, toCar.x);
      lookTarget.addScaledVector(screenRight, -1.25);
    }

    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(lookTarget);
    this._setFovSmooth(48, Math.min(1, dt * 5));
  }

  // Slowly rotating, zoomed-out 3D aerial diorama camera showcasing the entire real 3D F1 circuit
  // framed compactly in the UPPER window cleanly above the bottom voting circuit list!
  updateCircuitPreviewOrbit(bounds, dt) {
    this.circuitOrbitAngle += dt * 0.2;
    const orbitDist = bounds.radius * 2.42;
    const altitude = bounds.radius * 2.18;

    const camX = bounds.centerX + Math.sin(this.circuitOrbitAngle) * orbitDist;
    const camZ = bounds.centerZ + Math.cos(this.circuitOrbitAngle) * orbitDist;

    this.camera.position.set(camX, altitude, camZ);
    // Keep camera strictly upright (never overwrite Euler rotation.z after lookAt, which flips +Z views upside-down!)
    this.camera.up.set(0, 1, 0);
    // Aim significantly below ground center so the entire 3D circuit sits higher up, completely clear of the bottom list
    this.camera.lookAt(bounds.centerX, -bounds.radius * 1.05, bounds.centerZ);
    this._setFovSmooth(52, Math.min(1, dt * 5));
  }

  update(carState, dt, { onKerb = false } = {}) {
    const clampedDt = Math.min(dt, 0.05);
    const cy = carState.y || 0;
    this.shakeTime += clampedDt;

    // Smooth longitudinal G-force (pull back on acceleration/Nitro, surge forward on braking)
    const targetLongG = carState.braking
      ? -1.25
      : carState.nitroActive
        ? 1.55
        : carState.accelerating
          ? Math.min(1.05, carState.speed * 0.016)
          : 0;
    this.gLongitudinal = THREE.MathUtils.lerp(this.gLongitudinal, targetLongG, clampedDt * 6.5);

    // Smooth lateral G-force (cornering lean & apex shift)
    const targetLatG = THREE.MathUtils.clamp(carState.steerAngle * Math.min(1, carState.speed / 35), -1, 1);
    this.gLateral = THREE.MathUtils.lerp(this.gLateral, targetLatG, clampedDt * 6.5);

    // Decay crash impact shake
    this.impactShake *= Math.exp(-7.5 * clampedDt);
    if (this.impactShake < 0.005) this.impactShake = 0;

    // Heading smoothing
    let targetHeading = carState.heading;
    if (carState.speed > 8) {
      const velHeading = Math.atan2(carState.vx, -carState.vz);
      let delta = velHeading - carState.heading;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      targetHeading = carState.heading + delta * 0.35;
    }

    let hDiff = targetHeading - this.smoothHeading;
    while (hDiff > Math.PI) hDiff -= Math.PI * 2;
    while (hDiff < -Math.PI) hDiff += Math.PI * 2;
    this.smoothHeading += hDiff * Math.min(1, 7.0 * clampedDt);

    const fx = Math.sin(this.smoothHeading);
    const fz = -Math.cos(this.smoothHeading);
    const rx = Math.cos(this.smoothHeading);
    const rz = Math.sin(this.smoothHeading);

    const desiredPos = this._desiredPos;
    const desiredLook = this._desiredLook;

    const speedKmh = carState.speed * 3.6;
    const speedNorm = THREE.MathUtils.clamp(speedKmh / 320, 0, 1.25);
    const speedSq = speedNorm * speedNorm;
    const highStretch = THREE.MathUtils.clamp((speedKmh - 130) / 190, 0, 1.35);
    const nitroPull = carState.nitroActive ? 0.28 : 0;

    if (this.mode === 0) {
      // Closer, slightly elevated F1 Chase Cam (TPP) — clear view of track ahead & stays close at top speed!
      const dist = 5.2 + speedSq * 0.65 + highStretch * 0.18 + this.gLongitudinal * 0.35 + nitroPull;
      const latShift = this.gLateral * (0.38 + speedNorm * 0.24);
      const aeroSquat = speedSq * 0.14 + (carState.nitroActive ? 0.06 : 0);
      desiredPos.set(
        carState.x - fx * dist + rx * latShift,
        cy + 2.74 - aeroSquat - this.gLongitudinal * 0.04,
        carState.z - fz * dist + rz * latShift
      );
      desiredLook.set(
        carState.x + fx * (16 + speedNorm * 5.5) + rx * (this.gLateral * 0.95),
        cy + 1.16 - aeroSquat * 0.15,
        carState.z + fz * (16 + speedNorm * 5.5) + rz * (this.gLateral * 0.95)
      );
    } else if (this.mode === 1) {
      // Authentic F1 Broadcast T-Cam above airbox (subtle adrenaline pull-back at high speed)
      const cfx = Math.sin(carState.heading);
      const cfz = -Math.cos(carState.heading);
      const tPull = 0.45 + highStretch * 0.18 + this.gLongitudinal * 0.1 + (carState.nitroActive ? 0.12 : 0);
      desiredPos.set(
        carState.x - cfx * tPull,
        cy + 1.48 - speedSq * 0.05,
        carState.z - cfz * tPull
      );
      desiredLook.set(carState.x + cfx * 28, cy + 1.14, carState.z + cfz * 28);
    } else {
      // Nose / Low Track Cam
      const cfx = Math.sin(carState.heading);
      const cfz = -Math.cos(carState.heading);
      desiredPos.set(carState.x + cfx * (1.1 - highStretch * 0.14), cy + 0.9, carState.z + cfz * (1.1 - highStretch * 0.14));
      desiredLook.set(carState.x + cfx * 30, cy + 0.85, carState.z + cfz * 30);
    }

    const posLerp = this.mode >= 1 ? 1 : Math.min(1, 10.5 * clampedDt);
    const lookLerp = this.mode >= 1 ? 1 : Math.min(1, 12.0 * clampedDt);

    this.currentPos.lerp(desiredPos, posLerp);
    this.currentLook.lerp(desiredLook, lookLerp);

    // Realistic multi-frequency high-speed aero buffeting, road-surface chatter, kerb rumble & crash shake
    const highSpeedFactor = Math.max(0, (speedKmh - 120) / 200);
    const speedVib = (highSpeedFactor * highSpeedFactor) * (carState.nitroActive ? 0.085 : 0.052);
    const kerbVib = onKerb && carState.speed > 8 ? 0.075 : 0;
    const crashVib = this.impactShake * 0.42;
    const totalShake = speedVib + kerbVib + crashVib;

    const t = this.shakeTime;
    const sx = (Math.sin(t * 61) * 0.55 + Math.cos(t * 107) * 0.45) * totalShake;
    const sy = (Math.cos(t * 73) * 0.5 + Math.sin(t * 131) * 0.5) * totalShake * 1.15;

    this.camera.position.set(this.currentPos.x + sx, this.currentPos.y + sy, this.currentPos.z + sx * 0.55);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.currentLook.x + sx * 0.35, this.currentLook.y + sy * 0.35, this.currentLook.z);

    // Realistic cornering horizon banking + subtle high-speed aero micro-roll
    const aeroMicroRoll = highSpeedFactor > 0.3 ? Math.sin(t * 43) * highSpeedFactor * 0.0045 : 0;
    const targetRoll = -this.gLateral * (this.mode === 0 ? 0.048 : 0.032) + sx * 0.09 + aeroMicroRoll;
    this.smoothRoll = THREE.MathUtils.lerp(this.smoothRoll, targetRoll, clampedDt * 8.5);
    this.camera.rotateZ(this.smoothRoll);

    // Adrenaline wide-angle speed FOV stretch kept tight so car never shrinks far away at top speed!
    const nitroBoostFov = carState.nitroActive ? 6.5 : 0;
    const targetFov = Math.min(86, 56 + speedSq * 19.5 + highStretch * 3.0 + this.gLongitudinal * 1.5 + nitroBoostFov);
    this._setFovSmooth(targetFov, Math.min(1, clampedDt * 6.0));
  }
}
