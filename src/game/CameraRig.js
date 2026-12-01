import * as THREE from 'three';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 0; // 0: F1 Chase, 1: F1 Broadcast T-Cam, 2: Nose Cam
    this.currentPos = new THREE.Vector3(0, 5, 11);
    this.currentLook = new THREE.Vector3(0, 1.2, -10);
    this.smoothHeading = 0;
    this.menuAngle = 0.65;

    // Realistic camera physics state
    this.shakeTime = 0;
    this.impactShake = 0;
    this.gLongitudinal = 0; // +accel lag, -braking surge
    this.gLateral = 0;      // cornering G-force bank & offset
    this.smoothRoll = 0;
  }

  cycleMode() {
    this.mode = (this.mode + 1) % 3;
    return this.mode;
  }

  triggerImpactShake(intensity = 0.7) {
    this.impactShake = Math.min(1.4, Math.max(this.impactShake, intensity));
  }

  updateMenuOrbit(carState, dt, dragYawOffset = 0, focusRight = false) {
    const cy = carState.y || 0;
    if (dragYawOffset === 0) {
      this.menuAngle += dt * 0.35;
    }
    const angle = this.menuAngle + dragYawOffset;
    const radius = focusRight ? 6.2 : 7.6;
    const camX = carState.x + Math.sin(angle) * radius;
    const camZ = carState.z + Math.cos(angle) * radius;
    this.camera.position.set(camX, cy + 2.15, camZ);

    const lookTarget = new THREE.Vector3(carState.x, cy + 0.65, carState.z);
    if (focusRight) {
      const rightVec = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle));
      lookTarget.addScaledVector(rightVec, -1.35);
    }
    this.camera.lookAt(lookTarget);
    this.camera.rotation.z = 0;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 50, dt * 5);
    this.camera.updateProjectionMatrix();
  }

  update(carState, dt, { onKerb = false } = {}) {
    const clampedDt = Math.min(dt, 0.05);
    const cy = carState.y || 0;
    this.shakeTime += clampedDt;

    // Smooth longitudinal G-force (pull back on acceleration, surge forward on braking)
    const targetLongG = carState.braking
      ? -1.1
      : carState.accelerating
        ? Math.min(1.0, carState.speed * 0.015)
        : 0;
    this.gLongitudinal = THREE.MathUtils.lerp(this.gLongitudinal, targetLongG, clampedDt * 6);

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

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (this.mode === 0) {
      // Dynamic F1 Chase Cam with longitudinal G-force lag & corner apex lean
      const dist = 7.4 + Math.min(carState.speed * 0.018, 1.4) + this.gLongitudinal * 0.72;
      const latShift = this.gLateral * 0.65;
      desiredPos.set(
        carState.x - fx * dist + rx * latShift,
        cy + 2.95 - this.gLongitudinal * 0.08,
        carState.z - fz * dist + rz * latShift
      );
      desiredLook.set(
        carState.x + fx * 15 + rx * (this.gLateral * 1.1),
        cy + 1.12,
        carState.z + fz * 15 + rz * (this.gLateral * 1.1)
      );
    } else if (this.mode === 1) {
      // Authentic F1 Broadcast T-Cam above airbox
      const cfx = Math.sin(carState.heading);
      const cfz = -Math.cos(carState.heading);
      desiredPos.set(
        carState.x - cfx * (0.45 + this.gLongitudinal * 0.06),
        cy + 1.48,
        carState.z - cfz * (0.45 + this.gLongitudinal * 0.06)
      );
      desiredLook.set(carState.x + cfx * 28, cy + 1.14, carState.z + cfz * 28);
    } else {
      // Nose / Low Track Cam
      const cfx = Math.sin(carState.heading);
      const cfz = -Math.cos(carState.heading);
      desiredPos.set(carState.x + cfx * 1.1, cy + 0.9, carState.z + cfz * 1.1);
      desiredLook.set(carState.x + cfx * 30, cy + 0.85, carState.z + cfz * 30);
    }

    const posLerp = this.mode >= 1 ? 1 : Math.min(1, 10.5 * clampedDt);
    const lookLerp = this.mode >= 1 ? 1 : Math.min(1, 12.0 * clampedDt);

    this.currentPos.lerp(desiredPos, posLerp);
    this.currentLook.lerp(desiredLook, lookLerp);

    // Realistic micro-vibration: high-speed aero buffeting + kerb rumble + crash impact shake
    const speedKmh = carState.speed * 3.6;
    const speedVib = Math.max(0, (speedKmh - 140) / 180) * 0.028;
    const kerbVib = onKerb && carState.speed > 8 ? 0.065 : 0;
    const crashVib = this.impactShake * 0.42;
    const totalShake = speedVib + kerbVib + crashVib;

    const sx = (Math.sin(this.shakeTime * 57) + Math.cos(this.shakeTime * 89)) * 0.5 * totalShake;
    const sy = (Math.cos(this.shakeTime * 63) + Math.sin(this.shakeTime * 97)) * 0.5 * totalShake;

    this.camera.position.set(this.currentPos.x + sx, this.currentPos.y + sy, this.currentPos.z + sx * 0.5);
    this.camera.lookAt(this.currentLook.x + sx * 0.4, this.currentLook.y + sy * 0.4, this.currentLook.z);

    // Subtle realistic cornering horizon banking (roll)
    const targetRoll = -this.gLateral * (this.mode === 0 ? 0.042 : 0.028) + sx * 0.08;
    this.smoothRoll = THREE.MathUtils.lerp(this.smoothRoll, targetRoll, clampedDt * 8);
    this.camera.rotateZ(this.smoothRoll);

    // Dynamic FOV sensation of speed (56 deg -> 74 deg at 315 km/h)
    const targetFov = 56 + Math.min(carState.speed * 0.21, 18) + this.gLongitudinal * 1.6;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, clampedDt * 5.5);
    this.camera.updateProjectionMatrix();
  }
}
