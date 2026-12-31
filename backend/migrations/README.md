# Migrations

Numbered SQL files, applied once and in order by `node dist/commands/migrate.js`.

- **One statement per file.** MySQL can't roll back a schema change, so a file that failed halfway would be hard to repair.
- **Never edit a file that has been applied.** The runner stores a checksum and refuses to continue if one changed. Add a new file instead.
- Conventions for names, money, time and `org_id` are in [docs/03-database-design.md](../../docs/03-database-design.md#conventions).
