import { handleApiRequest } from "./syncCore.mjs";

function createD1Adapter(d1) {
  return {
    async first(sql, params = []) {
      const stmt = params.length ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      return (await stmt.first()) ?? null;
    },
    async all(sql, params = []) {
      const stmt = params.length ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const res = await stmt.all();
      return res?.results ?? [];
    },
    async run(sql, params = []) {
      const stmt = params.length ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      return stmt.run();
    },
    async batch(statements) {
      const prepared = statements.map(({ sql, params = [] }) =>
        params.length ? d1.prepare(sql).bind(...params) : d1.prepare(sql),
      );
      return d1.batch(prepared);
    },
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const db = createD1Adapter(env.DB);
      return handleApiRequest(request, db, env.MILAH_SYNC_TOKEN, env.AUDIO);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Milah Mobile Sync Worker", { status: 200 });
  },
};
