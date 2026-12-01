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
    const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);

    this.accelerating = throttle > 0;
    this.braking = brakeInput > 0 && vForward > 1;

    // Crisp F1 steering response
    const steerSpeed = steerInput !== 0 ? 10.5 : 13.0;
    this.steerAngle += (steerInput - this.steerAngle) * Math.min(1, steerSpeed * clampedDt);

    // Pure F1 acceleration & carbon-ceramic braking (~315 km/h top speed on straights)
    const maxSpeed = onRoad ? 88 : 54;
    const accel = onRoad ? 44 : 26;

    if (throttle > 0 && vForward < maxSpeed) {
      // Slight aerodynamic curve near top speed
      const speedRatio = Math.max(0, vForward / maxSpeed);
      vForward += accel * (1 - speedRatio * 0.42) * clampedDt;
    }

    if (brakeInput > 0) {
      if (vForward > 1.5) {
        vForward -= 68 * clampedDt;
      } else {
        vForward = Math.max(-18, vForward - 20 * clampedDt);
      }
    }

    // Aero drag & runoff resistance
    const drag = onRoad ? 0.24 : 0.85;
    vForward -= vForward * drag * clampedDt;
    if (Math.abs(vForward) < 0.05 && throttle === 0 && brakeInput === 0) {
      vForward = 0;
    }

    // High-downforce F1 cornering (pure grip, zero drift)
    const speedAbs = Math.hypot(this.vx, this.vz);
    const speedTurnFactor = Math.min(1, speedAbs / 10);
    const directionSign = vForward >= -0.2 ? 1 : -1;
    const turnRate = 2.15 / (1 + speedAbs * 0.011);

    const targetAngularVel = this.steerAngle * turnRate * speedTurnFactor * directionSign;
    this.angularVel += (targetAngularVel - this.angularVel) * Math.min(1, 14 * clampedDt);
    this.heading += this.angularVel * clampedDt;

    const nfx = Math.sin(this.heading);
    const nfz = -Math.cos(this.heading);
    const nrx = Math.cos(this.heading);
    const nrz = Math.sin(this.heading);

    // Strong F1 lateral downforce grip
    const lateralGrip = onRoad ? 15.0 : 8.5;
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
