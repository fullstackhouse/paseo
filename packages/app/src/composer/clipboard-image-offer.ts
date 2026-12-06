export interface ClipboardImageWatcher {
  hasImageAsync: () => Promise<boolean>;
  addClipboardListener: (listener: () => void) => { remove: () => void };
}

export interface ClipboardImageOffer {
  /** True while the clipboard holds an image the user hasn't pasted or dismissed. */
  getSnapshot: () => boolean;
  subscribe: (listener: () => void) => () => void;
  setWatching: (watching: boolean) => void;
  /** The app came back from the background, where clipboard change events don't arrive. */
  resumedFromBackground: () => void;
  /** The image was pasted or the user closed the offer: hide it until the clipboard changes. */
  dismiss: () => void;
}

/**
 * Offers the clipboard's image while it holds one. Only `hasImageAsync` is called: it reads the
 * pasteboard's content types, which shows neither the iOS paste banner nor Android's
 * "pasted from your clipboard" toast. Reading the image itself would show them on every check.
 */
export function createClipboardImageOffer(clipboard: ClipboardImageWatcher): ClipboardImageOffer {
  const listeners = new Set<() => void>();
  let hasImage = false;
  let isDismissed = false;
  let subscription: { remove: () => void } | null = null;
  let checkId = 0;
  let offered = false;

  const publish = () => {
    const next = subscription !== null && hasImage && !isDismissed;
    if (next === offered) return;
    offered = next;
    for (const listener of listeners) listener();
  };

  const check = async () => {
    checkId += 1;
    const id = checkId;
    let next = false;
    try {
      next = await clipboard.hasImageAsync();
    } catch {
      next = false;
    }
    if (id !== checkId || subscription === null) return;
    hasImage = next;
    publish();
  };

  const offerFreshClipboard = () => {
    isDismissed = false;
    void check();
  };

  return {
    getSnapshot: () => offered,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setWatching(watching) {
      if (watching === (subscription !== null)) return;
      if (watching) {
        subscription = clipboard.addClipboardListener(offerFreshClipboard);
        void check();
        return;
      }
      subscription?.remove();
      subscription = null;
      checkId += 1;
      hasImage = false;
      publish();
    },
    resumedFromBackground() {
      if (subscription !== null) offerFreshClipboard();
    },
    dismiss() {
      isDismissed = true;
      publish();
    },
  };
}
