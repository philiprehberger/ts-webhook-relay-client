import { strict as assert } from "node:assert";
import { test } from "node:test";
import { WebhookRelayClient, WebhookRelayError } from "../dist/index.js";

type RecordedCall = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
};

function fakeFetch(
  responder: (call: RecordedCall) => Response | Promise<Response>,
): { fetch: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const impl: typeof fetch = async (input, init) => {
    const url = input instanceof URL ? input.toString() : String(input);
    const method = init?.method ?? "GET";
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = typeof init?.body === "string" ? init.body : undefined;
    const call: RecordedCall = { url, method, headers, body };
    calls.push(call);
    return responder(call);
  };
  return { fetch: impl, calls };
}

test("ingest sends bearer + idempotency header + JSON body", async () => {
  const { fetch: f, calls } = fakeFetch(() =>
    new Response(JSON.stringify({ id: "01TEST", type: "x", payload: {} }), {
      status: 202,
      headers: { "content-type": "application/json" },
    }),
  );

  const client = new WebhookRelayClient({ apiKey: "whk_test_abc", fetch: f });

  await client.ingest({
    type: "order.created",
    payload: { orderId: 42 },
    idempotencyKey: "order-42",
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "https://api.webhook-relay.dcsuniverse.com/v1/events");
  assert.equal(calls[0].headers.authorization, "Bearer whk_test_abc");
  assert.equal(calls[0].headers["idempotency-key"], "order-42");
  assert.equal(calls[0].headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].body ?? "null"), {
    type: "order.created",
    payload: { orderId: 42 },
  });
});

test("4xx response is raised as WebhookRelayError with problem body", async () => {
  const { fetch: f } = fakeFetch(() =>
    new Response(
      JSON.stringify({
        type: "about:blank",
        title: "Invalid request",
        status: 400,
        detail: "type missing",
      }),
      { status: 400, headers: { "content-type": "application/problem+json" } },
    ),
  );

  const client = new WebhookRelayClient({ apiKey: "whk_test_x", fetch: f });

  await assert.rejects(
    () => client.ingest({ type: "", payload: {} }),
    (err: unknown) => {
      assert.ok(err instanceof WebhookRelayError, "should be a WebhookRelayError");
      assert.equal(err.status, 400);
      assert.equal(err.title, "Invalid request");
      assert.equal(err.detail, "type missing");
      return true;
    },
  );
});

test("listSubscriptions encodes query params", async () => {
  const { fetch: f, calls } = fakeFetch(() =>
    new Response(JSON.stringify({ data: [], next_cursor: null }), { status: 200 }),
  );

  const client = new WebhookRelayClient({ apiKey: "whk_test_x", fetch: f });
  await client.listSubscriptions({ state: "paused", limit: 10 });

  assert.match(calls[0].url, /\/v1\/subscriptions\?state=paused&limit=10$/);
});

test("custom baseUrl is honored", async () => {
  const { fetch: f, calls } = fakeFetch(() =>
    new Response(JSON.stringify({ status: "healthy", version: "1.0" }), { status: 200 }),
  );

  const client = new WebhookRelayClient({
    apiKey: "whk_test_x",
    baseUrl: "https://my.relay.example/",
    fetch: f,
  });

  await client.request("GET", "/v1/healthz");
  assert.equal(calls[0].url, "https://my.relay.example/v1/healthz");
});

test("apiKey is required", () => {
  assert.throws(
    () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      new WebhookRelayClient({ apiKey: "" } as any),
    /apiKey is required/,
  );
});
