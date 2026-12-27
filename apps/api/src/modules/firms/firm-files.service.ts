import { createHash } from 'node:crypto';
import {
  FirmFile,
  firmFileChange,
  firmFileTaxWords,
  QuoteScope,
  scopeRows,
  type EstimateExportKind,
  type FirmClientFileCreate,
  type FirmFileCopy,
  type FirmFileExport,
  type FirmFileMark,
  type QuoteDocument,
} from '@tatva/contracts';
import { canonicalJson, screenText } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { ProjectRecordService } from '../project-record/project-record.service';
import { rowsOf, todayIst } from '../quotation-studio/priced';
import { QuoteService } from '../quotation-studio/quote.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { assertJobOpen, firmJobAccess, type FirmJobRef } from './firm-access';
import { FirmsService } from './firms.service';

interface LineFacts {
  line_key: string;
  rate_paise: string;
  caution: boolean;
  plan_version: number | null;
  note: string | null;
  book_version: number | null;
  book_name: string | null;
  book_ends_on: string | null;
  example: boolean;
}

const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const lines = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`;
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

function rateFrom(l: LineFacts, on: string): string {
  if (Number(l.rate_paise) === 0) return 'Rate needed';
  if (l.example) return 'An example rate';
  if (l.book_version === null) return 'Typed by hand';
  const last = day(l.book_ends_on!);
  return `Rate version ${l.book_version}, ${l.book_name}, ${
    l.book_ends_on! < on ? `ended on ${last}, before this quote` : `good until ${last}`
  }`;
}

/**
 * Builds the one document that the preview, the PDF and the Excel file are drawn from. A
 * client copy and the internal copy say the same of the quote; what only the firm may know is in
 * `internal`, which a client copy never has. 404 while `lab_firm_exports` is off.
 */
@Injectable()
export class FirmFilesService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly firms: FirmsService,
    private readonly quotes: QuoteService,
    private readonly projects: ProjectRecordService,
    private readonly flags: FeatureFlagsService,
  ) {}

  private async assertOn(): Promise<void> {
    await this.firms.assertOn();
    await this.flags.assertOn('lab_firm_exports');
  }

  async build(
    actor: UserActor,
    ref: FirmJobRef,
    version: number,
    copy: FirmFileCopy,
  ): Promise<FirmFile> {
    await this.assertOn();
    const quote = await this.quotes.read(actor, ref, version);
    const facts = await this.db.db.transaction(async (tx) => {
      const need = copy === 'internal' ? 'price.write' : 'price.read';
      const job = await firmJobAccess(tx, actor.userId, ref, need);
      const [kept] = await rowsOf<{ scope: unknown }>(
        tx,
        sql`SELECT scope FROM lab_estimate_scopes
             WHERE project_id = ${job.id} AND version = ${version}`,
      );
      const [head] = await rowsOf<{ change_reason: string | null; before: number | null }>(
        tx,
        sql`SELECT e.change_reason,
                   (SELECT max(b.version) FROM project_estimates b
                     WHERE b.project_id = e.project_id AND b.version < e.version
                       AND b.status <> 'draft'
                       AND (SELECT design_id FROM firm_proposals
                             WHERE project_id = b.project_id AND version = b.version)
                         IS NOT DISTINCT FROM
                           (SELECT design_id FROM firm_proposals
                             WHERE project_id = e.project_id AND version = e.version)) AS before
              FROM project_estimates e
             WHERE e.project_id = ${job.id} AND e.version = ${version}`,
      );
      const rows = await rowsOf<LineFacts>(
        tx,
        sql`SELECT l.line_key, l.rate_paise,
                   coalesce((l.source->>'caution')::boolean, false) AS caution,
                   l.source_plan_version AS plan_version, l.spec->>'note' AS note,
                   b.version AS book_version, b.name AS book_name, b.ends_on::text AS book_ends_on,
                   coalesce(i.rate_source = 'example', false) AS example
              FROM project_estimate_lines l
              LEFT JOIN firm_rate_rows r ON r.id = l.rate_item_id AND r.firm_id = ${job.firm_id}
              LEFT JOIN firm_rate_books b ON b.id = r.book_id
              LEFT JOIN pro_rate_items i ON i.id = l.rate_item_id
             WHERE l.project_id = ${job.id} AND l.version = ${version} ORDER BY l.line_no`,
      );
      return { job, head, rows, scope: kept ? QuoteScope.parse(kept.scope) : null };
    });
    const { job, head, rows } = facts;
    const before = head?.before ? await this.quotes.read(actor, ref, head.before) : null;

    const draft = quote.status === 'draft';
    const today = todayIst();
    const rates_on = quote.sent_on ?? today;
    const marks = rows.flatMap((l) => {
      const of: FirmFileMark[] = [
        ...(Number(l.rate_paise) === 0 ? (['rate_needed'] as const) : []),
        ...(l.caution ? (['estimated'] as const) : []),
        ...(l.example ? (['example_rate'] as const) : []),
      ];
      return of.length > 0 ? [{ line_id: l.line_key, marks: of }] : [];
    });
    const needed = marks.filter((m) => m.marks.includes('rate_needed')).length;
    const missing = draft
      ? [
          ...(rows.length === 0 ? ['The quote has no lines yet.'] : []),
          ...(needed > 0 ? [`Rate needed on ${lines(needed)}.`] : []),
          ...new Set(quote.issues.map((i) => i.message)),
        ]
      : [];
    const said = {
      job: job.title,
      client: job.client_name,
      rates_on,
      draft,
      missing,
      tax_words: firmFileTaxWords(quote),
      marks,
      scope: scopeRows(facts.scope),
      change: before ? firmFileChange(before, quote, day) : null,
    };
    const shown: QuoteDocument = { ...quote, issues: [] };
    return FirmFile.parse({
      schema: 'firm-file-1',
      copy,
      made_on: today,
      quote: shown,
      ...said,
      // What is only true today is left out, so a version keeps its check for good.
      content_hash: sha256(
        canonicalJson({ ...said, quote: { ...shown, expired: false, status: null } }),
      ),
      internal:
        copy === 'internal'
          ? {
              lines: rows.map((l) => ({
                line_id: l.line_key,
                rate_from: rateFrom(l, rates_on),
                plan_version: l.plan_version,
                note: l.note,
              })),
              change_reason: head?.change_reason ?? null,
              notes: quote.issues.map((i) => i.message),
            }
          : null,
    });
  }

  async create(
    actor: UserActor,
    ref: FirmJobRef,
    version: number,
    copy: FirmFileCopy,
    format: FirmClientFileCreate['format'],
  ): Promise<FirmFileExport> {
    const file = await this.build(actor, ref, version, copy);
    const kind: EstimateExportKind = copy === 'internal' ? 'internal_xlsx' : `client_${format}`;
    return this.quotes.requestExport(actor, ref, version, kind, file);
  }

  /** The internal file is named by its own kind, so only staff who may make one can open it. */
  async read(
    actor: UserActor,
    ref: FirmJobRef,
    version: number,
    exportId: string,
  ): Promise<FirmFileExport> {
    await this.assertOn();
    const { kind, ...file } = await this.quotes.readExport(actor, ref, version, exportId, [
      'client_pdf',
      'client_xlsx',
      'internal_xlsx',
    ]);
    if (kind === 'internal_xlsx')
      await this.db.db.transaction((tx) => firmJobAccess(tx, actor.userId, ref, 'price.write'));
    return file;
  }

  /** What the draft includes, leaves out or expects from others. A final version keeps its own. */
  async putScope(actor: UserActor, ref: FirmJobRef, body: QuoteScope): Promise<FirmFile> {
    await this.assertOn();
    if (body.rows.some((r) => r.note && screenText(r.note) !== null))
      throw new ApiError('BLOCKED_TEXT');
    const version = await this.db.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'price.write', true);
      assertJobOpen(job);
      const draft = await this.projects.draftOf(tx, job.id);
      if (!draft) throw new ApiError('PROJECT_STATE', { reason: 'no_draft' });
      await tx.execute(sql`
        INSERT INTO lab_estimate_scopes (project_id, version, scope)
        VALUES (${job.id}, ${draft.version}, ${JSON.stringify(body)}::jsonb)
        ON CONFLICT (project_id, version) DO UPDATE SET scope = EXCLUDED.scope, updated_at = now()`);
      return draft.version;
    });
    return this.build(actor, ref, version, 'client');
  }
}
