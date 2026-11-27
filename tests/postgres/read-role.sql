DO $gate$ BEGIN
    IF current_user <> 'gate_reader' OR session_user <> current_user OR
       EXISTS (SELECT FROM pg_roles WHERE rolname IN (current_user, 'lavic_read')
               AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) OR
       NOT pg_has_role(current_user, 'lavic_read', 'USAGE') OR
       (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'lavic' AND c.relname IN ('company', 'membership', 'snapshot')
          AND c.relrowsecurity AND c.relforcerowsecurity
          AND NOT pg_has_role(current_user, c.relowner, 'MEMBER')
          AND has_table_privilege(current_user, c.oid, 'SELECT')
          AND NOT has_table_privilege(current_user, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')) <> 3 OR
       has_schema_privilege(current_user, 'lavic', 'CREATE') THEN
        RAISE EXCEPTION 'restricted reader role or tenant table configuration does not match';
    END IF;
    RAISE NOTICE 'PASS: restricted login and forced policies on all tenant tables';
    BEGIN
        INSERT INTO lavic.snapshot (company_id, snapshot_id, created_by, label)
        VALUES ('a', '03', 'alice', 'invalid');
        RAISE EXCEPTION 'reader was granted INSERT';
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'PASS: reader write denied';
    END;
END $gate$;
