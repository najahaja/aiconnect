// Unit tests for untilStopped: passing through without a signal, settling with the work,
// rejecting immediately on an already-aborted signal, aborting mid-flight, and ignoring late results.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { untilStopped } from './untilStopped.ts';

test('returns the work promise directly when no signal is provided', async () => {
  const work = Promise.resolve('done');
  const result = untilStopped(work, undefined);
  assert.strictEqual(result, work);
  assert.strictEqual(await result, 'done');
});

test('resolves with the work result when the signal does not abort', async () => {
  const controller = new AbortController();
  const result = await untilStopped(Promise.resolve(42), controller.signal);
  assert.strictEqual(result, 42);
});

test('rejects with the work error when the work fails before abort', async () => {
  const controller = new AbortController();
  const failure = new Error('work failed');
  await assert.rejects(
    () => untilStopped(Promise.reject(failure), controller.signal),
    (err: unknown) => err === failure,
  );
});

test('rejects immediately with the signal reason when already aborted', async () => {
  const controller = new AbortController();
  const reason = new Error('stopped early');
  controller.abort(reason);

  let rejectedWorkCaught = false;
  const work = Promise.reject(new Error('late error'));
  work.catch(() => {
    rejectedWorkCaught = true;
  });

  await assert.rejects(
    () => untilStopped(work, controller.signal),
    (err: unknown) => err === reason,
  );

  // Give the microtask queue a tick to confirm the ignored work rejection is swallowed cleanly.
  await Promise.resolve();
  assert.strictEqual(rejectedWorkCaught, true);
});

test('rejects with the signal reason when aborted while work is still pending', async () => {
  const controller = new AbortController();
  const reason = new Error('cancelled mid-flight');

  let resolveWork: (value: string) => void = () => {};
  const work = new Promise<string>((resolve) => {
    resolveWork = resolve;
  });

  const promise = untilStopped(work, controller.signal);
  controller.abort(reason);

  await assert.rejects(
    () => promise,
    (err: unknown) => err === reason,
  );

  // A late resolution after abort should not throw or alter the outcome.
  resolveWork('late result');
  await Promise.resolve();
});

test('removes the abort listener once the work settles', async () => {
  const controller = new AbortController();
  let removed = false;
  const originalRemove = controller.signal.removeEventListener.bind(controller.signal);
  controller.signal.removeEventListener = ((...args: Parameters<AbortSignal['removeEventListener']>) => {
    if (args[0] === 'abort') {
      removed = true;
    }
    return originalRemove(...args);
  }) as AbortSignal['removeEventListener'];

  const value = await untilStopped(Promise.resolve('finished'), controller.signal);
  assert.strictEqual(value, 'finished');
  assert.strictEqual(removed, true);
});
