import { describe, expect, it } from "vitest";

import { linkOpacity, MAP_COLORS, subscriptionColor } from "./DomainMapScene";

const base = {
	involved: true,
	selected: false,
	showEventUses: true,
	showStateUses: true,
	showCopies: true,
	showFeeds: true,
	litStrength: 0,
} as const;

describe("subscriptionColor", () => {
	it("matches signal colours for state and event arcs and keeps plugin-level listeners red", () => {
		expect(subscriptionColor({ targetKind: "domain-object", signal: "state" })).toBe(
			MAP_COLORS.state,
		);
		expect(subscriptionColor({ targetKind: "contribution", signal: "event" })).toBe(
			MAP_COLORS.event,
		);
		expect(subscriptionColor({ targetKind: "plugin", signal: "state" })).toBe(MAP_COLORS.pluginUse);
		expect(subscriptionColor({ targetKind: "plugin", signal: "event" })).toBe(MAP_COLORS.pluginUse);
	});
});

describe("linkOpacity", () => {
	it("hides contribution lines unless showFeeds is on", () => {
		expect(linkOpacity({ ...base, kind: "feed", showFeeds: false })).toBe(0);
		expect(linkOpacity({ ...base, kind: "feed", showFeeds: true })).toBeGreaterThan(0);
	});

	it("temporarily shows a hidden mirror line while traffic travels it", () => {
		expect(linkOpacity({ ...base, kind: "mirror", showCopies: false, litStrength: 0 })).toBe(0);
		expect(linkOpacity({ ...base, kind: "mirror", showCopies: false, litStrength: 1 })).toBeCloseTo(
			0.9,
		);
		expect(
			linkOpacity({ ...base, kind: "mirror", showCopies: false, litStrength: 0.5 }),
		).toBeCloseTo(0.45);
	});

	it("shows event and state subscription lines independently, lighting hidden ones during traffic", () => {
		expect(
			linkOpacity({
				...base,
				kind: "use",
				signal: "event",
				showEventUses: true,
				showStateUses: false,
			}),
		).toBeGreaterThan(0);
		expect(
			linkOpacity({
				...base,
				kind: "use",
				signal: "state",
				showEventUses: true,
				showStateUses: false,
			}),
		).toBe(0);
		expect(
			linkOpacity({
				...base,
				kind: "use",
				signal: "state",
				showEventUses: false,
				showStateUses: true,
			}),
		).toBeGreaterThan(0);
		expect(
			linkOpacity({
				...base,
				kind: "use",
				signal: "event",
				showEventUses: false,
				showStateUses: true,
			}),
		).toBe(0);
		expect(
			linkOpacity({
				...base,
				kind: "use",
				signal: "state",
				showEventUses: false,
				showStateUses: false,
				litStrength: 0,
			}),
		).toBe(0);
		expect(
			linkOpacity({
				...base,
				kind: "use",
				signal: "state",
				showEventUses: false,
				showStateUses: false,
				litStrength: 1,
			}),
		).toBeCloseTo(0.9);
	});

	it("lights up dimmed and resting lines while traffic travels them", () => {
		const dimmed = linkOpacity({
			...base,
			kind: "use",
			signal: "event",
			selected: true,
			involved: false,
			litStrength: 0,
		});
		expect(dimmed).toBeGreaterThan(0);
		expect(dimmed).toBeLessThan(0.2);

		expect(
			linkOpacity({
				...base,
				kind: "use",
				signal: "event",
				selected: true,
				involved: false,
				litStrength: 1,
			}),
		).toBeCloseTo(0.9);

		expect(linkOpacity({ ...base, kind: "mirror", litStrength: 1 })).toBeCloseTo(0.9);
		expect(linkOpacity({ ...base, kind: "mirror", litStrength: 0 })).toBeLessThan(0.9);
	});
});
