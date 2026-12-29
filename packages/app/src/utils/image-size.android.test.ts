import { Image } from "react-native";
import { afterEach, expect, it, vi } from "vitest";
import { getImageSize } from "./image-size.android";

const { loadAsync } = vi.hoisted(() => ({ loadAsync: vi.fn() }));
vi.mock("expo-image", () => ({ Image: { loadAsync } }));

afterEach(() => {
  vi.restoreAllMocks();
  loadAsync.mockReset();
});

const measure = (uri: string) =>
  new Promise<[number, number]>((resolve, reject) =>
    getImageSize(uri, (width, height) => resolve([width, height]), reject),
  );

// Fresco's encoded pipeline, as React Native 0.86 uses it on Android.
function rejectDataUrisLikeFresco() {
  return vi.spyOn(Image, "getSize").mockImplementation(((
    uri: string,
    success: (width: number, height: number) => void,
    failure: (error: unknown) => void,
  ) => {
    if (uri.startsWith("data:")) failure(new Error("Unsupported uri scheme"));
    else success(20, 10);
  }) as typeof Image.getSize);
}

it("measures a data URI and frees its bitmap", async () => {
  rejectDataUrisLikeFresco();
  const release = vi.fn();
  loadAsync.mockResolvedValue({ width: 1440, height: 1000, release });

  await expect(measure("data:image/png;base64,AAAA")).resolves.toEqual([1440, 1000]);
  expect(release).toHaveBeenCalledOnce();
});

it("reports a data URI that can't be decoded", async () => {
  rejectDataUrisLikeFresco();
  loadAsync.mockRejectedValue(new Error("broken"));

  await expect(measure("data:image/png;base64,AAAA")).rejects.toThrow("broken");
});

it("leaves other URIs to React Native", async () => {
  rejectDataUrisLikeFresco();

  await expect(measure("https://example.com/a.png")).resolves.toEqual([20, 10]);
  expect(loadAsync).not.toHaveBeenCalled();
});
