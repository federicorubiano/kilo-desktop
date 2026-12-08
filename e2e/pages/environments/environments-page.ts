import path from "node:path";

import {
	click,
	expectElementToBeDisabled,
	expectElementToBeEnabled,
	expectElementToBeHidden,
	expectElementToBeVisible,
	expectElementToContainText,
	expectElementToHaveText,
	expectElementToHaveValue,
	expectElementValueToBeEmpty,
	expectElementValueNotToBeEmpty,
	fill,
	getLocatorByRole,
	getLocatorByTestId,
	getLocatorByText,
	getText,
	isElementVisible,
	pressPageKeyboard,
} from "@anaconda/playwright-utils";
import type { Locator } from "@playwright/test";

import { type CondaSandbox, environmentsData } from "../../testdata/environments.js";

/**
 * The Conda Environments settings page body (kilo.environments) in the packaged app. Opening the
 * section and its heading belong to `SettingsPage`; the panel's own controls are covered by the
 * plugin's browser tests, so this checks only what needs the real conda bridge: the list settles
 * and shows the sandbox's seeded environment.
 */
type SortFieldLabel =
	| (typeof environmentsData.sortLabels)["name"]
	| (typeof environmentsData.sortLabels)["location"];
type SortDirectionLabel =
	| (typeof environmentsData.sortLabels)["ascending"]
	| (typeof environmentsData.sortLabels)["descending"];

export class EnvironmentsPage {
	private readonly sectionDescription = () => getLocatorByTestId("settings-section-description");
	private readonly provider = () => getLocatorByTestId("environments-provider-conda");
	private readonly unavailableMessage = () =>
		getLocatorByTestId("environments-unavailable-message");
	private readonly pageRoot = () => getLocatorByTestId("environments-page");
	private readonly list = () => getLocatorByTestId("environments-conda-list");
	private readonly emptyList = () => getLocatorByTestId("environments-conda-empty");
	private readonly loadError = () => getLocatorByTestId("environments-conda-error");
	private readonly rows = () => this.list().getByTestId("environments-conda-row");
	// Rows are found by prefix: a host environment may share the seeded name, never its sandbox path.
	private readonly rowAt = (prefix: string) =>
		this.rows().filter({
			has: getLocatorByTestId("environments-conda-prefix").and(
				getLocatorByText(prefix, { exact: true }),
			),
		});
	private readonly rowName = (prefix: string) =>
		this.rowAt(prefix).getByTestId("environments-conda-name");
	private readonly rowByName = (name: string) =>
		this.rows().filter({
			has: getLocatorByTestId("environments-conda-name").and(
				getLocatorByText(name, { exact: true }),
			),
		});
	private readonly controls = () => getLocatorByTestId("environments-controls");
	private readonly newEnvironmentMenu = () => getLocatorByTestId("environments-new-menu");
	private readonly createMenuItem = () => getLocatorByTestId("environments-create-item");
	private readonly createDialog = () => getLocatorByTestId("environments-create-dialog");
	private readonly createNameInput = () => getLocatorByTestId("environments-create-name");
	private readonly createLocationInput = () => getLocatorByTestId("environments-create-location");
	private readonly createSubmit = () => getLocatorByTestId("environments-create-submit");
	private readonly createSuccess = () => getLocatorByTestId("environments-create-success");
	private readonly createPrefixError = () => getLocatorByTestId("environments-create-prefix-error");
	private readonly createCancelButton = () =>
		this.createDialog().getByRole("button", { name: "Cancel" });
	private readonly sandboxLocationOption = () =>
		getLocatorByRole("option").filter({ hasText: this.sandbox.envsDir });
	private readonly searchInput = () => getLocatorByTestId("environments-search-input");
	private readonly clearSearchButton = () =>
		getLocatorByRole("button", { name: environmentsData.search.clearLabel });
	private readonly filteredEmptyState = () =>
		getLocatorByTestId("environments-conda-empty-filtered");
	private readonly sortMenu = () => getLocatorByTestId("environments-sort-menu");
	private readonly sortByMenuItem = () =>
		getLocatorByRole("menuitem").filter({ hasText: environmentsData.sortLabels.sortBy });
	private readonly orderMenuItem = () =>
		getLocatorByRole("menuitem").filter({ hasText: environmentsData.sortLabels.order });
	private readonly sortOption = (label: string) =>
		getLocatorByRole("menuitemradio", { name: label });
	private readonly environmentNames = () => getLocatorByTestId("environments-conda-name");
	private readonly rowsWithout = (fragment: string) =>
		this.rows().filter({ hasNotText: new RegExp(fragment, "i") });
	private readonly matchingEnvironmentNames = (pattern: RegExp) =>
		this.environmentNames().filter({ hasText: pattern });

	constructor(private readonly sandbox: CondaSandbox) {}

	/**
	 * Waits past sign-in and the bridge's warm-up within one `settledTimeoutMs` budget, and fails
	 * with the page's own text if the bridge is unavailable or the list failed to load.
	 */
	async waitForEnvironmentsLoaded(): Promise<void> {
		const deadline = Date.now() + environmentsData.settledTimeoutMs;
		const remaining = () => Math.max(deadline - Date.now(), 1);
		await expectElementToBeVisible(this.provider().or(this.unavailableMessage()), {
			message:
				"Conda Environments should open once Kilo sign-in and the conda bridge status resolve",
			timeout: remaining(),
		});
		await this.throwIfShown(this.unavailableMessage(), "Conda Environments is unavailable");
		await expectElementToBeVisible(this.list().or(this.emptyList()).or(this.loadError()), {
			message: "The environment list should finish loading once the conda bridge is ready",
			timeout: remaining(),
		});
		await this.throwIfShown(this.loadError(), "Conda Environments failed to load");
	}

	/** The page states that the bridge payload is missing instead of rendering blank. */
	async verifyUnavailable(): Promise<void> {
		await expectElementToBeVisible(this.pageRoot(), {
			message: "The Conda Environments page should render",
			timeout: environmentsData.settledTimeoutMs,
		});
		await expectElementToContainText(
			this.unavailableMessage(),
			"Conda Environments is unavailable. The conda bridge payload was not found. Check the application logs for details.",
			{
				message: "The page should state why Conda Environments is unavailable",
				timeout: environmentsData.settledTimeoutMs,
			},
		);
	}

	async verifySectionDescription(): Promise<void> {
		await expectElementToHaveText(this.sectionDescription(), environmentsData.description, {
			message: "The page should show the description kilo.environments contributes",
		});
	}

	async verifyEnvironmentListed(name: string): Promise<void> {
		const prefix = path.join(this.sandbox.envsDir, name);
		await expectElementToBeVisible(
			this.rowAt(prefix),
			`The sandbox environment at "${prefix}" should be listed`,
		);
		await expectElementToHaveText(this.rowName(prefix), name, {
			message: `The environment at "${prefix}" should be named "${name}"`,
		});
	}

	/** The named environment is visible in the current, possibly filtered, list. */
	async verifyEnvironmentVisibleByName(name: string): Promise<void> {
		await expectElementToBeVisible(
			this.rowByName(name),
			`The environment "${name}" should be listed`,
		);
	}

	/** The named environment is absent from the current, possibly filtered, list. */
	async verifyEnvironmentHiddenByName(name: string): Promise<void> {
		await expectElementToBeHidden(
			this.rowByName(name),
			`The environment "${name}" should be filtered out`,
		);
	}

	/** Every listed row matches `fragment` in its name or prefix, as the filter does. */
	async verifyAllEnvironmentRowsContain(fragment: string): Promise<void> {
		await expectElementToBeHidden(
			this.rowsWithout(fragment),
			`Every listed environment should contain "${fragment}" in its name or prefix`,
		);
	}

	/** Filters the list by environment name or prefix. */
	async searchEnvironments(query: string): Promise<void> {
		await fill(this.searchInput(), query);
	}

	/** The visible environment names after filtering, in render order. */
	async verifySearchResults(names: readonly string[]): Promise<void> {
		await expectElementToHaveText(this.environmentNames(), [...names], {
			message: `Search should list ${names.join(", ")}`,
		});
	}

	/** The filtered-empty state, including the copy that explains why the list is empty. */
	async verifySearchEmptyState(): Promise<void> {
		await expectElementToBeVisible(
			this.filteredEmptyState(),
			"Search should show the filtered empty state",
		);
		await expectElementToContainText(
			this.filteredEmptyState(),
			environmentsData.search.emptyTitle,
			{ message: "The empty state should say no environments match" },
		);
		await expectElementToContainText(
			this.filteredEmptyState(),
			environmentsData.search.emptyDescription,
			{ message: "The empty state should suggest a different name or location" },
		);
	}

	/** Clears the search through the empty state's button and verifies the field resets. */
	async clearSearchWithEmptyStateButton(): Promise<void> {
		await click(this.clearSearchButton());
		await expectElementValueToBeEmpty(this.searchInput(), {
			message: "Clear search should empty the search field",
		});
	}

	/** Clears the search through the field's native clear icon. */
	async clearSearchWithCrossIcon(): Promise<void> {
		const box = await this.searchInput().boundingBox();
		// The clear icon is browser chrome with no DOM node to locate, so click its
		// position at the field's trailing edge.
		await click(this.searchInput(), {
			position: { x: (box?.width ?? 160) - 16, y: (box?.height ?? 28) / 2 },
		});
		await expectElementValueToBeEmpty(this.searchInput(), {
			message: "The search field's clear icon should empty the search",
		});
	}

	/** The names matching `namePattern`, in the order the panel renders their rows. */
	async verifyEnvironmentOrder(names: readonly string[], namePattern: RegExp): Promise<void> {
		await expectElementToHaveText(this.matchingEnvironmentNames(namePattern), [...names], {
			message: `The environments matching ${namePattern} should be ordered as ${names.join(", ")}`,
		});
	}

	/** Chooses the list's sort field from its toolbar menu. */
	async sortEnvironmentsBy(field: SortFieldLabel): Promise<void> {
		await click(this.sortMenu());
		await click(this.sortByMenuItem());
		await click(this.sortOption(field));
		await this.closeSortMenu();
	}

	/** Chooses the list's sort direction from its toolbar menu. */
	async setEnvironmentSortOrder(direction: SortDirectionLabel): Promise<void> {
		await click(this.sortMenu());
		await click(this.orderMenuItem());
		await click(this.sortOption(direction));
		await this.closeSortMenu();
	}

	/** Closes the toolbar menu if a test left it open, so Settings can be dismissed. */
	async dismissSortMenuIfOpen(): Promise<void> {
		if (!(await isElementVisible(this.sortByMenuItem(), { timeout: 0 }))) return;
		await this.closeSortMenu();
	}

	private async closeSortMenu(): Promise<void> {
		// The first Escape closes the open submenu, the second the menu itself.
		await pressPageKeyboard("Escape");
		await pressPageKeyboard("Escape");
		await expectElementToBeHidden(this.sortByMenuItem(), "The sort menu should close");
	}

	/**
	 * Opens the panel's "New environment" menu and its Create new item. Waits for the location to
	 * arrive from the real bridge's `conda.info`, the one field the popup cannot render without.
	 */
	async openCreateDialog(): Promise<void> {
		await click(this.newEnvironmentMenu());
		await click(this.createMenuItem());
		await expectElementToBeVisible(
			this.createDialog(),
			"Create new should open the Create environment popup",
		);
		await expectElementValueNotToBeEmpty(this.createLocationInput(), {
			message: "The popup should fill its location from conda",
		});
	}

	/** The location dropdown offers the worker's sandbox directory, from the real `conda.info`. */
	async verifySandboxLocationIsOffered(): Promise<void> {
		await click(this.createLocationInput());
		const option = this.sandboxLocationOption();
		await expectElementToBeVisible(
			option,
			`The location list should offer "${this.sandbox.envsDir}"`,
		);
		// Leave the popup's own state as it found it: an open list would swallow the
		// next click on Cancel.
		await pressPageKeyboard("Escape");
		await expectElementToBeHidden(option, "Escape should close the location list");
	}

	/** Points the popup at the worker's sandbox so prefix checks never touch the host's conda. */
	async selectSandboxLocation(): Promise<void> {
		await click(this.createLocationInput());
		const option = this.sandboxLocationOption();
		await click(option);
		await expectElementToHaveValue(this.createLocationInput(), this.sandbox.envsDir, {
			message: "Picking the sandbox directory should set the location",
		});
	}

	/** The seeded environment already occupies the prefix the typed name would create. */
	async verifySeededNameIsRejected(): Promise<void> {
		const prefix = path.join(this.sandbox.envsDir, environmentsData.seededEnvName);
		await this.selectSandboxLocation();
		await fill(this.createNameInput(), environmentsData.seededEnvName);
		await expectElementToContainText(
			this.createPrefixError(),
			`An environment already exists at ${prefix}.`,
			{ message: "The popup should report the seeded environment at the target prefix" },
		);
		await expectElementToBeDisabled(this.createSubmit(), {
			message: "Create should stay disabled when the prefix holds an environment",
		});
	}

	/** conda keeps `base` for its own root environment; the real prefix check knows that. */
	async verifyReservedNameIsRejected(): Promise<void> {
		const name = environmentsData.reservedEnvName;
		await this.selectSandboxLocation();
		await fill(this.createNameInput(), name);
		await expectElementToContainText(this.createPrefixError(), `"${name}" is reserved by conda.`, {
			message: `The popup should refuse conda's reserved name "${name}"`,
		});
		await expectElementToBeDisabled(this.createSubmit(), {
			message: "Create should stay disabled for a reserved name",
		});
	}

	/** A free name in the sandbox passes the real prefix check, the only gate on Create. */
	async verifyFreeNameIsCreatable(): Promise<void> {
		await this.selectSandboxLocation();
		await fill(this.createNameInput(), environmentsData.freeEnvName);
		await expectElementToBeEnabled(this.createSubmit(), {
			message: "Create should enable once the free name's prefix checks out",
		});
	}

	/** Creates an empty environment in the sandbox through the real bridge. */
	async createEnvironment(name: string): Promise<void> {
		await this.selectSandboxLocation();
		await fill(this.createNameInput(), name);
		await expectElementToBeEnabled(this.createSubmit(), {
			message: `Create should enable for the free name "${name}"`,
		});
		await click(this.createSubmit());
		await expectElementToContainText(this.createSuccess(), `${name} was created.`, {
			message: `Creating "${name}" should finish successfully`,
			timeout: environmentsData.createTimeoutMs,
		});
	}

	async cancelCreateDialog(): Promise<void> {
		await click(this.createCancelButton());
		await expectElementToBeHidden(this.createDialog(), "Cancel should close the popup");
		await expectElementToBeVisible(
			this.controls(),
			"The environments panel should be back after closing the popup",
		);
	}

	/** Closes the popup when a test leaves it open, so the next test starts at the panel. */
	async dismissCreateDialogIfOpen(): Promise<void> {
		if (!(await isElementVisible(this.createDialog(), { timeout: 0 }))) return;
		// The first Escape closes an open location list; a second closes the dialog if it remains.
		await pressPageKeyboard("Escape");
		if (await isElementVisible(this.createDialog(), { timeout: 0 })) {
			await pressPageKeyboard("Escape");
		}
		await expectElementToBeHidden(this.createDialog(), "The popup should close between tests");
	}

	private async throwIfShown(failure: Locator, reason: string): Promise<void> {
		if (await isElementVisible(failure, { timeout: 0 })) {
			throw new Error(`${reason}: ${await getText(failure)}`);
		}
	}
}
