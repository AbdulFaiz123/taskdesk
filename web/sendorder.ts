// One task's sends go one after the other, like WhatsApp: a text typed while a voice message or files still upload
// reaches the service after them, so the chat's order is always the order things were sent (optimistic.ts `send`;
// the phone apps do the same: iPhone SendOrder, Android Store.inOrder).

/** The longest a send waits for the one before it (a hung upload must not hold every later message). */
export const ORDER_WAIT_MS = 120_000;

/** Run `call` once `prev` settled (failed counts too), or after `waitMs`. */
export async function afterPrevious<T>(prev: Promise<unknown> | undefined, call: () => Promise<T>, waitMs = ORDER_WAIT_MS): Promise<T> {
  if (prev) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([prev.then(() => undefined, () => undefined), new Promise<void>((ok) => (timer = setTimeout(ok, waitMs)))]);
    clearTimeout(timer);
  }
  return call();
}
