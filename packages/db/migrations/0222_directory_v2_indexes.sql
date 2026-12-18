-- 0222 (HZ-06, TATVA-MVP-EXPERIENCE, 19 Dec 2026): indexes for the directory v2 hard filters.
-- Additive only; nothing reads differently. Budget bands and languages are short text arrays
-- filtered with = ANY and &&; styles are matched by style id. professional_pincodes (pincode)
-- already has its index (0213).
CREATE INDEX IF NOT EXISTS professionals_budget_bands_gin ON professionals USING gin (budget_bands);
CREATE INDEX IF NOT EXISTS professionals_languages_gin ON professionals USING gin (languages);
CREATE INDEX IF NOT EXISTS professional_styles_style_idx ON professional_styles (style_id);
