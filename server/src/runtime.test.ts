import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("server Docker image", () => {
  const instructions = readFileSync("Dockerfile", "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line && !line.startsWith("#"));
  const stageStarts = instructions.flatMap((line, index) =>
    /^FROM /i.test(line) ? [index] : [],
  );

  it("uses Node 24 Alpine for both stages", () => {
    expect(stageStarts.map((index) => instructions[index].split(" ")[1])).toEqual([
      "node:24-alpine",
      "node:24-alpine",
    ]);
  });

  it.each([
    ["build", 0, "RUN npm ci"],
    ["production", 1, "RUN npm ci --omit=dev"],
  ] as const)("prepares Prisma before installing %s dependencies", (_, stageIndex, install) => {
    const stage = instructions.slice(stageStarts[stageIndex], stageStarts[stageIndex + 1]);
    const installIndex = stage.indexOf(install);

    expect(installIndex).toBeGreaterThan(0);
    expect(stage.slice(0, installIndex)).toEqual(
      expect.arrayContaining(["RUN apk add --no-cache openssl", "COPY prisma ./prisma"]),
    );
  });
});
