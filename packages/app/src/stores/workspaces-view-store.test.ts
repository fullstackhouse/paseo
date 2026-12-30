import { beforeEach, describe, expect, it } from "vitest";
import { useProjectCategoriesStore } from "@/projects/categories/store";
import { useWorkspacesViewStore } from "./workspaces-view-store";

const picked = () => useWorkspacesViewStore.getState().category;

describe("the Workspaces screen's category", () => {
  beforeEach(() => {
    useProjectCategoriesStore.setState({ selection: "cat_home" });
    useWorkspacesViewStore.setState({ category: undefined });
  });

  it("is a pick of its own that leaves the sidebar alone", () => {
    useWorkspacesViewStore.getState().setCategory("cat_work");
    expect(picked()).toBe("cat_work");
    expect(useProjectCategoriesStore.getState().selection).toBe("cat_home");
  });

  it("follows the sidebar again once the sidebar switches", () => {
    useWorkspacesViewStore.getState().setCategory(null);
    useProjectCategoriesStore.getState().assignProject("orbit", "cat_work");
    expect(picked()).toBeNull();
    useProjectCategoriesStore.getState().select("cat_work");
    expect(picked()).toBeUndefined();
  });
});
