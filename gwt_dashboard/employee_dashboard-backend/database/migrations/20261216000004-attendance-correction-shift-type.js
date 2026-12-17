'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('attendance');
    if (!table.shift_type) {
      await queryInterface.addColumn('attendance', 'shift_type', {
        type: Sequelize.ENUM('Morning', 'Afternoon'),
        allowNull: true,
      });
    }
    await queryInterface.changeColumn('attendance', 'status', {
      type: Sequelize.ENUM('Present', 'Present (Afternoon Shift)', 'Absent', 'Late', 'Half Day', 'On Leave'),
      allowNull: false,
      defaultValue: 'Present',
    });
  },
  async down() {},
};
