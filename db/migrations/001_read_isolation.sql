BEGIN;

CREATE ROLE lavic_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE lavic_read NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA lavic AUTHORIZATION lavic_owner;
SET LOCAL ROLE lavic_owner;
REVOKE ALL ON SCHEMA lavic FROM PUBLIC;
GRANT USAGE ON SCHEMA lavic TO lavic_read;

CREATE TABLE lavic.company (
    company_id text PRIMARY KEY CHECK (company_id <> ''),
    label text NOT NULL
);

CREATE TABLE lavic.membership (
    company_id text NOT NULL REFERENCES lavic.company (company_id),
    actor_id text NOT NULL CHECK (actor_id <> ''),
    version bigint NOT NULL CHECK (version > 0),
    can_read boolean NOT NULL DEFAULT false,
    revoked_at timestamptz,
    PRIMARY KEY (company_id, actor_id)
);

CREATE TABLE lavic.snapshot (
    company_id text NOT NULL REFERENCES lavic.company (company_id),
    snapshot_id text NOT NULL,
    created_by text NOT NULL,
    label text NOT NULL,
    PRIMARY KEY (company_id, snapshot_id),
    FOREIGN KEY (company_id, created_by) REFERENCES lavic.membership (company_id, actor_id)
);

GRANT SELECT ON lavic.company, lavic.membership, lavic.snapshot TO lavic_read;
ALTER TABLE lavic.company ENABLE ROW LEVEL SECURITY;
ALTER TABLE lavic.company FORCE ROW LEVEL SECURITY;
ALTER TABLE lavic.membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE lavic.membership FORCE ROW LEVEL SECURITY;
ALTER TABLE lavic.snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE lavic.snapshot FORCE ROW LEVEL SECURITY;

-- These are assertions from a trusted caller, not authentication credentials.
CREATE POLICY membership_read ON lavic.membership FOR SELECT TO lavic_read USING (
    company_id = nullif(current_setting('lavic.company_id', true), '')
    AND actor_id = nullif(current_setting('lavic.actor_id', true), '')
    AND version::text = nullif(current_setting('lavic.membership_version', true), '')
    AND can_read AND revoked_at IS NULL
);

CREATE POLICY company_read ON lavic.company FOR SELECT TO lavic_read USING (
    EXISTS (SELECT FROM lavic.membership AS m WHERE m.company_id = company.company_id)
);

-- Snapshot selection derives from the same visible company, not from its creator.
CREATE POLICY snapshot_read ON lavic.snapshot FOR SELECT TO lavic_read USING (
    EXISTS (SELECT FROM lavic.company AS c WHERE c.company_id = snapshot.company_id)
);

COMMIT;
