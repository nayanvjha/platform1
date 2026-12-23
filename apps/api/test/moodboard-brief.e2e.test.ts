import { randomUUID } from "node:crypto";
import {
  CanvasDocument,
  CanvasDocumentFull,
  CanvasTemplateList,
  HomeProjectDetail,
} from "@tatva/contracts";
import { scene } from "@tatva/core";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./harness";
import { ADMIN_ORIGIN, staffSession } from "./staff-session";
import { bearer, memberFactory } from "./member";

/**
 * MB-02 (`mvx_moodboard_brief`): a new moodboard with a starting brief gets its label and swatch row
 * from the server; with the switch off the brief is ignored; an unknown look is refused. Seed 272's
 * starter templates are drafts, so no member sees them until staff publish.
 */
const STARTERS = [
  "Living room, warm Japandi",
  "Living room, Contemporary Indian",
  "Master bedroom, quiet Scandinavian",
  "Kids room, bright and playful",
  "Modular kitchen, Minimal",
  "Pooja corner, Traditional Indian",
  "Balcony garden, Biophilic",
  "Dining room, Mid-century",
  "Study and home office, Industrial",
  "Bathroom, spa calm",
  "Foyer, Art Deco welcome",
  "Whole home, Transitional",
];
let h: Harness;
let owner: { token: string; userId: string };
let projectId: string;
const server = () => h.app.getHttpServer();
const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const make = (body: object) =>
  request(server())
    .post("/api/v1/canvas/documents")
    .set(bearer(owner.token))
    .set("Idempotency-Key", randomUUID())
    .send({ title: "Untitled moodboard", home_project_id: projectId, ...body });
const elements = async (id: string) =>
  CanvasDocumentFull.parse(
    (
      await request(server())
        .get(`/api/v1/canvas/documents/${id}`)
        .set(bearer(owner.token))
        .expect(200)
    ).body,
  ).elements;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  owner = await memberFactory(h, "97592")("Kavya Menon", "homeowner");
  for (const f of [
    "plan_studio",
    "project_spine",
    "canvas_web",
    "canvas_phone",
    "mvx_moodboard_entry",
  ])
    await setFlag(`features.${f}`, true);
  projectId = HomeProjectDetail.parse(
    (
      await request(server())
        .post("/api/v1/home-projects")
        .set(bearer(owner.token))
        .send({ name: "Our flat" })
        .expect(201)
    ).body,
  ).id;
});
afterAll(async () => {
  await h?.close();
});

describe("starting brief", () => {
  it("writes the label and the style swatches", async () => {
    await setFlag("features.mvx_moodboard_brief", true);
    const d = CanvasDocument.parse(
      (await make({ brief: { room: "living", style: "japandi" } }).expect(201))
        .body,
    );
    const els = await elements(d.id);
    expect(els.find((e) => e.type === "text")!.props.text).toBe(
      "Living room, Japandi",
    );
    expect(
      els.filter((e) => e.type === "swatch").length,
    ).toBeGreaterThanOrEqual(3);
    expect(els.every((e) => !e.locked)).toBe(true);
  });

  it("uses the chosen colour story", async () => {
    const d = CanvasDocument.parse(
      (await make({ brief: { palette: ["#7d5d2e", "#6f7358"] } }).expect(201))
        .body,
    );
    const els = await elements(d.id);
    expect(els.map((e) => e.props.hex)).toEqual(["#7d5d2e", "#6f7358"]);
  });

  it("ignores the brief with the switch off, and refuses an unknown look", async () => {
    await setFlag("features.mvx_moodboard_brief", false);
    const d = CanvasDocument.parse(
      (await make({ brief: { room: "living", style: "japandi" } }).expect(201))
        .body,
    );
    expect(await elements(d.id)).toEqual([]);
    await make({ brief: { style: "vaporwave" } }).expect(400);
  });

  it("the 12 starter templates are drafts by the library author, over 10 rooms, with no pictures", async () => {
    const rows = await h.db.sql<
      { id: string; status: string; rooms: string[]; styles: string[] }[]
    >`
      SELECT t.document_id AS id, t.status, t.room_types::text[] AS rooms, t.style_slugs AS styles
        FROM canvas_templates t JOIN canvas_documents d ON d.id = t.document_id
       WHERE d.owner_user_id = '7a7e11b0-0000-4000-8000-000000000001' AND d.title = ANY(${STARTERS})`;
    expect(rows).toHaveLength(12);
    expect(rows.every((r) => r.status === "draft")).toBe(true);
    expect(new Set(rows.flatMap((r) => r.rooms)).size).toBeGreaterThanOrEqual(
      10,
    );
    expect(new Set(rows.flatMap((r) => r.styles)).size).toBeGreaterThanOrEqual(
      6,
    );
    const [pics] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM canvas_elements
       WHERE file_id IS NOT NULL AND document_id = ANY(${rows.map((r) => r.id)}::uuid[])`;
    expect(pics!.n).toBe(0);
  });

  it("the 12 starters are four of each page shape, and nothing hangs off a page", async () => {
    const rows = await h.db.sql<
      { artboard: { width_mm: number; height_mm: number }; over: number }[]
    >`
      SELECT f.props->'artboard' AS artboard,
             (SELECT count(*)::int FROM canvas_elements c
               WHERE c.parent_id = f.id AND (c.x + c.w > f.w + 1 OR c.y + c.h > f.h + 1)) AS over
        FROM canvas_elements f JOIN canvas_documents d ON d.id = f.document_id
       WHERE d.kind = 'template' AND d.title = ANY(${STARTERS}) AND f.parent_id IS NULL
         AND f.type = 'frame'`;
    const sizes = rows.map((r) => scene.pageSizeOf(r.artboard));
    for (const s of scene.PAGE_SIZES)
      expect(sizes.filter((x) => x === s)).toHaveLength(4);
    expect(rows.every((r) => r.over === 0)).toBe(true);
  });

  it("every starter colour has a plain name that fits its swatch, and no title wraps on to a photo", async () => {
    const rows = await h.db.sql<{ name: string; h: number }[]>`
      SELECT c.props->>'name' AS name, c.h::float8 AS h
        FROM canvas_elements c JOIN canvas_documents d ON d.id = c.document_id
       WHERE d.kind = 'template' AND d.title = ANY(${STARTERS}) AND c.type = 'swatch'`;
    expect(rows).toHaveLength(49);
    for (const r of rows) {
      expect(r.name).toMatch(/^[A-Z][a-z]+( [a-z]+)?$/);
      expect(r.name.length).toBeLessThanOrEqual(12);
      expect(r.h).toBeGreaterThan(54);
    }
    const titles = await h.db.sql<{ text: string }[]>`
      SELECT c.props->>'text' AS text FROM canvas_elements c JOIN canvas_documents d ON d.id = c.document_id
       WHERE d.kind = 'template' AND d.title = ANY(${STARTERS}) AND c.type = 'text'`;
    expect(titles.map((r) => r.text)).toContain("Traditional Indian pooja");
  });

  it("filters by look, page shape and palette; the brief stays with its owner", async () => {
    await setFlag("features.smc_templates", true);
    await setFlag("features.mvx_moodboard_brief", true);
    await setFlag("features.canvas_sharing", true);
    // TEST only: published in this test's own database, to see what a member would.
    await h.db
      .sql`UPDATE canvas_templates SET status = 'published', published_at = now()
      WHERE document_id IN (SELECT id FROM canvas_documents WHERE title = ANY(${STARTERS}))`;
    try {
      const list = async (q: string) =>
        CanvasTemplateList.parse(
          (
            await request(server())
              .get(`/api/v1/canvas/templates${q}`)
              .set(bearer(owner.token))
              .expect(200)
          ).body,
        ).data;
      const japandi = await list("?style=japandi");
      expect(japandi.length).toBeGreaterThan(0);
      // The look is on the card too, so the phone and the web can filter what they hold.
      expect(
        japandi.every((t) => t.styles.some((s) => s.slug === "japandi")),
      ).toBe(true);
      const tall = await list("?page_size=9_16");
      expect(tall.map((t) => scene.pageSizeOf(t.page))).toEqual([
        "9_16",
        "9_16",
        "9_16",
        "9_16",
      ]);
      const inColours = (await list("?palette=japandi")).map((t) => t.title);
      expect(inColours).toContain("Living room, warm Japandi");
      expect(inColours).not.toContain("Kids room, bright and playful");
      expect(await list("?palette=nope")).toEqual([]);

      const made = CanvasDocument.parse(
        (
          await request(server())
            .post(`/api/v1/canvas/templates/${japandi[0]!.id}/apply`)
            .set(bearer(owner.token))
            .set("Idempotency-Key", randomUUID())
            .send({
              home_project_id: projectId,
              brief: { room: "living", style: "japandi" },
            })
            .expect(201)
        ).body,
      );
      const brief = (els: { props: Record<string, unknown> }[]) =>
        els.map((e) => e.props.brief).filter(Boolean);
      expect(brief(await elements(made.id))).toEqual([
        { room: "living", style: "japandi" },
      ]);
      const { token } = (
        await request(server())
          .post(`/api/v1/canvas/documents/${made.id}/shares`)
          .set(bearer(owner.token))
          .set("Idempotency-Key", randomUUID())
          .send({ role: "viewer", expires_in_days: 7 })
          .expect(201)
      ).body as { token: string };
      const seen = await request(server())
        .get(`/api/v1/shared/canvas/${token}`)
        .expect(200);
      expect(JSON.stringify(seen.body)).not.toContain('"brief"');
    } finally {
      await h.db
        .sql`UPDATE canvas_templates SET status = 'draft', published_at = NULL
        WHERE document_id IN (SELECT id FROM canvas_documents WHERE title = ANY(${STARTERS}))`;
    }
  });

  it("a starter template, once staff publish it, makes a moodboard with its empty places", async () => {
    await setFlag("features.smc_templates", true);
    const ops = await staffSession(h, "ops-mb02@tatva.test", "ops");
    const [t] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM canvas_documents WHERE kind = 'template' AND title = 'Living room, warm Japandi'`;
    const staff = (path: string) =>
      request(server())
        .post(`/api/v1/admin/canvas/templates/${t!.id}/${path}`)
        .set("Cookie", ops)
        .set("Origin", ADMIN_ORIGIN)
        .set("X-Action-Reason", encodeURIComponent("Starter templates"))
        .send({});
    await staff("publish").expect(200);
    try {
      const made = CanvasDocument.parse(
        (
          await request(server())
            .post(`/api/v1/canvas/templates/${t!.id}/apply`)
            .set(bearer(owner.token))
            .set("Idempotency-Key", randomUUID())
            .send({ home_project_id: projectId })
            .expect(201)
        ).body,
      );
      const els = await elements(made.id);
      const places = els.filter((e) => e.type === "frame" && e.props.slot);
      expect(places).toHaveLength(4);
      expect(
        els.filter((e) => e.type === "swatch").length,
      ).toBeGreaterThanOrEqual(3);
      expect(
        els.some(
          (e) =>
            e.type === "text" && e.props.text === "Living room, warm Japandi",
        ),
      ).toBe(true);
    } finally {
      await staff("unpublish").expect(200);
      await setFlag("features.smc_templates", false);
    }
  });
});
