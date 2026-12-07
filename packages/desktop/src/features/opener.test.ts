import { describe, expect, it } from "vitest";

import { createAppWindowOpenHandler, createExternalUrlOpener } from "./opener";

describe("desktop opener", () => {
  it("passes a canonical web URL to its external owner", async () => {
    const opened: string[] = [];
    const open = createExternalUrlOpener({
      open: async (url) => {
        opened.push(url);
      },
    });

    await open("https://example.com/docs#install");

    expect(opened).toEqual(["https://example.com/docs#install"]);
  });

  it("does not hand non-web or relative URLs to the external owner", async () => {
    const opened: string[] = [];
    const open = createExternalUrlOpener({
      open: async (url) => {
        opened.push(url);
      },
    });

    for (const input of [
      "file:///private/data",
      "javascript:alert(1)",
      "paseo://settings",
      "/docs",
      null,
    ]) {
      await expect(open(input)).rejects.toThrow("Only HTTP(S) URLs can open externally.");
    }

    expect(opened).toEqual([]);
  });

  it("sends the app window's web links to the system browser instead of a new window", () => {
    const opened: string[] = [];
    const handle = createAppWindowOpenHandler({
      open: async (url) => {
        opened.push(url);
      },
    });

    expect(handle({ url: "https://github.com/acme/private/pull/1" })).toEqual({ action: "deny" });
    expect(handle({ url: "javascript:alert(1)" })).toEqual({ action: "deny" });
    expect(handle({ url: "file:///etc/passwd" })).toEqual({ action: "deny" });

    expect(opened).toEqual(["https://github.com/acme/private/pull/1"]);
  });
});
