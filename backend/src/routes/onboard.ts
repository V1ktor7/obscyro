import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { AppError } from "../lib/errors.js";
import { createAccount } from "../services/accounts.js";
import { recordAudit } from "../services/audit.js";
import { accessOf } from "../services/desktop-app.js";
import { resolveUserIdForApiKey } from "../services/login.js";

const useCaseValues = ["developer", "research", "clinical", "other"] as const;

const meResponse = z.object({
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    name: z.string(),
    company: z.string().nullable(),
    useCase: z.enum(useCaseValues).nullable(),
    createdAt: z.string(),
  }),
  apiKey: z.object({
    id: z.string().uuid(),
    prefix: z.string(),
    name: z.string(),
    plan: z.enum(["free", "starter", "pro", "enterprise"]),
    monthlyQuota: z.number().int().positive(),
    createdAt: z.string(),
    lastUsedAt: z.string().nullable(),
  }),
  usageThisMonth: z.number().int().nonnegative(),
});

const errorEnvelope = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

interface UserRow {
  id: string;
  email: string;
  name: string;
  company: string | null;
  use_case: (typeof useCaseValues)[number] | null;
  created_at: Date;
}

const onboardRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post(
    "/accounts",
    {
      schema: {
        summary: "Create an account for someone",
        description:
          "There is no public sign-up. Only an account that may share the desktop application (`may_grant`, migration 091) creates others. Answers with the access code, once: only its hash is kept. The new account sees none of the caller's projects. An email that already has an account is refused with 409 and that account is left as it is.",
        tags: ["onboard"],
        body: z.object({ email: z.string().trim().email().toLowerCase(), name: z.string().trim().min(1).max(120) }),
        response: { 201: z.object({ userId: z.string(), code: z.string() }), 400: errorEnvelope, 403: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const by = req.apiKey ? await resolveUserIdForApiKey(req.db, req.apiKey.id) : null;
      if (!by) throw new AppError("INVALID_API_KEY", "API key required.", 401);
      if (!(await accessOf(req.db, by)).mayGrant) throw new AppError("FORBIDDEN", "This account cannot create others.", 403);
      const made = await createAccount(req.db, req.body.email, req.body.name);
      await recordAudit(req.db, { actorUserId: by, action: "admin.account.create", resourceType: "user", resourceId: made.userId });
      return reply.code(201).send(made);
    },
  );

  app.get(
    "/me",
    {
      schema: {
        summary: "Current user + API key context",
        description:
          "Returns the user record, sanitized API key metadata (no raw value), and the running count of usage for the calendar month so far. Requires the bearer key in the Authorization header.",
        tags: ["onboard"],
        response: { 200: meResponse, 401: errorEnvelope, default: errorEnvelope },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!; // auth-enforce guarantees presence

      const userResult = await req.db.query<UserRow>(
        `SELECT u.id, u.email, u.name, u.company, u.use_case, u.created_at
           FROM app.users u
           JOIN app.api_keys k ON k.user_id = u.id
          WHERE k.id = $1
          LIMIT 1`,
        [apiKey.id],
      );
      const userRow = userResult.rows[0];

      const keyResult = await req.db.query<{
        id: string;
        key_prefix: string;
        name: string;
        plan: "free" | "starter" | "pro" | "enterprise";
        monthly_quota: number;
        created_at: Date;
        last_used_at: Date | null;
      }>(
        `SELECT id, key_prefix, name, plan, monthly_quota, created_at, last_used_at
           FROM app.api_keys
          WHERE id = $1`,
        [apiKey.id],
      );
      const keyRow = keyResult.rows[0]!;

      const usageResult = await req.db.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM app.api_usage
          WHERE api_key_id = $1
            AND created_at >= date_trunc('month', NOW())`,
        [apiKey.id],
      );
      const usageThisMonth = Number(usageResult.rows[0]?.count ?? "0");

      return {
        user: userRow
          ? {
              id: userRow.id,
              email: userRow.email,
              name: userRow.name,
              company: userRow.company,
              useCase: userRow.use_case,
              createdAt: userRow.created_at.toISOString(),
            }
          : {
              id: apiKey.id,
              email: apiKey.owner_email,
              name: apiKey.name,
              company: null,
              useCase: null,
              createdAt: keyRow.created_at.toISOString(),
            },
        apiKey: {
          id: keyRow.id,
          prefix: keyRow.key_prefix,
          name: keyRow.name,
          plan: keyRow.plan,
          monthlyQuota: keyRow.monthly_quota,
          createdAt: keyRow.created_at.toISOString(),
          lastUsedAt: keyRow.last_used_at ? keyRow.last_used_at.toISOString() : null,
        },
        usageThisMonth,
      };
    },
  );
};

export default onboardRoutes;
