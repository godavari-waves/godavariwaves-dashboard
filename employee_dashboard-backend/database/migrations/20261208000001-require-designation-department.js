'use strict';

async function replaceDepartmentForeignKey(queryInterface, Sequelize, nullable) {
  const constraintName = nullable ? 'fk_designations_department_nullable' : 'fk_designations_department';
  const references = await queryInterface.getForeignKeyReferencesForTable('designations');
  const departmentKeys = references.filter((reference) => reference.columnName === 'department_id');
  const changeNullability = () => queryInterface.changeColumn('designations', 'department_id', {
    type: Sequelize.INTEGER,
    allowNull: nullable,
  });

  // SET NULL requires a nullable column. Install the replacement key before dropping the old one.
  if (nullable) await changeNullability();
  if (!departmentKeys.some((reference) => reference.constraintName === constraintName)) {
    await queryInterface.addConstraint('designations', {
      fields: ['department_id'],
      type: 'foreign key',
      name: constraintName,
      references: { table: 'departments', field: 'id' },
      onDelete: nullable ? 'SET NULL' : 'RESTRICT',
      onUpdate: 'CASCADE',
    });
  }
  for (const reference of departmentKeys) {
    if (reference.constraintName !== constraintName) {
      await queryInterface.removeConstraint('designations', reference.constraintName);
    }
  }
  if (!nullable) await changeNullability();
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const unassigned = await queryInterface.sequelize.query(`
      SELECT designation.id
      FROM designations AS designation
      LEFT JOIN departments AS department ON department.id = designation.department_id
      WHERE department.id IS NULL
      ORDER BY designation.id
      LIMIT 20
    `, { type: Sequelize.QueryTypes.SELECT });

    if (unassigned.length) {
      throw new Error(`Assign valid department IDs to these designation rows before migrating: ${unassigned.map((row) => row.id).join(', ')}`);
    }

    await replaceDepartmentForeignKey(queryInterface, Sequelize, false);
  },

  async down(queryInterface, Sequelize) {
    await replaceDepartmentForeignKey(queryInterface, Sequelize, true);
  },
};
