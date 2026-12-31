// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/lib/i18n/context", () => ({ useT: () => (k: string) => k }));

import { getStoredKey } from "@/lib/auth";
import { signOut } from "@/lib/platform-api";
import SignInForm from "./SignInForm";

const OLD = `obs_live_oldkey12${"a".repeat(16)}`;
const NEW = `obs_live_newkey34${"b".repeat(16)}`;
const summary = { id: "1", prefix: OLD.slice(0, 17), name: "Laptop", plan: "free", monthlyQuota: 1, createdAt: "", lastUsedAt: null };
const calls: { url: string; init: RequestInit }[] = [];
const sent = (path: string) => calls.filter((c) => c.url.endsWith(path));

beforeEach(() => {
  calls.length = 0;
  localStorage.clear();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json(url.endsWith("/login") ? { user: {}, keys: [summary] } : url.endsWith("/keys/mint") ? { key: { rawKey: NEW } } : { ok: true });
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const signIn = () => {
  render(<SignInForm />);
  fireEvent.change(screen.getByLabelText("signin.emailLabel"), { target: { value: "a@example.org" } });
  fireEvent.change(screen.getByLabelText("signin.codeLabel"), { target: { value: "code" } });
  fireEvent.click(screen.getByRole("button"));
};

it("goes straight to the Studio with a session of its own, and shows no key", async () => {
  signIn();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/studio"));
  expect(JSON.parse(String(sent("/keys/mint")[0]!.init.body))).toEqual({ email: "a@example.org", code: "code", name: "Browser", session: true });
  expect(getStoredKey()).toBe(NEW);
  expect(document.body.textContent).not.toContain("obs_live");
});

it("makes no other key for a browser that already holds one of the account", async () => {
  localStorage.setItem("obs_api_key", OLD);
  signIn();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/studio"));
  expect(sent("/keys/mint")).toHaveLength(0);
  expect(getStoredKey()).toBe(OLD);
});

it("closes the session on the server when signing out, with its own key", async () => {
  localStorage.setItem("obs_api_key", NEW);
  signOut();
  expect(getStoredKey()).toBeNull();
  await waitFor(() => expect(sent("/sign-out")).toHaveLength(1));
  expect((sent("/sign-out")[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${NEW}`);
});
