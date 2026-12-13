import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { View } from "react-native";
import { useRevealInScroll } from "@/components/ui/reveal-in-scroll";

/**
 * How long the focused activity is kept in view while the pane lays out. Markdown bodies above it take their
 * height a moment after mounting, so a single reveal lands short.
 */
const SETTLE_MS = 2000;

interface PrActivityFocusValue {
  activityId: string | undefined;
  /** Bumped when the pane's size changes while settling; the focused activity reveals itself again. */
  layoutVersion: number;
}

const PrActivityFocusContext = createContext<PrActivityFocusValue>({
  activityId: undefined,
  layoutVersion: 0,
});

export function PrActivityFocusProvider({
  activityId,
  children,
}: {
  activityId: string | undefined;
  children: ReactNode;
}) {
  const [layoutVersion, setLayoutVersion] = useState(0);
  const settleUntil = useRef(0);
  useEffect(() => {
    settleUntil.current = activityId ? Date.now() + SETTLE_MS : 0;
  }, [activityId]);
  const handleLayout = useCallback(() => {
    if (Date.now() < settleUntil.current) setLayoutVersion((version) => version + 1);
  }, []);
  const value = useMemo(() => ({ activityId, layoutVersion }), [activityId, layoutVersion]);
  return (
    <PrActivityFocusContext.Provider value={value}>
      <View collapsable={false} onLayout={handleLayout}>
        {children}
      </View>
    </PrActivityFocusContext.Provider>
  );
}

/** Whether this activity is the focused one, and the ref that scrolls it into view when it is. */
export function usePrActivityFocus(activityId: string) {
  const context = useContext(PrActivityFocusContext);
  const focused = context.activityId === activityId;
  const revealVersion = focused ? context.layoutVersion : null;
  const ref = useRef<View>(null);
  const reveal = useRevealInScroll();
  useEffect(() => {
    if (revealVersion !== null) reveal(ref.current);
  }, [revealVersion, reveal]);
  return { focused, ref };
}
