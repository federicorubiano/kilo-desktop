import { describe, expect, it } from "vitest";

import { DEFAULT_MAP_PREFERENCES, effectiveMapPreferences, MapPreferences } from "./preferences";

describe("MapPreferences", () => {
	it("starts with only runtime, events, state changes, assembly, and plugins enabled", () => {
		expect(new MapPreferences().current).toEqual(DEFAULT_MAP_PREFERENCES);
		expect(DEFAULT_MAP_PREFERENCES).toEqual({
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
		});
	});

	it("changes one preference at a time, telling listeners", () => {
		const preferences = new MapPreferences();
		const seen: boolean[] = [];
		const stop = preferences.subscribe(() => void seen.push(preferences.current.showEvents));

		preferences.set({ showEvents: false });
		preferences.set({ rotate: true });
		stop();
		preferences.set({ showEvents: true });

		expect(seen).toEqual([false, false]);
		expect(preferences.current).toMatchObject({ showEvents: true, rotate: true });
	});

	it("keeps the same snapshot when nothing changed, so React doesn't re-render", () => {
		const preferences = new MapPreferences();
		const before = preferences.current;
		let changes = 0;
		preferences.subscribe(() => void (changes += 1));

		preferences.set({ showEvents: true });

		expect(preferences.current).toBe(before);
		expect(changes).toBe(0);
	});

	it("resets", () => {
		const preferences = new MapPreferences();
		preferences.set({ rotate: true, showState: false, showRuntime: false, showAssembly: false });

		preferences.reset();

		expect(preferences.current).toEqual(DEFAULT_MAP_PREFERENCES);
	});
});

describe("effectiveMapPreferences", () => {
	it("starts with runtime (events + state) and plugin platforms active, and other assembly features off", () => {
		expect(effectiveMapPreferences(DEFAULT_MAP_PREFERENCES)).toEqual({
			showDomains: true,
			showSubscriptions: true,
			showEvents: true,
			showState: true,
			includeUnprovided: false,
			rotate: false,
			showPlugins: true,
			showPoints: false,
			showFeeds: false,
			showEventUses: false,
			showStateUses: false,
			showCopies: false,
		});
	});

	it("derives resting event and state subscription lines when activeOnly is off, combined with showEvents and showState", () => {
		expect(
			effectiveMapPreferences({
				...DEFAULT_MAP_PREFERENCES,
				activeOnly: false,
				showEvents: true,
				showState: false,
			}),
		).toMatchObject({
			showEventUses: true,
			showStateUses: false,
		});

		expect(
			effectiveMapPreferences({
				...DEFAULT_MAP_PREFERENCES,
				activeOnly: false,
				showEvents: false,
				showState: true,
			}),
		).toMatchObject({
			showEventUses: false,
			showStateUses: true,
		});

		expect(
			effectiveMapPreferences({
				...DEFAULT_MAP_PREFERENCES,
				activeOnly: false,
				showEvents: false,
				showState: false,
			}),
		).toMatchObject({
			showEventUses: false,
			showStateUses: false,
		});
	});

	it("keeps owned domain objects (and unprovided when enabled) while disabling runtime subscriptions and traffic when runtime is off", () => {
		const effective = effectiveMapPreferences({
			...DEFAULT_MAP_PREFERENCES,
			showRuntime: false,
			showAssembly: true,
			showPoints: true,
			showFeeds: true,
			activeOnly: false,
			showCopies: true,
			showEvents: true,
			showState: true,
			includeUnprovided: true,
		});

		expect(effective).toEqual({
			showDomains: true,
			showSubscriptions: false,
			showEvents: false,
			showState: false,
			includeUnprovided: true,
			rotate: false,
			showPlugins: true,
			showPoints: true,
			showFeeds: true,
			showEventUses: false,
			showStateUses: false,
			showCopies: false,
		});
	});

	it("lets Plugin System hide domain objects (and unprovided) when runtime is off", () => {
		const effective = effectiveMapPreferences({
			...DEFAULT_MAP_PREFERENCES,
			showRuntime: false,
			showAssembly: true,
			showDomainObjects: false,
			includeUnprovided: true,
		});

		expect(effective).toMatchObject({
			showDomains: false,
			showSubscriptions: false,
			includeUnprovided: false,
			showPlugins: true,
		});
	});

	it("hides domain objects completely when both runtime and assembly are off", () => {
		const effective = effectiveMapPreferences({
			...DEFAULT_MAP_PREFERENCES,
			showRuntime: false,
			showAssembly: false,
		});

		expect(effective).toMatchObject({
			showDomains: false,
			showSubscriptions: false,
			showPlugins: false,
			showPoints: false,
		});
	});

	it("disables plugins, extension points, contributions, and unprovided domain objects when assembly is off", () => {
		const effective = effectiveMapPreferences({
			...DEFAULT_MAP_PREFERENCES,
			showRuntime: true,
			showAssembly: false,
			showPoints: true,
			showFeeds: true,
			includeUnprovided: true,
			activeOnly: false,
		});

		expect(effective).toMatchObject({
			showDomains: true,
			showSubscriptions: true,
			showEventUses: true,
			showStateUses: true,
			showPlugins: false,
			showPoints: false,
			showFeeds: false,
			includeUnprovided: false,
		});
	});
});
