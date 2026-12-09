import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { KernelError } from "@kilo-desktop/kernel";
import { toast } from "@kilo-desktop/ui/components/sonner";

import { chatPaneObject, PromptQueues } from "../../contracts";
import { TEST_MODELS } from "../../test/chat-host";
import type { RecordedRequest } from "../../test/fake-kilo-server";
import { renderChat } from "../../test/render-chat";
import { mentionDirective } from "../composer/mention-codec";

const FLAG = { "compare-models": true };
const NEW_COPY = { isolation: { kind: "new-copy", baseBranch: "main" } } as const;

afterEach(() => toast.dismiss());

const compareButton = () => page.getByRole("button", { name: /^Compare/ });
const composerInput = () => page.getByTestId("kilo-composer-input");

async function pickSibling() {
	// The test shell's sidebar overlaps the strip under the composer at this width.
	await expect.element(compareButton()).toBeEnabled();
	(compareButton().element() as HTMLElement).click();
	await page.getByRole("checkbox").first().click();
	await expect.element(compareButton()).toHaveTextContent("Compare 2 models");
}

async function send(text: string) {
	await userEvent.fill(composerInput(), text);
	await page.getByTestId("kilo-composer-send").click();
}

const promptOf = (request: RecordedRequest | undefined) => {
	const body = request?.body as {
		parts: { type: string; text?: string }[];
		model?: { providerID: string; modelID: string };
		agent?: string;
		variant?: string;
		system?: string;
	};
	return {
		text: body.parts
			.filter((part) => part.type === "text")
			.map((part) => part.text)
			.join(""),
		model: body.model,
		agent: body.agent,
		variant: body.variant,
		system: body.system,
		directory: request?.directory,
	};
};

describe("comparing models from the New Session page", () => {
	it("isn't offered while its flag is off", async () => {
		await renderChat({ starter: NEW_COPY });

		await expect.element(page.getByTestId("kilo-composer-send")).toBeVisible();
		await expect.element(compareButton()).not.toBeInTheDocument();
	});

	it("is offered but can't be used unless the session starts in a new worktree", async () => {
		await renderChat({ starter: {}, flags: FLAG });

		await expect.element(compareButton()).toBeDisabled();
	});

	it("starts one session per model on the first send, each with its chat, Agent pane and the message", async () => {
		const host = await renderChat({
			starter: NEW_COPY,
			flags: FLAG,
			instructions: ["Prefer small diffs."],
		});

		await pickSibling();
		await userEvent.fill(composerInput(), "Old text");
		await send("Fix  the login form");

		await vi.waitFor(() => expect(host.starter.open).toHaveBeenCalledWith("wses_new_1"));
		expect(host.starter.startGroup).toHaveBeenCalledWith(2);
		expect(host.starter.start).not.toHaveBeenCalled();
		expect(host.panesOf("wses_new_1")?.panes).toEqual([
			expect.objectContaining({ kind: "kilo.chat/agent", object: chatPaneObject("ses_new_1") }),
		]);
		expect(host.panesOf("wses_new_2")?.panes).toEqual([
			expect.objectContaining({ kind: "kilo.chat/agent", object: chatPaneObject("ses_new_2") }),
		]);

		await vi.waitFor(() =>
			expect(host.server.requestsTo("POST", "/session/ses_new_2/prompt_async")).toHaveLength(1),
		);
		const first = promptOf(host.server.requestsTo("POST", "/session/ses_new_1/prompt_async")[0]);
		const second = promptOf(host.server.requestsTo("POST", "/session/ses_new_2/prompt_async")[0]);
		expect(host.server.requestsTo("POST", "/session/ses_new_1/prompt_async")).toHaveLength(1);
		for (const prompt of [first, second]) {
			expect(prompt.text).toBe("Fix  the login form");
			expect(prompt.agent).toBe("code");
			expect(prompt.system).toContain("Prefer small diffs.");
			expect(prompt.system).toContain(JSON.stringify(prompt.directory));
		}
		expect(first.directory).not.toBe(second.directory);
		expect(second.model?.providerID).toBe("acme");
		expect(second.model?.modelID).not.toBe(first.model?.modelID);
		expect(host.workSessions.calls.createChat).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "wses_new_1",
				model: { aiProviderId: "acme", modelId: first.model?.modelID },
			}),
		);
		expect(host.workSessions.calls.createChat).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "wses_new_2",
				model: { aiProviderId: "acme", modelId: second.model?.modelID },
			}),
		);
	});

	it("queues all four pinned runs once when the page closes during setup", async () => {
		let finishSetup!: () => void;
		const holdStart = new Promise<void>((resolve) => (finishSetup = resolve));
		const fast = TEST_MODELS.models["acme/fast-1"]!;
		const host = await renderChat({
			starter: { ...NEW_COPY, holdStart },
			flags: FLAG,
			models: {
				models: {
					...TEST_MODELS.models,
					"acme/brief-3": { ...fast, modelId: "brief-3", name: "Brief Three" },
					"acme/full-4": {
						...fast,
						modelId: "full-4",
						name: "Full Four",
						variants: ["high"],
						reasoning: true,
					},
				},
				preferences: {
					...TEST_MODELS.preferences,
					preferred: { aiProviderId: "acme", modelId: "deep-2", variant: "high" },
				},
			},
		});
		await expect
			.poll(() => page.getByRole("button", { name: "Select model" }).element().textContent)
			.toMatch(/Deep Two.*High/);
		(compareButton().element() as HTMLElement).click();
		for (const id of ["fast-1", "brief-3", "full-4"]) {
			await page.getByTestId(`kilo-compare-model-acme/${id}`).click();
		}
		await expect.element(compareButton()).toHaveTextContent("Compare 4 models");
		await expect.element(page.getByText("Default effort", { exact: true }).first()).toBeVisible();
		await expect.element(page.getByText("High", { exact: true }).last()).toBeVisible();
		await userEvent.fill(composerInput(), "Keep  this exact text");
		const sendButton = page.getByTestId("kilo-composer-send").element() as HTMLElement;
		sendButton.click();
		sendButton.click();
		await expect.poll(() => host.starter.startGroup.mock.calls).toEqual([[4]]);
		host.view.unmount();
		finishSetup();
		const prompts = () =>
			host.server.requests.filter(
				({ method, path }) => method === "POST" && path.endsWith("/prompt_async"),
			);
		await expect.poll(() => prompts().length).toBe(4);
		const payloads = prompts().map(promptOf);
		expect(
			Object.fromEntries(payloads.map(({ model, variant }) => [model!.modelID, variant])),
		).toEqual({
			"deep-2": "high",
			"fast-1": undefined,
			"brief-3": undefined,
			"full-4": "high",
		});
		expect(new Set(payloads.map(({ directory }) => directory)).size).toBe(4);
		expect(
			payloads.every(
				({ text, agent, directory, system }) =>
					text === "Keep  this exact text" &&
					agent === "code" &&
					system?.includes(JSON.stringify(directory)),
			),
		).toBe(true);
		expect(host.starter.open).not.toHaveBeenCalled();
	});

	it("excludes Auto from siblings and requires a concrete primary model", async () => {
		const fast = TEST_MODELS.models["acme/fast-1"]!;
		const host = await renderChat({
			starter: NEW_COPY,
			flags: FLAG,
			models: {
				aiProviders: {
					...TEST_MODELS.aiProviders,
					kilo: { ...TEST_MODELS.aiProviders.acme!, id: "kilo", name: "Kilo Gateway" },
				},
				models: {
					...TEST_MODELS.models,
					"kilo/kilo-auto/free": {
						...fast,
						aiProviderId: "kilo",
						modelId: "kilo-auto/free",
						name: "Auto Free",
					},
					"kilo/kilo-auto/balanced": {
						...fast,
						aiProviderId: "kilo",
						modelId: "kilo-auto/balanced",
						name: "Auto Balanced",
					},
				},
			},
		});
		await expect
			.poll(() => page.getByRole("button", { name: "Select model" }).element().textContent)
			.toContain("Auto Free");
		await pickSibling();
		await expect.element(page.getByText("Auto Balanced", { exact: true })).not.toBeInTheDocument();
		await send("Needs a pinned model");
		await expect
			.element(page.getByText(/Select a specific primary model instead of Auto to compare models/))
			.toBeVisible();
		expect(host.starter.startGroup).not.toHaveBeenCalled();
		expect(host.starter.start).not.toHaveBeenCalled();
	});

	it("keeps the draft and sends nothing when one compared chat cannot be created", async () => {
		const host = await renderChat({ starter: NEW_COPY, flags: FLAG });
		host.workSessions.calls.createChat.mockImplementation(({ id }: { id: string }) => {
			if (id === "wses_new_2") throw new KernelError("UNAVAILABLE", "The second chat failed.");
		});
		await pickSibling();
		await send("Keep this draft");

		await expect.element(page.getByText(/Comparison was not sent/)).toBeVisible();
		await expect
			.element(page.getByTestId("kilo-composer-input"))
			.toHaveTextContent("Keep this draft");
		expect(host.starter.open).not.toHaveBeenCalled();
		expect(host.workSessions.calls.remove).toHaveBeenCalledTimes(2);
		expect(host.server.requestsTo("POST", "/session/ses_new_1/prompt_async")).toHaveLength(0);
	});

	it("keeps the group and does not retry rejected prompt requests on another idle report", async () => {
		const host = await renderChat({ starter: NEW_COPY, flags: FLAG });
		host.server.failPrompts = true;
		const queues = host.host.main.kernelSdk.domainObjects.get(PromptQueues)!;
		await pickSibling();
		await send("Do not replay");
		await expect
			.element(page.getByText("Could not confirm the primary comparison prompt"))
			.toBeVisible();
		await expect.poll(() => queues.getState().queues.ses_new_2?.paused).toBe(true);
		await expect.poll(() => host.starter.open.mock.calls).toEqual([["wses_new_1"]]);
		for (const id of ["ses_new_1", "ses_new_2"]) {
			const directory = host.server.chats.get(id)?.directory;
			host.server.emit("session.status", { sessionID: id, status: { type: "busy" } }, directory);
			host.server.emit("session.idle", { sessionID: id }, directory);
			expect(host.server.requestsTo("POST", `/session/${id}/prompt_async`)).toHaveLength(1);
		}
		expect(host.workSessions.calls.remove).not.toHaveBeenCalled();
		expect(queues.getState().queues.ses_new_1?.items ?? []).toHaveLength(0);
		expect(queues.getState().queues.ses_new_2?.paused).toBe(true);
	});

	it.each([
		"/compact",
		mentionDirective({ source: "kilo.files/files", id: "README.md", label: "Readme" }),
	])("keeps unsupported input in the comparison composer (%s)", async (text) => {
		const host = await renderChat({ starter: NEW_COPY, flags: FLAG });
		await pickSibling();
		await send(text);
		await expect.element(page.getByText(/^Use plain text for comparisons/)).toBeVisible();
		await expect.element(page.getByTestId("kilo-composer-send")).toBeEnabled();
		expect(host.workSessions.calls.create).not.toHaveBeenCalled();
		expect(host.starter.startGroup).not.toHaveBeenCalled();
	});

	it("keeps an attachment in the comparison composer without starting anything", async () => {
		const host = await renderChat({ starter: NEW_COPY, flags: FLAG });
		await pickSibling();
		const transfer = new DataTransfer();
		transfer.items.add(new File(["notes"], "notes.txt", { type: "text/plain" }));
		composerInput()
			.element()
			.dispatchEvent(
				new ClipboardEvent("paste", {
					bubbles: true,
					cancelable: true,
					clipboardData: transfer,
				}),
			);
		const remove = page.getByRole("button", { name: "Remove file" });
		await expect.element(remove).toBeVisible();
		await page.getByTestId("kilo-composer-send").click();
		await expect.element(page.getByText(/^Use plain text for comparisons/)).toBeVisible();
		await expect.element(remove).toBeVisible();
		expect(host.starter.startGroup).not.toHaveBeenCalled();
	});

	it("starts a single session as before when no model is picked to compare", async () => {
		const host = await renderChat({ starter: NEW_COPY, flags: FLAG });

		await send("Hi");

		await vi.waitFor(() => expect(host.starter.open).toHaveBeenCalledWith("wses_new_1"));
		expect(host.starter.startGroup).not.toHaveBeenCalled();
		expect(host.workSessions.calls.create).toHaveBeenCalledOnce();
	});
});
