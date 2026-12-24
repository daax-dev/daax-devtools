import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const DIR = join(import.meta.dir, "..", ".github", "workflows");

type Job = { "runs-on"?: unknown; "timeout-minutes"?: unknown };

const jobs = readdirSync(DIR)
  .filter((file) => /\.ya?ml$/.test(file))
  .flatMap((file) => {
    const workflow = parse(readFileSync(join(DIR, file), "utf8")) as { jobs: Record<string, Job> };
    return Object.entries(workflow.jobs).map(([name, job]) => ({ id: `${file}:${name}`, job }));
  });

describe("workflow jobs", () => {
  test("both workflows are covered", () => {
    const files = new Set(jobs.map(({ id }) => id.split(":")[0]));
    expect([...files]).toEqual(expect.arrayContaining(["docker-publish.yml", "generate-tests.yml"]));
  });

  test("run on GitHub-hosted runners", () => {
    const others = jobs.filter(({ job }) => job["runs-on"] !== "ubuntu-latest").map(({ id }) => id);
    expect(others).toEqual([]);
  });

  test("have a timeout", () => {
    const missing = jobs.filter(({ job }) => !(Number(job["timeout-minutes"]) > 0)).map(({ id }) => id);
    expect(missing).toEqual([]);
  });

  test("changes to the files these tests check trigger them", () => {
    const { on } = parse(readFileSync(join(DIR, "generate-tests.yml"), "utf8")) as {
      on: Record<"push" | "pull_request", { paths: string[] }>;
    };
    for (const event of ["push", "pull_request"] as const) {
      expect(on[event].paths).toEqual(
        expect.arrayContaining(["devcontainer/**", "scripts/**", ".github/actions/**", ".github/workflows/**"]),
      );
    }
  });

  test("the pull request image check uses no secrets and pushes nothing", () => {
    const text = readFileSync(join(DIR, "devcontainer-check.yml"), "utf8");
    expect(text).toContain("pull_request:");
    expect(text).not.toMatch(/secrets\.|pull_request_target|--push|push: true/);
  });
});
