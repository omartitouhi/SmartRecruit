-- BE-TRACK-01: applications a candidate made on other sites, with their notes and dates. Read by the candidate only.
CREATE TABLE tracked_applications (
    id uuid NOT NULL,
    lock_version bigint NOT NULL,
    candidate_id uuid NOT NULL,
    title character varying(200) NOT NULL,
    company character varying(200),
    location character varying(200),
    contract_type character varying(20),
    work_mode character varying(20),
    salary character varying(120),
    source character varying(80),
    url character varying(2000),
    description text,
    skills jsonb NOT NULL,
    deadline date,
    status character varying(20) NOT NULL,
    applied_on date,
    status_history jsonb NOT NULL,
    notes jsonb NOT NULL,
    events jsonb NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT tracked_applications_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_tracked_applications_candidate ON tracked_applications (candidate_id);
