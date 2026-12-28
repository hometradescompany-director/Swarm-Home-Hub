import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

it("imports and runs the Commons probe from compiled output", () => {
  const output = mkdtempSync(join(tmpdir(), "commons-build-"));
  try {
    execFileSync("./node_modules/.bin/tsc", ["--outDir", output], { stdio: "pipe" });
    writeFileSync(join(output, "package.json"), '{"type":"module"}');
    const entry = pathToFileURL(join(output, "src/index.js")).href;
    const result = execFileSync("node", ["--input-type=module", "-e", `
      import { probeCommonsFixture } from ${JSON.stringify(entry)};
      console.log(JSON.stringify([await probeCommonsFixture(false), await probeCommonsFixture(true)]));
    `], { encoding: "utf8" });
    expect(JSON.parse(result)).toEqual([
      { status: "unavailable" },
      { status: "verified-fixture", sourceRevision: expect.any(String) }
    ]);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}, 30000);
