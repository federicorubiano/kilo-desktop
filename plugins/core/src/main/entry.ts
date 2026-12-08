import {
	definePlugin,
	type KernelLogger,
	type PluginEntry,
	type PluginSdk,
} from "@kilo-desktop/kernel";

import { activateAccount, type AccountOptions } from "./account";
import { activateAgent, type AgentLifecycle, type AgentOptions } from "./agent";
import { activateFlags, type FlagsLifecycle, type FlagsOptions } from "./flags";
import { activateModels, type ModelsOptions } from "./models/models";
import { activateTelemetry, type TelemetryLifecycle, type TelemetryOptions } from "./telemetry";
import { activateWorkStyle, type WorkStyleOptions } from "./work-style";

/** Each area's dependencies, built per activation (real ones in production, fakes in tests). */
export interface CoreMainOptions {
	readonly account: (sdk: PluginSdk) => AccountOptions;
	readonly agent: (sdk: PluginSdk) => AgentOptions;
	readonly models: (sdk: PluginSdk) => ModelsOptions;
	readonly workStyle: (sdk: PluginSdk) => WorkStyleOptions;
	readonly flags: (sdk: PluginSdk) => FlagsOptions;
	readonly telemetry: (sdk: PluginSdk) => TelemetryOptions;
}

/**
 * kilo.core in main, composed from independent areas that meet only through
 * kilo.core's own domain objects. The order matters only at activation: the
 * account follows `kilo.core/server` as it appears; the agent adopts its
 * predecessor's folder and provides the server before the models and
 * work-style areas use it; flags and telemetry plug into the kernel last.
 * On shutdown, `kilo.core` stops last in reverse plugin dependency order:
 * agent teardown finishes first so any final events are delivered before
 * LaunchDarkly closes and PostHog flushes.
 */
export function createCoreMainEntry(options: CoreMainOptions): PluginEntry {
	let agent: AgentLifecycle | undefined;
	let flags: FlagsLifecycle | undefined;
	let telemetry: TelemetryLifecycle | undefined;
	let logger: KernelLogger | undefined;
	return definePlugin({
		async register(sdk) {
			logger = sdk.logger;
			activateAccount(sdk, options.account(sdk));
			agent = await activateAgent(sdk, options.agent(sdk));
			await activateModels(sdk, options.models(sdk));
			activateWorkStyle(sdk, options.workStyle(sdk));
			flags = activateFlags(sdk, options.flags(sdk));
			telemetry = activateTelemetry(sdk, options.telemetry(sdk));
		},
		async start() {
			await agent?.start();
		},
		async stop() {
			const currentAgent = agent;
			const currentFlags = flags;
			const currentTelemetry = telemetry;
			const currentLogger = logger;
			agent = undefined;
			flags = undefined;
			telemetry = undefined;
			logger = undefined;

			// Stop agent before flags/telemetry so final agent/plugin events are captured before flushing.
			for (const [label, fn] of [
				["agent", () => currentAgent?.stop()],
				["feature flags", () => currentFlags?.stop()],
				["telemetry", () => currentTelemetry?.stop()],
			] as const) {
				try {
					// react-doctor-disable-next-line react-doctor/async-await-in-loop
					await fn();
				} catch (error) {
					currentLogger?.error(`Failed to stop ${label}`, error);
				}
			}
		},
	});
}
