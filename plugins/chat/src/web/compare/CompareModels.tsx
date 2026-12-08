import { GitCompareArrowsIcon } from "lucide-react";
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";

import { Checkbox } from "@kilo-desktop/ui/components/checkbox";
import { Input } from "@kilo-desktop/ui/components/input";
import {
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
} from "@kilo-desktop/ui/components/popover";

import type {
	ComposerActionImplementation,
	ComposerActionStateProps,
	ComposerActionTrigger,
} from "../../contracts";
import { useChatModelSelection } from "../selection/ChatModelSelectionContext";
import { modelRefToId, type KiloCatalogModel, type KiloModelRef } from "../selection/model-catalog";
import { filterModelsBySearchQuery } from "../selection/model-search";
import {
	comparableModels,
	effectiveComparedModels,
	MAX_COMPARED_MODELS,
	toggleComparedModel,
} from "./compared-models";

/** Rows drawn at once; the search narrows a longer catalog. */
const MAX_ROWS = 60;

interface CompareModels {
	/** Whether a first send can start a group: each session needs its own new worktree. */
	readonly available: boolean;
	/** The models the first send goes to beside the composer's own. */
	readonly compared: readonly KiloModelRef[];
	/** The models that can be picked. */
	readonly offered: readonly KiloCatalogModel[];
	toggle(model: KiloModelRef): void;
}

const CompareModelsContext = createContext<CompareModels | null>(null);

/**
 * The models a draft's first send is compared across, on the New Session
 * page: picked in the `compare-models` composer action and reported to the
 * starter, which starts one work session per model. A picked model the
 * composer switches to, or that stops being selectable, is left out.
 */
export function CompareModelsScope({
	available,
	onModels,
	children,
}: {
	readonly available: boolean;
	readonly onModels: (models: readonly KiloModelRef[]) => void;
	readonly children: ReactNode;
}) {
	const { catalog, model } = useChatModelSelection();
	const [picked, setPicked] = useState<readonly KiloModelRef[]>([]);
	const compared = available ? effectiveComparedModels(catalog, picked, model) : [];
	// The starter stores the models in a ref read at send time, so reporting them re-renders nothing.
	// react-doctor-disable-next-line react-doctor/no-prop-callback-in-effect
	useLayoutEffect(() => onModels(compared), [onModels, compared]);
	const value: CompareModels = {
		available,
		compared,
		offered: comparableModels(catalog, model),
		toggle: (next) => setPicked((current) => toggleComparedModel(current, next)),
	};
	return <CompareModelsContext.Provider value={value}>{children}</CompareModelsContext.Provider>;
}

function CompareTrigger({ children }: ComposerActionStateProps<ComposerActionTrigger>) {
	const compare = useContext(CompareModelsContext);
	if (!compare) return children({ hidden: true });
	const count = compare.compared.length;
	return children({
		icon: GitCompareArrowsIcon,
		label: count > 0 ? `Compare ${count + 1} models` : "Compare models",
		tooltip: compare.available
			? "Send this prompt to other models too, each in its own worktree"
			: "Choose New worktree above to compare models",
		disabled: !compare.available,
	});
}

function CompareContent() {
	const compare = useContext(CompareModelsContext);
	const [query, setQuery] = useState("");
	if (!compare) return null;
	const picked = new Set(compare.compared.map(modelRefToId));
	const full = picked.size >= MAX_COMPARED_MODELS;
	const matching = filterModelsBySearchQuery(compare.offered, query);
	const rows = [
		...matching.filter((model) => picked.has(model.id)),
		...matching.filter((model) => !picked.has(model.id)),
	].slice(0, MAX_ROWS);
	return (
		<PopoverContent align="start" side="top" className="w-80" data-qa-id="kilo-compare-models">
			<PopoverHeader>
				<PopoverTitle>Compare models</PopoverTitle>
				<PopoverDescription>
					Your first message also goes to up to {MAX_COMPARED_MODELS} other models, each in its own
					session and worktree.
				</PopoverDescription>
			</PopoverHeader>
			<Input
				type="search"
				value={query}
				placeholder="Search models"
				aria-label="Search models"
				onChange={(event) => setQuery(event.target.value)}
			/>
			<ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto" aria-label="Models to compare">
				{rows.map((model) => {
					const checked = picked.has(model.id);
					return (
						<li key={model.id}>
							<label className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 has-disabled:cursor-not-allowed has-disabled:opacity-60">
								<Checkbox
									checked={checked}
									disabled={!checked && full}
									data-qa-id={`kilo-compare-model-${model.id}`}
									onCheckedChange={() =>
										compare.toggle({ providerID: model.providerID, modelID: model.modelID })
									}
								/>
								<span className="min-w-0 flex-1 truncate">{model.name}</span>
								{model.providerName ? (
									<span className="text-muted-foreground shrink-0 text-xs">
										{model.providerName}
									</span>
								) : null}
							</label>
						</li>
					);
				})}
				{rows.length === 0 ? (
					<li className="text-muted-foreground px-1.5 py-1">No models match.</li>
				) : null}
			</ul>
		</PopoverContent>
	);
}

/** The `compare-models` composer action: picks the models a new session's first message is compared across. */
export const compareModelsAction: ComposerActionImplementation = {
	kind: "popover",
	Trigger: CompareTrigger,
	Content: CompareContent,
};
