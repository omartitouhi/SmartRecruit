-- BE-CTRL-01 and 02: features switched by the admins and announcements shown on every page.
CREATE TABLE feature_switches (
    feature character varying(40) PRIMARY KEY,
    enabled boolean NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);

CREATE TABLE announcements (
    id uuid PRIMARY KEY,
    message character varying(300) NOT NULL,
    tone character varying(10) NOT NULL,
    audience character varying(20) NOT NULL,
    starts_at timestamp(6) with time zone NOT NULL,
    ends_at timestamp(6) with time zone
);
