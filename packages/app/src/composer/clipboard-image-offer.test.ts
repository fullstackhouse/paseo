import { describe, expect, it } from "vitest";
import { type ClipboardImageWatcher, createClipboardImageOffer } from "./clipboard-image-offer";

function createFakeClipboard(initialHasImage: boolean) {
  let hasImage = initialHasImage;
  const pending: Array<() => void> = [];
  let holdChecks = false;
  const listeners = new Set<() => void>();
  const clipboard: ClipboardImageWatcher = {
    hasImageAsync: () => {
      const answer = hasImage;
      if (!holdChecks) return Promise.resolve(answer);
      return new Promise((resolve) => pending.push(() => resolve(answer)));
    },
    addClipboardListener: (listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  return {
    clipboard,
    listenerCount: () => listeners.size,
    holdChecks: () => {
      holdChecks = true;
    },
    resolveCheck: (index: number) => pending[index](),
    setImage: (next: boolean) => {
      hasImage = next;
    },
    copy(next: boolean) {
      hasImage = next;
      for (const listener of listeners) listener();
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function watchedOffer(initialHasImage: boolean) {
  const fake = createFakeClipboard(initialHasImage);
  const offer = createClipboardImageOffer(fake.clipboard);
  const release = offer.watch();
  await settle();
  return { fake, offer, release };
}

describe("createClipboardImageOffer", () => {
  it("offers an image already in the clipboard", async () => {
    const { offer } = await watchedOffer(true);
    expect(offer.getSnapshot()).toBe(true);
  });

  it("follows the clipboard as images are copied and replaced", async () => {
    const { fake, offer } = await watchedOffer(false);
    expect(offer.getSnapshot()).toBe(false);

    fake.copy(true);
    await settle();
    expect(offer.getSnapshot()).toBe(true);

    fake.copy(false);
    await settle();
    expect(offer.getSnapshot()).toBe(false);
  });

  it("notifies subscribers only when the offer changes", async () => {
    const { fake, offer } = await watchedOffer(false);
    let notifications = 0;
    offer.subscribe(() => {
      notifications += 1;
    });

    fake.copy(true);
    await settle();
    fake.copy(true);
    await settle();
    expect(notifications).toBe(1);
  });

  it("stays hidden after a paste until the clipboard changes", async () => {
    const { fake, offer } = await watchedOffer(true);
    offer.dismiss();
    expect(offer.getSnapshot()).toBe(false);

    fake.copy(true);
    await settle();
    expect(offer.getSnapshot()).toBe(true);
  });

  it("keeps a pasted image hidden when watching pauses and resumes", async () => {
    const { offer, release } = await watchedOffer(true);
    offer.dismiss();

    release();
    offer.watch();
    await settle();
    expect(offer.getSnapshot()).toBe(false);
  });

  it("offers a pasted image again after a return from the background", async () => {
    const { offer } = await watchedOffer(true);
    offer.dismiss();

    offer.resumedFromBackground();
    await settle();
    expect(offer.getSnapshot()).toBe(true);
  });

  it("keeps the newest clipboard check when an older one answers late", async () => {
    const { fake, offer } = await watchedOffer(false);
    fake.holdChecks();
    fake.setImage(true);
    offer.resumedFromBackground();
    fake.copy(false);

    fake.resolveCheck(1);
    await settle();
    fake.resolveCheck(0);
    await settle();
    expect(offer.getSnapshot()).toBe(false);
  });

  it("stops watching the clipboard while not watching", async () => {
    const { fake, offer, release } = await watchedOffer(true);
    release();
    expect(offer.getSnapshot()).toBe(false);
    expect(fake.listenerCount()).toBe(0);

    fake.copy(true);
    await settle();
    expect(offer.getSnapshot()).toBe(false);
  });

  it("offers a pasted image again after a return from the background with no composer watching", async () => {
    const { offer, release } = await watchedOffer(true);
    offer.dismiss();
    release();

    offer.resumedFromBackground();
    offer.watch();
    await settle();
    expect(offer.getSnapshot()).toBe(true);
  });

  it("keeps watching until every composer has released it", async () => {
    const { fake, offer, release } = await watchedOffer(true);
    const releaseSecond = offer.watch();
    release();
    release();
    expect(offer.getSnapshot()).toBe(true);
    expect(fake.listenerCount()).toBe(1);

    releaseSecond();
    expect(fake.listenerCount()).toBe(0);
  });

  it("hides the image while it is being pasted and ignores a second paste", async () => {
    const { offer } = await watchedOffer(true);
    let pastes = 0;
    let finish = () => {};
    const paste = () => {
      pastes += 1;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    };

    const first = offer.paste(paste);
    void offer.paste(paste);
    expect(offer.getSnapshot()).toBe(false);
    expect(pastes).toBe(1);

    offer.dismiss();
    finish();
    await first;
    expect(offer.getSnapshot()).toBe(false);
  });

  it("offers the image again when its paste fails", async () => {
    const { offer } = await watchedOffer(true);
    await offer.paste(async () => {});
    expect(offer.getSnapshot()).toBe(true);
  });
});
