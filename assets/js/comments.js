(() => {
  const container = document.getElementById("giscus-container");

  function loadComments() {
    const script = document.createElement("script");
    script.src = "https://giscus.app/client.js";
    script.crossOrigin = "anonymous";
    Object.assign(script.dataset, {
      repo: "rickylixi/rickylixi.github.io",
      repoId: "R_kgDOP6yAsA",
      category: "Announcements",
      categoryId: "DIC_kwDOP6yAsM4CwIgU",
      mapping: "pathname",
      strict: "1",
      reactionsEnabled: "1",
      inputPosition: "top",
      theme: document.documentElement.dataset.theme,
      lang: document.documentElement.lang.startsWith("zh") ? "zh-CN" : "en",
    });
    script.onerror = () => {
      container.textContent = "评论加载失败，请稍后重试。";
    };
    container.append(script);
  }

  // Start before the reader reaches the end, including on a deep link.
  if (!window.IntersectionObserver) return loadComments();
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    loadComments();
  }, { rootMargin: "800px" });
  observer.observe(container);
})();
