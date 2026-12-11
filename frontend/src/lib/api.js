const API_BASE = (import.meta.env.VITE_API_BASE || "/api").replace(/\/$/, "");

export async function fetchJSON(path, opts) {
  const response = await fetch(`${API_BASE}${path}`, opts);
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : await response.text();

  if (!response.ok) {
    const detail = typeof payload === "object" && payload !== null
      ? payload?.error?.message || payload?.detail || JSON.stringify(payload)
      : String(payload || `Request failed: ${response.status}`);
    throw new Error(detail);
  }

  return payload;
}
