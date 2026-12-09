import { describe, expect, it, vi } from "vitest";

import type { DomainObjectHandle } from "@kilo-desktop/kernel";

import type { PromptQueues } from "../../contracts";
import type { CreatedChat } from "./chat-backend";
import { createFirstPromptHandover, type UnsentMessage } from "./first-prompt-handover";

type Handle = DomainObjectHandle<typeof PromptQueues>;

const CHAT: CreatedChat = {
	id: "ses_a",
	directory: "/repo/.kilo/worktrees/a",
	workSessionId: "wses_a",
};

/** An attachment as a queued prompt reads it: only its name matters here. */
const file = (name: string) => ({ name }) as UnsentMessage["attachments"][number];

/** A stand-in for `kilo.chat/prompt-queues` in main, recording what is queued. */
function fakeQueue(enqueue: (input: unknown) => Promise<void> = async () => undefined) {
	const calls = vi.fn(enqueue);
	return { handle: { methods: { enqueue: calls } } as unknown as Handle, enqueue: calls };
}

function setup(
	queue: Handle | null,
	message: UnsentMessage | undefined = { text: "Fix it", attachments: [] },
) {
	const keepDraft = vi.fn<(workSessionId: string, text: string) => void>();
	const onError = vi.fn();
	const handover = createFirstPromptHandover({
		queue: () => queue,
		prompt: () => ({ getAgent: () => "code", getSystem: async () => "Work in the copy." }),
		keepDraft,
		onError,
	});
	if (message) handover.noteDraft(message);
	return { handover, keepDraft, onError };
}

/** A chat whose creation finishes when `finish` is called. */
function heldChat() {
	let finish!: () => void;
	const created = new Promise<CreatedChat>((resolve) => (finish = () => resolve(CHAT)));
	return { create: () => created, finish };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createFirstPromptHandover", () => {
	it("queues the message in main once the chat exists, when the thread went away first", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);
		const chat = heldChat();

		const creating = handover.createChat(chat.create);
		handover.detach();
		chat.finish();
		await creating;
		await flush();

		expect(queue.enqueue).toHaveBeenCalledOnce();
		expect(queue.enqueue).toHaveBeenCalledWith({
			chatId: "ses_a",
			id: expect.any(String),
			prompt: expect.objectContaining({
				text: "Fix it",
				textParts: [{ type: "text", text: "Fix it" }],
				agent: "code",
				system: "Work in the copy.",
			}),
		});
	});

	it("queues the message in main when the thread goes away before taking it", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);

		await handover.createChat(async () => CHAT);
		handover.detach();
		await flush();

		expect(queue.enqueue).toHaveBeenCalledOnce();
	});

	it("leaves the message to the thread that took it", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);

		await handover.createChat(async () => CHAT);
		handover.taken();
		handover.detach();
		await flush();

		expect(queue.enqueue).not.toHaveBeenCalled();
	});

	it("leaves the message to the thread that took it while its chat was being created", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);
		const chat = heldChat();

		const creating = handover.createChat(chat.create);
		handover.taken();
		chat.finish();
		await creating;
		handover.detach();
		await flush();

		expect(queue.enqueue).not.toHaveBeenCalled();
	});

	it("leaves the message to the thread that took it before asking for its chat", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);

		handover.taken();
		await handover.createChat(async () => CHAT);
		handover.detach();
		await flush();

		expect(queue.enqueue).not.toHaveBeenCalled();
	});

	it("holds the message while a remounted thread is still there", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);

		// A remount (StrictMode, a re-keyed parent) detaches and attaches again.
		handover.detach();
		handover.attach();
		await handover.createChat(async () => CHAT);
		await flush();
		expect(queue.enqueue).not.toHaveBeenCalled();

		handover.detach();
		await flush();
		expect(queue.enqueue).toHaveBeenCalledOnce();
	});

	it("keeps the text as the work session's draft when main can't take it", async () => {
		const queue = fakeQueue(async () => {
			throw new Error("The kernel is gone.");
		});
		const { handover, keepDraft, onError } = setup(queue.handle);

		await handover.createChat(async () => CHAT);
		handover.detach();
		await flush();

		expect(keepDraft).toHaveBeenCalledWith("wses_a", "Fix it");
		expect(onError).toHaveBeenCalledOnce();
	});

	it("names the files the draft can't carry when main can't take the message", async () => {
		const queue = fakeQueue(async () => {
			throw new Error("The kernel is gone.");
		});
		const { handover, keepDraft } = setup(queue.handle, {
			text: "Check this screenshot",
			attachments: [file("shot.png"), file("log.txt")],
		});

		await handover.createChat(async () => CHAT);
		handover.detach();
		await flush();

		expect(keepDraft).toHaveBeenCalledWith(
			"wses_a",
			"Check this screenshot\n\n(Re-attach these files: shot.png, log.txt)",
		);
	});

	it("keeps an attachment-only message as a draft naming its files", async () => {
		const queue = fakeQueue(async () => {
			throw new Error("The kernel is gone.");
		});
		const { handover, keepDraft } = setup(queue.handle, {
			text: "  ",
			attachments: [file("shot.png")],
		});

		await handover.createChat(async () => CHAT);
		handover.detach();
		await flush();

		expect(keepDraft).toHaveBeenCalledWith("wses_a", "(Re-attach these files: shot.png)");
	});

	it("keeps the text as the work session's draft without main's queue", async () => {
		const { handover, keepDraft } = setup(null);

		await handover.createChat(async () => CHAT);
		handover.detach();
		await flush();

		expect(keepDraft).toHaveBeenCalledWith("wses_a", "Fix it");
	});
});

describe("a draft's chat created with others to compare", () => {
	const COMPARED: CreatedChat = {
		...CHAT,
		comparison: {
			primary: { model: { providerID: "kilo", modelID: "model-a" }, variant: "high" },
			agent: "code",
			onDetached: () => undefined,
			siblings: [
				{
					id: "ses_b",
					workSessionId: "wses_b",
					model: { providerID: "kilo", modelID: "model-b" },
					variant: "high",
				},
				{
					id: "ses_c",
					workSessionId: "wses_c",
					model: { providerID: "local", modelID: "model-c" },
					variant: undefined,
				},
			],
		},
	};
	const sentTo = (queue: ReturnType<typeof fakeQueue>) =>
		queue.enqueue.mock.calls.map(([input]) => {
			const { chatId, prompt } = input as {
				chatId: string;
				prompt: { text: string; model?: unknown; variant?: string };
			};
			return { chatId, text: prompt.text, model: prompt.model, variant: prompt.variant };
		});

	it("sends the message to each compared chat with its own model, the thread sending the draft's", async () => {
		const queue = fakeQueue();
		const keepDraft = vi.fn();
		const handover = createFirstPromptHandover({
			queue: () => queue.handle,
			prompt: () => ({
				getAgent: () => "code",
				getModel: () => ({ providerID: "kilo", modelID: "model-a" }),
				getVariant: () => "high",
			}),
			keepDraft,
			onError: vi.fn(),
		});
		handover.noteDraft({ text: "Fix it", attachments: [] });

		await handover.createChat(async () => COMPARED);
		handover.taken();

		await vi.waitFor(() =>
			expect(sentTo(queue)).toEqual([
				{
					chatId: "ses_b",
					text: "Fix it",
					model: { aiProviderId: "kilo", modelId: "model-b" },
					variant: "high",
				},
				{
					chatId: "ses_c",
					text: "Fix it",
					model: { aiProviderId: "local", modelId: "model-c" },
					variant: undefined,
				},
			]),
		);
		expect(keepDraft).not.toHaveBeenCalled();
	});

	it("sends it to the compared chats when the thread took the message before asking for its chat", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);

		handover.taken();
		await handover.createChat(async () => COMPARED);

		await vi.waitFor(() =>
			expect(sentTo(queue).map(({ chatId }) => chatId)).toEqual(["ses_b", "ses_c"]),
		);
	});

	it("sends it to every chat from main when the thread went away first", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle);

		handover.detach();
		await handover.createChat(async () => COMPARED);

		await vi.waitFor(() => expect(queue.enqueue).toHaveBeenCalledTimes(3));
		expect(
			sentTo(queue)
				.map(({ chatId }) => chatId)
				.toSorted(),
		).toEqual(["ses_a", "ses_b", "ses_c"]);
	});

	it("reports an uncertain enqueue without making another copy of the prompt", async () => {
		const queue = fakeQueue(async (input) => {
			if ((input as { chatId: string }).chatId === "ses_c") throw new Error("queue closed");
		});
		const { handover, keepDraft, onError } = setup(queue.handle);

		await handover.createChat(async () => COMPARED);
		handover.taken();

		await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
		expect(keepDraft).not.toHaveBeenCalled();
		expect(queue.enqueue).toHaveBeenCalledTimes(2);
	});

	it("clears a failed launch's snapshot before a different comparison is submitted", async () => {
		const queue = fakeQueue();
		const { handover } = setup(queue.handle, { text: "Original text", attachments: [] });
		await expect(
			handover.createChat(async () => {
				throw new Error("setup failed");
			}),
		).rejects.toThrow("setup failed");
		expect(queue.enqueue).not.toHaveBeenCalled();

		handover.noteDraft({ text: "Replacement text", attachments: [] });
		await handover.createChat(async () => COMPARED);
		expect(handover.taken()).toBe("comparison");
		expect(handover.taken()).toBe("ignore");
		handover.detach();
		await vi.waitFor(() =>
			expect(sentTo(queue).map(({ text }) => text)).toEqual([
				"Replacement text",
				"Replacement text",
			]),
		);
	});
});
