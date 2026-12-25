-- Hiring pipeline (BE-PIPE-01 to 04): stages per company or offer, several interview rounds.
CREATE TABLE pipelines (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    job_id uuid,
    rules jsonb NOT NULL,
    stages jsonb NOT NULL,
    updated_at timestamp(6) with time zone,
    updated_by uuid,
    CONSTRAINT pipelines_pkey PRIMARY KEY (id)
);
CREATE INDEX idx_pipelines_company ON pipelines (company_id);

ALTER TABLE applications ADD COLUMN stage_id uuid;
ALTER TABLE applications ADD COLUMN interview_round integer;
ALTER TABLE applications ADD COLUMN past_interviews jsonb;

ALTER TABLE application_status_history ADD COLUMN stage_name character varying(60);

-- One evaluation per recruiter and per round; those already written belong to the first round.
ALTER TABLE interview_evaluations ADD COLUMN round integer NOT NULL DEFAULT 1;
ALTER TABLE interview_evaluations DROP CONSTRAINT uk_interview_evaluations_author;
ALTER TABLE interview_evaluations ADD CONSTRAINT uk_interview_evaluations_author UNIQUE (application_id, author_id, round);
