#!/usr/bin/env python3
"""Real PostgreSQL acceptance gate. Never uses a pre-existing cluster."""
import argparse
import os
from pathlib import Path
import secrets
import shlex
import shutil
import socket
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def required_directory(name):
    path = Path(os.environ.get(name, ''))
    if not path.is_absolute() or not path.is_dir():
        raise SystemExit(f'{name} must be an existing absolute directory (no tests run)')
    return path.resolve()


def check(label, condition):
    return f"""DO $gate$ BEGIN
    IF ({condition}) IS NOT TRUE THEN RAISE EXCEPTION '{label}'; END IF;
    RAISE NOTICE 'PASS: {label}';
END $gate$;
"""


def read_check(label, company=None, actor=None, version=None, expected=''):
    config = ''.join(f"SELECT set_config('lavic.{key}', '{value}', true);\n"
                     for key, value in [('company_id', company), ('actor_id', actor),
                                        ('membership_version', version)] if value is not None)
    scoped = company is not None or actor is not None or version is not None
    company_value = company if expected else ''
    actor_value = actor if expected else ''
    return (('BEGIN READ ONLY;\n' + config) if scoped else '') + check(label, f"""
        (SELECT coalesce(string_agg(company_id, ',' ORDER BY company_id), '') FROM lavic.company) = '{company_value}'
        AND (SELECT coalesce(string_agg(actor_id, ',' ORDER BY actor_id), '') FROM lavic.membership) = '{actor_value}'
        AND (SELECT coalesce(string_agg(label, ',' ORDER BY snapshot_id), '') FROM lavic.snapshot) = '{expected}'
        AND pg_backend_pid() = current_setting('gate.backend_pid')::int
    """)


def main(http=False):
    binaries = required_directory('LAVIC_PG_BIN')
    scratch = required_directory('LAVIC_SCRATCH')
    node = shutil.which('node') if http else None
    if http and not node:
        raise SystemExit('Node.js is required for --http (no tests run)')
    env = {key: os.environ[key] for key in ('LD_LIBRARY_PATH',) if key in os.environ}
    env.update(PATH=os.defpath, LC_ALL='C', PGCLIENTENCODING='UTF8')

    def run(name, *args, **kwargs):
        return subprocess.run([str(binaries / name), *args], env=env, check=True, timeout=60, **kwargs)

    for name in ('initdb', 'pg_ctl', 'psql'):
        run(name, '--version')

    work = Path(tempfile.mkdtemp(prefix='pg-read-', dir=scratch))
    data = work / 'data'
    pidfile = data / 'postmaster.pid'
    with socket.socket() as reserve:
        reserve.bind(('127.0.0.1', 0))
        port = reserve.getsockname()[1]
    bootstrap_password, reader_password = secrets.token_hex(32), secrets.token_hex(32)

    def psql(user, password, sql, *variables):
        env['PGPASSWORD'] = password
        try:
            run('psql', '-X', '-w', '-q', '-o', os.devnull, '-v', 'ON_ERROR_STOP=1',
                '-d', f'host=127.0.0.1 hostaddr=127.0.0.1 port={port} dbname=postgres user={user} connect_timeout=5',
                *variables, '-f', '-', input=sql, text=True, cwd=ROOT)
        finally:
            del env['PGPASSWORD']

    try:
        pwfile = work / 'password'
        pwfile.write_text(bootstrap_password + '\n')
        run('initdb', '-D', str(data), '-U', 'gate_bootstrap', '--no-locale', '--encoding=UTF8',
            '-A', 'scram-sha-256', '--pwfile=' + str(pwfile), stdout=subprocess.DEVNULL)
        pwfile.unlink()
        run('pg_ctl', '-D', str(data), '-l', str(work / 'postgres.log'), '-w', 'start', '-o',
            shlex.join(['-h', '127.0.0.1', '-p', str(port), '-c', 'unix_socket_directories=']),
            stdout=subprocess.DEVNULL)
        postmaster_pid = int(pidfile.read_text().splitlines()[0])
        env['LAVIC_GATE_READER_PASSWORD'] = reader_password
        psql('gate_bootstrap', bootstrap_password, r"""
SELECT (inet_server_addr() = '127.0.0.1'::inet AND inet_server_port() = :port
    AND current_setting('listen_addresses') = '127.0.0.1'
    AND current_setting('data_directory') = :'data'
    AND split_part(pg_read_file('postmaster.pid'), chr(10), 1)::int = :postmaster_pid
    AND current_setting('gate.inherited_probe', true) IS NULL) AS disposable \gset
\if :disposable
\else
    \echo Refusing migration: PostgreSQL target identity or environment did not match
    SELECT 1/0;
\endif
\i db/migrations/001_read_isolation.sql
\i tests/postgres/read-fixtures.sql
""", '-v', f'port={port}', '-v', f'data={data}', '-v', f'postmaster_pid={postmaster_pid}')
        del env['LAVIC_GATE_READER_PASSWORD']
        psql('gate_reader', reader_password,
             "SELECT set_config('gate.backend_pid', pg_backend_pid()::text, false);\n"
             + (ROOT / 'tests/postgres/read-role.sql').read_text()
             + read_check('no initial context')
             + read_check('company A reads only its duplicate ID', 'a', 'alice', '2', 'only A')
             + 'COMMIT;\n' + read_check('same connection after commit')
             + read_check('company B reads its duplicate and B-only ID', 'b', 'bob', '2', 'only B,B exclusive')
             + 'ROLLBACK;\n' + read_check('same connection after rollback')
             + read_check('foreign company', 'b', 'alice', '2') + 'ROLLBACK;\n'
             + read_check('stale membership version', 'a', 'alice', '1') + 'ROLLBACK;\n'
             + read_check('revoked membership', 'a', 'revoked', '2') + 'ROLLBACK;\n'
             + read_check('membership without consultar', 'a', 'importer', '2') + 'ROLLBACK;\n'
             + read_check('missing version', 'a', 'alice') + 'ROLLBACK;\n'
             + read_check('missing actor', 'a', version='2') + 'ROLLBACK;\n'
             + read_check('missing company', actor='alice', version='2') + 'ROLLBACK;\n'
             + read_check('malformed version', 'a', 'alice', 'bad') + 'ROLLBACK;\n')
        if node:
            subprocess.run([str(Path(node).resolve()), '--test', 'tests/postgres/read-http.mjs'],
                           env=dict(env, LAVIC_GATE_PORT=str(port),
                                    LAVIC_GATE_READER_PASSWORD=reader_password,
                                    LAVIC_GATE_BOOTSTRAP_PASSWORD=bootstrap_password),
                           cwd=ROOT, check=True, timeout=60)
    finally:
        if pidfile.exists():
            run('pg_ctl', '-D', str(data), '-m', 'fast', '-w', 'stop', stdout=subprocess.DEVNULL)
        shutil.rmtree(work)
    print('PostgreSQL read-isolation gate passed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--http', action='store_true', help='also run the real HTTP integration gate')
    main(parser.parse_args().http)
