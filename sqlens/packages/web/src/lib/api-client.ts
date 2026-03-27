import type { AnalysisResult, AnalysisListItem, AnalyzeRequest } from "./types";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class AuthError extends ApiError {
  constructor(message = "Unauthorized") {
    super(message, 401);
    this.name = "AuthError";
  }
}

export class RateLimitError extends ApiError {
  constructor(message = "Rate limit exceeded") {
    super(message, 429);
    this.name = "RateLimitError";
  }
}

// ---------------------------------------------------------------------------
// Auth token store (will be wired to Supabase later)
// ---------------------------------------------------------------------------

let _authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  _authToken = token;
}

export function getAuthToken(): string | null {
  return _authToken;
}

// ---------------------------------------------------------------------------
// Base URL
// ---------------------------------------------------------------------------

const BASE_URL: string =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

// ---------------------------------------------------------------------------
// Internal fetch wrapper
// ---------------------------------------------------------------------------

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };

  if (_authToken) {
    headers["Authorization"] = `Bearer ${_authToken}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => undefined);

    if (res.status === 401) {
      throw new AuthError(
        (body as { message?: string })?.message ?? "Unauthorized",
      );
    }
    if (res.status === 429) {
      throw new RateLimitError(
        (body as { message?: string })?.message ?? "Rate limit exceeded",
      );
    }

    throw new ApiError(
      (body as { message?: string })?.message ??
        `Request failed with status ${res.status}`,
      res.status,
      body,
    );
  }

  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Public API methods
// ---------------------------------------------------------------------------

/** POST /api/analyze - submit a query for analysis. */
export function analyzeQuery(params: AnalyzeRequest): Promise<AnalysisResult> {
  return request<AnalysisResult>("/api/analyze", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

/** GET /api/analysis/:id - fetch a single analysis by id. */
export function getAnalysis(id: string): Promise<AnalysisResult> {
  return request<AnalysisResult>(`/api/analysis/${encodeURIComponent(id)}`);
}

/** GET /api/analyses - list all analyses for the current user. */
export function getAnalyses(): Promise<AnalysisListItem[]> {
  return request<AnalysisListItem[]>("/api/analyses");
}

/** POST /api/analysis/:id/share - generate a shareable link. */
export function shareAnalysis(id: string): Promise<{ shareId: string }> {
  return request<{ shareId: string }>(
    `/api/analysis/${encodeURIComponent(id)}/share`,
    { method: "POST" },
  );
}

/** GET /api/shared/:shareId - fetch a shared analysis (no auth required). */
export function getSharedAnalysis(shareId: string): Promise<AnalysisResult> {
  return request<AnalysisResult>(
    `/api/shared/${encodeURIComponent(shareId)}`,
  );
}
