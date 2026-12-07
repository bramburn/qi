import { afterEach, describe, expect, it, vi } from "vitest";
import { streamSimple } from "../src/api/openai-completions.ts";
import type { AssistantMessage, AssistantMessageEvent, Context, Model } from "../src/types.ts";
import type { AssistantMessageEventStream } from "../src/utils/event-stream.ts";

interface FakeCompletion {
	id?: string;
	model?: string;
	choices: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
		prompt_tokens_details?: { cached_tokens?: number };
	};
}

const mock = vi.hoisted(() => ({
	calls: [] as Array<{ body: Record<string, unknown>; options: Record<string, unknown> }>,
	impl: undefined as undefined | ((body: Record<string, unknown>, options: Record<string, unknown>) => unknown),
}));

vi.mock("openai", () => {
	class FakeOpenAI {
		chat = {
			completions: {
				create: (body: Record<string, unknown>, options: Record<string, unknown>) => {
					mock.calls.push({ body, options });
					const result = mock.impl ? mock.impl(body, options) : Promise.resolve({ choices: [] });
					const promise = Promise.resolve(result) as Promise<unknown> & {
						withResponse: () => Promise<unknown>;
					};
					promise.withResponse = async () => ({
						data: await promise,
						response: { status: 200, headers: new Headers() },
					});
					return promise;
				},
			},
		};
	}

	return { default: FakeOpenAI };
});

function createModel(compat?: Model<"openai-completions">["compat"]): Model<"openai-completions"> {
	return {
		id: "summarize",
		name: "ScaleDown Summarize",
		api: "openai-completions",
		provider: "scaledown",
		baseUrl: "https://api.scaledown.ai/v1",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128_000,
		maxTokens: 4_000,
		compat,
	};
}

const context: Context = {
	messages: [{ role: "user", content: "compress this conversation", timestamp: 1 }],
};

async function collectEvents(
	stream: AssistantMessageEventStream,
): Promise<{ events: AssistantMessageEvent[]; message: AssistantMessage }> {
	const events: AssistantMessageEvent[] = [];
	for await (const event of stream) {
		events.push(event);
	}
	return { events, message: await stream.result() };
}

function pendingUntilAbort(options: Record<string, unknown>): Promise<never> {
	const signal = options.signal as AbortSignal | undefined;
	return new Promise<never>((_resolve, reject) => {
		if (!signal) {
			reject(new Error("no signal passed to the SDK"));
			return;
		}
		if (signal.aborted) {
			reject(signal.reason);
			return;
		}
		signal.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
}

afterEach(() => {
	mock.calls = [];
	mock.impl = undefined;
	vi.unstubAllGlobals();
});

describe("non-streaming openai-completions models", () => {
	it("issues one non-streaming request and synthesizes the assistant event stream", async () => {
		mock.impl = () =>
			({
				id: "chatcmpl-ns",
				model: "summarize-2026",
				choices: [{ message: { content: "hello summary" }, finish_reason: "stop" }],
				usage: { prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 2 } },
			}) satisfies FakeCompletion;

		const stream = streamSimple(createModel({ supportsStreaming: false }), context, { apiKey: "test-key" });
		const { events, message } = await collectEvents(stream);

		expect(mock.calls).toHaveLength(1);
		expect(mock.calls[0].body.model).toBe("summarize");
		expect(mock.calls[0].body.stream).toBe(false);
		expect("stream_options" in mock.calls[0].body).toBe(false);

		expect(events.map((event) => event.type)).toEqual(["start", "text_start", "text_delta", "text_end", "done"]);
		expect(message.content).toEqual([{ type: "text", text: "hello summary" }]);
		expect(message.stopReason).toBe("stop");
		expect(message.usage).toMatchObject({ input: 8, output: 5, cacheRead: 2, totalTokens: 15 });
	});

	it("unwraps jsonContentField and maps an inner finish_reason=length to stopReason=length", async () => {
		mock.impl = () => ({
			choices: [
				{
					message: {
						content: JSON.stringify({
							summary: "unwrapped summary",
							input_chars: 120,
							output_chars: 40,
							finish_reason: "length",
						}),
					},
					finish_reason: "stop",
				},
			],
		});

		const { message } = await collectEvents(
			streamSimple(createModel({ supportsStreaming: false, jsonContentField: "summary" }), context, {
				apiKey: "test-key",
			}),
		);

		expect(message.content).toEqual([{ type: "text", text: "unwrapped summary" }]);
		expect(message.stopReason).toBe("length");
	});

	it("keeps raw content when jsonContentField content is malformed JSON", async () => {
		mock.impl = () => ({
			choices: [{ message: { content: "{not valid json" }, finish_reason: "stop" }],
		});

		const { message } = await collectEvents(
			streamSimple(createModel({ supportsStreaming: false, jsonContentField: "summary" }), context, {
				apiKey: "test-key",
			}),
		);

		expect(message.content).toEqual([{ type: "text", text: "{not valid json" }]);
		expect(message.stopReason).toBe("stop");
	});

	it("aborts the request on timeout and reports it as a request timeout", async () => {
		mock.impl = (_body, options) => pendingUntilAbort(options);

		const { message } = await collectEvents(
			streamSimple(createModel({ supportsStreaming: false }), context, { apiKey: "test-key", timeoutMs: 20 }),
		);

		expect(message.stopReason).toBe("error");
		expect(message.errorMessage).toContain("request timed out after 20ms");
	});

	it("reports a user abort instead of a timeout when both fire", async () => {
		mock.impl = (_body, options) => pendingUntilAbort(options);

		const controller = new AbortController();
		const stream = streamSimple(createModel({ supportsStreaming: false }), context, {
			apiKey: "test-key",
			signal: controller.signal,
		});
		controller.abort();

		const { message } = await collectEvents(stream);

		expect(message.stopReason).toBe("aborted");
		expect(message.errorMessage ?? "").not.toContain("request timed out");
	});

	it("keeps the streaming call shape for models without supportsStreaming", async () => {
		mock.impl = () => ({
			async *[Symbol.asyncIterator]() {
				yield { id: "chatcmpl-stream", choices: [{ delta: { content: "hi" }, finish_reason: null }] };
				yield {
					choices: [{ delta: {}, finish_reason: "stop" }],
					usage: { prompt_tokens: 3, completion_tokens: 1 },
				};
			},
		});

		const { message } = await collectEvents(streamSimple(createModel(), context, { apiKey: "test-key" }));

		expect(mock.calls).toHaveLength(1);
		expect(mock.calls[0].body.stream).toBe(true);
		expect(mock.calls[0].body.stream_options).toEqual({ include_usage: true });
		expect(message.content).toEqual([{ type: "text", text: "hi" }]);
		expect(message.stopReason).toBe("stop");
	});
});
