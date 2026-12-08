'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const db = queryInterface.sequelize;
    await db.transaction(async (transaction) => {
      await db.query(`
        UPDATE designations designation
        JOIN (
          SELECT employee.designation_id, MIN(department.id) AS department_id,
            MIN(department.branch_id) AS branch_id
          FROM employees employee
          LEFT JOIN departments department ON department.id = employee.department_id
          WHERE employee.designation_id IS NOT NULL
          GROUP BY employee.designation_id
          HAVING COUNT(*) = COUNT(department.id) AND COUNT(DISTINCT department.id) = 1
        ) evidence ON evidence.designation_id = designation.id
        SET designation.department_id = evidence.department_id,
          designation.branch_id = COALESCE(designation.branch_id, evidence.branch_id)
        WHERE designation.department_id IS NULL
          AND (designation.branch_id IS NULL OR designation.branch_id = evidence.branch_id)
      `, { transaction });

      const unresolved = await db.query(`
        SELECT designation.id
        FROM designations designation
        LEFT JOIN departments department ON department.id = designation.department_id
        WHERE department.id IS NULL
        ORDER BY designation.id LIMIT 20
      `, { transaction, type: Sequelize.QueryTypes.SELECT });

      if (unresolved.length) {
        throw new Error(`Designation department cannot be determined from existing employee assignments. Review IDs: ${unresolved.map(({ id }) => id).join(', ')}`);
      }
    });
  },

  async down() {
    throw new Error('Restoring missing departments would invalidate live designation relationships.');
  },
};
