import {
	createOpenCodeThreadState,
	reduceOpenCodeThreadState,
	type OpenCodeThreadState,
} from "@assistant-ui/react-opencode";
import { describe, expect, it } from "vitest";

/*
 * Turn errors in the pnpm patch (plugins/chat/patches/
 * @assistant-ui__react-opencode@0.2.17.patch): a `session.error` (or a
 * refused prompt) ends the turn the client started, even when Kilo never
 * sends the idle that would. A turn the server reported is not kept here —
 * the main process records it as the chat's lastError — while a send that
 * never reached the server is kept as `turnError` for the transcript.
 */

const started = () =>
	reduceOpenCodeThreadState(createOpenCodeThreadState("ses_1"), { type: "run.started" });

const isRunning = (state: OpenCodeThreadState) =>
	state.runState.type === "streaming" || state.sessionStatus?.type === "busy";

const refusedSend = (error: unknown) => {
	const pending = {
		clientId: "c1",
		createdAt: 1,
		parts: [],
		contentText: "Hi",
		status: "pending",
	} as never;
	const queued = reduceOpenCodeThreadState(started(), { type: "local.message.queued", pending });
	return reduceOpenCodeThreadState(queued, { type: "local.message.failed", clientId: "c1", error });
};

describe("a send the server refused", () => {
	it("stops running and keeps the error, even through an idle", () => {
		const error = new Error("The model is overloaded");

		const failed = refusedSend(error);
		const idle = reduceOpenCodeThreadState(failed, { type: "session.idle", sessionId: "ses_1" });

		expect(isRunning(failed)).toBe(false);
		expect(idle.turnError).toEqual({ error });
	});

	it.each([
		["this client sends the next prompt", { type: "run.started" }],
		["the server starts a turn", { type: "session.status", status: { type: "busy" } }],
	] as const)("forgets the error when %s", (_when, event) => {
		const failed = refusedSend(new Error("The model is overloaded"));

		const next = reduceOpenCodeThreadState(failed, event as never);

		expect(next.turnError).toBeUndefined();
		expect(isRunning(next)).toBe(true);
	});
});
