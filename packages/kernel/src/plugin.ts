import type { AnyDomainObject } from "./domain-object";
import type { AnyExtensionPoint } from "./extension-point";
import type { ObjectTypeDefinition } from "./object-type";
import type { PluginSdk } from "./sdk";

/**
 * A plugin entry for one process.
 *
 * - `register(sdk)` (main & renderer): fast wiring before the window opens —
 *   provide domain objects, bind contributions, register commands. Budgeted;
 *   no slow I/O. Everything registered via `sdk` (including `sdk.onDispose`) is
 *   disposed automatically when the plugin deactivates or fails to register.
 * - `start?(sdk)` (main only): non-blocking async startup work after
 *   registration and `environmentReady` settle (watchers, local servers, disk
 *   sync, network clients). Ignored in renderers.
 * - `stop?()` (main only): graceful shutdown awaited in reverse plugin
 *   dependency order (3 s per-plugin timeout) while dependencies' domain objects
 *   are still alive, before scope disposal. Ignored in renderers.
 */
export interface PluginEntry {
	register(sdk: PluginSdk): void | Promise<void>;
	start?(sdk: PluginSdk): void | Promise<void>;
	stop?(): void | Promise<void>;
}

export function definePlugin(entry: PluginEntry): PluginEntry {
	return entry;
}

/** Definitions from a plugin's contracts, available without activating it. */
export interface PluginDefinitions {
	readonly extensionPoints?: readonly AnyExtensionPoint[];
	readonly domainObjects?: readonly AnyDomainObject[];
	readonly objectTypes?: readonly ObjectTypeDefinition[];
}

/**
 * The request a window makes to main before its kernel starts: the local
 * plugins main loaded this launch, which the window loads too so both
 * kernels run the same set.
 */
export const EXTERNAL_PLUGINS_CHANNEL = "kernel:external-plugins";

/** One local plugin as a window loads it: same-origin URLs of its modules. */
export interface WindowExternalPlugin {
	readonly manifest: unknown;
	/** Module exporting its `definitions`. */
	readonly contracts?: string;
	/** Module default-exporting its window entry. */
	readonly web?: string;
}

export interface PluginRegistration {
	readonly manifest: unknown;
	readonly definitions?: PluginDefinitions;
	/** This process's entry; absent when the plugin has nothing to run here. */
	readonly entry?: PluginEntry;
	readonly source?: "bundled" | "external";
}
