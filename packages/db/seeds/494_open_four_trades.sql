-- Seed 494 (HZ-01 FR-1, AC-1): opens the four trades seed 227 added as drafts, now that professional
-- registration is on in every environment. Only a trade staff have never published is opened, so a
-- reseed never undoes their decision to put one back to draft. The public trade list still shows a
-- trade only once a professional is listed in it (D-P8-07).
UPDATE categories
   SET status = 'active', published_at = now()
 WHERE slug IN ('full-home-interiors', 'waterproofing', 'landscape', 'vastu-consultants')
   AND status = 'draft' AND published_at IS NULL;
