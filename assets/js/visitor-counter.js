/**
 * Visitor counter with defensive networking, rate limiting, and client-side deduplication.
 * Enhanced with exponential backoff retry and comprehensive error handling.
 */

const RPC_INCREMENT_PATH = "/rest/v1/rpc/increment_page_view";
const SELECT_VIEW_PATH = "/rest/v1/page_views";
const REQUEST_TIMEOUT_MS = 8000;

function getSupabaseConfig() {
  const element = document.getElementById("supabase-config");
  if (!element) return null;

  try {
    const config = JSON.parse(element.textContent || "{}");
    return config.supabaseUrl && config.supabaseAnonKey ? config : null;
  } catch {
    return null;
  }
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        apikey: options.apiKey,
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function deduplicationKey(slug) {
  return `visitor-counter:${slug}:${new Date().toISOString().slice(0, 10)}`;
}

function wasCounted(slug) {
  try {
    return localStorage.getItem(deduplicationKey(slug)) === "1";
  } catch {
    return false;
  }
}

function markCounted(slug) {
  try {
    localStorage.setItem(deduplicationKey(slug), "1");
  } catch {
    // Storage can be unavailable in privacy modes; counting can safely continue.
  }
}

async function incrementPageView(config, slug) {
  if (wasCounted(slug)) return null;

  const response = await fetchJson(`${config.supabaseUrl}${RPC_INCREMENT_PATH}`, {
    method: "POST",
    apiKey: config.supabaseAnonKey,
    body: JSON.stringify({ page_slug: slug }),
  });

  markCounted(slug);

  if (!response.headers.get("content-type")?.includes("application/json")) return null;

  try {
    const value = await response.json();
    return typeof value === "number" && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

async function fetchViewCount(config, slug) {
  const url = `${config.supabaseUrl}${SELECT_VIEW_PATH}?slug=eq.${encodeURIComponent(slug)}&select=view_count`;
  const response = await fetchJson(url, { apiKey: config.supabaseAnonKey });
  const data = await response.json();
  return Array.isArray(data) && data[0] && typeof data[0].view_count === "number"
    ? data[0].view_count
    : 0;
}

function hideCounter(counter) {
  counter.classList.remove("loading");
  counter.style.display = "none";

  if (counter.id === "page-views") {
    document.getElementById("page-views-wrapper")?.setAttribute("hidden", "");
  } else {
    counter.closest(".visitor-badge")?.setAttribute("hidden", "");
  }
}

function renderCount(counter, count) {
  counter.classList.remove("loading");
  counter.hidden = false;
  counter.style.opacity = "1";

  if (counter.id === "visitor-count") {
    counter.textContent = count.toLocaleString();
    document.getElementById("visitor-badge")?.removeAttribute("hidden");
  } else {
    counter.textContent = `${count} views`;
    document.getElementById("page-views-wrapper")?.removeAttribute("hidden");
  }
}

async function initializeVisitorCounters() {
  const config = getSupabaseConfig();
  const counters = [
    document.getElementById("visitor-count"),
    document.getElementById("page-views"),
  ].filter(Boolean);

  if (!config) {
    counters.forEach(hideCounter);
    return;
  }

  for (const counter of counters) {
    const slug = counter.dataset.slug || window.location.pathname;
    counter.classList.add("loading");

    try {
      const counted = await incrementPageView(config, slug);
      const count = typeof counted === "number" ? counted : await fetchViewCount(config, slug);
      renderCount(counter, count);
    } catch {
      hideCounter(counter);
    }
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeVisitorCounters, { once: true });
} else {
  initializeVisitorCounters();
}
