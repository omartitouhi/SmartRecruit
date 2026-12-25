-- BE-FAIR-03: requests of candidates for a person to look again at their score or at a refusal.
CREATE TABLE human_reviews (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    job_id uuid NOT NULL,
    company_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    reason character varying(1000),
    requested_at timestamp(6) with time zone NOT NULL,
    answered_at timestamp(6) with time zone,
    answered_by uuid,
    outcome character varying(20),
    message character varying(2000),
    CONSTRAINT human_reviews_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_human_reviews_company ON human_reviews (company_id);
CREATE INDEX ix_human_reviews_application ON human_reviews (application_id);
CREATE INDEX ix_human_reviews_candidate ON human_reviews (candidate_id);
-- One request waiting at a time.
CREATE UNIQUE INDEX uk_human_reviews_waiting ON human_reviews (application_id) WHERE answered_at IS NULL;
