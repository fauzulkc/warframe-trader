import { test } from 'node:test';
import assert from 'node:assert/strict';

// Point the watcher at an empty folder before it is imported: these tests only
// exercise interval bookkeeping and must never read the real AlecaFrame vault.
process.env.ALECAFRAME_DIR = process.env.ALECAFRAME_DIR_TEST ?? 'C:/nonexistent-aleca-for-tests';

const { alecaWatcher } = await import('../electron/aleca/watcher');

/** The sweep only re-arms while a snapshot is being watched; fake that. */
function withFakeWatcher<T>(fn: () => T): T {
  const w = alecaWatcher as unknown as { watcher: unknown };
  const before = w.watcher;
  w.watcher = { close: () => undefined };
  try {
    return fn();
  } finally {
    w.watcher = before;
    alecaWatcher.stop();
  }
}

const interval = () => (alecaWatcher.status as { pollEveryMs?: number }).pollEveryMs;
const polling = () => (alecaWatcher.status as { polling: boolean }).polling;

test('the configured sync interval is reported in seconds-to-ms', () => {
  alecaWatcher.setSyncInterval(30);
  assert.equal(interval(), 30_000);
});

test('an interval below the floor is clamped up, not accepted', () => {
  // A 1s sweep would decrypt and re-price the whole account every second.
  alecaWatcher.setSyncInterval(1);
  assert.equal(interval(), 10_000);
});

test('an absurd interval is clamped down rather than disabling the sweep', () => {
  alecaWatcher.setSyncInterval(999_999);
  assert.equal(interval(), 3_600_000);
});

test('zero turns the sweep off', () => {
  withFakeWatcher(() => {
    alecaWatcher.setSyncInterval(60);
    assert.equal(polling(), true, 'a positive interval should be sweeping');
    alecaWatcher.setSyncInterval(0);
    assert.equal(polling(), false);
    assert.equal(interval(), undefined, 'no interval to report when off');
  });
});

test('turning the sweep off and back on re-arms it', () => {
  // The regression: re-arming keyed off the old timer, so Off -> On left the
  // sweep dead until the app restarted — exactly what changing this setting does.
  withFakeWatcher(() => {
    alecaWatcher.setSyncInterval(60);
    alecaWatcher.setSyncInterval(0);
    assert.equal(polling(), false);
    alecaWatcher.setSyncInterval(60);
    assert.equal(polling(), true, 'the sweep must come back on');
    assert.equal(interval(), 60_000);
  });
});

test('changing the interval while sweeping re-arms on the new one', () => {
  withFakeWatcher(() => {
    alecaWatcher.setSyncInterval(60);
    alecaWatcher.setSyncInterval(15);
    assert.equal(polling(), true);
    assert.equal(interval(), 15_000);
  });
});

test('the sweep does not start before a snapshot is being watched', () => {
  // setSyncInterval is called at startup, before start() finds the file.
  alecaWatcher.stop();
  alecaWatcher.setSyncInterval(60);
  assert.equal(polling(), false, 'nothing to sweep until start() has a snapshot');
});
