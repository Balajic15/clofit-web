/** Calls `onIdle` after `ms` without a touch or key press. For shop tablets. */
export function idleTimer(ms: number, onIdle: () => void) {
  let t = setTimeout(onIdle, ms);
  const poke = () => {
    clearTimeout(t);
    t = setTimeout(onIdle, ms);
  };
  const events = ['pointerdown', 'keydown', 'touchstart'] as const;
  for (const e of events) window.addEventListener(e, poke, { passive: true });
  return {
    poke,
    stop() {
      clearTimeout(t);
      for (const e of events) window.removeEventListener(e, poke);
    },
  };
}
