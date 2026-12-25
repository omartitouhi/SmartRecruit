-- BE-APP-11: applications made with the short form, sent once the email of the new account is verified.
CREATE TABLE pending_applications (
    id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    job_id uuid NOT NULL,
    cover_letter character varying(5000),
    answers jsonb NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT pending_applications_pkey PRIMARY KEY (id),
    CONSTRAINT uk_pending_applications_candidate_job UNIQUE (candidate_id, job_id)
);
