// Match Next's Node bootstrap before loading its actual AsyncLocalStorage stores.
import "next/dist/server/node-environment-baseline";
import { createWorkStore } from "next/dist/server/async-storage/work-store";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";

/** Exercise the installed after() implementation with a controlled response-close event. */
export function afterFixture() {
  const pending: Promise<unknown>[] = [];
  const errors: unknown[] = [];
  let onClose: (() => void) | undefined;
  const store = createWorkStore({
    page: "/api/inspect/route", buildId: "offline-after-test", previouslyRevalidatedTags: [],
    renderOpts: {
      supportsDynamicResponse: true,
      experimental: { isRoutePPREnabled: false, cacheComponents: false, authInterrupts: false },
      waitUntil: promise => { pending.push(promise); },
      onClose: callback => { onClose = callback; },
      onAfterTaskError: error => { errors.push(error); }
    }
  });
  return {
    run<T>(work: () => T): T { return workAsyncStorage.run(store, work); },
    pendingTasks: () => pending.length,
    async close() {
      onClose?.(); await Promise.all(pending);
      if (errors.length) throw new AggregateError(errors, "Next after() task failed in the offline lifecycle");
    }
  };
}
