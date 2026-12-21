import type { CheckoutDiffImageSource, ParsedDiffFile } from "@getpaseo/protocol/messages";
import type { InlineReviewActions } from "@/review";
import type { ReviewableDiffTarget } from "@/utils/diff-layout";
import type { DiffHorizontalOffsets } from "./horizontal-offsets";

export interface DiffScrollState {
  verticalOffset: number;
  horizontalOffsets: DiffHorizontalOffsets;
}

/** Where the diff pane loads both sides of a changed image from. */
export interface DiffImagePreviewSource {
  serverId: string;
  cwd: string;
  source: CheckoutDiffImageSource;
}

interface DiffDocumentBaseProps {
  files: ParsedDiffFile[];
  /** Set when the host can serve image bytes; binary images then render as previews. */
  imagePreview?: DiffImagePreviewSource;
  /** Scrollable space kept below the last line so a floating control never traps content. */
  contentInsetBottom?: number;
  /** Preserves vertical and per-file horizontal scroll offsets across panel unmount/remount cycles. */
  scrollStateRef?: { current: DiffScrollState };
  displayPreferences: {
    layout: "unified" | "split";
    wrapLines: boolean;
    codeFontSize: number;
    monoFontFamily: string;
  };
}

export interface WorkingDiffWorkspaceFileDragScope {
  serverId: string;
  workspaceId: string;
  resolvePath: (path: string) => string;
}

export interface WorkingDiffMode {
  kind: "working";
  reviewActions?: InlineReviewActions;
  onFilePress?: (path: string) => void;
  focusPath?: string;
  focusRequestId?: number;
  onFocusConsumed?: (requestKey: string) => void;
  workspaceFileDragScope?: WorkingDiffWorkspaceFileDragScope;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  onCopyPath?: (path: string) => void;
  onCopyRelativePath?: (path: string) => void;
  onReveal?: (path: string) => void;
  revealTargetName?: string;
  onDownload?: (path: string) => void;
  onDuplicate?: (path: string) => void;
  onRevert?: (path: string, oldPath?: string) => void;
  /** Reads a file's current text, so hunk headers can reveal the unchanged lines between hunks. */
  loadFileContent?: (path: string) => Promise<string>;
}

export type DiffDocumentProps = DiffDocumentBaseProps &
  (
    | {
        mode: WorkingDiffMode;
        collapseState: {
          paths: readonly string[];
          onChange: (paths: string[]) => void;
        };
      }
    | { mode: { kind: "commit" }; collapseState?: never }
  );

export interface DiffTypography {
  family: string;
  size: number;
  lineHeight: number;
}

export interface DiffPalette {
  surface: string;
  headerSurface: string;
  border: string;
  foreground: string;
  foregroundMuted: string;
  addition: string;
  deletion: string;
  additionBackground: string;
  deletionBackground: string;
  emptyBackground: string;
  selection: string;
  headerActiveSurface: string;
  headerBorder: string;
  statusSuccess: string;
  statusDanger: string;
  statusWarning: string;
  syntax: Record<string, string>;
}

export interface DiffHeaderTypography {
  family: string;
  size: number;
  statSize: number;
}

export interface DiffTokenRun {
  start: number;
  end: number;
  color: string;
}

export interface DiffFragment {
  start: number;
  end: number;
  text: string;
  width: number;
  top: number;
  baseline: number;
  graphemes: DiffGrapheme[];
}

export interface DiffGrapheme {
  start: number;
  end: number;
  text: string;
  width: number;
}

export interface DiffSourceIdentity {
  hunkIndex: number;
  lineIndex: number;
  side: "old" | "new";
}

/** The arrow a hunk header draws in its gutter when clicking it reveals hidden lines. */
export type DiffExpanderIcon = "up" | "down" | "both";

export interface DiffCell {
  type: "add" | "remove" | "context" | "header" | "empty";
  content: string;
  lineNumber: number | null;
  tokens: DiffTokenRun[];
  fragments: DiffFragment[];
  /** Monospace columns per visual line until this cell is measured. */
  estimatedWrapColumns?: number;
  reviewTarget: ReviewableDiffTarget | null;
  sourceIdentity: DiffSourceIdentity;
  expander?: DiffExpanderIcon;
}

export interface DiffLineRow {
  kind: "line";
  index: number;
  fileIndex: number;
  path: string;
  top: number;
  height: number;
  cells: [DiffCell] | [DiffCell | null, DiffCell | null];
  reviewHeight: number;
}

export interface DiffStatusRow {
  kind: "status";
  index: number;
  fileIndex: number;
  path: string;
  top: number;
  height: number;
  label: string;
  /** The row reserves room for a before/after preview instead of painting its label. */
  image: boolean;
}

export type DiffRow = DiffLineRow | DiffStatusRow;

export interface DiffFileSection {
  file: ParsedDiffFile;
  fileIndex: number;
  path: string;
  top: number;
  headerHeight: number;
  bodyTop: number;
  bodyHeight: number;
  bottom: number;
  gutterWidth: number;
  contentWidth: number;
  rowStart: number;
  rowEnd: number;
  isCollapsed: boolean;
}

export interface DiffDocumentModel {
  files: DiffFileSection[];
  rows: DiffRow[];
  height: number;
  lineHeight: number;
  layout: "unified" | "split";
  wrapLines: boolean;
  viewportWidth: number;
  reviewGeometryKey: string;
}

export interface TextMeasurer {
  measure(text: string, weight?: "regular" | "semibold"): number;
  measureAdvances?(graphemes: readonly string[]): number[];
  /** Same width as the last cumulative advance, without computing every position. */
  measureWidth?(graphemes: readonly string[]): number;
}

export interface BuildDiffDocumentModelInput {
  files: readonly ParsedDiffFile[];
  collapsedFilePaths: ReadonlySet<string>;
  layout: "unified" | "split";
  wrapLines: boolean;
  viewportWidth: number;
  typography: DiffTypography;
  measureText: TextMeasurer;
  palette: DiffPalette;
  reviewActions?: InlineReviewActions;
  labels: { binary: string; tooLarge: string };
  /** Height of an image preview row; image previews are off when absent. */
  imagePreviewHeight?: number;
  materializationWindow?: { top: number; height: number };
  /** Also measure the anchored row so relayout can restore its exact fragment. */
  materializationAnchor?: DiffScrollAnchor | null;
  /** A geometry-compatible model whose unchanged file measurements may be reused. */
  reuseFrom?: readonly DiffDocumentModel[];
}

export interface DiffCharacterPosition {
  fileIndex: number;
  rowIndex: number;
  cellIndex: number;
  side: "old" | "new";
  /** UTF-16 source offset within the canonical cell content. */
  sourceOffset: number;
}

export type DiffHit =
  | { kind: "header"; path: string }
  | {
      kind: "cell";
      target: ReviewableDiffTarget | null;
      position: DiffCharacterPosition;
      /** The grapheme under the pointer, which word gestures select from. */
      graphemeOffset: number;
      /** The pointer is over the line-number gutter rather than the code. */
      inGutter: boolean;
    };

export interface DiffSelection {
  anchor: DiffCharacterPosition;
  focus: DiffCharacterPosition;
}

export type DiffScrollAnchor =
  | { kind: "header"; path: string; viewportDelta: number }
  | {
      kind: "text";
      path: string;
      sourceIdentity: DiffSourceIdentity;
      /** Survives hunk renumbering, which shifts `sourceIdentity` when expansion merges hunks. */
      lineNumber: number | null;
      cellOffset: number;
      viewportDelta: number;
      /** For a hunk header: the first numbered line under it, where the view lands if the header merges away. */
      below?: { sourceIdentity: DiffSourceIdentity; lineNumber: number; viewportDelta: number };
    };

export type DiffSurfaceProps = DiffDocumentProps & {
  palette: DiffPalette;
  headerTypography: DiffHeaderTypography;
  collapsedFilePaths: ReadonlySet<string>;
  onToggleFile: (path: string) => void;
  /** Reveals hidden context lines at a hunk header that carries an expander. */
  onExpandHunk?: (path: string, hunkIndex: number) => void;
  selectedPath: string | null;
  onSelectPath: (path: string) => void;
};
