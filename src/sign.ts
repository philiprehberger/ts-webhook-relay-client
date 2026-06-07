import { createHmac } from "node:crypto";

/**
 * Sign a request body the same way Webhook Relay signs outbound
 * deliveries. Use to build receiver-side test fixtures, to stand up
 * compatible senders, or to verify that your verifier matches the wire
 * format byte-for-byte.
 */
export function signBody(
  secret: string,
  body: string,
  timestamp: number = Math.floor(Date.now() / 1000),
): { timestamp: number; signature: string; header: string } {
  const hex = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");

  return {
    timestamp,
    signature: hex,
    header: `t=${timestamp},v1=${hex}`,
  };
}
