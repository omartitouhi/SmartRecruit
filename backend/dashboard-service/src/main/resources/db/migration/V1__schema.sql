-- BE-OPS-08 : schéma du service à l'arrivée de Flyway. Ne plus modifier : tout changement va dans un nouveau fichier V2__…, V3__…

CREATE TABLE audit_log_entries (
    id uuid NOT NULL,
    action character varying(64) NOT NULL,
    actor_id uuid,
    resource_id uuid,
    resource_type character varying(64) NOT NULL,
    "timestamp" timestamp(6) with time zone
);

CREATE TABLE faq_articles (
    id uuid NOT NULL,
    answer character varying(5000) NOT NULL,
    question character varying(200) NOT NULL,
    updated_at timestamp(6) with time zone
);

CREATE TABLE support_requests (
    id uuid NOT NULL,
    author_id uuid NOT NULL,
    author_role character varying(20) NOT NULL,
    created_at timestamp(6) with time zone,
    message character varying(3000) NOT NULL,
    replied_at timestamp(6) with time zone,
    reply character varying(3000),
    status character varying(20) NOT NULL,
    subject character varying(150) NOT NULL
);

ALTER TABLE ONLY audit_log_entries
    ADD CONSTRAINT audit_log_entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY faq_articles
    ADD CONSTRAINT faq_articles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY support_requests
    ADD CONSTRAINT support_requests_pkey PRIMARY KEY (id);

CREATE INDEX idx_support_request_author ON support_requests USING btree (author_id);
