import type {
  PluginBrowsers,
  PluginBrowserTab,
  PluginLoginCredentials,
  PluginLoginFillResult,
} from "@getpaseo/plugin/client";
import type {
  BrowserAutomationCommand,
  BrowserAutomationExecuteRequest,
  BrowserAutomationExecuteResponse,
} from "@getpaseo/protocol/browser-automation/rpc-schemas";

type AutomationPayload = BrowserAutomationExecuteResponse["payload"];
type AutomationResult = Extract<AutomationPayload, { ok: true }>["result"];
type LoginField = "username" | "password";
type FocusOutcome = "focused" | "missing" | "unfocusable" | "origin_changed";

interface PluginBrowsersOwner {
  execute(request: BrowserAutomationExecuteRequest): Promise<AutomationPayload>;
  findFocusedBrowserId(workspaceId: string): string | null;
}

let nextRequestId = 0;

export function createPluginBrowsers(owner: PluginBrowsersOwner): PluginBrowsers {
  async function run(
    workspaceId: string,
    command: BrowserAutomationCommand,
  ): Promise<AutomationResult> {
    nextRequestId += 1;
    const payload = await owner.execute({
      type: "browser.automation.execute.request",
      requestId: `plugin-browser-${nextRequestId}`,
      workspaceId,
      command,
    });
    if (!payload.ok) throw new Error(payload.error.message);
    if (payload.result.command !== command.command) {
      throw new Error(`Browser answered ${payload.result.command} to ${command.command}.`);
    }
    return payload.result;
  }

  async function focusLoginField(input: {
    workspaceId: string;
    browserId: string;
    origin: string;
    field: LoginField;
  }): Promise<FocusOutcome> {
    const result = await run(input.workspaceId, {
      command: "evaluate",
      args: {
        browserId: input.browserId,
        function: buildFocusLoginFieldFunction(input.origin, input.field),
      },
    });
    if (result.command !== "evaluate") throw new Error("Browser did not evaluate the page.");
    return parseFocusOutcome(result.resultJson);
  }

  function createTab(input: {
    workspaceId: string;
    browserId: string;
    url: string;
    title: string;
  }): PluginBrowserTab {
    const origin = new URL(input.url).origin;
    return {
      browserId: input.browserId,
      url: input.url,
      title: input.title,
      async fillLogin(credentials: PluginLoginCredentials): Promise<PluginLoginFillResult> {
        const filled: LoginField[] = [];
        const values: [LoginField, string | null][] = [
          ["username", credentials.username],
          ["password", credentials.password],
        ];
        for (const [field, value] of values) {
          if (value == null) continue;
          const outcome = await focusLoginField({ ...input, origin, field });
          if (outcome === "origin_changed") {
            throw new Error(`The page left ${origin}; nothing more was typed.`);
          }
          if (outcome === "unfocusable") {
            throw new Error(`The page would not focus its ${field} field; nothing more was typed.`);
          }
          if (outcome === "missing") continue;
          await run(input.workspaceId, {
            command: "type",
            args: { browserId: input.browserId, text: value },
          });
          filled.push(field);
        }
        if (filled.length === 0) throw new Error("The page has no login field to fill.");
        return { filled };
      },
    };
  }

  return {
    async focused(workspaceId) {
      const browserId = owner.findFocusedBrowserId(workspaceId);
      if (browserId == null) return null;
      const result = await run(workspaceId, { command: "list_tabs", args: {} });
      if (result.command !== "list_tabs") throw new Error("Browser did not list its tabs.");
      const tab = result.tabs.find((candidate) => candidate.browserId === browserId);
      if (!tab || !URL.canParse(tab.url)) return null;
      return createTab({ workspaceId, browserId, url: tab.url, title: tab.title });
    },
  };
}

function parseFocusOutcome(resultJson: string): FocusOutcome {
  const value: unknown = JSON.parse(resultJson);
  if (
    value === "focused" ||
    value === "missing" ||
    value === "unfocusable" ||
    value === "origin_changed"
  ) {
    return value;
  }
  throw new Error(`Unexpected login field lookup result: ${resultJson}`);
}

/**
 * Page script that focuses one login field and selects its text, so the typed text replaces it.
 * It re-checks the origin in the task that focuses, so a navigation since `focused()` resolved stops
 * the fill. Typing is a separate bridge command: a page that navigates or moves focus between the
 * two can still receive the text.
 */
export function buildFocusLoginFieldFunction(origin: string, field: LoginField): string {
  return `() => {
  if (location.origin !== ${JSON.stringify(origin)}) return "origin_changed";
  const usable = (input) =>
    !input.disabled && !input.readOnly && input.getClientRects().length > 0;
  const inputs = Array.from(document.querySelectorAll("input")).filter(usable);
  const password = inputs.find((input) => input.type === "password") ?? null;
  const textLike = inputs.filter((input) => ["text", "email", "tel"].includes(input.type));
  const named = (input) => /username|email/i.test(input.autocomplete || "");
  let target = null;
  if (${JSON.stringify(field)} === "password") {
    target = password;
  } else if (password) {
    const before = textLike.filter(
      (input) => input.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    target = before.findLast(named) ?? before.at(-1) ?? null;
  } else {
    target = textLike.find(named) ?? (textLike.length === 1 ? textLike[0] : null);
  }
  if (!target) return "missing";
  target.focus();
  if (document.activeElement !== target) return "unfocusable";
  target.select();
  return "focused";
}`;
}
