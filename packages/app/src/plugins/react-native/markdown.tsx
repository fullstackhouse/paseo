import { Fragment, useMemo } from "react";
import type { MarkdownProps } from "@getpaseo/plugin/client/ui";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { MarkdownBlockStack } from "@/components/markdown/block-stack";
import { annotateMarkdown } from "@/components/markdown/annotations";
import { RemoteWorkspaceMarkdownLinks } from "@/components/markdown/workspace-links";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { usePluginInstallationServerId } from "../installation-provider";

function PluginMarkdown({ children, compact, afterBlock, workspace }: MarkdownProps) {
  const serverId = usePluginInstallationServerId();
  const runtimeClient = useHostRuntimeClient(serverId ?? "");
  const parts = useMemo(
    () =>
      afterBlock ? annotateMarkdown(children, afterBlock) : [{ source: children, startOffset: 0 }],
    [children, afterBlock],
  );
  if (!children) return null;

  const client = runtimeClient?.readFile ? runtimeClient : null;
  const hostProps = serverId ? { serverId, client } : {};
  const content = (
    <MarkdownBlockStack>
      {parts.map((part) => (
        <Fragment key={part.startOffset}>
          <MarkdownRenderer text={part.source} compact={compact} {...hostProps} />
          {part.after}
        </Fragment>
      ))}
    </MarkdownBlockStack>
  );
  if (!workspace) return content;
  return (
    <RemoteWorkspaceMarkdownLinks serverId={workspace.serverId} workspaceId={workspace.workspaceId}>
      {content}
    </RemoteWorkspaceMarkdownLinks>
  );
}

export const Markdown = Object.assign(PluginMarkdown, { supportsBlockAnnotations: true as const });
