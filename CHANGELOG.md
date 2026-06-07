# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-06-07

### Added

- `verifySignature(secret, body, header, toleranceSeconds?)` — receiver-side HMAC verifier matching the `t=…,v1=…` Stripe/Svix header format. Constant-time comparison, configurable timestamp tolerance.
- `signBody(secret, body, timestamp?)` — produces the same header format for tests and compatible senders.
- `WebhookRelayClient` — small dependency-free fetch wrapper covering events, subscriptions, and deliveries with typed responses. Drops down to `request<T>()` for the long-tail endpoints.
- `WebhookRelayError` — thrown on 4xx/5xx with the RFC 7807 problem payload preserved.
