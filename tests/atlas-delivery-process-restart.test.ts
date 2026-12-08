import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("retains delivery continuity across distinct fixture worker processes", () => {
  const script = fileURLToPath(new URL("./fixtures/durable-delivery-proof.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script], { encoding: "utf8", timeout: 30000 });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("PASS: separate processes");
  expect(result.stdout).toContain("PASS: persistent fixture cannot activate production");
  expect(result.stdout).toContain("PASS: abrupt exit");
  expect(result.stdout).toContain("PASS: corrupt state");
}, 35000);
