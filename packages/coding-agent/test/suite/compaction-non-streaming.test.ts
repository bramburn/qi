import type { AssistantMessage, Context, Model, SimpleStreamOptions } from "@bramburn/qi-ai";
import { createAssistantMessageEventStream, fauxAssistantMessage } from "@bramburn/qi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHarness, type Harness } from "./harness.ts";

function createUsage(totalTokens: number) {
	return {
		input: totalTokens,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}

function seedCompactableSession(harness: Harness): void {
	const model = harness.getModel();
	const now = Date.now();
	harness.sessionManager.appendMessage({
		role: "user",
		content: [{ type: "text", text: "message to compact" }],
		timestamp: now - 1000,
	});
	const assistant: AssistantMessage = {
		...fauxAssistantMessage("assistant response to compact", { timestamp: now - 500 }),
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: createUsage(100),
	};
	harness.sessionManager.appendMessage(assistant);
	harness.session.agent.state.messages = harness.sessionManager.buildSessionContext().messages;
}

/**
 * Replace the stream function with one that records the summarisation request
 * options and returns a canned summary.
 */
function captureSummaryOptions(
	harness: Harness,
	stopReason: "stop" | "length" = "stop",
): { options: () => SimpleStreamOptions | undefined } {
	let captured: SimpleStreamOptions | undefined;
	harness.session.agent.streamFunction = (model: Model<any>, _context: Context, options?: SimpleStreamOptions) => {
		captured = options;
		const stream = createAssistantMessageEventStream();
		queueMicrotask(() => {
			const message: AssistantMessage = {
				...fauxAssistantMessage("summary", { stopReason }),
				api: model.api,
				provider: model.provider,
				model: model.id,
				usage: createUsage(10),
			};
			stream.push({ type: "done", reason: stopReason, message });
			stream.end();
		});
		return stream;
	};
	return { options: () => captured };
}

describe("compaction non-streaming summariser timeouts", () => {
	const harnesses: Harness[] = [];

	afterEach(() => {
		delete process.env.QI_COMPACTION_TIMEOUT_MS;
		vi.restoreAllMocks();
		while (harnesses.length > 0) {
			harnesses.pop()?.cleanup();
		}
	});

	async function createCompactionHarness(
		settings: { keepRecentTokens?: number; summaryTimeoutMs?: number } = {},
	): Promise<Harness> {
		const harness = await createHarness({
			models: [{ id: "faux-1", contextWindow: 1000, maxTokens: 100 }],
			settings: {
				compaction: {
					keepRecentTokens: settings.keepRecentTokens ?? 1,
					reserveTokens: 0,
					summaryTimeoutMs: settings.summaryTimeoutMs,
				},
			},
		});
		harnesses.push(harness);
		return harness;
	}

	it("defaults to 240000ms for a non-streaming compaction model", async () => {
		const harness = await createCompactionHarness();
		(harness.getModel() as Model<"openai-completions">).compat = { supportsStreaming: false };
		seedCompactableSession(harness);
		const { options } = captureSummaryOptions(harness);

		await harness.session.compact();

		expect(options()?.timeoutMs).toBe(240_000);
	});

	it("uses compaction.summaryTimeoutMs when configured", async () => {
		const harness = await createCompactionHarness({ summaryTimeoutMs: 30_000 });
		(harness.getModel() as Model<"openai-completions">).compat = { supportsStreaming: false };
		seedCompactableSession(harness);
		const { options } = captureSummaryOptions(harness);

		await harness.session.compact();

		expect(options()?.timeoutMs).toBe(30_000);
	});

	it("falls back to QI_COMPACTION_TIMEOUT_MS when the setting is absent", async () => {
		process.env.QI_COMPACTION_TIMEOUT_MS = "45000";
		const harness = await createCompactionHarness();
		(harness.getModel() as Model<"openai-completions">).compat = { supportsStreaming: false };
		seedCompactableSession(harness);
		const { options } = captureSummaryOptions(harness);

		await harness.session.compact();

		expect(options()?.timeoutMs).toBe(45_000);
	});

	it("clamps a configured timeout to 5000..900000ms", async () => {
		const low = await createCompactionHarness({ summaryTimeoutMs: 1_000 });
		(low.getModel() as Model<"openai-completions">).compat = { supportsStreaming: false };
		seedCompactableSession(low);
		const lowOptions = captureSummaryOptions(low);
		await low.session.compact();
		expect(lowOptions.options()?.timeoutMs).toBe(5_000);

		const high = await createCompactionHarness({ summaryTimeoutMs: 2_000_000 });
		(high.getModel() as Model<"openai-completions">).compat = { supportsStreaming: false };
		seedCompactableSession(high);
		const highOptions = captureSummaryOptions(high);
		await high.session.compact();
		expect(highOptions.options()?.timeoutMs).toBe(900_000);
	});

	it("leaves a streaming model without a client-side timeout", async () => {
		const harness = await createCompactionHarness();
		seedCompactableSession(harness);
		const { options } = captureSummaryOptions(harness);

		await harness.session.compact();

		expect(options()?.timeoutMs).toBeUndefined();
	});

	it("still refuses to persist a truncated summary", async () => {
		const harness = await createCompactionHarness();
		(harness.getModel() as Model<"openai-completions">).compat = { supportsStreaming: false };
		seedCompactableSession(harness);
		captureSummaryOptions(harness, "length");

		await expect(harness.session.compact()).rejects.toThrow("generation hit the token cap");
		expect(harness.sessionManager.getEntries().filter((entry) => entry.type === "compaction")).toHaveLength(0);
	});
});
