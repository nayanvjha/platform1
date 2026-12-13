import type { CabinetHardwareLine } from '@tatva/contracts';
import { GENERIC_HARDWARE } from './hardware-generic';

/**
 * AHS-P04.5: link each hardware line to a maker's item, only where the right to show it holds.
 * The counts are never changed: a link fills `maker_sku` on a copy of the line, nothing else.
 *
 * A source record is what the existing catalogue import holds for a variant: the maker SKU, the
 * page it was read from, the day it was read, and its `catalogue_source_permissions` row. The
 * permission test is the one the catalogue screens use: display allowed, not revoked, and not
 * past `expires_on` (inclusive, by calendar day). A record without a URL or a read date, or whose
 * permission is missing, expired or revoked, links nothing, and the line reads "maker not chosen".
 *
 * No hardware rows exist in the catalogue today (D-AHS-12 is met by `hardware-generic@1`, which
 * names no maker), so every line reads "maker not chosen" until licensed rows are imported.
 */
export const MAKER_NOT_CHOSEN = 'maker not chosen';

export interface HardwareSourcePermission {
  allow_display: boolean;
  /** YYYY-MM-DD; null means no end date. */
  expires_on: string | null;
  revoked_at: string | null;
}

export interface HardwareSourceRecord {
  item: CabinetHardwareLine['item'];
  /** The hardware line description this record fits, word for word. */
  description: string;
  maker_sku: string;
  source_url: string | null;
  /** YYYY-MM-DD, the day the source page was read. */
  read_on: string | null;
  permission: HardwareSourcePermission | null;
}

export interface HardwareLink {
  item: CabinetHardwareLine['item'];
  description: string;
  /** The `hardware-generic@1` item the line means, whatever maker is chosen. */
  generic_ref: string;
  maker: { sku: string; source_url: string; read_on: string } | null;
  status: 'linked' | typeof MAKER_NOT_CHOSEN;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a catalogue permission lets Tatva show the record on `today` (YYYY-MM-DD). */
export function permissionInForce(p: HardwareSourcePermission | null, today: string): boolean {
  if (!DAY.test(today)) throw new RangeError('today is a YYYY-MM-DD date');
  if (!p || !p.allow_display || p.revoked_at !== null) return false;
  return p.expires_on === null || (DAY.test(p.expires_on) && p.expires_on >= today);
}

const usable = (r: HardwareSourceRecord, today: string) =>
  r.maker_sku.trim().length > 0 &&
  typeof r.source_url === 'string' &&
  /^https:\/\//.test(r.source_url) &&
  typeof r.read_on === 'string' &&
  DAY.test(r.read_on) &&
  r.read_on <= today &&
  permissionInForce(r.permission, today);

/**
 * The lines with `maker_sku` filled from the first usable record for the same item and
 * description, and one link row per line saying where each SKU came from. Quantities, items and
 * descriptions are copied unchanged.
 */
export function linkHardware(
  lines: readonly CabinetHardwareLine[],
  records: readonly HardwareSourceRecord[],
  today: string,
): { lines: CabinetHardwareLine[]; links: HardwareLink[] } {
  if (!DAY.test(today)) throw new RangeError('today is a YYYY-MM-DD date');
  const out: CabinetHardwareLine[] = [];
  const links: HardwareLink[] = [];
  for (const l of lines) {
    const r = records.find(
      (x) => x.item === l.item && x.description === l.description && usable(x, today),
    );
    out.push({ ...l, maker_sku: r ? r.maker_sku : null });
    links.push({
      item: l.item,
      description: l.description,
      generic_ref: GENERIC_HARDWARE[l.item].ref,
      maker: r ? { sku: r.maker_sku, source_url: r.source_url!, read_on: r.read_on! } : null,
      status: r ? 'linked' : MAKER_NOT_CHOSEN,
    });
  }
  return { lines: out, links };
}
