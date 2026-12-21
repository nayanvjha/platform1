import * as WebIFC from 'web-ifc';

/**
 * PS-04 (FR-5): an independent IFC reader. Uses `web-ifc` (never the writer) and only IFC's
 * documented conventions: the length unit is read from the file's IfcUnitAssignment, each
 * element's IfcLocalPlacement chain is composed (location plus x axis, z up), and a body is read
 * from its IfcExtrudedAreaSolid profiles (arbitrary closed polyline or centred rectangle). Tatva's
 * documented axis mapping turns IFC y (up the sheet) back into plan y (down the sheet). Returns
 * each element's Tag (the plan element id), its IFC type and its profile outlines on the plan, in
 * millimetres.
 */
export interface IfcElement {
  type: 'wall' | 'slab' | 'door' | 'window' | 'opening' | 'stair';
  tag: string | null;
  name: string | null;
  /** One outline per extruded solid, plan x and y in millimetres. */
  outlines: [number, number][][];
}

const TYPES: [number, IfcElement['type']][] = [
  [WebIFC.IFCWALL, 'wall'],
  [WebIFC.IFCSLAB, 'slab'],
  [WebIFC.IFCDOOR, 'door'],
  [WebIFC.IFCWINDOW, 'window'],
  [WebIFC.IFCOPENINGELEMENT, 'opening'],
  [WebIFC.IFCSTAIR, 'stair'],
];

type Line = Record<string, unknown> & { type?: number };
type V = { value: number | string };
/** A 2D frame on the plan: origin and unit x axis (z is up, so y = z cross x). */
interface Frame {
  o: [number, number];
  x: [number, number];
}
const IDENTITY: Frame = { o: [0, 0], x: [1, 0] };

const val = (v: unknown): number => Number((v as V | undefined)?.value ?? 0);
const str = (v: unknown): string | null => {
  const s = (v as V | null | undefined)?.value;
  return typeof s === 'string' ? s : null;
};
const coords = (p: unknown): number[] =>
  (((p as Line | undefined)?.Coordinates as V[] | undefined) ?? []).map((c) => Number(c.value));
const ratios = (d: unknown): number[] =>
  (((d as Line | undefined)?.DirectionRatios as V[] | undefined) ?? []).map((c) => Number(c.value));

/** Point in frame f, then in its parent g. */
const apply = (f: Frame, [u, v]: [number, number]): [number, number] => [
  f.o[0] + u * f.x[0] - v * f.x[1],
  f.o[1] + u * f.x[1] + v * f.x[0],
];
const compose = (parent: Frame, child: Frame): Frame => {
  const o = apply(parent, child.o);
  const x: [number, number] = [
    child.x[0] * parent.x[0] - child.x[1] * parent.x[1],
    child.x[0] * parent.x[1] + child.x[1] * parent.x[0],
  ];
  return { o, x };
};

function axisFrame(axis: Line | null | undefined): Frame {
  if (!axis) return IDENTITY;
  const [lx = 0, ly = 0] = coords(axis.Location);
  const ref = axis.RefDirection ? ratios(axis.RefDirection) : [1, 0];
  const len = Math.hypot(ref[0] ?? 1, ref[1] ?? 0) || 1;
  return { o: [lx, ly], x: [(ref[0] ?? 1) / len, (ref[1] ?? 0) / len] };
}

function placementFrame(p: Line | null | undefined): Frame {
  if (!p) return IDENTITY;
  const own = axisFrame(p.RelativePlacement as Line);
  const parent = p.PlacementRelTo ? placementFrame(p.PlacementRelTo as Line) : IDENTITY;
  return compose(parent, own);
}

/** Millimetres per file length unit, from IfcUnitAssignment (SI metre with an optional prefix). */
function mmPerUnit(api: WebIFC.IfcAPI, model: number): number {
  const PREFIX: Record<string, number> = { MILLI: 1, CENTI: 10, DECI: 100 };
  const units = api.GetLineIDsWithType(model, WebIFC.IFCSIUNIT);
  for (let i = 0; i < units.size(); i++) {
    const u = api.GetLine(model, units.get(i)) as Line;
    if (str(u.UnitType) !== 'LENGTHUNIT') continue;
    const prefix = str(u.Prefix);
    return prefix ? (PREFIX[prefix] ?? 1000) : 1000;
  }
  return 1000;
}

function profileOutline(prof: Line): [number, number][] {
  if (prof.type === WebIFC.IFCARBITRARYCLOSEDPROFILEDEF) {
    const pts = (((prof.OuterCurve as Line).Points as Line[]) ?? []).map((p) => {
      const [x = 0, y = 0] = coords(p);
      return [x, y] as [number, number];
    });
    const [first, last] = [pts[0], pts[pts.length - 1]];
    if (first && last && first[0] === last[0] && first[1] === last[1]) pts.pop();
    return pts;
  }
  if (prof.type === WebIFC.IFCRECTANGLEPROFILEDEF) {
    const at = axisFrame(prof.Position as Line);
    const [w, d] = [val(prof.XDim) / 2, val(prof.YDim) / 2];
    return (
      [
        [-w, -d],
        [w, -d],
        [w, d],
        [-w, d],
      ] as [number, number][]
    ).map((q) => apply(at, q));
  }
  return [];
}

export async function readIfc(text: string): Promise<IfcElement[]> {
  const api = new WebIFC.IfcAPI();
  await api.Init();
  const model = api.OpenModel(new TextEncoder().encode(text));
  try {
    const k = mmPerUnit(api, model);
    const out: IfcElement[] = [];
    for (const [ifcType, type] of TYPES) {
      const ids = api.GetLineIDsWithType(model, ifcType);
      for (let i = 0; i < ids.size(); i++) {
        const el = api.GetLine(model, ids.get(i), true) as Line;
        const frame = placementFrame(el.ObjectPlacement as Line);
        const outlines: [number, number][][] = [];
        const reps = ((el.Representation as Line | null)?.Representations as Line[]) ?? [];
        for (const rep of reps)
          for (const item of (rep.Items as Line[]) ?? []) {
            if (item.type !== WebIFC.IFCEXTRUDEDAREASOLID) continue;
            const solid = compose(frame, axisFrame(item.Position as Line));
            outlines.push(
              profileOutline(item.SweptArea as Line).map((q) => {
                const [x, y] = apply(solid, q);
                // IFC y grows up the sheet; plan y grows down it (Tatva's documented mapping).
                return [x * k, -y * k] as [number, number];
              }),
            );
          }
        out.push({ type, tag: str(el.Tag), name: str(el.Name), outlines });
      }
    }
    return out;
  } finally {
    api.CloseModel(model);
  }
}
