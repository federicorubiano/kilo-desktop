/**
 * kilo.work-sessions' session list locators, in one place: its rows and their
 * menu, the shelves, the delete dialogs and the workspace filter.
 *
 * These ids are shared by more than one page object — the session list's own,
 * the workspace board's (it acts on a row to put a session on the board) and
 * kilo.git's worktrees — so a renamed `data-qa-id` is one edit here rather
 * than a hunt through the suite.
 */
export const sessionListData = {
	locators: {
		listTestId: "kilo-thread-list",
		inboxTestId: "session-list-inbox",
		virtualListTestId: "session-list-virtual-list",
		emptyTestId: "session-list-empty",
		/** A row in either shelf; `itemTestId` alone is the active one. */
		itemTestIdPattern: /^session-list-(archived-)?item$/,
		itemTestId: "session-list-item",
		archivedItemTestId: "session-list-archived-item",
		itemTriggerTestId: "session-list-item-trigger",
		itemMoreTestId: "session-list-item-more",
		itemRenameTestId: "session-list-item-rename",
		itemTitleTestId: "session-list-item-title",
		pinnedToggleTestId: "session-list-pinned-toggle",
		archivedToggleTestId: "session-list-archived-toggle",
		menuPinTestId: "session-menu-pin",
		menuRenameTestId: "session-menu-rename",
		menuArchiveTestId: "session-menu-archive",
		menuDeleteTestId: "session-menu-delete",
		deleteConfirmTestId: "session-delete-confirm",
		deleteCancelTestId: "session-delete-cancel",
		deleteDialogTestId: "session-delete-dialog",
		deleteChatPreviewTestId: "session-delete-chat-preview",
		deleteWorktreeCancelTestId: "session-delete-worktree-cancel",
		searchInputTestId: "session-search-input",
		/** Result rows are keyed by session / workspace id, so they match by prefix. */
		searchSessionTestIdPattern: /^session-search-session-/,
		searchWorkspaceTestIdPattern: /^session-search-workspace-/,
		searchScopeSessionsTestId: "session-search-filter-chats",
		searchScopeWorkspacesTestId: "session-search-filter-workspaces",
		searchScopeAllTestId: "session-search-filter-all",
		deleteWorktreeDialogTestId: "session-delete-worktree-dialog",
		deleteWorktreeConfirmTestId: "session-delete-worktree-confirm",
		bulkRestoreTestId: "session-bulk-restore",
		bulkDeleteTestId: "session-bulk-delete",
		bulkDeleteDialogTestId: "session-bulk-delete-dialog",
		bulkDeleteCancelTestId: "session-bulk-delete-cancel",
		menuRestoreTestId: "session-menu-restore",
		selectionHintTestId: "session-list-selection-hint",
		emptyAreaTestId: "session-list-empty-area",
		bulkArchiveTestId: "session-bulk-archive",
		breadcrumbTestId: "session-breadcrumb",
		searchTestId: "session-list-search",
		viewMenuTestId: "session-list-view-menu",
		viewStorageKey: "kilo-ui.session-list-view:v1",
		boardToggleTestId: "session-list-board",
		boardTestId: "workspace-board",
		viewPopOutTestId: "sessions-view-pop-out",
		viewWindowTestId: "sessions-view-window",
		workspaceFilterTestId: "session-list-workspace-filter",
		workspaceAllCommandTestId: "workspace-all-command",
		workspaceUnscopedCommandTestId: "workspace-unscoped-command",
		workspaceFilterUnavailableIndicatorTestId: "workspace-filter-unavailable-folders-indicator",
		workspaceFormDialogTestId: "workspace-form-dialog",
		navigationTestId: "session-list-navigation",
		newSessionTestId: "new-chat",
		groupingHeaderTestId: "session-list-grouping-header",
	},
	/** The filter's own accessible name, which has no test id of its own. */
	workspaceFilterLabel: "Filter by workspace",
	/** Scripts, combining marks, an emoji and a tail the row has to truncate. */
	awkwardTitle: "Ünïcode — 作業セッション 🚀 with a long trailing title the row has to truncate",
} as const;
