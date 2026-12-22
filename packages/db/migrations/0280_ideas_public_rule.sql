-- 0280 (19 Dec 2026): the Ideas feed follows the same public-professional rule as every
-- other surface (packages/db/src/visibility.ts ownerPublicSql). Found on the RMX3782: with
-- features.mvx_pro_gate on, a hidden profile's photos stayed in Ideas and the maker link led to
-- "no longer available". Also adds listing_hidden_at (0200), which this view never read, so a
-- professional staff took out of the marketplace no longer shows in Ideas. Same columns, same
-- order: CREATE OR REPLACE keeps the dependent views. The completeness text is generated from
-- professionalCompleteSql; test/profile-gate-ideas.e2e.test.ts checks the feed follows it.

CREATE OR REPLACE VIEW ideas_eligible AS
SELECT pi.id                                AS idea_id,
       pi.file_id,
       pi.project_id,
       pp.professional_id,
       pr.user_id                           AS owner_user_id,
       pp.category_id,
       pp.locality_id,
       COALESCE(pi.room_type, pp.room_type) AS room_type,
       pi.caption,
       pi.sort_order,
       pi.pair_role,
       pi.pair_key,
       pp.published_at,
       (pi.id = pp.cover_image_id)          AS is_cover,
       pr.is_sample
  FROM portfolio_images pi
  JOIN portfolio_projects pp ON pp.id = pi.project_id
  JOIN professionals     pr ON pr.id = pp.professional_id
  JOIN users              u ON u.id  = pr.user_id
  JOIN files              f ON f.id  = pi.file_id
 WHERE -- the P8 public image and professional rule (imagePublicSql, professionalPublicSql)
       f.scan_status = 'clean'
   AND f.exif_stripped
   AND f.moderation_status = 'approved'
   AND f.deleted_at IS NULL
   AND pi.moderation_hidden_at IS NULL
   AND pp.status = 'published'
   AND pp.deleted_at IS NULL
   AND pp.moderation_hidden_at IS NULL
   AND pr.deleted_at IS NULL
   AND u.status = 'active'
   AND pr.verification_status = 'verified'
   AND (EXISTS (SELECT 1 FROM categories vis_c
                 WHERE vis_c.status = 'active' AND vis_c.id = pr.primary_category_id)
     OR EXISTS (SELECT 1 FROM professional_categories vis_pc
                  JOIN categories vis_c2 ON vis_c2.id = vis_pc.category_id
                 WHERE vis_pc.professional_id = pr.id AND vis_c2.status = 'active'))
   -- 0280: staff took the listing out of the marketplace (0200, ownerPublicSql)
   AND pr.listing_hidden_at IS NULL
   AND u.status NOT IN ('suspended', 'deletion_pending')
   -- 0280: HZ-02 FR-3, while features.mvx_pro_gate is on only complete profiles are public
   AND (CASE WHEN coalesce((SELECT (vis_g.value->>'enabled')::boolean
    FROM settings vis_g WHERE vis_g.key = 'features.mvx_pro_gate'), false)
             THEN (char_length(regexp_replace(coalesce(pr.headline, ''), '^\s+|\s+$', '', 'g')) BETWEEN 10 AND 80
    AND char_length(regexp_replace(coalesce(pr.bio, ''), '^\s+|\s+$', '', 'g')) BETWEEN 80 AND 400
    AND (EXISTS (SELECT 1 FROM professional_localities cmp_l WHERE cmp_l.professional_id = pr.id)
      OR EXISTS (SELECT 1 FROM professional_pincodes cmp_pc WHERE cmp_pc.professional_id = pr.id))
    AND cardinality(pr.budget_bands) > 0
    AND cardinality(pr.languages) > 0
    AND (pr.cover_file_id IS NOT NULL OR pr.logo_file_id IS NOT NULL)
    AND EXISTS (SELECT 1 FROM portfolio_projects cmp_pp
                 WHERE cmp_pp.professional_id = pr.id AND cmp_pp.status = 'published'
                   AND cmp_pp.deleted_at IS NULL
                   AND (SELECT count(*) FROM portfolio_images cmp_pi
                          JOIN files cmp_f ON cmp_f.id = cmp_pi.file_id
                         WHERE cmp_pi.project_id = cmp_pp.id
                           AND (cmp_f.scan_status = 'clean'
    AND cmp_f.exif_stripped
    AND cmp_f.moderation_status = 'approved'
    AND cmp_f.deleted_at IS NULL
    AND cmp_pi.moderation_hidden_at IS NULL)) >= 3))
             ELSE true END)
       -- Ideas only
   AND pp.published_at IS NOT NULL
   AND pp.show_in_ideas
   AND pp.ai_edited = false                              -- A2 default: AI-edited projects excluded (D-MB4-03)
   AND pi.ideas_excluded_at IS NULL
   AND (pi.pair_role IS NULL OR pi.pair_role = 'after')  -- never the "before" half
   AND (f.source_kind = 'user_upload'                    -- never an AI or licensed file (OD-01, AI rule 7);
        OR (pr.is_sample AND f.source_kind = 'tatva_owned'))  -- Tatva-owned only for labelled samples (D-FO-03)
;
