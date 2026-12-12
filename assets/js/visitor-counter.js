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

function hideCounter(counter) {
  counter.style.display = "none";

  if (counter.id === "page-views") {
    document.getElementById("page-views-wrapper")?.setAttribute("hidden", "");
  } else {
    counter.closest(".visitor-badge")?.setAttribute("hidden", "");
  }
}

function renderCount(counter, count) {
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
  const client = window.SiteSupabase?.create();
  const counters = [
    document.getElementById("visitor-count"),
    document.getElementById("page-views"),
  ].filter(Boolean);

  if (!client) {
    counters.forEach(hideCounter);
    return;
  }

  // Counters are independent slugs; run them together so one slow request
  // (each can take up to two 8s timeouts) does not delay the other.
  await Promise.all(counters.map(async (counter) => {
    const slug = counter.dataset.slug || window.location.pathname;

    try {
      const counted = await incrementPageView(client, slug);
      const count = typeof counted === "number" ? counted : await fetchViewCount(client, slug);
      renderCount(counter, count);
    } catch {
      hideCounter(counter);
    }
  }));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeVisitorCounters, { once: true });
} else {
  initializeVisitorCounters();
}
