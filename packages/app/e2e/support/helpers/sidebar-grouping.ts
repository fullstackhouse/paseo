import type { Page } from "@playwright/test";

/**
 * Specs were written against the project grouping (`sidebar-project-row-*`); new installs group
 * by status. Specs about grouping store or pick their own, and a stored value is never replaced.
 * The `metroTest` fixture calls it for every spec.
 */
export async function seedProjectGrouping(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (!localStorage.getItem("sidebar-view")) {
      localStorage.setItem(
        "sidebar-view",
        JSON.stringify({ state: { groupMode: "project" }, version: 8 }),
      );
    }
  });
}
