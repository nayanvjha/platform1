import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  FEATURE_FLAGS,
  FEATURE_FLAGS_KEY,
  FeatureFlagsSetting,
  flagBase,
  readStoredSetting,
  type FeatureFlagDef,
  type FlagBacking,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import type { ZodType } from 'zod';
import { ENV, type Env } from '../../config/env';
import { SETTINGS_DB } from '../../infra/infra.module';

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

/** Owners of each stored switch a flag owns (EC-003), by settings key. */
const OWNERS: ReadonlyMap<string, { def: FeatureFlagDef; backing: FlagBacking }[]> = (() => {
  const m = new Map<string, { def: FeatureFlagDef; backing: FlagBacking }[]>();
  for (const def of FEATURE_FLAGS)
    for (const backing of def.backing) {
      const list = m.get(backing.key) ?? [];
      list.push({ def, backing });
      m.set(backing.key, list);
    }
  return m;
})();

/**
 * Reads `settings` rows (07 §8.5) with a per-process cache of at most 60 s, so a change
 * made by a super admin takes effect within 60 s without a deploy (REQ-PLAT-004).
 * Every read is validated against the key's schema; an invalid row is a defect and throws.
 *
 * EC-003: a switch that a feature flag owns (`features.canvas`, `ai.capabilities` and the rest in
 * `FEATURE_FLAGS`) is answered with the registry's state for this environment, so every existing
 * check (`flag.enabled`, `caps.room_analysis`) follows the one central configuration: ON in local
 * and staging (D-EC-01), the stored switch in production and test, a `features.flags` override
 * first, and off for a feature that is not built. Other fields of the row are returned as stored.
 */
@Injectable()
export class SettingsService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly unknownSeen = new Set<string>();
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    @Inject(SETTINGS_DB) private readonly db: DbHandle,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async get<T>(key: string, schema: ZodType<T>): Promise<T> {
    const value = await this.raw(key);
    if (value === undefined) throw new Error(`settings key missing: ${key}`);
    return this.read(key, schema, await this.overlay(key, value));
  }

  /** A key that may be absent (MB-8: `ai.limits`, `ai.envelope_paise_month` while OD-08 is open). */
  async getOptional<T>(key: string, schema: ZodType<T>): Promise<T | undefined> {
    const rows = await this.db.sql<
      { value: unknown }[]
    >`SELECT value FROM settings WHERE key = ${key}`;
    if (rows.length === 0) return undefined;
    return this.read(key, schema, await this.overlay(key, rows[0]?.value));
  }

  /**
   * The row as stored, without the flag overlay (cached like `get`); undefined when absent. Used by
   * the feature flag service to read the stored switches and the console to show them.
   */
  async raw(key: string): Promise<unknown> {
    const now = Date.now();
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > now) return hit.value;
    const rows = await this.db.sql<
      { value: unknown }[]
    >`SELECT value FROM settings WHERE key = ${key}`;
    if (rows.length === 0) return undefined;
    const value = rows[0]?.value;
    this.cache.set(key, { value, expiresAt: now + this.env.SETTINGS_CACHE_MS });
    return value;
  }

  /** `features.flags` overrides; a missing row (before seed 039) means none. */
  async flagOverrides(): Promise<FeatureFlagsSetting['overrides']> {
    const value = await this.raw(FEATURE_FLAGS_KEY);
    return value === undefined
      ? {}
      : this.read(FEATURE_FLAGS_KEY, FeatureFlagsSetting, value).overrides;
  }

  private async overlay(key: string, value: unknown): Promise<unknown> {
    const owners = OWNERS.get(key);
    if (!owners || value === null || typeof value !== 'object') return value;
    const overrides = await this.flagOverrides();
    const stored = value as Record<string, unknown>;
    const out: Record<string, unknown> = { ...stored };
    for (const { def, backing } of owners) {
      // Where a flag owns several switches, each keeps its own stored value when the stored
      // switch decides (production, test); the environment default and an override set them all.
      out[backing.field] = flagBase(def, {
        appEnv: this.env.APP_ENV,
        override: overrides[def.id],
        stored: stored[backing.field] === true,
      }).on;
    }
    return out;
  }

  /** A name this server does not know (a newer release wrote it) is left out, and logged once. */
  private read<T>(key: string, schema: ZodType<T>, value: unknown): T {
    return readStoredSetting(key, schema, value, (names) => {
      const seen = `${key}:${names.join()}`;
      if (this.unknownSeen.has(seen)) return;
      this.unknownSeen.add(seen);
      this.logger.warn(`setting ${key} names ${names.join(', ')}, unknown to this server`);
    });
  }

  /** Drops cached values (used after a settings write in this process, and by tests). */
  invalidate(key?: string): void {
    if (key) this.cache.delete(key);
    else this.cache.clear();
  }
}
