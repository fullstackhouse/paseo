import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { preloadMarkdownParser } from "react-native-enriched-markdown";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { i18n } from "@/i18n/i18next";
import { MarkdownRenderer } from "./renderer";

const CARD_WIDTH = 240;
const LONG_PATH = "/orgs/example/packages/container/<package>/versions/<version>/metadata/tags";

let root: Root;
let container: HTMLDivElement;

const toast = { show: () => () => {}, copied: () => {}, error: () => {} };
const queryClient = new QueryClient();

beforeEach(async () => {
  await i18n.changeLanguage("en");
  await preloadMarkdownParser();
  container = document.createElement("div");
  container.style.width = `${CARD_WIDTH}px`;
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
});

function render(text: string) {
  flushSync(() => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <ToastApiProvider api={toast}>
            <MarkdownRenderer text={text} />
          </ToastApiProvider>
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
}

it.each([
  ["inline code", `**Built:** \`GET ${LONG_PATH}\` and its tags`],
  ["inline code in a list", `- \`GET ${LONG_PATH}\``],
  ["prose", `Built: ${"a".repeat(120)}`],
])("wraps a long word in %s inside a narrow card", (_name, text) => {
  render(text);
  expect(container.textContent).not.toBe("");
  expect(container.scrollWidth).toBeLessThanOrEqual(CARD_WIDTH);
});

it("keeps a table's long code on one line, so the table scrolls", () => {
  render(["| Route | Use |", "| --- | --- |", `| \`${"a".repeat(80)}\` | Tags |`].join("\n"));
  const code = container.querySelector("td code")!;
  expect(code.getClientRects()).toHaveLength(1);
  expect(container.scrollWidth).toBeLessThanOrEqual(CARD_WIDTH);
});
