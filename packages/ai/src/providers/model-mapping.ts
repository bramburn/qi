import type { MediaType } from "../types.ts";

/** Derive input modalities from a registry modality list (models.dev style). */
export function inputModalities(modalities: readonly string[] | undefined): MediaType[] {
	const input: MediaType[] = ["text"];
	for (const modality of ["image", "video", "pdf", "audio"] as const) {
		if (modalities?.includes(modality)) input.push(modality);
	}
	return input;
}

export function roundCost(value: number): number {
	return Number(value.toFixed(6));
}
