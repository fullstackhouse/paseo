interface ExternalUrlOwner {
  open(url: string): Promise<void>;
}

const EXTERNAL_PROTOCOLS = new Set(["http:", "https:"]);

const asExternalUrl = (input: unknown): URL | undefined => {
  if (typeof input !== "string" || !URL.canParse(input)) return undefined;
  const candidate = new URL(input);
  return EXTERNAL_PROTOCOLS.has(candidate.protocol) ? candidate : undefined;
};

export function createExternalUrlOpener(owner: ExternalUrlOwner) {
  return async (candidate: unknown): Promise<void> => {
    const url = asExternalUrl(candidate);
    if (url === undefined) {
      throw new Error("Only HTTP(S) URLs can open externally.");
    }
    return owner.open(url.href);
  };
}

/**
 * Window-open handler for the app's own window. Paseo never opens pages in a window of its own: such a window
 * shares no sign-ins with the user's browser, so a private GitHub page shows a 404 there. A web link goes to the
 * system browser instead, and anything else is dropped.
 */
export function createAppWindowOpenHandler(owner: ExternalUrlOwner) {
  return ({ url }: { url: string }): { action: "deny" } => {
    const external = asExternalUrl(url);
    if (external) {
      owner.open(external.href).catch(() => undefined);
    }
    return { action: "deny" };
  };
}
