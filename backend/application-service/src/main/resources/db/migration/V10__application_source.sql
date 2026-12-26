-- BE-DASH-06: where the candidate found the offer; unknown for the earlier applications, except the referred ones.
ALTER TABLE applications ADD COLUMN source character varying(20);
ALTER TABLE pending_applications ADD COLUMN source character varying(20);
UPDATE applications SET source = 'REFERRAL' WHERE referred_by IS NOT NULL;
CREATE INDEX ix_applications_applied_at ON applications (applied_at);
