import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchOpenRouterModels, type OpenRouterModelListItem } from "../src/providers/openrouter-live.ts";

function openRouterEntry(overrides: Partial<OpenRouterModelListItem> = {}): OpenRouterModelListItem {
	return {
		id: "test/tool-model",
		name: "Tool Model",
		supported_parameters: ["tools", "reasoning"],
		architecture: { modality: "text+image->text" },
		pricing: {
			prompt: "0.000001",
			completion: "0.000002",
			input_cache_read: "0.0000005",
			input_cache_write: "0.0000007",
		},
		top_provider: { context_length: 128000, max_completion_tokens: 8192 },
		reasoning: { supported_efforts: ["low", "high"], mandatory: true },
		...overrides,
	};
}

function stubFetch(body: unknown, init: { ok?: boolean; status?: number } = {}): ReturnType<typeof vi.fn> {
	const fetchMock = vi.fn(async () => {
		const status = init.status ?? 200;
		return {
			ok: init.ok ?? true,
			status,
			json: async () => body,
		} as Response;
	});
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("fetchOpenRouterModels", () => {
	it("fetches, filters non-tool models, and maps entries to pi models", async () => {
		stubFetch({
			data: [
				openRouterEntry(),
				openRouterEntry({
					id: "test/no-tools",
					name: "No Tools",
					supported_parameters: ["reasoning"],
				}),
			],
		});

		const models = await fetchOpenRouterModels();

		expect(models).toHaveLength(1);
		expect(models[0]).toEqual({
			id: "test/tool-model",
			name: "Tool Model",
			api: "openai-completions",
			baseUrl: "https://openrouter.ai/api/v1",
			provider: "openrouter",
			reasoning: true,
			thinkingLevelMap: {
				off: null,
				minimal: null,
				low: "low",
				medium: null,
				high: "high",
				xhigh: null,
				max: null,
			},
			input: ["text", "image"],
			cost: {
				input: 1,
				output: 2,
				cacheRead: 0.5,
				cacheWrite: 0.7,
			},
			contextWindow: 128000,
			maxTokens: 8192,
		});
	});

	it("sends no-cache only when forced", async () => {
		const fetchMock = stubFetch({ data: [] });

		await fetchOpenRouterModels({ force: true });
		expect(fetchMock).toHaveBeenLastCalledWith(
			"https://openrouter.ai/api/v1/models",
			expect.objectContaining({ headers: { "Cache-Control": "no-cache" } }),
		);

		await fetchOpenRouterModels();
		expect(fetchMock).toHaveBeenLastCalledWith(
			"https://openrouter.ai/api/v1/models",
			expect.objectContaining({ headers: undefined }),
		);
	});

	it("throws on a non-ok response", async () => {
		stubFetch({}, { ok: false, status: 503 });

		await expect(fetchOpenRouterModels({ force: true })).rejects.toThrow("OpenRouter API returned 503");
	});
});
