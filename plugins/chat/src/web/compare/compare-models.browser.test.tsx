import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { chatPaneObject } from "../../contracts";
import type { RecordedRequest } from "../../test/fake-kilo-server";
import { renderChat } from "../../test/render-chat";

const FLAG = { "compare-models": true };
const NEW_COPY = { isolation: { kind: "new-copy", baseBranch: "main" } } as const;

const compareButton = () => page.getByRole("button", { name: /^Compare/ });

async function send(text: string) {
	await userEvent.fill(page.getByTestId("kilo-composer-input"), text);
	await page.getByTestId("kilo-composer-send").click();
}

const promptOf = (request: RecordedRequest | undefined) => {
	const body = request?.body as {
		parts: { type: string; text?: string }[];
		model?: { providerID: string; modelID: string };
	};
	return {
		text: body.parts
			.filter((part) => part.type === "text")
			.map((part) => part.text)
			.join(""),
		model: body.model,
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
		const host = await renderChat({ starter: NEW_COPY, flags: FLAG });

		// The test shell's sidebar overlaps the strip under the composer at this width.
		await expect.element(compareButton()).toBeEnabled();
		(compareButton().element() as HTMLElement).click();
		await page.getByRole("checkbox").first().click();
		await expect.element(compareButton()).toHaveTextContent("Compare 2 models");
		await send("Fix the login form");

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
		expect(first.text).toBe("Fix the login form");
		expect(second.text).toBe("Fix the login form");
		expect(second.model?.providerID).toBe("acme");
		expect(second.model?.modelID).not.toBe(first.model?.modelID);
		expect(host.workSessions.calls.createChat).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "wses_new_2",
				model: { aiProviderId: "acme", modelId: second.model?.modelID },
			}),
		);
	});

	it("starts a single session as before when no model is picked to compare", async () => {
		const host = await renderChat({ starter: NEW_COPY, flags: FLAG });

		await send("Hi");

		await vi.waitFor(() => expect(host.starter.open).toHaveBeenCalledWith("wses_new_1"));
		expect(host.starter.startGroup).not.toHaveBeenCalled();
		expect(host.workSessions.calls.create).toHaveBeenCalledOnce();
	});
});
