import { professionalPublicSql } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import { NOT_BLOCKED } from '../boards/board-access';
import { MEMBER_DOCUMENT } from '../canvas-documents/canvas-template-sql';

/**
 * A member the caller may block or report (D-P10-27, D-P10-28, SRS rules 3 and 15): someone they share a conversation or
 * a photo question (PT-09) with, either side, or a board (PT-05) both are on, or the owner of a public professional profile. `target` is a user id column.
 */
export function visibleTo(me: string, target: SQL): SQL {
  return sql`(EXISTS (SELECT 1 FROM photo_questions vq
                        JOIN professionals vqp ON vqp.id = vq.professional_id
                       WHERE (vq.asker_user_id = ${me} AND vqp.user_id = ${target})
                          OR (vq.asker_user_id = ${target} AND vqp.user_id = ${me}))
           OR EXISTS (SELECT 1 FROM (SELECT board_id FROM board_members
                                      WHERE user_id = ${me} AND status = 'active'
                                     UNION ALL
                                     SELECT id FROM boards WHERE owner_user_id = ${me}) vm
                        JOIN boards vb ON vb.id = vm.board_id AND vb.deleted_at IS NULL
                       WHERE vb.owner_user_id = ${target}
                          OR EXISTS (SELECT 1 FROM board_members vt
                                      WHERE vt.board_id = vb.id AND vt.user_id = ${target}
                                        AND vt.status = 'active'))
           OR EXISTS (SELECT 1 FROM conversations vc
                        JOIN professionals vp ON vp.id = vc.professional_id
                       WHERE (vc.homeowner_user_id = ${me} AND vp.user_id = ${target})
                          OR (vc.homeowner_user_id = ${target} AND vp.user_id = ${me}))
           OR EXISTS (SELECT 1 FROM professionals pr2 JOIN users u2 ON u2.id = pr2.user_id
                       WHERE pr2.user_id = ${target}
                         AND ${sql.raw(professionalPublicSql('pr2', 'u2'))}))`;
}

/**
 * The other person in one of the caller's conversations, as `user_id` (D-P10-55); no row when
 * the caller is not a participant, so it reads as not found.
 */
export function otherParticipant(me: string, conversationId: string): SQL {
  return sql`SELECT CASE WHEN c.homeowner_user_id = ${me} THEN pr.user_id ELSE c.homeowner_user_id END
                    AS user_id
               FROM conversations c JOIN professionals pr ON pr.id = c.professional_id
              WHERE c.id = ${conversationId}
                AND (c.homeowner_user_id = ${me} OR pr.user_id = ${me})`;
}

/**
 * The other person of a photo question the caller asked or received (PT-09), as `user_id`; no row
 * for anyone else, so it reads as not found.
 */
export function otherInQuestion(me: string, questionId: string): SQL {
  return sql`SELECT CASE WHEN q.asker_user_id = ${me} THEN pr.user_id ELSE q.asker_user_id END
                    AS user_id
               FROM photo_questions q JOIN professionals pr ON pr.id = q.professional_id
              WHERE q.id = ${questionId}
                AND (q.asker_user_id = ${me} OR pr.user_id = ${me})`;
}

/**
 * Who wrote a comment on a live board the caller is on (PT-05), as `user_id`; no row for a removed
 * comment or for anyone else, so it reads as not found.
 */
export function commentAuthor(me: string, commentId: string): SQL {
  return sql`SELECT c.author_user_id AS user_id
               FROM board_comments c JOIN boards b ON b.id = c.board_id AND b.deleted_at IS NULL
              WHERE c.id = ${commentId} AND c.deleted_at IS NULL AND c.author_user_id IS NOT NULL
                AND (b.owner_user_id = ${me} OR EXISTS (
                       SELECT 1 FROM board_members m
                        WHERE m.board_id = b.id AND m.user_id = ${me} AND m.status = 'active'
                          AND ${NOT_BLOCKED}))`;
}

/**
 * Who wrote a comment on a moodboard the caller can read (MB-07), as `user_id`: its owner, the people
 * of its home project, a professional asked to it, or anyone holding a live comment link (`tokenHash`).
 * No row for a removed comment, or for anyone else, so it reads as not found.
 */
export function canvasCommentAuthor(me: string, commentId: string, tokenHash: string | null): SQL {
  return sql`SELECT c.author_user_id AS user_id
               FROM canvas_comments c JOIN canvas_threads t ON t.id = c.thread_id
               JOIN canvas_documents d ON d.id = t.document_id AND d.deleted_at IS NULL
                AND ${MEMBER_DOCUMENT}
               LEFT JOIN home_projects hp ON hp.id = d.project_id AND hp.deleted_at IS NULL
              WHERE c.id = ${commentId} AND c.deleted_at IS NULL AND c.author_user_id IS NOT NULL
                AND ((d.project_id IS NULL AND d.owner_user_id = ${me})
                  OR hp.owner_user_id = ${me}
                  OR EXISTS (SELECT 1 FROM project_members m
                              WHERE m.project_id = hp.id AND m.user_id = ${me} AND m.status = 'active')
                  OR EXISTS (SELECT 1 FROM canvas_shares s
                              WHERE s.document_id = d.id AND s.revoked_at IS NULL AND s.expires_at > now()
                                AND (s.invitee_user_id = ${me}
                                  OR (s.invitee_user_id IS NULL AND s.role = 'commenter'
                                      AND s.token_hash = ${tokenHash}))
                                AND NOT EXISTS (SELECT 1 FROM blocks k
                                     WHERE (k.blocker_user_id = ${me} AND k.blocked_user_id = s.created_by)
                                        OR (k.blocked_user_id = ${me} AND k.blocker_user_id = s.created_by))))`;
}
