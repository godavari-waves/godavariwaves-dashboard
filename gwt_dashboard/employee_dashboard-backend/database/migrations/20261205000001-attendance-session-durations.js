'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('attendance');
    for (const name of ['morning_session_seconds', 'afternoon_session_seconds']) {
      if (!columns[name]) {
        await queryInterface.addColumn('attendance', name, {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
        });
      }
    }
  },

  async down() {
    // Preserve stored session durations when rolling back application code.
  },
};
