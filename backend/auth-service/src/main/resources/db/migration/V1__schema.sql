-- BE-OPS-08 : schéma du service à l'arrivée de Flyway. Ne plus modifier : tout changement va dans un nouveau fichier V2__…, V3__…

CREATE TABLE accounts (
    id uuid NOT NULL,
    backup_code_hashes character varying(1000),
    created_at timestamp(6) with time zone,
    email character varying(255) NOT NULL,
    email_verified boolean DEFAULT true NOT NULL,
    failed_login_attempts integer NOT NULL,
    first_failed_login_at timestamp(6) with time zone,
    inactivity_warned_at timestamp(6) with time zone,
    last_activity_at timestamp(6) with time zone,
    locked_until timestamp(6) with time zone,
    password_hash character varying(255) NOT NULL,
    role character varying(255) NOT NULL,
    status character varying(255) NOT NULL,
    totp_enabled_at timestamp(6) with time zone,
    totp_last_step bigint,
    totp_secret character varying(200),
    updated_at timestamp(6) with time zone,
    CONSTRAINT accounts_role_check CHECK (((role)::text = ANY ((ARRAY['CANDIDATE'::character varying, 'RECRUITER'::character varying, 'ADMIN'::character varying])::text[]))),
    CONSTRAINT accounts_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'DISABLED'::character varying, 'DELETED'::character varying])::text[])))
);

CREATE TABLE email_verification_tokens (
    id uuid NOT NULL,
    account_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone NOT NULL,
    token_hash character varying(64) NOT NULL,
    used_at timestamp(6) with time zone
);

CREATE TABLE oauth_identities (
    id uuid NOT NULL,
    account_id uuid NOT NULL,
    linked_at timestamp(6) with time zone,
    provider character varying(20) NOT NULL,
    subject character varying(255) NOT NULL
);

CREATE TABLE password_reset_tokens (
    id uuid NOT NULL,
    account_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone NOT NULL,
    token_hash character varying(64) NOT NULL,
    used_at timestamp(6) with time zone
);

CREATE TABLE refresh_tokens (
    id uuid NOT NULL,
    account_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone NOT NULL,
    ip character varying(60),
    revoked_at timestamp(6) with time zone,
    session_id uuid,
    session_started_at timestamp(6) with time zone,
    token_hash character varying(64) NOT NULL,
    user_agent character varying(300)
);

ALTER TABLE ONLY accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY email_verification_tokens
    ADD CONSTRAINT email_verification_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY oauth_identities
    ADD CONSTRAINT oauth_identities_pkey PRIMARY KEY (id);

ALTER TABLE ONLY password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY oauth_identities
    ADD CONSTRAINT uk_oauth_identity UNIQUE (provider, subject);

ALTER TABLE ONLY email_verification_tokens
    ADD CONSTRAINT ukah12jdrm74nfnmu11x9xxlbex UNIQUE (token_hash);

ALTER TABLE ONLY password_reset_tokens
    ADD CONSTRAINT ukajre85ybxavf1tt4omkrs5p6g UNIQUE (token_hash);

ALTER TABLE ONLY accounts
    ADD CONSTRAINT ukn7ihswpy07ci568w34q0oi8he UNIQUE (email);

ALTER TABLE ONLY refresh_tokens
    ADD CONSTRAINT uko2mlirhldriil2y7krapq4frt UNIQUE (token_hash);
