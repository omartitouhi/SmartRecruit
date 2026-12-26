-- BE-CAMP-01: message of a company to a list of its talent pool, and what each candidate answered.
CREATE TABLE talent_campaigns (
    id uuid PRIMARY KEY,
    company_id uuid NOT NULL,
    created_by uuid NOT NULL,
    list_name character varying(80) NOT NULL,
    tag character varying(40),
    job_id uuid,
    subject character varying(120) NOT NULL,
    message character varying(2000) NOT NULL,
    sent_at timestamp(6) with time zone NOT NULL
);
CREATE INDEX idx_talent_campaigns_company ON talent_campaigns (company_id, sent_at);

CREATE TABLE campaign_recipients (
    id uuid PRIMARY KEY,
    campaign_id uuid NOT NULL REFERENCES talent_campaigns (id) ON DELETE CASCADE,
    candidate_id uuid NOT NULL,
    read_at timestamp(6) with time zone,
    reply character varying(20),
    reply_text character varying(1000),
    replied_at timestamp(6) with time zone,
    CONSTRAINT uk_campaign_recipient UNIQUE (campaign_id, candidate_id)
);
CREATE INDEX idx_campaign_recipients_candidate ON campaign_recipients (candidate_id);
