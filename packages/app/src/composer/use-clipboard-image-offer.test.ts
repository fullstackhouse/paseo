/**
 * @vitest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type ClipboardImageWatcher, useClipboardImageOffer } from "./use-clipboard-image-offer";

function createClipboard(initialHasImage: boolean) {
  let hasImage = initialHasImage;
  const listeners = new Set<() => void>();
  const clipboard: ClipboardImageWatcher = {
    hasImageAsync: async () => hasImage,
    addClipboardListener: (listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  return {
    clipboard,
    listenerCount: () => listeners.size,
    copy(next: boolean) {
      hasImage = next;
      for (const listener of listeners) listener();
    },
  };
}

function renderOffer(input: {
  clipboard: ClipboardImageWatcher;
  enabled?: boolean;
  isAppActive?: boolean;
}) {
  return renderHook(
    (props: { enabled: boolean; isAppActive: boolean }) =>
      useClipboardImageOffer({ ...props, clipboard: input.clipboard }),
    {
      initialProps: { enabled: input.enabled ?? true, isAppActive: input.isAppActive ?? true },
    },
  );
}

describe("useClipboardImageOffer", () => {
  it("offers an image already in the clipboard", async () => {
    const { clipboard } = createClipboard(true);
    const { result } = renderOffer({ clipboard });
    await waitFor(() => expect(result.current.isOffered).toBe(true));
  });

  it("follows the clipboard as images are copied and replaced", async () => {
    const fake = createClipboard(false);
    const { result } = renderOffer({ clipboard: fake.clipboard });
    await waitFor(() => expect(fake.listenerCount()).toBe(1));
    expect(result.current.isOffered).toBe(false);

    act(() => fake.copy(true));
    await waitFor(() => expect(result.current.isOffered).toBe(true));

    act(() => fake.copy(false));
    await waitFor(() => expect(result.current.isOffered).toBe(false));
  });

  it("stays hidden after dismissal until the clipboard changes", async () => {
    const fake = createClipboard(true);
    const { result } = renderOffer({ clipboard: fake.clipboard });
    await waitFor(() => expect(result.current.isOffered).toBe(true));

    act(() => result.current.dismiss());
    expect(result.current.isOffered).toBe(false);

    act(() => fake.copy(true));
    await waitFor(() => expect(result.current.isOffered).toBe(true));
  });

  it("offers a dismissed image again when the app returns to the foreground", async () => {
    const { clipboard } = createClipboard(true);
    const { result, rerender } = renderOffer({ clipboard });
    await waitFor(() => expect(result.current.isOffered).toBe(true));
    act(() => result.current.dismiss());

    rerender({ enabled: true, isAppActive: false });
    expect(result.current.isOffered).toBe(false);

    rerender({ enabled: true, isAppActive: true });
    await waitFor(() => expect(result.current.isOffered).toBe(true));
  });

  it("does not watch the clipboard while disabled", async () => {
    const fake = createClipboard(true);
    const { result } = renderOffer({ clipboard: fake.clipboard, enabled: false });
    await act(async () => {});
    expect(result.current.isOffered).toBe(false);
    expect(fake.listenerCount()).toBe(0);
  });
});
