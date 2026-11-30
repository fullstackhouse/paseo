import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { withPreviewCsp } from "./html-preview-csp";

// `allow-scripts` alone: the file gets an opaque origin, so a plan page can run
// its own scripts (Excalidraw, charts) but cannot reach the Paseo app's DOM,
// cookies, or storage, and cannot navigate the top window. Agent-written HTML is
// not trusted markup. No popup tokens — a preview is a viewer, not a browser, and
// escaping the sandbox to open one buys nothing for reading a local plan. The same
// isolation means real storage APIs throw inside the frame; the page gets an
// in-memory stand-in instead (html-preview-storage.ts), so nothing persists.
//
// A sandboxed frame may still navigate *itself*, and nothing in CSP stops that
// (see html-preview-csp.ts). That is the one hole left on web, it is bounded to
// the page's own contents, and it is documented in SECURITY.md rather than papered
// over with a directive browsers ignore.
const SANDBOX = "allow-scripts";

const iframeStyle = {
  flex: 1,
  minHeight: 0,
  border: "none",
  backgroundColor: "white",
} as const;

// The frame loads a small bootstrap page as a data URL, then receives the file by message
// and writes it into itself. A data URL of the whole file would be simpler, but Chromium
// refuses URLs over 2 MB and leaves the frame blank, which large generated pages (design
// atlases) exceed. A blob URL has no size limit, but Chromium blocks every fragment link
// inside a sandboxed blob document. document.write keeps the bootstrap's data URL, so
// fragment links still resolve within the preview.
//
// The bootstrap asks for the document instead of the app posting on load, so the written
// page never receives the message itself. If the page navigates its frame elsewhere and that
// page asks too, it gets only the document the frame already held (see html-preview-csp.ts).
const READY = "paseo-html-preview-ready";
const BOOTSTRAP_URL = `data:text/html;charset=utf-8,${encodeURIComponent(
  withPreviewCsp(
    `<script>addEventListener("message",function(e){if(e.source!==parent||typeof e.data!=="string")return;document.open();document.write(e.data);document.close()},{once:true});parent.postMessage(${JSON.stringify(READY)},"*")</script>`,
  ),
)}`;

let nextFrameKey = 0;

export function FileHtmlPreview({ html, testID }: { html: string; testID?: string }) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const frameKey = useMemo(() => {
    nextFrameKey += 1;
    return `${nextFrameKey}:${html.length}`;
  }, [html]);

  useEffect(() => {
    const document = withPreviewCsp(html);
    const deliver = (event: MessageEvent) => {
      const frame = frameRef.current?.contentWindow;
      if (!frame || event.source !== frame || event.data !== READY) return;
      frame.postMessage(document, "*");
    };
    window.addEventListener("message", deliver);
    return () => window.removeEventListener("message", deliver);
  }, [html]);

  return (
    // Each document loads in a new frame. The Source view keeps this preview mounted and hidden,
    // and it gets a changed document in the same render that shows it again. Chromium can leave a
    // reused frame blank when it navigates at that moment.
    <iframe
      key={frameKey}
      ref={frameRef}
      data-testid={testID}
      title={t("panels.file.filePanels.builtin.html")}
      src={BOOTSTRAP_URL}
      sandbox={SANDBOX}
      referrerPolicy="no-referrer"
      style={iframeStyle}
    />
  );
}
