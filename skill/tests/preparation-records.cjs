'use strict';
// Exercise the real backup validation before any IndexedDB write is possible.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const context = { window: {}, Blob, structuredClone, crypto: webcrypto };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/storage.js'), 'utf8'), context);
const store = Object.create(context.window.StudyStore.prototype);
store.courseId = 'synthetic-course';
store.writable = true;
store.get = async () => undefined;
store.list = async () => [];
let writeTransactions = 0;
store.transaction = async () => { writeTransactions++; throw Error('Unexpected write transaction'); };

const reading = () => ({ id: 'reading-1', type: 'prep-reading', courseId: store.courseId,
  questionId: 'q1', questionVersion: 'q-v1', answerVersion: 'a-v1',
  value: 'unclear', at: '2026-01-01T10:00:00.000Z' });
const backup = record => ({ format: 'digital-textbook-backup', formatVersion: 1,
  course: { id: store.courseId, version: 'course-v1' }, tables: { events: [record] } });

(async () => {
  let checks = 0;
  for (const value of ['unseen', 'seen', 'understood', 'unclear']) {
    const record = { ...reading(), value };
    const before = JSON.stringify(record);
    const report = await store.inspectBackup(backup(record));
    assert.equal(report.conflicts.length, 0);
    assert.equal(JSON.stringify(record), before);
    checks++;
  }
  const invalid = [];
  for (const field of ['questionId', 'questionVersion', 'answerVersion']) {
    for (const value of [undefined, null, '', '  ', 42, [], {}]) {
      invalid.push({ ...reading(), [field]: value });
    }
  }
  for (const value of [undefined, null, '', 'mastered', 1, {}, []]) invalid.push({ ...reading(), value });
  for (const at of [undefined, null, '', 'tomorrow', '2026-02-30T10:00:00.000Z', 0, []]) {
    invalid.push({ ...reading(), at });
  }
  for (const record of invalid) {
    const before = JSON.stringify(record);
    await assert.rejects(store.inspectBackup(backup(record)), /阅读状态.*无效/);
    await assert.rejects(store.importBackup(backup(record)), /阅读状态.*无效/);
    assert.equal(JSON.stringify(record), before);
    checks++;
  }
  // event() uses the same validator, with its own generated timestamp and ID.
  for (const payload of [{}, { ...reading(), value: 'maybe' }, { ...reading(), questionVersion: '' }]) {
    await assert.rejects(store.event('prep-reading', payload), /阅读状态.*无效/);
    checks++;
  }
  await assert.rejects(store.inspectBackup(backup({ ...reading(), courseId: 'another-course' })), /其他教材/);
  await assert.rejects(store.importBackup(backup({ ...reading(), courseId: 'another-course' })), /其他教材/);
  checks++;
  const inheritedCourse = reading();
  delete inheritedCourse.courseId;
  assert.equal((await store.inspectBackup(backup(inheritedCourse))).conflicts.length, 0);
  checks++;
  // Do not apply the new field requirements retroactively to historic records.
  for (const record of [
    { id: 'legacy-reading', type: 'sprint-reading', questionId: 'q1', value: 'unclear' },
    { id: 'legacy-other', type: 'unknown-historic-event', custom: 'preserved' },
  ]) {
    const before = JSON.stringify(record);
    assert.equal((await store.inspectBackup(backup(record))).conflicts.length, 0);
    assert.equal(JSON.stringify(record), before);
    checks++;
  }
  const conflict = backup(reading());
  conflict.tables.events.push({ ...reading(), value: 'understood' });
  assert.equal((await store.inspectBackup(conflict)).conflicts.length, 1);
  await assert.rejects(store.importBackup(conflict), /冲突/);
  checks++;
  assert.equal(writeTransactions, 0, 'invalid input reached a write transaction');
  console.log(`Preparation record validation passed (${checks} cases; no write transactions).`);
})().catch(error => { console.error(error); process.exitCode = 1; });
