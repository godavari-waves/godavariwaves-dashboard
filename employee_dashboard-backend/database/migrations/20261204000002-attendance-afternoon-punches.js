'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('attendance');
    for (const name of ['afternoon_clock_in', 'afternoon_clock_out']) {
      if (!columns[name]) {
        await queryInterface.addColumn('attendance', name, { type: Sequelize.DATE, allowNull: true });
      }
    }
    if (!columns.four_punch_day) {
      await queryInterface.addColumn('attendance', 'four_punch_day', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
    }
  },

  async down() {
    // Preserve recorded punches when rolling back application code.
  },
};
