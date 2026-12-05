import * as Clipboard from "expo-clipboard";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { createClipboardImageOffer } from "./clipboard-image-offer";

/** Whether to offer the clipboard's image, and a `dismiss` to call once it has been pasted. */
export function useClipboardImageOffer(enabled: boolean): {
  isOffered: boolean;
  dismiss: () => void;
} {
  const [offer] = useState(() => createClipboardImageOffer(Clipboard));
  const isOffered = useSyncExternalStore(offer.subscribe, offer.getSnapshot);

  useEffect(() => {
    offer.setWatching(enabled);
    return () => offer.setWatching(false);
  }, [enabled, offer]);

  // Only a return from the background re-offers a dismissed image. "inactive" also covers the
  // iOS paste-permission alert the paste itself raises, so it must not count.
  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener("change", (next) => {
      if (previous === "background" && next === "active") offer.resumedFromBackground();
      previous = next;
    });
    return () => subscription.remove();
  }, [offer]);

  return { isOffered, dismiss: offer.dismiss };
}
