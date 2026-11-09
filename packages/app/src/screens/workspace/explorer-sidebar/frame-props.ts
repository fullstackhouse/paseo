import type { ReactNode } from "react";

export interface ExplorerFrameProps {
  children: ReactNode;
  isWorkspaceActive: boolean;
  surfaceColor?: string;
}
