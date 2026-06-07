/**
 * Sender-side fetch client for the Webhook Relay API. Hand-written and
 * dependency-free — no `openapi-generator-cli` output — so the bundle
 * stays small and the API surface stays predictable.
 *
 * Covers the endpoints integrators actually call from application code:
 * ingest an event, list / retrieve events, manage subscriptions, retrieve
 * deliveries. For the long-tail (deliveries retry, dead-letters, manual
 * webhook probes) drop down to `request<T>()` directly.
 */
export type WebhookRelayClientOptions = {
  /** Bearer key — `whk_live_...`, `whk_test_...`, or `whk_sandbox_...`. */
  apiKey: string;
  /** Override the API base URL. Defaults to the production demo host. */
  baseUrl?: string;
  /** Custom fetch implementation. Defaults to global `fetch`. */
  fetch?: typeof fetch;
};

export type EventCreateInput = {
  type: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
};

export type Event = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  idempotency_key: string | null;
  source_ip: string | null;
  created_at: string;
  deliveries_summary: {
    total: number;
    succeeded: number;
    failed: number;
    pending: number;
  };
};

export type Subscription = {
  id: string;
  name: string | null;
  url: string;
  event_filter: string;
  state: "active" | "paused" | "disabled";
  consecutive_failures: number;
  paused_at: string | null;
  secret_rotated_at: string | null;
  created_at: string;
  updated_at: string;
};

export type SubscriptionWithSecret = Subscription & { signing_secret: string };

export type Delivery = {
  id: string;
  event_id: string;
  subscription_id: string;
  status: "pending" | "success" | "failed" | "dead";
  attempts_made: number;
  next_attempt_at: string | null;
  final_status_code: number | null;
  completed_at: string | null;
  created_at: string;
  attempts?: Array<{
    attempt_number: number;
    request_signature: string;
    response_status: number | null;
    response_headers: Record<string, string> | null;
    response_body_snippet: string | null;
    latency_ms: number | null;
    error_code: string | null;
    attempted_at: string;
  }>;
};

export type Page<T> = {
  data: T[];
  next_cursor: string | null;
};

export class WebhookRelayError extends Error {
  constructor(
    public readonly status: number,
    public readonly title: string,
    public readonly detail?: string,
    public readonly raw?: unknown,
  ) {
    super(`${status} ${title}${detail ? `: ${detail}` : ""}`);
    this.name = "WebhookRelayError";
  }
}

const DEFAULT_BASE = "https://api.webhook-relay.dcsuniverse.com";

export class WebhookRelayClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: WebhookRelayClientOptions) {
    if (!opts.apiKey) throw new Error("WebhookRelayClient: apiKey is required");
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, "");
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
  }

  // ─── events ──────────────────────────────────────────────────────────
  ingest(input: EventCreateInput): Promise<Event> {
    const headers: Record<string, string> = {};
    if (input.idempotencyKey) headers["Idempotency-Key"] = input.idempotencyKey;
    return this.request<Event>("POST", "/v1/events", {
      headers,
      body: { type: input.type, payload: input.payload },
    });
  }

  listEvents(params: { type?: string; cursor?: string; limit?: number } = {}): Promise<Page<Event>> {
    return this.request<Page<Event>>("GET", `/v1/events${qs(params)}`);
  }

  getEvent(id: string): Promise<Event> {
    return this.request<Event>("GET", `/v1/events/${encodeURIComponent(id)}`);
  }

  // ─── subscriptions ───────────────────────────────────────────────────
  createSubscription(input: {
    url: string;
    name?: string;
    eventFilter?: string;
  }): Promise<SubscriptionWithSecret> {
    return this.request<SubscriptionWithSecret>("POST", "/v1/subscriptions", {
      body: {
        url: input.url,
        name: input.name,
        event_filter: input.eventFilter,
      },
    });
  }

  listSubscriptions(params: { state?: string; cursor?: string; limit?: number } = {}): Promise<Page<Subscription>> {
    return this.request<Page<Subscription>>("GET", `/v1/subscriptions${qs(params)}`);
  }

  getSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>("GET", `/v1/subscriptions/${encodeURIComponent(id)}`);
  }

  pauseSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>("POST", `/v1/subscriptions/${encodeURIComponent(id)}/pause`);
  }

  resumeSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>("POST", `/v1/subscriptions/${encodeURIComponent(id)}/resume`);
  }

  rotateSubscriptionSecret(id: string): Promise<SubscriptionWithSecret> {
    return this.request<SubscriptionWithSecret>("POST", `/v1/subscriptions/${encodeURIComponent(id)}/rotate-secret`);
  }

  // ─── deliveries ──────────────────────────────────────────────────────
  listDeliveries(params: { event_id?: string; subscription_id?: string; status?: string; cursor?: string; limit?: number } = {}): Promise<Page<Delivery>> {
    return this.request<Page<Delivery>>("GET", `/v1/deliveries${qs(params)}`);
  }

  getDelivery(id: string): Promise<Delivery> {
    return this.request<Delivery>("GET", `/v1/deliveries/${encodeURIComponent(id)}`);
  }

  // ─── escape hatch ────────────────────────────────────────────────────
  async request<T>(
    method: string,
    path: string,
    init: { body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    };

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

    if (response.status === 204) return undefined as T;

    const raw = await response.text();
    const parsed = raw ? safeParse(raw) : null;

    if (!response.ok) {
      const problem = (parsed ?? {}) as Record<string, unknown>;
      throw new WebhookRelayError(
        typeof problem.status === "number" ? problem.status : response.status,
        typeof problem.title === "string" ? problem.title : response.statusText,
        typeof problem.detail === "string" ? problem.detail : undefined,
        parsed,
      );
    }

    return (parsed ?? {}) as T;
  }
}

function qs(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== "");
  if (entries.length === 0) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of entries) sp.set(k, String(v));
  return `?${sp.toString()}`;
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
