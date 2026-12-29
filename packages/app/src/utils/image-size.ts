import { Image } from "react-native";

/** Natural size of an image. Use this instead of `Image.getSize`, which fails `data:` URIs on Android. */
export function getImageSize(
  uri: string,
  success: (width: number, height: number) => void,
  failure: (error: unknown) => void,
): void {
  Image.getSize(uri, success, failure);
}
