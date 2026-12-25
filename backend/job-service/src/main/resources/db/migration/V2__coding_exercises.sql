-- BE-CODE-02 : exercices de code dans les tests techniques, et code rendu par les candidats.
ALTER TABLE technical_tests ADD COLUMN exercises jsonb;

ALTER TABLE test_attempts ADD COLUMN right_answers integer;
ALTER TABLE test_attempts ADD COLUMN grading boolean NOT NULL DEFAULT false;
ALTER TABLE test_attempts ADD COLUMN submissions jsonb;

CREATE INDEX idx_test_attempts_grading ON test_attempts USING btree (submitted_at) WHERE grading;
