// Loaded only by the local QA runner. The app's production TLS settings stay in effect elsewhere.
// CommonJS preload so Next and its worker use the same pg export.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pg = require("pg");
const { Pool } = pg;
const LocalPool = class extends Pool {
  constructor(options) {
    const url = new URL(options.connectionString);
    if (process.env.MOADAL_LOCAL_QA !== "1" || url.hostname !== "127.0.0.1" ||
        url.port !== process.env.MOADAL_QA_DB_PORT) {
      throw new Error("QA database must be the isolated loopback fixture.");
    }
    super({ ...options, ssl: false });
  }
};
if (process.env.MOADAL_LOCAL_QA !== "1") throw new Error("Local QA only.");
pg.Pool = LocalPool;

const originalFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.hostname === "api.pwnedpasswords.com") {
    return Promise.resolve(new Response("", { status: 200 }));
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    return Promise.reject(new Error("External fetch disabled in local QA."));
  }
  return originalFetch(input, options);
};
