import dotenv from 'dotenv';
import path from 'path';

const envFile = process.env.ENV_FILE || (process.env.NODE_ENV === 'production' ? '.env.production' : '.env');
dotenv.config({ path: path.resolve(__dirname, '..', envFile), override: true });

import { Op } from 'sequelize';
import type { Transaction } from 'sequelize';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sequelize = require('../src/config/db.config').default;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { initializeDatabase } = require('../src/database');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const models = require('../src/models');
const {
  Announcement,
  Attendance,
  AttendanceCorrection,
  AttendanceLog,
  AuditLog,
  CalendarEvent,
  Department,
  Employee,
  EmployeeHistory,
  LeaveBalance,
  LeaveConflict,
  LeaveRequest,
  Notification,
  PerformanceReview,
  ProfileUpdateRequest,
  Role,
  Task,
  TaskAssignment,
  TaskUpdate,
  TeamMember,
  User,
  WorkUpdate,
} = models;
import { ROLES } from '../src/constants/roles.constants';

async function resetToAdminOnly() {
  await initializeDatabase();

  const adminRole = await Role.findOne({ where: { name: ROLES.ADMIN } });
  if (!adminRole) {
    throw new Error('Admin role not found.');
  }

  let adminUser = await User.findOne({ where: { email: 'admin@godavariwaves.com' } });
  if (!adminUser) {
    adminUser = await User.findOne({ where: { role_id: adminRole.id }, order: [['id', 'ASC']] });
  }
  if (!adminUser) {
    throw new Error('Admin user not found after initializeDatabase.');
  }

  const adminEmployee = await Employee.findOne({ where: { user_id: adminUser.id } });

  await sequelize.transaction(async (t: Transaction) => {
    // Clear transactional / operational tables completely (child-to-parent order)
    await LeaveConflict.destroy({ where: {}, transaction: t });
    await LeaveRequest.destroy({ where: {}, transaction: t });
    await LeaveBalance.destroy({ where: {}, transaction: t });

    await AttendanceCorrection.destroy({ where: {}, transaction: t });
    await AttendanceLog.destroy({ where: {}, transaction: t });
    await Attendance.destroy({ where: {}, transaction: t });

    await TaskUpdate.destroy({ where: {}, transaction: t });
    await TaskAssignment.destroy({ where: {}, transaction: t });
    await Task.destroy({ where: {}, transaction: t });

    await WorkUpdate.destroy({ where: {}, transaction: t });
    await PerformanceReview.destroy({ where: {}, transaction: t });
    await ProfileUpdateRequest.destroy({ where: {}, transaction: t });

    await TeamMember.destroy({ where: {}, transaction: t });
    await Notification.destroy({ where: {}, transaction: t });
    await AuditLog.destroy({ where: {}, transaction: t });
    await EmployeeHistory.destroy({ where: {}, transaction: t });
    await Announcement.destroy({ where: {}, transaction: t });
    await CalendarEvent.destroy({ where: {}, transaction: t });

    // Remove all non-admin employees (including soft-deleted records)
    await Employee.destroy({
      where: adminEmployee ? { id: { [Op.ne]: adminEmployee.id } } : {},
      force: true,
      transaction: t,
    });

    // Remove all non-admin users
    await User.destroy({
      where: { id: { [Op.ne]: adminUser!.id } },
      transaction: t,
    });

    // Ensure Admin user & employee profile are Active
    await User.update(
      { is_active: true, dashboard_access: 'both', role_id: adminRole.id },
      { where: { id: adminUser!.id }, transaction: t }
    );
    if (adminEmployee) {
      await Employee.update(
        { employment_status: 'Active', is_deleted: false, deleted_at: null, reporting_manager_id: null },
        { where: { id: adminEmployee.id }, transaction: t }
      );
    }

    await Department.update({ active_projects_count: 0 }, { where: {}, transaction: t });
  });

  const remaining = {
    env: envFile,
    users: await User.findAll({ attributes: ['id', 'email', 'role_id', 'dashboard_access', 'is_active'] }),
    employees: await Employee.findAll({ attributes: ['id', 'user_id', 'employee_code', 'full_name', 'company_email', 'employment_status'] }),
    counts: {
      attendance: await Attendance.count(),
      leaves: await LeaveRequest.count(),
      leaveBalances: await LeaveBalance.count(),
      workUpdates: await WorkUpdate.count(),
      tasks: await Task.count(),
      notifications: await Notification.count(),
      auditLogs: await AuditLog.count(),
    },
  };

  console.log('DATABASE RESET TO ADMIN-ONLY COMPLETE:', JSON.stringify(remaining));
  process.exit(0);
}

resetToAdminOnly().catch((err) => {
  console.error('Reset failed:', err);
  process.exit(1);
});
