import { KernelFlagSource, type PluginSdk } from "@kilo-desktop/kernel";

import { LaunchDarklyFlagSource } from "./flag-source";
import type { FeatureFlagProvider } from "./types";

export type { FeatureFlagProvider } from "./types";

export interface FlagsOptions {
	/** Creates the flag backend: LaunchDarkly, or defaults only when it isn't configured. */
	readonly createProvider: () => FeatureFlagProvider;
}

export interface FlagsLifecycle {
	stop(): Promise<void>;
}

/**
 * The flags area: LaunchDarkly as the kernel's flag source (`launchdarkly`).
 * The kernel owns flag declarations, values, overrides and `kernel/flag:*`
 * context keys; it identifies the active source once plugins finish
 * activating, and `kilo.core`'s `stop()` disposes it at quit.
 */
export function activateFlags(sdk: PluginSdk, options: FlagsOptions): FlagsLifecycle {
	const source = new LaunchDarklyFlagSource({
		provider: options.createProvider(),
		logger: sdk.logger,
	});
	sdk.extensions.implement(KernelFlagSource, "launchdarkly", source);
	let stopped = false;
	const stop = async () => {
		stopped = true;
		await source.dispose();
	};
	sdk.onDispose(() => {
		if (stopped) return;
		void source.dispose().catch((error: unknown) => {
			sdk.logger.error("Failed to dispose feature flags", error);
		});
	});
	return { stop };
}
