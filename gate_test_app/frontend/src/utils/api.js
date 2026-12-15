const BASE_HOST = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const API_BASE = `${BASE_HOST}/api`;

export function getStoredToken() {
  return localStorage.getItem("gateprep_token") || "";
}

export function setStoredToken(token) {
  if (token) localStorage.setItem("gateprep_token", token);
  else localStorage.removeItem("gateprep_token");
}

export async function apiRequest(endpoint, { method = "GET", body, headers = {} } = {}) {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
