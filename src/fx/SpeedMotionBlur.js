import * as THREE from 'three';

// Lightweight optional WebGL2 2x MSAA radial speed motion blur (enabled in HIGH preset;
// BALANCED & PERF render directly to native hardware-MSAA canvas for maximum 60 FPS smoothness!).
export class SpeedMotionBlur {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = false;
    this.scale = 0.85;

    const size = new THREE.Vector2();
    renderer.getDrawingBufferSize(size);
    const msaaSamples = renderer.capabilities.isWebGL2 ? 2 : 0;

    this.renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(size.x * this.scale)),
      Math.max(1, Math.floor(size.y * this.scale)),
      {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: msaaSamples
      }
    );

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        uStrength: { value: 0.0 },
        uCenter: { value: new THREE.Vector2(0.5, 0.56) }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uStrength;
        uniform vec2 uCenter;
        varying vec2 vUv;

        void main() {
          vec2 dir = vUv - uCenter;
          float dist = length(dir);
          float radialMask = smoothstep(0.16, 0.65, dist);
          vec2 stepVec = dir * uStrength * radialMask * 0.028;

          vec4 sum = texture2D(tDiffuse, clamp(vUv, 0.001, 0.999)) * 0.36;
          sum += texture2D(tDiffuse, clamp(vUv - stepVec * 0.5, 0.001, 0.999)) * 0.28;
          sum += texture2D(tDiffuse, clamp(vUv - stepVec * 1.1, 0.001, 0.999)) * 0.21;
          sum += texture2D(tDiffuse, clamp(vUv - stepVec * 1.8, 0.001, 0.999)) * 0.15;

          gl_FragColor = vec4(sum.rgb, 1.0);
          #include <colorspace_fragment>
        }
      `
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.postScene.add(quad);
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  setSize(width, height) {
    const pr = this.renderer.getPixelRatio();
    this.renderTarget.setSize(
      Math.max(1, Math.floor(width * pr * this.scale)),
      Math.max(1, Math.floor(height * pr * this.scale))
    );
  }

  render(scene, camera, speedKmh, active) {
    if (!this.enabled || !active || speedKmh < 125) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }

    const strength = THREE.MathUtils.clamp((speedKmh - 125) / 190, 0, 1);
    this.material.uniforms.uStrength.value = strength;

    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.render(scene, camera);

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }
}
