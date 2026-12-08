# godavariwaves-dashboard
in this project creating for employee login and logout and daily update purpose and easy to handle the employee

## Database migrations and deployment

The backend uses versioned Sequelize migrations and records successful runs in `SequelizeMeta`. The frozen MySQL 8 baseline covers 33 tables, including users and roles, branches and office timings, employees, departments, designations, attendance and corrections, leave, notifications, audit logs, and settings. It creates missing tables and reconciles known legacy columns, indexes, and foreign keys. Prior migration filenames are retained for databases that already recorded them. The baseline supersedes those files.

### Release order

From a checkout of the reviewed release, configure the database environment for the intended target and run:

```bash
cd employee_dashboard-backend
npm ci
npm run build
npm run migrate
npm run db:verify
npm start
```

Use the migration and verification commands as the backend deployment pre-start step. If the host only exposes a start command, use `npm start` from the backend directory. Its `prestart` hook runs both commands and prevents the server from starting on failure. `npm run dev` uses the same gate. The migration runner uses the same database environment selection as the server, including `NODE_ENV`, `ENV_FILE`, and TLS settings. Set `SUPER_ADMIN_PASSWORD` through the deployment secrets when bootstrapping an empty database.

After the backend returns HTTP 200 from `GET /api/v1/health`, build and release the frontend with the intended backend API base URL. Verify health again and smoke-test Super Admin, Admin, and Employee sign-in and the permitted dashboard routes. Exercise employee and designation CRUD, attendance history and corrections, and leave workflows against staging before releasing to production. Compare record counts and sample existing records on a restored staging copy before and after the migration.

### Adding and operating migrations

- Add each schema or data change under `employee_dashboard-backend/database/migrations` as a new timestamped JavaScript file exporting `up(queryInterface, Sequelize)` and `down(queryInterface, Sequelize)`. Commit it with the corresponding model change. Leave applied migration files and the baseline snapshot immutable.
- Use a SQL transaction for data changes. Backfill additively before enforcing a stricter constraint. Use verified evidence for existing relationships. The designation repair accepts an unambiguous department from existing employee assignments and stops with record IDs if it cannot establish ownership.
- For MySQL DDL, prefer one atomic statement per migration and check the existing schema before retrying. Test forward and backward paths on disposable MySQL 8 and rehearse adoption on a restored copy before production. Maintain the deployment verification checks when future migrations intentionally replace baseline indexes, constraints, or columns.
- `npm run migrate:status` lists the applied and pending release migrations. `npm run db:verify` checks migration history, required tables, columns, primary keys, indexes, and foreign keys, including orphan checks on the baseline relationships. Startup also checks columns required by the current Sequelize models.
- A database-scoped MySQL advisory lock serializes migration jobs. Failed migrations log the migration name and database error, leave the failed migration unrecorded, and block startup. Data transactions roll back on failure. MySQL commits DDL independently, so the additive baseline is resumable and completed table changes remain in place. Fix the reported issue and rerun on staging first. Keep a restorable backup for recovery beyond a migration's safe rollback path.
- `npm run migrate:undo` runs `down` for the latest recorded release migration. The designation constraint has a reversible schema change. The baseline and data backfills reject destructive rollback. For those changes, retain the data and use an application rollback compatible with the migrated schema or a tested recovery plan.

Existing production data is never imported from `local_dump.sql` during deployment. Run the migration commands against the configured database only as part of an approved deployment.
