import {
	clear,
	click,
	expectElementToBeEnabled,
	expectElementToBeHidden,
	expectElementToBeVisible,
	expectElementToHaveAttribute,
	expectElementToHaveCount,
	expectElementToHaveValue,
	fill,
	getAttribute,
	getLocatorByRole,
	getLocatorByText,
	getLocatorByTestId,
	pressLocatorKeyboard,
	pressPageKeyboard,
} from "@anaconda/playwright-utils";

import { getAllPages } from "@anaconda/playwright-utils/page-utils";
import { expect, type Page } from "@playwright/test";

import type { KeyboardShortcutsPage } from "../shell/keyboard-shortcuts-page.js";
import { shellSidebarData } from "../../testdata/shell/sidebar.js";
import { sessionListData } from "../../testdata/work-sessions/session-list.js";

const SESSION_LIST = sessionListData.locators;
const SHELL_SIDEBAR = shellSidebarData.locators;

/**
 * The side menu itself — the shell sidebar and the chrome around
 * kilo.work-sessions' session list: its Chat actions, grouping header, search
 * dialog, shelves and footer.
 *
 * Rows are not this page object's job: SessionListPage owns starting,
 * renaming, pinning, archiving and deleting sessions by title.
 */
export class SidemenuPage {
	// --- Locators ---

	private readonly sidemenu = () => getLocatorByTestId(SHELL_SIDEBAR.sidebarTestId);
	private readonly titlebar = () => getLocatorByTestId(SHELL_SIDEBAR.titlebarTestId);
	private readonly primaryRail = () => getLocatorByTestId(SHELL_SIDEBAR.primaryRailTestId);
	private readonly sessionList = () => getLocatorByTestId(SESSION_LIST.listTestId);
	private readonly chatActions = () => getLocatorByTestId(SESSION_LIST.navigationTestId);
	private readonly newSession = () => getLocatorByTestId(SESSION_LIST.newSessionTestId);
	private readonly search = () => getLocatorByTestId(SESSION_LIST.searchTestId);
	private readonly searchInput = () => getLocatorByTestId(SESSION_LIST.searchInputTestId);
	private readonly searchScopeAll = () => getLocatorByTestId(SESSION_LIST.searchScopeAllTestId);
	private readonly searchSessionResult = (title: string) =>
		getLocatorByTestId(SESSION_LIST.searchSessionTestIdPattern).filter({ hasText: title });
	private readonly searchWorkspaceResult = (name: string) =>
		getLocatorByTestId(SESSION_LIST.searchWorkspaceTestIdPattern).filter({ hasText: name });
	private readonly searchSessionResults = () =>
		getLocatorByTestId(SESSION_LIST.searchSessionTestIdPattern);
	private readonly groupingHeader = () => getLocatorByTestId(SESSION_LIST.groupingHeaderTestId);
	private readonly viewMenu = () => getLocatorByTestId(SESSION_LIST.viewMenuTestId);
	private readonly viewMenuGrouping = () => getLocatorByRole("menuitem", { name: /^Grouping/ });
	private readonly inbox = () => getLocatorByTestId(SESSION_LIST.inboxTestId);
	private readonly virtualList = () => getLocatorByTestId(SESSION_LIST.virtualListTestId);
	private readonly settingsEntry = () => getLocatorByTestId(SHELL_SIDEBAR.settingsEntryTestId);
	private readonly signIn = () => getLocatorByTestId(SHELL_SIDEBAR.signInTestId);
	private readonly pinnedShelf = () => getLocatorByTestId(SESSION_LIST.pinnedToggleTestId);
	private readonly archivedShelf = () => getLocatorByTestId(SESSION_LIST.archivedToggleTestId);
	private readonly activeRows = () => this.sessionList().getByTestId(SESSION_LIST.itemTestId);
	private readonly searchScopeWorkspaces = () =>
		getLocatorByTestId(SESSION_LIST.searchScopeWorkspacesTestId);
	private readonly searchScopeSessions = () =>
		getLocatorByTestId(SESSION_LIST.searchScopeSessionsTestId);
	private readonly workspaceAllCommand = () =>
		getLocatorByTestId(SESSION_LIST.workspaceAllCommandTestId);
	private readonly workspaceUnscopedCommand = () =>
		getLocatorByTestId(SESSION_LIST.workspaceUnscopedCommandTestId);
	private readonly workspaceFormDialog = () =>
		getLocatorByTestId(SESSION_LIST.workspaceFormDialogTestId);
	private readonly workspaceFilter = () =>
		getLocatorByRole("combobox", { name: sessionListData.workspaceFilterLabel });
	private readonly unavailableWarning = () =>
		getLocatorByTestId(SESSION_LIST.workspaceFilterUnavailableIndicatorTestId);

	private readonly boardToggle = () => getLocatorByTestId(SESSION_LIST.boardToggleTestId);
	private readonly board = () => getLocatorByTestId(SESSION_LIST.boardTestId);
	private readonly viewPopOut = () => getLocatorByTestId(SESSION_LIST.viewPopOutTestId);

	// --- Steps and assertions ---

	/**
	 * Opens a second window on the app's origin: the workspace board popped out.
	 * Only the main window carries a session list, so this is the one other
	 * window that can share its localStorage.
	 */
	async openSecondWindow(): Promise<Page> {
		if ((await getAttribute(this.boardToggle(), "aria-pressed")) !== "true") {
			await click(this.boardToggle());
		}
		await expectElementToBeVisible(this.board(), "The board should open");
		await click(this.viewPopOut());
		let secondWindow: Page | undefined;
		await expect
			.poll(
				async () => {
					[secondWindow] = await viewWindows();
					return secondWindow !== undefined;
				},
				{ message: "The board should open in a window of its own" },
			)
			.toBe(true);
		if (!secondWindow) throw new Error("The second window closed as it opened.");
		return secondWindow;
	}

	/**
	 * Writes the session list's view options from `window`, as the list in
	 * another window does when someone changes them there. The second window
	 * has no view menu, so the write is the only way it can make the change.
	 */
	async writeViewFromWindow(
		window: Page,
		view: { grouping: string; ordering: string },
	): Promise<void> {
		await window.evaluate(([key, value]) => localStorage.setItem(key, value), [
			SESSION_LIST.viewStorageKey,
			JSON.stringify({ ...view, show: ["pr"], status: "all", pullRequest: "all", focus: null }),
		] as const);
	}

	/**
	 * Runs in a spec's `finally`, so it must not throw over the test's own
	 * failure: a window that already went away is skipped, and a close that
	 * races its own shutdown is ignored.
	 */
	async closeSecondWindows(): Promise<void> {
		for (const page of await viewWindows()) {
			if (page.isClosed()) continue;
			await page.close().catch(() => undefined);
		}
	}

	async openSearch(): Promise<void> {
		await click(this.search());
	}

	async typeSearchQuery(query: string): Promise<void> {
		await fill(this.searchInput(), query);
	}

	async clearSearchQuery(): Promise<void> {
		await clear(this.searchInput());
	}

	async selectSearchScopeWorkspaces(): Promise<void> {
		await click(this.searchScopeWorkspaces());
	}

	/** The dialog's own explanation of an empty result list. */
	async verifySearchMessage(message: string): Promise<void> {
		await expectElementToBeVisible(getLocatorByText(message), {
			message: `The search dialog should say "${message}"`,
		});
	}

	async verifySearchMessageAbsent(message: string): Promise<void> {
		await expectElementToBeHidden(getLocatorByText(message), {
			message: `The search dialog should no longer say "${message}"`,
		});
	}

	/** Takes the filter back to every workspace's sessions. */
	async focusAllWorkspacesInFilter(): Promise<void> {
		await click(this.workspaceFilter());
		await click(this.workspaceAllCommand());
	}

	/** Narrows the filter to the sessions that belong to no workspace. */
	async focusUnscopedInFilter(): Promise<void> {
		await click(this.workspaceFilter());
		await click(this.workspaceUnscopedCommand());
	}

	/**
	 * Points the list's workspace filter at one workspace. The filter's warning
	 * is about the workspace it is focused on, which is the window's filter
	 * value — not whichever workspace is merely active.
	 */
	async focusWorkspaceInFilter(name: string): Promise<void> {
		await click(this.workspaceFilter());
		await click(getLocatorByRole("option", { name, exact: false }));
		await expectElementToBeVisible(
			this.workspaceFilter().getByText(name, { exact: true }),
			`The filter should be focused on ${name}`,
		);
	}

	async verifyUnavailableFoldersWarning(workspaceName: string): Promise<void> {
		await expectElementToHaveAttribute(
			this.unavailableWarning(),
			"aria-label",
			`${workspaceName} has unavailable folders`,
			{ message: `The filter should warn that ${workspaceName} has unavailable folders` },
		);
	}

	async verifyNoUnavailableFoldersWarning(): Promise<void> {
		await expectElementToBeHidden(this.unavailableWarning(), {
			message: "The filter should not warn while every folder is reachable",
		});
	}

	async openUnavailableFoldersWarning(): Promise<void> {
		await click(this.unavailableWarning());
	}

	async verifyWorkspaceSettingsOpen(): Promise<void> {
		await expectElementToBeVisible(
			this.workspaceFormDialog().getByRole("heading", {
				name: "Edit workspace",
			}),
			"The warning should open the workspace's settings",
		);
	}

	async openViewMenu(): Promise<void> {
		await click(this.viewMenu());
	}

	/**
	 * Picks an option from one of the view menu's radio submenus (Ordering,
	 * Status, Grouping). The submenu is opened from the keyboard, as the
	 * workspace board's row menu is: clicking its parent can land while the
	 * menu is still animating, which leaves the submenu's items detaching
	 * under the click. Two Escapes close the submenu and then the menu.
	 */
	async chooseFromViewMenu(menu: string, option: string): Promise<void> {
		await this.openViewMenu();
		await pressLocatorKeyboard(
			getLocatorByRole("menuitem", { name: new RegExp(`^${menu}`) }),
			"ArrowRight",
		);
		await click(getLocatorByRole("menuitemradio", { name: option }));
		await pressPageKeyboard("Escape");
		await pressPageKeyboard("Escape");
	}

	/**
	 * Opens the session search with its own shortcut, delivered as the OS
	 * delivers it: Mod+K on macOS, Ctrl+Shift+K elsewhere (its manifest
	 * keybinding). Only the main process sees this chord, so the page object
	 * that can reach main sends it.
	 */
	async openSearchWithShortcut(shortcuts: KeyboardShortcutsPage): Promise<void> {
		await shortcuts.pressAppShortcut("K", { shift: process.platform !== "darwin" });
		await this.verifySearchDialogOpen();
	}

	/** How many session results the dialog is showing, for its own cap. */
	async verifySearchSessionResultCount(count: number): Promise<void> {
		await expectElementToHaveCount(this.searchSessionResults(), count, {
			message: `The search should list ${count} sessions`,
		});
	}

	/** Narrows the search to sessions, leaving the workspaces out of the results. */
	async selectSearchScopeSessions(): Promise<void> {
		await click(this.searchScopeSessions());
	}

	async verifySearchListsSession(title: string): Promise<void> {
		await expectElementToBeVisible(
			this.searchSessionResult(title),
			`The search should list the session ${title}`,
		);
	}

	async verifySearchDoesNotListSession(title: string): Promise<void> {
		await expectElementToBeHidden(this.searchSessionResult(title), {
			message: `The search should not list the session ${title}`,
		});
	}

	async verifySearchListsWorkspace(name: string): Promise<void> {
		await expectElementToBeVisible(
			this.searchWorkspaceResult(name),
			`The search should list the workspace ${name}`,
		);
	}

	async verifySearchDoesNotListWorkspace(name: string): Promise<void> {
		await expectElementToBeHidden(this.searchWorkspaceResult(name), {
			message: `The search should not list the workspace ${name}`,
		});
	}

	/** Reopening the dialog starts from an empty query. */
	async verifySearchQueryEmpty(): Promise<void> {
		await expectElementToHaveValue(this.searchInput(), "", {
			message: "The search should reopen with no query",
		});
	}

	async closeWithEscape(): Promise<void> {
		await pressPageKeyboard("Escape");
	}

	/** The Archived shelf opens collapsed, so its rows only mount once expanded. */
	async expandArchivedShelf(): Promise<void> {
		if ((await getAttribute(this.archivedShelf(), "aria-expanded")) === "true") return;
		await click(this.archivedShelf());
	}

	async verifySidemenuIsVisible(): Promise<void> {
		await expectElementToBeVisible(this.sidemenu(), "Side menu should be visible on boot");
		await expectElementToBeVisible(
			this.titlebar(),
			"Side menu should reserve its titlebar row above the content",
		);
		await expectElementToBeVisible(
			this.primaryRail(),
			"Side menu should render its primary rail outside of settings",
		);
	}

	async verifyChatActionsVisible(): Promise<void> {
		await expectElementToBeVisible(
			this.chatActions(),
			"Side menu should open with its Chat actions section",
		);
		await expectElementToBeEnabled(this.newSession(), "Chat actions should offer New session");
		await expectElementToBeVisible(this.search(), "Chat actions should offer Search");
	}

	async verifySessionListVisible(): Promise<void> {
		await expectElementToBeVisible(this.sessionList(), "Side menu should host the session list");
		await expectElementToBeVisible(this.inbox(), "Session list should render its scrollable inbox");
	}

	async verifyGroupingControlsVisible(): Promise<void> {
		await expectElementToBeVisible(
			this.groupingHeader(),
			"Session list should show its grouping header",
		);
		await expectElementToBeVisible(
			this.viewMenu(),
			"Grouping header should offer the session list options menu",
		);
	}

	async verifySettingsEntryVisible(): Promise<void> {
		await expectElementToBeVisible(this.settingsEntry(), "Side menu footer should offer Settings");
	}

	async verifySignedOutAccountVisible(): Promise<void> {
		await expectElementToBeVisible(
			this.signIn(),
			"A signed-out account should show Sign in in the side menu footer",
		);
	}

	/** A newly created account has no sessions: no rows, no Pinned or Archived shelf. */
	async verifyNoSessionsYet(): Promise<void> {
		await expectElementToHaveCount(this.activeRows(), 0, {
			message: "A new account's session list should hold no sessions",
		});
		await expectElementToBeHidden(
			this.virtualList(),
			"Session list should not render a row list before the first session",
		);
		await this.verifyNoPinnedShelf();
		await this.verifyNoArchivedShelf();
	}

	async verifySearchDialogOpen(): Promise<void> {
		await expectElementToBeVisible(
			this.searchInput(),
			"Search should open a dialog with a session and workspace search field",
		);
		await expectElementToBeVisible(
			this.searchScopeAll(),
			"Search dialog should offer its All scope chip",
		);
	}

	async verifySearchDialogClosed(): Promise<void> {
		await expectElementToBeHidden(this.searchInput(), "Search dialog should be closed");
	}

	async verifyViewMenuOpen(): Promise<void> {
		await expectElementToBeVisible(
			this.viewMenuGrouping(),
			"Session list options should offer Grouping",
		);
	}

	async verifyPinnedShelfVisible(): Promise<void> {
		await expectElementToBeVisible(
			this.pinnedShelf(),
			"Pinning a session should add a Pinned shelf to the session list",
		);
	}

	async verifyNoPinnedShelf(): Promise<void> {
		await expectElementToBeHidden(
			this.pinnedShelf(),
			"Session list should hold no Pinned shelf while nothing is pinned",
		);
	}

	async verifyArchivedShelfCollapsed(): Promise<void> {
		await expectElementToHaveAttribute(this.archivedShelf(), "aria-expanded", "false", {
			message: "The Archived shelf should start collapsed",
		});
	}

	async verifyArchivedShelfExpanded(): Promise<void> {
		await expectElementToHaveAttribute(this.archivedShelf(), "aria-expanded", "true", {
			message: "The Archived shelf should still be expanded",
		});
	}

	async verifyArchivedShelfVisible(): Promise<void> {
		await expectElementToBeVisible(
			this.archivedShelf(),
			"Archiving a session should add an Archived shelf to the session list",
		);
	}

	async verifyNoArchivedShelf(): Promise<void> {
		await expectElementToBeHidden(
			this.archivedShelf(),
			"Session list should hold no Archived shelf while nothing is archived",
		);
	}
}

/** Secondary windows load the main window's URL; a popped-out view shows its window frame. */
async function viewWindows(): Promise<Page[]> {
	const pages = getAllPages();
	const shown = await Promise.all(
		pages.map(async (page) => (await page.getByTestId(SESSION_LIST.viewWindowTestId).count()) > 0),
	);
	return pages.filter((_, index) => shown[index]);
}
