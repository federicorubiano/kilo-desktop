import { describe, expect, it } from "vitest";

import type { WorkSession } from "../../contracts";
import { startedGroup } from "./started-group";

function member(id: string, name: string): WorkSession {
	return {
		id,
		title: "New session",
		titleSource: "default",
		pinned: false,
		archived: false,
		archiveChangedAt: 0,
		workspaceId: "w1",
		branch: `kilo/${name}`,
		directory: `/projects/app/.kilo/worktrees/${name}`,
		chatIds: [],
		createdAt: 0,
		updatedAt: 0,
		isolation: "new-copy",
		copyCreated: true,
		groupId: "wgrp_1",
	};
}

function start(options: { failOpen?: boolean } = {}) {
	const log: string[] = [];
	const group = startedGroup({
		group: [member("wses_1", "brave-fox"), member("wses_2", "calm-owl")],
		remove: async (id) => {
			log.push(`remove ${id}`);
		},
		open: async (id) => {
			log.push(`open ${id}`);
			if (options.failOpen) throw new Error("window closed");
		},
		release: () => log.push("release"),
	});
	return { group, log };
}

describe("a started group of work sessions", () => {
	it("lists its members in order, each with its own copy", () => {
		const { group } = start();

		expect(group.groupId).toBe("wgrp_1");
		expect(group.workSessions).toEqual([
			{
				workSessionId: "wses_1",
				directory: "/projects/app/.kilo/worktrees/brave-fox",
				workspaceId: "w1",
				branch: "kilo/brave-fox",
			},
			{
				workSessionId: "wses_2",
				directory: "/projects/app/.kilo/worktrees/calm-owl",
				workspaceId: "w1",
				branch: "kilo/calm-owl",
			},
		]);
	});

	it("opens the first member and releases the page when it finishes, once", async () => {
		const { group, log } = start();

		await group.finish();
		await group.finish();

		expect(log).toEqual(["open wses_1", "release"]);
	});

	it("releases the launcher without changing the current session when asked", async () => {
		const { group, log } = start();
		await group.finish({ open: false });
		await group.finish();
		expect(log).toEqual(["release"]);
	});

	it("opens the first member left after one was discarded", async () => {
		const { group, log } = start();

		await group.discard("wses_1");
		await group.discard("wses_1");
		await group.finish();

		expect(log).toEqual(["remove wses_1", "open wses_2", "release"]);
	});

	it("releases the page without opening anything when every member was discarded", async () => {
		const { group, log } = start();

		await group.discard("wses_1");
		await group.discard("wses_2");
		await group.finish();

		expect(log).toEqual(["remove wses_1", "remove wses_2", "release"]);
	});

	it("releases the page even when the member can't be opened", async () => {
		const { group, log } = start({ failOpen: true });

		await expect(group.finish()).rejects.toThrow("window closed");

		expect(log).toEqual(["open wses_1", "release"]);
	});
});
