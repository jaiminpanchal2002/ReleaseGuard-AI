import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isInstallRedirect } from "@/lib/auth/install-redirect";
import { canWrite, type RepoPermissions } from "@/lib/auth/repo-access";
import { githubApp } from "@/lib/github/app";
import { linkUserInstallations, linkUserRepos, upsertInstallationRepos, upsertUser } from "@/lib/db/queries";

export const runtime = "nodejs";

interface RepoItem { id: number; full_name: string; default_branch: string; permissions?: RepoPermissions }

function accountLogin(account: { login?: string; name?: string } | null | undefined): string {
  return account?.login ?? account?.name ?? "unknown";
}

type UserKit = Awaited<ReturnType<ReturnType<typeof githubApp>["oauth"]["getUserOctokit"]>>;

async function listInstallationRepos(user: UserKit, installationId: number): Promise<RepoItem[]> {
  const all: RepoItem[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data } = await user.request("GET /user/installations/{installation_id}/repositories", {
      installation_id: installationId,
      per_page: 100,
      page,
    });
    const repos = data.repositories as RepoItem[];
    all.push(...repos.map((r) => ({ id: r.id, full_name: r.full_name, default_branch: r.default_branch, permissions: r.permissions })));
    if (repos.length < 100) break;
  }
  return all;
}

interface InstallationItem { id: number; app_id: number; account: { login?: string; name?: string } | null }

async function listUserInstallations(user: UserKit): Promise<InstallationItem[]> {
  const all: InstallationItem[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data } = await user.request("GET /user/installations", { per_page: 100, page });
    const list = data.installations as unknown as InstallationItem[];
    all.push(...list.map((i) => ({ id: i.id, app_id: i.app_id, account: i.account })));
    if (list.length < 100) break;
  }
  return all;
}

export async function GET(req: Request) {
  if (!process.env.GITHUB_APP_CLIENT_ID || !process.env.GITHUB_APP_ID || !process.env.APP_URL) {
    return new Response("Sign-in is not configured", { status: 500 });
  }
  const appUrl = process.env.APP_URL;
  const url = new URL(req.url);
  const s = await getSession();
  if (url.searchParams.get("error")) {
    s.oauthState = undefined;
    await s.save();
    return NextResponse.redirect(new URL("/app?error=cancelled", appUrl), 302);
  }
  if (isInstallRedirect(url.searchParams)) {
    return NextResponse.redirect(new URL("/api/auth/login", appUrl), 302);
  }
  const code = url.searchParams.get("code");
  if (!code || !s.oauthState || url.searchParams.get("state") !== s.oauthState) {
    return new Response("Sign-in failed: invalid state. Try again from /app.", { status: 400 });
  }
  try {
    const { authentication } = await githubApp().oauth.createToken({ code });
    // The user token is used only here, then discarded.
    const user = await githubApp().oauth.getUserOctokit({ token: authentication.token });
    const { data: me } = await user.request("GET /user");
    const userId = await upsertUser({ id: Number(me.id), login: me.login, name: me.name, avatar_url: me.avatar_url });
    const mine = (await listUserInstallations(user)).filter((i) => String(i.app_id) === process.env.GITHUB_APP_ID);
    await linkUserInstallations(userId, mine.map((i) => ({ id: i.id, account: accountLogin(i.account) })));
    // Every repo of the installation is recorded, but the user only gets the ones they can push to.
    const writable: number[] = [];
    for (const i of mine) {
      const repos = await listInstallationRepos(user, i.id);
      await upsertInstallationRepos(i.id, accountLogin(i.account), repos);
      writable.push(...repos.filter((r) => canWrite(r.permissions)).map((r) => r.id));
    }
    await linkUserRepos(userId, writable);
    s.userId = userId; s.login = me.login; s.avatarUrl = me.avatar_url; s.oauthState = undefined;
    await s.save();
    return NextResponse.redirect(new URL("/app/repos", appUrl), 302);
  } catch (e) {
    console.error("ReleaseGuard sign-in failed", e);
    s.oauthState = undefined;
    await s.save();
    return NextResponse.redirect(new URL("/app?error=signin", appUrl), 302);
  }
}
