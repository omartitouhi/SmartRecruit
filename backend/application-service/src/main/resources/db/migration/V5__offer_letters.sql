-- BE-OFFER-01 to 04: offer letters, their signature, and the checklist of the first day.
CREATE TABLE offer_templates (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    content character varying(20000) NOT NULL,
    updated_at timestamp(6) with time zone,
    CONSTRAINT offer_templates_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_offer_templates_company ON offer_templates (company_id);

CREATE TABLE offer_letters (
    id uuid NOT NULL,
    lock_version bigint NOT NULL,
    application_id uuid NOT NULL,
    job_id uuid NOT NULL,
    company_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    status character varying(20) NOT NULL,
    revision integer NOT NULL,
    terms jsonb NOT NULL,
    content character varying(20000) NOT NULL,
    sent jsonb,
    history jsonb NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    signed_at timestamp(6) with time zone,
    signer_name character varying(150),
    document_hash character varying(64),
    CONSTRAINT offer_letters_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_offer_letters_company ON offer_letters (company_id);
CREATE INDEX ix_offer_letters_candidate ON offer_letters (candidate_id);
-- One offer under way at a time.
CREATE UNIQUE INDEX uk_offer_letters_open ON offer_letters (application_id) WHERE status NOT IN ('DECLINED', 'WITHDRAWN');

CREATE TABLE onboarding_templates (
    company_id uuid NOT NULL,
    items jsonb NOT NULL,
    updated_at timestamp(6) with time zone,
    CONSTRAINT onboarding_templates_pkey PRIMARY KEY (company_id)
);

-- Same id as the signed offer letter.
CREATE TABLE onboardings (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    job_id uuid NOT NULL,
    company_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    responsible_id uuid NOT NULL,
    job_title character varying(200) NOT NULL,
    start_date date NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT onboardings_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_onboardings_company ON onboardings (company_id);
CREATE INDEX ix_onboardings_candidate ON onboardings (candidate_id);

CREATE TABLE onboarding_items (
    id uuid NOT NULL,
    lock_version bigint NOT NULL,
    onboarding_id uuid NOT NULL,
    kind character varying(10) NOT NULL,
    title character varying(150) NOT NULL,
    description character varying(1000),
    assignee_id uuid,
    due_on date NOT NULL,
    status character varying(10) NOT NULL,
    comment character varying(500),
    file_name character varying(200),
    file_size integer,
    completed_at timestamp(6) with time zone,
    completed_by uuid,
    CONSTRAINT onboarding_items_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_onboarding_items_onboarding ON onboarding_items (onboarding_id);

-- Signed letters and documents of the new hires, encrypted; owner_id is the letter or the item they belong to.
CREATE TABLE hiring_documents (
    owner_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    content_type character varying(20) NOT NULL,
    content bytea NOT NULL,
    stored_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT hiring_documents_pkey PRIMARY KEY (owner_id)
);
CREATE INDEX ix_hiring_documents_candidate ON hiring_documents (candidate_id);
