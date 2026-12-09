import type { StartedWorkSessionGroup, WorkSession } from "../../contracts";

/**
 * A group the New Session page created, as its starter is given it: members
 * the starter couldn't use are deleted with their copies, and `finish` opens
 * the first one left and lets the page take input again, once.
 */
export function startedGroup(input: {
	readonly group: readonly WorkSession[];
	readonly remove: (workSessionId: string) => Promise<unknown>;
	readonly open: (workSessionId: string) => Promise<unknown>;
	/** Lets the New Session page take input again. */
	readonly release: () => void;
}): StartedWorkSessionGroup {
	const discarded = new Set<string>();
	let finished = false;
	return {
		groupId: input.group[0]?.groupId ?? "",
		workSessions: input.group.map(({ id, directory, workspaceId, branch }) => ({
			workSessionId: id,
			directory,
			workspaceId,
			branch,
		})),
		discard: async (workSessionId) => {
			if (discarded.has(workSessionId) || !input.group.some(({ id }) => id === workSessionId))
				return;
			discarded.add(workSessionId);
			try {
				await input.remove(workSessionId);
			} catch (error) {
				discarded.delete(workSessionId);
				throw error;
			}
		},
		finish: async ({ open = true } = {}) => {
			if (finished) return;
			finished = true;
			const first = input.group.find(({ id }) => !discarded.has(id));
			try {
				if (open && first) await input.open(first.id);
			} finally {
				input.release();
			}
		},
	};
}
