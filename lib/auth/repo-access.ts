// The dashboard can start analyses (which run code in CI), verify defects that feed the gate,
// and open setup PRs with the App's token. Only people who could push to the repo may do that,
// so read-only collaborators are not given access.
export interface RepoPermissions { admin?: boolean; maintain?: boolean; push?: boolean }

export const canWrite = (p: RepoPermissions | undefined): boolean => Boolean(p?.admin || p?.maintain || p?.push);
