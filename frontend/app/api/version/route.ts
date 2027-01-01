/** Which version of the site is online: a page left open compares it with its own. */
export const dynamic = "force-static";

export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD ?? "" }, { headers: { "cache-control": "no-store" } });
}
