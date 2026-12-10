import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { SerialTaskQueue, TrailingThrottle } from '../utils/async';

describe('TrailingThrottle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test('runs once, an interval after the first call, however many calls come between', () => {
    const task = jest.fn();
    const throttle = new TrailingThrottle(task, 100);

    throttle.schedule();
    jest.advanceTimersByTime(60);
    throttle.schedule();
    throttle.schedule();
    jest.advanceTimersByTime(39);
    expect(task).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(task).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1000);
    expect(task).toHaveBeenCalledTimes(1);
  });

  test('runs again for a call made after a run', () => {
    const task = jest.fn();
    const throttle = new TrailingThrottle(task, 100);

    throttle.schedule();
    jest.advanceTimersByTime(100);
    throttle.schedule();
    jest.advanceTimersByTime(100);

    expect(task).toHaveBeenCalledTimes(2);
  });

  test('cancel drops the pending run', () => {
    const task = jest.fn();
    const throttle = new TrailingThrottle(task, 100);

    throttle.schedule();
    throttle.cancel();
    jest.advanceTimersByTime(1000);

    expect(task).not.toHaveBeenCalled();
  });
});

describe('SerialTaskQueue', () => {
  test('serializes tasks and continues after a failure', async () => {
    const queue = new SerialTaskQueue();
    const events: string[] = [];
    let releaseFirstTask!: () => void;
    const firstTaskReleased = new Promise<void>(resolve => {
      releaseFirstTask = resolve;
    });

    const firstTask = queue.run(async () => {
      events.push('first:start');
      await firstTaskReleased;
      events.push('first:end');
      throw new Error('first task failed');
    });
    const secondTask = queue.run(async () => {
      events.push('second');
      return 'completed';
    });

    await Promise.resolve();
    expect(events).toEqual(['first:start']);

    releaseFirstTask();
    await expect(firstTask).rejects.toThrow('first task failed');
    await expect(secondTask).resolves.toBe('completed');
    expect(events).toEqual(['first:start', 'first:end', 'second']);
  });
});
