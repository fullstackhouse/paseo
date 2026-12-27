import type { ReactElement } from "react";
import type { StyleProp, ViewStyle } from "react-native";

export interface SortableCardsProps<T> {
  data: T[];
  keyExtractor: (item: T) => string;
  renderCard: (item: T) => ReactElement;
  /** `scroll` is a single line, so a dragged card stays on it; `grid` lets it cross between lines. */
  layout: "grid" | "scroll";
  cellStyle: StyleProp<ViewStyle>;
  disabled: boolean;
  /** Every card in its new order, after a drop that moved one. */
  onReorder: (data: T[]) => void;
}
