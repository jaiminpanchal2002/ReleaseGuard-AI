import { describe, it, expect } from "vitest";
import { isInstallRedirect } from "@/lib/auth/install-redirect";

const p = (q: string) => new URLSearchParams(q);

describe("isInstallRedirect", () => {
  it("recognises GitHub's post-install redirect (no state)", () => {
    expect(isInstallRedirect(p("code=abc&installation_id=188128026&setup_action=install"))).toBe(true);
    expect(isInstallRedirect(p("code=abc&installation_id=1&setup_action=update"))).toBe(true);
  });
  it("leaves normal sign-ins (with state) to the state check", () => {
    expect(isInstallRedirect(p("code=abc&state=xyz"))).toBe(false);
    expect(isInstallRedirect(p("code=abc&state=xyz&setup_action=install"))).toBe(false);
  });
  it("does not treat a bare code without setup_action as an install", () => {
    expect(isInstallRedirect(p("code=abc"))).toBe(false);
  });
});
