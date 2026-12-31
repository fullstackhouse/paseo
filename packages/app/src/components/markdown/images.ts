import { isNative, isWeb } from "@/constants/platform";
import { useMemo, useEffect, useId, useRef } from "react";
import { useFetchQueries } from "@/data/query";
import { createAssistantImageFileAcquisition } from "@/assistant-image/file-acquisition";
import {
  persistAttachmentFromBytes,
  resolveAttachmentPreviewUrl,
  releaseAttachmentPreviewUrl,
} from "@/attachments/service";
import { createAssistantImageAcquisitionCache } from "@/assistant-image/acquisition-cache";
import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import { resolveAssistantImageSource } from "@/utils/assistant-image-source";
import type { RasterImageDimensions } from "@/assistant-image/raster-dimensions";
import { getImageSize } from "@/utils/image-size";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AttachmentMetadata } from "@/attachments/types";
import { resolveMarkdownPreviewImageSource } from "./image-source";
import { prepareMarkdownSource, type MarkdownDestinations } from "./source";
import { readEmbeddedImageDimensions } from "./embedded-images";
import type { MarkdownImageSize } from "./image-size";
import { decodeMarkdownImage, getMarkdownImageStatus } from "./image-decoding";
import { useMarkdownOccurrenceContext } from "./occurrence-context";

interface AcquiredMarkdownImage {
  uri: string;
  attachment: AttachmentMetadata;
  dimensions: RasterImageDimensions | null;
}

function retainAcquiredImage({ uri, attachment }: AcquiredMarkdownImage) {
  const release = retainAttachmentForGarbageCollection(attachment.id);
  return () => {
    release();
    void releaseAttachmentPreviewUrl({ attachment, url: uri });
  };
}

const urls = createAssistantImageAcquisitionCache<AcquiredMarkdownImage>({
  capacity: 200,
  onRetain: retainAcquiredImage,
});

const ephemeralUrls = createAssistantImageAcquisitionCache<AcquiredMarkdownImage>({
  capacity: 64,
  onRetain: retainAcquiredImage,
  evictOnRelease: true,
});

export function retainEphemeralMarkdownOccurrence(scopeKey: string): () => void {
  return ephemeralUrls.retainScope(scopeKey);
}

export interface MarkdownImageContext {
  client?: Pick<DaemonClient, "readFileConditional"> | null;
  workspaceRoot?: string;
  serverId?: string;
  filePath?: string;
  itemTimestampMs?: number;
}

export function useMarkdownSource(
  text: string,
  context: MarkdownImageContext,
  links: {
    commandNames?: ReadonlySet<string>;
    forgeReferencePattern?: string;
    destinations?: MarkdownDestinations;
  } = {},
  /** Identity of this occurrence's image acquisitions. Defaults to context or one per call site. */
  occurrence?: string,
  options?: { ephemeral?: boolean },
) {
  const ownOccurrence = useId();
  const occurrenceContext = useMarkdownOccurrenceContext();
  const explicitOccurrence = occurrence ?? occurrenceContext.occurrenceKey;
  const isEphemeral =
    options?.ephemeral === true ||
    explicitOccurrence === undefined ||
    occurrenceContext.ephemeral === true;
  const occurrenceKey = explicitOccurrence ?? ownOccurrence;
  const targetCache = isEphemeral ? ephemeralUrls : urls;
  useEffect(
    () => (isEphemeral ? retainEphemeralMarkdownOccurrence(occurrenceKey) : undefined),
    [isEphemeral, occurrenceKey],
  );
  const itemTimestampMs = context.itemTimestampMs ?? occurrenceContext.itemTimestampMs;
  const { commandNames, forgeReferencePattern, destinations = "host" } = links;
  const httpsOnly = destinations === "https";
  const workspaceRoot = httpsOnly ? undefined : context.workspaceRoot;
  const prepared = useMemo(
    () =>
      prepareMarkdownSource(text, workspaceRoot, {
        supportsSvg: isWeb,
        commandNames,
        forgeReferencePattern,
        destinations,
      }),
    [text, workspaceRoot, commandNames, forgeReferencePattern, destinations],
  );
  const sources = useMemo(
    () => [...new Set(prepared.images.map((image) => image.source))],
    [prepared],
  );
  // Embedded images whose own bytes give their size need no query. A page can hold dozens, and each
  // query would hash the whole image into its key and rebuild the page when it settles.
  const measured = useMemo(
    () => sources.map((source) => readEmbeddedImageDimensions(source)),
    [sources],
  );
  // Memoized: fresh acquisitions every render restart the image queries and can freeze the app.
  const { client, filePath, serverId } = context;
  const contextWorkspaceRoot = context.workspaceRoot;
  const acquisitions = useMemo(
    () =>
      sources.map((source) => {
        if (httpsOnly) return null;
        const resolved = resolveMarkdownPreviewImageSource({
          source,
          markdownPath: filePath ?? "",
          workspaceRoot: contextWorkspaceRoot,
        });
        return createAssistantImageFileAcquisition({
          port: client
            ? {
                readFileConditional: (cwd, path, readOptions) =>
                  client.readFileConditional(cwd, path, readOptions),
                persist: persistAttachmentFromBytes,
              }
            : null,
          resolution: resolved
            ? resolveAssistantImageSource({
                source: resolved,
                workspaceRoot: contextWorkspaceRoot,
              })
            : null,
          serverId,
          occurrenceKey,
          itemTimestampMs,
          unavailableMessage: "Image unavailable",
        });
      }),
    [
      client,
      contextWorkspaceRoot,
      filePath,
      httpsOnly,
      itemTimestampMs,
      occurrenceKey,
      serverId,
      sources,
    ],
  );
  const results = useFetchQueries(
    acquisitions.map((acquisition, index) => ({
      queryKey: ["markdownImage", acquisition?.key ?? (measured[index] ? index : sources[index])],
      // A host that hasn't connected yet has no client. Its images stay pending until it does: the
      // key doesn't change when the client arrives, so a read that already failed would not run
      // again. Markdown with no host has no client to wait for and falls back to its alt text.
      enabled: acquisition !== null && (context.client != null || !context.serverId),
      immutableWhen: () => true,
      dataShape: "value",
      gcTime: 0,
      queryFn: async () => {
        if (!acquisition) throw new Error("No image acquisition");
        return targetCache.acquire(
          acquisition.key,
          async () => {
            const { attachment, dimensions } = await acquisition.locate();
            const uri = await resolveAttachmentPreviewUrl(attachment);
            return { attachment, uri, dimensions };
          },
          isEphemeral ? occurrenceKey : undefined,
        );
      },
    })),
  );
  const retainedEntries = results.flatMap((result, index) => {
    const acquisition = acquisitions[index];
    if (!result.data || !acquisition) return [];
    return [{ key: acquisition.key, value: result.data, acquisition }];
  });
  const retainedSignature = retainedEntries
    .map((entry) => `${entry.key}\0${entry.value.uri}`)
    .join("\u0001");
  const retainedEntriesRef = useRef(retainedEntries);
  retainedEntriesRef.current = retainedEntries;
  useEffect(() => {
    const releases = retainedEntriesRef.current.map(
      ({ key, value }) =>
        targetCache.acquireRetained(key, async () => value, isEphemeral ? occurrenceKey : undefined)
          .release,
    );
    return () => releases.forEach((release) => release());
  }, [isEphemeral, occurrenceKey, retainedSignature, targetCache]);
  useEffect(() => {
    if (typeof itemTimestampMs !== "number" || !Number.isFinite(itemTimestampMs)) {
      return;
    }
    for (const { acquisition, value } of retainedEntriesRef.current) {
      acquisition.seedSnapshot?.(
        { attachment: value.attachment, dimensions: value.dimensions },
        itemTimestampMs,
      );
    }
  }, [itemTimestampMs, retainedSignature]);
  const resolved = new Map<string, string>();
  const headerDimensions = sources.map(
    (_source, index) => measured[index] ?? results[index]?.data?.dimensions ?? null,
  );
  results.forEach((result, index) => {
    if (result.data) resolved.set(sources[index]!, result.data.uri);
  });
  const displayUrls = sources.map(
    (source) =>
      resolved.get(source) ?? (/^(https?:|data:|blob:)/i.test(source) ? source : undefined),
  );
  const decoded = useFetchQueries(
    displayUrls.map((uri, index) => ({
      queryKey: [
        "markdownImageDecode",
        occurrenceKey,
        measured[index] ? index : (uri ?? sources[index]),
      ],
      refetchOnReconnect: true,
      enabled: uri !== undefined && headerDimensions[index] === null,
      immutableWhen: () => true,
      dataShape: "value",
      gcTime: 0,
      queryFn: () => {
        if (!uri) throw new Error("No image URL to decode");
        return decodeMarkdownImage(uri, getImageSize);
      },
    })),
  );
  const naturalDimensions = sources.map(
    (_source, index) => headerDimensions[index] ?? decoded[index].data ?? null,
  );
  const statuses = sources.map((_source, index) =>
    getMarkdownImageStatus({
      canAcquire: acquisitions[index] !== null,
      url: displayUrls[index],
      acquisitionFailed: results[index].isError,
      decodeFailed: headerDimensions[index] === null && decoded[index].isError,
      decoded: naturalDimensions[index] !== null,
    }),
  );
  const unavailableImages = new Set(
    sources.filter((_source, index) => statuses[index] === "unavailable"),
  );
  // Chat rows keep a fixed image box; see MarkdownImageSizesContext.
  const imageSizes = isEphemeral ? new Map<string, MarkdownImageSize>() : null;
  for (const { source, size } of prepared.images) {
    if (size) imageSizes?.set(resolved.get(source) ?? source, size);
  }
  const pendingImages = new Set(sources.filter((_source, index) => statuses[index] === "pending"));
  const nativeImageSizes = new Map<string, RasterImageDimensions>();
  if (isNative && isEphemeral) {
    sources.forEach((source, index) => {
      const dimensions = naturalDimensions[index];
      if (dimensions) nativeImageSizes.set(source, dimensions);
    });
  }
  return {
    markdown: prepared.render(resolved, unavailableImages, pendingImages, nativeImageSizes),
    linkRecognition: prepared.linkRecognition,
    linkSource: prepared.linkSource,
    imageSizes,
    imageSources: Object.fromEntries([...resolved].map(([source, url]) => [url, source])),
  };
}
