# Non-streaming models

Some OpenAI-compatible summariser models reject `stream: true` and return their
whole answer in one JSON payload. ScaleDown's `summarize` model is the worked
example: a streaming request to `https://api.scaledown.ai/v1` fails with a 400,
and its response is a JSON envelope rather than plain message text.

Two `compat` flags make such a model usable without touching compaction or the
agent loop. Both are per-model settings in `models.json` (or in the model entry
passed to `qi.registerProvider`).

## `compat.supportsStreaming`

Default `true`. When set to `false`, the `openai-completions` adapter issues one
non-streaming request and synthesizes the normal assistant event stream
(`start` → `text_start` → `text_delta` → `text_end` → `done`). Every consumer
(compaction, agent turns, extensions) sees the same events it would get from a
streamed response.

## `compat.jsonContentField`

When set, `choices[0].message.content` is parsed as JSON and the named string
field becomes the message text. ScaleDown returns:

```json
{
  "summary": "…",
  "input_chars": 81234,
  "output_chars": 921,
  "latency_ms": 2400,
  "input_tokens": 21000,
  "finish_reason": "stop",
  "notice": null,
  "ocr_text": null
}
```

With `"jsonContentField": "summary"`, the `summary` string becomes the message
text. If the envelope's own `finish_reason` is `"length"`, the adapter maps it to
`stopReason: "length"`. That matters: ScaleDown reports truncation inside the
JSON body while the outer `finish_reason` stays `"stop"`. Without the mapping, an
incomplete summary would pass qi's truncation guard and be persisted as a
session checkpoint. Malformed JSON is left as raw text rather than failing the
request.

## `compat.requestTimeoutMs`

Timeout for the non-streaming request, in milliseconds. Default `240000` (four
minutes), which is enough for the 504s that gateways start returning around 100
seconds. Ignored on the streaming path, where `options.timeoutMs` already
controls the SDK's own timeout.

A timeout aborts the HTTP request and surfaces as:

```
request timed out after <n>ms (non-streaming <provider>/<model>)
```

That wording is classified as transient by the retry utilities, and does not
match the rate-limit or context-overflow patterns. A user abort always wins over
the timeout and surfaces as `stopReason: "aborted"` with no timeout message.

## Compaction timeout precedence

The summarisation request timeout is resolved per request, highest priority
first:

1. `compaction.summaryTimeoutMs` in `settings.json`
2. `QI_COMPACTION_TIMEOUT_MS` (milliseconds)
3. `240000` ms when the compaction model has `supportsStreaming: false`
4. unset — streaming models keep today's behaviour (no client-side timeout)

Configured values (1 and 2) are clamped to `[5000, 900000]`. The setting is an
additive optional key; no settings migration is needed.

## ScaleDown example

`~/.qi/agent/models.json`:

```json
{
  "providers": {
    "scaledown": {
      "name": "ScaleDown",
      "baseUrl": "https://api.scaledown.ai/v1",
      "api": "openai-completions",
      "apiKey": "$SCALEDOWN_API_KEY",
      "authHeader": true,
      "models": [
        {
          "id": "summarize",
          "name": "ScaleDown Summarize",
          "reasoning": false,
          "input": ["text"],
          "cost": { "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0 },
          "contextWindow": 128000,
          "maxTokens": 4000,
          "compat": {
            "supportsStreaming": false,
            "jsonContentField": "summary",
            "requestTimeoutMs": 240000
          }
        }
      ]
    }
  }
}
```

The same model via an extension:

```ts
qi.registerProvider("scaledown", {
	baseUrl: "https://api.scaledown.ai/v1",
	apiKey: "$SCALEDOWN_API_KEY",
	authHeader: true,
	api: "openai-completions",
	models: [
		{
			id: "summarize",
			name: "ScaleDown Summarize",
			reasoning: false,
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow: 128000,
			maxTokens: 4000,
			compat: {
				supportsStreaming: false,
				jsonContentField: "summary",
				requestTimeoutMs: 240000,
			},
		},
	],
});
```

Notes:

- ScaleDown clamps output to 4000 tokens and fixes sampling parameters
  server-side, so `maxTokens`/`temperature` from qi are advisory.
- Point the global `compactionModel` setting (or `/settings → Compaction model`)
  at this model to use it for `/compact` and auto-compaction.

## Tests

- `packages/ai/test/non-streaming-completions.test.ts` covers the synthesized
  event stream, JSON unwrapping, truncation mapping, timeout, and abort paths.
- `packages/coding-agent/test/suite/compaction-non-streaming.test.ts` covers the
  timeout precedence chain and the truncation guard.