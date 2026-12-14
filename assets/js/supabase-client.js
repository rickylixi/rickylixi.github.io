// Deferred before the counter and guestbook. Missing config leaves both offline.
(function () {
  "use strict";

  const REQUEST_TIMEOUT_MS = 8000;

  function readConfig() {
    const element = document.getElementById("supabase-config");
    if (!element) return null;

    try {
      const config = JSON.parse(element.textContent || "{}");
      return config.supabaseUrl && config.supabaseAnonKey ? config : null;
    } catch {
      return null;
    }
  }

  // Returns null when the config is missing or malformed, so callers keep
  // their existing "temporarily unavailable" / hidden-counter behaviour.
  function create() {
    const config = readConfig();
    if (!config) return null;

    async function request(path, options = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        return await fetch(`${config.supabaseUrl}${path}`, {
          ...options,
          headers: {
            apikey: config.supabaseAnonKey,
            Authorization: `Bearer ${config.supabaseAnonKey}`,
            "Content-Type": "application/json",
            ...(options.headers || {}),
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    }

    return { request };
  }

  window.SiteSupabase = create();
})();
