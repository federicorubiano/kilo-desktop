import {
	isSelectableModel,
	modelRefToId,
	type KiloCatalogModel,
	type KiloModelCatalog,
	type KiloModelRef,
} from "../selection/model-catalog";
import { KILO_PROVIDER_ID } from "../selection/provider-ids";

/** Models compared beside the composer's own: a group holds four work sessions. */
export const MAX_COMPARED_MODELS = 3;

const same = (left: KiloModelRef, right: KiloModelRef) =>
	left.providerID === right.providerID && left.modelID === right.modelID;

export function isConcreteModel(model: KiloCatalogModel): boolean {
	return !(
		model.providerID === KILO_PROVIDER_ID &&
		(model.modelID.startsWith("kilo-auto/") ||
			model.modelID === "auto" ||
			model.modelID === "auto-small" ||
			model.name.startsWith("Auto ") ||
			model.name === "Organization Auto")
	);
}

/** Picks the model, or drops it when it was picked; a pick past the limit is ignored. */
export function toggleComparedModel(
	picked: readonly KiloModelRef[],
	model: KiloModelRef,
): readonly KiloModelRef[] {
	if (picked.some((entry) => same(entry, model))) {
		return picked.filter((entry) => !same(entry, model));
	}
	return picked.length >= MAX_COMPARED_MODELS ? picked : [...picked, model];
}

/** The catalog's models a prompt can be sent to, without the composer's own. */
export function comparableModels(
	catalog: KiloModelCatalog | undefined,
	current: KiloModelRef | undefined,
): readonly KiloCatalogModel[] {
	if (!catalog) return [];
	const currentId = current ? modelRefToId(current) : undefined;
	return catalog.models.filter(
		(model) =>
			!model.disabled &&
			model.id !== currentId &&
			isConcreteModel(model) &&
			isSelectableModel(catalog, model),
	);
}

/** The picked models the first send goes to: still selectable, and not the composer's own. */
export function effectiveComparedModels(
	catalog: KiloModelCatalog | undefined,
	picked: readonly KiloModelRef[],
	current: KiloModelRef | undefined,
): readonly KiloModelRef[] {
	const offered = new Set(comparableModels(catalog, current).map((model) => model.id));
	return picked.filter((model) => offered.has(modelRefToId(model)));
}
