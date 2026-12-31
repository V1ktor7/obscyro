import { Readable } from "node:stream";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { AppError, BadRequest, NotFound } from "../lib/errors.js";
import { recordAudit } from "../services/audit.js";
import { accessOf, assertMay, begin, bytesOf, current, finish, give, PART, people, putPart, takeBack } from "../services/desktop-app.js";
import { confirmCode, resolveUserIdForApiKey } from "../services/login.js";

const errorEnvelope = z.object({ error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }) });
const refused = { 400: errorEnvelope, 403: errorEnvelope, 404: errorEnvelope };
const done = z.object({ ok: z.literal(true) });
const byId = z.object({ id: z.string().uuid() });

async function caller(req: FastifyRequest): Promise<string> {
  const userId = req.apiKey ? await resolveUserIdForApiKey(req.db, req.apiKey.id) : null;
  if (!userId) throw new AppError("INVALID_API_KEY", "API key required.", 401);
  return userId;
}

/** Every change of access and every download is written down, with who did it. */
const note = (req: FastifyRequest, actorUserId: string, action: string, resourceId: string, metadata: Record<string, unknown> = {}) =>
  recordAudit(req.db, { actorUserId, action, resourceType: "desktop_app", resourceId, metadata });

const desktopAppRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/desktop-app",
    {
      schema: {
        summary: "Whether the caller may download the desktop application, and which version",
        description: "An account without access learns only that it has none.",
        tags: ["desktop-app"],
        response: {
          200: z.object({
            mayDownload: z.boolean(),
            mayGrant: z.boolean(),
            installer: z.object({ version: z.string(), size: z.number(), sha256: z.string(), createdAt: z.string() }).nullable(),
          }),
        },
      },
    },
    async (req) => {
      const a = await accessOf(req.db, await caller(req));
      return { ...a, installer: a.mayDownload ? await current(req.db) : null };
    },
  );

  app.get(
    "/desktop-app/installer",
    { schema: { summary: "Download the Windows installer", description: "Refused with 403 to an account it was not shared with. Audited.", tags: ["desktop-app"] } },
    async (req, reply) => {
      const userId = await caller(req);
      await assertMay(req.db, userId, "download");
      const file = await current(req.db);
      if (!file) throw NotFound("NO_INSTALLER", "No installer was put here yet.");
      await note(req, userId, "desktop_app.download", file.id, { version: file.version });
      return reply
        .header("content-type", "application/octet-stream")
        .header("content-length", file.size)
        .header("content-disposition", `attachment; filename="Obscyro-Setup-${file.version}.exe"`)
        .header("cache-control", "private, no-store")
        .send(Readable.from(bytesOf(req.db, file.id, file.size)));
    },
  );

  app.get(
    "/desktop-app/access",
    {
      schema: {
        summary: "Who the desktop application is shared with",
        description: "For whoever may share it.",
        tags: ["desktop-app"],
        response: { 200: z.object({ people: z.array(z.object({ userId: z.string(), name: z.string(), email: z.string(), mayGrant: z.boolean() })) }), ...refused },
      },
    },
    async (req) => {
      await assertMay(req.db, await caller(req), "grant");
      return { people: await people(req.db) };
    },
  );

  app.post(
    "/desktop-app/access",
    {
      schema: {
        summary: "Share the desktop application with an existing account",
        description: "Gives the right to download, never the right to share. An email without an account is refused.",
        tags: ["desktop-app"],
        body: z.object({ email: z.string().trim().email() }),
        response: { 200: done, ...refused },
      },
    },
    async (req) => {
      const userId = await caller(req);
      await assertMay(req.db, userId, "grant");
      await note(req, userId, "desktop_app.access.give", await give(req.db, req.body.email, userId));
      return { ok: true as const };
    },
  );

  app.delete(
    "/desktop-app/access/:id",
    {
      schema: {
        summary: "Take back the access of an account",
        description: "It can no longer download. A copy already installed stays, and still needs an account to sign in.",
        tags: ["desktop-app"],
        params: byId,
        response: { 200: done, ...refused },
      },
    },
    async (req) => {
      const userId = await caller(req);
      await assertMay(req.db, userId, "grant");
      await takeBack(req.db, req.params.id);
      await note(req, userId, "desktop_app.access.take_back", req.params.id);
      return { ok: true as const };
    },
  );

  app.post(
    "/desktop-app/installer",
    {
      schema: {
        summary: "Start putting a new version of the installer",
        description: "Answers with the size of the parts to send. The version in place stays until the new one is complete. Asks for the access code as well as the key, here and at the end: installed applications run what is put here by themselves.",
        tags: ["desktop-app"],
        body: z.object({ version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/), size: z.number().int().positive(), code: z.string().min(1).max(500) }),
        response: { 200: z.object({ id: z.string(), part: z.number() }), ...refused },
      },
    },
    async (req) => {
      const userId = await caller(req);
      await assertMay(req.db, userId, "grant");
      await confirmCode(req.db, userId, req.body.code);
      return { id: await begin(req.db, req.body.version, req.body.size, userId), part: PART };
    },
  );

  app.post(
    "/desktop-app/installer/:id/parts/:n",
    {
      bodyLimit: PART,
      schema: {
        summary: "One part of the installer, as raw bytes",
        tags: ["desktop-app"],
        params: byId.extend({ n: z.coerce.number().int().nonnegative() }),
        response: { 200: done, ...refused },
      },
    },
    async (req) => {
      await assertMay(req.db, await caller(req), "grant");
      if (!Buffer.isBuffer(req.body)) throw BadRequest("BAD_PART", "Send the part as application/octet-stream.");
      await putPart(req.db, req.params.id, req.params.n, req.body);
      return { ok: true as const };
    },
  );

  app.post(
    "/desktop-app/installer/:id/finish",
    {
      schema: {
        summary: "Check the installer arrived whole, and put it in place",
        tags: ["desktop-app"],
        params: byId,
        body: z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/), code: z.string().min(1).max(500) }),
        response: { 200: done, ...refused },
      },
    },
    async (req) => {
      const userId = await caller(req);
      await assertMay(req.db, userId, "grant");
      // Asked again with the fingerprint: the parts alone could be replaced by whoever has the key.
      await confirmCode(req.db, userId, req.body.code);
      await finish(req.db, req.params.id, req.body.sha256);
      await note(req, userId, "desktop_app.installer.put", req.params.id, { sha256: req.body.sha256 });
      return { ok: true as const };
    },
  );
};

export default desktopAppRoutes;
