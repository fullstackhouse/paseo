import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { preloadMarkdownParser } from "react-native-enriched-markdown";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MarkdownRenderer } from "./renderer";

const COLUMN_WIDTH = 800;

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  await preloadMarkdownParser();
  container = document.createElement("div");
  container.style.width = `${COLUMN_WIDTH}px`;
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function png(width: number, height: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.fillRect(0, 0, width, height);
  return canvas.toDataURL("image/png");
}

async function renderedImageSize(markdown: string) {
  const client = new QueryClient();
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <MarkdownRenderer text={markdown} />
      </QueryClientProvider>,
    ),
  );
  let image: HTMLImageElement | null = null;
  await expect
    .poll(() => {
      image = container.querySelector<HTMLImageElement>('img[alt="Shot"]');
      return image?.complete === true && image.naturalWidth > 0;
    })
    .toBe(true);
  const { width, height } = image!.getBoundingClientRect();
  return { width: Math.round(width), height: Math.round(height) };
}

it("shows a small image on its own line at its natural size", async () => {
  expect(await renderedImageSize(`![Shot](${png(120, 30)})`)).toEqual({ width: 120, height: 30 });
});

it("fits a large image into the column and the height limit, keeping its shape", async () => {
  expect(await renderedImageSize(`![Shot](${png(1600, 400)})`)).toEqual({
    width: COLUMN_WIDTH,
    height: 200,
  });
  expect(await renderedImageSize(`![Shot](${png(1000, 2000)})`)).toEqual({
    width: 160,
    height: 320,
  });
});

// The markup of a review bot's button: a linked high-resolution badge with its display size.
it("shows a linked HTML image at the size its attributes declare", async () => {
  const badge = `<a href="https://example.com/run"><picture><source media="(prefers-color-scheme: dark)" srcset="https://example.com/dark.svg"><img alt="Shot" src="${png(387, 84)}" width="129" height="28"></picture></a>\n<sup>Need help?</sup>`;
  expect(await renderedImageSize(badge)).toEqual({ width: 129, height: 28 });
});

it.each([
  ['width="100"', { width: 100, height: 50 }],
  ['height="50px"', { width: 100, height: 50 }],
  ['width="25%"', { width: 200, height: 100 }],
  ['width="auto"', { width: 400, height: 200 }],
])("sizes an HTML image declaring only %s", async (attribute, expected) => {
  expect(await renderedImageSize(`<img alt="Shot" src="${png(400, 200)}" ${attribute}>`)).toEqual(
    expected,
  );
});
