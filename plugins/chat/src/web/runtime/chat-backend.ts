import { MessageNotSentError } from "@assistant-ui/react";
import type { OpenCodeRuntimeBackend, OpenCodeSessionRef } from "@assistant-ui/react-opencode";
import type { KiloClient } from "@kilocode/sdk/v2/client";

import type { ChatServices } from "./chat-services";
import { createDeferredKiloClient } from "./deferred-client";
import { withPrefetchedHistory } from "./history-prefetch";
import { withLiveParts } from "./live-parts";
import { withPendingPrompts } from "./pending-prompts";
import {
	withPromptOptions,
	type PromptModelRef,
	type PromptOptions,
	type PromptPart,
} from "./prompt-options";
import { withMcpWarmup } from "./with-mcp-warmup";

/** The explicit model and compatible reasoning effort pinned for a comparison run. */
export interface ComparisonRun {
	readonly model: PromptModelRef;
	readonly variant: string | undefined;
	readonly system?: string;
}

interface ComparedChat extends ComparisonRun {
	readonly id: string;
	readonly workSessionId: string;
}

export interface CreatedChat {
	readonly id: string;
	readonly directory: string | null;
	/** The work session the chat was created in, when the creator knows it. */
	readonly workSessionId?: string;
	/** The launch selection and the other chats that send the draft's first prompt. */
	readonly comparison?: {
		readonly primary: ComparisonRun;
		readonly siblings: readonly ComparedChat[];
		readonly agent: string | undefined;
		readonly onDetached: () => void;
	};
}

/** Comparisons send plain text and share the launch agent across runs. */
export function comparisonPromptOptions(run: ComparisonRun, agent: string | undefined) {
	return {
		getAgent: () => agent,
		getModel: () => run.model,
		getVariant: () => run.variant,
		...(run.system ? { getSystem: () => run.system } : {}),
		resolveParts: async (parts: readonly PromptPart[]) => parts,
		getKnownCommandNames: () => [],
	};
}

export interface ChatBackendOptions extends PromptOptions {
	readonly services: ChatServices;
	/** Where a chat lives, when known without asking the server. */
	readonly directoryOf: (chatId: string) => string | null;
	/** Creates the draft's chat on its first send. */
	readonly createChat: () => Promise<CreatedChat>;
	readonly onCreateFailed?: (error: unknown) => void;
}

const REQUEST_OPTIONS = { throwOnError: true } as const;

/**
 * The react-opencode backend for one agent pane's thread. Work sessions own the
 * chat list, so the thread list is always empty: the runtime opens the pane's
 * chat by id, or starts a draft whose first send creates the chat through
 * kilo.work-sessions (with this app's stamp, permission rules and work session).
 * Writes go to the chat's own directory; the event stream is the window's,
 * with the prompts the chat was already waiting on replayed to each thread
 * that subscribes (`withPendingPrompts`).
 */
export function createChatBackend(options: ChatBackendOptions): OpenCodeRuntimeBackend {
	const { services } = options;
	const directories = new Map<string, string>();
	const sessionClients = new Map<string, KiloClient>();
	const comparisons = new Map<string, NonNullable<CreatedChat["comparison"]>>();

	const remember = (ref: OpenCodeSessionRef) => {
		if (ref.directory) directories.set(ref.id, ref.directory);
	};

	const directoryOf = async (chatId: string): Promise<string> => {
		const known = directories.get(chatId) ?? options.directoryOf(chatId);
		if (known) return known;
		const { data } = await services.globalClient.session.get(
			{ sessionID: chatId },
			REQUEST_OPTIONS,
		);
		if (!data?.directory) throw new Error(`Could not find where chat ${chatId} runs.`);
		directories.set(chatId, data.directory);
		return data.directory;
	};

	const getSessionClient = (ref: OpenCodeSessionRef) => {
		remember(ref);
		let client = sessionClients.get(ref.id);
		if (!client) {
			client = createDeferredKiloClient(async () => {
				const [connection, directory] = await Promise.all([
					services.connection(),
					directoryOf(ref.id),
				]);
				const comparison = comparisons.get(ref.id);
				const prompt = comparison
					? { ...options, ...comparisonPromptOptions(comparison.primary, comparison.agent) }
					: options;
				return withLiveParts(
					withPrefetchedHistory(
						withPromptOptions(
							withMcpWarmup(services.clients.directory(connection, directory)),
							prompt,
						),
						ref.id,
						services.history,
					),
					ref.id,
					services.liveParts,
				);
			});
			sessionClients.set(ref.id, client);
		}
		return client as never;
	};

	return {
		globalClient: services.globalClient as never,
		getSessionClient,
		listSessionPage: async () => ({ sessions: [] }),
		initializeSession: async () => {
			try {
				const chat = await options.createChat();
				if (chat.comparison) comparisons.set(chat.id, chat.comparison);
				const ref = { id: chat.id, ...(chat.directory ? { directory: chat.directory } : {}) };
				remember(ref);
				return ref;
			} catch (error) {
				options.onCreateFailed?.(error);
				// Nothing reached the server: the composer takes the draft back.
				throw new MessageNotSentError(error instanceof Error ? error.message : undefined);
			}
		},
		createEventSource: () =>
			withPendingPrompts(services.events(), () => [...sessionClients.values()]),
	};
}
