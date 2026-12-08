import { useSyncExternalStore } from "react";

export interface MapPreferencesState {
	/** Master switch for runtime elements: domain objects, mirrors, subscriptions, and live traffic. */
	readonly showRuntime: boolean;
	/** Master switch for assembly elements: plugin platforms, extension points, contribution lines, and unprovided domain objects. */
	readonly showAssembly: boolean;
	readonly showEvents: boolean;
	readonly showState: boolean;
	readonly includeUnprovided: boolean;
	readonly rotate: boolean;
	/** Owned domain objects under Plugin System when Domain Model is off. */
	readonly showDomainObjects: boolean;
	/** Extension points on the plugins that offer them. */
	readonly showPoints: boolean;
	/** Lines from plugins to the extension points they contribute to (when extension points are shown). */
	readonly showFeeds: boolean;
	/** Hide resting subscription lines until traffic flows (or an object is selected). */
	readonly activeOnly: boolean;
	/** The dashed vertical lines copying main domain objects down to their window mirrors. */
	readonly showCopies: boolean;
	/** The inspector sidebar (activity log and display controls) beside the map. */
	readonly showLog: boolean;
	/** Which tab is shown in the inspector sidebar. */
	readonly sideTab: "display" | "activity";
	/** The inspector sidebar's width in pixels, dragged from its splitter. */
	readonly logWidth: number;
}

export interface EffectiveMapPreferences {
	readonly showDomains: boolean;
	readonly showSubscriptions: boolean;
	readonly showEvents: boolean;
	readonly showState: boolean;
	readonly includeUnprovided: boolean;
	readonly rotate: boolean;
	readonly showPlugins: boolean;
	readonly showPoints: boolean;
	readonly showFeeds: boolean;
	readonly showEventUses: boolean;
	readonly showStateUses: boolean;
	readonly showCopies: boolean;
}

export const DEFAULT_MAP_PREFERENCES: MapPreferencesState = {
	showRuntime: true,
	showAssembly: true,
	showEvents: true,
	showState: true,
	activeOnly: true,
	includeUnprovided: false,
	rotate: false,
	showDomainObjects: true,
	showPoints: false,
	showFeeds: false,
	showCopies: false,
	showLog: true,
	sideTab: "display",
	logWidth: 320,
};

/**
 * Resolves the section-level Runtime and Assembly toggles into what the map
 * and scene actually draw, so turning a section off suppresses everything in
 * it without forgetting the individual switches underneath.
 */
export function effectiveMapPreferences(preferences: MapPreferencesState): EffectiveMapPreferences {
	const runtime = preferences.showRuntime;
	const assembly = preferences.showAssembly;
	const showEvents = runtime && preferences.showEvents;
	const showState = runtime && preferences.showState;
	const showRestingLines = runtime && !preferences.activeOnly;
	const showDomains = runtime || (assembly && preferences.showDomainObjects);
	return {
		showDomains,
		showSubscriptions: runtime,
		showEvents,
		showState,
		includeUnprovided: showDomains && assembly && preferences.includeUnprovided,
		rotate: preferences.rotate,
		showPlugins: assembly,
		showPoints: assembly && preferences.showPoints,
		showFeeds: assembly && preferences.showFeeds,
		showEventUses: showRestingLines && showEvents,
		showStateUses: showRestingLines && showState,
		showCopies: runtime && preferences.showCopies,
	};
}

/** How this window shows the Domain Map; kept while its panel is closed. */
export class MapPreferences {
	#state = DEFAULT_MAP_PREFERENCES;
	readonly #listeners = new Set<() => void>();

	get current(): MapPreferencesState {
		return this.#state;
	}

	set(change: Partial<MapPreferencesState>): void {
		const next = { ...this.#state, ...change };
		const keys = Object.keys(next) as (keyof MapPreferencesState)[];
		if (keys.every((key) => next[key] === this.#state[key])) return;
		this.#state = next;
		for (const listener of [...this.#listeners]) listener();
	}

	reset(): void {
		this.set(DEFAULT_MAP_PREFERENCES);
	}

	subscribe(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}
}

/** This window's Domain Map preferences; each window has its own. */
export const mapPreferences = new MapPreferences();

export function useMapPreferences(): MapPreferencesState {
	return useSyncExternalStore(
		(onChange) => mapPreferences.subscribe(onChange),
		() => mapPreferences.current,
		() => mapPreferences.current,
	);
}
