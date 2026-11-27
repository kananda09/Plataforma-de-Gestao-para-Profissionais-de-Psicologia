const assert = require('node:assert/strict');
const test = require('node:test');
const { date, id, localDateTime, password } = require('../dist/http');

test('valida calendário, fuso, precisão de IDs e limite de senha bcrypt', () => {
  assert.equal(date.safeParse('2026-02-29').success, false);
  assert.equal(date.parse('2028-02-29'), '2028-02-29');
  assert.equal(localDateTime.parse('2026-11-23T01:00:00Z'), '2026-11-22 22:00:00');
  assert.equal(localDateTime.parse('2026-11-23T01:00'), '2026-11-23 01:00:00');
  assert.equal(id.safeParse('18446744073709551616').success, false);
  assert.equal(id.safeParse("1' OR 1=1").success, false);
  assert.equal(id.parse('18446744073709551615'), '18446744073709551615');
  assert.equal(password.safeParse('á'.repeat(37)).success, false);
});
