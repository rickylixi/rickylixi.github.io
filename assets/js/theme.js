document.addEventListener("DOMContentLoaded", () => {
  const toggleButton = document.getElementById("theme-toggle");
  const root = document.documentElement;

  // Browser chrome (mobile address bar) follows this color.
  const THEME_COLORS = { light: "#15803d", dark: "#0f172a" };

  function syncThemeColor(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", THEME_COLORS[theme] || THEME_COLORS.light);
    }
  }

  function syncPressedState(theme) {
    if (toggleButton) {
      toggleButton.setAttribute("aria-pressed", String(theme === "dark"));
    }
  }

  syncPressedState(root.getAttribute("data-theme") || "light");
  syncThemeColor(root.getAttribute("data-theme") || "light");

  if (toggleButton) {
    toggleButton.addEventListener("click", () => {
      const currentTheme = root.getAttribute("data-theme");
      const newTheme = currentTheme === "dark" ? "light" : "dark";

      root.setAttribute("data-theme", newTheme);
      syncPressedState(newTheme);
      syncThemeColor(newTheme);
      try {
        localStorage.setItem("theme", newTheme);
      } catch (e) {
        // Ignore storage errors (private mode, quota, etc.)
      }

      // Sync Giscus theme
      const iframe = document.querySelector("iframe.giscus-frame");
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage(
          {
            giscus: {
              setConfig: {
                theme: newTheme,
              },
            },
          },
          "https://giscus.app",
        );
      }

      // Track theme change in GA4
      if (typeof trackThemeChange === 'function') {
        trackThemeChange(newTheme);
      }
    });
  }
  
  // Track link clicks. Social links live inside a <nav>, so they must be
  // matched first and exclusively — otherwise one social click emitted both
  // a navigation_click and a social_click.
  document.addEventListener('click', function(e) {
    const socialLink = e.target.closest('a.social-link[href]');
    if (socialLink) {
      const platform = socialLink.getAttribute('title') || socialLink.getAttribute('aria-label');
      if (typeof trackSocialClick === 'function' && platform) {
        trackSocialClick(platform);
      }
      return;
    }

    const navLink = e.target.closest('nav a[href]');
    if (navLink && typeof trackNavigationClick === 'function') {
      trackNavigationClick(navLink.textContent.trim(), navLink.getAttribute('href'));
    }
  });
});
