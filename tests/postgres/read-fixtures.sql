\getenv reader_password LAVIC_GATE_READER_PASSWORD
CREATE ROLE gate_reader LOGIN PASSWORD :'reader_password' IN ROLE lavic_read;
\unset reader_password
INSERT INTO lavic.company (company_id, label) VALUES ('a', 'Synthetic A'), ('b', 'Synthetic B'), ('c', 'Synthetic empty');
INSERT INTO lavic.membership (company_id, actor_id, version, can_read, revoked_at) VALUES
    ('a', 'alice', 2, true, NULL), ('b', 'bob', 2, true, NULL), ('c', 'carol', 2, true, NULL),
    ('a', 'revoked', 2, true, '2026-01-01T00:00:00Z'), ('a', 'importer', 2, false, NULL);
INSERT INTO lavic.snapshot (company_id, snapshot_id, created_by, label) VALUES
    ('a', '01', 'alice', 'only A'), ('b', '01', 'bob', 'only B'), ('b', '02', 'bob', 'B exclusive');
DO $gate$ BEGIN
    BEGIN
        INSERT INTO lavic.snapshot (company_id, snapshot_id, created_by, label)
        VALUES ('a', '03', 'bob', 'invalid');
        RAISE EXCEPTION 'cross-company reference accepted';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS: cross-company reference rejected';
    END;
END $gate$;
