import type { TextStyle, ViewStyle } from "react-native";
import type { DiagramDimensions } from "./render-model";

export const MAX_PREVIEW_HEIGHT = 480;
/** Room for the expand button (8px offset + a touch-sized button) on very wide diagrams. */
export const MIN_PREVIEW_HEIGHT = 56;

export function getDiagramBoxStyle(style: TextStyle): ViewStyle {
  return {
    backgroundColor: style.backgroundColor,
    borderColor: style.borderColor,
    borderRadius: style.borderRadius,
    borderWidth: style.borderWidth,
    padding: style.padding,
  };
}

/**
 * The diagram scales down to the frame's width and keeps its aspect ratio, so the frame's height
 * has to follow that width. Sizing it to the diagram's natural height leaves a wide diagram as a
 * thin strip in the middle of a mostly empty box. A diagram narrower than the frame keeps its
 * natural size.
 */
export function getDiagramPreviewHeight(diagram: DiagramDimensions, frameWidth: number): number {
  const fitted =
    frameWidth > 0 && diagram.width > frameWidth
      ? (diagram.height * frameWidth) / diagram.width
      : diagram.height;
  return Math.min(MAX_PREVIEW_HEIGHT, Math.max(MIN_PREVIEW_HEIGHT, Math.ceil(fitted)));
}
