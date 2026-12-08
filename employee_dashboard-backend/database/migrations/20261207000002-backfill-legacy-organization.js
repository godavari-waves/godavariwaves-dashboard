'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const db = queryInterface.sequelize;
    await db.transaction(async (transaction) => {
      const select = (sql) => db.query(sql, { transaction, type: Sequelize.QueryTypes.SELECT });
      const update = (sql, replacements) => db.query(sql, { transaction, replacements });
      const superAdmins = await select(
        "SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'Super Admin'"
      );
      if (superAdmins.length > 1) throw new Error('Multiple Super Admin accounts exist.');
      if (superAdmins.length) {
        await update('UPDATE users SET super_admin_slot = 1 WHERE id = :id AND super_admin_slot IS NULL', superAdmins[0]);
      }

      const [branch] = await select('SELECT id, office_location, timezone FROM branches ORDER BY is_default DESC, id LIMIT 1');
      if (!branch) return;

      await update(`
        UPDATE users u JOIN roles r ON r.id = u.role_id
        SET u.branch_id = :id
        WHERE u.branch_id IS NULL AND r.name IN ('Admin', 'HR')
      `, branch);

      await update(`
        UPDATE departments candidate
        LEFT JOIN departments conflict
          ON (conflict.branch_id = :id OR (conflict.branch_id IS NULL AND conflict.id < candidate.id))
          AND (conflict.name = candidate.name OR conflict.code = candidate.code)
        SET candidate.branch_id = :id, candidate.updatedAt = CURRENT_TIMESTAMP
        WHERE candidate.branch_id IS NULL AND conflict.id IS NULL
      `, branch);

      await update(`
        UPDATE designations designation JOIN departments department ON department.id = designation.department_id
        SET designation.branch_id = department.branch_id, designation.updatedAt = CURRENT_TIMESTAMP
        WHERE designation.branch_id IS NULL AND department.branch_id IS NOT NULL
      `, branch);

      await update(`
        UPDATE employees
        SET branch_id = :id, office_location = COALESCE(office_location, :office_location),
          timezone = COALESCE(timezone, :timezone)
        WHERE branch_id IS NULL
      `, branch);

      const [admin] = await db.query(`
        SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
        WHERE r.name = 'Admin' AND u.branch_id = :id
        ORDER BY (u.email = 'admin@godavariwaves.com') DESC, u.id LIMIT 1
      `, { transaction, replacements: branch, type: Sequelize.QueryTypes.SELECT });
      if (!admin) return;

      await update(
        'UPDATE employees SET admin_id = :adminId WHERE admin_id IS NULL AND branch_id = :branchId',
        { adminId: admin.id, branchId: branch.id }
      );
      const [manager] = await db.query(`
        SELECT id, full_name FROM employees
        WHERE user_id = :id AND is_deleted = FALSE ORDER BY id LIMIT 1
      `, { transaction, replacements: admin, type: Sequelize.QueryTypes.SELECT });

      if (manager) {
        await update(`
          UPDATE employees
          SET reporting_manager_id = :id, reporting_manager_name = COALESCE(reporting_manager_name, :full_name)
          WHERE reporting_manager_id IS NULL AND branch_id = :branchId AND id <> :id
        `, { ...manager, branchId: branch.id });
      }
    });
  },

  async down() {
    throw new Error('Backfilled relationships may now be in use and are retained on application rollback.');
  },
};
