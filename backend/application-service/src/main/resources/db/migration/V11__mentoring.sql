-- BE-MENT-01 to 03: mentors, the slots they offer and the sessions booked by the candidates.
CREATE TABLE mentor_profiles (
    user_id uuid PRIMARY KEY,
    name character varying(255) NOT NULL,
    company_id uuid NOT NULL,
    company_name character varying(255),
    headline character varying(120) NOT NULL,
    bio character varying(2000) NOT NULL,
    topics jsonb,
    active boolean NOT NULL,
    created_at timestamp(6) with time zone NOT NULL
);

CREATE TABLE mentoring_sessions (
    id uuid PRIMARY KEY,
    mentor_id uuid NOT NULL,
    starts_at timestamp(6) with time zone NOT NULL,
    duration_minutes integer NOT NULL,
    candidate_id uuid,
    kind character varying(20),
    goal character varying(1000),
    booked_at timestamp(6) with time zone,
    cancelled_at timestamp(6) with time zone,
    reminded boolean NOT NULL,
    feedback character varying(3000),
    rating integer,
    rating_comment character varying(1000)
);
CREATE INDEX ix_mentoring_sessions_mentor ON mentoring_sessions (mentor_id, starts_at);
CREATE INDEX ix_mentoring_sessions_candidate ON mentoring_sessions (candidate_id);
