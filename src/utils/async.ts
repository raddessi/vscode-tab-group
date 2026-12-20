export function asPromise<T>(thenable: Thenable<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => thenable.then(resolve, reject));
}

/**
 * Runs `task` once, `intervalMs` after the first `schedule` call, however many calls arrive in
 * between. Each run therefore reflects every call made before it, and runs are at least
 * `intervalMs` apart.
 */
export class TrailingThrottle {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly task: () => void,
    private readonly intervalMs: number,
  ) {}

  public schedule(): void {
    if (this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.task();
    }, this.intervalMs);
  }

  public cancel(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}

export class SerialTaskQueue {
  private pending: Promise<void> = Promise.resolve();

  run<T>(task: () => PromiseLike<T> | T): Promise<T> {
    const result = this.pending.then(() => task());
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
