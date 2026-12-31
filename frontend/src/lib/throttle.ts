interface Throttled {
  call: () => void;
  /** Forgets a call that is still waiting. */
  cancel: () => void;
}

/**
 * Does the work at once, and then at most once in every `pauseMs`. All calls during a pause lead
 * to one more at its end, so the last one is never lost.
 */
export function throttle(work: () => void, pauseMs: number): Throttled {
  let pause: ReturnType<typeof setTimeout> | undefined;
  let isWaiting = false;

  function run() {
    isWaiting = false;
    pause = setTimeout(() => {
      pause = undefined;
      if (isWaiting) run();
    }, pauseMs);
    work();
  }

  return {
    call() {
      if (pause === undefined) run();
      else isWaiting = true;
    },
    cancel() {
      clearTimeout(pause);
      pause = undefined;
      isWaiting = false;
    },
  };
}
