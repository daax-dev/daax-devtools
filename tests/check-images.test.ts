import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "..", "scripts", "check-images.sh");

const plan = (...files: string[]) => {
  const { exitCode, stdout } = Bun.spawnSync(["bash", SCRIPT, "--plan"], {
    stdin: new TextEncoder().encode(files.map((file) => `${file}\n`).join("")),
  });
  expect(exitCode).toBe(0);
  return stdout.toString().split("\n").filter(Boolean);
};

describe("images built for a pull request", () => {
  test("a changed parent also builds every image made from it", () => {
    expect(plan("devcontainer/Dockerfile.base")).toEqual(["base", "core", "agents", "flowspec", "gsd", "openspec"]);
    expect(plan("devcontainer/Dockerfile.core")).toEqual(["core", "flowspec", "gsd", "openspec"]);
  });

  test("a change to an image without children builds only that image", () => {
    expect(plan("devcontainer/Dockerfile")).toEqual(["agents"]);
    for (const name of ["flowspec", "gsd", "openspec", "code-server"]) {
      expect(plan(`devcontainer/Dockerfile.${name}`)).toEqual([name]);
    }
  });

  test("a shared script builds every image that copies it, parents first", () => {
    expect(plan("devcontainer/install-herdr.sh")).toEqual([
      "core", "agents", "flowspec", "gsd", "openspec", "code-server",
    ]);
    expect(plan("devcontainer/verify-clis.sh")).toEqual([
      "base", "core", "agents", "flowspec", "gsd", "openspec", "code-server",
    ]);
  });

  test("a change to the check itself builds everything it can build", () => {
    for (const file of ["scripts/check-images.sh", ".github/workflows/devcontainer-check.yml"]) {
      expect(plan(file)).toEqual(["base", "core", "agents", "flowspec", "gsd", "openspec", "code-server"]);
    }
  });

  test("several changes build each image once", () => {
    expect(plan("devcontainer/Dockerfile", "devcontainer/Dockerfile.gsd", "devcontainer/Dockerfile")).toEqual([
      "agents", "gsd",
    ]);
  });

  test("lean and documentation build nothing", () => {
    expect(plan("devcontainer/lean/Dockerfile", "devcontainer/README.md", "README.md")).toEqual([]);
  });
});
