import { useMemo, type ReactElement, type ReactNode, type Ref } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import {
  DndContext,
  closestCenter,
  MouseSensor,
  TouchSensor,
  type Modifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useDragReorderState } from "@/components/drag-reorder";
import type { SortableCardsProps } from "./sortable-cards.types";

const restrictToHorizontalAxis: Modifier = ({ transform }) => ({ ...transform, y: 0 });
const SCROLL_MODIFIERS = [restrictToHorizontalAxis];

// A press that moves less stays a click on the card. Touch holds first, so a swipe still scrolls.
const MOUSE_OPTIONS = { activationConstraint: { distance: 6 } };
const TOUCH_OPTIONS = { activationConstraint: { delay: 180, tolerance: 8 } };

/**
 * Cards dragged by their whole body. There is no keyboard sensor: Enter and Space on a card
 * choose it.
 */
export function SortableCards<T>({
  data,
  keyExtractor,
  renderCard,
  layout,
  cellStyle,
  disabled,
  onReorder,
}: SortableCardsProps<T>): ReactElement {
  const { items, handlers } = useDragReorderState({
    data,
    keyExtractor,
    onDragEnd: onReorder,
    disabled,
  });
  const sensors = useSensors(
    useSensor(MouseSensor, MOUSE_OPTIONS),
    useSensor(TouchSensor, TOUCH_OPTIONS),
  );
  const ids = useMemo(() => items.map(keyExtractor), [items, keyExtractor]);
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={layout === "scroll" ? SCROLL_MODIFIERS : undefined}
      onDragStart={handlers.onDragStart}
      onDragCancel={handlers.onDragCancel}
      onDragEnd={handlers.onDragEnd}
    >
      <SortableContext items={ids} strategy={rectSortingStrategy} disabled={disabled}>
        {items.map((item) => {
          const id = keyExtractor(item);
          return (
            <SortableCell key={id} id={id} style={cellStyle}>
              {renderCard(item)}
            </SortableCell>
          );
        })}
      </SortableContext>
    </DndContext>
  );
}

function SortableCell({
  id,
  style,
  children,
}: {
  id: string;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}): ReactElement {
  // dnd-kit's `attributes` stay off: they would make the cell a second button around the card.
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const cellStyle = useMemo(
    () => [
      style,
      // CSS strings, which react-native-web passes through but React Native's types don't have.
      {
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.9 : 1,
        zIndex: isDragging ? 1 : 0,
      } as object,
    ],
    [isDragging, style, transform, transition],
  );
  return (
    <View {...listeners} ref={setNodeRef as unknown as Ref<View>} style={cellStyle}>
      {children}
    </View>
  );
}
