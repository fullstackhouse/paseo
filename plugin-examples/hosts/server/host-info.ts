import { hostname } from "node:os";

export function readHostInfo() {
  return { hostname: hostname() };
}
