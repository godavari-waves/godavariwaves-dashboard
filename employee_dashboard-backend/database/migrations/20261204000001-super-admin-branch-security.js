'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tableNames = await queryInterface.showAllTables();
    const hasTable = (name) =>
      tableNames.some((table) => String(typeof table === 'object' ? table.tableName : table).toLowerCase() === name);
    const addColumnIfMissing = async (table, name, definition) => {
      if (!hasTable(table)) return;
      const description = await queryInterface.describeTable(table);
      if (!description[name]) await queryInterface.addColumn(table, name, definition);
    };

    if (!hasTable('branches')) {
      await queryInterface.createTable('branches', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        branch_code: { type: Sequelize.STRING(30), allowNull: false, unique: true },
        name: { type: Sequelize.STRING(150), allowNull: false, unique: true },
        office_location: { type: Sequelize.STRING(200), allowNull: false },
        city: { type: Sequelize.STRING(100), allowNull: false },
        state: { type: Sequelize.STRING(100), allowNull: false },
        country: { type: Sequelize.STRING(100), allowNull: false, defaultValue: 'India' },
        timezone: { type: Sequelize.STRING(64), allowNull: false, defaultValue: 'Asia/Kolkata' },
        is_default: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        status: { type: Sequelize.ENUM('Active', 'Inactive'), allowNull: false, defaultValue: 'Active' },
        created_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
        createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      });
    }

    if (!hasTable('branch_timings')) {
      await queryInterface.createTable('branch_timings', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        branch_id: { type: Sequelize.INTEGER, allowNull: false, unique: true },
        office_start_time: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '09:30' },
        office_end_time: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '18:30' },
        morning_clock_in_start: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '09:00' },
        morning_clock_in_end: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '09:30' },
        morning_clock_out_start: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '13:00' },
        morning_clock_out_end: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '13:30' },
        afternoon_clock_in_start: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '14:00' },
        afternoon_clock_in_end: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '14:15' },
        afternoon_clock_out_start: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '18:00' },
        afternoon_clock_out_end: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '18:30' },
        grace_period_minutes: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 15 },
        late_mark_time: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '09:45' },
        half_day_hours: { type: Sequelize.DECIMAL(4, 1), allowNull: false, defaultValue: 4.5 },
        full_day_hours: { type: Sequelize.DECIMAL(4, 1), allowNull: false, defaultValue: 9.0 },
        half_day_time: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '14:00' },
        absent_time: { type: Sequelize.STRING(10), allowNull: false, defaultValue: '11:00' },
        weekend_days: { type: Sequelize.STRING(50), allowNull: false, defaultValue: '[0,6]' },
        holiday_rules: { type: Sequelize.TEXT, allowNull: true },
        attendance_rules: { type: Sequelize.TEXT, allowNull: true },
        updated_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
        createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      });
    }

    if (!hasTable('employee_transfers')) {
      await queryInterface.createTable('employee_transfers', {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
        employee_id: { type: Sequelize.BIGINT, allowNull: false },
        from_branch_id: { type: Sequelize.INTEGER, allowNull: true },
        to_branch_id: { type: Sequelize.INTEGER, allowNull: false },
        from_admin_user_id: { type: Sequelize.INTEGER, allowNull: true },
        to_admin_user_id: { type: Sequelize.INTEGER, allowNull: true },
        from_reporting_manager_id: { type: Sequelize.BIGINT, allowNull: true },
        to_reporting_manager_id: { type: Sequelize.BIGINT, allowNull: true },
        from_department_id: { type: Sequelize.INTEGER, allowNull: true },
        to_department_id: { type: Sequelize.INTEGER, allowNull: true },
        reason: { type: Sequelize.STRING(500), allowNull: true },
        effective_date: { type: Sequelize.DATEONLY, allowNull: false },
        transferred_by: { type: Sequelize.INTEGER, allowNull: false },
        createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      });
    }

    for (const [table, name, definition] of [
      ['users', 'branch_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['users', 'created_by_user_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['users', 'must_change_password', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false }],
      ['users', 'is_locked', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false }],
      ['users', 'locked_at', { type: Sequelize.DATE, allowNull: true }],
      ['users', 'lock_reason', { type: Sequelize.STRING(300), allowNull: true }],
      ['users', 'super_admin_slot', { type: Sequelize.TINYINT, allowNull: true }],
      ['employees', 'branch_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['employees', 'admin_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['employees', 'office_location', { type: Sequelize.STRING(200), allowNull: true }],
      ['employees', 'timezone', { type: Sequelize.STRING(64), allowNull: true }],
      ['employees', 'reporting_manager_name', { type: Sequelize.STRING(160), allowNull: true }],
      ['departments', 'branch_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['departments', 'created_by_user_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['designations', 'branch_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['designations', 'created_by_user_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['holidays', 'branch_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['audit_logs', 'admin_name', { type: Sequelize.STRING(150), allowNull: true }],
      ['audit_logs', 'branch_id', { type: Sequelize.INTEGER, allowNull: true }],
      ['audit_logs', 'branch_name', { type: Sequelize.STRING(150), allowNull: true }],
      ['audit_logs', 'office_location', { type: Sequelize.STRING(200), allowNull: true }],
      ['audit_logs', 'module', { type: Sequelize.STRING(80), allowNull: true }],
      ['audit_logs', 'affected_record', { type: Sequelize.STRING(200), allowNull: true }],
      ['audit_logs', 'status', { type: Sequelize.STRING(40), allowNull: true, defaultValue: 'Success' }],
      ['audit_logs', 'reason', { type: Sequelize.STRING(300), allowNull: true }],
      ['audit_logs', 'ip_address', { type: Sequelize.STRING(64), allowNull: true }],
      ['audit_logs', 'user_agent', { type: Sequelize.STRING(255), allowNull: true }],
    ]) {
      await addColumnIfMissing(table, name, definition);
    }

    if (hasTable('roles') && hasTable('users')) {
      const [roles] = await queryInterface.sequelize.query(
        "SELECT id FROM roles WHERE name = 'Super Admin' LIMIT 1"
      );
      if (roles.length > 0) {
        const [admins] = await queryInterface.sequelize.query(
          'SELECT id FROM users WHERE role_id = ? ORDER BY id',
          { replacements: [roles[0].id] }
        );
        if (admins.length > 1) {
          throw new Error('Multiple Super Admin accounts exist; resolve duplicates before applying the Super Admin uniqueness migration.');
        }
        if (admins.length === 1) {
          await queryInterface.sequelize.query(
            'UPDATE users SET super_admin_slot = 1 WHERE id = ?',
            { replacements: [admins[0].id] }
          );
        }
      }
    }

    if (hasTable('users')) {
      const indexes = await queryInterface.showIndex('users');
      if (!indexes.some((index) => index.name === 'users_super_admin_slot_unique')) {
        await queryInterface.addIndex('users', ['super_admin_slot'], {
          name: 'users_super_admin_slot_unique',
          unique: true,
        });
      }
    }
  },

  async down() {
    // Keep additive account and branch data intact when rolling back application code.
  },
};
