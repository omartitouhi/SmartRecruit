-- BE-TRACK-06: CV adapted to the offer. BE-TRACK-07: terms of the offer received.
-- BE-TRACK-08: contacts. BE-TRACK-09: documents sent; their files are in hiring_documents, encrypted.
ALTER TABLE tracked_applications ADD COLUMN adapted_cv jsonb;
ALTER TABLE tracked_applications ADD COLUMN received_offer jsonb;
ALTER TABLE tracked_applications ADD COLUMN contacts jsonb DEFAULT '[]' NOT NULL;
ALTER TABLE tracked_applications ADD COLUMN documents jsonb DEFAULT '[]' NOT NULL;
