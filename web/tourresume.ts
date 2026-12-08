// The first-start tour survives a restart of the app: macOS quits and reopens the Mac app after some permissions
// (Accessibility, Input Monitoring, Screen Recording), right in the middle of the "Allow Taskdesk" screen. The screen
// the tour is on is kept in local storage, so the reopened app goes on there instead of asking the name and the model again.
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

export const TOUR_SCREEN_KEY = 'tour:screen';

/** The screen to start on: the saved one when it is one of this tour's screens, else the first. */
export function resumeScreen<S extends string>(screens: readonly S[], store?: Store | null): S {
  try {
    const saved = store?.getItem(TOUR_SCREEN_KEY);
    if (saved && (screens as readonly string[]).includes(saved)) return saved as S;
  } catch {
    /* no storage: start at the beginning */
  }
  return screens[0];
}

export function keepScreen(screen: string, store?: Store | null) {
  try {
    store?.setItem(TOUR_SCREEN_KEY, screen);
  } catch {
    /* ignore */
  }
}

export function forgetScreen(store?: Store | null) {
  try {
    store?.removeItem(TOUR_SCREEN_KEY);
  } catch {
    /* ignore */
  }
}
