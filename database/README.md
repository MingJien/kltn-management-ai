# PostgreSQL `kltn_management`

The application database uses 56 business tables and `alembic_version`. Alembic revision `20261207_0036` adds the report comparison queue and version-specific results.

| File | Purpose |
| --- | --- |
| [official/kltn-management-schema.sql](official/kltn-management-schema.sql) | Schema-only snapshot of the current database structure; no user data. |

Update an existing database only through [the official Alembic migrations](../backend/migrations_official/) using `alembic.ini`. Never run the SQL snapshot against a database that already contains data.

See the [ERD](../docs/design/erd-kltn-management.md) and [data dictionary](../docs/design/database-dictionary.md) for relationships and column meanings.
