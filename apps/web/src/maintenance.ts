let redirecting = false;

export function redirectToMaintenance() {
  if (redirecting) return;
  redirecting = true;
  // Workspace routes use URL fragments. A same-URL replace can be a
  // same-document navigation, so force a request to the proxy.
  window.location.reload();
}

export function installMaintenanceResponseHandler() {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    const url = new URL(response.url || (input instanceof Request ? input.url : input.toString()), window.location.href);
    if (url.origin === window.location.origin && url.pathname.startsWith("/api/") &&
        response.status === 503 && response.headers.get("X-Smart-Church-Maintenance") === "1") {
      redirectToMaintenance();
    }
    return response;
  };
}
