import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureDownload, excluded, parseSites } from '../shared/capture.js';

test('capture cancels only after a paused file has durable acceptance', async () => {
  const events = [];
  const api = { pause: async () => events.push('pause'), search: async () => [{ paused: true, state: 'in_progress' }], cancel: async () => events.push('cancel'), resume: async () => events.push('resume') };
  await captureDownload(api, { id: 1 }, async () => events.push('ack'));
  assert.deepEqual(events, ['pause', 'ack', 'cancel']);
});
test('native failure restores browser download, completed files never hand off', async () => {
  const events = [];
  const api = { pause: async () => {}, search: async () => [{ paused: true, state: 'in_progress' }], cancel: async () => events.push('cancel'), resume: async () => events.push('resume') };
  await assert.rejects(captureDownload(api, { id: 1 }, async () => { throw Error('host unavailable'); }));
  assert.deepEqual(events, ['resume']);
  api.search = async () => [{ state: 'complete' }];
  await captureDownload(api, { id: 1 }, async () => events.push('unexpected'));
  assert.deepEqual(events, ['resume']);
});
test('site exclusions include subdomains but not suffix lookalikes', () => {
  const sites = parseSites('example.com\nexample.com test.org');
  assert.equal(excluded('https://cdn.example.com/file', sites), true);
  assert.equal(excluded('https://example.com.evil.test/file', sites), false);
  assert.throws(() => parseSites('example.com/path'));
});
