-- BE-NOTES-01 to 04: notes of the AI on a live interview, only with the agreement of the candidate. The sound is never stored.
CREATE TABLE call_notes (
    id uuid PRIMARY KEY,
    application_id uuid NOT NULL,
    round integer NOT NULL,
    job_id uuid NOT NULL,
    company_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    job_title character varying(200),
    status character varying(20) NOT NULL,
    requested_by uuid NOT NULL,
    requested_at timestamp(6) with time zone NOT NULL,
    agreed_at timestamp(6) with time zone,
    closes_at timestamp(6) with time zone NOT NULL,
    last_passage_at timestamp(6) with time zone,
    draft_pending boolean NOT NULL,
    draft_requested_at timestamp(6) with time zone,
    draft jsonb,
    delete_after timestamp(6) with time zone NOT NULL,
    CONSTRAINT uk_call_notes_round UNIQUE (application_id, round)
);
CREATE INDEX ix_call_notes_candidate ON call_notes (candidate_id);
CREATE INDEX ix_call_notes_delete_after ON call_notes (delete_after);

CREATE TABLE call_passages (
    id uuid PRIMARY KEY,
    notes_id uuid NOT NULL,
    candidate boolean NOT NULL,
    text character varying(3000) NOT NULL,
    said_at timestamp(6) with time zone NOT NULL
);
CREATE INDEX ix_call_passages_notes ON call_passages (notes_id, said_at);
