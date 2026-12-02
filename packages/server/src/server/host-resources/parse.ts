import path from "node:path";

export interface ProcessRow {
  pid: number;
  ppid: number;
  rssBytes: number;
  cpuSeconds: number;
}

/** Parses `ps -axo pid=,ppid=,rss=,time=`. `rss` is KiB; `time` is `[[dd-]hh:]mm:ss[.cc]`. */
export function parsePsOutput(output: string): ProcessRow[] {
  const rows: ProcessRow[] = [];
  for (const line of output.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const pid = Number(parts[0]);
    const ppid = Number(parts[1]);
    const rssKib = Number(parts[2]);
    const cpuSeconds = parseCpuTime(parts[3] ?? "");
    if (!Number.isInteger(pid) || !Number.isInteger(ppid) || !Number.isFinite(rssKib)) continue;
    if (cpuSeconds === undefined) continue;
    rows.push({ pid, ppid, rssBytes: rssKib * 1024, cpuSeconds });
  }
  return rows;
}

export function parseCpuTime(value: string): number | undefined {
  const [dayPart, clockPart] = value.includes("-") ? value.split("-", 2) : [undefined, value];
  const days = dayPart === undefined ? 0 : Number(dayPart);
  const units = (clockPart ?? "").split(":").map(Number);
  if (!Number.isFinite(days) || units.length < 2 || units.length > 3) return undefined;
  if (units.some((unit) => !Number.isFinite(unit))) return undefined;
  const [hours, minutes, seconds] = units.length === 3 ? units : [0, units[0], units[1]];
  return days * 86_400 + (hours ?? 0) * 3_600 + (minutes ?? 0) * 60 + (seconds ?? 0);
}

/**
 * CPU seconds (user + system) from `/proc/<pid>/stat`. Fields 14 and 15 count clock ticks,
 * which Linux exposes to userspace at a fixed 100 per second. The command name in field 2 may
 * contain spaces and parentheses, so fields are counted from the last `)`.
 */
export function parseProcStatCpuSeconds(stat: string): number | undefined {
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const utime = Number(fields[11]);
  const stime = Number(fields[12]);
  if (!Number.isFinite(utime) || !Number.isFinite(stime)) return undefined;
  return (utime + stime) / 100;
}

/** Parses `lsof -a -d cwd -Fn -p ...`: `p<pid>` starts a process, `n<path>` is its cwd. */
export function parseLsofCwdOutput(output: string): Map<number, string> {
  const cwds = new Map<number, string>();
  let pid: number | null = null;
  for (const line of output.split("\n")) {
    if (line.startsWith("p")) {
      const parsed = Number(line.slice(1));
      pid = Number.isInteger(parsed) ? parsed : null;
    } else if (line.startsWith("n") && pid !== null) {
      cwds.set(pid, line.slice(1));
    }
  }
  return cwds;
}

/**
 * Memory in use on macOS, the way Activity Monitor counts it: app memory (anonymous minus
 * purgeable) plus wired plus compressed. `os.freemem()` there is only the free list, so a
 * healthy Mac with a full file cache would read as nearly out of memory.
 */
export function parseVmStatUsedBytes(output: string): number | undefined {
  const pageSize = Number(/page size of (\d+) bytes/.exec(output)?.[1]);
  const pages = (label: string): number | undefined => {
    const match = new RegExp(`^${label}:\\s+(\\d+)\\.?$`, "m").exec(output);
    return match ? Number(match[1]) : undefined;
  };
  const anonymous = pages("Anonymous pages");
  const purgeable = pages("Pages purgeable");
  const wired = pages("Pages wired down");
  const compressor = pages("Pages occupied by compressor");
  if (!(pageSize > 0)) return undefined;
  if (anonymous === undefined || purgeable === undefined) return undefined;
  if (wired === undefined || compressor === undefined) return undefined;
  return (Math.max(0, anonymous - purgeable) + wired + compressor) * pageSize;
}

/** Returns the pids reachable from `roots` through parent links, roots included. */
export function collectDescendants(rows: ProcessRow[], roots: number[]): Set<number> {
  const children = new Map<number, number[]>();
  for (const row of rows) {
    const list = children.get(row.ppid);
    if (list) list.push(row.pid);
    else children.set(row.ppid, [row.pid]);
  }
  const seen = new Set<number>();
  const queue = roots.filter((pid) => rows.some((row) => row.pid === pid));
  while (queue.length > 0) {
    const pid = queue.pop()!;
    if (seen.has(pid)) continue;
    seen.add(pid);
    for (const child of children.get(pid) ?? []) queue.push(child);
  }
  return seen;
}

export interface WorkspacePath {
  workspaceId: string;
  path: string;
}

/** The workspace whose path is the longest prefix of `cwd`, if any. */
export function matchWorkspace(cwd: string, paths: WorkspacePath[]): string | null {
  let best: WorkspacePath | null = null;
  for (const candidate of paths) {
    const root = candidate.path.endsWith(path.sep) ? candidate.path.slice(0, -1) : candidate.path;
    if (cwd !== root && !cwd.startsWith(root + path.sep)) continue;
    if (!best || root.length > best.path.length) best = { ...candidate, path: root };
  }
  return best?.workspaceId ?? null;
}
