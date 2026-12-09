import type {
	WorkSession,
	WorkSessionMenuItem,
} from "@kilo-desktop/plugin-work-sessions/contracts";

import { BOARD_TELEMETRY_EVENTS, findSessionPlacement } from "../contracts";
import { boardStore } from "./board-store";
import { track } from "./telemetry";

const placementOf = (session: WorkSession) =>
	findSessionPlacement(boardStore().snapshot(), session.id);

const COMPARISON_CHOICE_PREFIX = "comparison:";

/** kilo.work-sessions/work-session-menu items: the session's place on the board. */
export function createBoardMenuItems(
	getSessions: () => readonly WorkSession[],
): Readonly<Record<string, WorkSessionMenuItem>> {
	const unplacedComparison = (session: WorkSession) => {
		if (!session.groupId || session.archived) return null;
		const siblings = getSessions().filter(
			(sibling) => sibling.groupId === session.groupId && !sibling.archived,
		);
		if (siblings.length < 2) return null;
		const unplaced = siblings.filter((sibling) => !placementOf(sibling));
		if (unplaced.length === 0) return null;
		return { unplaced, partial: unplaced.length < siblings.length };
	};
	const choices = (session: WorkSession) => {
		const placement = placementOf(session);
		const comparison = unplacedComparison(session);
		const { columns } = boardStore().snapshot();
		return [
			...columns.map((column) => ({
				id: column.id,
				title: column.label,
				checked: column.id === placement?.columnId,
			})),
			...(comparison
				? columns.map((column) => ({
						id: `${COMPARISON_CHOICE_PREFIX}${column.id}`,
						title: `Add ${comparison.partial ? "remaining runs" : "comparison"} to ${column.label}`,
					}))
				: []),
		];
	};
	const run = (session: WorkSession, choiceId?: string) => {
		const { columns } = boardStore().snapshot();
		const addComparison = choiceId?.startsWith(COMPARISON_CHOICE_PREFIX) ?? false;
		const target = addComparison ? choiceId?.slice(COMPARISON_CHOICE_PREFIX.length) : choiceId;
		const column = target ? columns.find((candidate) => candidate.id === target) : columns[0];
		if (!column) return;
		const toPlace = addComparison ? (unplacedComparison(session)?.unplaced ?? []) : [session];
		for (const member of toPlace) {
			boardStore().place(member.id, column.id);
			track(BOARD_TELEMETRY_EVENTS.placed, { source: "menu" });
		}
	};
	return {
		"add-to-board": {
			appliesTo: (session) => boardStore().available() && !placementOf(session),
			choices,
			run,
		},
		"move-on-board": {
			appliesTo: (session) => boardStore().available() && Boolean(placementOf(session)),
			choices,
			run,
		},
		"remove-from-board": {
			appliesTo: (session) => boardStore().available() && Boolean(placementOf(session)),
			run: (session) => boardStore().remove(session.id),
		},
	};
}
