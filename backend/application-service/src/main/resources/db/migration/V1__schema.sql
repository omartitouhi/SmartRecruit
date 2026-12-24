-- BE-OPS-08 : schéma du service à l'arrivée de Flyway. Ne plus modifier : tout changement va dans un nouveau fichier V2__…, V3__…

CREATE TABLE application_messages (
    id uuid NOT NULL,
    application_id uuid,
    content character varying(2000),
    from_candidate boolean NOT NULL,
    sender_id uuid,
    sent_at timestamp(6) with time zone
);

CREATE TABLE application_notes (
    id uuid NOT NULL,
    application_id uuid,
    author_id uuid,
    content character varying(2000),
    created_at timestamp(6) with time zone,
    rating integer
);

CREATE TABLE application_status_history (
    application_id uuid NOT NULL,
    changed_at timestamp(6) with time zone,
    changed_by uuid,
    message character varying(2000),
    missing_skills jsonb,
    rejection_reason character varying(255),
    status character varying(255),
    "position" integer NOT NULL,
    CONSTRAINT application_status_history_position_check CHECK (("position" >= 0)),
    CONSTRAINT application_status_history_rejection_reason_check CHECK (((rejection_reason)::text = ANY ((ARRAY['SKILLS'::character varying, 'EXPERIENCE'::character varying, 'POSITION_FILLED'::character varying, 'OTHER'::character varying])::text[]))),
    CONSTRAINT application_status_history_status_check CHECK (((status)::text = ANY ((ARRAY['RECEIVED'::character varying, 'IN_REVIEW'::character varying, 'INTERVIEW'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'WITHDRAWN'::character varying])::text[])))
);

CREATE TABLE applications (
    id uuid NOT NULL,
    anonymous boolean,
    applied_at timestamp(6) with time zone,
    candidate_id uuid,
    company_id uuid,
    cover_letter character varying(5000),
    interview_duration_minutes integer,
    interview_location character varying(500),
    interview_mode character varying(255),
    interview_proposed_by uuid,
    interview_scheduled_at timestamp(6) with time zone,
    interview_slots jsonb,
    interview_status character varying(255),
    interview_type character varying(255),
    job_id uuid,
    match_score jsonb,
    out_of_criteria boolean,
    referred_by uuid,
    screening_answers jsonb,
    status character varying(255),
    CONSTRAINT applications_interview_mode_check CHECK (((interview_mode)::text = ANY ((ARRAY['VIDEO'::character varying, 'ON_SITE'::character varying, 'PHONE'::character varying])::text[]))),
    CONSTRAINT applications_interview_status_check CHECK (((interview_status)::text = ANY ((ARRAY['PROPOSED'::character varying, 'CONFIRMED'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT applications_interview_type_check CHECK (((interview_type)::text = ANY ((ARRAY['HR'::character varying, 'TECHNICAL'::character varying, 'MANAGER'::character varying, 'OTHER'::character varying])::text[]))),
    CONSTRAINT applications_status_check CHECK (((status)::text = ANY ((ARRAY['RECEIVED'::character varying, 'IN_REVIEW'::character varying, 'INTERVIEW'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'WITHDRAWN'::character varying])::text[])))
);

CREATE TABLE calendar_authorizations (
    state character varying(64) NOT NULL,
    code_verifier character varying(128) NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    provider character varying(20) NOT NULL,
    user_id uuid NOT NULL,
    CONSTRAINT calendar_authorizations_provider_check CHECK (((provider)::text = ANY ((ARRAY['GOOGLE'::character varying, 'OUTLOOK'::character varying])::text[])))
);

CREATE TABLE calendar_connections (
    id uuid NOT NULL,
    access_token_encrypted character varying(16384),
    access_token_expires_at timestamp(6) with time zone,
    account_email character varying(255),
    connected_at timestamp(6) with time zone,
    provider character varying(20) NOT NULL,
    refresh_token_encrypted character varying(16384),
    status character varying(20) NOT NULL,
    updated_at timestamp(6) with time zone,
    user_id uuid NOT NULL,
    CONSTRAINT calendar_connections_provider_check CHECK (((provider)::text = ANY ((ARRAY['GOOGLE'::character varying, 'OUTLOOK'::character varying])::text[]))),
    CONSTRAINT calendar_connections_status_check CHECK (((status)::text = ANY ((ARRAY['CONNECTED'::character varying, 'NEEDS_RECONNECT'::character varying, 'DISCONNECTED'::character varying, 'UNAVAILABLE'::character varying])::text[])))
);

CREATE TABLE calendar_event_links (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    external_event_id character varying(1024) NOT NULL,
    provider character varying(20) NOT NULL,
    synced_at timestamp(6) with time zone,
    user_id uuid NOT NULL,
    CONSTRAINT calendar_event_links_provider_check CHECK (((provider)::text = ANY ((ARRAY['GOOGLE'::character varying, 'OUTLOOK'::character varying])::text[])))
);

CREATE TABLE company_reviews (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    comment character varying(2000) NOT NULL,
    company_id uuid NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    moderated_at timestamp(6) with time zone,
    moderation_reason character varying(500),
    ratings jsonb NOT NULL,
    report_reason character varying(500),
    reported_at timestamp(6) with time zone,
    status character varying(20) NOT NULL,
    CONSTRAINT company_reviews_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'PUBLISHED'::character varying, 'HIDDEN'::character varying])::text[])))
);

CREATE TABLE event_registrations (
    id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    event_id uuid NOT NULL,
    registered_at timestamp(6) with time zone NOT NULL
);

CREATE TABLE interview_evaluations (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    author_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    opinion character varying(2000) NOT NULL,
    recommendation character varying(255) NOT NULL,
    scores jsonb NOT NULL,
    updated_at timestamp(6) with time zone,
    CONSTRAINT interview_evaluations_recommendation_check CHECK (((recommendation)::text = ANY ((ARRAY['FAVORABLE'::character varying, 'RESERVE'::character varying, 'DEFAVORABLE'::character varying])::text[])))
);

CREATE TABLE interview_room_messages (
    id bigint NOT NULL,
    application_id uuid NOT NULL,
    author character varying(255),
    content character varying(30000) NOT NULL,
    from_peer uuid NOT NULL,
    sent_at timestamp(6) with time zone NOT NULL,
    to_peer uuid
);

ALTER TABLE interview_room_messages ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME interview_room_messages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE interview_room_peers (
    id uuid NOT NULL,
    application_id uuid NOT NULL,
    cam_on boolean NOT NULL,
    candidate boolean NOT NULL,
    display_name character varying(255) NOT NULL,
    joined_at timestamp(6) with time zone NOT NULL,
    last_seen_at timestamp(6) with time zone NOT NULL,
    mic_on boolean NOT NULL,
    sharing boolean NOT NULL,
    user_id uuid NOT NULL
);

CREATE TABLE match_score_cache (
    id uuid NOT NULL,
    candidate_id uuid,
    computed_at timestamp(6) with time zone,
    cv_parsed_at timestamp(6) with time zone,
    job_id uuid,
    job_updated_at timestamp(6) with time zone,
    languages_fingerprint character varying(64),
    match_score jsonb,
    skills_fingerprint character varying(64)
);

CREATE TABLE message_templates (
    id uuid NOT NULL,
    company_id uuid,
    content character varying(2000),
    name character varying(100),
    updated_at timestamp(6) with time zone
);

CREATE TABLE notifications (
    id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    link character varying(255),
    message character varying(500),
    is_read boolean,
    type character varying(255),
    user_id uuid
);

CREATE TABLE push_subscriptions (
    endpoint character varying(1000) NOT NULL,
    auth character varying(255) NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    p256dh character varying(255) NOT NULL,
    user_id uuid NOT NULL
);

CREATE TABLE recruitment_events (
    id uuid NOT NULL,
    cancelled_at timestamp(6) with time zone,
    capacity integer NOT NULL,
    company_id uuid NOT NULL,
    company_name character varying(255),
    created_at timestamp(6) with time zone,
    description character varying(3000),
    job_ids jsonb,
    location character varying(255),
    online_url character varying(500),
    starts_at timestamp(6) with time zone NOT NULL,
    title character varying(150) NOT NULL
);

CREATE TABLE referrals (
    id uuid NOT NULL,
    application_id uuid,
    company_id uuid,
    created_at timestamp(6) with time zone,
    email character varying(254),
    job_id uuid,
    message character varying(1000),
    referrer_id uuid
);

CREATE TABLE webhook_deliveries (
    id uuid NOT NULL,
    attempts integer NOT NULL,
    company_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    event character varying(50) NOT NULL,
    last_result character varying(200),
    next_attempt_at timestamp(6) with time zone,
    payload character varying(2000) NOT NULL,
    status character varying(20) NOT NULL
);

CREATE TABLE webhooks (
    company_id uuid NOT NULL,
    created_at timestamp(6) with time zone,
    secret character varying(500) NOT NULL,
    url character varying(500) NOT NULL
);

ALTER TABLE ONLY application_messages
    ADD CONSTRAINT application_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY application_notes
    ADD CONSTRAINT application_notes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY application_status_history
    ADD CONSTRAINT application_status_history_pkey PRIMARY KEY (application_id, "position");

ALTER TABLE ONLY applications
    ADD CONSTRAINT applications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY calendar_authorizations
    ADD CONSTRAINT calendar_authorizations_pkey PRIMARY KEY (state);

ALTER TABLE ONLY calendar_connections
    ADD CONSTRAINT calendar_connections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY calendar_event_links
    ADD CONSTRAINT calendar_event_links_pkey PRIMARY KEY (id);

ALTER TABLE ONLY company_reviews
    ADD CONSTRAINT company_reviews_pkey PRIMARY KEY (id);

ALTER TABLE ONLY event_registrations
    ADD CONSTRAINT event_registrations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY interview_evaluations
    ADD CONSTRAINT interview_evaluations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY interview_room_messages
    ADD CONSTRAINT interview_room_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY interview_room_peers
    ADD CONSTRAINT interview_room_peers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY match_score_cache
    ADD CONSTRAINT match_score_cache_pkey PRIMARY KEY (id);

ALTER TABLE ONLY message_templates
    ADD CONSTRAINT message_templates_pkey PRIMARY KEY (id);

ALTER TABLE ONLY notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (endpoint);

ALTER TABLE ONLY recruitment_events
    ADD CONSTRAINT recruitment_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY referrals
    ADD CONSTRAINT referrals_pkey PRIMARY KEY (id);

ALTER TABLE ONLY company_reviews
    ADD CONSTRAINT uk4a3xk8oo441mhq683k3racdhk UNIQUE (application_id);

ALTER TABLE ONLY event_registrations
    ADD CONSTRAINT uk_event_registration UNIQUE (event_id, candidate_id);

ALTER TABLE ONLY interview_evaluations
    ADD CONSTRAINT uk_interview_evaluations_author UNIQUE (application_id, author_id);

ALTER TABLE ONLY referrals
    ADD CONSTRAINT uk_referral_job_email UNIQUE (job_id, email);

ALTER TABLE ONLY match_score_cache
    ADD CONSTRAINT ukmdvo3vpn0t4bnt6cusgo1dshq UNIQUE (candidate_id, job_id);

ALTER TABLE ONLY calendar_connections
    ADD CONSTRAINT ukn17tubopxqha1cqss5xadrgth UNIQUE (user_id, provider);

ALTER TABLE ONLY calendar_event_links
    ADD CONSTRAINT ukodiwk36e9305lcj03fjw82wcy UNIQUE (application_id, user_id, provider);

ALTER TABLE ONLY webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY webhooks
    ADD CONSTRAINT webhooks_pkey PRIMARY KEY (company_id);

CREATE INDEX idx_application_messages_application ON application_messages USING btree (application_id);

CREATE INDEX idx_application_notes_application ON application_notes USING btree (application_id);

CREATE INDEX idx_events_company ON recruitment_events USING btree (company_id);

CREATE INDEX idx_message_templates_company ON message_templates USING btree (company_id);

CREATE INDEX idx_notifications_user ON notifications USING btree (user_id, created_at);

CREATE INDEX idx_push_subscriptions_user ON push_subscriptions USING btree (user_id);

CREATE INDEX idx_webhook_deliveries_company ON webhook_deliveries USING btree (company_id);

CREATE INDEX idx_webhook_deliveries_due ON webhook_deliveries USING btree (next_attempt_at);

CREATE INDEX ix_company_reviews_company ON company_reviews USING btree (company_id, status);

CREATE INDEX ix_room_messages_application ON interview_room_messages USING btree (application_id);

CREATE INDEX ix_room_peers_application ON interview_room_peers USING btree (application_id);

ALTER TABLE ONLY application_status_history
    ADD CONSTRAINT fkfdvnrm195jdlti0syxo6qah6h FOREIGN KEY (application_id) REFERENCES applications(id);
