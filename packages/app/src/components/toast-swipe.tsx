import { useMemo, type ReactNode } from "react";
import { Gesture, GestureDetector, PointerType } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/** Distance a swipe has to travel before letting go dismisses the toast. */
const DISMISS_DISTANCE = 56;
/** Release speed (px/s) that dismisses the toast however short the swipe was. */
const DISMISS_VELOCITY = 600;
/** Movement before the pan claims the touch, so a tap still reaches the toast's button. */
const ACTIVATION_OFFSET = 10;
const FLING_DISTANCE = 400;
const SETTLE_MS = 160;

/**
 * Lets the user throw a toast away: sideways, or toward the edge it is anchored to. Pauses the
 * auto-dismiss timer while the finger is down and resumes it if the toast springs back. A mouse
 * leaves resuming to hover, since the cursor is still over the toast when the drag ends.
 */
export function ToastSwipe({
  enabled,
  edge,
  onDismiss,
  onPause,
  onResume,
  children,
}: {
  /** Off for a toast its owner keeps on screen whatever `onDismiss` does. */
  enabled: boolean;
  /** The screen edge the toast sits against; swiping toward it dismisses. */
  edge: "top" | "bottom";
  onDismiss: () => void;
  onPause: () => void;
  onResume: () => void;
  children: ReactNode;
}) {
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);

  const gesture = useMemo(() => {
    const towardEdge = edge === "top" ? -1 : 1;
    return Gesture.Pan()
      .enabled(enabled)
      .activeOffsetX([-ACTIVATION_OFFSET, ACTIVATION_OFFSET])
      .activeOffsetY(edge === "top" ? -ACTIVATION_OFFSET : ACTIVATION_OFFSET)
      .onStart(() => {
        scheduleOnRN(onPause);
      })
      .onUpdate((event) => {
        translateX.value = event.translationX;
        // Only follow the finger toward the anchored edge; resist the other way.
        const y = event.translationY * towardEdge;
        translateY.value = (y > 0 ? y : y / 4) * towardEdge;
      })
      .onEnd((event) => {
        const horizontal =
          Math.abs(event.translationX) > DISMISS_DISTANCE ||
          Math.abs(event.velocityX) > DISMISS_VELOCITY;
        const vertical =
          event.translationY * towardEdge > DISMISS_DISTANCE / 2 ||
          event.velocityY * towardEdge > DISMISS_VELOCITY;
        if (horizontal) {
          const direction = (event.translationX || event.velocityX) < 0 ? -1 : 1;
          flingOut(translateX, direction * FLING_DISTANCE, onDismiss);
          return;
        }
        if (vertical) {
          flingOut(translateY, towardEdge * FLING_DISTANCE, onDismiss);
          return;
        }
        translateX.value = withTiming(0, { duration: SETTLE_MS });
        translateY.value = withTiming(0, { duration: SETTLE_MS });
        if (event.pointerType !== PointerType.MOUSE) scheduleOnRN(onResume);
      });
  }, [enabled, edge, onDismiss, onPause, onResume, translateX, translateY]);

  const animatedStyle = useAnimatedStyle(() => {
    const distance = Math.max(Math.abs(translateX.value), Math.abs(translateY.value));
    return {
      opacity: Math.max(0, 1 - distance / (DISMISS_DISTANCE * 3)),
      transform: [{ translateX: translateX.value }, { translateY: translateY.value }],
    };
  });

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={animatedStyle} collapsable={false}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

function flingOut(value: SharedValue<number>, to: number, onDismiss: () => void) {
  "worklet";
  value.value = withTiming(to, { duration: SETTLE_MS }, (finished) => {
    if (finished) scheduleOnRN(onDismiss);
  });
}
