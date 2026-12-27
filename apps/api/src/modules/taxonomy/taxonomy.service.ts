import { Inject, Injectable } from '@nestjs/common';
import type { Category, CityList, Locality, Service, StyleList, TagList } from '@tatva/contracts';
import { cityName } from '@tatva/core';
import { categoryListedSql, type DbHandle, schema } from '@tatva/db';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import type { Tx } from '../../common/database/transaction';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

type Runner = DbHandle['db'] | Tx;
type CategoryRow = typeof schema.categories.$inferSelect;

export const toCategory = (c: CategoryRow): Category => ({
  id: c.id,
  slug: c.slug,
  name: c.name,
  description: c.description,
  sort_order: c.sortOrder,
  requires_registration: c.requiresRegistration ?? null,
  version: c.version,
});

export const toService = (s: typeof schema.services.$inferSelect): Service => ({
  id: s.id,
  category_id: s.categoryId,
  slug: s.slug,
  name: s.name,
  sort_order: s.sortOrder,
});

export const toLocality = (l: typeof schema.localities.$inferSelect): Locality => ({
  id: l.id,
  slug: l.slug,
  name: l.name,
  zone: l.zone,
  sort_order: l.sortOrder,
});

/**
 * Categories, services and localities are data (CATEGORY-001): every read goes to the database,
 * so an admin change is live on the next request; HTTP caching adds at most 60 s.
 */
@Injectable()
export class TaxonomyService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly settings: SettingsService,
  ) {}

  /**
   * GET /taxonomy/tags (MB-2): the latest published vocabulary version and the tags active in it
   * (introduced at or before it, not retired by it, status active), in kind then sort order.
   */
  async activeTags(): Promise<TagList> {
    const sql = this.db.sql;
    const [v] = await sql<{ version: number | null }[]>`
      SELECT max(version) AS version FROM taxonomy_versions`;
    const version = v?.version ?? 0;
    const rows = await sql<
      {
        id: string;
        kind: TagList['tags'][number]['kind'];
        slug: string;
        name: string;
        sort_order: number;
        meta: Record<string, unknown>;
      }[]
    >`
      SELECT id, kind, slug::text AS slug, name, sort_order, meta
        FROM tags
       WHERE status = 'active' AND introduced_in <= ${version}
         AND (retired_in IS NULL OR retired_in > ${version})
       ORDER BY kind, sort_order, name`;
    return { version, tags: rows.map((r) => ({ ...r })) };
  }

  /** GET /taxonomy/styles (MB-4): active styles only, in sort order; empty while all are draft. */
  async activeStyles(): Promise<StyleList> {
    const rows = await this.db.sql<
      { id: string; slug: string; name: string; descriptor: string | null }[]
    >`SELECT id, slug::text AS slug, name, descriptor FROM styles
       WHERE status = 'active' ORDER BY sort_order, name`;
    return { data: rows.map((r) => ({ ...r })) };
  }

  async activeCategories(): Promise<Category[]> {
    const rows = await this.db.db
      .select()
      .from(schema.categories)
      .where(eq(schema.categories.status, 'active'))
      .orderBy(asc(schema.categories.sortOrder), asc(schema.categories.name));
    return rows.map(toCategory);
  }

  /** Active categories with enough public professionals to be listed (D-P8-07). */
  async listedCategories(): Promise<Category[]> {
    const launch = await this.settings.get(
      SETTING.discoveryLaunch.key,
      SETTING.discoveryLaunch.schema,
    );
    const rows = await this.db.db
      .select()
      .from(schema.categories)
      .where(sql.raw(categoryListedSql('categories', launch.min_public_per_category)))
      .orderBy(asc(schema.categories.sortOrder), asc(schema.categories.name));
    return rows.map(toCategory);
  }

  async servicesOf(categoryId: string): Promise<Service[]> {
    const [category] = await this.db.db
      .select({ status: schema.categories.status })
      .from(schema.categories)
      .where(eq(schema.categories.id, categoryId));
    if (category?.status !== 'active') throw new ApiError('NOT_FOUND');
    const rows = await this.db.db
      .select()
      .from(schema.services)
      .where(and(eq(schema.services.categoryId, categoryId), eq(schema.services.active, true)))
      .orderBy(asc(schema.services.sortOrder), asc(schema.services.name));
    return rows.map(toService);
  }

  private async cityFilterOn(): Promise<boolean> {
    const s = SETTING.smcSearchSuggestFeatures;
    return (await this.settings.get(s.key, s.schema)).enabled;
  }

  /**
   * SMC-07: the cities with an Idea on show (the `ideas` view, so exactly what the feed lists),
   * most first. Empty while the city filter or Ideas itself is off.
   */
  async ideaCities(): Promise<CityList> {
    const ideas = SETTING.canvasFeatures;
    if (!(await this.cityFilterOn()) || !(await this.settings.get(ideas.key, ideas.schema)).enabled)
      return { data: [] };
    const rows = await this.db.sql<{ slug: string; idea_count: number }[]>`
      SELECT l.city_slug AS slug, count(*)::int AS idea_count
        FROM ideas i JOIN localities l ON l.id = i.locality_id
       GROUP BY l.city_slug
       ORDER BY count(*) DESC, l.city_slug`;
    return { data: rows.map((r) => ({ ...r, name: cityName(r.slug) })) };
  }

  /** PT-06: the cities a professional can work in, whether or not anyone there shows an Idea yet. */
  async workCities(): Promise<{ slug: string; name: string }[]> {
    const rows = await this.db.db
      .selectDistinct({ slug: schema.localities.citySlug })
      .from(schema.localities)
      .where(eq(schema.localities.active, true))
      .orderBy(asc(schema.localities.citySlug));
    return rows.map((r) => ({ ...r, name: cityName(r.slug) }));
  }

  /** Gurugram's areas; another city's only while the city filter is on (SMC-07), else none. */
  async activeLocalities(city = 'gurugram'): Promise<Locality[]> {
    // Refused, as before SMC-07, until the city filter is switched on.
    if (city !== 'gurugram' && !(await this.cityFilterOn()))
      throw new ApiError('VALIDATION_FAILED');
    const rows = await this.db.db
      .select()
      .from(schema.localities)
      .where(and(eq(schema.localities.citySlug, city), eq(schema.localities.active, true)))
      .orderBy(asc(schema.localities.sortOrder), asc(schema.localities.name));
    return rows.map(toLocality);
  }

  async categoriesByIds(ids: string[], runner: Runner = this.db.db): Promise<CategoryRow[]> {
    if (ids.length === 0) return [];
    return runner.select().from(schema.categories).where(inArray(schema.categories.id, ids));
  }
}
