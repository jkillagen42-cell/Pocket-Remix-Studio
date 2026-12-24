import test from 'node:test';
import assert from 'node:assert/strict';
import { createGhostReconnectController } from '../../js/ghost-client.js';

test('reconnect controller rediscovers while offline and stops after success', async () => {
  let connected = false;
  let calls = 0;
  let intervalFn = null;
  let cleared = 0;
  let delayMs = 0;
  const controller = createGhostReconnectController({
    isConnected: () => connected,
    reconnect: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
      connected = true;
      return true;
    },
    intervalMs: 1234,
    setIntervalImpl: (fn, ms) => { intervalFn = fn; delayMs = ms; return 42; },
    clearIntervalImpl: (id) => { if (id === 42) cleared++; }
  });
  controller.start();
  assert.equal(delayMs, 1234);
  assert.equal(typeof intervalFn, 'function');
  await controller.tick();
  assert.equal(calls, 1);
  assert.equal(connected, true);
  await controller.tick();
  assert.equal(calls, 1, 'must not reconnect after the bridge is connected');
  controller.stop();
  assert.equal(cleared, 1);
  controller.stop();
  assert.equal(cleared, 1, 'stop must be idempotent');
});

test('reconnect controller handles session restart: offline -> new session -> loaded again', async () => {
  let connected = true;
  let sessions = 1;
  let reconnects = 0;
  const controller = createGhostReconnectController({
    isConnected: () => connected,
    reconnect: async () => {
      reconnects++;
      sessions++;
      connected = true;
      return true;
    },
    intervalMs: 50,
    setIntervalImpl: () => 7,
    clearIntervalImpl: () => {}
  });
  await controller.tick();
  assert.equal(reconnects, 0, 'connected bridge needs no reconnect');
  connected = false; // Backstage stop closed the stream
  await controller.tick();
  assert.equal(reconnects, 1);
  assert.equal(sessions, 2);
  assert.equal(connected, true);
  await controller.tick();
  assert.equal(reconnects, 1);
});

test('reconnect controller skips overlapping or busy ticks and keeps retrying after misses', async () => {
  let connected = false;
  let busy = false;
  let calls = 0;
  let release;
  const controller = createGhostReconnectController({
    isConnected: () => connected,
    isBusy: () => busy,
    reconnect: async () => {
      calls++;
      await new Promise((r) => { release = r; });
      return false;
    },
    intervalMs: 50,
    setIntervalImpl: () => 1,
    clearIntervalImpl: () => {}
  });
  busy = true;
  await controller.tick();
  assert.equal(calls, 0, 'busy bridge must not start a second connection');
  busy = false;
  const first = controller.tick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 1);
  await controller.tick();
  assert.equal(calls, 1, 'tick must not overlap an in-flight reconnect');
  release();
  assert.equal(await first, true);
  assert.equal(controller.running, false);
  const retry = controller.tick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 2, 'a failed reconnect must retry on a later tick');
  release();
  await retry;
  assert.equal(controller.running, false);
});
