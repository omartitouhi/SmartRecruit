-- BE-OPS-08 : schéma du service à l'arrivée de Flyway. Ne plus modifier : tout changement va dans un nouveau fichier V2__…, V3__…

CREATE TABLE api_keys (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    key_hash character varying(64) NOT NULL,
    last_used_at timestamp(6) with time zone,
    name character varying(100) NOT NULL,
    prefix character varying(12) NOT NULL,
    revoked_at timestamp(6) with time zone
);

CREATE TABLE candidate_certifications (
    candidate_id uuid NOT NULL,
    credential_url character varying(500),
    expires_at date,
    issued_at date,
    issuer character varying(150),
    name character varying(150),
    "position" integer NOT NULL,
    CONSTRAINT candidate_certifications_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_contract_types (
    candidate_id uuid NOT NULL,
    contract_type character varying(255),
    "position" integer NOT NULL,
    CONSTRAINT candidate_contract_types_contract_type_check CHECK (((contract_type)::text = ANY ((ARRAY['CDI'::character varying, 'CDD'::character varying, 'STAGE'::character varying, 'ALTERNANCE'::character varying, 'FREELANCE'::character varying])::text[]))),
    CONSTRAINT candidate_contract_types_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_education (
    candidate_id uuid NOT NULL,
    degree character varying(255),
    institution character varying(255),
    year integer,
    "position" integer NOT NULL,
    CONSTRAINT candidate_education_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_experiences (
    candidate_id uuid NOT NULL,
    company character varying(255),
    description character varying(2000),
    end_date bytea,
    start_date bytea,
    title character varying(255),
    "position" integer NOT NULL,
    CONSTRAINT candidate_experiences_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_interests (
    candidate_id uuid NOT NULL,
    interest character varying(50),
    "position" integer NOT NULL,
    CONSTRAINT candidate_interests_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_languages (
    candidate_id uuid NOT NULL,
    languages character varying(255),
    level character varying(10),
    "position" integer NOT NULL,
    CONSTRAINT candidate_languages_level_check CHECK (((level)::text = ANY ((ARRAY['A1'::character varying, 'A2'::character varying, 'B1'::character varying, 'B2'::character varying, 'C1'::character varying, 'C2'::character varying, 'NATIVE'::character varying])::text[]))),
    CONSTRAINT candidate_languages_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_photos (
    candidate_id uuid NOT NULL,
    content bytea NOT NULL
);

CREATE TABLE candidate_portfolios (
    id uuid NOT NULL,
    github_url character varying(300),
    linkedin_url character varying(300),
    projects jsonb,
    published boolean NOT NULL,
    sections jsonb,
    slug character varying(40) NOT NULL,
    updated_at timestamp(6) with time zone,
    website_url character varying(300)
);

CREATE TABLE candidate_preferred_locations (
    candidate_id uuid NOT NULL,
    location character varying(255),
    "position" integer NOT NULL,
    CONSTRAINT candidate_preferred_locations_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_profiles (
    id uuid NOT NULL,
    about character varying(2000),
    availability character varying(255),
    available_from date,
    created_at timestamp(6) with time zone,
    cv_analysis_error character varying(255),
    cv_analysis_status character varying(255),
    cv_parsed_at timestamp(6) with time zone,
    cv_storage_key character varying(255),
    cv_url character varying(255),
    email character varying(255) NOT NULL,
    expected_salary integer,
    expected_salary_visible boolean,
    first_name character varying(255) NOT NULL,
    headline character varying(120),
    last_name character varying(255) NOT NULL,
    location character varying(255),
    location_visible boolean,
    notice_period_weeks integer,
    phone character varying(255),
    phone_visible boolean,
    photo_version uuid,
    searchable boolean,
    updated_at timestamp(6) with time zone,
    willing_to_relocate boolean,
    CONSTRAINT candidate_profiles_availability_check CHECK (((availability)::text = ANY ((ARRAY['ACTIVE'::character varying, 'OPEN'::character varying, 'NOT_AVAILABLE'::character varying])::text[]))),
    CONSTRAINT candidate_profiles_cv_analysis_status_check CHECK (((cv_analysis_status)::text = ANY ((ARRAY['NONE'::character varying, 'PENDING'::character varying, 'DONE'::character varying, 'FAILED'::character varying])::text[])))
);

CREATE TABLE candidate_skills (
    candidate_id uuid NOT NULL,
    level character varying(20),
    skills character varying(255),
    years integer,
    "position" integer NOT NULL,
    CONSTRAINT candidate_skills_level_check CHECK (((level)::text = ANY ((ARRAY['BEGINNER'::character varying, 'INTERMEDIATE'::character varying, 'ADVANCED'::character varying, 'EXPERT'::character varying])::text[]))),
    CONSTRAINT candidate_skills_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_soft_skills (
    candidate_id uuid NOT NULL,
    soft_skill character varying(50),
    "position" integer NOT NULL,
    CONSTRAINT candidate_soft_skills_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_target_titles (
    candidate_id uuid NOT NULL,
    title character varying(255),
    "position" integer NOT NULL,
    CONSTRAINT candidate_target_titles_position_check CHECK (("position" >= 0))
);

CREATE TABLE candidate_work_modes (
    candidate_id uuid NOT NULL,
    work_mode character varying(255),
    "position" integer NOT NULL,
    CONSTRAINT candidate_work_modes_position_check CHECK (("position" >= 0)),
    CONSTRAINT candidate_work_modes_work_mode_check CHECK (((work_mode)::text = ANY ((ARRAY['ON_SITE'::character varying, 'HYBRID'::character varying, 'REMOTE'::character varying])::text[])))
);

CREATE TABLE companies (
    id uuid NOT NULL,
    banner_url character varying(500),
    brand_color character varying(7),
    description character varying(5000),
    founded_year integer,
    job_approval_required boolean,
    logo_url character varying(500),
    name character varying(150),
    subscription_plan character varying(20),
    plan_since timestamp(6) with time zone,
    sector character varying(100),
    company_size character varying(10),
    tagline character varying(150),
    video_url character varying(300),
    website character varying(300)
);

CREATE TABLE company_benefits (
    company_id uuid NOT NULL,
    benefit character varying(60),
    sort_order integer NOT NULL,
    CONSTRAINT company_benefits_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE company_core_values (
    company_id uuid NOT NULL,
    label character varying(100),
    sort_order integer NOT NULL,
    CONSTRAINT company_core_values_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE company_invitations (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    email character varying(255) NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    status character varying(255) NOT NULL,
    token_hash character varying(64) NOT NULL,
    CONSTRAINT company_invitations_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'EXPIRED'::character varying])::text[])))
);

CREATE TABLE company_members (
    company_id uuid NOT NULL,
    members uuid
);

CREATE TABLE company_owners (
    company_id uuid NOT NULL,
    account_id uuid
);

CREATE TABLE company_photo_order (
    company_id uuid NOT NULL,
    photo_id uuid,
    sort_order integer NOT NULL,
    CONSTRAINT company_photo_order_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE company_photos (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    content bytea NOT NULL,
    content_type character varying(20) NOT NULL
);

CREATE TABLE company_sites (
    company_id uuid NOT NULL,
    address character varying(150) NOT NULL,
    city character varying(100) NOT NULL,
    site_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    sort_order integer NOT NULL,
    CONSTRAINT company_sites_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE company_social_links (
    company_id uuid NOT NULL,
    url character varying(300),
    network character varying(20) NOT NULL
);

CREATE TABLE company_technologies (
    company_id uuid NOT NULL,
    technology character varying(60),
    sort_order integer NOT NULL,
    CONSTRAINT company_technologies_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE company_testimonials (
    company_id uuid NOT NULL,
    author_name character varying(100) NOT NULL,
    job_title character varying(100) NOT NULL,
    content character varying(600) NOT NULL,
    sort_order integer NOT NULL,
    CONSTRAINT company_testimonials_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE deleted_candidates (
    id uuid NOT NULL,
    ai_erased_at timestamp(6) with time zone,
    applications_erased_at timestamp(6) with time zone,
    auth_erased_at timestamp(6) with time zone,
    deleted_at timestamp(6) with time zone,
    erase_deadline timestamp(6) with time zone,
    erasure_attempts integer NOT NULL,
    jobs_erased_at timestamp(6) with time zone,
    last_erasure_attempt_at timestamp(6) with time zone,
    last_erasure_error character varying(500),
    support_erased_at timestamp(6) with time zone,
    version bigint NOT NULL
);

CREATE TABLE recruiter_profiles (
    id uuid NOT NULL,
    bio character varying(2000),
    created_at timestamp(6) with time zone,
    first_name character varying(100) NOT NULL,
    job_title character varying(100),
    last_name character varying(100) NOT NULL,
    linkedin_url character varying(300),
    phone character varying(255),
    photo_url character varying(500),
    updated_at timestamp(6) with time zone
);

CREATE TABLE recruiter_settings (
    id uuid NOT NULL,
    availability jsonb,
    language character varying(5),
    muted_email jsonb,
    muted_in_app jsonb,
    signature character varying(500),
    time_zone character varying(60)
);

CREATE TABLE talent_entries (
    id uuid NOT NULL,
    added_at timestamp(6) with time zone,
    candidate_id uuid,
    list_id uuid,
    tags jsonb
);

CREATE TABLE talent_lists (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    name character varying(80) NOT NULL
);

ALTER TABLE ONLY api_keys
    ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);

ALTER TABLE ONLY candidate_certifications
    ADD CONSTRAINT candidate_certifications_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_contract_types
    ADD CONSTRAINT candidate_contract_types_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_education
    ADD CONSTRAINT candidate_education_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_experiences
    ADD CONSTRAINT candidate_experiences_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_interests
    ADD CONSTRAINT candidate_interests_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_languages
    ADD CONSTRAINT candidate_languages_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_photos
    ADD CONSTRAINT candidate_photos_pkey PRIMARY KEY (candidate_id);

ALTER TABLE ONLY candidate_portfolios
    ADD CONSTRAINT candidate_portfolios_pkey PRIMARY KEY (id);

ALTER TABLE ONLY candidate_preferred_locations
    ADD CONSTRAINT candidate_preferred_locations_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_profiles
    ADD CONSTRAINT candidate_profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY candidate_skills
    ADD CONSTRAINT candidate_skills_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_soft_skills
    ADD CONSTRAINT candidate_soft_skills_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_target_titles
    ADD CONSTRAINT candidate_target_titles_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY candidate_work_modes
    ADD CONSTRAINT candidate_work_modes_pkey PRIMARY KEY (candidate_id, "position");

ALTER TABLE ONLY companies
    ADD CONSTRAINT companies_pkey PRIMARY KEY (id);

ALTER TABLE ONLY company_benefits
    ADD CONSTRAINT company_benefits_pkey PRIMARY KEY (company_id, sort_order);

ALTER TABLE ONLY company_core_values
    ADD CONSTRAINT company_core_values_pkey PRIMARY KEY (company_id, sort_order);

ALTER TABLE ONLY company_invitations
    ADD CONSTRAINT company_invitations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY company_photo_order
    ADD CONSTRAINT company_photo_order_pkey PRIMARY KEY (company_id, sort_order);

ALTER TABLE ONLY company_photos
    ADD CONSTRAINT company_photos_pkey PRIMARY KEY (id);

ALTER TABLE ONLY company_sites
    ADD CONSTRAINT company_sites_pkey PRIMARY KEY (company_id, sort_order);

ALTER TABLE ONLY company_social_links
    ADD CONSTRAINT company_social_links_pkey PRIMARY KEY (company_id, network);

ALTER TABLE ONLY company_technologies
    ADD CONSTRAINT company_technologies_pkey PRIMARY KEY (company_id, sort_order);

ALTER TABLE ONLY company_testimonials
    ADD CONSTRAINT company_testimonials_pkey PRIMARY KEY (company_id, sort_order);

ALTER TABLE ONLY deleted_candidates
    ADD CONSTRAINT deleted_candidates_pkey PRIMARY KEY (id);

ALTER TABLE ONLY recruiter_profiles
    ADD CONSTRAINT recruiter_profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY recruiter_settings
    ADD CONSTRAINT recruiter_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY talent_entries
    ADD CONSTRAINT talent_entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY talent_lists
    ADD CONSTRAINT talent_lists_pkey PRIMARY KEY (id);

ALTER TABLE ONLY company_members
    ADD CONSTRAINT uk2to885n5wik3dr1vxtrxc3qpg UNIQUE (members);

ALTER TABLE ONLY company_invitations
    ADD CONSTRAINT uk4ytlwhgk42kd8da3qduxel26i UNIQUE (token_hash);

ALTER TABLE ONLY talent_entries
    ADD CONSTRAINT uk_talent_entry UNIQUE (list_id, candidate_id);

ALTER TABLE ONLY api_keys
    ADD CONSTRAINT ukcwrf6urvb9lnvuli1giq8t2k9 UNIQUE (key_hash);

ALTER TABLE ONLY company_owners
    ADD CONSTRAINT ukdemxhy6mtvjfwbytgft7c9ryb UNIQUE (company_id, account_id);

ALTER TABLE ONLY candidate_portfolios
    ADD CONSTRAINT ukfwlx6i2p0c5uolveo3n8qbcbi UNIQUE (slug);

CREATE INDEX idx_api_keys_company ON api_keys USING btree (company_id);

CREATE INDEX idx_talent_entries_candidate ON talent_entries USING btree (candidate_id);

CREATE INDEX idx_talent_lists_company ON talent_lists USING btree (company_id);

ALTER TABLE ONLY candidate_skills
    ADD CONSTRAINT fk13xo0mq175kdpsauy73xhhol2 FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY candidate_education
    ADD CONSTRAINT fk1vbwts7ul164xuq38ik6l3eh4 FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY candidate_preferred_locations
    ADD CONSTRAINT fk2cbyrt6kfy3bo9pr1h2dpfd1q FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY company_technologies
    ADD CONSTRAINT fk3jltkcvh9kehcbqp4c4aq2mvy FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY candidate_soft_skills
    ADD CONSTRAINT fk40j2a4lyxmhqyms12q7q67sdo FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY company_social_links
    ADD CONSTRAINT fk5aobaa41g7g2kkmv6flt2pgrh FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY candidate_target_titles
    ADD CONSTRAINT fk87gaup8nox9wyaoq6c5c4dwwx FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY candidate_contract_types
    ADD CONSTRAINT fk8gn1v6pvl56d0i8o3kopxvpx FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY company_photo_order
    ADD CONSTRAINT fkbp7nbjkm2udgvcctbfg1j4yvj FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY company_benefits
    ADD CONSTRAINT fkc9tbnejci9q0xg6gn2jq1hu93 FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY candidate_interests
    ADD CONSTRAINT fkd5w7s7peegs163ppqbxqeafg1 FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY company_owners
    ADD CONSTRAINT fkdijmh2ru82aox3texqdpiaqow FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY candidate_work_modes
    ADD CONSTRAINT fkeaim213d2mue5k5uykovyktpr FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY candidate_certifications
    ADD CONSTRAINT fkh6kthf3ymk2eouek2fv4koec9 FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY candidate_languages
    ADD CONSTRAINT fkhfyo57rv2b2f0oobwte835fbd FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY candidate_experiences
    ADD CONSTRAINT fkjpevwfb6c4phklll16a8wu0dj FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id);

ALTER TABLE ONLY company_members
    ADD CONSTRAINT fkmd021v867w24yg8567wsb6wyg FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY company_sites
    ADD CONSTRAINT fkn50kvuxpfgkvk2vsg3h83630j FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY company_testimonials
    ADD CONSTRAINT fkp4nkvdtiil7vrg2d1s4qxg6or FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE ONLY company_core_values
    ADD CONSTRAINT fkqnr0kijox2u8mrb2ogj3t2ld8 FOREIGN KEY (company_id) REFERENCES companies(id);
