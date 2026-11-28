const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api";

export function getToken() {
  return localStorage.getItem("gf_token") || "";
}

export function setAuthSession(token, user) {
  localStorage.setItem("gf_token", token);
  localStorage.setItem("gf_user", JSON.stringify(user));
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem("gf_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearAuthSession() {
  localStorage.removeItem("gf_token");
  localStorage.removeItem("gf_user");
}

async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    clearAuthSession();
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }

  if (!res.ok) {
    throw new Error(data?.detail || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  login: (email, password) =>
    apiFetch("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (name, email, password) =>
    apiFetch("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }),
  me: () => apiFetch("/auth/me"),
  listDocuments: () => apiFetch("/documents"),
  uploadDocument: (docType, file) => {
    const fd = new FormData();
    fd.append("doc_type", docType);
    fd.append("file", file);
    return apiFetch("/documents/upload", { method: "POST", body: fd });
  },
  deleteDocument: (docId) => apiFetch(`/documents/${docId}`, { method: "DELETE" }),
  listTopics: () => apiFetch("/topics"),
  rebuildTopics: () => apiFetch("/topics/rebuild", { method: "POST" }),
  generateQuiz: (payload) =>
    apiFetch("/quiz/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  submitQuiz: (payload) =>
    apiFetch("/quiz/submit", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getGapReport: () => apiFetch("/gap-report"),
  getRevisionPlan: () => apiFetch("/revision-plan"),
  updateRevisionPlan: (days_available, hours_per_day) =>
    apiFetch("/revision-plan", {
      method: "POST",
      body: JSON.stringify({ days_available, hours_per_day }),
    }),
  askTutor: (question, topic_name = null) =>
    apiFetch("/tutor/ask", {
      method: "POST",
      body: JSON.stringify({ question, topic_name }),
    }),
  getProgress: () => apiFetch("/progress"),
  getRagArchitecture: () => apiFetch("/rag/architecture"),
};
