# Godavari Waves EMS — Two-Developer Collaboration & Aiven Cloud MySQL Guide

Upstream: `https://github.com/ranjurandi/godavariwaves-dashboard.git`

Fork: `https://github.com/nidigondashivani-code/godavariwaves-dashboard.git`

The API and frontend serve the Super Admin dashboard at `/super-admin`, the Admin dashboard at `/admin`, and the Employee dashboard at `/employee/dashboard`. Aiven MySQL is the live database. Use separate local MySQL data for development and tests.

---

## 1. Ownership & Strict Boundaries

| Developer | Primary Scope | Files Owned |
| :--- | :--- | :--- |
| **Friend (Admin Owner)** | Admin Dashboard UI, Departments, Role & Permissions, Employee Directory UI, Calendar & Profile UI | `src/layouts/AdminLayout/*`, `src/modules/Dashboard/pages/AdminDashboardPage.tsx`, `src/modules/Departments/*`, `src/modules/RolePermissions/*`, `src/modules/Employee/pages/ManageEmployeesPage.tsx` |
| **You (Employee Owner)** | Employee Dashboard UI (11 modules) & Employee/Shared API integration | `src/layouts/EmployeeLayout/*`, `src/modules/*/pages/Employee*.tsx`, `src/components/common/UI.tsx` |
| **Shared (Coordinate First!)** | Routing, Auth, API client, Global CSS, Backend Models/Routes | `src/App.tsx`, `src/routes/AppRoutes.tsx`, `src/api/apiClient.ts`, `src/styles/index.css`, `employee_dashboard-backend/src/*` |

### Visual & Engineering Rules (Both Developers)
1. **Admin Dashboard is the design source of truth** — never redesign Admin screens, colors, sidebar (`17rem` / `5.5rem` solid `#1E3A8A`), header (`76px` solid white), logo (`<CompanyLogo />`), or card spacing.
2. **No gradients anywhere** in newly developed Employee UI or global CSS.
3. **Never use `localStorage` as the permanent database** — all real business records live in the shared MySQL 8 database.
4. **Never commit secrets** (`.env`, `*.pem`, `*.crt`, `*.key`, `certs/` are gitignored).
5. **Never force-push (`git push --force`)** or use `git reset --hard` on shared branches.

---

## 2. Local and Live MySQL

### Restore a local schema

1. Create a new, empty MySQL 8 database on your local server. From the repository root, import [local_dump.sql](./local_dump.sql) using MySQL CLI or MySQL Workbench.

   ```powershell
   mysql --host=127.0.0.1 --port=3307 --user YOUR_LOCAL_USER --password --database YOUR_EMPTY_DB --execute "source local_dump.sql"
   ```

   The snapshot contains all 34 live table definitions, indexes, and foreign keys. It excludes application data and migration-history rows. The script creates tables and expects an empty database.

2. Copy `employee_dashboard-backend/.env.example` to `employee_dashboard-backend/.env` if you do not already have a local file. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` to the local server. For a new database, set a private `SUPER_ADMIN_PASSWORD` before the first startup. Backend startup seeds roles, permissions, settings, and the initial Super Admin.

### Check and update the live schema

Keep live settings in the hosting environment or in a private `.env.production` file. Preserve the TLS configuration and use the read-only connection and schema diagnostic before reviewing schema changes.

```powershell
$env:ENV_FILE = '.env.production'
npm.cmd --prefix employee_dashboard-backend run db:test-connection
Remove-Item Env:ENV_FILE
```

Compare live columns, indexes, and foreign keys before applying a migration. The snapshot includes the `sequelizemeta` table without its rows. An empty migration table can coexist with schema changes already applied by backend startup or standalone migrations. Apply only verified migrations that match the target schema. Refresh the snapshot from live table definitions after schema changes are applied.

---

## 3. Daily Git Workflow (Windows PowerShell Commands)

### Before Starting Any Work (Both Developers)
```powershell
Set-Location C:\path\to\godavariwaves-dashboard
git status
git fetch --all --prune
git checkout main
git pull --ff-only origin main
```

### Working on Feature Branches

Use `origin` for Rajani’s upstream repository and `fork` for the personal fork when both are configured. Push feature branches for review and open the pull request against upstream `main`. The current Render service builds the fork’s `main`.
* **Friend (Admin changes)**:
  ```powershell
  git checkout -b admin-dashboard-feature
  # ... make Admin changes, build & test ...
  git status
  git add <specific-files>
  git commit -m "feat(admin): describe change"
  git push -u origin admin-dashboard-feature
  ```
* **You (Employee changes)**:
  ```powershell
  git checkout -b employee-dashboard-feature
  # ... make Employee changes, build & test ...
  git status
  git add <specific-files>
  git commit -m "feat(employee): describe change"
  git push -u origin employee-dashboard-feature
  ```

### Pulling Your Friend's Latest Approved Changes Safely
If you have uncommitted local edits:
```powershell
git stash push -u -m "wip-before-pull"
git fetch --all --prune
git checkout main
git pull --ff-only origin main
git checkout employee-dashboard-feature
git merge main
git stash pop
```
If merge conflicts occur in shared files (`App.tsx`, `AppRoutes.tsx`, `apiClient.ts`, `index.css`):
* Inspect every conflict marker carefully (`<<<<<<<`, `=======`, `>>>>>>>`).
* Preserve **both** Admin routes/styles and Employee routes/styles.
* Never blindly choose `--ours` or `--theirs`.
* Run both frontend and backend builds before committing the merge.

---

## 4. Running & Testing Locally (Windows PowerShell)

### Install Dependencies (First Time or After `package.json` Changes)
```powershell
npm.cmd --prefix employee_dashboard-backend install
npm.cmd --prefix employee_dashboard-frontend install
```

### Start Backend & Frontend (Two Separate PowerShell Terminals)

```powershell
# Terminal 1 — Express and local MySQL
$env:ENV_FILE = '.env'
$env:PORT = '5002'
npm.cmd --prefix employee_dashboard-backend run dev

# Terminal 2 — React + Vite
$env:VITE_API_BASE_URL = 'http://localhost:5002/api/v1'
$env:VITE_SOCKET_URL = 'http://localhost:5002'
npm.cmd --prefix employee_dashboard-frontend run dev
```

### Build & Verification Commands
```powershell
# 1. Test Aiven Cloud MySQL connection & read-only schema check
npm.cmd --prefix employee_dashboard-backend run db:test-connection

# 2. Verify backend TypeScript compilation
npm.cmd --prefix employee_dashboard-backend run build

# 3. Verify frontend TypeScript & Vite production build
npm.cmd --prefix employee_dashboard-frontend run build

# 4. Run the API verification suite against a disposable local database
# The script can create and modify test records.
npm.cmd --prefix employee_dashboard-backend run verify
```
