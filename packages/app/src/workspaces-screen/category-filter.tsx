import { useCallback, useMemo, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useShallow } from "zustand/shallow";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import Folders from "lucide-react-native/icons/folders";
import { MenuRoot, MenuSurface, MenuTrigger } from "@/components/ui/menu";
import { isWeb } from "@/constants/platform";
import { ProjectCategoryOptions, projectCategorySelectionLabel } from "@/projects/categories/menu";
import {
  createProjectCategoryMatcher,
  resolveProjectCategorySelection,
  type ProjectCategorySelection,
} from "@/projects/categories/model";
import { useProjectCategoriesStore } from "@/projects/categories/store";
import { useWorkspacesViewStore } from "@/stores/workspaces-view-store";
import { density } from "@/styles/density";
import { ICON_SIZE, type Theme } from "@/styles/theme";

const MENU_WIDTH = 220;

const ThemedFolders = withUnistyles(Folders);
const ThemedChevronDown = withUnistyles(ChevronDown);
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

export interface ScreenCategory {
  selection: ProjectCategorySelection;
  /** Null when every project is shown. */
  matches: ((projectKey: string) => boolean) | null;
  select: (selection: ProjectCategorySelection) => void;
}

/** The category the screen is narrowed to: the one picked here, or else the sidebar's. */
export function useScreenCategory(): ScreenCategory {
  const picked = useWorkspacesViewStore((state) => state.category);
  const select = useWorkspacesViewStore((state) => state.setCategory);
  const state = useProjectCategoriesStore(
    useShallow(({ categories, assignments, selection }) => ({
      categories,
      assignments,
      selection: picked === undefined ? selection : picked,
    })),
  );
  return useMemo(
    () => ({
      selection: resolveProjectCategorySelection(state),
      matches: createProjectCategoryMatcher(state),
      select,
    }),
    [select, state],
  );
}

/** Looks like the host filter beside it. Absent until a category exists, like the sidebar's. */
export function CategoryFilter({
  selection,
  onSelect,
}: {
  selection: ProjectCategorySelection;
  onSelect: (selection: ProjectCategorySelection) => void;
}): ReactElement | null {
  const { t } = useTranslation();
  const categories = useProjectCategoriesStore((state) => state.categories);
  const triggerStyle = useCallback(
    ({ pressed, hovered = false }: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.trigger,
      (hovered || pressed) && styles.triggerActive,
    ],
    [],
  );
  if (categories.length === 0) return null;
  const label = projectCategorySelectionLabel({ selection, categories, t });
  return (
    <MenuRoot compactMode="sheet">
      <MenuTrigger
        style={triggerStyle}
        accessibilityRole={isWeb ? undefined : "button"}
        accessibilityLabel={`${t("sidebar.categories.switcher")}: ${label}`}
        testID="workspaces-category-filter"
      >
        <View style={styles.icon}>
          <ThemedFolders size={ICON_SIZE.sm} uniProps={mutedColorMapping} />
        </View>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.icon}>
          <ThemedChevronDown size={ICON_SIZE.sm} uniProps={mutedColorMapping} />
        </View>
      </MenuTrigger>
      <MenuSurface
        side="bottom"
        align="start"
        width={MENU_WIDTH}
        sheetTitle={t("sidebar.categories.label")}
        testID="workspaces-category-filter-content"
      >
        <ProjectCategoryOptions
          selection={selection}
          onSelect={onSelect}
          testIDPrefix="workspaces-category"
        />
      </MenuSurface>
    </MenuRoot>
  );
}

const styles = StyleSheet.create((theme) => ({
  trigger: {
    flexShrink: 1,
    minWidth: 0,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    minHeight: density.tightRowHeight,
    paddingVertical: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
  },
  triggerActive: { backgroundColor: theme.colors.surface2 },
  // A long name gives way, not the icons.
  icon: { flexShrink: 0 },
  label: {
    flexShrink: 1,
    minWidth: 0,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
  },
}));
