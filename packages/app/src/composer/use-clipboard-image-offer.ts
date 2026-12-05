import { useCallback, useEffect, useState } from "react";

export interface ClipboardImageWatcher {
  hasImageAsync: () => Promise<boolean>;
  addClipboardListener: (listener: () => void) => { remove: () => void };
}

interface UseClipboardImageOfferInput {
  enabled: boolean;
  isAppActive: boolean;
  clipboard: ClipboardImageWatcher;
}

interface ClipboardImageOffer {
  isOffered: boolean;
  dismiss: () => void;
}

/**
 * Offers the clipboard's image while it holds one. Only `hasImageAsync` is called: it reads the
 * pasteboard's content types, which shows neither the iOS paste banner nor Android's
 * "pasted from your clipboard" toast. Reading the image itself would show them on every check.
 */
export function useClipboardImageOffer({
  enabled,
  isAppActive,
  clipboard,
}: UseClipboardImageOfferInput): ClipboardImageOffer {
  const [hasImage, setHasImage] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const isWatching = enabled && isAppActive;

  useEffect(() => {
    if (!isWatching) {
      setHasImage(false);
      return;
    }
    let isCurrent = true;
    let checkId = 0;
    const check = async () => {
      checkId += 1;
      const id = checkId;
      let next = false;
      try {
        next = await clipboard.hasImageAsync();
      } catch {
        next = false;
      }
      if (isCurrent && id === checkId) setHasImage(next);
    };
    // Clipboard change events only arrive while the app is in the foreground, so a resume may
    // bring a new image the dismissal never heard about: offer it again.
    setIsDismissed(false);
    void check();
    const subscription = clipboard.addClipboardListener(() => {
      setIsDismissed(false);
      void check();
    });
    return () => {
      isCurrent = false;
      subscription.remove();
    };
  }, [clipboard, isWatching]);

  const dismiss = useCallback(() => setIsDismissed(true), []);

  return { isOffered: isWatching && hasImage && !isDismissed, dismiss };
}
