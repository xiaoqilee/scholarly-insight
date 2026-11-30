// Typed client for the FastAPI backend. Every call goes through `request`,
// which attaches the signed-in user's token and turns errors into readable messages.

export type Author = { name: string | null; affiliation?: string | null };

export type Paper = {
  arxiv_id: string;
  latest_version: number;
  title: string;
  authors: Author[];
  primary_category: string | null;
  published: string;
  updated: string;
  abs_url: string;
  pdf_url: string | null;
  snippet: string;
};

export type PaperDetail = Paper & {
  summary: string;
  categories: string[];
  doi: string | null;
  journal_ref: string | null;
  comment: string | null;
};

export type Source = "l1" | "db" | "stale" | "arxiv";

export type SearchPage = {
  total_results: number;
  page: number;
  page_size: number;
  total_pages: number;
  source: Source;
  cached: boolean;
  stale: boolean;
  query: string;
  results: Paper[];
};

export type Suggestion = { text: string; count: number; label?: string | null };
export type SuggestKind = "term" | "author" | "category";
export type Categories = Record<string, Record<string, string>>;

export type Me = {
  uid: string;
  email: string | null;
  display_name: string | null;
  saved: number;
  history: number;
  alerts: number;
  unread_notifications: number;
};

export type Alert = {
  id: number;
  category: string | null;
  keyword: string | null;
  channel: "in_app" | "email";
  label: string;
  created_at: string;
  last_checked_at: string | null;
};

export type Notification = { id: number; read: boolean; created_at: string; alert: string; article: Paper };
export type FeedItem = { score: number; reason: string; article: Paper };
export type RelatedItem = { hops: number | null; reason: string; article: Paper };

export type ThreadSummary = {
  id: number;
  arxiv_id: string;
  paper_title: string;
  title: string;
  author: string;
  created_at: string;
  comments: number;
  last_activity: string;
};

export type Comment = {
  id: number;
  parent_id: number | null;
  author: string;
  author_uid: string;
  body: string;
  created_at: string;
  depth: number;
  replies: Comment[];
};

export type Thread = Omit<ThreadSummary, "comments" | "last_activity"> & {
  comment_count: number;
  comments: Comment[];
};

export const API_BASE_URL: string = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

let tokenGetter: () => Promise<string | null> = async () => null;

/** Called by the auth provider so every request carries the current user's token. */
export function setTokenGetter(getter: () => Promise<string | null>) {
  tokenGetter = getter;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, auth = false): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const token = await tokenGetter();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  else if (auth) throw new ApiError(401, "Please sign in first.");

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "Cannot reach the Scholarly Insight API. Is the backend running?");
  }
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (Array.isArray(body.detail)) message = body.detail.map((d: { msg: string }) => d.msg).join("; ");
    } catch {
      /* not JSON */
    }
    if (response.status === 502) message = `arXiv is not responding right now. ${message}`;
    throw new ApiError(response.status, message);
  }
  return response.json() as Promise<T>;
}

function qs(params: Record<string, string | number | undefined | null>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  return p.toString();
}

export type SearchParams = {
  q?: string;
  query?: string;
  title?: string;
  author?: string;
  abstract?: string;
  category?: string;
  date_from?: string;
  date_to?: string;
  sort_by?: string;
  sort_order?: string;
  page?: number;
  page_size?: number;
};

const enc = encodeURIComponent;

export const api = {
  config: () => request<{ email_alerts: boolean }>("/api/config"),
  register: (email: string, password: string, display_name: string) =>
    request<{ token: string; user: Me }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, display_name: display_name || null }),
    }),
  login: (email: string, password: string) =>
    request<{ token: string; user: Me }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request("/api/auth/logout", { method: "POST" }),
  search: (p: SearchParams) => request<SearchPage>(`/api/search?${qs(p)}`),
  browse: (category: string, page = 1, page_size = 20) =>
    request<SearchPage>(`/api/browse/${enc(category)}?${qs({ page, page_size })}`),
  newSince: (category: string, since: string) =>
    request<{ new_count: number; has_more: boolean; results: Paper[] }>(
      `/api/browse/${enc(category)}/new?${qs({ since, limit: 5 })}`,
    ),
  article: (id: string) => request<{ source: Source; article: PaperDetail }>(`/api/articles/${id}`),
  suggest: (prefix: string, kind: SuggestKind = "term") =>
    request<{ suggestions: Suggestion[]; did_you_mean: Suggestion[] }>(`/api/suggest?${qs({ prefix, kind })}`),
  trending: (k = 10) => request<{ trending: { query: string; count: number }[] }>(`/api/trending?k=${k}`),
  categories: () => request<Categories>("/api/categories"),
  stats: () => request<Record<string, unknown>>("/api/stats"),
  related: (id: string) => request<{ results: RelatedItem[] }>(`/api/related/${id}`),

  me: () => request<Me>("/api/me", {}, true),
  saved: () => request<{ results: { saved_at: string; article: Paper }[] }>("/api/me/saved", {}, true),
  save: (id: string) => request(`/api/me/saved/${id}`, { method: "PUT" }, true),
  unsave: (id: string) => request(`/api/me/saved/${id}`, { method: "DELETE" }, true),
  history: () =>
    request<{ results: { viewed_at: string; view_count: number; article: Paper }[] }>("/api/me/history", {}, true),
  recordView: (id: string) => request(`/api/me/history/${id}`, { method: "POST" }, true),
  clearHistory: () => request("/api/me/history", { method: "DELETE" }, true),
  alerts: () => request<{ results: Alert[] }>("/api/me/alerts", {}, true),
  createAlert: (body: { category?: string; keyword?: string; channel: "in_app" | "email" }) =>
    request<Alert>("/api/me/alerts", { method: "POST", body: JSON.stringify(body) }, true),
  deleteAlert: (id: number) => request(`/api/me/alerts/${id}`, { method: "DELETE" }, true),
  runAlerts: () =>
    request<{ new_notifications: number; queries: number; failed: string[] }>(
      "/api/me/alerts/run",
      { method: "POST" },
      true,
    ),
  notifications: () => request<{ unread: number; results: Notification[] }>("/api/me/notifications", {}, true),
  markRead: (ids?: number[]) =>
    request("/api/me/notifications/read", { method: "POST", body: JSON.stringify({ ids: ids ?? null }) }, true),
  feed: () => request<{ cold_start: boolean; categories: string[]; results: FeedItem[] }>("/api/me/feed", {}, true),

  threads: (arxivId?: string) => request<{ results: ThreadSummary[] }>(`/api/forum/threads?${qs({ arxiv_id: arxivId })}`),
  thread: (id: number) => request<Thread>(`/api/forum/threads/${id}`),
  createThread: (body: { arxiv_id: string; title: string; body: string }) =>
    request<Thread>("/api/forum/threads", { method: "POST", body: JSON.stringify(body) }, true),
  reply: (threadId: number, body: string, parentId?: number) =>
    request<Thread>(
      `/api/forum/threads/${threadId}/comments`,
      { method: "POST", body: JSON.stringify({ body, parent_id: parentId ?? null }) },
      true,
    ),
};

export function authorNames(p: Paper, max = 4): string {
  const names = p.authors.map((a) => a.name).filter(Boolean) as string[];
  return names.length > max ? `${names.slice(0, max).join(", ")} +${names.length - max} more` : names.join(", ");
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
