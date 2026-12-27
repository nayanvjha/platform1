import type { RoomDrawing } from './types';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** Light inside the drawn room. Not colours of the page, so they are not design tokens. */
const LIGHT = {
  sky: '#FFFFFF', // token-lint-ignore, ux-allow-raw: light
  ground: '#EADFCD', // token-lint-ignore, ux-allow-raw: light
  sun: '#FFF1DC', // token-lint-ignore, ux-allow-raw: light
  glass: '#DCE9F0', // token-lint-ignore, ux-allow-raw: light
  chosen: '#8A6A3C', // token-lint-ignore, ux-allow-raw: light
  none: '#000000', // token-lint-ignore, ux-allow-raw: light
};

/**
 * The room in 3D, from its drawing (`roomDrawing`) and nothing else, so that a page can show a room
 * without holding any of what works it out. Two drawings can share one camera, split at a line.
 */
const M = 1 / 1_000;
type Part = RoomDrawing['parts'][number];
interface Room {
  scene: THREE.Scene;
  drawing: RoomDrawing;
  parts: Map<string, THREE.Object3D>;
  /** Doors and windows, with the way out through their wall. */
  holes: { part: THREE.Object3D; x: number; z: number; out: { x: number; z: number } }[];
}

/** Planks, tiles and wood lines come from where a point is in the room, so no picture is loaded. */
function pattern(m: THREE.MeshStandardMaterial, kind: 'tile' | 'wood' | 'veneer') {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    const body = {
      tile: `vec2 g = abs(fract(vAt.xz / 0.6) - 0.5); float l = smoothstep(0.494, 0.499, max(g.x, g.y)); diffuseColor.rgb *= 1.0 - 0.13 * l;
        vec2 c = floor(vAt.xz / 0.6); diffuseColor.rgb *= 0.985 + 0.03 * fract(sin(dot(c, vec2(12.9, 78.2))) * 43758.5);`,
      wood: `float a = vAt.x + vAt.z; float n = sin(a * 55.0 + 2.2 * sin(vAt.y * 2.6 + a * 6.0)) * 0.5 ; diffuseColor.rgb *= 1.0 + 0.045 * n;`,
      veneer: `float a = vAt.x + vAt.z; float n = sin(a * 40.0 + 3.0 * sin(vAt.y * 1.7 + a * 5.0)) * 0.5 + sin(a * 95.0 + 3.0 * sin(vAt.y * 3.0)) * 0.25; diffuseColor.rgb *= 1.0 + 0.075 * n;`,
    }[kind];
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`);
  };
  m.customProgramCacheKey = () => kind;
}

/** A table or shelves, board by board. */
function boards(b: NonNullable<Part['boards']>, id: string, m: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  for (const box of b.boxes) {
    const [x, y, z] = box.at as [number, number, number];
    const [w, d, h] = box.size as [number, number, number];
    const g = new THREE.BoxGeometry(w * M, h * M, d * M);
    g.translate(
      (x + w / 2 - b.width_mm / 2) * M,
      (z + h / 2) * M,
      (y + d / 2 - b.depth_mm / 2) * M,
    );
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.id = id;
    group.add(mesh);
  }
  group.position.set(b.at.x, 0, b.at.z);
  group.rotation.y = (-b.turn_deg * Math.PI) / 180;
  return group;
}

/** Paint and cloth scatter light; metal and glass do not. */
const ROUGH: Record<string, number> = {
  matte: 0.85,
  fabric: 0.95,
  wood: 0.6,
  stone: 0.55,
  metal: 0.35,
  glass: 0.1,
  sky: 1,
};

function build(drawing: RoomDrawing): Room {
  const scene = new THREE.Scene();
  const parts = new Map<string, THREE.Object3D>();
  const made = drawing.made.hex;
  for (const part of drawing.parts) {
    const group = new THREE.Group();
    group.name = part.id;
    const solid = part.kind === 'piece';
    if (part.boards) {
      const m = new THREE.MeshStandardMaterial({ color: made, roughness: 0.6 });
      if (drawing.made.veneer) pattern(m, 'veneer');
      const drawn = boards(part.boards, part.id, m);
      drawn.name = part.id;
      parts.set(part.id, drawn);
      scene.add(drawn);
      continue;
    }
    for (const p of part.patches) {
      const n = p.positions.length / 3;
      const at = new Float32Array(n * 3);
      const no = new Float32Array(n * 3);
      // The plan has y to the south and z up, so swapping them turns every triangle around.
      for (let t = 0; t < n; t += 3)
        for (let k = 0; k < 3; k++) {
          const from = (t + [0, 2, 1][k]!) * 3;
          const to = (t + k) * 3;
          at[to] = p.positions[from]! * M;
          at[to + 1] = p.positions[from + 2]! * M;
          at[to + 2] = p.positions[from + 1]! * M;
          no[to] = p.normals[t]!;
          no[to + 1] = p.normals[t + 2]!;
          no[to + 2] = p.normals[t + 1]!;
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(at, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(no, 3));
      const board = part.id === 'desk' || part.id === 'shelf';
      const m = new THREE.MeshStandardMaterial({
        color: board && p.finish !== 'metal' ? made : p.fill,
        roughness: ROUGH[p.finish] ?? 0.85,
        metalness: p.finish === 'metal' ? 0.5 : 0,
        side: part.one_sided ? THREE.FrontSide : THREE.DoubleSide,
      });
      if (p.finish === 'sky' || p.finish === 'glass') {
        m.emissive = new THREE.Color(LIGHT.glass);
        m.emissiveIntensity = 0.55;
      }
      if (part.kind === 'floor') pattern(m, 'tile');
      else if (board && drawing.made.veneer) pattern(m, 'veneer');
      else if (p.finish === 'wood') pattern(m, 'wood');
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = solid;
      mesh.receiveShadow = true;
      mesh.userData.id = part.id;
      group.add(mesh);
    }
    parts.set(part.id, group);
    scene.add(group);
  }
  const { w, d, h } = drawing.size;
  const holes = drawing.parts.flatMap(({ id, hole }) =>
    hole ? [{ part: parts.get(id)!, x: hole.at.x, z: hole.at.z, out: hole.out }] : [],
  );
  scene.add(new THREE.HemisphereLight(LIGHT.sky, LIGHT.ground, 2.5));
  const sun = new THREE.DirectionalLight(LIGHT.sun, 1.7);
  sun.position.set(w * 0.15, h * 2.4, -d * 0.35);
  sun.target.position.set(w * 0.55, 0, d * 0.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera;
  [c.left, c.right, c.top, c.bottom, c.near, c.far] = [-5, 5, 5, -5, 0.5, 20];
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 6;
  scene.add(sun, sun.target);
  return { scene, drawing, parts, holes };
}

export class SceneView {
  private readonly gl: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.05, 80);
  private readonly turn: OrbitControls;
  private now: Room | null = null;
  private before: Room | null = null;
  private queued = false;
  private inside = false;
  private shape = '';
  private readonly watch = new ResizeObserver(() => this.size());
  /** Where the before and after pictures meet, 0 to 1. */
  split = 0.2;
  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly picked: (id: string | null) => void,
  ) {
    this.gl = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.setClearColor(0, 0);
    this.turn = new OrbitControls(this.camera, canvas);
    this.turn.enablePan = false;
    this.turn.addEventListener('change', () => this.draw());
    this.watch.observe(canvas.parentElement!);
    let down = { x: 0, y: 0 };
    canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) this.pick(e);
    });
  }

  private pick(e: PointerEvent) {
    if (!this.now) return;
    const b = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - b.left) / b.width) * 2 - 1,
        1 - ((e.clientY - b.top) / b.height) * 2,
      ),
      this.camera,
    );
    const hit = ray
      .intersectObjects([...this.now.parts.values()], true)
      .find((h) => (h.object as THREE.Mesh).isMesh);
    const id = hit?.object.userData.id as string | undefined;
    this.picked(id && this.now.drawing.pieces.includes(id) ? id : null);
  }

  /** Lights up one piece, or none. */
  mark(id: string | null) {
    for (const [k, g] of this.now?.parts ?? [])
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && this.now!.drawing.pieces.includes(k)) {
          m.emissive.set(k === id ? LIGHT.chosen : LIGHT.none);
          m.emissiveIntensity = k === id ? 0.35 : 0;
        }
      });
    this.draw();
  }

  private size() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.gl.setPixelRatio(Math.min(2, devicePixelRatio));
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.now) this.look(this.inside);
  }

  /** From above with the near walls open, or standing in the room. */
  look(inside: boolean) {
    this.inside = inside;
    const drawing = this.now?.drawing;
    if (!drawing) return;
    const { w, d, h } = drawing.size;
    const { run, eye } = drawing;
    const at = run ? { x: run.x - w / 2, z: run.z - d / 2 } : { x: 0, z: -1 };
    // Away from the wardrobe's wall, so its front is what one sees.
    const side =
      Math.abs(at.x) / w > Math.abs(at.z) / d
        ? { x: -Math.sign(at.x), z: 0.62 }
        : { x: 0.62, z: -Math.sign(at.z) || 1 };
    if (inside) {
      this.camera.fov = 68;
      this.camera.position.set(eye.x, 1.55, eye.z);
      const to = run ?? { x: w / 2, z: d / 2 };
      const far = Math.hypot(to.x - eye.x, to.z - eye.z) / 1.2;
      this.turn.target.set(eye.x + (to.x - eye.x) / far, 1.3, eye.z + (to.z - eye.z) / far);
    } else {
      this.camera.fov = 30;
      this.turn.target.set(w / 2, h * 0.32, d / 2);
      const l = Math.hypot(side.x, side.z);
      const reach =
        (Math.hypot(w, d) * 0.5 + 0.7) /
        Math.tan((this.camera.fov * Math.PI) / 360) /
        Math.min(1, this.camera.aspect * 0.86);
      const up = 0.72;
      const f = Math.hypot(1, up);
      this.camera.position.set(
        w / 2 + ((side.x / l) * reach) / f,
        h * 0.32 + (reach * up) / f,
        d / 2 + ((side.z / l) * reach) / f,
      );
    }
    this.turn.maxPolarAngle = inside ? Math.PI * 0.62 : Math.PI * 0.49;
    this.turn.minDistance = inside ? 0.2 : 3;
    this.turn.maxDistance = inside ? 6 : 30;
    this.camera.updateProjectionMatrix();
    this.turn.update();
    this.draw();
  }

  /** Shows one drawing, or two to compare. */
  put(now: RoomDrawing | null, before: RoomDrawing | null = null): boolean {
    const [a, b] = [now && build(now), before && build(before)];
    for (const r of [this.now, this.before]) free(r);
    this.now = a;
    this.before = b;
    // A new room is framed again; a changed design keeps the view the person turned to.
    const shape = now?.key ?? '';
    if (shape !== this.shape) {
      this.shape = shape;
      this.look(false);
    }
    this.draw();
    return Boolean(a);
  }
  /** Lets go of the graphics memory, for a page that takes the room away. */
  close() {
    this.watch.disconnect();
    this.turn.dispose();
    for (const r of [this.now, this.before]) free(r);
    this.now = this.before = null;
    this.gl.dispose();
  }
  /** What stands in the plan and has no part in the 3D room. */
  missing(): string[] {
    const { drawing, parts } = this.now ?? {};
    return (drawing?.expected ?? []).filter((id) => !parts!.has(id));
  }

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.paint();
    });
  }
  private paint() {
    const { gl, camera } = this;
    const s = gl.getSize(new THREE.Vector2());
    gl.setScissorTest(false);
    gl.clear();
    if (!this.now) return;
    // A wall seen from behind is open, so the door or window in it steps aside too.
    for (const r of [this.now, this.before])
      for (const q of r?.holes ?? [])
        q.part.visible =
          (camera.position.x - q.x) * q.out.x + (camera.position.z - q.z) * q.out.z < 0.12;
    if (!this.before) return void gl.render(this.now.scene, camera);
    const x = Math.round(s.x * this.split);
    gl.setScissorTest(true);
    gl.setScissor(0, 0, x, s.y);
    gl.render(this.before.scene, camera);
    gl.setScissor(x, 0, s.x - x, s.y);
    gl.render(this.now.scene, camera);
    gl.setScissorTest(false);
  }

  /** Small still pictures of several designs, all from the same kind of view. */
  picturesOf(drawings: readonly (RoomDrawing | null)[]): string[] {
    const out: string[] = [];
    const keep = {
      now: this.now,
      before: this.before,
      at: this.camera.position.clone(),
      to: this.turn.target.clone(),
      fov: this.camera.fov,
      inside: this.inside,
    };
    const small = this.gl.getSize(new THREE.Vector2());
    const ratio = this.gl.getPixelRatio();
    this.gl.setPixelRatio(1);
    this.gl.setSize(520, 340, false);
    this.camera.aspect = 520 / 340;
    for (const i of drawings) {
      this.now = i && build(i);
      this.before = null;
      this.look(false);
      this.paint();
      out.push(this.canvas.toDataURL('image/png'));
      free(this.now);
    }
    this.now = keep.now;
    this.before = keep.before;
    this.inside = keep.inside;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(small.x, small.y, false);
    this.camera.aspect = small.x / small.y;
    this.camera.fov = keep.fov;
    this.camera.position.copy(keep.at);
    this.turn.target.copy(keep.to);
    this.camera.updateProjectionMatrix();
    this.turn.update();
    this.draw();
    return out;
  }
}
function free(r: Room | null) {
  r?.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  });
}
