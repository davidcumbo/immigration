HIMMIH off-site database backup — archive format himmih-backup-1
=================================================================

This tar (it was encrypted with age to the owner's key) holds:

  manifest.json  when, from where, with which tools; the SHA-256 of db.pgdump and roles.sql;
                 the row count of every table whose data is in the dump; what was left out.
  db.pgdump      pg_dump --format=custom of the production database (PostgreSQL 17).
  roles.sql      pg_dumpall --roles-only --no-role-passwords (role definitions, no passwords).
  README.txt     this file.

Restore needs PostgreSQL 17 client tools (pg_restore, psql). The full procedure — into a new
Supabase project, into a plain PostgreSQL to recover a few rows, and the drill — is in the
platform repository: docs/runbooks/offsite-backup.md.

Quick look, on any machine with the tools:

  age -d -i <private key file> himmih-db-<run>.tar.age > backup.tar
  tar -xf backup.tar
  sha256sum db.pgdump roles.sql          # compare with manifest.json
  pg_restore -l db.pgdump | less         # the table of contents

What is NOT in the dump (rows only, the tables themselves are): live login sessions, refresh
tokens and one-time codes (everyone signs in again after a restore), and the minute-by-minute
logs and queues of pg_cron, pg_net and Realtime. Files (images, video, documents) are not in
the database: they live in Cloudflare R2 and Supabase Storage.
