import { BadRequest } from "./errors.js";

/** The clock hours and days are counted on: the one named, when it is a real one; UTC when none is. */
export function clockNamed(zone: string | null | undefined): string {
  if (!zone) return "UTC";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: zone });
    return zone;
  } catch {
    throw BadRequest("ZONE_INVALID", `"${zone}" is not a clock this server knows. Send an IANA name such as America/Toronto, or none.`);
  }
}
