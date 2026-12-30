// Only the Workers APIs used by worker.ts. The full @cloudflare/workers-types
// package redeclares globals that conflict with Mongoose's Node types.
declare module "cloudflare:node" {
  export function handleAsNodeRequest(
    port: number,
    request: Request,
  ): Promise<Response>;
}

declare module "cloudflare:workers" {
  export class DurableObject<Env = unknown> {
    constructor(ctx: unknown, env: Env);
    protected ctx: unknown;
    protected env: Env;
  }
}

interface DurableObjectNamespace<_T = unknown> {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}
