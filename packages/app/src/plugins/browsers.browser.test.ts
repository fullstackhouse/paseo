import { afterEach, describe, expect, it } from "vitest";
import { createPluginBrowsers } from "./browsers";

type Execute = Parameters<typeof createPluginBrowsers>[0]["execute"];

const BROWSER_ID = "11111111-1111-4111-8111-111111111111";

/**
 * Stands in for the desktop bridge against this test page: `evaluate` runs the page script in the
 * real DOM, and `type` inserts into the focused element as Electron's `insertText` does.
 */
function createPageBridge(pageUrl: string): { execute: Execute; typed: string[] } {
  const typed: string[] = [];
  const execute: Execute = async (request) => {
    const { command } = request;
    const base = { requestId: request.requestId, ok: true as const };
    switch (command.command) {
      case "list_tabs":
        return {
          ...base,
          result: {
            command: "list_tabs",
            tabs: [
              {
                browserId: BROWSER_ID,
                url: pageUrl,
                title: "Sign in",
                isActive: true,
                isLoading: false,
              },
            ],
          },
        };
      case "evaluate": {
        const pageFunction: unknown = new Function(`return (${command.args.function});`)();
        if (typeof pageFunction !== "function") throw new Error("not a function");
        return {
          ...base,
          result: {
            command: "evaluate",
            browserId: BROWSER_ID,
            resultJson: JSON.stringify(pageFunction()),
            truncated: false,
          },
        };
      }
      case "type":
        typed.push(command.args.text);
        document.execCommand("insertText", false, command.args.text);
        return { ...base, result: { command: "type", browserId: BROWSER_ID } };
      default:
        throw new Error(`Unexpected command ${command.command}`);
    }
  };
  return { execute, typed };
}

function renderPage(html: string): void {
  document.body.innerHTML = html;
}

function valueOf(selector: string): string {
  const input = document.querySelector(selector);
  if (!(input instanceof HTMLInputElement)) throw new Error(`No input ${selector}`);
  return input.value;
}

async function focusedTab(pageUrl = location.href) {
  const bridge = createPageBridge(pageUrl);
  const browsers = createPluginBrowsers({
    execute: bridge.execute,
    findFocusedBrowserId: () => BROWSER_ID,
  });
  const tab = await browsers.focused("workspace-1");
  if (!tab) throw new Error("No focused tab");
  return { tab, typed: bridge.typed };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("plugin browsers", () => {
  it("types the username into the field before the password, not into an earlier search box", async () => {
    renderPage(`
      <input id="search" type="search" />
      <input id="newsletter" type="email" />
      <form>
        <input id="user" type="text" autocomplete="username" value="stale" />
        <input id="pass" type="password" />
      </form>
    `);
    const { tab } = await focusedTab();

    const result = await tab.fillLogin({ username: "ada", password: "s3cret" });

    expect(result.filled).toEqual(["username", "password"]);
    expect(valueOf("#user")).toBe("ada");
    expect(valueOf("#pass")).toBe("s3cret");
    expect(valueOf("#newsletter")).toBe("");
  });

  it("fills only the username on an identifier-first page", async () => {
    renderPage(`<input id="email" type="email" autocomplete="email" />`);
    const { tab, typed } = await focusedTab();

    const result = await tab.fillLogin({ username: "ada@example.com", password: "s3cret" });

    expect(result.filled).toEqual(["username"]);
    expect(valueOf("#email")).toBe("ada@example.com");
    expect(typed).toEqual(["ada@example.com"]);
  });

  it("types nothing once the page has left the origin the credentials were matched to", async () => {
    renderPage(`<input id="user" type="text" /><input id="pass" type="password" />`);
    const { tab, typed } = await focusedTab("https://bank.example/login");

    await expect(tab.fillLogin({ username: "ada", password: "s3cret" })).rejects.toThrow(
      "The page left https://bank.example",
    );
    expect(typed).toEqual([]);
  });

  it("never types into the page's own focus when it has no login field", async () => {
    renderPage(`<textarea id="chat"></textarea>`);
    document.querySelector<HTMLTextAreaElement>("#chat")?.focus();
    const { tab, typed } = await focusedTab();

    await expect(tab.fillLogin({ username: "ada", password: "s3cret" })).rejects.toThrow(
      "no login field",
    );
    expect(typed).toEqual([]);
  });

  it("has no focused tab when the workspace's focused tab is not a browser", async () => {
    const browsers = createPluginBrowsers({
      execute: createPageBridge(location.href).execute,
      findFocusedBrowserId: () => null,
    });

    await expect(browsers.focused("workspace-1")).resolves.toBeNull();
  });
});
