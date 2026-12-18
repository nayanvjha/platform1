import { NodeIO } from '@gltf-transform/core';

/**
 * PS-04 (FR-5): an independent GLB reader. Uses only glTF's documented conventions (metres, Y up)
 * and Tatva's documented axis mapping (glTF x = plan x, glTF z = plan y, glTF y = height), never the
 * writer's code. Returns each node's extras and its triangle edges projected onto the plan, in mm.
 */
export interface GlbElement {
  extras: Record<string, unknown>;
  /** Triangle edges on the plan (x, y in millimetres); vertical edges collapse to a point. */
  edges: [[number, number], [number, number]][];
}

export async function readGlb(bytes: Uint8Array): Promise<GlbElement[]> {
  const doc = await new NodeIO().readBinary(bytes);
  const out: GlbElement[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const edges: GlbElement['edges'] = [];
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const plan = (i: number): [number, number] => {
        const [x, , z] = pos.getElement(i, [0, 0, 0]);
        return [x * 1000, z * 1000];
      };
      const idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const at = (k: number) => (idx ? idx.getScalar(k) : k);
      for (let t = 0; t + 2 < n; t += 3) {
        const [a, b, c] = [plan(at(t)), plan(at(t + 1)), plan(at(t + 2))];
        edges.push([a, b], [b, c], [c, a]);
      }
    }
    out.push({ extras: node.getExtras() ?? {}, edges });
  }
  return out;
}
