const path = require('path');

/** @type {import('@playwright/test').PlaywrightTestConfig} */
module.exports = {
  testDir: path.join(__dirname, 'e2e'),
  timeout: 30000,
  expect: {
    timeout: 10000
  },
  workers: 1,
  reporter: 'list',
  use: {
    trace: 'retain-on-failure'
  }
};
