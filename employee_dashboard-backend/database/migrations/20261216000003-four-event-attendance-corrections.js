'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('attendance_corrections');
    const columns = [
      'existing_morning_clock_in', 'requested_morning_clock_in',
      'existing_afternoon_clock_in', 'requested_afternoon_clock_in',
      'existing_afternoon_clock_out', 'requested_afternoon_clock_out',
      'existing_evening_clock_out', 'requested_evening_clock_out',
    ];
    for (const name of columns) {
      if (!table[name]) await queryInterface.addColumn('attendance_corrections', name, { type: Sequelize.STRING(20), allowNull: true });
    }
    await queryInterface.changeColumn('attendance_corrections', 'requested_login_time', { type: Sequelize.STRING(20), allowNull: true });
    await queryInterface.changeColumn('attendance_corrections', 'requested_logout_time', { type: Sequelize.STRING(20), allowNull: true });
  },
  async down() {},
};
