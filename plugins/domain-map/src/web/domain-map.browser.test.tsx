import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";

import { renderShell } from "@kilo-desktop/plugin-shell/testing";

import {
	chime,
	developerFlag,
	domainMap,
	listener,
	openDomainMap,
	PANEL,
	resetDomainMapVisibility,
	ticker,
} from "../test/domain-map";
import { DOMAIN_MAP_VISIBLE_STORAGE_KEY } from "./visibility";

const logEntries = () => page.getByTestId("domain-map-log-entry");
const counts = () => page.getByTestId("domain-map-counts");

/**
 * Clicks a control while the scene draws. Playwright waits for two matching
 * animation frames before clicking, and software-rendered WebGL makes each
 * frame slow, so this clicks the element itself.
 */
function pick(locator: Locator) {
	(locator.element() as HTMLElement).click();
}

/**
 * Ticks once, after the map is following the clock, and waits for the log
 * to show it. Ticking once (not on a loop) lets the scene go idle again:
 * in a software-WebGL test browser, continuous animation starves the page.
 */
async function clockTicked(clock: ReturnType<typeof ticker>) {
	await expect.element(counts()).toMatchTextContent(/subscriptions/);
	await page.getByTestId("domain-map-tab-activity").click();
	clock.tick();
	await expect
		.element(logEntries().filter({ hasText: "acme.ticker/clock · tick" }).first())
		.toBeVisible();
}

describe("the Domain Map", () => {
	beforeEach(() => {
		resetDomainMapVisibility();
	});

	afterEach(() => {
		resetDomainMapVisibility();
	});

	it("is hidden from the right sidebar by default when the developer flag is on, until enabled in Settings → Developer", async () => {
		await page.viewport(1600, 1000);
		await renderShell([developerFlag, domainMap, ticker().plugin], {
			flags: { developer: true },
		});
		await expect.element(page.getByTestId("shell-main")).toBeVisible();
		await expect.element(page.getByTestId(PANEL)).not.toBeInTheDocument();
		await expect.element(page.getByTestId("right-sidebar-rail")).not.toBeInTheDocument();

		await page.getByTestId("nav-settings").click();
		await expect.element(page.getByTestId("settings-group-developer")).toBeVisible();
		await page.getByTestId("settings-section-domain-map").click();
		await expect.element(page.getByTestId("domain-map-settings")).toBeVisible();

		const toggle = page.getByTestId("domain-map-visible-toggle");
		await expect.element(toggle).not.toBeChecked();

		await toggle.click();
		await expect.element(toggle).toBeChecked();
		await expect.element(page.getByTestId(PANEL)).toBeVisible();

		await page.getByTestId("settings-close").click();
		await expect.element(page.getByTestId("settings-modal")).not.toBeInTheDocument();

		await page.getByTestId(PANEL).click();
		await expect.element(page.getByTestId("domain-map-panel")).toBeVisible();

		await page.getByTestId("nav-settings").click();
		await expect.element(toggle).toBeVisible();
		await toggle.click();
		await expect.element(toggle).not.toBeChecked();
		await expect.element(page.getByTestId("domain-map-panel")).not.toBeInTheDocument();
		await expect.element(page.getByTestId(PANEL)).not.toBeInTheDocument();
		await expect.element(page.getByTestId("right-sidebar-rail")).not.toBeInTheDocument();
	});

	it("restores the right-sidebar icon on launch when previously enabled", async () => {
		await renderShell([developerFlag, domainMap, ticker().plugin], {
			flags: { developer: true },
			localAppearance: { [DOMAIN_MAP_VISIBLE_STORAGE_KEY]: "true" },
		});

		await expect.element(page.getByTestId(PANEL)).toBeVisible();
	});

	it("follows visibility updates made in another window via storage events", async () => {
		await renderShell([developerFlag, domainMap, ticker().plugin], {
			flags: { developer: true },
		});
		await expect.element(page.getByTestId(PANEL)).not.toBeInTheDocument();

		localStorage.setItem(DOMAIN_MAP_VISIBLE_STORAGE_KEY, "true");
		window.dispatchEvent(new StorageEvent("storage", { key: DOMAIN_MAP_VISIBLE_STORAGE_KEY }));

		await expect.element(page.getByTestId(PANEL)).toBeVisible();
	});

	it("is a panel in the shell's right sidebar, drawing the domain objects", async () => {
		await openDomainMap([ticker().plugin, listener]);

		await expect.element(page.getByTestId("right-sidebar")).toMatchTextContent("Domain Map");
		await expect.element(page.getByTestId("domain-map-canvas")).toBeVisible();
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* domain objects/);
		await expect.element(page.getByTestId("domain-map-unsupported")).not.toBeInTheDocument();
	});

	it("is absent while the developer flag is off, even if previously enabled", async () => {
		await renderShell([developerFlag, domainMap, ticker().plugin], {
			localAppearance: { [DOMAIN_MAP_VISIBLE_STORAGE_KEY]: "true" },
		});
		await expect.element(page.getByTestId("shell-main")).toBeVisible();

		await expect.element(page.getByTestId(PANEL)).not.toBeInTheDocument();
		await page.getByTestId("nav-settings").click();
		await expect.element(page.getByTestId("settings-section-domain-map")).not.toBeInTheDocument();
	});

	it("draws lines from domain objects to live subscribers", async () => {
		await openDomainMap([ticker().plugin, listener]);

		await expect.element(counts()).toMatchTextContent(/[1-9]\d* subscriptions/);
	});

	it("logs a domain object's events and state changes as they happen, with its live subscriber count", async () => {
		const clock = ticker();
		await openDomainMap([clock.plugin, listener]);

		await clockTicked(clock);
		await expect
			.element(logEntries().filter({ hasText: "acme.ticker/clock · tick" }).first())
			.toMatchTextContent(/→ [1-9]\d*.*\{"ticks":\d+\}/);
		await expect
			.element(logEntries().filter({ hasText: "acme.ticker/clock · state" }).first())
			.toBeVisible();
	});

	it("shows live subscribers of a domain object (including main-process domain objects), picked from the log", async () => {
		const clock = ticker();
		await openDomainMap([clock.plugin, chime, listener]);
		await clockTicked(clock);

		pick(logEntries().filter({ hasText: "acme.ticker/clock · tick" }).first());

		const selected = page.getByTestId("domain-map-selected");
		await expect.element(selected).toMatchTextContent("acme.ticker/clock");
		await expect.element(selected).toMatchTextContent("Ticks when told to.");
		await expect
			.element(page.getByTestId("domain-map-selected-users"))
			.toMatchTextContent("Subscribers:");
		await expect
			.element(page.getByTestId("domain-map-selected-users"))
			.toMatchTextContent("acme.chime/chime");
		await expect
			.element(page.getByTestId("domain-map-selected-users"))
			.toMatchTextContent("acme.listener (plugin)");
		// acme.listener runs only in the window, so it listens to the clock through its mirror.
		await expect.element(page.getByTestId("domain-map-selected-mirror")).toBeVisible();

		pick(page.getByTestId("domain-map-deselect"));
		await expect.element(selected).not.toBeInTheDocument();
	});

	it("filters events and state changes independently and stops logging when both are off", async () => {
		const clock = ticker();
		await openDomainMap([clock.plugin, listener]);
		await expect.element(counts()).toMatchTextContent(/subscriptions/);
		const events = page.getByTestId("domain-map-events");
		const state = page.getByTestId("domain-map-state");
		const legend = page.getByTestId("domain-map-legend");

		// Events off, State changes on: only state updates log and show in the legend.
		await events.click();
		await expect.element(events).not.toBeChecked();
		await expect.element(legend).not.toMatchTextContent(/event/);
		await expect.element(legend).toMatchTextContent(/state change/);
		clock.tick();
		await clock.seenInWindow(1);

		// Both off: nothing logs and traffic pauses.
		await state.click();
		await expect.element(state).not.toBeChecked();
		await expect.element(legend).not.toMatchTextContent(/state change/);
		clock.tick();
		await clock.seenInWindow(2);

		// Events back on, State changes still off: only named events log.
		await events.click();
		await expect.element(events).toBeChecked();
		await expect.element(legend).toMatchTextContent(/event/);
		await page.getByTestId("domain-map-tab-activity").click();
		clock.tick();

		const ticks = logEntries().filter({ hasText: "acme.ticker/clock · tick" });
		const states = logEntries().filter({ hasText: "acme.ticker/clock · state" });
		await expect.element(ticks.first()).toMatchTextContent(/\{"ticks":3\}/);
		await expect.element(ticks.filter({ hasText: '{"ticks":1}' })).not.toBeInTheDocument();
		await expect.element(ticks.filter({ hasText: '{"ticks":2}' })).not.toBeInTheDocument();
		await expect.element(states).toHaveLength(1);
	});

	it("shows extension points and contributions separately, and toggles all plugins-section features together", async () => {
		await openDomainMap([ticker().plugin, listener]);
		const legend = page.getByTestId("domain-map-legend");
		const pluginsToggle = page.getByTestId("domain-map-section-plugins-toggle");
		const points = page.getByTestId("domain-map-points");
		const contributions = page.getByTestId("domain-map-contributions");

		await expect.element(pluginsToggle).toBeChecked();
		await expect.element(points).not.toBeChecked();
		await expect.element(contributions).not.toBeChecked();
		await expect.element(counts()).not.toMatchTextContent(/extension points/);
		await expect.element(legend).not.toMatchTextContent(/extension point/);
		await expect.element(legend).not.toMatchTextContent(/contributes/);

		await contributions.click();
		await expect.element(contributions).toBeChecked();
		await expect.element(counts()).not.toMatchTextContent(/extension points/);
		await expect.element(legend).not.toMatchTextContent(/contributes/);

		await points.click();
		await expect.element(counts()).toMatchTextContent(/extension points/);
		await expect.element(legend).toMatchTextContent(/extension point/);
		await expect.element(legend).toMatchTextContent(/contributes/);

		await pluginsToggle.click();
		await expect.element(pluginsToggle).not.toBeChecked();
		await expect.element(points).toBeDisabled();
		await expect.element(contributions).toBeDisabled();
		await expect.element(counts()).not.toMatchTextContent(/extension points/);
		await expect.element(legend).not.toMatchTextContent(/extension point/);
		await expect.element(legend).not.toMatchTextContent(/contributes/);

		await pluginsToggle.click();
		await expect.element(pluginsToggle).toBeChecked();
		await expect.element(counts()).toMatchTextContent(/extension points/);
		await expect.element(legend).toMatchTextContent(/extension point/);
		await expect.element(legend).toMatchTextContent(/contributes/);

		await contributions.click();
		await expect.element(contributions).not.toBeChecked();
		await expect.element(legend).toMatchTextContent(/extension point/);
		await expect.element(legend).not.toMatchTextContent(/contributes/);

		await points.click();
		await expect.element(counts()).not.toMatchTextContent(/extension points/);
		await expect.element(legend).not.toMatchTextContent(/extension point/);
		await expect.element(legend).not.toMatchTextContent(/contributes/);
	});

	it("keeps owned domain objects visible under Plugin System while hiding runtime subscriptions and traffic when Domain Model is disabled", async () => {
		const clock = ticker();
		await openDomainMap([clock.plugin, listener]);
		const runtime = page.getByTestId("domain-map-section-runtime-toggle");
		const pluginsToggle = page.getByTestId("domain-map-section-plugins-toggle");
		const domainObjects = page.getByTestId("domain-map-domain-objects");
		const legend = page.getByTestId("domain-map-legend");

		await expect.element(runtime).toBeChecked();
		await expect.element(domainObjects).toBeChecked();
		await expect.element(domainObjects).toBeDisabled();
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* domain objects/);
		await expect.element(counts()).toMatchTextContent(/subscriptions/);
		await expect.element(legend).toMatchTextContent(/domain object/);

		// Turning Domain Model off keeps plugins and their owned domain objects visible while unlocking the Domain objects toggle.
		await runtime.click();
		await expect.element(runtime).not.toBeChecked();
		await expect.element(page.getByTestId("domain-map-active-only")).toBeDisabled();
		await expect.element(page.getByTestId("domain-map-events")).toBeDisabled();
		await expect.element(page.getByTestId("domain-map-state")).toBeDisabled();
		await expect.element(domainObjects).toBeEnabled();
		await expect.element(domainObjects).toBeChecked();
		await expect.element(page.getByTestId("domain-map-unprovided")).toBeEnabled();
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* plugins/);
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* domain objects/);
		await expect.element(counts()).not.toMatchTextContent(/subscriptions/);
		await expect.element(legend).toMatchTextContent(/domain object/);
		await expect.element(legend).not.toMatchTextContent(/event/);
		await expect.element(legend).not.toMatchTextContent(/state change/);

		// Turning Domain objects off under Plugin System isolates plugins without domain objects.
		await domainObjects.click();
		await expect.element(domainObjects).not.toBeChecked();
		await expect.element(page.getByTestId("domain-map-unprovided")).toBeDisabled();
		await expect.element(counts()).toMatchTextContent(/^[1-9]\d* plugins$/);
		await expect.element(legend).not.toMatchTextContent(/domain object/);
		await domainObjects.click();
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* domain objects/);

		await page.getByTestId("domain-map-points").click();
		await page.getByTestId("domain-map-contributions").click();
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* plugins/);
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* domain objects/);
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* extension points/);
		await expect.element(counts()).toMatchTextContent(/contributions/);
		await expect.element(legend).toMatchTextContent(/extension point/);
		await expect.element(legend).toMatchTextContent(/contributes/);

		// Disabling Plugin System as well leaves nothing shown.
		await pluginsToggle.click();
		await expect.element(counts()).toHaveTextContent("Nothing shown");
		await expect.element(legend).not.toMatchTextContent(/domain object/);
		await pluginsToggle.click();

		// Ticking while Domain Model is disabled does not log runtime activity.
		clock.tick();
		await clock.seenInWindow(1);

		await runtime.click();
		await expect.element(runtime).toBeChecked();
		await expect.element(page.getByTestId("domain-map-active-only")).toBeEnabled();
		await expect.element(counts()).toMatchTextContent(/[1-9]\d* domain objects/);
		await expect.element(counts()).toMatchTextContent(/subscriptions/);
		await expect.element(legend).toMatchTextContent(/domain object/);

		await page.getByTestId("domain-map-tab-activity").click();
		clock.tick();
		const ticks = logEntries().filter({ hasText: "acme.ticker/clock · tick" });
		await expect.element(ticks.first()).toMatchTextContent(/\{"ticks":2\}/);
		await expect.element(ticks.filter({ hasText: '{"ticks":1}' })).not.toBeInTheDocument();
	});

	it("shows resting subscription lines for enabled signal types when Active only is turned off", async () => {
		await openDomainMap([ticker().plugin, listener]);
		const legend = page.getByTestId("domain-map-legend");
		const activeOnly = page.getByTestId("domain-map-active-only");
		const events = page.getByTestId("domain-map-events");
		const state = page.getByTestId("domain-map-state");
		await expect.element(activeOnly).toBeChecked();
		await expect.element(legend).not.toMatchTextContent(/event subscription/);
		await expect.element(legend).not.toMatchTextContent(/state subscription/);
		await expect.element(legend).not.toMatchTextContent(/domain → plugin/);

		await activeOnly.click();
		await expect.element(activeOnly).not.toBeChecked();
		await expect.element(legend).toMatchTextContent(/event subscription/);
		await expect.element(legend).toMatchTextContent(/state subscription/);
		await expect.element(legend).toMatchTextContent(/domain → plugin/);

		await state.click();
		await expect.element(legend).toMatchTextContent(/event subscription/);
		await expect.element(legend).not.toMatchTextContent(/state subscription/);

		await events.click();
		await expect.element(activeOnly).toBeDisabled();
		await expect.element(legend).not.toMatchTextContent(/event subscription/);
		await expect.element(legend).not.toMatchTextContent(/state subscription/);
		await expect.element(legend).not.toMatchTextContent(/domain → plugin/);

		await state.click();
		await expect.element(activeOnly).toBeEnabled();
		await expect.element(legend).toMatchTextContent(/state subscription/);
		await expect.element(legend).not.toMatchTextContent(/event subscription/);
	});

	it("shows proxy lines on request", async () => {
		await openDomainMap([ticker().plugin, listener]);
		const legend = page.getByTestId("domain-map-legend");
		await expect.element(page.getByTestId("domain-map-copies")).not.toBeChecked();
		await expect.element(legend).not.toMatchTextContent(/proxy/);

		await page.getByTestId("domain-map-copies").click();

		await expect.element(page.getByTestId("domain-map-copies")).toBeChecked();
		await expect.element(legend).toMatchTextContent(/proxy/);
	});

	it("shows the inspector beside the map with Display first and Activity Log second, and hides it on request", async () => {
		await openDomainMap([ticker().plugin, listener]);
		const side = page.getByTestId("domain-map-side");
		const tabs = side.getByRole("tab");
		await expect.element(tabs.nth(0)).toHaveTextContent("Display");
		await expect.element(tabs.nth(1)).toHaveTextContent("Activity Log");
		await expect.element(page.getByTestId("domain-map-section-runtime")).toBeVisible();
		await expect.element(page.getByTestId("domain-map-section-plugins")).toBeVisible();

		await page.getByTestId("domain-map-tab-activity").click();
		await expect.element(side).toContainElement(page.getByTestId("domain-map-log").element());

		await page.getByTestId("domain-map-log-toggle").click();
		await expect.element(side).not.toBeInTheDocument();

		await page.getByTestId("domain-map-log-toggle").click();
		await expect.element(side).toBeVisible();
	});

	it("widens and narrows the inspector from its splitter", async () => {
		await openDomainMap([ticker().plugin, listener]);
		const side = page.getByTestId("domain-map-side");
		const width = () => (side.element() as HTMLElement).getBoundingClientRect().width;
		await expect.element(side).toBeVisible();
		const before = width();

		(page.getByTestId("domain-map-log-resize").element() as HTMLElement).focus();
		await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
		await expect.poll(width).toBe(before + 40);

		await userEvent.keyboard("{ArrowRight}");
		await expect.poll(width).toBe(before + 28);
	});

	it("changes how the map is drawn from its switches, and resets the view", async () => {
		const clock = ticker();
		await openDomainMap([clock.plugin, listener]);

		// Rotating redraws every frame, which starves a software-WebGL test browser: on and straight off.
		const rotate = page.getByTestId("domain-map-rotate");
		await rotate.click();
		await expect.element(rotate).toBeChecked();
		pick(rotate);
		await expect.element(rotate).not.toBeChecked();

		for (const id of ["unprovided", "state"]) {
			const toggle = page.getByTestId(`domain-map-${id}`);
			const before = (toggle.element() as HTMLElement).getAttribute("aria-checked");
			await toggle.click();
			await expect.element(toggle).not.toHaveAttribute("aria-checked", before ?? "");
		}
		const reset = page.getByTestId("domain-map-reset");
		await expect.element(reset).toBeEnabled();
		clock.tick();
		pick(reset);

		await expect.element(page.getByTestId("domain-map-canvas")).toBeVisible();
		await expect.element(counts()).toMatchTextContent(/domain objects/);
	});
});
