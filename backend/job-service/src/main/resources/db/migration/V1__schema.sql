-- BE-OPS-08 : schéma du service à l'arrivée de Flyway. Ne plus modifier : tout changement va dans un nouveau fichier V2__…, V3__…

CREATE TABLE job_alert_skills (
    alert_id uuid NOT NULL,
    skill character varying(100)
);

CREATE TABLE job_alerts (
    id uuid NOT NULL,
    candidate_id uuid,
    contract_type character varying(30),
    created_at timestamp(6) with time zone,
    experience_level character varying(30),
    keyword character varying(100),
    location character varying(100),
    name character varying(100)
);

CREATE TABLE job_benefits (
    job_id uuid NOT NULL,
    benefit character varying(60),
    sort_order integer NOT NULL,
    CONSTRAINT job_benefits_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE job_covers (
    job_id uuid NOT NULL,
    content bytea NOT NULL,
    content_type character varying(20) NOT NULL
);

CREATE TABLE job_invitations (
    id uuid NOT NULL,
    candidate_id uuid,
    invited_at timestamp(6) with time zone,
    job_id uuid
);

CREATE TABLE job_recruitment_steps (
    job_id uuid NOT NULL,
    duration character varying(60),
    name character varying(80),
    stage character varying(20),
    sort_order integer NOT NULL,
    CONSTRAINT job_recruitment_steps_sort_order_check CHECK ((sort_order >= 0)),
    CONSTRAINT job_recruitment_steps_stage_check CHECK (((stage)::text = ANY ((ARRAY['IN_REVIEW'::character varying, 'INTERVIEW'::character varying, 'ACCEPTED'::character varying])::text[])))
);

CREATE TABLE job_reports (
    id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    closed_at timestamp(6) with time zone,
    comment character varying(1000),
    created_at timestamp(6) with time zone,
    job_id uuid NOT NULL,
    reason character varying(30) NOT NULL
);

CREATE TABLE job_required_languages (
    job_id uuid NOT NULL,
    language character varying(50),
    min_level character varying(10),
    sort_order integer NOT NULL,
    CONSTRAINT job_required_languages_min_level_check CHECK (((min_level)::text = ANY ((ARRAY['A1'::character varying, 'A2'::character varying, 'B1'::character varying, 'B2'::character varying, 'C1'::character varying, 'C2'::character varying, 'NATIVE'::character varying])::text[]))),
    CONSTRAINT job_required_languages_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE job_required_skills (
    job_id uuid NOT NULL,
    mandatory boolean,
    min_level integer,
    required_skills character varying(255),
    weight integer
);

CREATE TABLE job_tags (
    job_id uuid NOT NULL,
    tag character varying(30),
    sort_order integer NOT NULL,
    CONSTRAINT job_tags_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE job_templates (
    id uuid NOT NULL,
    company_id uuid,
    content character varying(200000),
    created_at timestamp(6) with time zone,
    created_by uuid,
    name character varying(150)
);

CREATE TABLE jobs (
    id uuid NOT NULL,
    anonymous boolean,
    application_deadline date,
    approval_refusal character varying(500),
    approval_requested_at timestamp(6) with time zone,
    approval_requested_by uuid,
    category character varying(30),
    company_id uuid,
    contact_recruiter_id uuid,
    contract_type character varying(255),
    cover_version bigint,
    description character varying(20000),
    duration_months integer,
    experience_level character varying(255),
    expiry_warned_for date,
    location character varying(255),
    min_education character varying(10),
    missions character varying(20000),
    moderated_at timestamp(6) with time zone,
    moderation_reason character varying(500),
    offer character varying(20000),
    positions integer,
    profile character varying(20000),
    publish_at timestamp(6) with time zone,
    published_at timestamp(6) with time zone,
    salary_max integer,
    salary_min integer,
    screening_questions jsonb,
    site_id uuid,
    start_date date,
    status character varying(255),
    title character varying(255),
    updated_at timestamp(6) with time zone,
    work_mode character varying(255),
    CONSTRAINT jobs_contract_type_check CHECK (((contract_type)::text = ANY ((ARRAY['CDI'::character varying, 'CDD'::character varying, 'STAGE'::character varying, 'ALTERNANCE'::character varying, 'FREELANCE'::character varying])::text[]))),
    CONSTRAINT jobs_experience_level_check CHECK (((experience_level)::text = ANY ((ARRAY['JUNIOR'::character varying, 'INTERMEDIATE'::character varying, 'SENIOR'::character varying, 'LEAD'::character varying])::text[]))),
    CONSTRAINT jobs_min_education_check CHECK (((min_education)::text = ANY ((ARRAY['BAC'::character varying, 'BAC_2'::character varying, 'BAC_3'::character varying, 'BAC_5'::character varying, 'BAC_8'::character varying])::text[]))),
    CONSTRAINT jobs_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'PUBLISHED'::character varying, 'CLOSED'::character varying, 'MODERATED'::character varying])::text[]))),
    CONSTRAINT jobs_work_mode_check CHECK (((work_mode)::text = ANY ((ARRAY['ON_SITE'::character varying, 'HYBRID'::character varying, 'REMOTE'::character varying])::text[])))
);

CREATE TABLE saved_jobs (
    id uuid NOT NULL,
    candidate_id uuid,
    job_id uuid,
    saved_at timestamp(6) with time zone
);

CREATE TABLE skill_badges (
    id uuid NOT NULL,
    awarded_at timestamp(6) with time zone,
    candidate_id uuid,
    level character varying(20),
    score integer NOT NULL,
    skill character varying(100),
    CONSTRAINT skill_badges_level_check CHECK (((level)::text = ANY ((ARRAY['INTERMEDIATE'::character varying, 'ADVANCED'::character varying, 'EXPERT'::character varying])::text[])))
);

CREATE TABLE technical_tests (
    job_id uuid NOT NULL,
    duration_minutes integer NOT NULL,
    pass_score integer NOT NULL,
    questions jsonb,
    skill character varying(100)
);

CREATE TABLE test_attempts (
    id uuid NOT NULL,
    candidate_id uuid,
    expires_at timestamp(6) with time zone,
    job_id uuid,
    score integer,
    started_at timestamp(6) with time zone,
    submitted_at timestamp(6) with time zone
);

ALTER TABLE ONLY job_alerts
    ADD CONSTRAINT job_alerts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY job_benefits
    ADD CONSTRAINT job_benefits_pkey PRIMARY KEY (job_id, sort_order);

ALTER TABLE ONLY job_covers
    ADD CONSTRAINT job_covers_pkey PRIMARY KEY (job_id);

ALTER TABLE ONLY job_invitations
    ADD CONSTRAINT job_invitations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY job_recruitment_steps
    ADD CONSTRAINT job_recruitment_steps_pkey PRIMARY KEY (job_id, sort_order);

ALTER TABLE ONLY job_reports
    ADD CONSTRAINT job_reports_pkey PRIMARY KEY (id);

ALTER TABLE ONLY job_required_languages
    ADD CONSTRAINT job_required_languages_pkey PRIMARY KEY (job_id, sort_order);

ALTER TABLE ONLY job_tags
    ADD CONSTRAINT job_tags_pkey PRIMARY KEY (job_id, sort_order);

ALTER TABLE ONLY job_templates
    ADD CONSTRAINT job_templates_pkey PRIMARY KEY (id);

ALTER TABLE ONLY jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY saved_jobs
    ADD CONSTRAINT saved_jobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY skill_badges
    ADD CONSTRAINT skill_badges_pkey PRIMARY KEY (id);

ALTER TABLE ONLY technical_tests
    ADD CONSTRAINT technical_tests_pkey PRIMARY KEY (job_id);

ALTER TABLE ONLY test_attempts
    ADD CONSTRAINT test_attempts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY job_invitations
    ADD CONSTRAINT uk_job_invitation UNIQUE (job_id, candidate_id);

ALTER TABLE ONLY job_reports
    ADD CONSTRAINT uk_job_report_job_candidate UNIQUE (job_id, candidate_id);

ALTER TABLE ONLY saved_jobs
    ADD CONSTRAINT uk_saved_job_candidate_job UNIQUE (candidate_id, job_id);

ALTER TABLE ONLY skill_badges
    ADD CONSTRAINT uk_skill_badge_candidate_skill UNIQUE (candidate_id, skill);

ALTER TABLE ONLY test_attempts
    ADD CONSTRAINT uk_test_attempt UNIQUE (job_id, candidate_id);

CREATE INDEX idx_job_alert_candidate ON job_alerts USING btree (candidate_id);

CREATE INDEX idx_job_invitations_candidate ON job_invitations USING btree (candidate_id);

CREATE INDEX idx_job_template_company ON job_templates USING btree (company_id);

CREATE INDEX idx_saved_job_candidate ON saved_jobs USING btree (candidate_id);

CREATE INDEX idx_skill_badge_candidate ON skill_badges USING btree (candidate_id);

ALTER TABLE ONLY job_required_languages
    ADD CONSTRAINT fk223h0kjlgwabgrc7ngahg1gt0 FOREIGN KEY (job_id) REFERENCES jobs(id);

ALTER TABLE ONLY job_required_skills
    ADD CONSTRAINT fkdhntylyihw6svi8i512l3egoa FOREIGN KEY (job_id) REFERENCES jobs(id);

ALTER TABLE ONLY job_benefits
    ADD CONSTRAINT fkdqntmlq6o4himh9uva0u3fcl9 FOREIGN KEY (job_id) REFERENCES jobs(id);

ALTER TABLE ONLY job_alert_skills
    ADD CONSTRAINT fkflfd6ve9sv61h5xuxeliuhabq FOREIGN KEY (alert_id) REFERENCES job_alerts(id);

ALTER TABLE ONLY job_recruitment_steps
    ADD CONSTRAINT fklxmi7wy1mookowyyswq0ra8nn FOREIGN KEY (job_id) REFERENCES jobs(id);

ALTER TABLE ONLY job_tags
    ADD CONSTRAINT fky5ln7dquha6f0a63bnux2qlk FOREIGN KEY (job_id) REFERENCES jobs(id);
