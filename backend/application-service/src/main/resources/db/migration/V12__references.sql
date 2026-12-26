-- BE-REF-01 to 03: references asked by a company, people named by the candidate and their answers.
CREATE TABLE reference_requests (
    application_id uuid PRIMARY KEY,
    candidate_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    company_name character varying(255) NOT NULL,
    wanted integer NOT NULL,
    requested_at timestamp(6) with time zone NOT NULL
);
CREATE INDEX ix_reference_requests_candidate ON reference_requests (candidate_id);

CREATE TABLE application_references (
    id uuid PRIMARY KEY,
    application_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    name character varying(120) NOT NULL,
    email character varying(254) NOT NULL,
    relation character varying(20) NOT NULL,
    worked_at character varying(150) NOT NULL,
    token_hash character varying(64) NOT NULL,
    sent_at timestamp(6) with time zone NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    answered_at timestamp(6) with time zone,
    refused_at timestamp(6) with time zone,
    answer jsonb,
    CONSTRAINT uk_reference_email UNIQUE (application_id, email),
    CONSTRAINT uk_reference_token UNIQUE (token_hash)
);
CREATE INDEX ix_references_candidate ON application_references (candidate_id);
