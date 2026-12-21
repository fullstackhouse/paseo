import { useCallback, type ReactNode } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { DismissToast, ToastApi, ToastShowOptions } from "@/components/toast-host";
import { Button } from "@/components/ui/button";

/** A toast's message with one button after it, such as Undo. */
export function ActionToast({
  message,
  actionLabel,
  onAction,
  actionTrailing,
  actionTestID,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
  actionTrailing?: ReactNode;
  actionTestID?: string;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.message}>{message}</Text>
      <Button size="sm" onPress={onAction} testID={actionTestID} trailing={actionTrailing}>
        {actionLabel}
      </Button>
    </View>
  );
}

/**
 * Shows `message` with one button that closes the toast, then runs `onAction`. An action toast
 * stays up long enough to reach the button (`ACTION_TOAST_DURATION_MS`) unless `options` says
 * otherwise.
 */
export function showActionToast(
  toast: ToastApi,
  input: { message: string; actionLabel: string; onAction: () => void; actionTestID?: string },
  options?: Omit<ToastShowOptions, "layout">,
): DismissToast {
  const handle = dismissHandle();
  handle.dismiss = toast.show(<SelfDismissingActionToast {...input} handle={handle} />, {
    ...options,
    layout: "action",
  });
  return handle.dismiss;
}

/** Filled in once the toast is up, so its button can close it. */
interface DismissHandle {
  dismiss: DismissToast;
}

function dismissHandle(): DismissHandle {
  return { dismiss: () => {} };
}

function SelfDismissingActionToast({
  message,
  actionLabel,
  onAction,
  actionTestID,
  handle,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
  actionTestID?: string;
  handle: DismissHandle;
}) {
  const press = useCallback(() => {
    handle.dismiss();
    onAction();
  }, [handle, onAction]);
  return (
    <ActionToast
      message={message}
      actionLabel={actionLabel}
      onAction={press}
      actionTestID={actionTestID}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  message: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
  },
}));
