import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seed } from './migrator';
import { createTempDatabase } from './testing/temp-database';

/**
 * Migration 0142 and seed 142: the quotation studio (Decorics parity run DQ-2). Tenant isolation of
 * the rate library is in the schema; new estimate columns freeze with the version; area and lump-sum
 * lines keep their arithmetic; fee alternatives freeze; share tokens are hashes; fee choices are
 * append-only and an acceptance is always a signed-in person.
 */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;

beforeAll(async () => {
  temp = await createTempDatabase();
  await seed(temp.sql);
});
afterAll(async () => {
  await temp?.drop();
});

let n = 0;
async function member(): Promise<string> {
  n += 1;
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status) VALUES (${`+9190420${String(n).padStart(5, '0')}`}, 'Neha Jain', 'active')
    RETURNING id`;
  return u!.id;
}

async function professional(): Promise<{ id: string; userId: string }> {
  const userId = await member();
  const [category] = await temp.sql<
    { id: string }[]
  >`SELECT id FROM categories WHERE slug = 'painters'`;
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
    VALUES (${userId}, ${`ankit-dq-${n}`}, 'Ankit Sharma', ${category!.id}) RETURNING id`;
  return { id: p!.id, userId };
}

async function project(): Promise<{
  projectId: string;
  homeownerId: string;
  pro: { id: string; userId: string };
}> {
  const homeownerId = await member();
  const pro = await professional();
  const [c] = await temp.sql<{ id: string }[]>`
    INSERT INTO conversations (homeowner_user_id, professional_id, status, first_reply_at)
    VALUES (${homeownerId}, ${pro.id}, 'active', now()) RETURNING id`;
  const [row] = await temp.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, created_by_user_id)
    VALUES (${c!.id}, ${homeownerId}, ${pro.id}, 'Two-bedroom flat', ${pro.userId}) RETURNING id`;
  await temp.sql`INSERT INTO project_estimates (project_id, version, pricing_version) VALUES (${row!.id}, 1, 1)`;
  return { projectId: row!.id, homeownerId, pro };
}

async function send(projectId: string) {
  await temp.sql`UPDATE project_estimates SET status = 'sent', sent_at = now() WHERE project_id = ${projectId} AND version = 1`;
}

const feeOption = (projectId: string, seq = 1) =>
  temp.sql`
  INSERT INTO project_estimate_fee_options (project_id, version, seq, title, method, basis, tax, fee_paise, total_paise)
  VALUES (${projectId}, 1, ${seq}, 'Fixed design fee', 'fixed',
          ${JSON.stringify({ method: 'fixed', amount_paise: 20_000_000 })}::jsonb,
          ${JSON.stringify({ treatment: 'taxable', rate_percent: 18 })}::jsonb, 20000000, 23600000)
  RETURNING option_key`.then((r) => r as unknown as { option_key: string }[]);

describe('0142 quotation studio', () => {
  it('seeds the flag off', async () => {
    const [row] = await temp.sql<{ value: { enabled: boolean } }[]>`
      SELECT value FROM settings WHERE key = 'features.quotation_studio'`;
    expect(row!.value).toEqual({ enabled: false });
  });

  it('keeps every room and item inside its owner library', async () => {
    const a = await professional();
    const b = await professional();
    const [type] = await temp.sql<{ id: string }[]>`
      INSERT INTO pro_rate_project_types (professional_id, name) VALUES (${a.id}, '2BHK flat') RETURNING id`;
    const [room] = await temp.sql<{ id: string }[]>`
      INSERT INTO pro_rate_rooms (professional_id, project_type_id, name) VALUES (${a.id}, ${type!.id}, 'Kitchen')
      RETURNING id`;
    await expect(
      temp.sql`INSERT INTO pro_rate_rooms (professional_id, project_type_id, name) VALUES (${b.id}, ${type!.id}, 'Hall')`,
    ).rejects.toThrow(/pro_rate_rooms_type_fkey/);
    await expect(
      temp.sql`INSERT INTO pro_rate_items (professional_id, room_id, name, pricing_method, unit, rate_paise)
               VALUES (${b.id}, ${room!.id}, 'Wardrobe', 'unit', 'nos', 100)`,
    ).rejects.toThrow(/pro_rate_items_room_fkey/);
    await temp.sql`INSERT INTO pro_rate_items (professional_id, room_id, name, pricing_method, unit, rate_paise, rate_source)
                   VALUES (${a.id}, ${room!.id}, 'Base cabinet', 'unit', 'running_ft', 120000, 'example')`;
    await expect(
      temp.sql`INSERT INTO pro_rate_items (professional_id, room_id, name, pricing_method, unit, rate_paise)
               VALUES (${a.id}, ${room!.id}, 'Flooring', 'area', 'nos', 100)`,
    ).rejects.toThrow(/pro_rate_items_area_unit_ck/);
    await expect(
      temp.sql`INSERT INTO pro_rate_items (professional_id, room_id, name, pricing_method, unit, rate_paise, tax_rate_percent)
               VALUES (${a.id}, ${room!.id}, 'Paint', 'unit', 'nos', 100, 41)`,
    ).rejects.toThrow(/pro_rate_items_tax_rate_ck/);
  });

  it('checks area and lump-sum line arithmetic and the line discount', async () => {
    const { projectId } = await project();
    const line = (
      no: number,
      method: string,
      qty: string,
      unit: string,
      l: string | null,
      w: string | null,
      disc = 0,
    ) =>
      temp.sql`INSERT INTO project_estimate_lines
                 (project_id, version, line_no, label, quantity, unit, rate_paise, amount_paise, pricing_method,
                  length, width, discount_paise)
               VALUES (${projectId}, 1, ${no}, 'Line', ${qty}::numeric, ${unit}, 15000,
                       round(${qty}::numeric * 15000), ${method}, ${l}::numeric, ${w}::numeric, ${disc})`;
    await line(1, 'area', '128.13', 'sq_ft', '12.5', '10.25');
    await expect(line(2, 'area', '128.12', 'sq_ft', '12.5', '10.25')).rejects.toThrow(
      /project_estimate_lines_area_ck/,
    );
    await expect(line(3, 'lump_sum', '2', 'lot', null, null)).rejects.toThrow(
      /project_estimate_lines_lump_ck/,
    );
    await expect(line(4, 'unit', '2', 'nos', '3', null)).rejects.toThrow(
      /project_estimate_lines_dims_ck/,
    );
    await expect(line(5, 'unit', '1', 'nos', null, null, 20000)).rejects.toThrow(
      /project_estimate_lines_discount_ck/,
    );
  });

  it('freezes the new version columns and the fee alternatives once sent', async () => {
    const { projectId } = await project();
    await temp.sql`UPDATE project_estimates SET place_of_supply_state_code = '27', quote_number = 'QT/2026-27/0001'
                   WHERE project_id = ${projectId}`;
    await expect(
      temp.sql`UPDATE project_estimates SET quote_number = 'BAD' WHERE project_id = ${projectId}`,
    ).rejects.toThrow(/project_estimates_quote_number_ck/);
    await feeOption(projectId);
    await send(projectId);
    await expect(
      temp.sql`UPDATE project_estimates SET place_of_supply_state_code = '29' WHERE project_id = ${projectId}`,
    ).rejects.toThrow(/a sent estimate is never edited/);
    await expect(feeOption(projectId, 2)).rejects.toThrow(
      /the rows of a sent estimate never change/,
    );
    await expect(
      temp.sql`DELETE FROM project_estimate_fee_options WHERE project_id = ${projectId}`,
    ).rejects.toThrow(/the rows of a sent estimate never change/);
  });

  it('stores share token hashes with a bounded expiry and keeps fee choices append-only', async () => {
    const { projectId, homeownerId, pro } = await project();
    const [opt] = await feeOption(projectId);
    await send(projectId);
    await expect(
      temp.sql`INSERT INTO project_estimate_shares (project_id, version, token_hash, created_by_user_id, expires_at)
               VALUES (${projectId}, 1, 'not-a-hash', ${pro.userId}, now() + interval '7 days')`,
    ).rejects.toThrow(/project_estimate_shares_token_ck/);
    await expect(
      temp.sql`INSERT INTO project_estimate_shares (project_id, version, token_hash, created_by_user_id, expires_at)
               VALUES (${projectId}, 1, ${'a'.repeat(64)}, ${pro.userId}, now() + interval '91 days')`,
    ).rejects.toThrow(/project_estimate_shares_expiry_ck/);
    const [share] = await temp.sql<{ id: string }[]>`
      INSERT INTO project_estimate_shares (project_id, version, token_hash, created_by_user_id, expires_at)
      VALUES (${projectId}, 1, ${'b'.repeat(64)}, ${pro.userId}, now() + interval '30 days') RETURNING id`;
    await expect(
      temp.sql`INSERT INTO project_estimate_fee_choices (project_id, version, option_key, via_share_id, kind)
               VALUES (${projectId}, 1, ${opt!.option_key}, ${share!.id}, 'accepted')`,
    ).rejects.toThrow(/project_estimate_fee_choices_who_ck/);
    const [choice] = await temp.sql<{ id: string }[]>`
      INSERT INTO project_estimate_fee_choices (project_id, version, option_key, via_share_id, kind)
      VALUES (${projectId}, 1, ${opt!.option_key}, ${share!.id}, 'indicated') RETURNING id`;
    await temp.sql`INSERT INTO project_estimate_fee_choices (project_id, version, option_key, by_user_id, kind)
                   VALUES (${projectId}, 1, ${opt!.option_key}, ${homeownerId}, 'accepted')`;
    await expect(
      temp.sql`UPDATE project_estimate_fee_choices SET kind = 'accepted' WHERE id = ${choice!.id}`,
    ).rejects.toThrow(/append-only/);
    // Revoking a share nulls nothing it should not: the choice survives the share's deletion.
    await temp.sql`DELETE FROM project_estimate_shares WHERE id = ${share!.id}`;
    const [after] = await temp.sql<{ via_share_id: string | null }[]>`
      SELECT via_share_id FROM project_estimate_fee_choices WHERE id = ${choice!.id}`;
    expect(after!.via_share_id).toBeNull();
  });
});
