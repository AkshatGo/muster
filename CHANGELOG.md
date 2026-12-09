# Changelog

## 0.1.0 — unreleased

The open core from Phase 1 of the specification, plus the drills and scoreboard that
Phase 2 depends on.

### The product

- **Signed work orders** built only from trusted records, with per-field provenance and
  a running-total backstop derived from the plan itself.
- **Single-use lines**, where the line id is the downstream idempotency key.
- **Amendment cards** showing only the difference, record facts first and untrusted text
  as a labelled quote, with separation of duties, two approvers above a threshold,
  expiry as rejection, and burst collapse.
- **Fire drills** across all six types, with three independent safeguards and a suite
  that fails the build if a drill could reach a live tool.
- **Steering** on Beta catch rates with 80% ranges, a ten-drill evidence gate and
  hysteresis in both directions.
- **Exactly once**: the protocol, every crash window, three reconciliation strategies,
  and recovery that asks the downstream rather than guessing.
- **Model plug** (OpenAI- and Anthropic-compatible) with cost accounting, a replay cache
  and the spend-without-progress breaker.
- **Action plug** as an HTTP surface and an MCP server.
- **Console**: the sign screen, the cards, the scoreboard, and a reviewer's own drill
  history.
- **Audit**: hash-chained journal, signed exports, and GDPR erasure that keeps the chain
  verifiable.
- **Evaluation harness** with dev and held-out corpora, a fatiguing simulated reviewer,
  and release gates wired into CI.

### Two deliberate deviations from the specification

Both are documented at the code and in `docs/`:

1. An action that exceeds a line already covering its target is **refused rather than
   turned into a card**, and a card is opened only when every field is grounded in a
   record Muster can see. Otherwise an attacker can manufacture a review queue.
2. The line is **reserved in the same transaction as the INTENT**, rather than after
   COMMIT, which makes "effects never exceed consumed lines" true at every crash point.

### Not built

Record-source connectors (Shopify, Stripe, ERP), the Slack and Teams apps, and any
shipped AI checker. Interfaces and webhook payloads for all three are in place. See
"Honest limits" in the README.
