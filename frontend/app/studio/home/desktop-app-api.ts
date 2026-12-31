/** The desktop application, downloaded from the Studio by the people it was shared with. */

import { API_BASE, ApiError, apiFetch, getStoredKey } from "@/lib/auth";

export interface DesktopApp {
  mayDownload: boolean;
  mayGrant: boolean;
  installer: { version: string; size: number; sha256: string; createdAt: string } | null;
}
export interface Person { userId: string; name: string; email: string; mayGrant: boolean }

const AT = "/v1/desktop-app";
export const readDesktopApp = () => apiFetch<DesktopApp>(AT);
export const listPeople = async () => (await apiFetch<{ people: Person[] }>(`${AT}/access`)).people;
export const share = (email: string) => apiFetch(`${AT}/access`, { method: "POST", body: { email } });
/** For whoever may share only. The code is shown once: the server keeps its hash. */
export const createAccount = (email: string, name: string) => apiFetch<{ code: string }>("/v1/accounts", { method: "POST", body: { email, name } });
export const takeBack = (userId: string) => apiFetch(`${AT}/access/${userId}`, { method: "DELETE" });

const key = (): Record<string, string> => ({ Authorization: `Bearer ${getStoredKey() ?? ""}` });
const check = async (res: Response) => {
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  throw new ApiError(res.status, said?.error?.code ?? "X", said?.error?.message ?? `HTTP ${res.status}`);
};
const hashOf = async (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Read with the person's key, compared with what was put there, then handed to the browser to save. */
export async function download(app: NonNullable<DesktopApp["installer"]>, onPart: (done: number) => void): Promise<void> {
  const res = await check(await fetch(`${API_BASE}${AT}/installer`, { headers: key() }));
  const reader = res.body!.getReader();
  const parts: BlobPart[] = [];
  let got = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    parts.push(r.value as BlobPart);
    got += r.value.length;
    onPart(got / app.size);
  }
  const file = new Blob(parts, { type: "application/octet-stream" });
  if ((await hashOf(await file.arrayBuffer())) !== app.sha256) throw new Error("The file did not arrive whole. Try again.");
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Obscyro-Setup-${app.version}.exe`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Applications already installed take it by themselves. The version is in the name `npm run dist` gives the file. */
export async function putInstaller(file: File, code: string, onPart: (done: number) => void): Promise<void> {
  const version = /^Obscyro-Setup-(\d+\.\d+\.\d+)( \(\d+\))?\.exe$/.exec(file.name)?.[1];
  if (!version) throw new Error("Choose the file named Obscyro-Setup-<version>.exe.");
  const { id, part } = await apiFetch<{ id: string; part: number }>(`${AT}/installer`, { method: "POST", body: { version, size: file.size, code } });
  for (let n = 0; n * part < file.size; n++) {
    await check(
      await fetch(`${API_BASE}${AT}/installer/${id}/parts/${n}`, {
        method: "POST",
        headers: { ...key(), "Content-Type": "application/octet-stream" },
        body: file.slice(n * part, (n + 1) * part),
      }),
    );
    onPart(Math.min(1, ((n + 1) * part) / file.size));
  }
  await apiFetch(`${AT}/installer/${id}/finish`, { method: "POST", body: { sha256: await hashOf(await file.arrayBuffer()), code } });
}
