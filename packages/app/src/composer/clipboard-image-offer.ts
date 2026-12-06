export interface ClipboardImageWatcher {
  hasImageAsync: () => Promise<boolean>;
  addClipboardListener: (listener: () => void) => { remove: () => void };
}

export interface ClipboardImageOffer {
  /** True while the clipboard holds an image nobody has pasted or dismissed, and no paste runs. */
  getSnapshot: () => boolean;
  subscribe: (listener: () => void) => () => void;
  /** Starts watching the clipboard; the returned release stops once every watcher has released. */
  watch: () => () => void;
  /** The app came back from the background, where clipboard change events don't arrive. */
  resumedFromBackground: () => void;
  /** The image was pasted or the user closed the offer: hide it until the clipboard changes. */
  dismiss: () => void;
  /**
   * Runs a paste of the offered image, hiding the offer meanwhile; a call while one runs does
   * nothing, so a double tap can't attach the image twice. `paste` dismisses on success; on
   * failure the offer comes back.
   */
  paste: (paste: () => Promise<void>) => Promise<void>;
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
  let isPasting = false;
  let watchers = 0;
  let subscription: { remove: () => void } | null = null;
  let checkId = 0;
  let offered = false;

  const publish = () => {
    const next = subscription !== null && hasImage && !isDismissed && !isPasting;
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

  const stopWatching = () => {
    subscription?.remove();
    subscription = null;
    checkId += 1;
    hasImage = false;
    publish();
  };

  return {
    getSnapshot: () => offered,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    watch() {
      watchers += 1;
      if (subscription === null) {
        subscription = clipboard.addClipboardListener(offerFreshClipboard);
        void check();
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        watchers -= 1;
        if (watchers === 0) stopWatching();
      };
    },
    // The offer outlives every composer, so a return with none on screen still clears the
    // dismissal: the clipboard may hold a new image by the time one mounts.
    resumedFromBackground() {
      isDismissed = false;
      if (subscription !== null) void check();
    },
    dismiss() {
      isDismissed = true;
      publish();
    },
    async paste(paste) {
      if (isPasting) return;
      isPasting = true;
      publish();
      try {
        await paste();
      } finally {
        isPasting = false;
        publish();
      }
    },
  };
}
