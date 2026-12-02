export class CarPhysics {
  constructor() {
    this.reset(0, 0, 0);
  }

  reset(x = 0, z = 0, heading = 0, y = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.heading = heading; // 0 = -Z
    this.vx = 0;
    this.vz = 0;
    this.angularVel = 0;
    this.steerAngle = 0;
    this.speed = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.accelerating = false;
    this.braking = false;
    this.handbraking = false;
    this.nitroActive = false;
    this.nitro = 100;
    this.distanceDriven = 0;
  }

  update(input, onRoad, dt) {
    const clampedDt = Math.min(dt, 0.05);

    const fx = Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = Math.sin(this.heading);

    let vForward = this.vx * fx + this.vz * fz;

    const throttle = input.forward ? 1 : 0;
    const brakeInput = input.backward ? 1 : 0;
    const steerInput = input.steerAxis != null
      ? Math.max(-1, Math.min(1, input.steerAxis))
      : (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const handbrakeInput = Boolean(input.handbrake);
    const wantNitro = Boolean(input.nitro) && !handbrakeInput && vForward >= -1;

    this.handbraking = handbrakeInput;
    this.nitroActive = wantNitro && this.nitro > 2.5;

    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - 32 * clampedDt);
      if (this.nitro <= 0.1) this.nitroActive = false;
    } else {
      const regenRate = handbrakeInput ? 20 : 12;
      this.nitro = Math.min(100, this.nitro + regenRate * clampedDt);
    }

    this.accelerating = throttle > 0 || this.nitroActive;
    this.braking = (brakeInput > 0 && vForward > 1) || (handbrakeInput && vForward > 2);

    // Crisp F1 steering response
    const steerSpeed = steerInput !== 0 ? 10.5 : 13.0;
    this.steerAngle += (steerInput - this.steerAngle) * Math.min(1, steerSpeed * clampedDt);

    // Pure F1 acceleration & carbon-ceramic braking + Shift Nitro Boost (~389 km/h) + Space Handbrake
    const baseMaxSpeed = onRoad ? 88 : 54;
    const maxSpeed = this.nitroActive ? baseMaxSpeed + 20 : baseMaxSpeed;
    const accel = (onRoad ? 44 : 26) + (this.nitroActive ? 36 : 0);

    if ((throttle > 0 || this.nitroActive) && vForward < maxSpeed && !handbrakeInput) {
      const speedRatio = Math.max(0, vForward / maxSpeed);
      vForward += accel * (1 - speedRatio * 0.4) * clampedDt;
    }

    if (handbrakeInput) {
      if (vForward > 0.5) {
        vForward = Math.max(0, vForward - 38 * clampedDt);
      } else if (vForward < -0.5) {
        vForward = Math.min(0, vForward + 38 * clampedDt);
      }
    } else if (brakeInput > 0) {
      if (vForward > 1.5) {
        vForward -= 68 * clampedDt;
      } else {
        vForward = Math.max(-18, vForward - 20 * clampedDt);
      }
    }

    // Aero drag & runoff resistance
    const drag = onRoad ? 0.24 : 0.85;
    vForward -= vForward * drag * clampedDt;
    if (Math.abs(vForward) < 0.05 && throttle === 0 && brakeInput === 0 && !this.nitroActive) {
      vForward = 0;
    }

    // High-downforce F1 cornering (tight grip normally; sharp rear-kick rotation on Space Handbrake!)
    const speedAbs = Math.hypot(this.vx, this.vz);
    const speedTurnFactor = Math.min(1, speedAbs / 10);
    const directionSign = vForward >= -0.2 ? 1 : -1;
    const turnRate = (2.15 / (1 + speedAbs * 0.011)) * (handbrakeInput ? 1.42 : 1.0);

    const targetAngularVel = this.steerAngle * turnRate * speedTurnFactor * directionSign;
    this.angularVel += (targetAngularVel - this.angularVel) * Math.min(1, 14 * clampedDt);
    this.heading += this.angularVel * clampedDt;

    const nfx = Math.sin(this.heading);
    const nfz = -Math.cos(this.heading);
    const nrx = Math.cos(this.heading);
    const nrz = Math.sin(this.heading);

    // Lateral downforce grip (drops smoothly during Space Handbrake for controlled hairpin slides!)
    const lateralGrip = handbrakeInput ? 3.2 : (onRoad ? 15.0 : 8.5);
    const inertiaForward = this.vx * nfx + this.vz * nfz;
    const inertiaLateral = this.vx * nrx + this.vz * nrz;

    const blendedForward = inertiaForward + (vForward - inertiaForward) * Math.min(1, 16 * clampedDt);
    const nextLateral = inertiaLateral * Math.exp(-lateralGrip * clampedDt);

    this.vx = nfx * blendedForward + nrx * nextLateral;
    this.vz = nfz * blendedForward + nrz * nextLateral;

    const dx = this.vx * clampedDt;
    const dz = this.vz * clampedDt;
    this.x += dx;
    this.z += dz;
    this.distanceDriven += Math.hypot(dx, dz);

    this.speed = Math.hypot(this.vx, this.vz);
    this.forwardSpeed = this.vx * nfx + this.vz * nfz;
    this.lateralSpeed = this.vx * nrx + this.vz * nrz;
  }
}
