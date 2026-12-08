import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
	KernelDaemon,
	KernelFlags,
	KernelFlagSource,
	KernelIdentityProvider,
	KernelLinkedAccount,
	type AccountInput,
	type FlagSource,
	type FlagValue,
	type IdentityState,
} from "../builtins";
import { defineDomainObject } from "../domain-object";
import type { PluginRegistration } from "../plugin";
import { testPlugin } from "../test-fixtures";
import { createTestHost, createTestKernelPair } from "../testing";
import { createMainKernel, type MainKernelHost } from "./main-kernel";

/** A flag source whose values the test sets; null until it has answered. */
function fakeSource(initial: Record<string, FlagValue> | null = null) {
	let values = initial;
	const listeners = new Set<() => void>();
	const identities: IdentityState[] = [];
	const source: FlagSource = {
		values: () => values,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		identify: (identity) => void identities.push(identity),
	};
	return {
		source,
		identities,
		set(next: Record<string, FlagValue>) {
			values = next;
			for (const listener of listeners) listener();
		},
	};
}

function declaring(id: string, flags: Record<string, unknown>[], extra = {}): PluginRegistration {
	return testPlugin(id, {
		manifest: { contributes: { extensions: { "kernel/flag": flags } }, ...extra },
		entry: { register: () => {} },
	});
}

function sourcePlugin(source: FlagSource): PluginRegistration {
	return testPlugin("acme.flags", {
		manifest: { contributes: { extensions: { "kernel/flag-source": [{ id: "remote" }] } } },
		entry: { register: (sdk) => void sdk.extensions.implement(KernelFlagSource, "remote", source) },
	});
}

async function boot(registrations: PluginRegistration[], host: Partial<MainKernelHost> = {}) {
	const kernel = createMainKernel({ registrations, host: createTestHost(host) });
	await kernel.start();
	await kernel.flush();
	return { kernel, flags: kernel.kernelSdk.domainObjects.get(KernelFlags)! };
}

const BOARD = { id: "board", description: "The workspace board." };

describe("kernel/flags", () => {
	it("gives every declared flag its default, ready at once without a flag source", async () => {
		const { kernel, flags } = await boot([
			declaring("acme.board", [BOARD, { id: "limit", description: "Max", default: 3 }]),
		]);

		expect(flags.getState()).toEqual({
			ready: true,
			flags: {
				board: {
					value: false,
					default: false,
					description: "The workspace board.",
					pluginId: "acme.board",
					origin: "default",
				},
				limit: {
					value: 3,
					default: 3,
					description: "Max",
					pluginId: "acme.board",
					origin: "default",
				},
			},
		});
		expect(flags.lookup("limit")).toMatchObject({ value: 3 });
		expect(kernel.contextKeys.get("kernel/flag:board")).toBe(false);
	});

	it("takes declared flags' values from the flag source once it answers", async () => {
		const remote = fakeSource();
		const { kernel, flags } = await boot([
			declaring("acme.board", [BOARD]),
			sourcePlugin(remote.source),
		]);
		const changed = vi.fn();
		flags.on("changed", changed);

		expect(flags.getState().ready).toBe(false);

		remote.set({ board: true, undeclared: true });

		expect(flags.getState().ready).toBe(true);
		expect(flags.lookup("board")).toMatchObject({ value: true, origin: "source" });
		expect(flags.lookup("undeclared")).toBeNull();
		expect(kernel.contextKeys.get("kernel/flag:board")).toBe(true);
		expect(changed).toHaveBeenCalledWith({ ids: ["board"] });

		remote.set({});
		expect(flags.lookup("board")).toMatchObject({ value: false, origin: "default" });
		expect(kernel.contextKeys.get("kernel/flag:board")).toBe(false);
	});

	it("asks the flag source to evaluate for the identity, and again when it changes", async () => {
		const remote = fakeSource({});
		let account: AccountInput | null = null;
		const listeners = new Set<() => void>();
		const identityPlugin = testPlugin("acme.account", {
			manifest: { contributes: { extensions: { "kernel/identity-provider": [{ id: "me" }] } } },
			entry: {
				register: (sdk) =>
					void sdk.extensions.implement(KernelIdentityProvider, "me", {
						current: () => account,
						subscribe: (listener) => {
							listeners.add(listener);
							return () => listeners.delete(listener);
						},
					}),
			},
		});
		await boot([identityPlugin, sourcePlugin(remote.source)]);

		account = { id: "u1" };
		for (const listener of listeners) listener();

		expect(remote.identities.map((identity) => identity.primary?.id ?? null)).toEqual([null, "u1"]);
	});

	it("lets the host's overrides win over the flag source", async () => {
		const remote = fakeSource({ board: false });
		const { flags } = await boot([declaring("acme.board", [BOARD]), sourcePlugin(remote.source)], {
			flagOverrides: { board: true },
		});

		expect(flags.lookup("board")).toMatchObject({ value: true, origin: "override" });
	});

	it("keeps the first declaration of a flag id", async () => {
		const warn = vi.fn();
		const kernel = createMainKernel({
			registrations: [
				declaring("acme.first", [BOARD]),
				declaring("acme.second", [{ id: "board", description: "Again", default: true }]),
			],
			host: createTestHost(),
			logger: { debug() {}, info() {}, warn, error() {} },
		});
		await kernel.start();

		expect(kernel.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			pluginId: "acme.first",
			value: false,
		});
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('"board"'));
	});

	it("starts a plugin behind its own flag once the flag source turns it on", async () => {
		const remote = fakeSource();
		const activate = vi.fn();
		const gated = testPlugin("acme.developer", {
			manifest: {
				when: { all: ["kernel/flag:developer"] },
				contributes: {
					extensions: { "kernel/flag": [{ id: "developer", description: "Developer tools." }] },
				},
			},
			entry: { register: activate },
		});
		const { kernel } = await boot([gated, sourcePlugin(remote.source)]);
		expect(kernel.pluginState("acme.developer")).toBe("inactive");

		remote.set({ developer: true });
		await kernel.flush();

		expect(kernel.pluginState("acme.developer")).toBe("active");
		expect(activate).toHaveBeenCalledTimes(1);
	});

	it("mirrors flags and their context keys to windows", async () => {
		const remote = fakeSource({ board: true });
		const { renderer } = await createTestKernelPair({
			main: [declaring("acme.board", [BOARD]), sourcePlugin(remote.source)],
			renderer: [],
		});

		expect(renderer.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			value: true,
		});
		expect(renderer.contextKeys.get("kernel/flag:board")).toBe(true);
	});

	it("waits until every initial plugin activates before identifying, without blocking start", async () => {
		const observed: string[] = [];
		let releaseIdentify!: () => void;
		const remote = fakeSource();
		const source: FlagSource = {
			...remote.source,
			identify: (identity) => {
				observed.push(
					`identify:${identity.primary?.id ?? "none"}:${identity.linked.map((a) => a.id).join(",")}`,
				);
				return new Promise<void>((resolve) => {
					releaseIdentify = resolve;
				});
			},
		};
		const linkedPlugin = testPlugin("acme.linked", {
			manifest: {
				contributes: { extensions: { "kernel/linked-account": [{ id: "extra" }] } },
			},
			entry: {
				register: (sdk) => {
					observed.push("linked:activate");
					sdk.extensions.implement(KernelLinkedAccount, "extra", {
						current: () => ({ id: "linked-1" }),
						subscribe: () => () => {},
					});
				},
			},
		});

		const kernel = createMainKernel({
			registrations: [sourcePlugin(source), linkedPlugin],
			host: createTestHost(),
		});
		await kernel.start();

		expect(observed).toEqual(["linked:activate", "identify:none:linked-1"]);
		releaseIdentify();
	});

	it("waits for environmentReady before identifying so shell proxy env vars are loaded first", async () => {
		let releaseEnv!: () => void;
		const environmentReady = new Promise<void>((resolve) => {
			releaseEnv = resolve;
		});
		const remote = fakeSource();
		const kernel = createMainKernel({
			registrations: [sourcePlugin(remote.source)],
			host: createTestHost(),
		});
		await kernel.start({ environmentReady });

		expect(remote.identities).toHaveLength(0);

		releaseEnv();
		await vi.waitFor(() => expect(remote.identities).toHaveLength(1));
	});
});

describe("flag source lifecycle and fallback", () => {
	it("keeps the active flag source alive through service and dependent plugin stops until its owning plugin stops", async () => {
		const order: string[] = [];
		const remote = fakeSource({ board: true });
		const dispose = vi.fn(async () => {
			order.push("flags stopped");
		});
		const FlagAnchor = defineDomainObject({
			id: "acme.flags/store",
			home: "main",
			state: z.object({}),
		});
		// Register worker before flags to prove dependency order (not registration order) governs stop().
		const kernel = createMainKernel({
			registrations: [
				declaring("acme.board", [BOARD]),
				testPlugin("acme.worker", {
					manifest: {
						requires: { "acme.flags/store": "optional" },
						contributes: {
							extensions: {
								"kernel/daemon": [{ id: "sync", title: "Sync", startOn: "activation" }],
							},
						},
					},
					entry: {
						register: (sdk) =>
							void sdk.extensions.implement(KernelDaemon, "sync", {
								start: () => {},
								stop: () => {
									order.push(
										`daemon stopped (board=${sdk.domainObjects.get(KernelFlags)?.getState().flags["board"]?.value})`,
									);
								},
							}),
						stop: () => {
							order.push(
								`worker stopped (board=${kernel.sdkFor("acme.worker").domainObjects.get(KernelFlags)?.getState().flags["board"]?.value})`,
							);
						},
					},
				}),
				testPlugin("acme.flags", {
					manifest: {
						domainObjects: [{ id: "store", home: "main" }],
						contributes: { extensions: { "kernel/flag-source": [{ id: "remote" }] } },
					},
					definitions: { domainObjects: [FlagAnchor] },
					entry: {
						register: (sdk) => {
							sdk.extensions.implement(KernelFlagSource, "remote", remote.source);
						},
						stop: dispose,
					},
				}),
			],
			host: createTestHost(),
		});
		await kernel.start();
		await kernel.windowShown();

		await kernel.stop();

		expect(dispose).toHaveBeenCalledOnce();
		expect(order).toEqual([
			"daemon stopped (board=true)",
			"worker stopped (board=true)",
			"flags stopped",
		]);
	});

	it("keeps a shadowed winner alive for fallback when a higher-priority source unbinds or its when turns off", async () => {
		const first = fakeSource({ board: false });
		const firstStop = vi.fn();
		const second = fakeSource({ board: true });
		const secondStop = vi.fn();

		const kernel = createMainKernel({
			registrations: [
				declaring("acme.board", [BOARD], {
					contextKeys: [{ id: "swap", scope: "global", description: "Swap flag source." }],
				}),
				testPlugin("acme.flags", {
					manifest: { contributes: { extensions: { "kernel/flag-source": [{ id: "remote" }] } } },
					entry: {
						register: (sdk) =>
							void sdk.extensions.implement(KernelFlagSource, "remote", first.source),
						stop: firstStop,
					},
				}),
				testPlugin("acme.override", {
					manifest: {
						when: { all: ["acme.board/swap"] },
						contributes: {
							extensions: { "kernel/flag-source": [{ id: "alt", priority: 100 }] },
						},
					},
					entry: {
						register: (sdk) => {
							sdk.extensions.implement(KernelFlagSource, "alt", second.source);
						},
						stop: secondStop,
					},
				}),
			],
			host: createTestHost(),
		});
		await kernel.start();
		expect(first.identities).toHaveLength(1);

		kernel.sdkFor("acme.board").context.set("swap", true);
		await kernel.flush();

		expect(firstStop).not.toHaveBeenCalled();
		expect(second.identities).toHaveLength(1);
		expect(kernel.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			value: true,
		});

		// Turning the shadowing plugin's `when` off stops it and falls back to the still-alive first source.
		kernel.sdkFor("acme.board").context.set("swap", false);
		await kernel.flush();
		expect(secondStop).toHaveBeenCalledOnce();
		expect(first.identities).toHaveLength(2);
		expect(kernel.kernelSdk.domainObjects.get(KernelFlags)!.lookup("board")).toMatchObject({
			value: false,
		});

		await kernel.stop();
		expect(firstStop).toHaveBeenCalledOnce();
		expect(secondStop).toHaveBeenCalledOnce();
	});

	it("does not call a bespoke dispose method on a flag source", async () => {
		const remote = fakeSource({ board: true });
		const legacyDispose = vi.fn();
		const kernel = createMainKernel({
			registrations: [
				declaring("acme.board", [BOARD]),
				sourcePlugin({ ...remote.source, dispose: legacyDispose } as FlagSource),
			],
			host: createTestHost(),
		});
		await kernel.start();

		await kernel.stop();

		expect(legacyDispose).not.toHaveBeenCalled();
	});
});
