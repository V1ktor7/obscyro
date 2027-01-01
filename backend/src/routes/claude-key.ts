import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { AppError } from "../lib/errors.js";
import { recordAudit } from "../services/audit.js";
import { keyStatus, removeKey, saveKey } from "../services/claude-key.js";
import { accessOf } from "../services/desktop-app.js";
import { confirmCode, resolveUserIdForApiKey } from "../services/login.js";

const errorEnvelope = z.object({ error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }) });
const refused = { 400: errorEnvelope, 401: errorEnvelope, 403: errorEnvelope, 429: errorEnvelope, 502: errorEnvelope, 503: errorEnvelope };
const status = z.object({
  from: z.enum(["studio", "server"]).nullable(),
  ends: z.string().nullable(),
  savedAt: z.string().nullable(),
  savedBy: z.string().nullable(),
  state: z.enum(["accepted", "refused", "unknown"]).nullable(),
  unreadable: z.boolean(),
});
const code = z.string().min(1).max(500);

/**
 * The key serves every organisation of the server, so an organisation's own
 * administrator is not enough: only the account that may share (`may_grant`,
 * set by migration 091 and by no route) reads or changes it.
 */
async function keeper(req: FastifyRequest): Promise<string> {
  const userId = req.apiKey ? await resolveUserIdForApiKey(req.db, req.apiKey.id) : null;
  if (!userId) throw new AppError("INVALID_API_KEY", "API key required.", 401);
  if (!(await accessOf(req.db, userId)).mayGrant) throw new AppError("FORBIDDEN", "This account does not manage the server's Claude key.", 403);
  return userId;
}

const claudeKeyRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/claude-key",
    {
      schema: {
        summary: "Which Claude key this server uses, and whether Claude accepts it",
        description: "Gives the last four characters, never the key. Claude is asked for its list of models to try it, which costs nothing. 403 to any account that does not manage it.",
        tags: ["admin"],
        response: { 200: status, ...refused },
      },
    },
    async (req) => {
      await keeper(req);
      return keyStatus(req.db);
    },
  );

  app.put(
    "/claude-key",
    {
      schema: {
        summary: "Replace the server's Claude key",
        description: "Asks the access code again, tries the key with Claude, then keeps it encrypted. In use at once, without a restart. A refused key changes nothing. The audit log says who and when, without the key.",
        tags: ["admin"],
        body: z.object({ key: z.string().min(1).max(400), code }),
        response: { 200: status, ...refused },
      },
    },
    async (req) => {
      const userId = await keeper(req);
      await confirmCode(req.db, userId, req.body.code);
      await saveKey(req.db, userId, req.body.key);
      await recordAudit(req.db, { actorUserId: userId, action: "claude_key.replace", resourceType: "server_key", resourceId: "anthropic" });
      return keyStatus(req.db);
    },
  );

  app.delete(
    "/claude-key",
    {
      schema: {
        summary: "Remove the key pasted in the Studio",
        description: "Asks the access code again. The server goes back to its ANTHROPIC_API_KEY variable, if it has one.",
        tags: ["admin"],
        body: z.object({ code }),
        response: { 200: status, ...refused },
      },
    },
    async (req) => {
      const userId = await keeper(req);
      await confirmCode(req.db, userId, req.body.code);
      await removeKey(req.db);
      await recordAudit(req.db, { actorUserId: userId, action: "claude_key.remove", resourceType: "server_key", resourceId: "anthropic" });
      return keyStatus(req.db);
    },
  );
};

export default claudeKeyRoutes;
