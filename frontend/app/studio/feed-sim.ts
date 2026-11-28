/**
 * What simulator streams have sent, read back.
 *
 * The streams themselves run on the server: the API generates objects and
 * posts them on its own, with no browser open. The Studio page that created
 * and paused them (Feed simulator) was removed, and with it the rest of this
 * client. What stays is the one reading another screen makes: the Workspace's
 * "Feed simulator" node lists the objects a stream has sent.
 */

import { apiFetch } from "@/lib/auth";

export interface FeedSend {
  id: string;
  streamId: string;
  streamName: string;
  payload: unknown;
  statusCode: number | null;
  note: string | null;
  createdAt: string;
}

export async function listFeedSends(
  env: string,
  opts?: { streamId?: string; stream?: string; limit?: number },
): Promise<{ sends: FeedSend[] }> {
  const qs = new URLSearchParams();
  if (opts?.streamId) qs.set("streamId", opts.streamId);
  if (opts?.stream?.trim()) qs.set("stream", opts.stream.trim());
  if (opts?.limit) qs.set("limit", String(opts.limit));
  const q = qs.toString();
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/feed-sends${q ? `?${q}` : ""}`);
}
