export interface Env {
  /** Base URL of the Express backend origin (e.g. https://passup-fvzp.onrender.com). */
  ORIGIN_URL?: string;
  /** Optional alias for ORIGIN_URL. */
  BACKEND_URL?: string;
  /** Comma-separated allowed CORS origins, or "*" (default). */
  ALLOWED_ORIGINS?: string;
}

const CORS_ALLOW_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const CORS_ALLOW_HEADERS =
  "Content-Type, Authorization, Accept, x-master-key";

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

function resolveAllowedOrigin(
  requestOrigin: string | null,
  allowedConfig?: string,
): string | null {
  const raw = (allowedConfig ?? "*").trim();
  if (!raw || raw === "*") {
    return requestOrigin || "*";
  }

  const allowed = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  if (allowed.includes("*")) {
    return requestOrigin || "*";
  }
  if (requestOrigin && allowed.includes(requestOrigin)) {
    return requestOrigin;
  }
  return null;
}

function buildCorsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers();
  const requestOrigin = request.headers.get("Origin");
  const allowOrigin = resolveAllowedOrigin(requestOrigin, env.ALLOWED_ORIGINS);

  if (allowOrigin) {
    headers.set("Access-Control-Allow-Origin", allowOrigin);
    if (allowOrigin !== "*") {
      headers.set("Access-Control-Allow-Credentials", "true");
      headers.append("Vary", "Origin");
    }
  }

  headers.set("Access-Control-Allow-Methods", CORS_ALLOW_METHODS);
  headers.set("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS);
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

function withCors(response: Response, corsHeaders: Headers): Response {
  const headers = new Headers(response.headers);
  corsHeaders.forEach((value, key) => {
    if (key.toLowerCase() === "vary") {
      const existing = headers.get("Vary");
      if (!existing) {
        headers.set("Vary", value);
      } else if (!existing.toLowerCase().includes(value.toLowerCase())) {
        headers.set("Vary", `${existing}, ${value}`);
      }
      return;
    }
    headers.set(key, value);
  });

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Headers,
): Response {
  const headers = new Headers(corsHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

function resolveOriginUrl(env: Env): URL | null {
  const raw = (env.ORIGIN_URL || env.BACKEND_URL || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function buildUpstreamUrl(requestUrl: URL, originBase: URL): string {
  const basePath = originBase.pathname.replace(/\/+$/, "");
  const target = new URL(originBase.origin);
  target.pathname = `${basePath}${requestUrl.pathname}`;
  target.search = requestUrl.search;
  return target.toString();
}

function buildUpstreamHeaders(request: Request, requestUrl: URL): Headers {
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.set("X-Forwarded-Host", requestUrl.host);
  headers.set("X-Forwarded-Proto", requestUrl.protocol.replace(":", ""));
  return headers;
}

export default {
  /** Edge proxy forwarding PassUp API requests to the Express backend origin. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const requestUrl = new URL(request.url);
    const originBase = resolveOriginUrl(env);

    if (request.method === "GET" && requestUrl.pathname === "/worker-health") {
      return jsonResponse(
        {
          status: "OK",
          service: "passup-worker",
          originConfigured: Boolean(originBase),
        },
        200,
        corsHeaders,
      );
    }

    if (!originBase) {
      return jsonResponse(
        {
          status: "error",
          message: "Worker ORIGIN_URL is not configured.",
        },
        500,
        corsHeaders,
      );
    }

    const upstreamUrl = buildUpstreamUrl(requestUrl, originBase);
    const upstreamHeaders = buildUpstreamHeaders(request, requestUrl);
    const hasBody = request.method !== "GET" && request.method !== "HEAD";

    try {
      const upstreamResponse = await fetch(upstreamUrl, {
        method: request.method,
        headers: upstreamHeaders,
        body: hasBody ? request.body : undefined,
        redirect: "manual",
      });
      return withCors(upstreamResponse, corsHeaders);
    } catch {
      return jsonResponse(
        {
          status: "error",
          message: "Upstream backend unreachable.",
        },
        502,
        corsHeaders,
      );
    }
  },
};
