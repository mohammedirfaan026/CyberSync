// Use the same-origin Next.js proxy in deployed builds. This avoids a second
// browser connection and keeps the frontend from accidentally calling a
// user's own localhost when NEXT_PUBLIC_API_URL is not configured.
const API_BASE = process.env.NEXT_PUBLIC_API_URL
  || (process.env.NODE_ENV === "production" ? "/backend" : "http://localhost:8000");

export class ApiClientError extends Error {
  status: number;
  code: string;
  fieldErrors: Record<string, string>;

  constructor(status: number, code: string, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function getApiBase(): string {
  return API_BASE;
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    isFormData?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers["Authorization"] = `Bearer ${options.token}`;
    const tenantId = process.env.NEXT_PUBLIC_WORKSPACE_ID;
    if (tenantId) headers["X-Tenant-Id"] = tenantId;
  }
  let fetchBody: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      fetchBody = options.body;
    } else {
      headers["Content-Type"] = "application/json";
      fetchBody = JSON.stringify(options.body);
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || "GET",
    headers,
    body: fetchBody,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { message: text };
  }

  if (!res.ok) {
    const detail = (parsed.detail as Record<string, unknown>) || parsed;
    throw new ApiClientError(
      res.status,
      String(detail.code || "request_failed"),
      String(detail.message || res.statusText || "Something went wrong."),
      (detail.field_errors as Record<string, string>) || {}
    );
  }

  return parsed as T;
}
