-- BE-AIINT-01 to 05: first interview led by the AI, attached to an offer, its recordings and what the company set.
CREATE TABLE ai_interview_setups (
    job_id uuid NOT NULL,
    company_id uuid NOT NULL,
    enabled boolean NOT NULL,
    auto_invite boolean NOT NULL,
    questions jsonb NOT NULL,
    follow_ups integer NOT NULL,
    days_to_answer integer NOT NULL,
    retention_days integer NOT NULL,
    updated_by uuid,
    updated_at timestamp(6) with time zone,
    CONSTRAINT ai_interview_setups_pkey PRIMARY KEY (job_id)
);

CREATE TABLE ai_interviews (
    application_id uuid NOT NULL,
    lock_version bigint NOT NULL,
    job_id uuid NOT NULL,
    company_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    job_title character varying(200),
    status character varying(20) NOT NULL,
    mode character varying(20),
    questions jsonb NOT NULL,
    follow_ups integer NOT NULL,
    days_to_answer integer NOT NULL,
    retention_days integer NOT NULL,
    invited_at timestamp(6) with time zone NOT NULL,
    invited_by uuid,
    expires_at timestamp(6) with time zone NOT NULL,
    consent_at timestamp(6) with time zone,
    voice_consent boolean NOT NULL,
    without_ai_only boolean NOT NULL,
    exchanges jsonb NOT NULL,
    pending_follow_up character varying(600),
    completed_at timestamp(6) with time zone,
    delete_after timestamp(6) with time zone NOT NULL,
    notes jsonb,
    review jsonb,
    CONSTRAINT ai_interviews_pkey PRIMARY KEY (application_id)
);
CREATE INDEX ix_ai_interviews_job ON ai_interviews (job_id);
CREATE INDEX ix_ai_interviews_candidate ON ai_interviews (candidate_id);
CREATE INDEX ix_ai_interviews_delete_after ON ai_interviews (delete_after);

-- Voice of the candidate, encrypted; in its own table, never read by the lists.
CREATE TABLE ai_interview_recordings (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    content_type character varying(20) NOT NULL,
    content bytea NOT NULL,
    stored_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT ai_interview_recordings_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_ai_interview_recordings_application ON ai_interview_recordings (application_id);
