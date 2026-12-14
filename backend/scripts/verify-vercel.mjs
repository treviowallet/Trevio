import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";

// Native @vercel/fastify candidate order/import regex, checked against upstream
// generate-node-builder-functions.ts. No deployment or Vercel account needed.
const candidates = ["app", "index", "server", "src/app", "src/index", "src/server"];
const extensions = ["js", "cjs", "mjs", "ts", "cts", "mts"];
const matching = [];
for (const name of candidates)
  for (const extension of extensions) {
    const path = `${name}.${extension}`;
    let source;
    try {
      source = await readFile(path, "utf8");
    } catch {
      continue;
    }
    if (/(?:from|require|import)\s*(?:\(\s*)?["']fastify["']\s*(?:\))?/g.test(source))
      matching.push(path);
  }
assert.deepEqual(matching, ["src/server.ts"]);
const config = JSON.parse(await readFile("vercel.json", "utf8"));
assert.equal(config.framework, "fastify");
assert(!config.functions, "Native Fastify entrypoints must not use an unmatched functions glob");
assert(!config.outputDirectory, "Leave Output Directory unset: Vercel bundles the TS entrypoint");
await access("dist/server.js");
await access("dist/application.js");
await access("src/generated/prisma/client.ts");
console.log(
  JSON.stringify({
    status: "VERIFIED",
    entrypoint: matching[0],
    factory: "src/application.ts",
    maxDuration: "Vercel default",
    deployment: "NOT_EXECUTED",
  }),
);
