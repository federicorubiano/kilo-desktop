import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
	KernelDaemon,
	KernelDataCollection,
	KernelTelemetry,
	KernelTelemetrySink,
	type TelemetryEnvelope,
	type TelemetrySink,
} from "../builtins";
import { defineDomainObject } from "../domain-object";
import type { PluginRegistration } from "../plugin";
import { testPlugin } from "../test-fixtures";
import { createTestHost, createTestKernelPair } from "../testing";
import type { MainKernel } from "./main-kernel";
import { createMainKernel } from "./main-kernel";

function sinkPlugin(id: string, sink: TelemetrySink): PluginRegistration {
	return testPlugin(id, {
		manifest: { contributes: { extensions: { "kernel/telemetry-sink": [{ id: "sink" }] } } },
		entry: { register: (sdk) => void sdk.extensions.implement(KernelTelemetrySink, "sink", sink) },
	});
}

function sender(id: string, events: Record<string, string>): PluginRegistration {
	return testPlugin(id, {
		manifest: {
			contributes: {
				extensions: {
					"kernel/telemetry-event": Object.entries(events).map(([event, name]) => ({
						id: event,
						name,
					})),
				},
			},
		},
		entry: { register: () => {} },
	});
}

function consent(kernel: MainKernel, allowed: boolean): void {
	kernel.kernelSdk.domainObjects.provide(KernelDataCollection, () => ({
		initialState: { choice: allowed, allowed, installationId: "install-1", environment: "stable" },
		methods: { setChoice: () => {} },
	}));
}

function recordingSink() {
	const delivered: TelemetryEnvelope[] = [];
	return {
		delivered,
		sink: { deliver: (envelope: TelemetryEnvelope) => void delivered.push(envelope) },
	};
}

async function boot(registrations: PluginRegistration[], allowed = true) {
	const kernel = createMainKernel({ registrations, host: createTestHost() });
	consent(kernel, allowed);
	await kernel.start();
	return kernel;
}

describe("kernel/telemetry", () => {
	it("delivers a declared event to every sink, describing the user", async () => {
		const first = recordingSink();
		const second = recordingSink();
		const kernel = await boot([
			sender("acme.board", { "board-opened": "Board Opened" }),
			sinkPlugin("acme.first", first.sink),
			sinkPlugin("acme.second", second.sink),
		]);

		await kernel
			.sdkFor("acme.board")
			.domainObjects.get(KernelTelemetry)!
			.methods.track({ event: "board-opened", data: { columns: 3 } });

		expect(first.delivered).toEqual([
			{
				name: "Board Opened",
				key: "acme.board/board-opened",
				pluginId: "acme.board",
				data: { columns: 3 },
				identity: { primary: null, linked: [] },
				installationId: "install-1",
				environment: "stable",
				timestamp: expect.any(Number),
			},
		]);
		expect(second.delivered).toHaveLength(1);
	});

	it("sends nothing without consent", async () => {
		const { delivered, sink } = recordingSink();
		const kernel = await boot(
			[sender("acme.board", { "board-opened": "Board Opened" }), sinkPlugin("acme.sink", sink)],
			false,
		);

		await kernel
			.sdkFor("acme.board")
			.domainObjects.get(KernelTelemetry)!
			.methods.track({ event: "board-opened" });

		expect(delivered).toEqual([]);
	});

	it("drops events the caller didn't declare, even another plugin's", async () => {
		const { delivered, sink } = recordingSink();
		const kernel = await boot([
			sender("acme.board", { "board-opened": "Board Opened" }),
			sender("acme.other", {}),
			sinkPlugin("acme.sink", sink),
		]);
		const telemetry = kernel.sdkFor("acme.other").domainObjects.get(KernelTelemetry)!;

		await telemetry.methods.track({ event: "board-opened" });
		await telemetry.methods.track({ event: "made-up" });

		expect(delivered).toEqual([]);
	});

	it("never fails the caller when a sink throws, and still delivers to the others", async () => {
		const { delivered, sink } = recordingSink();
		const error = vi.fn();
		const kernel = createMainKernel({
			registrations: [
				sender("acme.board", { "board-opened": "Board Opened" }),
				sinkPlugin("acme.broken", {
					deliver: () => {
						throw new Error("offline");
					},
				}),
				sinkPlugin("acme.sink", sink),
			],
			host: createTestHost(),
			logger: { debug() {}, info() {}, warn() {}, error },
		});
		consent(kernel, true);
		await kernel.start();

		await expect(
			kernel
				.sdkFor("acme.board")
				.domainObjects.get(KernelTelemetry)!
				.methods.track({ event: "board-opened" }),
		).resolves.toBeUndefined();
		expect(delivered).toHaveLength(1);
		expect(error).toHaveBeenCalledWith(
			expect.stringContaining("acme.broken/sink"),
			expect.anything(),
		);
	});

	it("accepts events from a plugin's window half", async () => {
		const { delivered, sink } = recordingSink();
		const board = sender("acme.board", { "board-opened": "Board Opened" });
		const { main, renderer } = await createTestKernelPair({
			main: [board, sinkPlugin("acme.sink", sink)],
			renderer: [board],
			host: createTestHost(),
		});
		consent(main, true);

		await renderer
			.sdkFor("acme.board")
			.domainObjects.get(KernelTelemetry)!
			.methods.track({ event: "board-opened" });

		expect(delivered.map((envelope) => envelope.key)).toEqual(["acme.board/board-opened"]);
	});
});

describe("telemetry delivery during quit", () => {
	it("delivers events from service stops and dependent plugin stops before the sink plugin stops", async () => {
		const order: string[] = [];
		const SinkAnchor = defineDomainObject({
			id: "acme.sink/anchor",
			home: "main",
			state: z.object({}),
		});
		const kernel = await boot([
			testPlugin("acme.board", {
				manifest: {
					requires: { "acme.sink/anchor": "optional" },
					contributes: {
						extensions: {
							"kernel/telemetry-event": [
								{ id: "daemon-closed", name: "Daemon Closed" },
								{ id: "board-closed", name: "Board Closed" },
							],
							"kernel/daemon": [{ id: "sync", title: "Sync", startOn: "activation" }],
						},
					},
				},
				entry: {
					register: (sdk) =>
						void sdk.extensions.implement(KernelDaemon, "sync", {
							start: () => {},
							stop: async () => {
								await sdk.domainObjects
									.get(KernelTelemetry)
									?.methods.track({ event: "daemon-closed" });
								order.push("daemon stopped");
							},
						}),
					stop: async () => {
						await kernel
							.sdkFor("acme.board")
							.domainObjects.get(KernelTelemetry)
							?.methods.track({ event: "board-closed" });
						order.push("board stopped");
					},
				},
			}),
			testPlugin("acme.sink", {
				manifest: {
					domainObjects: [{ id: "anchor", home: "main" }],
					contributes: { extensions: { "kernel/telemetry-sink": [{ id: "sink" }] } },
				},
				definitions: { domainObjects: [SinkAnchor] },
				entry: {
					register: (sdk) =>
						void sdk.extensions.implement(KernelTelemetrySink, "sink", {
							deliver: (envelope) => void order.push(`delivered ${envelope.name}`),
						}),
					stop: async () => void order.push("sink flushed"),
				},
			}),
		]);
		await kernel.windowShown();

		await kernel.stop();

		expect(order).toEqual([
			"delivered Daemon Closed",
			"daemon stopped",
			"delivered Board Closed",
			"board stopped",
			"sink flushed",
		]);
	});

	it("does not call a bespoke flush method on a telemetry sink", async () => {
		const legacyFlush = vi.fn(async () => {});
		const kernel = await boot([
			sinkPlugin("acme.sink", { deliver: () => {}, flush: legacyFlush } as TelemetrySink),
		]);

		await kernel.stop();

		expect(legacyFlush).not.toHaveBeenCalled();
	});
});
