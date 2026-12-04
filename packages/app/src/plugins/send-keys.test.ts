import { describe, expect, it } from "vitest";
import { isPluginSendKeyPress } from "./send-keys";

const enter = { key: "Enter" };

describe("isPluginSendKeyPress", () => {
  it("sends on Enter and Mod+Enter with the Enter shortcut", () => {
    expect(isPluginSendKeyPress("enter", enter)).toBe(true);
    expect(isPluginSendKeyPress("enter", { ...enter, metaKey: true })).toBe(true);
    expect(isPluginSendKeyPress("enter", { ...enter, ctrlKey: true })).toBe(true);
  });

  it("sends only on Mod+Enter with the Mod+Enter shortcut", () => {
    expect(isPluginSendKeyPress("mod-enter", enter)).toBe(false);
    expect(isPluginSendKeyPress("mod-enter", { ...enter, metaKey: true })).toBe(true);
    expect(isPluginSendKeyPress("mod-enter", { ...enter, ctrlKey: true })).toBe(true);
  });

  it("keeps Shift+Enter, IME composition and other keys as typing", () => {
    expect(isPluginSendKeyPress("enter", { ...enter, shiftKey: true })).toBe(false);
    expect(isPluginSendKeyPress("enter", { ...enter, isComposing: true })).toBe(false);
    expect(isPluginSendKeyPress("enter", { ...enter, keyCode: 229 })).toBe(false);
    expect(isPluginSendKeyPress("enter", { key: "a" })).toBe(false);
  });

  it("never sends where keys don't send", () => {
    expect(isPluginSendKeyPress(null, enter)).toBe(false);
    expect(isPluginSendKeyPress(null, { ...enter, metaKey: true })).toBe(false);
  });
});
