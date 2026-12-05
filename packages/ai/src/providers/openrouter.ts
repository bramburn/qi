import { openAICompletionsApi } from "../api/openai-completions.lazy.ts";
import { envApiKeyAuth, lazyOAuth } from "../auth/helpers.ts";
import { loadOpenRouterOAuth } from "../auth/oauth/load.ts";
import type { Provider } from "../models.ts";
import type { Model } from "../types.ts";
import { OPENROUTER_MODELS } from "./openrouter.models.ts";
import { fetchOpenRouterModels } from "./openrouter-live.ts";

/**
 * Marks a persisted catalog entry as a live OpenRouter fetch. Entries without
 * this tag come from the old pi.dev overlay and are discarded on restore so a
 * partial overlay can never replace the full catalog.
 */
export const OPENROUTER_LIVE_CATALOG_TAG = "openrouter-live-v1";

export function openrouterProvider(): Provider<"openai-completions"> {
	let models: readonly Model<"openai-completions">[] = Object.values(OPENROUTER_MODELS);
	const streams = openAICompletionsApi();

	return {
		id: "openrouter",
		name: "OpenRouter",
		baseUrl: "https://openrouter.ai/api/v1",
		auth: {
			apiKey: envApiKeyAuth("OpenRouter API key", ["OPENROUTER_API_KEY"]),
			oauth: lazyOAuth({
				name: "OpenRouter OAuth",
				loginLabel: "Sign in with OpenRouter",
				load: loadOpenRouterOAuth,
			}),
		},
		getModels: () => models,
		refreshModels: async (context) => {
			const stored = context.stored;
			if (stored?.etag === OPENROUTER_LIVE_CATALOG_TAG) {
				const restored = stored.models
					.filter((model) => model.provider === "openrouter")
					.map((model) => model as Model<"openai-completions">);
				if (
					!(await context.publish({
						update: () => {
							models = restored;
						},
					}))
				) {
					return;
				}
			}

			if (!context.allowNetwork || context.signal.aborted) return;
			const refreshed = await fetchOpenRouterModels({ force: context.force, signal: context.signal });
			if (context.signal.aborted) return;
			// Replace, don't merge: a live catalog also drops models OpenRouter removed.
			await context.publish({
				persist: { models: refreshed, checkedAt: Date.now(), etag: OPENROUTER_LIVE_CATALOG_TAG },
				update: () => {
					models = refreshed;
				},
			});
		},
		stream: (model, context, options) => streams.stream(model, context, options),
		streamSimple: (model, context, options) => streams.streamSimple(model, context, options),
	};
}
