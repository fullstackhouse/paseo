import { Image as ExpoImage } from "expo-image";
import { Image } from "react-native";

/**
 * React Native's Android `getSize` reads images through Fresco's encoded pipeline, which rejects
 * every `data:` URI ("Unsupported uri scheme for encoded image fetch"). expo-image decodes them.
 */
export function getImageSize(
  uri: string,
  success: (width: number, height: number) => void,
  failure: (error: unknown) => void,
): void {
  if (!/^data:/i.test(uri)) {
    Image.getSize(uri, success, failure);
    return;
  }
  void measureDataUri(uri).then(({ width, height }) => success(width, height), failure);
}

async function measureDataUri(uri: string): Promise<{ width: number; height: number }> {
  const image = await ExpoImage.loadAsync(uri);
  try {
    return { width: image.width, height: image.height };
  } finally {
    // The reference holds the decoded bitmap until it is garbage collected.
    image.release();
  }
}
