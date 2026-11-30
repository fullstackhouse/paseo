import { describe, expect, it } from "vitest";
import { parseProjectKeyRemote } from "./project-key-remote";

describe("parseProjectKeyRemote", () => {
  it("reads host and path from a remote project key", () => {
    expect(parseProjectKeyRemote("remote:github.com/example/shared")).toEqual({
      host: "github.com",
      path: "example/shared",
    });
  });

  it("keeps a non-default port on the host and drops the subdirectory", () => {
    expect(parseProjectKeyRemote("remote:git.example.test:2222/team/mono#subdir:apps/web")).toEqual(
      { host: "git.example.test:2222", path: "team/mono" },
    );
  });

  it("returns null for local and host-scoped path keys", () => {
    expect(parseProjectKeyRemote("/Users/dev/code/shared")).toBeNull();
    expect(parseProjectKeyRemote("host:server-1:/srv/shared")).toBeNull();
    expect(parseProjectKeyRemote(null)).toBeNull();
    expect(parseProjectKeyRemote(undefined)).toBeNull();
  });

  it("returns null for a remote key without a path", () => {
    expect(parseProjectKeyRemote("remote:github.com")).toBeNull();
    expect(parseProjectKeyRemote("remote:github.com/")).toBeNull();
  });
});
