export type PauseReason = 'idle' | 'hidden';

export interface IdleWatch {
  resume(): void;
  stop(): void;
}

interface Page extends EventTarget {
  readonly hidden: boolean;
}

const IDLE_MS = 10 * 60_000;
const INPUTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];

export function watchIdle(
  onPause: (reason: PauseReason) => void,
  onResume: () => void,
  page: Page = document,
): IdleWatch {
  let paused = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => pause('idle'), IDLE_MS);
  };
  const pause = (reason: PauseReason) => {
    clearTimeout(timer);
    if (paused) return;
    paused = true;
    onPause(reason);
  };
  const resume = () => {
    if (!paused) return;
    paused = false;
    wait();
    onResume();
  };
  const input = () => {
    if (!paused) wait();
  };
  const visibility = () => (page.hidden ? pause('hidden') : resume());

  for (const type of INPUTS) page.addEventListener(type, input, { passive: true });
  page.addEventListener('visibilitychange', visibility);
  wait();

  return {
    resume,
    stop: () => {
      clearTimeout(timer);
      for (const type of INPUTS) page.removeEventListener(type, input);
      page.removeEventListener('visibilitychange', visibility);
    },
  };
}
