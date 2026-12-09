import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef, type FC } from "react";

import type { DomainObjectState } from "@kilo-desktop/kernel";
import { useDomainObject, useDomainObjectState } from "@kilo-desktop/kernel/web";
import { Chats, type ChatSummary } from "@kilo-desktop/plugin-core/contracts";
import {
	Panes,
	WorkSessions,
	Workspaces,
	type StartedWorkSession,
	type StartedWorkSessionGroup,
	type WorkSessionStarterProps,
} from "@kilo-desktop/plugin-work-sessions/contracts";
import { useLatestRef } from "@kilo-desktop/ui/hooks/use-latest-ref";
import { toast } from "@kilo-desktop/ui/components/sonner";
import { cn } from "@kilo-desktop/ui/lib/utils";

import { AGENT_PANE_KIND, chatPaneObject, type ComposerContext } from "../../contracts";
import { ChatThread, type AgentPaneServices } from "../AgentPane";
import {
	CompareModelsScope,
	comparisonPromptError,
	useComparisonSelection,
	type ComparisonSelection,
} from "../compare/CompareModels";
import { Composer } from "../composer/composer";
import { ComposerActionSlotView } from "../composer/composer-actions";
import { focusComposerIn } from "../composer-focus";
import type { ComparisonRun, CreatedChat } from "../runtime/chat-backend";
import { ChatConnectionProvider } from "../runtime/chat-connection";
import type { UnsentMessage } from "../runtime/first-prompt-handover";
import { chatSystemPrompt, sessionFolders } from "../runtime/system-prompt";
import { toModelRef } from "../selection/model-catalog";

import "../thread/composer.css";

/** Chat text size in place of the UI one, as in the thread. */
const CHAT_TYPOGRAPHY_CLASS =
	"[--app-ui-text-size:var(--app-chat-text-size)] [--leading-relaxed:1.5]";

/**
 * Origin's draft composer on the New Session page, with the `draft-footer`
 * composer actions in a strip tucked under it while any of them shows
 * something (kilo.work-sessions draws where the work session runs above the
 * starter).
 */
function StarterComposer({ starting }: { starting: boolean }) {
	const comparison = useComparisonSelection();
	return (
		<div
			data-qa-id="kilo-session-starter"
			inert={comparison !== null && starting}
			className={cn(
				"aui-root @container chat-starter-flat flex w-full flex-col [--composer-bg:var(--composer-draft,var(--color-card))]",
				CHAT_TYPOGRAPHY_CLASS,
			)}
			style={{
				["--composer-radius" as string]: "1rem",
				["--composer-padding" as string]: "8px",
			}}
		>
			<div className="relative z-10">
				<Composer
					isDraft
					validateSend={
						comparison ? (text, files) => comparisonPromptError(comparison, text, files) : undefined
					}
				/>
			</div>
			<div
				data-qa-id="kilo-composer-draft-footer"
				className="border-border-subtle bg-foreground/[0.06] dark:bg-muted relative z-0 -mt-(--composer-radius) flex w-full items-center justify-between gap-2 rounded-b-(--composer-radius) border border-t-0 px-1 pt-5 pb-1 has-[>[data-slot=composer-draft-actions]:empty]:hidden"
			>
				<div data-slot="composer-draft-actions" className="flex min-w-0 flex-1 items-center gap-1">
					<ComposerActionSlotView slot="draft-footer" />
				</div>
			</div>
		</div>
	);
}

const selectWorkspaces = (state: DomainObjectState<typeof Workspaces>) => state.workspaces;

function workspaceFolders(
	workspaces: DomainObjectState<typeof Workspaces>["workspaces"] | undefined,
	workspaceId: string | null,
): ComposerContext["workspaceFolders"] {
	return (workspaces?.find((workspace) => workspace.id === workspaceId)?.folders ?? []).map(
		({ path, isPrimary }) => ({ path, isPrimary }),
	);
}

/**
 * kilo.chat's work session starter (`kilo.work-sessions/work-session-starter`):
 * a chat with no work session yet. Its first send starts the work session
 * where the New Session page says, creates the chat in it (stamped by
 * kilo.work-sessions) and an Agent pane showing it, and opens the work
 * session once the server has the message, so the pane shows it (or once
 * the server refused it, so the pane shows why). A work session whose chat
 * can't be created is discarded again, the message going back to the
 * composer. Either way the starter ends a start with `open` or `discard`,
 * which the New Session page waits for. The page may close first (another
 * session opened while a worktree is made): the message then goes to main's
 * prompt queue once the chat exists, or else to the new work session's draft,
 * and the work session isn't opened. Each `focusRequest` (New session)
 * focuses the composer.
 *
 * With models picked to compare (`CompareModelsScope`), the first send starts
 * a group instead: one work session per model, each in its own copy with its
 * own chat and Agent pane. The thread sends the message to the first, the
 * composer's model; the others are queued in main with their own model.
 * All chats and their panes must be ready before sending. Once dispatch
 * starts, the group is retained, even if a send fails.
 */
export function createChatSessionStarter(services: AgentPaneServices): FC<WorkSessionStarterProps> {
	return (props) => <ChatSessionStarter {...props} services={services} />;
}

function ChatSessionStarter({
	workspaceId,
	directory,
	start,
	starting,
	canStartGroup,
	startGroup,
	focusRequest,
	services,
}: WorkSessionStarterProps & { services: AgentPaneServices }) {
	const chats = useDomainObject(Chats);
	const workSessions = useDomainObject(WorkSessions);
	const panes = useDomainObject(Panes);
	const workspaces = useDomainObjectState(Workspaces, selectWorkspaces);
	const rootRef = useRef<HTMLDivElement>(null);
	const latestStart = useLatestRef(start);
	const latestStartGroup = useLatestRef(startGroup);
	const started = useRef<StartedWorkSession | StartedWorkSessionGroup | null>(null);
	const startedWorkSessionId = useRef<string | null>(null);
	const comparisonSelection = useRef<ComparisonSelection | null>(null);

	useEffect(() => {
		if (!focusRequest) return;
		// After the editor has mounted, when the page was just shown.
		const frame = requestAnimationFrame(() => focusComposerIn(rootRef.current));
		return () => cancelAnimationFrame(frame);
	}, [focusRequest]);
	const folders = workspaceFolders(workspaces, workspaceId);

	/** The work session's chat, in an Agent pane showing it. */
	const createChatIn = async (workSessionId: string, run?: ComparisonRun, agent?: string) => {
		const chat = await workSessions!.methods.createChat({
			id: workSessionId,
			...(agent ? { agent } : {}),
			...(run
				? { model: { ...toModelRef(run.model), ...(run.variant ? { variant: run.variant } : {}) } }
				: {}),
		});
		await panes?.methods.open({
			workSessionId,
			kind: AGENT_PANE_KIND,
			object: chatPaneObject(chat.id),
		});
		return chat;
	};

	const createComparedChats = async (
		selection: ComparisonSelection,
		message?: UnsentMessage,
	): Promise<CreatedChat> => {
		const issue = comparisonPromptError(
			selection,
			message?.text ?? "",
			!!message?.attachments.length,
		);
		if (issue || !selection.primary) throw new Error(issue);
		if (!panes) throw new Error("Comparison was not sent. Agent panes are unavailable.");
		const { agent, primary, siblings } = selection;
		const runs = [primary, ...siblings];
		const group = await latestStartGroup.current(runs.length).catch((error: unknown) => {
			throw new Error(`Comparison was not sent. ${errorText(error)}`, { cause: error });
		});
		const members = group.workSessions;
		const directories = members.map((member) => member.directory);
		if (
			members.length !== runs.length ||
			directories.some((path) => !path || path === directory) ||
			new Set(directories).size !== members.length
		) {
			return failComparison(group, "Could not prepare a distinct worktree for each model.");
		}
		const prepared = await Promise.allSettled(
			members.map(async (member, index) => {
				const run = runs[index]!;
				const chat = await createChatIn(member.workSessionId, run, agent);
				if (chat.directory !== member.directory) throw new Error("Chat has the wrong worktree.");
				const system = await getSystem(chat.id, chat);
				return {
					...run,
					system,
					id: chat.id,
					directory: chat.directory,
					workSessionId: member.workSessionId,
				};
			}),
		);
		const failures = prepared.flatMap((result, index) => {
			if (result.status === "fulfilled") return [];
			const { model } = runs[index]!;
			return [`${model.providerID}/${model.modelID}: ${errorText(result.reason)}`];
		});
		const [first, ...others] = prepared.flatMap((result) =>
			result.status === "fulfilled" ? [result.value] : [],
		);
		if (failures.length > 0 || !first) return failComparison(group, failures.join(" "));
		started.current = group;
		startedWorkSessionId.current = first.workSessionId;
		return {
			...first,
			comparison: { primary: first, siblings: others, agent, onDetached: () => openStarted(false) },
		};
	};

	const createChat = async (message?: UnsentMessage): Promise<CreatedChat> => {
		if (!workSessions || !chats) throw new Error("Kilo chats aren't available.");
		if (comparisonSelection.current) {
			try {
				return await createComparedChats(comparisonSelection.current, message);
			} catch (error) {
				if (!rootRef.current && message?.text && !services.focus.draft(null)) {
					services.focus.setDraft(null, message.text);
				}
				throw error;
			}
		}
		const workSession = await latestStart.current();
		try {
			const chat = await createChatIn(workSession.workSessionId);
			started.current = workSession;
			startedWorkSessionId.current = workSession.workSessionId;
			return { id: chat.id, directory: chat.directory, workSessionId: workSession.workSessionId };
		} catch (error) {
			await workSession.discard().catch(() => undefined);
			throw error;
		}
	};

	/** Opens what was started once its first message is sent, or failed: its chat then shows why. */
	const openStarted = (open?: boolean) => {
		const current = started.current;
		started.current = null;
		if (!current) return;
		void (
			"finish" in current ? current.finish({ open: open ?? !!rootRef.current }) : current.open()
		).catch((error: unknown) => {
			toast.error("Could not open the session", { description: errorText(error) });
		});
	};

	const directoryOf = (id: string) => chats?.getState().chats[id]?.directory ?? null;

	const getSystem = async (id: string, preparedChat?: ChatSummary) => {
		const chat = preparedChat ?? chats?.getState().chats[id];
		const configRequest = chats?.methods.chatConfig({
			chatId: id,
			workSessionId: chat?.workSessionId ?? startedWorkSessionId.current ?? null,
			workspaceId: chat?.workspaceId ?? workspaceId,
			directory: chat?.directory ?? directory,
		});
		const config = await (preparedChat ? configRequest : configRequest?.catch(() => undefined));
		const chatFolders = chat?.workspaceFolders.length ? chat.workspaceFolders : folders;
		return chatSystemPrompt(
			sessionFolders(chatFolders, chat?.directory ?? directory),
			config?.instructions ?? [],
		);
	};

	const composer: ComposerContext = {
		workSessionId: null,
		chatId: null,
		directory,
		workspaceId,
		workspaceFolders: folders,
	};

	return (
		<div ref={rootRef} className="w-full">
			<QueryClientProvider client={services.queries}>
				<ChatConnectionProvider services={services.chat}>
					<ChatThread
						chatId={null}
						services={services.chat}
						focus={services.focus}
						paneId="new-session"
						composer={composer}
						createChat={createChat}
						directoryOf={directoryOf}
						getSystem={getSystem}
						onChatId={() => undefined}
						onPrompted={() => openStarted()}
						onPromptFailed={() => {
							if (started.current && "finish" in started.current) {
								toast.error("Could not confirm the primary comparison prompt", {
									description:
										"Check the chat transcript before retrying. Other comparison runs may have started.",
								});
							}
							openStarted();
						}}
						handOverFirstPrompt
						focusRoot={() => focusComposerIn(rootRef.current)}
					>
						<CompareModelsScope
							available={canStartGroup}
							onSelection={(selection) => {
								comparisonSelection.current = selection;
							}}
						>
							<StarterComposer starting={starting} />
						</CompareModelsScope>
					</ChatThread>
				</ChatConnectionProvider>
			</QueryClientProvider>
		</div>
	);
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

async function failComparison(group: StartedWorkSessionGroup, reason: string): Promise<never> {
	const cleanup = await Promise.allSettled(
		group.workSessions.map((member) => group.discard(member.workSessionId)),
	).then(async (discarded) => [
		...discarded,
		...(await Promise.allSettled([group.finish({ open: false })])),
	]);
	const detail = cleanup
		.flatMap((result) => (result.status === "rejected" ? [errorText(result.reason)] : []))
		.join(" ");
	throw new Error(
		`Comparison was not sent. ${reason}${detail ? ` Check the sidebar for sessions that could not be cleaned up. ${detail}` : ""}`,
	);
}
