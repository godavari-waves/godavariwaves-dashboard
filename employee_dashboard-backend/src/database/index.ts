import { Op, QueryTypes } from 'sequelize';
import sequelize from '../config/db.config';
import envConfig from '../config/env.config';
import {
  initAllModels,
  Role,
  Permission,
  RolePermission,
  Department,
  Designation,
  User,
  Employee,
  Team,
  TeamMember,
  TeamLeaveRule,
  LeaveType,
  LeaveBalance,
  Holiday,
  CalendarEvent,
  Announcement,
  Setting,
  EmployeeHistory,
  Branch,
  BranchTiming,
  EmployeeTransfer,
} from '../models';
import { ROLES } from '../constants/roles.constants';
import { PERMISSIONS } from '../constants/permissions.constants';
import { hashPassword } from '../utils/password.util';
import { logger } from '../utils/logger.util';
import { validateStrongPassword } from '../validators/employee.validator';

const getId = (model: any): number => {
  if (!model) return 0;
  return model.getDataValue ? model.getDataValue('id') : model.id;
};

const getOrCreate = async (model: any, where: any, defaults: any) => {
  let record = await model.findOne({ where });
  if (!record) {
    try {
      record = await model.create({ ...defaults, ...where });
    } catch (err: any) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        record = await model.findOne({ where });
      } else {
        throw err;
      }
    }
  }
  return record;
};

/**
 * Idempotent seed helper aligned with existing Admin Dashboard departments,
 * designations, roles, and admin email without overwriting existing records.
 */
export const seedDefaultData = async (): Promise<void> => {
  const currentYear = new Date().getFullYear();

  // 1. Seed Roles (Super Admin, Admin, HR, Manager, Employee)
  const roleSeeds = [
    { name: ROLES.SUPER_ADMIN, description: 'Enterprise Super Admin overseeing all branches, admins, and governance' },
    { name: ROLES.ADMIN, description: 'Branch administrator and HRMS control' },
    { name: ROLES.HR, description: 'Human Resources management and approvals' },
    { name: ROLES.MANAGER, description: 'Department/Team manager' },
    { name: ROLES.EMPLOYEE, description: 'Standard employee dashboard access' },
  ];
  const roleMap = new Map<string, Role>();
  for (const r of roleSeeds) {
    const role = await getOrCreate(Role, { name: r.name }, r);
    roleMap.set(r.name, role);
  }

  // 2. Seed Permissions
  const permList = Object.values(PERMISSIONS);
  const permMap = new Map<string, Permission>();
  for (const permName of permList) {
    const perm = await getOrCreate(
      Permission,
      { name: permName },
      {
        name: permName,
        module: permName.split('_').slice(-1)[0] || 'general',
        description: permName,
      }
    );
    permMap.set(permName, perm);
  }

  const superAdminRole = roleMap.get(ROLES.SUPER_ADMIN)!;
  const adminRole = roleMap.get(ROLES.ADMIN)!;
  const hrRole = roleMap.get(ROLES.HR)!;
  const employeeRole = roleMap.get(ROLES.EMPLOYEE)!;

  for (const perm of permMap.values()) {
    await getOrCreate(
      RolePermission,
      { role_id: getId(superAdminRole), permission_id: getId(perm) },
      { role_id: getId(superAdminRole), permission_id: getId(perm) }
    );
    await getOrCreate(
      RolePermission,
      { role_id: getId(adminRole), permission_id: getId(perm) },
      { role_id: getId(adminRole), permission_id: getId(perm) }
    );
  }

  const employeePerms = [
    PERMISSIONS.VIEW_EMPLOYEE_DASHBOARD,
    PERMISSIONS.CLOCK_ATTENDANCE,
    PERMISSIONS.REQUEST_ATTENDANCE_CORRECTION,
    PERMISSIONS.APPLY_LEAVE,
    PERMISSIONS.SUBMIT_WORK_UPDATE,
    PERMISSIONS.UPDATE_OWN_TASKS,
    PERMISSIONS.REQUEST_PROFILE_UPDATE,
    PERMISSIONS.VIEW_OWN_HISTORY,
  ];
  for (const pName of employeePerms) {
    const perm = permMap.get(pName);
    if (perm) {
      await getOrCreate(
        RolePermission,
        { role_id: getId(employeeRole), permission_id: getId(perm) },
        { role_id: getId(employeeRole), permission_id: getId(perm) }
      );
    }
  }

  const alreadySeededCatalog = Boolean(
    await Setting.findOne({ where: { key: 'initial_catalog_seeded_v1', value: 'true' } })
  );

  // 3. Seed 4 Core Departments aligned exactly with Admin Frontend (DEPARTMENTS)
  const deptSeeds = [
    {
      name: 'Software Development',
      code: 'SWD',
      description: 'Engineers core enterprise systems, cloud platforms, and product deliverables.',
      monthly_target: '12 Product Sprints & Releases',
      active_projects_count: 0,
    },
    {
      name: 'Digital Marketing',
      code: 'DMK',
      description: 'SEO, social media, content strategy, and brand creative.',
      monthly_target: 'Campaign ROI & Lead Growth',
      active_projects_count: 0,
    },
    {
      name: 'Sales',
      code: 'SLS',
      description: 'Client acquisition, enterprise partnerships, and account growth.',
      monthly_target: 'Quarterly Revenue Pipeline',
      active_projects_count: 0,
    },
    {
      name: 'Administration',
      code: 'ADM',
      description: 'Operations, HR compliance, facilities, and corporate governance.',
      monthly_target: '100% Compliance & Workforce Operations',
      active_projects_count: 0,
    },
  ];
  const deptMap = new Map<string, Department>();
  if (!alreadySeededCatalog) {
    for (const d of deptSeeds) {
      const dept = await getOrCreate(Department, { name: d.name }, d);
      deptMap.set(d.name, dept);
      // Ensure a primary department Team exists for multiple Team Leads & Leave Rules
      await getOrCreate(
        Team,
        { code: `DEPT-${d.code}` },
        {
          name: `${d.name} Team`,
          code: `DEPT-${d.code}`,
          department_id: getId(dept),
          description: `Primary team for ${d.name}`,
          status: 'Active',
        }
      );
    }
  } else {
    const existingDepts = await Department.findAll();
    for (const d of existingDepts) {
      deptMap.set(d.name, d);
    }
  }

  // 4. Seed Designations aligned exactly with Admin Frontend (DESIGNATIONS_BY_DEPARTMENT)
  const designationsByDept: Record<string, string[]> = {
    'Software Development': [
      'Intern',
      'Junior Developer',
      'Software Engineer',
      'Senior Software Engineer',
      'Team Lead',
    ],
    'Digital Marketing': [
      'SEO Executive',
      'Social Media Executive',
      'Content Writer',
      'Graphic Designer',
    ],
    Sales: ['Sales Executive', 'Senior Sales Executive', 'Sales Manager'],
    Administration: ['Administrator', 'Office Executive', 'Operations Coordinator'],
  };

  if (!alreadySeededCatalog) {
    for (const [deptName, titles] of Object.entries(designationsByDept)) {
      const dept = deptMap.get(deptName);
      if (!dept) continue;
      for (const title of titles) {
        await getOrCreate(
          Designation,
          { title, department_id: getId(dept) },
          { title, department_id: getId(dept), status: 'Active' }
        );
      }
    }
  }

  // 5. Seed Leave Types (Monthly Company Policy: 1 Casual/mo, 2 Sick/mo, Unlimited Emergency)
  const leaveTypeSeeds = [
    {
      name: 'Casual Leave',
      code: 'CL',
      default_days_per_year: 12,
      carry_forward_allowed: false,
      requires_attachment: false,
      description: '1 leave per month (resets monthly)',
    },
    {
      name: 'Sick Leave',
      code: 'SL',
      default_days_per_year: 24,
      carry_forward_allowed: false,
      requires_attachment: false,
      description: '2 leaves per month (resets monthly)',
    },
    {
      name: 'Emergency Leave',
      code: 'EL',
      default_days_per_year: 0,
      carry_forward_allowed: false,
      requires_attachment: false,
      description: 'Unlimited emergency leave (Admin approval required)',
    },
  ];
  const leaveTypes: LeaveType[] = [];
  if (!alreadySeededCatalog) {
    for (const lt of leaveTypeSeeds) {
      const record = await getOrCreate(LeaveType, { code: lt.code }, lt);
      leaveTypes.push(record);
    }
  }

  // 6. Seed Default Settings
  const settingSeeds = [
    { key: 'office_start_time', value: envConfig.officePolicy.startTime, group: 'office_policy', description: 'Standard shift start time (HH:mm)' },
    { key: 'grace_period_minutes', value: String(envConfig.officePolicy.gracePeriodMinutes), group: 'office_policy', description: 'Allowed late grace period in minutes' },
    { key: 'late_threshold_time', value: envConfig.officePolicy.lateThresholdTime, group: 'office_policy', description: 'Time after which check-in is marked Late' },
    { key: 'office_end_time', value: envConfig.officePolicy.endTime, group: 'office_policy', description: 'Standard shift end time (HH:mm)' },
    { key: 'half_day_hours', value: '4', group: 'office_policy', description: 'Minimum working hours before Half Day' },
    { key: 'weekend_days', value: '[0,6]', group: 'leave_policy', description: 'Weekend weekday indexes (0=Sun, 6=Sat)' },
    { key: 'company_name', value: 'Godavari Wave Technologies Pvt. Ltd.', group: 'company', description: 'Official company name' },
  ];
  for (const s of settingSeeds) {
    await getOrCreate(Setting, { key: s.key }, s);
  }

  // 2.5 Ensure Default Branch & Branch Timing exist cleanly
  let defaultBranch = await Branch.findOne({ where: { is_default: true }, order: [['id', 'ASC']] });
  if (!defaultBranch) {
    defaultBranch = await Branch.findOne({ order: [['id', 'ASC']] });
  }
  if (!defaultBranch && !alreadySeededCatalog) {
    defaultBranch = await Branch.create({
      branch_code: 'HYD-01',
      name: 'Hyderabad Branch (Head Office)',
      office_location: 'Head Office - Hyderabad',
      city: 'Hyderabad',
      state: 'Telangana',
      country: 'India',
      timezone: 'Asia/Kolkata',
      is_default: true,
      status: 'Active',
    });
  }
  if (defaultBranch) {
    await getOrCreate(
      BranchTiming,
    { branch_id: getId(defaultBranch) },
    {
      branch_id: getId(defaultBranch),
      office_start_time: envConfig.officePolicy.startTime,
      office_end_time: envConfig.officePolicy.endTime,
      morning_clock_in_start: '09:00',
      morning_clock_in_end: envConfig.officePolicy.startTime,
      morning_clock_out_start: '13:00',
      morning_clock_out_end: '13:30',
      afternoon_clock_in_start: '14:00',
      afternoon_clock_in_end: '14:15',
      afternoon_clock_out_start: '18:00',
      afternoon_clock_out_end: envConfig.officePolicy.endTime,
      grace_period_minutes: envConfig.officePolicy.gracePeriodMinutes,
      late_mark_time: envConfig.officePolicy.lateThresholdTime,
      half_day_hours: 4.5,
      full_day_hours: 9.0,
      half_day_time: '14:00',
      absent_time: '11:00',
      weekend_days: '[0,6]',
      holiday_rules: 'Company and branch holidays excluded from absent and leave days',
      attendance_rules: JSON.stringify({
        autoAbsentEnabled: true,
        mandatoryWorkUpdateOnLogout: true,
        allowOvertime: false,
      }),
    }
    );
  }

  // 7a. Seed Super Admin account ONLY if none exists
  const existingSuperAdmins = await User.findAll({ where: { role_id: getId(superAdminRole) } });
  if (existingSuperAdmins.length > 1) {
    throw new Error('More than one Super Admin account exists. Resolve duplicate Super Admin accounts before starting the server.');
  }
  if (existingSuperAdmins.length === 1) {
    await existingSuperAdmins[0].update({ super_admin_slot: 1 });
  } else {
    if (!envConfig.superAdmin.password) {
      throw new Error('Set SUPER_ADMIN_PASSWORD in the backend environment before initializing the first Super Admin account.');
    }
    const superAdminPasswordError = validateStrongPassword(envConfig.superAdmin.password);
    if (superAdminPasswordError) {
      throw new Error(`SUPER_ADMIN_PASSWORD is invalid: ${superAdminPasswordError}`);
    }
    await User.create({
      email: envConfig.superAdmin.email.trim().toLowerCase(),
      password_hash: await hashPassword(envConfig.superAdmin.password),
      role_id: getId(superAdminRole),
      dashboard_access: 'admin',
      branch_id: null,
      is_active: true,
      super_admin_slot: 1,
    });
  }

  // 7b. Backfill existing Admins, Employees, Departments, Designations into default Branch cleanly
  if (defaultBranch) {
    const defaultBranchId = getId(defaultBranch);
  await User.update(
    { branch_id: defaultBranchId },
    { where: { role_id: { [Op.in]: [getId(adminRole), getId(hrRole)] }, branch_id: null } }
  );
  const primaryAdmin =
    (await User.findOne({ where: { email: 'admin@godavariwaves.com' } })) ||
    (await User.findOne({ where: { role_id: getId(adminRole), branch_id: defaultBranchId }, order: [['id', 'ASC']] }));
  const primaryAdminEmp = primaryAdmin
    ? await Employee.findOne({ where: { user_id: getId(primaryAdmin), is_deleted: false } })
    : null;

  // Keep conflicting legacy departments so their existing references remain valid.
  await sequelize.query(
    `UPDATE departments AS candidate
     LEFT JOIN departments AS conflict
       ON (conflict.branch_id = :branchId OR (conflict.branch_id IS NULL AND conflict.id < candidate.id))
       AND (conflict.name = candidate.name OR conflict.code = candidate.code)
     SET candidate.branch_id = :branchId, candidate.updatedAt = CURRENT_TIMESTAMP
     WHERE candidate.branch_id IS NULL AND conflict.id IS NULL`,
    { replacements: { branchId: defaultBranchId } }
  );
  await sequelize.query(
    `UPDATE designations AS designation
     JOIN departments AS department ON department.id = designation.department_id
     SET designation.branch_id = department.branch_id, designation.updatedAt = CURRENT_TIMESTAMP
     WHERE designation.branch_id IS NULL AND department.branch_id = :branchId`,
    { replacements: { branchId: defaultBranchId } }
  );
  await Employee.update(
    {
      branch_id: defaultBranchId,
      office_location: defaultBranch.office_location,
      timezone: defaultBranch.timezone,
    },
    { where: { branch_id: null } }
  );
  if (primaryAdmin) {
    await Employee.update(
      { admin_id: getId(primaryAdmin) },
      { where: { admin_id: null } }
    );
  }
  if (primaryAdminEmp) {
    await Employee.update(
      {
        reporting_manager_id: getId(primaryAdminEmp),
        reporting_manager_name: primaryAdminEmp.full_name,
      },
      {
        where: {
          reporting_manager_id: null,
          id: { [Op.ne]: getId(primaryAdminEmp) },
        },
      }
    );
  }
  }

  // 8. Seed Default Team Leave Rules & Holidays only on initial catalog seed
  if (!alreadySeededCatalog) {
    const swTeam = await Team.findOne({ where: { code: 'DEPT-SWD' } });
    if (swTeam) {
      await getOrCreate(
        TeamLeaveRule,
        { team_id: getId(swTeam) },
        {
          team_id: getId(swTeam),
          max_concurrent_leaves: 1,
          min_workforce_percentage: 75,
          rule_scope: 'Team',
          department_id: deptMap.get('Software Development') ? getId(deptMap.get('Software Development')) : null,
          allow_admin_override: true,
          status: 'Active',
        }
      );
    }

    const holidayCount = await Holiday.count();
    if (holidayCount === 0) {
      await Holiday.bulkCreate([
        { name: 'Republic Day', date: `${currentYear}-01-26`, type: 'National', description: 'Indian Republic Day', is_optional: false, year: currentYear },
        { name: 'Independence Day', date: `${currentYear}-08-15`, type: 'National', description: 'Indian Independence Day', is_optional: false, year: currentYear },
        { name: 'Gandhi Jayanti', date: `${currentYear}-10-02`, type: 'National', description: 'Birth anniversary of Mahatma Gandhi', is_optional: false, year: currentYear },
        { name: 'Diwali Festival', date: `${currentYear}-11-08`, type: 'Festival', description: 'Festival of Lights', is_optional: false, year: currentYear },
        { name: 'Christmas Day', date: `${currentYear}-12-25`, type: 'Festival', description: 'Christmas celebration', is_optional: false, year: currentYear },
      ]);
    }

    await getOrCreate(
      Setting,
      { key: 'initial_catalog_seeded_v1' },
      {
        key: 'initial_catalog_seeded_v1',
        value: 'true',
        group: 'system',
        description: 'Tracks initial catalog seed so deleted items never reappear',
      }
    );
  }

  // Keep references to unused imports clean for downstream callers
  void LeaveBalance;
  void TeamMember;
  void CalendarEvent;
  void Announcement;
  void EmployeeHistory;
  void EmployeeTransfer;
};

const verifyModelColumns = async (): Promise<void> => {
  const columns = await sequelize.query<{ tableName: string; columnName: string }>(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName
     FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`,
    { type: QueryTypes.SELECT }
  );
  const available = new Set(columns.map(({ tableName, columnName }) => `${tableName}.${columnName}`));
  const missing = Object.values(sequelize.models).flatMap((model) =>
    Object.entries(model.getAttributes())
      .map(([name, attribute]) => `${model.getTableName()}.${attribute.field || name}`)
      .filter((column) => !available.has(column))
  );
  if (missing.length) throw new Error(`Missing database columns for Sequelize models: ${missing.join(', ')}`);
};

/** Connect and verify the migrated schema before initializing reference records. */
export const initializeDatabase = async (): Promise<void> => {
  initAllModels(sequelize);
  await sequelize.authenticate();
  logger.info(
    `Connected to existing MySQL 8 database: ${envConfig.db.name} (${envConfig.db.host}:${envConfig.db.port})`
  );
  // Apply only safe, additive compatibility migrations before validating the model schema.
  // Safe sync: alter:false, force:false — only creates missing tables, never drops or alters existing data
  await sequelize.sync({ alter: false, force: false });
  // Safe additive column migration for attendance.late_duration
  try {
    const [cols] = await sequelize.query("SHOW COLUMNS FROM attendance LIKE 'late_duration'");
    if (Array.isArray(cols) && cols.length === 0) {
      await sequelize.query(
        "ALTER TABLE attendance ADD COLUMN late_duration VARCHAR(64) NOT NULL DEFAULT '0 Minutes' AFTER late_minutes"
      );
      logger.info('Added attendance.late_duration column cleanly.');
    }
  } catch (err) {
    logger.warn('Could not verify/add attendance.late_duration column:', err);
  }
  // Safe additive column migrations for leave_balances monthly tracking fields
  const leaveBalanceMigrations: Array<{ column: string; ddl: string }> = [
    { column: 'month', ddl: 'ALTER TABLE leave_balances ADD COLUMN month INT NOT NULL DEFAULT 1 AFTER year' },
    { column: 'monthly_casual_used', ddl: 'ALTER TABLE leave_balances ADD COLUMN monthly_casual_used DECIMAL(5,1) NOT NULL DEFAULT 0 AFTER remaining_days' },
    { column: 'monthly_sick_used', ddl: 'ALTER TABLE leave_balances ADD COLUMN monthly_sick_used DECIMAL(5,1) NOT NULL DEFAULT 0 AFTER monthly_casual_used' },
    { column: 'emergency_leave_used', ddl: 'ALTER TABLE leave_balances ADD COLUMN emergency_leave_used DECIMAL(5,1) NOT NULL DEFAULT 0 AFTER monthly_sick_used' },
    { column: 'total_leave_balance', ddl: 'ALTER TABLE leave_balances ADD COLUMN total_leave_balance DECIMAL(5,1) NOT NULL DEFAULT 0 AFTER emergency_leave_used' },
  ];
  for (const m of leaveBalanceMigrations) {
    try {
      const [cols] = await sequelize.query(`SHOW COLUMNS FROM leave_balances LIKE '${m.column}'`);
      if (Array.isArray(cols) && cols.length === 0) {
        await sequelize.query(m.ddl);
        logger.info(`Added leave_balances.${m.column} column cleanly.`);
      }
    } catch (err) {
      logger.warn(`Could not verify/add leave_balances.${m.column} column:`, err);
    }
  }
  // Safe additive column migration for users.active_session_id (single-session enforcement)
  try {
    const [cols] = await sequelize.query("SHOW COLUMNS FROM users LIKE 'active_session_id'");
    if (Array.isArray(cols) && cols.length === 0) {
      await sequelize.query(
        'ALTER TABLE users ADD COLUMN active_session_id VARCHAR(64) NULL AFTER last_login_at'
      );
      logger.info('Added users.active_session_id column cleanly.');
    }
  } catch (err) {
    logger.warn('Could not verify/add users.active_session_id column:', err);
  }

  // Safe additive column migrations for Enterprise Multi-Branch Hierarchy
  const multiBranchColumnMigrations: Array<{ table: string; column: string; ddl: string }> = [
    { table: 'attendance', column: 'afternoon_clock_in', ddl: 'ALTER TABLE attendance ADD COLUMN afternoon_clock_in DATETIME NULL' },
    { table: 'attendance', column: 'afternoon_clock_out', ddl: 'ALTER TABLE attendance ADD COLUMN afternoon_clock_out DATETIME NULL' },
    { table: 'attendance', column: 'four_punch_day', ddl: 'ALTER TABLE attendance ADD COLUMN four_punch_day TINYINT(1) NOT NULL DEFAULT 0' },
    { table: 'attendance', column: 'morning_session_seconds', ddl: 'ALTER TABLE attendance ADD COLUMN morning_session_seconds INT UNSIGNED NULL' },
    { table: 'attendance', column: 'afternoon_session_seconds', ddl: 'ALTER TABLE attendance ADD COLUMN afternoon_session_seconds INT UNSIGNED NULL' },
    { table: 'users', column: 'branch_id', ddl: 'ALTER TABLE users ADD COLUMN branch_id INT NULL AFTER role_id' },
    { table: 'users', column: 'created_by_user_id', ddl: 'ALTER TABLE users ADD COLUMN created_by_user_id INT NULL AFTER branch_id' },
    { table: 'employees', column: 'branch_id', ddl: 'ALTER TABLE employees ADD COLUMN branch_id INT NULL AFTER reporting_manager_id' },
    { table: 'employees', column: 'admin_id', ddl: 'ALTER TABLE employees ADD COLUMN admin_id INT NULL AFTER branch_id' },
    { table: 'employees', column: 'reporting_manager_name', ddl: 'ALTER TABLE employees ADD COLUMN reporting_manager_name VARCHAR(160) NULL AFTER reporting_manager_id' },
    { table: 'employees', column: 'office_location', ddl: 'ALTER TABLE employees ADD COLUMN office_location VARCHAR(200) NULL AFTER admin_id' },
    { table: 'employees', column: 'timezone', ddl: 'ALTER TABLE employees ADD COLUMN timezone VARCHAR(64) NULL AFTER office_location' },
    { table: 'departments', column: 'branch_id', ddl: 'ALTER TABLE departments ADD COLUMN branch_id INT NULL AFTER id' },
    { table: 'departments', column: 'created_by_user_id', ddl: 'ALTER TABLE departments ADD COLUMN created_by_user_id INT NULL AFTER branch_id' },
    { table: 'designations', column: 'branch_id', ddl: 'ALTER TABLE designations ADD COLUMN branch_id INT NULL AFTER id' },
    { table: 'designations', column: 'created_by_user_id', ddl: 'ALTER TABLE designations ADD COLUMN created_by_user_id INT NULL AFTER branch_id' },
    { table: 'holidays', column: 'branch_id', ddl: 'ALTER TABLE holidays ADD COLUMN branch_id INT NULL AFTER id' },
    { table: 'audit_logs', column: 'activity_id', ddl: 'ALTER TABLE audit_logs ADD COLUMN activity_id VARCHAR(48) NULL AFTER id' },
    { table: 'audit_logs', column: 'admin_name', ddl: 'ALTER TABLE audit_logs ADD COLUMN admin_name VARCHAR(150) NULL AFTER user_id' },
    { table: 'audit_logs', column: 'branch_id', ddl: 'ALTER TABLE audit_logs ADD COLUMN branch_id INT NULL AFTER admin_name' },
    { table: 'audit_logs', column: 'branch_name', ddl: 'ALTER TABLE audit_logs ADD COLUMN branch_name VARCHAR(150) NULL AFTER branch_id' },
    { table: 'audit_logs', column: 'office_location', ddl: 'ALTER TABLE audit_logs ADD COLUMN office_location VARCHAR(200) NULL AFTER branch_name' },
    { table: 'audit_logs', column: 'module', ddl: 'ALTER TABLE audit_logs ADD COLUMN module VARCHAR(80) NULL AFTER office_location' },
    { table: 'audit_logs', column: 'affected_record', ddl: 'ALTER TABLE audit_logs ADD COLUMN affected_record VARCHAR(200) NULL AFTER entity_id' },
    { table: 'audit_logs', column: 'status', ddl: "ALTER TABLE audit_logs ADD COLUMN status VARCHAR(40) NULL DEFAULT 'Success' AFTER new_values" },
    { table: 'audit_logs', column: 'reason', ddl: 'ALTER TABLE audit_logs ADD COLUMN reason VARCHAR(300) NULL AFTER status' },
  ];
  for (const m of multiBranchColumnMigrations) {
    try {
      const [cols] = await sequelize.query(`SHOW COLUMNS FROM \`${m.table}\` LIKE '${m.column}'`);
      if (Array.isArray(cols) && cols.length === 0) {
        await sequelize.query(m.ddl);
        logger.info(`Added ${m.table}.${m.column} column cleanly.`);
      }
    } catch (err) {
      logger.warn(`Could not verify/add ${m.table}.${m.column} column:`, err);
    }
  }

  // Replace global unique indexes on departments.name / departments.code / holidays.date with branch-aware uniqueness
  try {
    const [deptIdxRows] = await sequelize.query("SHOW INDEX FROM departments WHERE Non_unique = 0 AND Key_name <> 'PRIMARY'");
    const deptIndexes = new Set((deptIdxRows as Array<{ Key_name: string }>).map((r) => r.Key_name));
    if (deptIndexes.has('name')) {
      await sequelize.query('ALTER TABLE departments DROP INDEX `name`');
    }
    if (deptIndexes.has('code')) {
      await sequelize.query('ALTER TABLE departments DROP INDEX `code`');
    }
    if (!deptIndexes.has('uniq_dept_branch_name')) {
      await sequelize.query('CREATE UNIQUE INDEX uniq_dept_branch_name ON departments (branch_id, name)');
    }
    if (!deptIndexes.has('uniq_dept_branch_code')) {
      await sequelize.query('CREATE UNIQUE INDEX uniq_dept_branch_code ON departments (branch_id, code)');
    }
  } catch (err) {
    logger.warn('Could not update branch-aware department unique indexes:', err);
  }
  try {
    const [holIdxRows] = await sequelize.query("SHOW INDEX FROM holidays WHERE Non_unique = 0 AND Key_name <> 'PRIMARY'");
    const holIndexes = new Set((holIdxRows as Array<{ Key_name: string }>).map((r) => r.Key_name));
    if (holIndexes.has('date')) {
      await sequelize.query('ALTER TABLE holidays DROP INDEX `date`');
    }
  } catch (err) {
    logger.warn('Could not update branch-aware holiday unique indexes:', err);
  }

  const { assertMigrationsCurrent } = require('../../database/migrate.js') as {
    assertMigrationsCurrent: (db: typeof sequelize) => Promise<void>;
  };
  await assertMigrationsCurrent(sequelize);
  await verifyModelColumns();
  logger.info('Sequelize models verified against MySQL 8.');
  await seedDefaultData();
  logger.info('Default reference records verified without overwriting existing data.');
};

export default { initialize