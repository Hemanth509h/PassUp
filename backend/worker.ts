import { handleAsNodeRequest } from "cloudflare:node";
import { DurableObject } from "cloudflare:workers";

const PORT = 8080;
const IDLE_DISCONNECT_MS = 60_000;

let started: Promise<void> | undefined;

/**
 * Load the app on the first request. The MongoDB driver generates random bytes
 * while loading, which Workers only allow inside a request.
 */
function start(): Promise<void> {
  started ??= import("./app.js").then(({ default: app }) => {
    app.listen(PORT);
  });
  return started;
}

async function disconnect(): Promise<void> {
  const { disconnectDatabase } = await import("./config/db.js");
  await disconnectDatabase();
}

interface Env {
  API: DurableObjectNamespace<MongoApi>;
}

/**
 * Runs the Express app. A Worker cannot reuse a socket across requests, so the
 * app lives in one Durable Object, which keeps the MongoDB connection open.
 */
export class MongoApi extends DurableObject<Env> {
  private active = 0;
  private idleTimer?: ReturnType<typeof setTimeout>;

  async fetch(request: Request): Promise<Response> {
    clearTimeout(this.idleTimer);
    this.active += 1;
    try {
      await start();
      return await handleAsNodeRequest(PORT, request);
    } finally {
      this.active -= 1;
      if (this.active === 0) {
        // Close idle sockets so the object can be evicted and stops billing.
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => {
          if (this.active === 0) void disconnect().catch(() => {});
        }, IDLE_DISCONNECT_MS);
      }
    }
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return env.API.get(env.API.idFromName("main")).fetch(request);
  },
};
