import { Fragment, type ReactElement } from "react";
import { View } from "react-native";
import type { SortableCardsProps } from "./sortable-cards.types";

/** Native shows the cards in order without dragging: a hold on a card opens its menu there. */
export function SortableCards<T>({
  data,
  keyExtractor,
  renderCard,
  cellStyle,
}: SortableCardsProps<T>): ReactElement {
  return (
    <Fragment>
      {data.map((item) => (
        <View key={keyExtractor(item)} style={cellStyle}>
          {renderCard(item)}
        </View>
      ))}
    </Fragment>
  );
}
