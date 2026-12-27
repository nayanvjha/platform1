import * as THREE from 'three';
import type { RoomDrawing } from '../types';
import { furnish, type Furnished } from './furnish';
import { SIX } from './light';
import { outside, patterns, shared, surface, type Patterns } from './look';
import { Walker } from './walker';
import { solve, SUN } from './solve';

const DAY = 0.36;
const EVE = 0.165;

/** One planned room to walk through. Throws when the device has no 3D graphics for it. */
export class WalkView {
  readonly walker: Walker;
  readonly room: Furnished;
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.04, 80);
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly s = shared();
  private readonly patterns: Patterns;
  private readonly mirror: THREE.WebGLRenderTarget;
  private readonly low = new THREE.PerspectiveCamera();
  private readonly floors: THREE.Mesh[] = [];
  private readonly glow = new THREE.MeshBasicMaterial({ color: '#fff' }); // token-lint-ignore, ux-allow-raw: light
  private readonly sun: THREE.DirectionalLight | null = null;
  private readonly env: { day?: THREE.WebGLRenderTarget; eve?: THREE.WebGLRenderTarget } = {};
  private readonly lit: Record<'litDay' | 'litEve', THREE.DataTexture>;
  private readonly job: ReturnType<typeof solve>;
  private readonly watch: ResizeObserver;
  private evening = false;
  private fade: { from: number; to: number; t: number } | null = null;
  private frame = 0;
  private clock = 0;
  private awake = true;
  private late = 0;
  /** The last step drew a picture, so the time since then is what it took. */
  private drew = false;
  private pixels = Math.min(2, devicePixelRatio);
  private mirrors = true;
  /** Settles once the light is as good as it gets. */
  readonly done: Promise<void>;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    drawing: RoomDrawing,
    tell: { light: (share: number) => void; tour: (on: boolean) => void },
  ) {
    const small = Math.min(screen.width, screen.height) < 700;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); // prettier-ignore
    const { gl, scene, s } = this;
    gl.toneMapping = THREE.CustomToneMapping;
    gl.toneMappingExposure = 1.15;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    this.room = furnish(drawing, small ? 0.06 : 0.05);
    const { room } = this;
    s.size.value.set(...room.size);
    this.patterns = patterns(gl, small);
    const [w, h] = [room.lit.width, room.lit.height];
    const sheet = () => {
      const t = new THREE.DataTexture(new Uint16Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.HalfFloatType); // prettier-ignore
      t.magFilter = t.minFilter = THREE.LinearFilter;
      return t;
    };
    this.lit = { litDay: sheet(), litEve: sheet() };
    s.litDay.value = this.lit.litDay;
    s.litEve.value = this.lit.litEve;
    this.mirror = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    s.mirror.value = this.mirror.texture;

    const shell: THREE.Mesh[] = [];
    for (const d of room.drawn) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
      g.setAttribute('color', new THREE.BufferAttribute(d.color, 3));
      g.setAttribute('patternUv', new THREE.BufferAttribute(d.uv, 2));
      g.setAttribute('lit', new THREE.BufferAttribute(d.lit, 2));
      const mesh = new THREE.Mesh(g, surface(d.stuff, this.patterns, s));
      mesh.castShadow = mesh.receiveShadow = true;
      if (d.stuff === 'floor') this.floors.push(mesh);
      if (d.stuff === 'floor' || d.stuff === 'paint') shell.push(mesh);
      scene.add(mesh);
    }
    for (const b of room.bulbs) {
      const g = b.flat ? new THREE.CircleGeometry(b.radius, 40) : new THREE.SphereGeometry(b.radius * 0.6, 20, 14); // prettier-ignore
      const mesh = new THREE.Mesh(g, this.glow);
      if (b.flat) mesh.rotation.x = Math.PI / 2;
      mesh.position.set(...b.at);
      scene.add(mesh);
    }
    const view = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 24), outside(s));
    view.position.set(room.size[0] / 2, 1.4, room.size[2] / 2);
    scene.add(view);
    if (room.lights.sun) {
      const { to, strength } = room.lights.sun;
      const sun = (this.sun = new THREE.DirectionalLight(new THREE.Color(...SUN), strength));
      const mid = new THREE.Vector3(room.size[0] / 2, room.size[1] / 2, room.size[2] / 2);
      sun.target.position.copy(mid);
      sun.position.copy(mid).addScaledVector(new THREE.Vector3(...to), 12);
      sun.castShadow = true;
      const r = Math.hypot(...room.size) / 2;
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 24 }); // prettier-ignore
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.bias = -0.0012;
      sun.shadow.normalBias = 0.03;
      sun.shadow.radius = 2;
      scene.add(sun, sun.target);
    }

    // Walls have no thickness here, so a second, slightly larger room keeps the sun out of the corners.
    const dark = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }); // prettier-ignore
    for (const mesh of shell) {
      const m = new THREE.Mesh(mesh.geometry, dark);
      m.castShadow = true;
      const k = 1.016;
      m.scale.setScalar(k);
      m.position.set(...room.size).multiplyScalar((1 - k) / 2);
      scene.add(m);
    }

    const host = canvas.parentElement!;
    this.walker = new Walker(this.camera, host, room, {
      woke: () => (this.awake = true),
      tapped: (x, y) => this.under(x, y),
      toured: tell.tour,
    });
    this.watch = new ResizeObserver(() => this.size());
    this.watch.observe(host);
    // Time spent in another tab says nothing about this device.
    document.addEventListener('visibilitychange', this.away);
    this.size();
    this.setDay(1);
    this.job = solve(room.lit, room.lights, (all, share) => {
      this.take(all);
      tell.light(share);
    });
    this.done = this.job.done;
    if (room.places[0]) this.walker.stand(room.places[0]);
  }

  /** Puts worked-out light on the walls, turned up as a camera would. */
  private take(all: Float32Array) {
    const { used } = this.room.lit;
    let [day, eve, n] = [0, 0, 0];
    for (let i = 0; i < used.length; i++) {
      if (used[i] !== 1) continue;
      // By its logarithm, so that one bright spot by the window does not make the room dark.
      day += Math.log(all[i * SIX + 1]! + 0.01);
      eve += Math.log(all[i * SIX + 4]! + 0.01);
      n++;
    }
    const gain = (sum: number, want: number) => want / Math.exp(sum / Math.max(1, n));
    this.s.gain.value.set(gain(day, DAY), gain(eve, EVE));
    const half = (v: number) => THREE.DataUtils.toHalfFloat(v);
    for (const [k, t] of [this.lit.litDay, this.lit.litEve].entries()) {
      const to = t.image.data as unknown as Uint16Array;
      for (let i = 0; i < used.length; i++) {
        for (let c = 0; c < 3; c++)
          to[i * 4 + c] = half(Math.min(60_000, all[i * SIX + k * 3 + c]!));
        to[i * 4 + 3] = 15_360;
      }
      t.needsUpdate = true;
    }
    this.env.day?.dispose();
    this.env.eve?.dispose();
    delete this.env.day;
    delete this.env.eve;
    this.setDay(this.s.day.value);
    this.reflect();
    this.awake = true;
    if (!this.frame) this.start();
  }

  private setDay(day: number) {
    this.s.day.value = day;
    this.glow.color.setRGB(1, 0.86, 0.66).multiplyScalar(0.75 + 8 * (1 - day));
    if (this.sun) this.sun.intensity = this.room.lights.sun!.strength * this.s.gain.value.x * day;
  }

  /** What shiny things show: the room itself, seen from its middle. */
  private reflect() {
    const { gl, scene, s } = this;
    const mode = this.evening ? 'eve' : 'day';
    if (!this.env[mode]) {
      const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      const eye = new THREE.CubeCamera(0.05, 60, target);
      eye.position.set(...this.room.size).multiplyScalar(0.5);
      const [on, tone] = [s.mirrorOn.value, gl.toneMapping];
      s.mirrorOn.value = 0;
      scene.environment = null;
      gl.toneMapping = THREE.NoToneMapping;
      eye.update(gl, scene);
      gl.toneMapping = tone;
      const pm = new THREE.PMREMGenerator(gl);
      this.env[mode] = pm.fromCubemap(target.texture);
      pm.dispose();
      target.dispose();
      s.mirrorOn.value = on;
    }
    scene.environment = this.env[mode].texture;
  }

  private under(x: number, y: number): readonly [number, number] | null {
    const b = this.canvas.getBoundingClientRect();
    const at = new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2); // prettier-ignore
    const ray = new THREE.Raycaster();
    ray.setFromCamera(at, this.camera);
    const hit = ray.intersectObject(this.scene, true)[0];
    return hit && hit.point.y < 0.05 ? [hit.point.x, hit.point.z] : null;
  }

  private size() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.gl.setPixelRatio(this.pixels);
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    // A phone held upright still sees about as much of the room from side to side.
    this.camera.fov = w > h ? 62 : 76;
    this.camera.updateProjectionMatrix();
    const k = Math.min(1, 900 / Math.max(w, h));
    this.mirror.setSize(Math.round(w * k), Math.round(h * k));
    this.awake = true;
  }

  private drawMirror() {
    // The same view from under the floor.
    const { camera, low, s } = this;
    camera.updateMatrixWorld();
    low.projectionMatrix.copy(camera.projectionMatrix);
    low.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    const p = camera.position;
    const look = camera.getWorldDirection(new THREE.Vector3());
    low.position.set(p.x, -p.y, p.z);
    low.up.set(0, 1, 0);
    low.lookAt(p.x + look.x, -p.y - look.y, p.z + look.z);
    low.updateMatrixWorld();
    s.mirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    s.mirrorAt.value.multiply(low.projectionMatrix).multiply(low.matrixWorldInverse);
    for (const f of this.floors) f.visible = false;
    this.gl.setRenderTarget(this.mirror);
    this.gl.clear();
    this.gl.render(this.scene, low);
    this.gl.setRenderTarget(null);
    for (const f of this.floors) f.visible = true;
  }

  draw() {
    this.s.mirrorOn.value = this.mirrors ? 1 : 0;
    if (this.mirrors) this.drawMirror();
    this.gl.render(this.scene, this.camera);
    // Where one stands, for the tests and for anyone looking into a fault.
    const { x, z } = this.camera.position;
    this.canvas.dataset.at = `${x.toFixed(2)},${z.toFixed(2)}`;
  }

  private start() {
    const step = (t: number) => {
      this.frame = requestAnimationFrame(step);
      const real = t - this.clock;
      const dt = Math.min(0.05, real / 1_000);
      this.clock = t;
      let moving = this.walker.step(dt);
      if (this.fade) {
        const f = this.fade;
        f.t = Math.min(1, f.t + dt / 0.9);
        this.setDay(f.from + (f.to - f.from) * f.t * f.t * (3 - 2 * f.t));
        if (f.t === 1) {
          this.fade = null;
          this.reflect();
        }
        moving = true;
      }
      // On a slow device the picture gets coarser first, then the floor stops mirroring. How long a
      // picture took is seen at the next step, and one that took seconds says enough by itself.
      if (this.drew && (moving || real > 250)) {
        this.late = real > 38 ? this.late + Math.ceil(real / 75) : Math.max(0, this.late - 2);
        if (this.late > 20) {
          this.late = 0;
          if (this.pixels > 1) this.pixels = real > 1_500 ? 1 : Math.max(1, this.pixels - 0.5);
          else this.mirrors = false;
          if (real > 1_500) this.mirrors = false;
          this.size();
        }
      }
      this.drew = moving || this.awake;
      if (!this.drew) return;
      this.awake = false;
      this.draw();
    };
    this.frame = requestAnimationFrame(step);
  }

  private readonly away = () => {
    this.drew = false;
  };

  /** From the thumb pad: sideways and forwards, -1 to 1. */
  push(x: number, y: number) {
    this.walker.pad = { x, y };
    this.awake = true;
  }

  setEvening(on: boolean) {
    if (this.evening === on) return;
    this.evening = on;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.setDay(on ? 0 : 1);
      this.reflect();
    } else this.fade = { from: this.s.day.value, to: on ? 0 : 1, t: 0 };
    this.awake = true;
  }

  /** Lets go of the graphics memory and the helpers. */
  close() {
    cancelAnimationFrame(this.frame);
    this.job.stop();
    this.watch.disconnect();
    document.removeEventListener('visibilitychange', this.away);
    this.walker.close();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.lit.litDay.dispose();
    this.lit.litEve.dispose();
    this.env.day?.dispose();
    this.env.eve?.dispose();
    this.mirror.dispose();
    this.sun?.dispose();
    this.patterns.close();
    this.gl.dispose();
  }
}
