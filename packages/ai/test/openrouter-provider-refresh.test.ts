import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryCredentialStore } from "../src/auth/credential-store.ts";
import { createModels } from "../src/models.ts";
import { InMemoryModelsStore } from "../src/models-store.ts";
import { OPENROUTER_LIVE_CATALOG_TAG, openrouterProvider } from "../src/providers/openrouter.ts";
import { mapOpenRouterModel, type OpenRouterModelListItem } from "../src/providers/openrouter-live.ts";

const staticProvider = openrouterProvider();
const staticModelIds = staticProvider.getModels().map((model) => model.id);

function liveEntry(id: string): OpenRouterModelListItem {
	return {
		id,
		name: id,
		supported_parameters: ["tools"],
		architecture: { modality: "text->text" },
		pricing: { prompt: "0.000001", completion: "0.000002" },
		top_provider: { context_length: 100000, max_completion_tokens: 4096 },
	};
}

function stubFetch(body: unknown): void {
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => ({ ok: true, status: 200, json: async () => body }) as Response),
	);
}

async function configuredStore(): Promise<InMemoryCredentialStore> {
	const credentials = new InMemoryCredentialStore();
	await credentials.modify("openrouter", async () => ({ type: "api_key", key: "test-key" }));
	return credentials;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("openrouter provider refresh", () => {
	it("replaces the static catalog with the live catalog and persists it", async () => {
		expect(staticModelIds.length).toBeGreaterThan(0);
		const removedStaticId = staticModelIds[0];
		const addedId = "test/newly-published-model";
		stubFetch({ data: [liveEntry(addedId)] });

		const credentials = await configuredStore();
		const store = new InMemoryModelsStore();
		const models = createModels({ credentials, modelsStore: store });
		models.setProvider(openrouterProvider());

		const result = await models.refresh({ providers: ["openrouter"], force: true });

		expect(result.errors.size).toBe(0);
		expect(models.getModel("openrouter", addedId)).toBeDefined();
		expect(models.getModel("openrouter", removedStaticId)).toBeUndefined();
		expect(models.getModels("openrouter").map((model) => model.id)).toEqual([addedId]);

		const persisted = await store.read("openrouter");
		expect(persisted?.etag).toBe(OPENROUTER_LIVE_CATALOG_TAG);
		expect(persisted?.models.map((model) => model.id)).toEqual([addedId]);
	});

	it("restores the persisted live catalog without network access", async () => {
		const store = new InMemoryModelsStore();
		await store.write("openrouter", {
			models: [mapOpenRouterModel(liveEntry("test/persisted-model"))],
			checkedAt: 1,
			etag: OPENROUTER_LIVE_CATALOG_TAG,
		});
		const models = createModels({ credentials: await configuredStore(), modelsStore: store });
		models.setProvider(openrouterProvider());

		const result = await models.refresh({ providers: ["openrouter"], allowNetwork: false });

		expect(result.errors.size).toBe(0);
		expect(models.getModels("openrouter").map((model) => model.id)).toEqual(["test/persisted-model"]);
	});

	it("keeps the static catalog and reports an error when the live fetch fails", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new Error("network down");
			}),
		);

		const credentials = await configuredStore();
		const store = new InMemoryModelsStore();
		const models = createModels({ credentials, modelsStore: store });
		models.setProvider(openrouterProvider());

		const result = await models.refresh({ providers: ["openrouter"], force: true });

		expect(result.errors.get("openrouter")?.message).toContain("network down");
		expect(models.getModels("openrouter").map((model) => model.id)).toEqual(staticModelIds);
		expect(await store.read("openrouter")).toBeUndefined();
	});
});
