import { describe, expect, it } from "vitest";

import type { KiloCatalogModel, KiloModelCatalog } from "../selection/model-catalog";
import {
	comparableModels,
	effectiveComparedModels,
	MAX_COMPARED_MODELS,
	toggleComparedModel,
} from "./compared-models";

const ref = (providerID: string, modelID: string) => ({ providerID, modelID });

function model(providerID: string, modelID: string, extra: Partial<KiloCatalogModel> = {}) {
	return {
		id: `${providerID}/${modelID}`,
		name: modelID,
		providerID,
		modelID,
		...extra,
	} as KiloCatalogModel;
}

const CATALOG: KiloModelCatalog = {
	providers: [
		{ id: "kilo", name: "Kilo", connected: true },
		{ id: "local", name: "Local", connected: true },
		{ id: "other", name: "Other", connected: false },
	],
	models: [
		model("kilo", "alpha"),
		model("kilo", "beta", { disabled: true }),
		model("local", "gamma"),
		model("other", "delta"),
	],
	defaults: {},
};

describe("picking models to compare", () => {
	it("adds a model, and removes it when picked again", () => {
		const one = toggleComparedModel([], ref("kilo", "alpha"));
		const none = toggleComparedModel(one, ref("kilo", "alpha"));

		expect(one).toEqual([ref("kilo", "alpha")]);
		expect(none).toEqual([]);
	});

	it("holds three models beside the composer's, ignoring a fourth", () => {
		const three = ["a", "b", "c"].map((id) => ref("kilo", id));

		expect(MAX_COMPARED_MODELS).toBe(3);
		expect(toggleComparedModel(three, ref("kilo", "d"))).toEqual(three);
		expect(toggleComparedModel(three, ref("kilo", "b"))).toEqual([
			ref("kilo", "a"),
			ref("kilo", "c"),
		]);
	});

	it("offers the models that can be picked, but the composer's own", () => {
		const offered = comparableModels(CATALOG, ref("kilo", "alpha"));

		expect(offered.map((entry) => entry.id)).toEqual(["local/gamma"]);
		expect(comparableModels(undefined, undefined)).toEqual([]);
	});

	it("leaves out a picked model the composer now uses, or that can no longer be picked", () => {
		const picked = [ref("kilo", "alpha"), ref("local", "gamma"), ref("other", "delta")];

		expect(effectiveComparedModels(CATALOG, picked, ref("kilo", "alpha"))).toEqual([
			ref("local", "gamma"),
		]);
		expect(effectiveComparedModels(undefined, picked, undefined)).toEqual([]);
	});
});
