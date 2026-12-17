'use strict';

const { adoptBaseline, verifyBaseline } = require('../schema/baseline');

module.exports = {
  async up(queryInterface) {
    await adoptBaseline(queryInterface);
    await verifyBaseline(queryInterface);
  },

  async down() {
    throw new Error('The adopted baseline is retained on rollback because it can contain existing HRMS records.');
  },
};
