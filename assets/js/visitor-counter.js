/**
 * Visitor counter: client-side per-day deduplication over the shared
 * Supabase REST client (assets/js/supabase-client.js). No retries — a failed
 * or timed-out request simply leaves the counter hidden.
 */

const RPC_INCREMENT_PATH = "/rest/v1/rpc/increment_page_view";
const SELECT_VIEW_PATH = "/rest/v1/page_views";

async function requestOk(client, path, options) {
  const response = await client.request(path, options);
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  return response;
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

async function incrementPageView(client, slug) {
  if (wasCounted(slug)) return null;

  const response = await requestOk(client, RPC_INCREMENT_PATH, {
    method: "POST",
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

async function fetchViewCount(client, slug) {
  const path = `${SELECT_VIEW_PATH}?slug=eq.${encodeURIComponent(slug)}&select=view_count`;
  const response = await requestOk(client, path);
  const data = await response.json();
  return Array.isArray(data) && data[0] && typeof data[0].view_count === "number"
    ? data[0].view_count
    : 0;
}

// Both wrappers start hidden. A failed request leaves just that counter hidden.
async function showCount(counter) {
  const slug = counter.dataset.slug || location.pathname;
  const client = window.SiteSupabase;
  const count = await incrementPageView(client, slug) ?? await fetchViewCount(client, slug);
  counter.textContent = counter.id === "visitor-count" ? count.toLocaleString() : `${count} views`;
  counter.parentElement.hidden = false;
}

if (window.SiteSupabase) {
  for (const counter of document.querySelectorAll("#visitor-count, #page-views")) {
    showCount(counter).catch(() => {});
  }
}
