import { randomUUID } from 'node:crypto';
import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runDeletion } from '../src/jobs/deletion';

/**
 * The deletion diff (Track C Part 14, TC14.4 item 11; D-TC-111, risk R16). Finds every column that
 * points at a person (a foreign key to `users`, or a column named `user_id` or `*_user_id`), seeds one
 * member with at least one row in every one of them, runs J-10 and asserts that no row still points
 * at the erased member except the keep list below, each with its reason (07 section 9.1 KEEP). A new
 * user-linked table fails the coverage case until it is seeded here and either erased by J-10 or
 * kept with a reason. `audit_log` holds the person as an entity id, not a column of this kind, and is
 * append-only by design (ADMIN-021). Member export is not applicable (no export builder, D-TC-99).
 */

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
/** The job runs with the worker's own rights, so a missing GRANT fails here (0203). */
let worker: ReturnType<typeof connectAs>;

/** What stays after erasure, and why. Each kept row is also checked for personal text below. */
const KEEP: Record<string, string> = {
  'professionals.user_id':
    'the tombstone row "Former member" keeps id and category (07 section 3.5.2)',
  'consents.user_id': 'proof of consent (07 section 9.1 KEEP)',
  'data_requests.user_id': 'the completed deletion request itself',
  'files.owner_user_id':
    'rows marked deleted for J-15, which removes objects and rows; message attachments stay with the conversation (FND-DEL-3)',
  'file_tags.created_by': 'goes with its file when J-15 removes it (the file is marked deleted)',
  'messages.sender_user_id':
    'messages stay for the other person, shown as a former member (MSG-014)',
  'conversations.homeowner_user_id':
    'closed with a member_left line, kept for the other person (D-P9-23)',
  'reports.reporter_user_id': 'reports are kept without the note (07 section 9.1 KEEP, D-P10-31)',
  'reports.subject_user_id': 'reports about the person are kept for safety (D-P10-31)',
  'moderation_actions.subject_user_id': 'the staff and automated record of a decision is kept',
  // PT-10 (0285): the record of a rights case stays; the person's own words are erased.
  'removal_requests.counter_notice_by':
    'the fact and time of a counter-notice are kept without its text, as reports are (PT-10)',
  'moderation_appeals.requested_by':
    'the record of an appeal and its outcome is kept without the reason text (PT-10 FR-7)',
  // PR-1 (D-PR1-14): the project record is kept for the other side.
  'projects.homeowner_user_id': 'record kept for the other side, shown as Former member (D-PR1-14)',
  'projects.created_by_user_id':
    'record kept for the homeowner when the professional is erased, cancelled as account_closed (D-PR1-14)',
  'project_estimates.decided_by_user_id':
    'history of what was agreed, kept with the record (D-PR1-14)',
  'project_events.actor_user_id': 'history of what was agreed, kept with the record (D-PR1-14)',
  // DQ-2 (0142): append-only, ids and a date only; the same rule as `decided_by_user_id` above.
  'project_estimate_fee_choices.by_user_id':
    'history of what was agreed, kept with the record (D-PR1-14)',
  // BF-140 / DS-059 item 13: a version the person saved as an editor on someone else's plan is that
  // plan's history (append-only, RESTRICT); it carries no text of theirs and reads "Former member".
  'home_plan_versions.created_by':
    "versions saved as an editor on another member's plan stay as that plan's history (DS-059)",
  // Scenario 2 W0.04 (0093): the approvals record is append-only; the row stays and its name
  // snapshot becomes the fixed former-member wording.
  'approvals.approver_user_id':
    'the approvals record is append-only; the name snapshot reads Former Tatva member (W0.04)',
  // Scenario 2 W4.01 (0119): snag rows stay for the other side of the job, the erased person shown
  // as Former member (33/03 section 4, D-PR-19); their photos go with their files.
  'project_issues.raised_by_user_id':
    'snag kept for the other side, shown as Former member (W4.01)',
  'project_issues.owner_user_id': 'snag kept for the other side, shown as Former member (W4.01)',
  'project_issues.fixed_by_user_id': 'snag kept for the other side, shown as Former member (W4.01)',
  'project_issues.accepted_by_user_id':
    'snag kept for the other side, shown as Former member (W4.01)',
  // P2.6 design parity (0143): portfolio consent proof, as `consents`; the agreement is withdrawn
  // (account_closed) and the project hidden first. The rows hold ids, dates and a hash only.
  'portfolio_consents.homeowner_user_id':
    'proof of a portfolio permission, withdrawn as account_closed and the project hidden (P2.6, 07 section 9.1 KEEP)',
  'portfolio_consent_events.actor_user_id':
    'append-only proof of a portfolio permission act (P2.6, 07 section 9.1 KEEP)',
  // HZ-05 (0217): a review of a real job stays for the professional and other homeowners, shown as
  // "A homeowner" once the account is closed (FR-8); the row holds no name, phone or address.
  'professional_reviews.author_user_id':
    'a review of a real job, shown as "A homeowner" after erasure (HZ-05 FR-8); no name, phone or address in the row',
  // PT-08 (0260): the proof of what was published under which statement is kept as ids, dates and a
  // hash; the name, title and frozen items are erased and the page is withdrawn first.
  'publications.owner_user_id':
    'proof of a publication (hash, dates, statement version); name, title and items erased, page withdrawn (PT-08)',
  'publication_events.actor_user_id': 'append-only proof of a publish or withdraw act (PT-08)',
  'publication_proofs.actor_user_id':
    'proof of each publish and edit (hash, dates, statement version); name, title and items erased (PT-08)',
};

/**
 * The same diff for the professional record. The tombstone row is never deleted, so no cascade
 * fires: every foreign key to `professionals` is either emptied by J-10 or listed here with why.
 */
const KEEP_PROFESSIONAL: Record<string, string> = {
  'conversations.professional_id': 'conversations stay for the other person (MSG-014)',
  'projects.professional_id': 'the job record stays for the homeowner (D-PR1-14)',
  'plan_quotes.professional_id':
    "the homeowner's copy of a quote, with the name replaced (D-DS-331)",
  'portfolio_consents.professional_id': 'proof of a permission; ids, dates and a hash (0143)',
  'professional_declarations.professional_id': 'proof: a wording version and a time (0201)',
  'professional_reviews.professional_id': "the homeowner's review; the reply is erased (FR-8)",
  'professional_review_stats.professional_id': 'counts worked out from the kept reviews (0217)',
  'verification_cases.professional_id': 'the decision record, contacts and notes erased (D-P7-16)',
  'verification_events.professional_id': 'kinds, dates and reason codes only (D-P7-16)',
  'content_sources.professional_id': "staff's rights record for the content library (0031)",
  'project_shortlist.professional_id':
    "the homeowner's own list, shown as no longer available (HZ-08 FR-8)",
  'saved_professionals.professional_id':
    "the homeowner's own list, shown as no longer available (HZ-08 FR-8)",
};

async function professionalColumns(): Promise<string[]> {
  const rows = await temp.sql<{ col: string }[]>`
    SELECT DISTINCT c.conrelid::regclass::text || '.' || a.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
     WHERE c.contype = 'f' AND c.confrelid = 'professionals'::regclass`;
  return rows.map((r) => r.col).sort();
}

async function userColumns(): Promise<string[]> {
  const fks = await temp.sql<{ col: string }[]>`
    SELECT c.conrelid::regclass::text || '.' || a.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
     WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass`;
  const named = await temp.sql<{ col: string }[]>`
    SELECT c.table_name || '.' || c.column_name AS col
      FROM information_schema.columns c
      JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
       AND c.column_name ~ '(^|_)user_id$'`;
  return [...new Set([...fks, ...named].map((r) => r.col))].sort();
}

async function countsFor(userId: string, columns: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const col of columns) {
    const [table, column] = col.split('.') as [string, string];
    const [row] = await temp.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM ${temp.sql(table)} WHERE ${temp.sql(column)} = ${userId}`;
    out[col] = row!.n;
  }
  return out;
}

const hex64 = () => randomUUID().replace(/-/g, '').repeat(2);

async function user(phone: string, name: string, status = 'active'): Promise<string> {
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role)
    VALUES (${phone}, ${name}, ${status}::user_status, 'homeowner') RETURNING id`;
  return u!.id;
}

async function professional(userId: string, slug: string, name: string): Promise<string> {
  const [category] = await temp.sql<{ id: string }[]>`
    SELECT id FROM categories WHERE slug = 'painters'`;
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, business_name, bio, primary_category_id)
    VALUES (${userId}, ${slug}, ${name}, ${`${name} Works`}, 'Paint work', ${category!.id})
    RETURNING id`;
  return p!.id;
}

let erased: string;
let other: string;
let columns: string[];
let before: Record<string, number>;
let erasedPro: string;
let proColumns: string[];
let proBefore: Record<string, number>;

/** One member with a row in every user-linked column, plus rows of others that point at them. */
async function seedEverything(): Promise<void> {
  const sql = temp.sql;
  erased = await user('+919800000031', 'Asha Rao', 'deletion_pending');
  // 0475: they also signed in with Google; the id goes, so the same Google account can start again.
  await temp.sql`UPDATE users SET google_sub = '100000000000000000031' WHERE id = ${erased}`;
  other = await user('+919800000032', 'Neha Jain');
  const otherPro = await professional(
    await user('+919800000033', 'Ravi Kumar'),
    'ravi-kumar-tc14',
    'Ravi Kumar',
  );
  const myPro = await professional(erased, 'asha-rao-tc14', 'Asha Rao');
  erasedPro = myPro;
  const [notice] = await sql<{ id: string }[]>`SELECT id FROM legal_notices LIMIT 1`;
  const [locality] = await sql<{ id: string }[]>`SELECT id FROM localities LIMIT 1`;
  const [tag] = await sql<{ id: string }[]>`SELECT id FROM tags LIMIT 1`;

  await sql`INSERT INTO user_roles (user_id, role) VALUES (${erased}, 'homeowner'), (${erased}, 'professional')`;
  await sql`INSERT INTO sessions (user_id, token_hash, expires_at)
            VALUES (${erased}, ${hex64()}, now() + interval '30 days')`;
  await sql`INSERT INTO otp_challenges (user_id, phone_hash, code_hash, expires_at)
            VALUES (${erased}, ${hex64()}, ${hex64()}, now() + interval '5 minutes')`;
  await sql`INSERT INTO idempotency_keys (user_id, scope, key, request_hash)
            VALUES (${erased}, 'POST /boards', ${randomUUID()}, ${hex64()})`;
  await sql`INSERT INTO devices (user_id, installation_id, platform, app_version)
            VALUES (${erased}, 'install-tc14-diff', 'android', '0.3.0')`;
  await sql`INSERT INTO consents (user_id, notice_id, purposes, action)
            VALUES (${erased}, ${notice!.id}, '{core}', 'given')`;
  await sql`INSERT INTO notification_preferences (user_id, event_group, channel, enabled)
            VALUES (${erased}, 'updates', 'push', false)`;
  await sql`INSERT INTO accessibility_preferences (user_id, text_step) VALUES (${erased}, 2)`;
  await sql`INSERT INTO notifications (user_id, event_code, event_group, title)
            VALUES (${erased}, 'NTF-37', 'security', 'Your account will be deleted')`;
  // W4.05: a verified notice address and a queued email row; erasure clears the address and the
  // row goes with its notice, so nothing can be mailed to the person afterwards.
  await sql`UPDATE users SET email = 'erased-member@example.test', email_verified_at = now()
             WHERE id = ${erased}`;
  await sql`
    WITH n AS (
      INSERT INTO notifications (user_id, event_code, event_group, title)
      VALUES (${erased}, 'NTF-72', 'messages', 'An estimate was updated') RETURNING id)
    INSERT INTO notification_deliveries (notification_id, channel, template_version, status, next_attempt_at)
    SELECT id, 'email', 1, 'queued', now() + interval '1 hour' FROM n`;
  // W4.06: a queued SMS row to the account phone; erasure clears the phone and the row goes with
  // its notice, so no SMS can reach the person afterwards.
  await sql`
    WITH n AS (
      INSERT INTO notifications (user_id, event_code, event_group, title)
      VALUES (${erased}, 'NTF-99', 'messages', 'Handover was requested') RETURNING id)
    INSERT INTO notification_deliveries (notification_id, channel, template_version, status, next_attempt_at)
    SELECT id, 'sms', 1, 'queued', now() + interval '15 minutes' FROM n`;
  await sql`INSERT INTO notifications (user_id, actor_user_id, event_code, event_group, title)
            VALUES (${other}, ${erased}, 'NTF-10', 'messages', 'A new message')`;
  await sql`INSERT INTO analytics_events (event_id, name, schema_version, source, actor_type, user_id, occurred_at)
            VALUES (gen_random_uuid(), 'otp_verified', 1, 'server', 'user', ${erased}, now())`;
  // UX-05 (0350): with what they came to do.
  await sql`INSERT INTO homeowner_profiles (user_id, locality_id, primary_intent, onboarding_completed_at)
            VALUES (${erased}, ${locality!.id}, 'redesign', now())`;
  await sql`INSERT INTO studio_hidden (user_id, item_kind, item_id) VALUES (${erased}, 'idea', gen_random_uuid())`;
  await sql`INSERT INTO user_interests (user_id, axis, key, source) VALUES (${erased}, 'room', 'kitchen', 'chosen')`;
  await sql`INSERT INTO studio_preferences (user_id, real_projects_only) VALUES (${erased}, true)`;
  await sql`INSERT INTO member_discovery_prefs (user_id, city_slug, budget_band) VALUES (${erased}, 'pune', 'not_sure')`;

  const file = async (purpose: string) => {
    const [f] = await sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
      VALUES (${erased}, ${purpose}::file_purpose, ${`incoming/${randomUUID()}`}, 'image/jpeg', 10)
      RETURNING id`;
    return f!.id;
  };
  const cover = await file('cover');
  await file('message');
  await sql`INSERT INTO file_tags (file_id, tag_id, source, created_by)
            VALUES (${cover}, ${tag!.id}, 'professional', ${erased})`;
  // EC-007: a recently viewed Idea (any photo will do; the row is the person's, not the photo's).
  const [viewProject] = await sql<{ id: string }[]>`
    INSERT INTO portfolio_projects (professional_id, title, category_id)
    SELECT ${myPro}, 'Viewed room', primary_category_id FROM professionals WHERE id = ${myPro}
    RETURNING id`;
  const [viewImage] = await sql<{ id: string }[]>`
    INSERT INTO portfolio_images (project_id, file_id) VALUES (${viewProject!.id}, ${cover})
    RETURNING id`;
  await sql`INSERT INTO idea_views (user_id, portfolio_image_id) VALUES (${erased}, ${viewImage!.id})`;
  // PT-09 (0399): a question someone asked the erased professional, with its figures.
  await sql`INSERT INTO photo_questions (portfolio_image_id, asker_user_id, professional_id, body, expires_at)
            VALUES (${viewImage!.id}, ${other}, ${myPro}, 'Which paint is this?', now() + interval '72 hours')`;
  await sql`INSERT INTO professional_question_stats (professional_id, sample, answered) VALUES (${myPro}, 1, 1)`;
  // G-07 (0072): a design view of the erased member (an idea design of the viewed photo).
  const [viewDesign] = await sql<{ id: string }[]>`
    INSERT INTO studio_designs (source_kind, portfolio_image_id, category_id, title, status, published_at)
    VALUES ('idea', ${viewImage!.id}, (SELECT id FROM studio_categories ORDER BY sort_order LIMIT 1), 'Viewed room', 'published', now())
    RETURNING id`;
  await sql`INSERT INTO design_views (design_id, viewer_key, user_id)
            VALUES (${viewDesign!.id}, ${`u:${erased}`}, ${erased})`;
  // EC-008: a saved room (photo set) of the erased member.
  await sql`INSERT INTO room_photo_sets (user_id) VALUES (${erased})`;

  // Conversations both ways: the erased member as homeowner, and as the professional.
  const [asHomeowner] = await sql<{ id: string }[]>`
    INSERT INTO conversations (homeowner_user_id, professional_id) VALUES (${erased}, ${otherPro})
    RETURNING id`;
  const [asProfessional] = await sql<{ id: string }[]>`
    INSERT INTO conversations (homeowner_user_id, professional_id) VALUES (${other}, ${myPro})
    RETURNING id`;
  // TB-11 (0037): the person's draft document in a conversation where they are the professional.
  await sql`INSERT INTO pro_documents (conversation_id, author_user_id, tool, title, body)
            VALUES (${asProfessional!.id}, ${erased}, 'client_update', 'Site update', '{"text":"Frames fixed."}')`;
  await sql`INSERT INTO messages (conversation_id, sender_user_id, kind, body, client_msg_id)
            VALUES (${asHomeowner!.id}, ${erased}, 'text', 'Thursday works.', ${randomUUID()})`;
  // PR-1 (0041): a project where the person is the homeowner and accepted its estimate, and one where they
  // are the professional who started it.
  const [ravi] = await sql<
    { user_id: string }[]
  >`SELECT user_id FROM professionals WHERE id = ${otherPro}`;
  const [hoProject] = await sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                          accepted_estimate_version, accepted_at, created_by_user_id)
    VALUES (${asHomeowner!.id}, ${erased}, ${otherPro}, 'Kitchen', 'active', 1, now(), ${ravi!.user_id})
    RETURNING id`;
  await sql`INSERT INTO project_estimates (project_id, version, status, sent_at, decided_at, decided_by_user_id)
            VALUES (${hoProject!.id}, 1, 'accepted', now(), now(), ${erased})`;
  await sql`INSERT INTO project_events (project_id, kind, actor_user_id)
            VALUES (${hoProject!.id}, 'estimate_accepted', ${erased})`;
  // INT-05 (0385): an earlier version they declined, with why, in their own words.
  await sql`INSERT INTO project_estimates (project_id, version, status, sent_at, decided_at,
                                           decided_by_user_id, change_reason, decline_reason)
            VALUES (${hoProject!.id}, 2, 'declined', now(), now(), ${erased}, 'New prices',
                    'Our budget at Gurugram is smaller')`;
  // INT-07 (0385): a stage they marked "Not needed" on someone else's project.
  await sql`WITH theirs AS (INSERT INTO home_projects (owner_user_id, name)
                            VALUES (${other}, 'A shared flat') RETURNING id)
            INSERT INTO home_project_stage_skips (home_project_id, stage_key, user_id)
            SELECT id, 'plan', ${erased} FROM theirs`;
  // P2.6 design parity (0143): Ravi asked to show this job in his portfolio and the person agreed;
  // the project is published. J-10 withdraws the agreement (account_closed) and hides the project;
  // the request and its proof stay (KEEP).
  const [raviPortfolio] = await sql<{ id: string }[]>`
    INSERT INTO portfolio_projects (professional_id, title, category_id, status, rights_confirmed_at, published_at)
    SELECT ${otherPro}, 'Kitchen for a client', primary_category_id, 'published', now(), now()
      FROM professionals WHERE id = ${otherPro}
    RETURNING id`;
  const [portfolioConsent] = await sql<{ id: string }[]>`
    INSERT INTO portfolio_consents (portfolio_project_id, project_id, professional_id, homeowner_user_id, status,
                                    wording_version, image_ids, content_sha256, granted_at)
    VALUES (${raviPortfolio!.id}, ${hoProject!.id}, ${otherPro}, ${erased}, 'granted', 'draft-counsel-2026-12-13',
            ARRAY[${randomUUID()}]::uuid[], ${'e'.repeat(64)}, now())
    RETURNING id`;
  await sql`INSERT INTO portfolio_consent_events (consent_id, action, actor_user_id, wording_version, content_sha256)
            VALUES (${portfolioConsent!.id}, 'given', ${erased}, 'draft-counsel-2026-12-13', ${'e'.repeat(64)})`;
  // HZ-05 (0217): the person reviewed that job; the review stays, shown as "A homeowner".
  await sql`INSERT INTO professional_reviews (professional_id, project_id, author_user_id, rating, body)
            VALUES (${otherPro}, ${hoProject!.id}, ${erased}, 5, 'Neat work and the site was left clean.')`;
  // Scenario 2 W4.04 (0116): a milestone on that job with the person's photo and a date move by them.
  const [hoMilestone] = await sql<{ id: string }[]>`
    INSERT INTO project_milestones (project_id, milestone_key, seq, title, planned_date, due_date,
                                    estimate_version)
    VALUES (${hoProject!.id}, ${randomUUID()}, 1, 'Carcass installed', '2026-12-12', '2026-12-20', 1)
    RETURNING id`;
  const [evidencePhoto] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status)
    VALUES (${erased}, 'project_evidence', 'project-evidence/deletion-diff.jpg', 'image/jpeg', 1000, 'clean')
    RETURNING id`;
  await sql`INSERT INTO project_evidence (project_id, milestone_id, file_id, uploaded_by_user_id)
            VALUES (${hoProject!.id}, ${hoMilestone!.id}, ${evidencePhoto!.id}, ${erased})`;
  await sql`INSERT INTO project_milestone_date_changes (milestone_id, from_date, to_date, reason,
                                                        changed_by_user_id)
            VALUES (${hoMilestone!.id}, '2026-12-12', '2026-12-20', 'Site closed for a festival', ${erased})`;
  // Scenario 2 W4.01 (0119): a snag the person raised and accepted, with their photo, and an issue
  // they owned and fixed.
  const [hoSnag] = await sql<{ id: string }[]>`
    INSERT INTO project_issues (project_id, kind, title, severity, owner_user_id, raised_by_user_id,
                                due_date, status, started_at, fixed_at, fixed_by_user_id, accepted_at,
                                accepted_by_user_id)
    VALUES (${hoProject!.id}, 'snag', 'Shutter hinge loose', 'major', ${ravi!.user_id}, ${erased},
            '2026-12-20', 'accepted', now(), now(), ${ravi!.user_id}, now(), ${erased})
    RETURNING id`;
  const [snagPhoto] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status)
    VALUES (${erased}, 'project_evidence', 'project-evidence/deletion-diff-snag.jpg', 'image/jpeg', 1000, 'clean')
    RETURNING id`;
  await sql`INSERT INTO project_evidence (project_id, issue_id, role, file_id, uploaded_by_user_id)
            VALUES (${hoProject!.id}, ${hoSnag!.id}, 'report', ${snagPhoto!.id}, ${erased})`;
  await sql`INSERT INTO project_issues (project_id, kind, title, severity, owner_user_id, raised_by_user_id,
                                        due_date, status, started_at, fixed_at, fixed_by_user_id)
            VALUES (${hoProject!.id}, 'issue', 'Choose grout colour', 'minor', ${erased}, ${ravi!.user_id},
                    '2026-12-22', 'fixed', now(), now(), ${erased})`;
  // Scenario 2 W4.02: the job the person runs as the professional is in handover (it is cancelled as
  // account_closed below, like a proposed or active one).
  // Scenario 2 W4.02 (0121): a handover pack the person asked for on that job, with its PDF.
  const [packFile] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status, exif_stripped,
                       moderation_status)
    VALUES (${erased}, 'project_export', 'exports/projects/deletion-diff.pdf', 'application/pdf', 3000,
            'clean', true, 'approved')
    RETURNING id`;
  await sql`INSERT INTO project_exports (project_id, requested_by_user_id, status, stage, file_id,
                                         content_hash, page_count, byte_size)
            VALUES (${hoProject!.id}, ${erased}, 'ready', 'ready', ${packFile!.id}, ${'a'.repeat(64)}, 2,
                    3000)`;
  const [proProject] = await sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, created_by_user_id,
                          status, accepted_estimate_version, accepted_at, handover_requested_at)
    VALUES (${asProfessional!.id}, ${other}, ${myPro}, 'Living room', ${erased}, 'handover', 1, now(), now())
    RETURNING id`;
  await sql`INSERT INTO project_events (project_id, kind, actor_user_id)
            VALUES (${proProject!.id}, 'project_proposed', ${erased})`;
  // Scenario 2 W4.03 (0123): a closed job the person ran as the professional in the same conversation,
  // with their photo and a date move by them (written while not yet closed: the conversation already
  // holds the open job above, so the row starts cancelled). It stays closed (never cancelled after close); the photo
  // goes and the mover is no longer named, which the closed-job freeze allows.
  const [closedJob] = await sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, created_by_user_id,
                          status, cancelled_at, accepted_estimate_version, accepted_at,
                          handover_requested_at)
    VALUES (${asProfessional!.id}, ${other}, ${myPro}, 'Bathroom', ${erased}, 'cancelled', now(), 1, now(),
            now())
    RETURNING id`;
  const [closedMilestone] = await sql<{ id: string }[]>`
    INSERT INTO project_milestones (project_id, milestone_key, seq, title, planned_date, due_date,
                                    estimate_version)
    VALUES (${closedJob!.id}, ${randomUUID()}, 1, 'Tiles laid', '2026-11-12', '2026-11-20', 1)
    RETURNING id`;
  const [closedPhoto] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status)
    VALUES (${erased}, 'project_evidence', 'project-evidence/deletion-diff-closed.jpg', 'image/jpeg', 1000,
            'clean')
    RETURNING id`;
  await sql`INSERT INTO project_evidence (project_id, milestone_id, file_id, uploaded_by_user_id)
            VALUES (${closedJob!.id}, ${closedMilestone!.id}, ${closedPhoto!.id}, ${erased})`;
  await sql`INSERT INTO project_milestone_date_changes (milestone_id, from_date, to_date, reason,
                                                        changed_by_user_id)
            VALUES (${closedMilestone!.id}, '2026-11-12', '2026-11-20', 'Tiles arrived late', ${erased})`;

  await sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${erased}, ${other}), (${other}, ${erased})`;
  await sql`INSERT INTO reports (reporter_user_id, target_type, target_id, reason, note)
            VALUES (${erased}, 'user', ${other}, 'spam', 'Kept sending links')`;
  await sql`INSERT INTO reports (reporter_user_id, subject_user_id, target_type, target_id, reason)
            VALUES (${other}, ${erased}, 'user', ${erased}, 'abuse')`;
  await sql`INSERT INTO moderation_actions (source, target_type, target_id, action, reason_code, subject_user_id)
            VALUES ('automated', 'user', ${erased}, 'hold', 'spam', ${erased})`;

  const [board] = await sql<{ id: string }[]>`
    INSERT INTO boards (owner_user_id, name) VALUES (${erased}, 'Kitchen ideas') RETURNING id`;
  await sql`INSERT INTO board_items (board_id, kind, note_text, added_by_user_id)
            VALUES (${board!.id}, 'note', 'Brass handles', ${erased})`;
  // PT-10: their counter-notice on a rights case about the board, and their appeal of it.
  const [rightsCase] = await sql<{ id: string }[]>`
    INSERT INTO removal_requests (target_kind, target_id, kind, reference, received_at, due_at,
                                  counter_notice_at, counter_notice_text, counter_notice_by)
    VALUES ('board', ${board!.id}, 'rights_holder', 'public notice', now(), now() + interval '5 days', now(),
            'I took this photograph myself', ${erased}) RETURNING id`;
  await sql`INSERT INTO moderation_appeals (removal_request_id, requested_by, reason)
            VALUES (${rightsCase!.id}, ${erased}, 'Please look again, it is my own work')`;
  // PT-08: a published board and its publish event.
  const [pub] = await sql<{ id: string }[]>`
    INSERT INTO publications (item_kind, item_id, owner_user_id, title, display_name,
                              statement_version, content_sha256)
    VALUES ('board', ${board!.id}, ${erased}, 'Kitchen ideas', 'Asha R.', 'member-board-1',
            ${hex64()})
    RETURNING id`;
  await sql`INSERT INTO publication_items (publication_id, item_ref, sort_order, content)
            VALUES (${pub!.id}, ${randomUUID()}, 0, '{"kind":"note","text":"Brass handles"}'::jsonb)`;
  await sql`INSERT INTO publication_events (publication_id, kind, actor_user_id)
            VALUES (${pub!.id}, 'published', ${erased})`;
  await sql`INSERT INTO publication_proofs (publication_id, revision, title, display_name, statement_version,
                                            content_sha256, items, actor_user_id)
            VALUES (${pub!.id}, 1, 'Kitchen ideas', 'Asha R.', 'member-board-1', ${hex64()},
                    '[{"ref":"x","content":{"kind":"note","text":"Brass handles"}}]'::jsonb, ${erased})`;
  await sql`INSERT INTO board_shares (board_id, kind, conversation_id, created_by)
            VALUES (${board!.id}, 'conversation', ${asHomeowner!.id}, ${erased})`;
  await sql`INSERT INTO board_canvases (board_id, updated_by_user_id) VALUES (${board!.id}, ${erased})`;
  await sql`INSERT INTO board_exports (board_id, requested_by_user_id) VALUES (${board!.id}, ${erased})`;
  // PT-05: the person invited someone to their own board, and is a member of another's board.
  await sql`INSERT INTO board_members (board_id, user_id, role, invited_by)
            VALUES (${board!.id}, ${other}, 'viewer', ${erased})`;
  await sql`INSERT INTO board_number_invites (board_id, phone_hash, role, invited_by)
            VALUES (${board!.id}, ${'c'.repeat(64)}, 'viewer', ${erased})`;
  await sql`INSERT INTO board_invite_links (board_id, token_hash, created_by, expires_at)
            VALUES (${board!.id}, ${'a'.repeat(64)}, ${erased}, now() + interval '7 days')`;
  const [othersBoard] = await sql<{ id: string }[]>`
    INSERT INTO boards (owner_user_id, name) VALUES (${other}, 'Family flat') RETURNING id`;
  await sql`INSERT INTO board_members (board_id, user_id, role, status, invited_by, accepted_at)
            VALUES (${othersBoard!.id}, ${erased}, 'editor', 'active', ${other}, now())`;
  await sql`INSERT INTO board_activity (board_id, actor_user_id, kind, detail)
            VALUES (${othersBoard!.id}, ${erased}, 'member_joined', '{}'::jsonb)`;
  // PT-05 (0404): what the person said on their own board and on another's.
  await sql`INSERT INTO board_comments (board_id, author_user_id, body)
            VALUES (${board!.id}, ${erased}, 'Which handles do you like?'),
                   (${othersBoard!.id}, ${erased}, 'I like the green tiles'),
                   (${othersBoard!.id}, ${other}, 'Me too')`;

  const [project] = await sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type) VALUES (${erased}, 'My kitchen', 'kitchen')
    RETURNING id`;
  await sql`INSERT INTO design_versions (project_id, version, scene, validation, errors, warnings, readiness, created_by)
            VALUES (${project!.id}, 1, '{}'::jsonb, '{}'::jsonb, 0, 0, 'concept_only', ${erased})`;
  // TB-9 (0036): removed with the project by cascade.
  await sql`INSERT INTO design_assistant_sessions (project_id, user_id, brief)
            VALUES (${project!.id}, ${erased}, '{}'::jsonb)`;
  // PS-1 (0039): the person's home plans go whole, versions by cascade.
  // BF-081 / DS-009 (0048): the person's home projects go after their plans.
  const [homeProject] = await sql<{ id: string }[]>`
    INSERT INTO home_projects (owner_user_id, name, requirements) VALUES (${erased}, 'My flat', '{}'::jsonb)
    RETURNING id`;
  const [plan] = await sql<{ id: string }[]>`
    INSERT INTO home_plans (owner_user_id, project_id, title, current_version)
    VALUES (${erased}, ${homeProject!.id}, 'My flat', 1) RETURNING id`;
  // 0460: a room they designed, kept with that plan.
  await sql`INSERT INTO home_rooms (owner_user_id, id, plan_id, plan_version, body, current_version, total_paise)
            VALUES (${erased}, ${plan!.id}, ${plan!.id}, 1, '{}', 1, 1000)`;
  await sql`INSERT INTO home_room_versions (owner_user_id, room_id, n, body, total_paise)
            VALUES (${erased}, ${plan!.id}, 1, '{}', 1000)`;
  // 0461: that room, shown to a professional.
  await sql`INSERT INTO room_shares (conversation_id, owner_user_id, room_id, version, with_price, with_budget, content, fingerprint)
            VALUES (${asHomeowner!.id}, ${erased}, ${plan!.id}, 1, false, false, '{}', ${'a'.repeat(64)})`;
  // UX-04 (0240): a Home next step the person chose "Not now" on.
  await sql`INSERT INTO home_project_step_dismissals (home_project_id, user_id, step_id, until)
            VALUES (${homeProject!.id}, ${erased}, 'add_brief', now() + interval '1 day')`;
  // INT-08 (0403): where the person left off.
  await sql`INSERT INTO member_last_opened (user_id, home_project_id) VALUES (${erased}, ${homeProject!.id})`;
  // P2.5 design parity (0140): a project the person shared into an enquiry.
  await sql`INSERT INTO enquiry_project_shares (conversation_id, project_id, shared_by, project_name)
            VALUES (${asHomeowner!.id}, ${homeProject!.id}, ${erased}, 'My flat')`;
  // UX-05: the onboarding answers kept on that project.
  await sql`UPDATE home_projects
               SET request_brief = '{"city":"Gurugram","pincode":"122011","budget_band":"under_5l"}'::jsonb
             WHERE id = ${homeProject!.id}`;
  // HZ-09 (0271): a consultation request the person sent on that conversation.
  await sql`WITH m AS (
              INSERT INTO messages (conversation_id, sender_user_id, kind, body, client_msg_id)
              VALUES (${asHomeowner!.id}, ${erased}, 'text', 'Consultation request: kitchen.', ${randomUUID()})
              RETURNING id)
            INSERT INTO consultation_requests (conversation_id, message_id, requested_by_user_id,
              home_project_id, room_type, budget_band, timeline, mode, pincode, note)
            SELECT ${asHomeowner!.id}, m.id, ${erased}, ${homeProject!.id}, 'kitchen', 'under_5l',
                   'exploring', 'message_first', '122011', 'Call me after six' FROM m`;
  // INT-03 (0333): a look on the enquiry the person sent, on one they received as a professional, and
  // on one between two other people, which stays.
  const [notTheirs] = await sql<{ id: string }[]>`
    INSERT INTO conversations (homeowner_user_id, professional_id) VALUES (${other}, ${otherPro})
    RETURNING id`;
  await sql`INSERT INTO conversation_looks (conversation_id, style_ids, source)
            SELECT c.id, ARRAY(SELECT id FROM styles ORDER BY slug LIMIT 1), 'board'
              FROM conversations c
             WHERE c.id IN (${asHomeowner!.id}, ${asProfessional!.id}, ${notTheirs!.id})`;
  // HZ-10 (0272, 0302): the other professional's private note and stage about the erased client.
  await sql`INSERT INTO lead_pipeline (conversation_id, professional_id, stage)
            VALUES (${asHomeowner!.id}, ${otherPro}, 'site_visit')`;
  await sql`INSERT INTO lead_stage_events (conversation_id, professional_id, from_stage, to_stage)
            VALUES (${asHomeowner!.id}, ${otherPro}, 'new', 'site_visit')`;
  await sql`INSERT INTO lead_notes (conversation_id, professional_id, body)
            VALUES (${asHomeowner!.id}, ${otherPro}, 'Lives in tower B, call after six')`;
  // And what the erased person wrote and had worked out as a professional.
  const [own] = await sql<{ id: string; conversation_id: string }[]>`
    SELECT p.id, c.id AS conversation_id FROM professionals p
      JOIN conversations c ON c.professional_id = p.id WHERE p.user_id = ${erased} LIMIT 1`;
  await sql`INSERT INTO lead_notes (conversation_id, professional_id, body)
            VALUES (${own!.conversation_id}, ${own!.id}, 'My own note')`;
  await sql`INSERT INTO professional_metrics (professional_id, reply_sample, rate_sample,
              requests_received_30d, jobs_won_90d) VALUES (${own!.id}, 1, 1, 1, 0)`;
  // HZ-11 (0304): their badge grants and since when their profile was complete.
  await sql`INSERT INTO professional_badges (professional_id, badge, basis)
            VALUES (${own!.id}, 'verified', '[]'::jsonb)`;
  await sql`INSERT INTO professional_complete_since (professional_id) VALUES (${own!.id})`;
  await sql`INSERT INTO home_plan_versions (plan_id, version, scene, findings, errors, warnings, status, created_by)
            VALUES (${plan!.id}, 1, '{}'::jsonb, '[]'::jsonb, 0, 0, 'user_edited', ${erased})`;
  // G-10 (0073): the person is an editor on another member's project and added an upload and a
  // board there; their own project has a member and a plan asset. J-10 removes every one of these.
  const [spineProject] = await sql<{ id: string }[]>`
    INSERT INTO home_projects (owner_user_id, name) VALUES (${other}, 'Their spine flat') RETURNING id`;
  const [place] = await sql<{ id: string }[]>`
    INSERT INTO project_members (project_id, user_id, role, status, invited_by)
    VALUES (${spineProject!.id}, ${erased}, 'editor', 'active', ${other}) RETURNING id`;
  // QA-05 (0416): as that member they looked after a milestone of a job that closed since.
  await sql`UPDATE project_milestones SET owner_member_id = ${place!.id}
             WHERE id = ${closedMilestone!.id}`;
  await sql`UPDATE projects SET status = 'closed', closed_at = now(), cancelled_at = NULL
             WHERE id = ${closedJob!.id}`;
  await sql`INSERT INTO project_members (project_id, user_id, role, invited_by)
            VALUES (${homeProject!.id}, ${other}, 'viewer', ${erased})`;
  await sql`INSERT INTO project_assets (project_id, kind, file_id, source_kind, added_by)
            VALUES (${spineProject!.id}, 'file', ${cover}, 'upload', ${erased})`;
  await sql`INSERT INTO project_assets (project_id, kind, board_id, source_kind, added_by)
            VALUES (${spineProject!.id}, 'board', ${board!.id}, 'board', ${erased})`;
  await sql`INSERT INTO project_assets (project_id, kind, plan_id, source_kind, added_by)
            VALUES (${homeProject!.id}, 'plan_version', ${plan!.id}, 'plan', ${erased})`;
  // HZ-08 (0270): the person put a professional on the other member's shortlist, with a note.
  await sql`INSERT INTO project_shortlist (home_project_id, professional_id, added_by_user_id, note)
            VALUES (${spineProject!.id}, ${otherPro}, ${erased}, 'Call back on Monday')`;
  // 0335: they also wrote the note on an entry the other member added, whose own entry has a note too.
  const thirdPro = await professional(
    await user('+919800000035', 'Kiran Shah'),
    'kiran-shah-hz08',
    'Kiran Shah',
  );
  await sql`INSERT INTO project_shortlist
              (home_project_id, professional_id, added_by_user_id, note, note_author_user_id)
            VALUES (${spineProject!.id}, ${thirdPro}, ${other}, 'My brother knows them', ${erased}),
                   (${spineProject!.id}, ${myPro}, ${other}, 'Ask for two quotes', ${other})`;
  // HZ-06 (0331): the person's saved directory search goes; another member's stays.
  // INT-03 (0476): a request to staff when nobody fitted a look.
  await sql`INSERT INTO look_requests (user_id, city, note) VALUES (${erased}, 'gurugram', 'A calm bedroom')`;
  await sql`INSERT INTO saved_directory_searches (user_id, name, query)
            VALUES (${erased}, 'My area', '{"pincode":"560034"}'::jsonb),
                   (${other}, 'Theirs', '{}'::jsonb)`;
  // HZ-08 (0334): professionals the person saved outside a project.
  await sql`INSERT INTO saved_professionals (user_id, professional_id) VALUES (${erased}, ${otherPro}), (${other}, ${otherPro})`;
  // PT-09 (0399): the person follows another professional, someone follows them, and they asked about
  // another professional's photo; another member's own follow and question stay.
  await sql`INSERT INTO follows (follower_user_id, target_kind, target_id)
            VALUES (${erased}, 'professional', ${otherPro}), (${other}, 'professional', ${myPro}),
                   (${other}, 'professional', ${otherPro})`;
  const [otherPhoto] = await sql<{ id: string }[]>`
    WITH f AS (
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
      VALUES (${ravi!.user_id}, 'portfolio', ${`incoming/${randomUUID()}`}, 'image/jpeg', 10) RETURNING id)
    INSERT INTO portfolio_images (project_id, file_id) SELECT ${raviPortfolio!.id}, f.id FROM f RETURNING id`;
  await sql`INSERT INTO photo_questions (portfolio_image_id, asker_user_id, professional_id, body, expires_at)
            VALUES (${otherPhoto!.id}, ${erased}, ${otherPro}, 'Mine: which tile?', now() + interval '72 hours'),
                   (${otherPhoto!.id}, ${other}, ${otherPro}, 'Theirs: which tile?', now() + interval '72 hours')`;
  // G-13 (0077): the person's own canvas (no project) with an element, and an element they made in
  // another member's canvas (it passes to that canvas's owner).
  const [myCanvas] = await sql<{ id: string }[]>`
    INSERT INTO canvas_documents (owner_user_id, title) VALUES (${erased}, 'My canvas') RETURNING id`;
  await sql`INSERT INTO canvas_elements (document_id, type, z, x, y, w, h, created_by)
            VALUES (${myCanvas!.id}, 'shape', 1, 0, 0, 10, 10, ${erased})`;
  const [theirCanvas] = await sql<{ id: string }[]>`
    INSERT INTO canvas_documents (owner_user_id, title) VALUES (${other}, 'Their canvas') RETURNING id`;
  await sql`INSERT INTO canvas_elements (document_id, type, z, x, y, w, h, created_by)
            VALUES (${theirCanvas!.id}, 'sticky', 1, 0, 0, 10, 10, ${erased})`;
  // G-15 (0080): on the other member's canvas, a thread they started and resolved, a comment, a read
  // marker, a version they saved, a share link they made (as a former owner) and an export.
  const [canvasThread] = await sql<{ id: string }[]>`
    INSERT INTO canvas_threads (document_id, made_on_version, anchor_kind, x, y, created_by, resolved_at, resolved_by)
    VALUES (${theirCanvas!.id}, 1, 'point', 0, 0, ${erased}, now(), ${erased}) RETURNING id`;
  await sql`INSERT INTO canvas_comments (thread_id, author_user_id, body, mentions)
            VALUES (${canvasThread!.id}, ${erased}, 'Lighter grout here', ${`{${erased}}`}::uuid[])`;
  await sql`INSERT INTO canvas_comment_reads (document_id, user_id) VALUES (${theirCanvas!.id}, ${erased})`;
  await sql`INSERT INTO canvas_versions (document_id, number, snapshot, element_count, doc_version, made_by)
            VALUES (${theirCanvas!.id}, 1, '[]'::jsonb, 0, 1, ${erased})`;
  await sql`INSERT INTO canvas_shares (document_id, token_hash, role, created_by, expires_at)
            VALUES (${theirCanvas!.id}, ${'c'.repeat(64)}, 'viewer', ${erased}, now() + interval '1 day')`;
  // MB-07 (0361): the other member asked them to look at that moodboard.
  await sql`INSERT INTO canvas_shares (document_id, token_hash, role, created_by, expires_at, invitee_user_id)
            VALUES (${theirCanvas!.id}, ${'d'.repeat(64)}, 'commenter', ${other}, now() + interval '1 day', ${erased})`;
  await sql`INSERT INTO canvas_exports (document_id, requested_by, format, scope, doc_version)
            VALUES (${theirCanvas!.id}, ${erased}, 'png', '{"kind":"board"}'::jsonb, 1)`;
  // MB-08 (0251): a Tatva AI assist run the person made on the other member's moodboard.
  await sql`INSERT INTO canvas_assist_runs (document_id, member_id, brief)
            VALUES (${theirCanvas!.id}, ${erased}, '{"room":"living"}'::jsonb)`;
  // MB-03 (0360): a picture they asked to have cut out on the other member's moodboard.
  const [cutFrom] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
    VALUES (${other}, 'canvas_asset', 'files/cut-from/x.jpg', 'image/jpeg', 10) RETURNING id`;
  await sql`INSERT INTO canvas_cutout_jobs (document_id, element_id, member_id, source_file_id)
            VALUES (${theirCanvas!.id}, gen_random_uuid(), ${erased}, ${cutFrom!.id})`;
  // EC-012 stage 1 = DS-037 (0048): a plan room opened in the room designer; the link goes too.
  await sql`INSERT INTO plan_room_links (owner_user_id, plan_id, plan_room_id, design_project_id,
              linked_plan_version, linked_design_version, reviewed_plan_version, reviewed_design_version, base)
            VALUES (${erased}, ${plan!.id}, 'r1', ${project!.id}, 1, 1, 1, 1, '{}'::jsonb)`;
  // BF-131 / DS-058 (0056): a quote linked to the person's plan, accepted; both go with the plan.
  const [quote] = await sql<{ id: string }[]>`
    INSERT INTO plan_quotes (plan_id, plan_version, pro_document_version, conversation_id,
                             professional_id, professional_name_snapshot, title_snapshot,
                             body_snapshot, totals_snapshot, snapshot_hash, linked_by_user_id)
    VALUES (${plan!.id}, 1, 1, ${asHomeowner!.id}, ${otherPro}, 'Other Pro', 'Quote', '{}'::jsonb,
            '{}'::jsonb, ${'a'.repeat(64)}, ${erased})
    RETURNING id`;
  await sql`INSERT INTO plan_quote_acceptances (quote_id, action, by_user_id, wording_version, snapshot_hash)
            VALUES (${quote!.id}, 'accepted', ${erased}, 'qa-1', ${'a'.repeat(64)})`;
  // And another member's copy of a quotation the person sent as a professional: kept, renamed.
  const [quotePlan] = await sql<{ id: string }[]>`
    INSERT INTO home_plans (owner_user_id, title, current_version) VALUES (${other}, 'Their flat', 1)
    RETURNING id`;
  await sql`INSERT INTO plan_quotes (plan_id, plan_version, pro_document_version, conversation_id,
                                     professional_id, professional_name_snapshot, title_snapshot,
                                     body_snapshot, totals_snapshot, snapshot_hash, linked_by_user_id)
            VALUES (${quotePlan!.id}, 1, 1, ${asProfessional!.id}, ${myPro}, 'Erased Pro Name', 'Quote',
                    '{}'::jsonb, '{}'::jsonb, ${'b'.repeat(64)}, ${other})`;
  // Scenario 2 W1.09 (0099): a drawing issue of the person's own plan goes with the plan.
  await sql`INSERT INTO drawing_issues (plan_id, version, sequence, revision, purpose, paper, lint_summary,
                                        status_at_issue, issued_by, issued_by_name_snapshot)
            VALUES (${plan!.id}, 1, 1, 'A', 'information', 'A4', '{"errors":0,"warnings":0}'::jsonb,
                    'user_edited', ${erased}, 'Erased Person')`;
  // Scenario 2 W3.01 (0110): a specification line the person wrote on another member's plan.
  const [specFinish] = await sql<{ id: string }[]>`
    INSERT INTO catalogue_finishes (slug, label, family, tone, swatch_hex, surfaces)
    VALUES ('deletion-diff-paint', 'Fixture paint', 'paint', 'light', '#F4F1EA', '{wall}')
    RETURNING id`;
  const [specLine] = await sql<{ id: string }[]>`
    INSERT INTO spec_items (plan_id, subject_kind, subject_id, finish_id, created_by)
    VALUES (${quotePlan!.id}, 'wall_face', 'room1:w1:0', ${specFinish!.id}, ${erased})
    RETURNING id`;
  // Scenario 2 W3.02 (0111): a sample the person asked for and photographed on that plan.
  const [samplePhoto] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status)
    VALUES (${erased}, 'spec_sample', 'spec-samples/deletion-diff.jpg', 'image/jpeg', 1000, 'clean')
    RETURNING id`;
  await sql`INSERT INTO spec_samples (line_id, plan_id, requested_by, file_id, recorded_by, recorded_at,
                                      content_hash)
            VALUES (${specLine!.id}, ${quotePlan!.id}, ${erased}, ${samplePhoto!.id}, ${erased}, now(),
                    ${'b'.repeat(64)})`;
  // Scenario 2 W1.07 (0097): a lock the person added on another member's plan, and one they stopped.
  await sql`INSERT INTO plan_locks (plan_id, lock_id, lock, created_by, created_by_name_snapshot)
            VALUES (${quotePlan!.id}, 'lock-1',
                    '{"id":"lock-1","kind":"outer_walls","label":"Keep the outside walls","quote":"keep the walls","created_at":"2026-11-30T06:00:00.000Z"}'::jsonb,
                    ${erased}, 'Erased Person')`;
  await sql`INSERT INTO plan_locks (plan_id, lock_id, lock, created_by, removed_by, removed_at)
            VALUES (${quotePlan!.id}, 'lock-2',
                    '{"id":"lock-2","kind":"plot","label":"Keep the plot","quote":null,"created_at":"2026-11-30T06:00:00.000Z"}'::jsonb,
                    ${other}, ${erased}, now())`;
  // SI-003 (0069): the person last changed the plan capture on another member's plan; the capture
  // stays with its plan and no longer names them (W0.01, 29 Nov 2026).
  await sql`INSERT INTO spatial_captures (plan_id, state, updated_by_user_id)
            VALUES (${quotePlan!.id}, '{}'::jsonb, ${erased})`;
  // DS-063 (0043): the person's drawing sheet exports go, their PDF file marked deleted for J-15.
  const [sheets] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, derivation)
    VALUES (${erased}, 'plan_export', 'exports/plans/diff.pdf', 'application/pdf', 2000, 'plan_export')
    RETURNING id`;
  await sql`INSERT INTO plan_exports (plan_id, version, requested_by_user_id, status, stage, file_id)
            VALUES (${plan!.id}, 1, ${erased}, 'ready', 'ready', ${sheets!.id})`;
  // BF-140 (0053, 0054): the person on another member's plan as an editor who saved a version,
  // started and resolved a thread and commented; and a link and an invitation on their own plan.
  const [otherProject] = await sql<{ id: string }[]>`
    INSERT INTO home_projects (owner_user_id, name) VALUES (${other}, 'Their flat') RETURNING id`;
  const [otherPlan] = await sql<{ id: string }[]>`
    INSERT INTO home_plans (owner_user_id, project_id, title, current_version)
    VALUES (${other}, ${otherProject!.id}, 'Their flat', 2) RETURNING id`;
  await sql`INSERT INTO home_plan_versions (plan_id, version, scene, findings, errors, warnings, status, created_by)
            VALUES (${otherPlan!.id}, 1, '{}'::jsonb, '[]'::jsonb, 0, 0, 'user_edited', ${other}),
                   (${otherPlan!.id}, 2, '{}'::jsonb, '[]'::jsonb, 0, 0, 'user_edited', ${erased})`;
  await sql`INSERT INTO plan_members (plan_id, user_id, role, status, invited_by)
            VALUES (${otherPlan!.id}, ${erased}, 'editor', 'active', ${other})`;
  // AHS-P02.4 (0129): a geometry preview the person asked for on the other member's plan.
  await sql`INSERT INTO geometry_jobs (plan_id, plan_version, object_id, requested_by, spec_hash,
                                       executor_id, executor_version, compiler_version, limits)
            VALUES (${otherPlan!.id}, 2, 'table_1', ${erased}, ${hex64()}, 'manifold', 'v1',
                    'parts-compiler@1', '{}'::jsonb)`;
  await sql`INSERT INTO plan_members (plan_id, invited_phone_hash, invited_phone_last4, role, invited_by)
            VALUES (${plan!.id}, ${hex64()}, '1234', 'viewer', ${erased})`;
  await sql`INSERT INTO plan_shares (plan_id, kind, token_hash, created_by)
            VALUES (${plan!.id}, 'link', ${hex64()}, ${erased})`;
  const [thread] = await sql<{ id: string }[]>`
    INSERT INTO plan_threads (plan_id, made_on_version, anchor_kind, created_by, resolved_at, resolved_by)
    VALUES (${otherPlan!.id}, 2, 'plan', ${erased}, now(), ${erased}) RETURNING id`;
  await sql`INSERT INTO plan_comments (thread_id, author_user_id, body, mentions)
            VALUES (${thread!.id}, ${erased}, 'Pooja room in the north east', ARRAY[${other}]::uuid[]),
                   (${thread!.id}, ${other}, 'Agreed', ARRAY[${erased}]::uuid[])`;
  await sql`INSERT INTO plan_comment_reads (plan_id, user_id, last_read_at)
            VALUES (${otherPlan!.id}, ${erased}, now())`;
  // BF-141 (0057, 0058): the person as a reviewer and site visitor on another member's plan (a
  // review with a comment, a visit with a measured wall and a photo, an approval they withdrew), and
  // as an owner whose own plan has a review, a visit and an approval by someone else.
  const otherProUser = await user('+919800000034', 'Meera Rao');
  const reviewerPro = await professional(otherProUser, 'meera-rao-bf141', 'Meera Rao');
  const review = async (planId: string, owner: string, reviewer: string, pro: string) => {
    const [r] = await sql<{ id: string }[]>`
      INSERT INTO plan_reviews (plan_id, version, owner_user_id, reviewer_user_id, reviewer_professional_id,
                                status, scope, reviewer_name_snapshot, registration_body, registration_no_snapshot,
                                registration_checked_at, geometry_fingerprint, outcome, summary, submitted_at,
                                request_expires_at)
      VALUES (${planId}, 1, ${owner}, ${reviewer}, ${pro}, 'submitted', ARRAY['layout']::text[], 'Asha Rao',
              'coa', 'CA/2010/1', now(), 'g1-x', 'no_concerns', 'Looks fine', now(), now() + interval '14 days')
      RETURNING id`;
    return r!.id;
  };
  const asReviewer = await review(otherPlan!.id, other, erased, myPro);
  await sql`INSERT INTO plan_review_comments (review_id, author_user_id, finding_key, body)
            VALUES (${asReviewer}, ${erased}, 'PL-DOOR-01||o1', 'Widen this door')`;
  const [visitAsVisitor] = await sql<{ id: string }[]>`
    INSERT INTO site_visits (plan_id, version, owner_user_id, visitor_user_id, visitor_professional_id,
                             review_id, visitor_name_snapshot, expires_at)
    VALUES (${otherPlan!.id}, 1, ${other}, ${erased}, ${myPro}, ${asReviewer}, 'Asha Rao', now() + interval '30 days')
    RETURNING id`;
  const [measured] = await sql<{ id: string }[]>`
    INSERT INTO site_measurements (visit_id, element_id, drawn_mm, measured_mm)
    VALUES (${visitAsVisitor!.id}, 'w1', 4000, 4010) RETURNING id`;
  const [photo] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
    VALUES (${erased}, 'site_photo', ${`incoming/${randomUUID()}`}, 'image/jpeg', 10) RETURNING id`;
  await sql`INSERT INTO site_measurement_photos (measurement_id, file_id) VALUES (${measured!.id}, ${photo!.id})`;
  await sql`INSERT INTO execution_approvals (plan_id, version, owner_user_id, owner_name_snapshot, reviewer_user_id,
                                             reviewer_review_id, reviewer_name_snapshot, wording_version,
                                             withdrawn_at, withdrawn_by)
            VALUES (${otherPlan!.id}, 1, ${other}, 'Neha Jain', ${erased}, ${asReviewer}, 'Asha Rao', 'draft',
                    now(), ${erased})`;
  const onMine = await review(plan!.id, erased, otherProUser, reviewerPro);
  await sql`INSERT INTO site_visits (plan_id, version, owner_user_id, visitor_user_id, visitor_professional_id,
                                     review_id, visitor_name_snapshot, expires_at)
            VALUES (${plan!.id}, 1, ${erased}, ${otherProUser}, ${reviewerPro}, ${onMine}, 'Meera Rao',
                    now() + interval '30 days')`;
  await sql`INSERT INTO execution_approvals (plan_id, version, owner_user_id, owner_name_snapshot, reviewer_user_id,
                                             reviewer_review_id, reviewer_name_snapshot, wording_version)
            VALUES (${plan!.id}, 1, ${erased}, 'Asha Rao', ${otherProUser}, ${onMine}, 'Meera Rao', 'draft')`;
  // Design parity P2.10 (0144): site capture by the person on someone else's plan (a reading, a
  // photo and the room note) and on their own plan (which cascades with it).
  for (const p of [otherPlan!.id, plan!.id]) {
    await sql`INSERT INTO site_capture_measurements (plan_id, room_id, kind, value_mm, source, on_site_confirmed,
                                                     state, measured_by_user_id)
              VALUES (${p}, 'r1', 'length', 4200, 'tape', true, 'site_verified', ${erased})`;
    const [capPhoto] = await sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
      VALUES (${erased}, 'site_photo', ${`incoming/${randomUUID()}`}, 'image/jpeg', 10) RETURNING id`;
    await sql`INSERT INTO site_capture_photos (plan_id, room_id, file_id, added_by_user_id)
              VALUES (${p}, 'r1', ${capPhoto!.id}, ${erased})`;
    await sql`INSERT INTO site_capture_notes (plan_id, room_id, note, updated_by_user_id)
              VALUES (${p}, 'r1', 'Skirting is loose', ${erased})`;
  }
  const [aiRun] = await sql<{ id: string }[]>`
    INSERT INTO ai_runs (user_id, capability, prompt_version, input_hash, consent_version, data_left_india)
    VALUES (${erased}, 'design_brief', 'v1', ${hex64()}, 'v1', false) RETURNING id`;
  // EC-009 (0046): a redesign goes with its project (and its run) by cascade.
  await sql`INSERT INTO room_redesigns (run_id, user_id, project_id, base_version, source_file_id, request)
            VALUES (${aiRun!.id}, ${erased}, ${project!.id}, 0, ${sheets!.id}, '{}'::jsonb)`;
  // EC-011 (0047): a version goes with its project, and the project's pointer with it.
  const [version] = await sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${project!.id}, ${erased}, 1, 'original', ${sheets!.id}, ${sheets!.id}, false) RETURNING id`;
  await sql`UPDATE design_projects SET current_redesign_version_id = ${version!.id} WHERE id = ${project!.id}`;
  // EC-011a (0063): a redesign PNG export goes, its file marked deleted for J-15.
  const [png] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, derivation, source_file_id)
    VALUES (${erased}, 'redesign_export', 'exports/redesigns/diff.png', 'image/png', 2000, 'redesign_export',
            ${sheets!.id})
    RETURNING id`;
  await sql`INSERT INTO redesign_exports (version_id, project_id, requested_by_user_id, status, stage, file_id)
            VALUES (${version!.id}, ${project!.id}, ${erased}, 'ready', 'ready', ${png!.id})`;
  await sql`INSERT INTO ai_usage (user_id, capability, period_start) VALUES (${erased}, 'design_brief', current_date)`;
  // 0478: what a call cost stays, without whose it was.
  await sql`INSERT INTO ai_credit_calls (account, capability, model_id, user_id, project, held_paise)
            VALUES ('made-up', 'room_talk', 'm', ${erased}, 'their-room', 10)`;
  // G-24 (0082): their balance and their credit history go with the account.
  await sql`INSERT INTO credit_accounts (user_id, balance) VALUES (${erased}, 3)`;
  await sql`INSERT INTO credit_ledger (user_id, kind, amount, balance_after, idempotency_key)
            VALUES (${erased}, 'starter', 3, 3, 'starter')`;
  // EC-018 (0065): their redesign links and named approval go with the project; the checklist steps
  // they wrote or ticked go with their home project.
  await sql`INSERT INTO redesign_shares (project_id, version_id, kind, token_hash, expires_at, created_by)
            VALUES (${project!.id}, ${version!.id}, 'link', ${hex64()}, now() + interval '7 days', ${erased})`;
  // AI-12 FR-5 (0412): another person's design sent to them, with a note, goes too.
  await sql`
    WITH f AS (
      INSERT INTO files (owner_user_id, purpose, source_kind, storage_key, mime, size_bytes)
      VALUES (${other}, 'ai_output', 'ai_output', 'files/diff-sent.jpg', 'image/jpeg', 10)
      RETURNING id),
    p AS (
      INSERT INTO design_projects (owner_user_id, title, room_type)
      VALUES (${other}, 'Study', 'bedroom') RETURNING id),
    v AS (
      INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
      SELECT p.id, ${other}, 1, 'ai_redesign', f.id, f.id, true FROM p, f RETURNING id, project_id)
    INSERT INTO redesign_shares (project_id, version_id, kind, recipient_user_id, note, created_by)
    SELECT project_id, id, 'member', ${erased}, 'TEST note to Asha', ${other} FROM v`;
  await sql`UPDATE design_projects SET approved_redesign_version_id = ${version!.id}, approved_at = now(),
                                       approved_by_user_id = ${erased}
             WHERE id = ${project!.id}`;
  await sql`INSERT INTO home_project_steps (project_id, position, title, done_at, done_by, created_by)
            VALUES (${homeProject!.id}, 0, 'Soil test', now(), ${erased}, ${erased})`;
  // ARD 03A (0067): the AI Redesign workspace rows go with the person (spec, reference, edit, turn);
  // the edit names the version it started from.
  await sql`UPDATE design_projects SET kind = 'workspace', source_file_id = ${sheets!.id} WHERE id = ${project!.id}`;
  await sql`INSERT INTO workspace_specs (project_id, user_id, spec, compiler_version, prompt_version)
            VALUES (${project!.id}, ${erased}, '{}'::jsonb, 'c1', 'p1')`;
  await sql`INSERT INTO workspace_references (project_id, user_id, file_id, role)
            VALUES (${project!.id}, ${erased}, ${sheets!.id}, 'style')`;
  await sql`INSERT INTO workspace_edits (project_id, user_id, base_version_id, kind, scope, instruction)
            VALUES (${project!.id}, ${erased}, ${version!.id}, 'colour', 'whole', 'Warmer walls')`;
  await sql`INSERT INTO workspace_turns (project_id, user_id, role, text)
            VALUES (${project!.id}, ${erased}, 'member', 'Make it warmer')`;
  // AI3-06 (0104): a remembered line of the person's project.
  await sql`INSERT INTO design_project_memory (project_id, user_id, kind, text, approved_by_member)
            VALUES (${project!.id}, ${erased}, 'requirement', 'Keep the pooja corner', true)`;
  // AI3-09 (0106): a furniture spec in the person's project (their words).
  await sql`INSERT INTO furniture_specs (owner_id, project_id, category, title, brief)
            VALUES (${erased}, ${project!.id}, 'chair', 'Oak chair', 'Dining chair in oak')`;
  // AI3-10 (0107): a check record of a shelf the person typed.
  await sql`INSERT INTO validation_records (owner_id, project_id, run_id, subject_kind, subject_label, layer,
                                            method_id, method_version, code_version, inputs, input_sources,
                                            result, status)
            VALUES (${erased}, ${project!.id}, gen_random_uuid(), 'member_item', 'Shelf', 4, 'beam.ss.udl', '1',
                    'checks-1', '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, 'incomplete')`;
  // AI3-12 (0108): a revision reason the person tapped and a preference pair of their run.
  await sql`INSERT INTO design_revisions (object_kind, object_id, from_version, to_version, actor_id,
                                          actor_role, reason_code, consent_basis, consent_version)
            VALUES ('design', ${project!.id}, 1, 2, ${erased}, 'professional', 'clearance',
                    'item_tap', 'ai3-12.v1')`;
  const pairOutputs = await sql<{ id: string }[]>`
    INSERT INTO ai_run_outputs (run_id, variant_index)
    VALUES (${aiRun!.id}, 7), (${aiRun!.id}, 8) RETURNING id`;
  await sql`INSERT INTO ai_preference_pairs (owner_id, project_id, chosen_output_id, rejected_output_id,
                                             consent_version)
            VALUES (${erased}, ${project!.id}, ${pairOutputs[0]!.id}, ${pairOutputs[1]!.id},
                    'ai3-12.pairs.v1')`;
  await sql`INSERT INTO ai_run_events (run_id, step, started_at) VALUES (${aiRun!.id}, 'resolve_inputs', now())`;

  // EC-017 (0064): their supplier membership ends with the phone cleared, their enquiries go (the
  // messages cascade), a reply they wrote for the supplier keeps its text with no person named, and
  // a profile change they proposed no longer names them.
  const [sup] = await sql<{ id: string }[]>`
    INSERT INTO catalogue_suppliers (slug, name, profile_draft, profile_draft_at, profile_draft_by)
    VALUES ('diff-supplier', 'Diff Supplier', '{}'::jsonb, now(), ${erased}) RETURNING id`;
  await sql`INSERT INTO catalogue_supplier_members (supplier_id, phone, user_id, status, linked_at)
            VALUES (${sup!.id}, '+919800000041', ${erased}, 'active', now())`;
  // Scenario 2 W0.06 (0094): a 3D model they uploaded for the supplier stays with the supplier
  // and no longer names them.
  const [daFile] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
    VALUES ('7a7e11b0-0000-4000-8000-000000000001', 'design_asset', 'incoming/' || gen_random_uuid(),
            'model/gltf-binary', 100)
    RETURNING id`;
  // Published under a permission that has since been revoked: the erasure must still pass.
  const [daSrc] = await sql<{ id: string }[]>`
    INSERT INTO catalogue_sources (kind, name, supplier_id)
    VALUES ('supplier_sheet', 'Diff sheet', ${sup!.id}) RETURNING id`;
  const [daPerm] = await sql<{ id: string }[]>`
    INSERT INTO catalogue_source_permissions (source_id, granted_by_name, granted_on, evidence_ref,
                                              allow_display, allow_download, allow_transform,
                                              allow_commercial)
    VALUES (${daSrc!.id}, 'Diff owner', current_date - 2, 'Diff evidence', true, false, false, true)
    RETURNING id`;
  await sql`INSERT INTO design_assets (kind, status, title, file_id, permission_id, owner_kind,
                                       owner_id, validation, published_at, created_by_user)
            VALUES ('model', 'published', 'Diff model', ${daFile!.id}, ${daPerm!.id}, 'supplier',
                    ${sup!.id}, 'passed', now(), ${erased})`;
  await sql`UPDATE catalogue_source_permissions SET revoked_at = now(), revoked_reason = 'Diff revoked'
             WHERE id = ${daPerm!.id}`;
  const [enq] = await sql<{ id: string }[]>`
    INSERT INTO catalogue_supplier_enquiries (supplier_id, product_name_snapshot, user_id, consent_at, consent_version)
    VALUES (${sup!.id}, 'Diff bed', ${erased}, now(), 'ec017-1') RETURNING id`;
  await sql`INSERT INTO catalogue_supplier_enquiry_messages (enquiry_id, sender, sender_user_id, body, client_msg_id)
            VALUES (${enq!.id}, 'member', ${erased}, 'Asha asks about teak', ${randomUUID()})`;
  const [otherEnq] = await sql<{ id: string }[]>`
    INSERT INTO catalogue_supplier_enquiries (supplier_id, product_name_snapshot, user_id, consent_at, consent_version)
    VALUES (${sup!.id}, 'Diff bed', ${other}, now(), 'ec017-1') RETURNING id`;
  await sql`INSERT INTO catalogue_supplier_enquiry_messages (enquiry_id, sender, sender_user_id, body, client_msg_id)
            VALUES (${otherEnq!.id}, 'supplier', ${erased}, 'Yes, in teak', ${randomUUID()})`;

  // AI-09 (0370): a picture they sent to a maker (here on another person's question, so only their
  // own row must go) and their "tell me" choice.
  await sql`INSERT INTO supplier_enquiry_pictures (enquiry_id, output_id, file_id, shared_by,
                                                   consent_version, expires_at)
            VALUES (${otherEnq!.id}, ${pairOutputs[0]!.id}, ${daFile!.id}, ${erased}, 'ai09-picture-1',
                    now() + interval '7 days')`;
  await sql`INSERT INTO shop_preferences (user_id, notify_when_listed) VALUES (${erased}, true)`;

  // INT-02 (0395): on another member's project, a Tatva AI choice the person made, and a note they
  // wrote on a choice that member made, beside one with the member's own note.
  const [choiceFile] = await sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
    VALUES (${other}, 'cover', ${`incoming/${randomUUID()}`}, 'image/jpeg', 10) RETURNING id`;
  const [choiceAsset] = await sql<{ id: string }[]>`
    INSERT INTO project_assets (project_id, kind, file_id, source_kind, made_with_ai, added_by)
    VALUES (${spineProject!.id}, 'file', ${choiceFile!.id}, 'studio', true, ${other}) RETURNING id`;
  await sql`INSERT INTO project_ai_selections
              (home_project_id, asset_id, room_key, room_name, role, label_key, note, note_by, created_by)
            VALUES (${spineProject!.id}, ${choiceAsset!.id}, 't:living', 'Living room', 'selected', 'ai_concept', 'My pick', ${erased}, ${erased}),
                   (${spineProject!.id}, ${choiceAsset!.id}, 't:dining', 'Dining', 'selected', 'ai_concept', 'Asha likes this', ${erased}, ${other}),
                   (${spineProject!.id}, ${choiceAsset!.id}, NULL, 'Whole home', 'concept', 'ai_concept', 'Keep the lamp', ${other}, ${other})`;

  await sql`INSERT INTO leads (kind, name, phone, email, message, consent_notice_id, converted_user_id)
            VALUES ('homeowner_interest', 'Asha Rao', '+919800000031', 'asha@example.test',
                    'Kitchen in Sector 56', ${notice!.id}, ${erased})`;

  // W0.04: an approval the person made.
  await sql`INSERT INTO approvals (subject_kind, subject_id, subject_version, scope, decision, approver_user_id,
                                   approver_role, approver_name_snapshot, wording_version, content_hash)
            VALUES ('execution', ${randomUUID()}, 1, 'execution', 'approved', ${erased}, 'professional',
                    'Asha Rao', 'draft-counsel-2026-11-16', ${'d'.repeat(64)})`;

  // DQ-2 (0142): the person's quotation details and rate library as a professional, a share link they
  // made on their own job, a link the other side made on a job where they are the homeowner, and the
  // fee alternative they chose there.
  await sql`INSERT INTO pro_quote_profiles (professional_id, business_name, address, phone, email)
            VALUES (${myPro}, 'Asha Rao Works', '12 Lake Road', '+919800000031', 'asha@example.test')`;
  await sql`INSERT INTO pro_quote_counters (professional_id, financial_year, last_seq)
            VALUES (${myPro}, '2026-27', 4)`;
  for (const pro of [myPro, otherPro]) {
    const [type] = await sql<{ id: string }[]>`
      INSERT INTO pro_rate_project_types (professional_id, name) VALUES (${pro}, 'Flat') RETURNING id`;
    const [room] = await sql<{ id: string }[]>`
      INSERT INTO pro_rate_rooms (professional_id, project_type_id, name)
      VALUES (${pro}, ${type!.id}, 'Kitchen') RETURNING id`;
    await sql`INSERT INTO pro_rate_items (professional_id, room_id, name, pricing_method, unit, rate_paise)
              VALUES (${pro}, ${room!.id}, 'Base unit', 'unit', 'nos', 100000)`;
  }
  const [myJob] = await sql<{ id: string }[]>`
    SELECT id FROM projects WHERE professional_id = ${myPro} ORDER BY created_at LIMIT 1`;
  for (const [project, maker] of [
    [myJob!.id, erased],
    [hoProject!.id, ravi!.user_id],
  ] as const) {
    await sql`INSERT INTO project_estimates (project_id, version, change_reason, pricing_version,
                                             business_snapshot)
              VALUES (${project}, 9, 'Two fee options', 1, '{"phone":"+919800000999"}')`;
    const [option] = await sql<{ option_key: string }[]>`
      INSERT INTO project_estimate_fee_options (project_id, version, seq, title, method, basis, tax,
                                                fee_paise, total_paise)
      VALUES (${project}, 9, 1, 'Fixed fee', 'fixed', '{"method":"fixed"}', '{}', 5000000, 5000000)
      RETURNING option_key`;
    await sql`INSERT INTO lab_estimate_scopes (project_id, version, scope)
              VALUES (${project}, 9, '{"rows":[{"category":"ceiling","state":"by_others","note":"Asha knows whom"},{"category":"doors","state":"included","note":null}],"front_area":null}')`;
    await sql`UPDATE project_estimates SET status = 'sent', sent_at = now()
               WHERE project_id = ${project} AND version = 9`;
    const [share] = await sql<{ id: string }[]>`
      INSERT INTO project_estimate_shares (project_id, version, token_hash, created_by_user_id, expires_at)
      VALUES (${project}, 9, ${hex64()}, ${maker}, now() + interval '30 days') RETURNING id`;
    // Asked for by the other person, so only the professional's erasure can remove it.
    const [pdf] = await sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status, exif_stripped,
                         moderation_status)
      VALUES (${ravi!.user_id}, 'project_export', ${`exports/estimates/${project}.pdf`}, 'application/pdf',
              10, 'clean', true, 'approved') RETURNING id`;
    await sql`INSERT INTO project_estimate_exports (project_id, version, requested_by_user_id, status, file_id)
              VALUES (${project}, 9, ${ravi!.user_id}, 'ready', ${pdf!.id})`;
    await sql`INSERT INTO project_estimate_exports (project_id, version, requested_by_user_id, status,
                                                    error_code)
              VALUES (${project}, 9, ${erased}, 'failed', 'render')`;
    await sql`INSERT INTO project_estimate_fee_choices (project_id, version, option_key, by_user_id, via_share_id, kind)
              VALUES (${project}, 9, ${option!.option_key}, ${erased}, ${share!.id}, 'indicated')`;
  }

  await seedFirms(myPro);
  // Every other row that hangs off the person's professional record.
  await seedProfessional(myPro, asProfessional!.id, closedJob!.id);

  await sql`INSERT INTO data_requests (user_id, kind, status, requested_at, execute_after)
            VALUES (${erased}, 'deletion', 'pending', now() - interval '15 days', now() - interval '1 hour')`;
}

/** A firm they alone own that has an estimator, and one with nobody else but a viewer. */
async function seedFirms(pro: string) {
  const sql = temp.sql;
  const [reader] = await sql<{ id: string }[]>`
    INSERT INTO users (phone, status) VALUES ('+919800000777', 'active') RETURNING id`;
  for (const [name, helper, role] of [
    ['Carries On', other, 'estimator'],
    ['Nobody Left', reader!.id, 'viewer'],
  ] as const) {
    await sql.begin(async (tx) => {
      const [firm] = await tx<{ id: string }[]>`
        INSERT INTO firms (business_name, created_by_user_id, professional_id)
        VALUES (${name}, ${erased}, ${role === 'estimator' ? pro : null}) RETURNING id`;
      const firmId = firm!.id;
      await tx`INSERT INTO firm_members (firm_id, user_id, role, status, responded_at, invited_by_user_id)
               VALUES (${firmId}, ${erased}, 'owner', 'active', now(), NULL),
                      (${firmId}, ${helper}, ${role}, 'active', now(), ${erased})`;
      const [client] = await tx<{ id: string }[]>`
        INSERT INTO firm_clients (firm_id, name, contact_kind, contact_value)
        VALUES (${firmId}, ${`Client of ${name}`}, 'phone', '9000000000') RETURNING id`;
      const [job] = await tx<{ id: string }[]>`
        INSERT INTO projects (kind, firm_id, firm_client_id, title, created_by_user_id, status,
                              accepted_estimate_version, accepted_at)
        VALUES ('external', ${firmId}, ${client!.id}, ${name}, ${erased}, 'active', 1, now())
        RETURNING id`;
      await tx`INSERT INTO project_estimates (project_id, version, status, sent_at, decided_at,
                                              decided_by_user_id, total_paise)
               VALUES (${job!.id}, 1, 'accepted', now(), now(), ${erased}, 1000)`;
      await tx`INSERT INTO firm_job_approvals (project_id, version, firm_id, recorded_by_user_id,
                                               approved_on, proof_kind, total_paise)
               VALUES (${job!.id}, 1, ${firmId}, ${erased}, current_date, 'phone', 1000)`;
      const [pdf] = await tx<{ id: string }[]>`
        INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                           exif_stripped, moderation_status)
        VALUES (${erased}, 'project_export', ${`exports/firms/${firmId}.pdf`}, 'application/pdf', 10,
                'clean', true, 'approved') RETURNING id`;
      await tx`INSERT INTO project_estimate_exports (project_id, version, requested_by_user_id, status, file_id)
               VALUES (${job!.id}, 1, ${erased}, 'ready', ${pdf!.id})`;
      await tx`INSERT INTO project_estimate_shares (project_id, version, token_hash, created_by_user_id, expires_at)
               VALUES (${job!.id}, 1, ${hex64()}, ${erased}, now() + interval '30 days')`;
      const [plan] = await tx<{ id: string }[]>`
        INSERT INTO home_plans (firm_id, firm_job_id, title, current_version)
        VALUES (${firmId}, ${job!.id}, ${name}, 1) RETURNING id`;
      await tx`INSERT INTO home_plan_versions (plan_id, version, scene, findings, errors, warnings, status, created_by)
               VALUES (${plan!.id}, 1, '{}', '[]', 0, 0, 'user_edited', ${erased})`;
      await tx`INSERT INTO intelligence_projects (firm_id, id, title, body, created_by_user_id, updated_by_user_id)
               VALUES (${firmId}, ${job!.id}, ${name}, '{}', ${erased}, ${erased})`;
      await tx`INSERT INTO intelligence_versions (firm_id, project_id, n, body, total_paise, created_by_user_id)
               VALUES (${firmId}, ${job!.id}, 1, '{}', 1000, ${erased})`;
      await tx`INSERT INTO intelligence_rate_books (firm_id, book, updated_by_user_id)
               VALUES (${firmId}, '{}', ${erased})`;
      await tx`INSERT INTO intelligence_item_rates (firm_id, project_id, rate_key, rate_paise, created_by_user_id)
               VALUES (${firmId}, ${job!.id}, 'a|nos', 1000, ${erased})`;
      const [book] = await tx<{ id: string }[]>`
        INSERT INTO firm_rate_books (firm_id, version, name, starts_on, ends_on, file_name, file_sha256,
                                     left_out, created_by_user_id, withdrawn_at, withdrawn_by_user_id)
        VALUES (${firmId}, 1, 'Made up', '2026-01-01', '2026-12-31', 'rates.csv', ${hex64()}, 0,
                ${erased}, now(), ${erased}) RETURNING id`;
      await tx`INSERT INTO firm_rate_rows (book_id, firm_id, row_no, item_key, name, unit, stated_paise,
                                           gst_included, rate_paise, tax_treatment, tax_rate_percent)
               VALUES (${book!.id}, ${firmId}, 2, 'a|nos|', 'A', 'nos', 100, false, 100, 'taxable', 18)`;
      await tx`INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version, decided_by_user_id)
               VALUES (${firmId}, 'ai', true, 'draft-1', ${erased})`;
      await tx`INSERT INTO firm_exports (firm_id, requested_by_user_id) VALUES (${firmId}, ${erased})`;
      await tx`INSERT INTO firm_deletions (firm_id, requested_by_user_id, cancelled_by_user_id, status,
                                           execute_after, cancelled_at)
               VALUES (${firmId}, ${erased}, ${erased}, 'cancelled', now() + interval '1 day', now())`;
      await tx`INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version, decided_by_user_id)
               VALUES (${firmId}, 'measure', true, 'draft-1', ${erased})`;
      const [timing] = await tx<{ id: string }[]>`
        INSERT INTO firm_timings (id, firm_id, project_id, job_code, method, task, started_by_user_id)
        VALUES (gen_random_uuid(), ${firmId}, ${job!.id}, 'J01', 'A', 'brief', ${erased}) RETURNING id`;
      await tx`INSERT INTO firm_timing_events (id, timing_id, seq, kind, at, data, user_id)
               VALUES (gen_random_uuid(), ${timing!.id}, 1, 'start', now(),
                       '{"activity":"work","by":"firm"}', ${erased})`;
      await tx`INSERT INTO firm_quote_checks (project_id, version, total_paise, checked_by_user_id)
               VALUES (${job!.id}, 1, 1000, ${erased})`;
      await tx`INSERT INTO firm_actuals (id, project_id, version, label, amount_paise, source, source_ref,
                                         dated_on, recorded_by_user_id)
               VALUES (gen_random_uuid(), ${job!.id}, 1, 'Made up', 100, 'supplier_bill', 'Bill 1',
                       '2026-12-01', ${erased})`;
      await tx`INSERT INTO firm_proposals (project_id, version, firm_id, design_id, design_version,
                                           content, fingerprint, created_by_user_id)
               VALUES (${job!.id}, 1, ${firmId}, gen_random_uuid(), 1, '{}', ${'a'.repeat(64)}, ${erased})`;
    });
  }
}

async function seedProfessional(pro: string, conversationId: string, jobId: string) {
  const sql = temp.sql;
  const [staff] = await sql<{ id: string }[]>`
    INSERT INTO staff (email, name, role) VALUES ('diff@tatva.test', 'Diff Staff', 'ops')
    RETURNING id`;
  await sql`UPDATE professionals
               SET budget_bands = '{under_5l}', languages = '{hi,en}', travel_limit_km = 10,
                   remote_ok = true, years_experience = 12, team_size = 3
             WHERE id = ${pro}`;
  await sql`INSERT INTO professional_categories (professional_id, category_id)
            SELECT id, primary_category_id FROM professionals WHERE id = ${pro}`;
  await sql`
    WITH s AS (
      INSERT INTO services (category_id, slug, name)
      SELECT primary_category_id, 'diff-service', 'Diff service' FROM professionals WHERE id = ${pro}
      RETURNING id)
    INSERT INTO professional_services (professional_id, service_id) SELECT ${pro}, id FROM s`;
  await sql`INSERT INTO professional_localities (professional_id, locality_id)
            SELECT ${pro}, id FROM localities LIMIT 1`;
  await sql`INSERT INTO professional_styles (professional_id, style_id)
            SELECT ${pro}, id FROM styles LIMIT 2`;
  await sql`INSERT INTO professional_pincodes (professional_id, pincode)
            VALUES (${pro}, '122011'), (${pro}, '560034')`;
  await sql`INSERT INTO professional_qualifications (professional_id, kind, title)
            VALUES (${pro}, 'diploma', 'Paint technology')`;
  await sql`INSERT INTO professional_rates (professional_id, basis, amount_min_paise)
            VALUES (${pro}, 'per_sqft', 2000)`;
  await sql`INSERT INTO professional_notes (professional_id, staff_id, body)
            VALUES (${pro}, ${staff!.id}, 'Called once')`;
  await sql`INSERT INTO professional_claims (professional_id, kind, value)
            VALUES (${pro}, 'award', 'Best painter')`;
  const [vcase] = await sql<{ id: string }[]>`
    INSERT INTO verification_cases (professional_id, requirements_version, sla_due_at)
    VALUES (${pro}, 'v1', now() + interval '2 days') RETURNING id`;
  await sql`INSERT INTO professional_declarations (professional_id, case_id, version)
            VALUES (${pro}, ${vcase!.id}, '2026-12-draft-1')`;
  await sql`INSERT INTO verification_events (professional_id, case_id, kind)
            VALUES (${pro}, ${vcase!.id}, 'submitted')`;
  await sql`INSERT INTO content_sources (channel, name, professional_id)
            SELECT (enum_range(NULL::content_channel))[1], 'Diff source', ${pro}`;
  await sql`INSERT INTO portfolio_consents (project_id, professional_id, homeowner_user_id,
                                            wording_version, image_ids, content_sha256)
            VALUES (${jobId}, ${pro}, ${other}, 'draft', ARRAY[${randomUUID()}]::uuid[], ${'f'.repeat(64)})`;
  await sql`INSERT INTO professional_reviews (professional_id, project_id, author_user_id, rating, body)
            VALUES (${pro}, ${jobId}, ${other}, 4, 'On time and tidy, would call again.')`;
  await sql`INSERT INTO professional_review_stats (professional_id, review_count, rating_avg)
            VALUES (${pro}, 1, 4) ON CONFLICT (professional_id) DO NOTHING`;
  await sql`INSERT INTO lead_pipeline (conversation_id, professional_id, stage)
            VALUES (${conversationId}, ${pro}, 'site_visit')`;
  await sql`INSERT INTO lead_stage_events (conversation_id, professional_id, from_stage, to_stage)
            VALUES (${conversationId}, ${pro}, 'new', 'site_visit')`;
  await sql`INSERT INTO saved_professionals (user_id, professional_id) VALUES (${other}, ${pro})`;
}

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  await seedEverything();
  columns = await userColumns();
  before = await countsFor(erased, columns);
  proColumns = await professionalColumns();
  proBefore = await countsFor(erasedPro, proColumns);
});

afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('the deletion diff (D-TC-111)', () => {
  it('finds the user-linked columns and the seed reaches every one of them', () => {
    expect(columns.length).toBeGreaterThanOrEqual(34);
    const empty = columns.filter((c) => before[c] === 0);
    expect(empty).toEqual([]);
    // The keep list names only columns that exist.
    for (const col of Object.keys(KEEP)) expect(columns, col).toContain(col);
  });

  it('seeds every column that points at the professional record', () => {
    expect(proColumns.filter((c) => proBefore[c] === 0)).toEqual([]);
    for (const col of Object.keys(KEEP_PROFESSIONAL)) expect(proColumns, col).toContain(col);
  });

  it('leaves no row pointing at the erased member outside the keep list', async () => {
    expect(await runDeletion(worker)).toEqual({ erased: 1 });
    const after = await countsFor(erased, columns);
    const left = Object.entries(after)
      .filter(([col, n]) => n > 0 && !(col in KEEP))
      .map(([col, n]) => `${col}: ${n}`);
    expect(left).toEqual([]);
    // Other members' rows are untouched where they do not point at the person.
    expect((await countsFor(other, ['reports.reporter_user_id']))['reports.reporter_user_id']).toBe(
      1,
    );
  });

  it('keeps what a Tatva AI call cost, without whose it was (0478)', async () => {
    const rows = await temp.sql`SELECT user_id, project, held_paise FROM ai_credit_calls`;
    expect(rows).toEqual([{ user_id: null, project: null, held_paise: 10 }]);
  });

  it('takes their words off a board that stays, and leaves the others there (0404)', async () => {
    const rows = await temp.sql`
      SELECT author_user_id, body, deleted_at IS NOT NULL AS gone FROM board_comments ORDER BY body`;
    // Their own board went, with what was said on it.
    expect(rows).toEqual([
      { author_user_id: other, body: 'Me too', gone: false },
      { author_user_id: null, body: null, gone: true },
    ]);
  });

  it('leaves nothing on the professional record outside its keep list', async () => {
    const after = await countsFor(erasedPro, proColumns);
    const left = Object.entries(after)
      .filter(([col, n]) => n > 0 && !(col in KEEP_PROFESSIONAL))
      .map(([col, n]) => `${col}: ${n}`);
    expect(left).toEqual([]);
    const [row] = await temp.sql`
      SELECT budget_bands, languages, travel_limit_km, remote_ok, years_experience, team_size
        FROM professionals WHERE id = ${erasedPro}`;
    expect(row).toEqual({
      budget_bands: [],
      languages: [],
      travel_limit_km: null,
      remote_ok: false,
      years_experience: null,
      team_size: null,
    });
  });

  it('clears their Tatva AI choices and notes on another project, and only those (0395)', async () => {
    const rows = await temp.sql`
      SELECT room_name, note, note_by, created_by FROM project_ai_selections ORDER BY room_name`;
    expect(rows).toEqual([
      { room_name: 'Dining', note: null, note_by: null, created_by: other },
      { room_name: 'Whole home', note: 'Keep the lamp', note_by: other, created_by: other },
    ]);
  });

  it("clears a shortlist note they wrote on another person's entry, and only that (0335)", async () => {
    const rows = await temp.sql`
      SELECT note, note_author_user_id AS author FROM project_shortlist
       WHERE added_by_user_id = ${other} ORDER BY note NULLS FIRST`;
    expect(rows).toEqual([
      { note: null, author: null },
      { note: 'Ask for two quotes', author: other },
    ]);
  });

  it('keeps a firm going without them, and erases one nobody can carry on', async () => {
    const sql = temp.sql;
    expect(
      await sql`SELECT f.business_name, f.created_by_user_id, f.professional_id, m.user_id, m.role,
                       m.invited_by_user_id
                  FROM firms f JOIN firm_members m ON m.firm_id = f.id`,
    ).toEqual([
      {
        business_name: 'Carries On',
        created_by_user_id: null,
        professional_id: null,
        user_id: other,
        role: 'owner',
        invited_by_user_id: null,
      },
    ]);
    // Its client, job, plan, agreement, PDF and link all stay, with nobody of the erased named.
    expect(await sql`SELECT name FROM firm_clients`).toEqual([{ name: 'Client of Carries On' }]);
    expect(await sql`SELECT title, status FROM projects WHERE kind = 'external'`).toEqual([
      { title: 'Carries On', status: 'active' },
    ]);
    expect(await sql`SELECT title FROM home_plans WHERE firm_id IS NOT NULL`).toEqual([
      { title: 'Carries On' },
    ]);
    expect(await sql`SELECT recorded_by_user_id AS by FROM firm_job_approvals`).toEqual([
      { by: null },
    ]);
    expect(
      await sql`SELECT x.requested_by_user_id AS by, f.owner_user_id AS owner, f.deleted_at AS gone,
                       (SELECT s.created_by_user_id FROM project_estimate_shares s
                         WHERE s.project_id = x.project_id) AS linked
                  FROM project_estimate_exports x JOIN files f ON f.id = x.file_id
                  JOIN projects p ON p.id = x.project_id WHERE p.kind = 'external'`,
    ).toEqual([{ by: other, owner: other, gone: null, linked: other }]);
    expect(
      await sql`SELECT b.created_by_user_id AS made, b.withdrawn_by_user_id AS gone, r.rate_paise
                  FROM firm_rate_books b JOIN firm_rate_rows r ON r.book_id = b.id`,
    ).toEqual([{ made: null, gone: null, rate_paise: '100' }]);
    // The other firm's PDF waits for the sweep.
    const [swept] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM files
       WHERE storage_key LIKE 'exports/firms/%' AND deleted_at IS NOT NULL`;
    expect(swept!.n).toBe(1);
  });

  it('clears the notes on what a sent quote includes, and keeps what it includes', async () => {
    const rows = await temp.sql<{ mine: boolean; notes: (string | null)[]; states: string[] }[]>`
      SELECT pr.deleted_at IS NOT NULL AS mine,
             jsonb_path_query_array(s.scope, '$.rows[*].note') AS notes,
             jsonb_path_query_array(s.scope, '$.rows[*].state') AS states
        FROM lab_estimate_scopes s
        JOIN projects p ON p.id = s.project_id
        JOIN professionals pr ON pr.id = p.professional_id ORDER BY mine`;
    expect(rows).toEqual([
      { mine: false, notes: ['Asha knows whom', null], states: ['by_others', 'included'] },
      { mine: true, notes: [null, null], states: ['by_others', 'included'] },
    ]);
  });

  it("clears the business details printed on the erased professional's sent quotes (INT-04)", async () => {
    const rows = await temp.sql<{ mine: boolean; printed: boolean; status: string }[]>`
      SELECT pr.deleted_at IS NOT NULL AS mine, e.business_snapshot IS NOT NULL AS printed, e.status
        FROM project_estimates e
        JOIN projects p ON p.id = e.project_id
        JOIN professionals pr ON pr.id = p.professional_id
       WHERE e.version = 9 ORDER BY mine`;
    expect(rows).toEqual([
      { mine: false, printed: true, status: 'sent' },
      { mine: true, printed: false, status: 'sent' },
    ]);
    const pdfs = await temp.sql<{ gone: boolean; listed: boolean }[]>`
      SELECT f.deleted_at IS NOT NULL AS gone, x.id IS NOT NULL AS listed
        FROM files f LEFT JOIN project_estimate_exports x ON x.file_id = f.id
       WHERE f.storage_key LIKE 'exports/estimates/%' ORDER BY gone`;
    expect(pdfs).toEqual([
      { gone: false, listed: true },
      { gone: true, listed: false },
    ]);
  });

  it('removes the looks on both sides of their enquiries and their saved professionals (INT-03, HZ-08)', async () => {
    const looks = await temp.sql<{ homeowner_user_id: string }[]>`
      SELECT c.homeowner_user_id FROM conversation_looks l
        JOIN conversations c ON c.id = l.conversation_id
        JOIN professionals p ON p.id = c.professional_id
       WHERE p.user_id <> ${erased}`;
    const [all] = await temp.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM conversation_looks`;
    expect(looks.map((r) => r.homeowner_user_id)).toEqual([other]);
    expect(all!.n).toBe(1);
    const saved = await temp.sql<{ user_id: string }[]>`SELECT user_id FROM saved_professionals`;
    expect([...new Set(saved.map((r) => r.user_id))]).toEqual([other]);
  });

  it("removes follows and photo questions on both sides, and nobody else's (PT-09)", async () => {
    const follows = await temp.sql<{ follower_user_id: string; user_id: string }[]>`
      SELECT f.follower_user_id, p.user_id FROM follows f JOIN professionals p ON p.id = f.target_id`;
    expect(follows).toHaveLength(1);
    expect(follows[0]!.follower_user_id).toBe(other);
    expect(follows[0]!.user_id).not.toBe(erased);
    const questions = await temp.sql<{ body: string }[]>`SELECT body FROM photo_questions`;
    expect(questions.map((q) => q.body)).toEqual(['Theirs: which tile?']);
  });

  it('removes lead notes, stages and figures, both written by and about the person (HZ-10)', async () => {
    for (const table of [
      'lead_pipeline',
      'lead_stage_events',
      'lead_notes',
      'professional_metrics',
      'professional_badges',
      'professional_complete_since',
    ]) {
      const [n] = await temp.sql<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM ${temp.sql(table)}`;
      expect(n!.n, table).toBe(0);
    }
  });

  it('INT-05, INT-07: removes why they declined a quote and their "Not needed" marks', async () => {
    const sql = temp.sql;
    expect(
      await sql`SELECT 1 FROM project_estimates WHERE decline_reason IS NOT NULL`,
    ).toHaveLength(0);
    expect(
      await sql`SELECT 1 FROM project_estimates WHERE status = 'declined' AND version = 2`,
    ).toHaveLength(1);
    expect(await sql`SELECT 1 FROM home_project_stage_skips`).toHaveLength(0);
  });

  it('UX-05 AC-7: removes the stored city, pincode and budget band', async () => {
    const sql = temp.sql;
    expect(
      await sql`SELECT 1 FROM home_projects
                 WHERE owner_user_id = ${erased} AND request_brief IS NOT NULL`,
    ).toHaveLength(0);
    expect(await sql`SELECT 1 FROM homeowner_profiles WHERE user_id = ${erased}`).toHaveLength(0);
  });

  it('keeps the kept rows free of what the person wrote or who they are', async () => {
    const sql = temp.sql;
    // P2.6: the person's portfolio agreement ended with the account and the project is hidden.
    const consentsLeft = await sql`
      SELECT c.status, c.revoke_reason, pp.status::text AS project_status,
             (SELECT array_agg(e.action ORDER BY e.created_at) FROM portfolio_consent_events e
               WHERE e.consent_id = c.id) AS actions
        FROM portfolio_consents c JOIN portfolio_projects pp ON pp.id = c.portfolio_project_id
       WHERE c.homeowner_user_id = ${erased}`;
    expect(consentsLeft).toEqual([
      {
        status: 'revoked',
        revoke_reason: 'account_closed',
        project_status: 'hidden',
        actions: ['given', 'withdrawn'],
      },
    ]);
    // DQ-2 (0142): no quotation details, numbers or rates of theirs are left; the other
    // professional's library is untouched; no link opens either job; what was chosen stays.
    const [quoting] = await sql`
      SELECT (SELECT count(*)::int FROM pro_quote_profiles) AS profiles,
             (SELECT count(*)::int FROM pro_quote_counters) AS counters,
             (SELECT count(*)::int FROM pro_rate_project_types) AS types,
             (SELECT count(*)::int FROM pro_rate_items) AS items,
             (SELECT count(*)::int FROM project_estimate_shares s JOIN projects p ON p.id = s.project_id
               WHERE p.kind = 'marketplace') AS shares,
             (SELECT count(*)::int FROM project_estimate_fee_choices WHERE via_share_id IS NULL) AS choices`;
    expect(quoting).toEqual({
      profiles: 0,
      counters: 0,
      types: 1,
      items: 1,
      shares: 0,
      choices: 2,
    });
    // PT-10: the counter-notice and the appeal stay as facts; the words are gone.
    const rights = await sql`
      SELECT rr.counter_notice_at IS NOT NULL AS sent, rr.counter_notice_text AS text, a.reason
        FROM removal_requests rr JOIN moderation_appeals a ON a.removal_request_id = rr.id
       WHERE rr.counter_notice_by = ${erased}`;
    expect(rights).toEqual([{ sent: true, text: null, reason: null }]);
    const [u] =
      await sql`SELECT status, phone, google_sub, name, email FROM users WHERE id = ${erased}`;
    expect(u).toEqual({
      status: 'deleted',
      phone: null,
      google_sub: null,
      name: null,
      email: null,
    });
    // W4.05: no email row of the erased person is left to send (queued ones went with the notices).
    const emails = await sql`
      SELECT 1 FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
       WHERE n.user_id = ${erased} AND d.channel = 'email'`;
    expect(emails).toHaveLength(0);
    // W4.06: no SMS row of the erased person is left either.
    const texts = await sql`
      SELECT 1 FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
       WHERE n.user_id = ${erased} AND d.channel = 'sms'`;
    expect(texts).toHaveLength(0);
    const [p] =
      await sql`SELECT display_name, business_name, bio FROM professionals WHERE user_id = ${erased}`;
    expect(p).toEqual({ display_name: 'Former member', business_name: null, bio: null });
    const files = await sql<{ purpose: string; deleted: boolean }[]>`
      SELECT purpose::text, deleted_at IS NOT NULL AS deleted FROM files WHERE owner_user_id = ${erased}
       ORDER BY purpose`;
    expect(files).toEqual([
      { purpose: 'cover', deleted: true },
      { purpose: 'message', deleted: false },
      { purpose: 'plan_export', deleted: true },
      // W4.04 (AC-10): an evidence photo on a job goes with their files; the milestone stays.
      // W4.01 (AC-09): their snag photo too; the snag stays.
      { purpose: 'project_evidence', deleted: true },
      { purpose: 'project_evidence', deleted: true },
      // W4.03: their photo on a closed job too; the closed job stays.
      { purpose: 'project_evidence', deleted: true },
      // W4.02: the handover pack they asked for goes with their files; the job stays.
      { purpose: 'project_export', deleted: true },
      // The quote PDF of the firm nobody could carry on; the other firm's went to its new owner.
      { purpose: 'project_export', deleted: true },
      // EC-011a: a redesign PNG waiting for the sweep goes with the AI files.
      { purpose: 'redesign_export', deleted: true },
      // BF-141: a wall photo the person took on another member's site visit goes with their files;
      // the measured length stays in that owner's record.
      { purpose: 'site_photo', deleted: true },
      // Design parity P2.10 (0144): their site capture photo on another member's plan and on their own
      // plan go with their files; the capture rows on the other plan stay, unnamed.
      { purpose: 'site_photo', deleted: true },
      { purpose: 'site_photo', deleted: true },
      // W3.02: a sample photo goes with their files; the sample stays on the owner's plan, unnamed.
      { purpose: 'spec_sample', deleted: true },
    ]);
    expect(
      await sql`SELECT 1 FROM project_evidence WHERE uploaded_by_user_id = ${erased}`,
    ).toHaveLength(0);
    expect(
      await sql`SELECT 1 FROM project_milestone_date_changes WHERE changed_by_user_id = ${erased}`,
    ).toHaveLength(0);
    expect(
      await sql`SELECT 1 FROM project_milestones m JOIN projects p ON p.id = m.project_id
                 WHERE p.homeowner_user_id = ${erased}`,
    ).toHaveLength(1);
    // W4.02: the job in handover they ran as the professional is cancelled as account_closed.
    expect(await sql`SELECT status, cancel_code FROM projects WHERE title = 'Living room'`).toEqual(
      [{ status: 'cancelled', cancel_code: 'account_closed' }],
    );
    // W4.03: the closed job they ran as the professional is kept closed, its milestone and date move
    // stay with no mover named, and their photo row is gone.
    expect(await sql`SELECT status, cancel_code FROM projects WHERE title = 'Bathroom'`).toEqual([
      { status: 'closed', cancel_code: null },
    ]);
    expect(
      await sql`SELECT c.changed_by_user_id FROM project_milestone_date_changes c
                  JOIN project_milestones m ON m.id = c.milestone_id
                  JOIN projects p ON p.id = m.project_id WHERE p.title = 'Bathroom'`,
    ).toEqual([{ changed_by_user_id: null }]);
    // QA-05: and nobody looks after that milestone any more.
    expect(
      await sql`SELECT m.owner_member_id FROM project_milestones m
                  JOIN projects p ON p.id = m.project_id WHERE p.title = 'Bathroom'`,
    ).toEqual([{ owner_member_id: null }]);
    expect(
      await sql`SELECT 1 FROM project_evidence e JOIN projects p ON p.id = e.project_id
                 WHERE p.title = 'Bathroom'`,
    ).toHaveLength(0);
    // W4.02: the pack row they asked for is gone.
    expect(
      await sql`SELECT 1 FROM project_exports WHERE requested_by_user_id = ${erased}`,
    ).toHaveLength(0);
    // W4.01 (AC-09): both snag rows stay for the professional; the photo rows are gone.
    expect(
      await sql`SELECT 1 FROM project_issues i JOIN projects p ON p.id = i.project_id
                 WHERE p.homeowner_user_id = ${erased}`,
    ).toHaveLength(2);
    expect(
      await sql`SELECT 1 FROM project_evidence e JOIN project_issues i ON i.id = e.issue_id
                 JOIN projects p ON p.id = i.project_id WHERE p.homeowner_user_id = ${erased}`,
    ).toHaveLength(0);
    expect(
      await sql`SELECT 1 FROM spec_samples WHERE requested_by = ${erased} OR recorded_by = ${erased}`,
    ).toHaveLength(0);
    // BF-141: their review and visit on another member's plan stay, with no name and no link.
    expect(
      await sql`SELECT reviewer_user_id, reviewer_name_snapshot, registration_no_snapshot FROM plan_reviews
                 WHERE owner_user_id = ${other}`,
    ).toEqual([
      {
        reviewer_user_id: null,
        reviewer_name_snapshot: 'Former Tatva professional',
        registration_no_snapshot: null,
      },
    ]);
    expect(
      await sql`SELECT visitor_user_id, visitor_name_snapshot FROM site_visits WHERE owner_user_id = ${other}`,
    ).toEqual([{ visitor_user_id: null, visitor_name_snapshot: 'Former Tatva professional' }]);
    // P2.10: their capture on the other owner's plan stays with no person named; their own plan's
    // capture went with the plan.
    expect(
      await sql`SELECT m.measured_by_user_id, n.updated_by_user_id, n.note
                  FROM site_capture_measurements m
                  JOIN home_plans p ON p.id = m.plan_id
                  JOIN site_capture_notes n ON n.plan_id = m.plan_id AND n.room_id = m.room_id
                 WHERE p.owner_user_id = ${other}`,
    ).toEqual([{ measured_by_user_id: null, updated_by_user_id: null, note: 'Skirting is loose' }]);
    expect(
      await sql`SELECT ph.added_by_user_id, (f.deleted_at IS NOT NULL) AS file_deleted
                  FROM site_capture_photos ph JOIN files f ON f.id = ph.file_id
                  JOIN home_plans p ON p.id = ph.plan_id WHERE p.owner_user_id = ${other}`,
    ).toEqual([{ added_by_user_id: null, file_deleted: true }]);
    // W0.04: their approvals row stays with the former-member name (AC-10).
    expect(
      await sql`SELECT approver_name_snapshot AS name FROM approvals WHERE approver_user_id = ${erased}`,
    ).toEqual([{ name: 'Former Tatva member' }]);
    // Their own plan's review, visit and approval went with the plan.
    expect(await sql`SELECT 1 FROM plan_reviews WHERE owner_user_id = ${erased}`).toEqual([]);
    expect(await sql`SELECT 1 FROM execution_approvals WHERE owner_user_id = ${erased}`).toEqual(
      [],
    );
    // BF-140 / DS-060: their comment keeps its place in the thread with no text and no author.
    expect(
      await sql`SELECT body, author_user_id, deleted_at IS NOT NULL AS removed, mentions FROM plan_comments
                 ORDER BY created_at, body NULLS FIRST`,
    ).toEqual([
      { body: null, author_user_id: null, removed: true, mentions: [] },
      { body: 'Agreed', author_user_id: other, removed: false, mentions: [] },
    ]);
    expect(await sql`SELECT note FROM reports WHERE reporter_user_id = ${erased}`).toEqual([
      { note: null },
    ]);
    // A lead the person became: contact fields erased and the link to them gone (TC14.4 fix).
    const leads = await sql`SELECT name, phone, email, message, erased_at IS NOT NULL AS erased
                              FROM leads WHERE kind = 'homeowner_interest'`;
    expect(leads).toEqual([{ name: null, phone: null, email: null, message: null, erased: true }]);
    // Other members' notifications no longer name the person.
    expect(await sql`SELECT 1 FROM notifications WHERE actor_user_id = ${erased}`).toHaveLength(0);
    // BF-131 (D-DS-331): another member's copy of the person's quotation keeps no name.
    expect(
      await sql`SELECT professional_name_snapshot AS name FROM plan_quotes WHERE linked_by_user_id = ${other}`,
    ).toEqual([{ name: 'Former Tatva professional' }]);
  });
});

describe('G-05 collections are staff-owned (0071)', () => {
  it('no collections table holds a column that points at a member, so J-10 is not involved', async () => {
    const cols = await userColumns();
    const tables = [
      'taxonomy_nodes',
      'collection_spec_fields',
      'collections',
      'collection_items',
      'collection_item_nodes',
    ];
    expect(cols.filter((c) => tables.includes(c.split('.')[0]!))).toEqual([]);
  });
});
