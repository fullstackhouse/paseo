import { describe, expect, it } from "vitest";
import type { FileReadResult } from "@getpaseo/client/internal/daemon-client";
import { findHistoryImagePaths, readHistoryImages } from "./history-images";

const HASH = "a".repeat(64);
const OTHER = "b".repeat(64);
const DIR = "/tmp/paseo-attachments-x1";

function image(path: string): string {
  return `![image](${path})`;
}

describe("findHistoryImagePaths", () => {
  it("finds the images the source host materialized, oldest first, without repeats", () => {
    const text = [
      image(`${DIR}/${HASH}.png`),
      image("/home/me/diagram.png"),
      image(`${DIR}/${OTHER}.jpg`),
      image(`${DIR}/${HASH}.png`),
    ].join("\n");
    expect(findHistoryImagePaths(text)).toEqual([`${DIR}/${OTHER}.jpg`, `${DIR}/${HASH}.png`]);
  });

  it("keeps the 10 most recent", () => {
    const paths = Array.from(
      { length: 12 },
      (_, index) => `${DIR}/${String(index).padStart(64, "0")}.png`,
    );
    expect(findHistoryImagePaths(paths.map(image).join("\n"))).toEqual(paths.slice(2));
  });
});

describe("readHistoryImages", () => {
  it("sends image data and skips images the source can no longer read", async () => {
    const reads: string[] = [];
    const images = await readHistoryImages({
      text: [image(`${DIR}/${HASH}.png`), image(`${DIR}/${OTHER}.png`)].join("\n"),
      sourceCwd: "/home/me/shop-api",
      readFile: async (cwd, path) => {
        reads.push(`${cwd}|${path}`);
        if (path.includes(OTHER)) throw new Error("File unavailable.");
        const file: FileReadResult = {
          bytes: new Uint8Array([104, 105]),
          mime: "image/png",
          size: 2,
          path,
          kind: "image",
          modifiedAt: "2026-12-02T00:00:00.000Z",
        };
        return file;
      },
    });
    expect(reads).toEqual([`/|${DIR}/${HASH}.png`, `/|${DIR}/${OTHER}.png`]);
    expect(images).toEqual([{ data: "aGk=", mimeType: "image/png" }]);
  });
});
