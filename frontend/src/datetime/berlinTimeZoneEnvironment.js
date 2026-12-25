// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Jest environment that runs a test file in Europe/Berlin (CI runs in UTC, where
 * text wrongly read as local time goes unnoticed). Select it in a docblock:
 * `@jest-environment ./src/datetime/berlinTimeZoneEnvironment.js`
 * Jest ignores the docblock unless it is the very first comment of the file, above
 * the copyright line.
 *
 * Setting process.env.TZ inside a test has no effect: tests get a copy of process.env.
 */
const JsdomEnvironment = require('jest-environment-jsdom');

module.exports = class BerlinTimeZoneEnvironment extends JsdomEnvironment {
  async setup() {
    this.originalTimeZone = process.env.TZ;
    process.env.TZ = 'Europe/Berlin';
    await super.setup();
  }

  async teardown() {
    // The worker process goes on to run other test files.
    if (this.originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = this.originalTimeZone;
    await super.teardown();
  }
};
