import * as Clipboard from "expo-clipboard";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { type ClipboardImageOffer, createClipboardImageOffer } from "./clipboard-image-offer";

let sharedOffer: ClipboardImageOffer | null = null;

// One offer for the whole app, so pasting or dismissing the image in one composer hides it in
// every composer. Created on first use: this module is imported on web too, where it never watches.
function getSharedOffer(): ClipboardImageOffer {
  if (sharedOffer) return sharedOffer;
  const offer = createClipboardImageOffer(Clipboard);
  // Only a return from the background re-offers a dismissed image. "inactive" also covers the
  // iOS paste-permission alert the paste itself raises, so it must not count.
  let previous = AppState.currentState;
  AppState.addEventListener("change", (next) => {
    if (previous === "background" && next === "active") offer.resumedFromBackground();
    previous = next;
  });
  sharedOffer = offer;
  return offer;
}

/** Whether to offer the clipboard's image, with the shared offer's actions. */
export function useClipboardImageOffer(enabled: boolean): {
  isOffered: boolean;
  offer: ClipboardImageOffer;
} {
  const offer = getSharedOffer();
  const isOffered = useSyncExternalStore(offer.subscribe, offer.getSnapshot);

  useEffect(() => {
    if (!enabled) return;
    return offer.watch();
  }, [enabled, offer]);

  return { isOffered: enabled && isOffered, offer };
}
