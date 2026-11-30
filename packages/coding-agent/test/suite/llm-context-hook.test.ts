import { type Context, createAssistantMessageEventStream, fauxAssistantMessage } from "@bramburn/qi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assistantMsg, userMsg } from "../utilities.ts";
import { createHarness, getMessageText, getUserTexts, type Harness } from "./harness.ts";

function contextText(context: Context): string {
	return context.messages.map((message) => getMessageText(message)).join("\n");
}

describe("llm_context extension hook", () => {
	const harnesses: Harness[] = [];

	afterEach(() => {
		vi.restoreAllMocks();
		while (harnesses.length > 0) {
			harnesses.pop()?.cleanup();
		}
	});

	it("transforms the outbound messages and system prompt without mutating history", async () => {
		const seen: Array<{ messages: string; systemPrompt: string; purpose: string }> = [];
		const harness = await createHarness({
			systemPrompt: "base system prompt",
			extensionFactories: [
				(pi) => {
					pi.on("llm_context", (event) => {
						seen.push({
							messages: event.messages.map((message) => getMessageText(message)).join("\n"),
							systemPrompt: event.systemPrompt,
							purpose: event.purpose,
						});
						return {
							messages: event.messages.map((message) =>
								message.role === "user"
									? {
											...message,
											content: [{ type: "text" as const, text: "redacted request" }],
										}
									: message,
							),
							systemPrompt: `${event.systemPrompt} [hooked]`,
						};
					});
				},
			],
		});
		harnesses.push(harness);

		let captured: Context | undefined;
		harness.setResponses([
			(context) => {
				captured = context;
				return fauxAssistantMessage("ok");
			},
		]);

		await harness.session.prompt("secret request");

		expect(seen).toHaveLength(1);
		expect(seen[0]?.purpose).toBe("agent");
		expect(seen[0]?.messages).toContain("secret request");
		expect(seen[0]?.systemPrompt.length).toBeGreaterThan(0);

		expect(captured).toBeDefined();
		expect(contextText(captured!)).toContain("redacted request");
		expect(contextText(captured!)).not.toContain("secret request");
		expect(captured!.systemPrompt).toBe(`${seen[0]!.systemPrompt} [hooked]`);

		// Session history keeps the original user message.
		expect(getUserTexts(harness)).toContain("secret request");
	});

	it("chains handlers in registration order", async () => {
		const harness = await createHarness({
			systemPrompt: "chain",
			extensionFactories: [
				(pi) => {
					pi.on("llm_context", (event) => ({ systemPrompt: `${event.systemPrompt}-first` }));
				},
				(pi) => {
					pi.on("llm_context", (event) => ({ systemPrompt: `${event.systemPrompt}-second` }));
				},
			],
		});
		harnesses.push(harness);

		let captured: Context | undefined;
		harness.setResponses([
			(context) => {
				captured = context;
				return fauxAssistantMessage("ok");
			},
		]);

		await harness.session.prompt("hello");

		expect(captured!.systemPrompt).toMatch(/-first-second$/);
	});

	it("skips a throwing handler and still sends the request", async () => {
		const harness = await createHarness({
			systemPrompt: "base",
			extensionFactories: [
				(pi) => {
					pi.on("llm_context", (event) => ({ systemPrompt: `${event.systemPrompt}-before-error` }));
				},
				(pi) => {
					pi.on("llm_context", () => {
						throw new Error("handler boom");
					});
				},
			],
		});
		harnesses.push(harness);

		let captured: Context | undefined;
		harness.setResponses([
			(context) => {
				captured = context;
				return fauxAssistantMessage("survived");
			},
		]);

		await harness.session.prompt("hello");

		expect(captured!.systemPrompt).toMatch(/-before-error$/);
		const assistant = harness.session.messages.at(-1);
		expect(assistant?.role).toBe("assistant");
		expect(getMessageText(assistant)).toBe("survived");
	});

	it("fires with purpose compaction for summarisation requests", async () => {
		const purposes: string[] = [];
		const harness = await createHarness({
			settings: { compaction: { keepRecentTokens: 1, reserveTokens: 0 } },
			extensionFactories: [
				(pi) => {
					pi.on("llm_context", (event) => {
						purposes.push(event.purpose);
					});
				},
			],
		});
		harnesses.push(harness);

		harness.setResponses([fauxAssistantMessage("first reply"), fauxAssistantMessage("compaction summary")]);
		await harness.session.prompt("please compact this conversation");

		await harness.session.compact();

		expect(purposes).toContain("agent");
		expect(purposes).toContain("compaction");
	});

	it("fires with purpose branch-summary for tree summarisation requests", async () => {
		const purposes: string[] = [];
		const harness = await createHarness({
			extensionFactories: [
				(pi) => {
					pi.on("llm_context", (event) => {
						purposes.push(event.purpose);
					});
				},
			],
		});
		harnesses.push(harness);

		harness.session.agent.streamFunction = () => {
			const stream = createAssistantMessageEventStream();
			stream.push({ type: "done", reason: "stop", message: fauxAssistantMessage("branch summary text") });
			return stream;
		};

		const targetId = harness.sessionManager.appendMessage(userMsg("first branch"));
		harness.sessionManager.appendMessage(assistantMsg("first reply"));
		harness.sessionManager.appendMessage(userMsg("abandoned branch work"));
		harness.sessionManager.appendMessage(assistantMsg("abandoned reply"));

		const result = await harness.session.navigateTree(targetId, { summarize: true });

		expect(result.cancelled).toBe(false);
		expect(purposes).toContain("branch-summary");
	});
});
