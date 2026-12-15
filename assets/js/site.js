// Deferred in the head. The initial theme is set inline before first paint.
(() => {
  function initTheme() {
    const root = document.documentElement;
    const toggle = document.getElementById("theme-toggle");
    const color = document.querySelector('meta[name="theme-color"]');

    function applyTheme(theme) {
      root.dataset.theme = theme;
      toggle.setAttribute("aria-pressed", String(theme === "dark"));
      if (color) color.content = theme === "dark" ? "#0f172a" : "#15803d";
    }

    if (!toggle) return;
    applyTheme(root.dataset.theme);
    toggle.addEventListener("click", () => {
      const theme = root.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(theme);
      try { localStorage.setItem("theme", theme); } catch {}
      document.querySelector("iframe.giscus-frame")?.contentWindow?.postMessage(
        { giscus: { setConfig: { theme } } }, "https://giscus.app",
      );
      window.gtag?.("event", "theme_toggle", { theme_selected: theme });
    });
  }

  function initNavigation() {
    const path = location.pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, "");
    for (const link of document.querySelectorAll("#site-nav a")) {
      const target = link.pathname.replace(/\.html$/, "");
      const current = path === target;
      if (current || (target.endsWith("/") && path.startsWith(target))) {
        link.classList.add("active");
        link.setAttribute("aria-current", current ? "page" : "location");
      }
    }
  }

  function initAnalytics() {
    document.addEventListener("click", (event) => {
      const link = event.target.closest("nav a[href]");
      if (!link) return;
      if (link.classList.contains("social-link")) {
        window.gtag?.("event", "social_click", { platform: link.title || link.getAttribute("aria-label") });
      } else {
        window.gtag?.("event", "navigation_click", {
          link_text: link.textContent.trim(), link_url: link.getAttribute("href"),
        });
      }
    });
  }

  function initPrint() {
    // Print all details, then restore only those originally closed.
    let closed;
    window.addEventListener("beforeprint", () => {
      closed ??= document.querySelectorAll("details:not([open])");
      closed.forEach(detail => { detail.open = true; });
    });
    window.addEventListener("afterprint", () => {
      closed?.forEach(detail => { detail.open = false; });
      closed = null;
    });
  }

  function initBackToTop() {
    const back = document.getElementById("back-to-top");
    if (!back) return;
    function updateBackButton() {
      const hidden = window.scrollY <= window.innerHeight;
      if (back.hidden !== hidden) back.hidden = hidden;
    }
    window.addEventListener("scroll", updateBackButton, { passive: true });
    window.addEventListener("resize", updateBackButton);
    updateBackButton();
    back.addEventListener("click", () => {
      window.scrollTo({ top: 0 }); // CSS handles smooth scrolling and reduced motion.
      document.getElementById("main-content")?.focus({ preventScroll: true });
    });
  }

  function initServiceWorker() {
    if ("serviceWorker" in navigator && !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch(console.warn);
      });
    }
  }

  const year = document.getElementById("year");
  if (year) year.textContent = new Date().getFullYear();
  initTheme();
  initNavigation();
  initAnalytics();
  initPrint();
  initBackToTop();
  initServiceWorker();
})();
