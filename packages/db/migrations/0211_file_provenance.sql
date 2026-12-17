-- 0211 file provenance (SMC-07 part C, OD-15). What an uploaded picture's own file said about how it
-- was made, read once by J-12 before the picture is re-encoded (which drops every metadata block).
-- Facts only: the IPTC digital source type, whether a C2PA manifest was present (never verified) and
-- whether a Tatva AI run id in it matches a run of ours. It feeds the label "Made with AI by another
-- tool". Additive only.
--
-- * No row means the file was never read (every file from before this migration). It never means "not
--   made with AI". Nothing is back-filled: the original blocks no longer exist.
-- * `read_error`: the blocks could not be read; the upload went on regardless.
-- * No personal data: no creator, place or tool name is kept. The row goes with its file.
--
-- Rollback (forward-only migrator): a later migration DROPs file_provenance.

CREATE TABLE file_provenance (
  file_id               uuid        PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  digital_source_type   text,
  c2pa_manifest_present boolean,
  tatva_run_id          uuid,
  tatva_run_matched     boolean     NOT NULL DEFAULT false,
  read_error            boolean     NOT NULL DEFAULT false,
  read_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT file_provenance_type_ck  CHECK (digital_source_type IN ('trained_algorithmic',
                                              'composite_trained_algorithmic', 'other')),
  CONSTRAINT file_provenance_match_ck CHECK (NOT tatva_run_matched OR tatva_run_id IS NOT NULL)
);
CREATE INDEX file_provenance_declared_idx ON file_provenance (digital_source_type)
  WHERE digital_source_type IS NOT NULL;

-- Only J-12 (the worker) writes; the API and staff read.
GRANT SELECT ON file_provenance TO tatva_app, tatva_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON file_provenance TO tatva_worker;
