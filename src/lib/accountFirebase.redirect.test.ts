import { beforeEach, describe, expect, it, vi } from "vitest";

// Google sign-in goes by redirect, not pop-up: on phones a pop-up loses its sign-in state (the dashboard that shares this
// Firebase project met exactly that and moved to redirect). The page leaves for Google and comes back, and the result is
// read once on the way back.
const fa = vi.hoisted(() => ({
  linkWithRedirect: vi.fn(async () => undefined),
  signInWithRedirect: vi.fn(async () => undefined),
  linkWithPopup: vi.fn(),
  signInWithPopup: vi.fn(),
  getRedirectResult: vi.fn(async (): Promise<unknown> => null),
  credentialFromError: vi.fn(() => ({ id: "cred-from-error" })),
}));
vi.mock("firebase/auth", () => ({
  GoogleAuthProvider: Object.assign(class {}, { credentialFromError: fa.credentialFromError, credential: vi.fn() }),
  linkWithRedirect: fa.linkWithRedirect,
  signInWithRedirect: fa.signInWithRedirect,
  linkWithPopup: fa.linkWithPopup,
  signInWithPopup: fa.signInWithPopup,
  getRedirectResult: fa.getRedirectResult,
  linkWithCredential: vi.fn(),
  signInWithCredential: vi.fn(),
  signInAnonymously: vi.fn(),
  signOut: vi.fn(),
}));

const { startGoogleSignIn, finishGoogleRedirect } = await import("./accountFirebase");

const authWith = (user: object | null) => ({ currentUser: user }) as never;
const anon = () => ({ isAnonymous: true, getIdToken: vi.fn(async () => "t") });
const google = () => ({ isAnonymous: false, getIdToken: vi.fn(async () => "t") });

describe("Google sign-in by redirect", () => {
  beforeEach(() => {
    for (const f of Object.values(fa)) f.mockClear();
    fa.getRedirectResult.mockResolvedValue(null);
  });

  it("an anonymous phone links Google by sending the page to Google, never by pop-up", async () => {
    expect(await startGoogleSignIn(authWith(anon()))).toEqual({ status: "redirecting" });
    expect(fa.linkWithRedirect).toHaveBeenCalledTimes(1);
    expect(fa.linkWithPopup).not.toHaveBeenCalled();
    expect(fa.signInWithPopup).not.toHaveBeenCalled();
  });

  it("a phone with no sign-in at all signs in the same way", async () => {
    expect(await startGoogleSignIn(authWith(null))).toEqual({ status: "redirecting" });
    expect(fa.signInWithRedirect).toHaveBeenCalledTimes(1);
  });

  it("says why when Google can't be started (an address Firebase doesn't know yet)", async () => {
    fa.linkWithRedirect.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/unauthorized-domain" }));
    expect(await startGoogleSignIn(authWith(anon()))).toEqual({ status: "failed", code: "auth/unauthorized-domain" });
  });

  it("coming back with nothing to report is fine", async () => {
    expect(await finishGoogleRedirect(authWith(anon()))).toBeNull();
  });

  it("coming back signed in: the token is refreshed (the rules read Google from it) and it is linked", async () => {
    const user = google();
    fa.getRedirectResult.mockResolvedValueOnce({ user });
    expect(await finishGoogleRedirect(authWith(user))).toEqual({ status: "linked" });
    expect(user.getIdToken).toHaveBeenCalledWith(true);
  });

  it("coming back, the Google account already has an account here: the credential is kept to sign in to it after the person agrees", async () => {
    fa.getRedirectResult.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/credential-already-in-use" }));
    expect(await finishGoogleRedirect(authWith(anon()))).toEqual({ status: "already-used", credential: { id: "cred-from-error" } });
  });

  it("coming back after cancelling at Google, or with an error, says so", async () => {
    fa.getRedirectResult.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/user-cancelled" }));
    expect(await finishGoogleRedirect(authWith(anon()))).toEqual({ status: "cancelled" });
    fa.getRedirectResult.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/network-request-failed" }));
    expect(await finishGoogleRedirect(authWith(anon()))).toEqual({ status: "failed", code: "auth/network-request-failed" });
  });

  it("is read once per page, even when asked twice", async () => {
    const auth = authWith(anon());
    fa.getRedirectResult.mockClear();
    await Promise.all([finishGoogleRedirect(auth), finishGoogleRedirect(auth)]);
    expect(fa.getRedirectResult).toHaveBeenCalledTimes(1);
  });
});
