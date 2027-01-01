// How this page arrived, as the browser saw it.
addEventListener("load", () => setTimeout(() => {
  const [page] = performance.getEntriesByType("navigation");
  const ms = Math.max(1, Math.round(page.responseEnd - page.startTime));
  document.getElementById("report").textContent = `Ha llegado en ${ms} ms con ${page.nextHopProtocol || "HTTP/1.1"}.`;
}));
