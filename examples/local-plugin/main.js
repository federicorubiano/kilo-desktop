// Runs in Electron's main process with the app's privileges.
import { definePlugin, mainHost } from "@kilo-desktop/kernel";

import { Counter } from "./contracts.js";

export default definePlugin({
	register(sdk) {
		sdk.domainObjects.provide(Counter, (ctx) => {
			const store = mainHost(ctx).storage.kv({ namespace: "counter", defaults: { count: 0 } });
			return {
				initialState: { count: store.get("count") },
				methods: {
					increment: () => {
						const count = ctx.state.count + 1;
						store.set({ count });
						ctx.setState({ count });
						return count;
					},
				},
			};
		});
	},
});
