import { z } from "zod";

export const routeSchema = z.discriminatedUnion("store", [
  z.object({ store: z.enum(["claude", "pi"]), path: z.string().min(1) }).strict(),
  z
    .object({
      store: z.literal("omp"),
      path: z.string().min(1),
      credentialId: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      store: z.literal("keychain"),
      service: z.string().optional(),
      account: z.string().optional(),
    })
    .strict(),
  // CLAUDE_CODE_OAUTH_TOKEN in the environment. Carries no token: fetching never reads it.
  z.object({ store: z.literal("env") }).strict(),
]);
export const inputSchema = z
  .object({ route: routeSchema, accountKey: z.string().min(1).optional() })
  .strict();
export type UsageInput = z.infer<typeof inputSchema>;
