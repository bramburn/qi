import type { Model } from "../types.ts";
import { inputModalities, roundCost } from "./model-mapping.ts";
import { shouldIncludeOpenRouterModel } from "./openrouter-filter.ts";
import { getOpenRouterThinkingLevelMap, type OpenRouterReasoningMetadata } from "./openrouter-reasoning-options.ts";

const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";

/** One entry from the live OpenRouter `/api/v1/models` response. */
export interface OpenRouterModelListItem {
	id: string;
	name: string;
	supported_parameters?: string[];
	architecture?: { modality?: string };
	pricing?: {
		prompt?: string;
		completion?: string;
		input_cache_read?: string;
		input_cache_write?: string;
	};
	top_provider?: {
		context_length?: number;
		max_completion_tokens?: number;
	};
	context_length?: number;
	reasoning?: OpenRouterReasoningMetadata;
}

export interface FetchOpenRouterModelsOptions {
	/** Bypass HTTP caching; used by `qi update --models`. */
	readonly force?: boolean;
	readonly signal?: AbortSignal;
}

/** Map one OpenRouter API entry to a pi model, preserving the generator's mapping. */
export function mapOpenRouterModel(model: OpenRouterModelListItem): Model<"openai-completions"> {
	const input = inputModalities((model.architecture?.modality ?? "").split("->")[0]?.split("+"));

	const inputCost = roundCost(Number.parseFloat(model.pricing?.prompt || "0") * 1_000_000);
	const outputCost = roundCost(Number.parseFloat(model.pricing?.completion || "0") * 1_000_000);
	const cacheReadCost = roundCost(Number.parseFloat(model.pricing?.input_cache_read || "0") * 1_000_000);
	const cacheWriteCost = roundCost(Number.parseFloat(model.pricing?.input_cache_write || "0") * 1_000_000);

	const contextWindow = model.top_provider?.context_length || model.context_length || 4096;
	const thinkingLevelMap = getOpenRouterThinkingLevelMap(model.reasoning);

	return {
		id: model.id,
		name: model.name,
		api: "openai-completions",
		baseUrl: "https://openrouter.ai/api/v1",
		provider: "openrouter",
		reasoning: model.supported_parameters?.includes("reasoning") || false,
		...(thinkingLevelMap && { thinkingLevelMap }),
		input,
		cost: {
			input: inputCost,
			output: outputCost,
			cacheRead: cacheReadCost,
			cacheWrite: cacheWriteCost,
		},
		contextWindow,
		maxTokens: model.top_provider?.max_completion_tokens || 4096,
	};
}

/** Live OpenRouter catalog: fetch /api/v1/models, filter by tools support, map to pi models. */
export async function fetchOpenRouterModels(
	options: FetchOpenRouterModelsOptions = {},
): Promise<Model<"openai-completions">[]> {
	const response = await fetch(OPENROUTER_MODELS_URL, {
		signal: options.signal,
		headers: options.force ? { "Cache-Control": "no-cache" } : undefined,
	});
	if (!response.ok) {
		throw new Error(`OpenRouter API returned ${response.status}`);
	}
	const body = (await response.json()) as { data?: OpenRouterModelListItem[] };
	return (body.data ?? []).filter((entry) => shouldIncludeOpenRouterModel(entry)).map(mapOpenRouterModel);
}
