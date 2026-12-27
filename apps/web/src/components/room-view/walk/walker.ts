import * as THREE from 'three';
import type { Furnished } from './furnish';
import type { Spot } from './nav';

export const EYE = 1.55;
/** Metres a second. */
const PACE = 1.5;
const TURN = 0.0032;
type Place = Furnished['places'][number];

/** Where the person stands and looks, from keys, a finger, the thumb pad or a named place. */
export class Walker {
  yaw = 0;
  pitch = 0;
  /** -1 to 1 each: sideways and forwards, from the thumb pad. */
  pad = { x: 0, y: 0 };
  private readonly keys = new Set<string>();
  /** The way still to go, and what to look at on arrival. */
  private way: Spot[] = [];
  private look: THREE.Vector3 | null = null;
  /** Places still to visit when walked round. */
  private rest: Place[] | null = null;
  private wait = 0;
  private readonly speed = new THREE.Vector2();
  private readonly off = new AbortController();
  constructor(
    readonly camera: THREE.PerspectiveCamera,
    host: HTMLElement,
    private readonly room: Pick<Furnished, 'ground' | 'places'>,
    private readonly tell: {
      woke: () => void;
      tapped: (x: number, y: number) => Spot | null;
      toured: (on: boolean) => void;
    },
  ) {
    const { signal } = this.off;
    let last: { id: number; x: number; y: number; far: number } | null = null;
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (last || (e.target as HTMLElement).tagName !== 'CANVAS') return;
        last = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 };
        host.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    host.addEventListener(
      'pointermove',
      (e) => {
        if (last?.id !== e.pointerId) return;
        const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
        last = { id: last.id, x: e.clientX, y: e.clientY, far: last.far + Math.hypot(dx, dy) };
        if (last.far < 5) return;
        this.stop();
        const k = e.pointerType === 'touch' ? TURN * 1.6 : TURN;
        this.yaw += dx * k;
        this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -1.2, 1.2);
        this.aim();
        tell.woke();
      },
      { signal },
    );
    const up = (e: PointerEvent) => {
      if (last?.id !== e.pointerId) return;
      const tap = last.far < 6 && e.type === 'pointerup';
      last = null;
      const p = tap ? tell.tapped(e.clientX, e.clientY) : null;
      if (p) this.go(p, null);
    };
    host.addEventListener('pointerup', up, { signal });
    host.addEventListener('pointercancel', up, { signal });
    // Keys work while the room or one of its buttons has the focus, so the page keeps its own.
    host.addEventListener(
      'keydown',
      (e) => {
        if (!WALK[e.code] || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        this.stop();
        this.keys.add(e.code);
        tell.woke();
      },
      { signal },
    );
    addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    addEventListener('blur', () => this.keys.clear(), { signal });
  }
  close() {
    this.off.abort();
  }

  stand(p: Place) {
    this.stop();
    const [x, z] = this.room.ground.nearest(p.at);
    this.camera.position.set(x, EYE, z);
    this.face(new THREE.Vector3(...p.to));
    this.aim();
    this.tell.woke();
  }
  /** Walks there, round the furniture. */
  go(to: Spot, look: Place['to'] | null) {
    this.stop();
    this.set(to, look);
  }
  private set(to: Spot, look: Place['to'] | null) {
    const p = this.camera.position;
    this.way = this.room.ground.way([p.x, p.z], to).slice(1);
    this.look = look && new THREE.Vector3(...look);
    this.wait = 1.6;
    this.tell.woke();
  }
  startTour() {
    this.stop();
    this.stand(this.room.places[0]!);
    this.rest = [...this.room.places.slice(1), this.room.places[0]!];
    this.wait = 0.8;
    this.tell.toured(true);
    this.tell.woke();
  }
  stop() {
    this.way = [];
    this.look = null;
    if (this.rest) {
      this.rest = null;
      this.tell.toured(false);
    }
  }
  get touring() {
    return this.rest !== null;
  }

  private face(to: THREE.Vector3, share = 1) {
    const p = this.camera.position;
    const yaw = Math.atan2(-(to.x - p.x), -(to.z - p.z));
    const pitch = Math.atan2(to.y - p.y, Math.hypot(to.x - p.x, to.z - p.z));
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw += turn * share;
    this.pitch += (THREE.MathUtils.clamp(pitch, -0.8, 0.5) - this.pitch) * share;
  }
  private aim() {
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
  private move(dx: number, dz: number) {
    const p = this.camera.position;
    const [x, z] = this.room.ground.step([p.x, p.z], dx, dz);
    p.set(x, EYE, z);
  }

  /** One step of time. True while anything moves. */
  step(dt: number): boolean {
    const p = this.camera.position;
    const [next] = this.way;
    if (next) {
      const [dx, dz] = [next[0] - p.x, next[1] - p.z];
      const far = Math.hypot(dx, dz);
      const pace = this.rest ? 0.75 : PACE;
      const l = Math.min(far, pace * dt);
      if (far - l < 0.02) this.way.shift();
      if (far > 1e-6) p.set(p.x + (dx / far) * l, EYE, p.z + (dz / far) * l);
      if (this.look) this.face(this.look, 1 - Math.exp(-dt * 1.8));
      this.aim();
      return true;
    }
    if (this.look && this.wait > 0) {
      this.wait -= dt;
      this.face(this.look, 1 - Math.exp(-dt * 2.4));
      this.aim();
      return true;
    }
    this.look = null;
    if (this.rest) {
      if (this.wait > 0) {
        this.wait -= dt;
        return true;
      }
      const to = this.rest.shift();
      if (to) this.set(to.at, to.to);
      else this.stop();
      return true;
    }
    let [x, y] = [this.pad.x, this.pad.y];
    for (const k of this.keys) {
      x += WALK[k]![0];
      y += WALK[k]![1];
    }
    const l = Math.max(1, Math.hypot(x, y));
    const ease = 1 - Math.exp(-dt * 9);
    this.speed.x += ((x / l) * PACE - this.speed.x) * ease;
    this.speed.y += ((y / l) * PACE - this.speed.y) * ease;
    if (this.speed.length() < 0.01) {
      this.speed.set(0, 0);
      return x !== 0 || y !== 0;
    }
    const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    this.move((this.speed.x * c - this.speed.y * s) * dt, (-this.speed.x * s - this.speed.y * c) * dt); // prettier-ignore
    this.aim();
    return true;
  }
}

const WALK: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
}; // prettier-ignore
