-- BE-COMP-17: address of the career site. Existing companies get their name followed by the start of their id, which they can change.
ALTER TABLE companies ADD COLUMN slug character varying(40);
UPDATE companies SET slug = concat_ws('-', nullif(trim(BOTH '-' FROM left(trim(BOTH '-' FROM regexp_replace(
    translate(lower(name), 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'), '[^a-z0-9]+', '-', 'g')), 30)), ''),
    left(replace(id::text, '-', ''), 8));
ALTER TABLE companies ALTER COLUMN slug SET NOT NULL;
ALTER TABLE companies ADD CONSTRAINT uk_companies_slug UNIQUE (slug);
