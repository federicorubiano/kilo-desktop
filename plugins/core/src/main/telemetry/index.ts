import {
	KernelApp,
	KernelTelemetry,
	KernelTelemetrySink,
	type PluginSdk,
	type TelemetryEnvelope,
} from "@kilo-desktop/kernel";

import type { TelemetryEntry, TelemetryProvider } from "./types";
import { calculatePeriodId } from "./utils";

export type { TelemetryProvider } from "./types";

export interface TelemetryOptions {
	readonly createProvider: (config: { readonly appVersion: string }) => TelemetryProvider;
	/** Identifies this run of the app in every event; random by default. */
	readonly appRunId?: string;
}

export interface TelemetryLifecycle {
	stop(): Promise<void>;
}

/**
 * The telemetry area: PostHog as a `kernel/telemetry-sink` (`posthog`). The
 * kernel already applied consent and declaration and built the envelope;
 * this area adds what PostHog reports with every event (installation and
 * run ids, the signed-in email and cohort, whether this is an Anaconda
 * employee, environment and app version). `kilo.core`'s `stop()` flushes and
 * closes PostHog last at quit, after every other plugin has stopped.
 * "Desktop Initialized" is reported once the window is shown
 * (`kernel/app` reaching `started`).
 */
export function activateTelemetry(sdk: PluginSdk, options: TelemetryOptions): TelemetryLifecycle {
	const appRunId = options.appRunId ?? crypto.randomUUID();
	const appVersion = sdk.domainObjects.get(KernelApp)?.getState().version ?? "0.0.0";
	const provider = options.createProvider({ appVersion });

	let reported = false;
	let reportIfReady: (() => void) | undefined;

	sdk.extensions.implementWith(KernelTelemetrySink, "posthog", (ctx) => {
		let stop: (() => void) | undefined;
		const reportInitialized = () => {
			if (reported) return;
			reported = true;
			stop?.();
			stop = undefined;
			void ctx.domainObjects
				.get(KernelTelemetry)
				?.methods.track({
					event: "desktop-initialized",
					data: { timestamp: Date.now(), version: appVersion, platform: process.platform },
				})
				.catch(() => undefined);
		};
		const app = ctx.domainObjects.get(KernelApp);
		if (app && app.getState().phase !== "starting") {
			reportIfReady = reportInitialized;
		} else {
			stop = app?.on("phase-changed", ({ phase }) => phase === "started" && reportInitialized());
		}

		return {
			deliver: (envelope) => provider.track(entryFor(envelope, appRunId)),
		};
	});

	reportIfReady?.();

	let disposePromise: Promise<void> | undefined;
	const stop = () => {
		disposePromise ??= provider.dispose();
		return disposePromise;
	};
	sdk.onDispose(() => {
		if (disposePromise) return;
		void stop().catch((error: unknown) => {
			sdk.logger.error("Failed to flush telemetry", error);
		});
	});
	return { stop };
}

function entryFor(envelope: TelemetryEnvelope, appRunId: string): TelemetryEntry {
	const primary = envelope.identity.primary;
	const email = primary?.email;
	return {
		event: envelope.name,
		data: { ...envelope.data },
		installationId: envelope.installationId,
		appRunId,
		environment: envelope.environment,
		isEmployee: primary?.attributes["isEmployee"] === true,
		...(email !== undefined ? { email, cohortId: calculatePeriodId(envelope.timestamp) } : {}),
	};
}
