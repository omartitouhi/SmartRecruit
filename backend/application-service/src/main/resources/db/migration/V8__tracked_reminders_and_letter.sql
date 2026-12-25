-- BE-TRACK-04: when the candidate is next reminded of a date or a deadline; null when nothing is due.
-- BE-TRACK-05: cover letter kept with the offer.
ALTER TABLE tracked_applications ADD COLUMN next_reminder_at timestamp(6) with time zone;
ALTER TABLE tracked_applications ADD COLUMN cover_letter text;
CREATE INDEX ix_tracked_applications_reminder ON tracked_applications (next_reminder_at);
