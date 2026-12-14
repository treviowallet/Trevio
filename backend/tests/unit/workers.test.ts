import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyWorkerSecret } from "../../src/modules/workers/routes.js";
import { RoundDeadline } from "../../src/modules/workers/deadline.js";
import { testEnvironment } from "../support/environment.js";

test("worker authenticates only configured secret, rejecting missing/invalid/user JWT credentials", () => {
  const secret = testEnvironment.WORKER_SECRET;
  verifyWorkerSecret(`Bearer ${secret}`, secret);
  for (const authorization of [
    undefined,
    "Bearer wrong",
    "Bearer eyJ.user.jwt",
    "Basic test",
    `Bearer ${secret} extra`,
  ])
    assert.throws(() => verifyWorkerSecret(authorization, secret), {
      code: "WORKER_ACCESS_DENIED",
    });
  for (const configured of [undefined, "", "short"])
    assert.throws(() => verifyWorkerSecret(`Bearer ${secret}`, configured), {
      code: "WORKER_ACCESS_DENIED",
    });
});

test("round deadline uses monotonic fake clock and awaits cancellation cleanup without detached work", async () => {
  let now = 1000;
  const deadline = new RoundDeadline(1000, () => now);
  assert(deadline.canStart());
  await deadline.run(async (signal) => {
    signal.throwIfAborted();
    now += 300;
  });
  assert.equal(deadline.canStart(), false);
  let finished = false;
  await assert.rejects(
    deadline.run(
      (signal) =>
        new Promise((resolve, reject) => {
          const guard = setTimeout(() => reject(new Error("did not cancel")), 1000);
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(guard);
              finished = true;
              reject(new Error("cancelled and closed"));
            },
            { once: true },
          );
        }),
      10,
    ),
    /cancelled and closed/,
  );
  assert(finished);
});
