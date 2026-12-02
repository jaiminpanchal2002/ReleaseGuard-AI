// GitHub sends users to the callback straight after installing the app ("Request user
// authorization during installation"). That flow starts on github.com, so there is no
// ReleaseGuard `state` to check. Such a code must not be exchanged (it could be forged);
// instead the user is sent through a normal, state-protected sign-in.
export function isInstallRedirect(params: URLSearchParams): boolean {
  const action = params.get("setup_action");
  return !params.get("state") && (action === "install" || action === "update");
}
