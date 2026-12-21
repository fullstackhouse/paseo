import { useMemo } from "react";
import type { ToastApi, ToastOptions } from "@getpaseo/plugin/client/ui";
import { showActionToast } from "@/components/action-toast";
import { useToast as useAppToast } from "@/contexts/toast-api-context";

export function useToast(): ToastApi {
  const toast = useAppToast();
  return useMemo(
    () => ({
      show(message: string, options?: ToastOptions) {
        const { action, ...rest } = options ?? {};
        if (!action) return toast.show(message, rest);
        return showActionToast(
          toast,
          { message, actionLabel: action.label, onAction: action.onPress },
          rest,
        );
      },
      error(message: string) {
        toast.error(message);
      },
    }),
    [toast],
  );
}
