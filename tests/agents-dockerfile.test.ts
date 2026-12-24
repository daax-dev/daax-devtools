import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIR = join(import.meta.dir, "..", "devcontainer");
/** A Dockerfile with its ARG defaults filled in. */
const read = (name: string) => {
  const text = readFileSync(join(DIR, name), "utf8");
  const defaults = new Map([...text.matchAll(/^ARG (\w+)=(\S+)$/gm)].map((match) => [match[1]!, match[2]!]));
  return text.replaceAll(/\$\{(\w+)\}/g, (whole, name: string) => defaults.get(name) ?? whole);
};

/** Dockerfile instructions, with comments dropped and continuation lines joined. */
const instructions = (name: string) =>
  read(name)
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n")
    .replaceAll("\\\n", " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** Shell text of the RUN that installs the AI CLIs. */
function installRun(name: string): string {
  const runs = instructions(name).filter((line) => /^RUN .*pnpm install -g .*@openai\/codex/.test(line));
  expect(runs.length).toBe(1);
  return runs[0]!.slice("RUN ".length);
}

/** Package -> version (undefined when unpinned) for every `pnpm install -g` in a Dockerfile. */
const pins = (name: string) =>
  new Map(
    [...instructions(name).join("\n").matchAll(/pnpm install -g (?:--\S+ )*(@?[^@\s]+)(?:@(\S+))?/g)].map(
      (match) => [match[1]!, match[2]] as const,
    ),
  );

const AI_CLIS = [
  "@anthropic-ai/claude-code",
  "@github/copilot",
  "@openai/codex",
  "@google/gemini-cli",
  "opencode-ai",
  "agent-browser",
  "@modelcontextprotocol/inspector",
];

describe("AI CLI install step", () => {
  let bin: string;

  beforeAll(() => {
    // A stand-in pnpm, so nothing is installed: it fails only for $FAIL_PACKAGE.
    bin = mkdtempSync(join(tmpdir(), "daax-stub-"));
    writeFileSync(
      join(bin, "pnpm"),
      '#!/bin/sh\nfor arg in "$@"; do case "$arg" in "$FAIL_PACKAGE"|"$FAIL_PACKAGE"@*) exit 1 ;; esac; done\n',
    );
    chmodSync(join(bin, "pnpm"), 0o755);
  });
  afterAll(() => rmSync(bin, { recursive: true, force: true }));

  const run = (name: string, failing: string) =>
    Bun.spawnSync(["/bin/sh", "-c", installRun(name)], {
      env: { PATH: `${bin}:/usr/bin:/bin`, PNPM_HOME: bin, FAIL_PACKAGE: failing },
    }).exitCode;

  for (const name of ["Dockerfile", "Dockerfile.core"]) {
    test(`${name}: succeeds when every install succeeds`, () => {
      expect(run(name, "none")).toBe(0);
    });
    for (const pkg of AI_CLIS) {
      test(`${name}: fails when ${pkg} fails to install`, () => {
        expect(run(name, pkg)).not.toBe(0);
      });
    }
  }
});

describe("CLI pins", () => {
  test("every AI CLI has an exact version, the same in the agents and core images", () => {
    const [agents, core] = [pins("Dockerfile"), pins("Dockerfile.core")];
    for (const pkg of AI_CLIS) {
      expect([pkg, core.get(pkg)]).toEqual([pkg, expect.stringMatching(/^\d+\.\d+\.\d+$/)]);
      expect([pkg, agents.get(pkg)]).toEqual([pkg, core.get(pkg)]);
    }
  });

  test("versions are set through ARG, as .claude/language.md requires", () => {
    for (const name of ["Dockerfile", "Dockerfile.core", "Dockerfile.flowspec", "Dockerfile.gsd", "Dockerfile.openspec", "lean/Dockerfile"]) {
      const inline = readFileSync(join(DIR, name), "utf8").match(/^(?!#).*pnpm install -g .*[a-z]@\d.*$/gm) ?? [];
      expect(inline).toEqual([]);
    }
  });

  test("the task tools have one exact version across the images", () => {
    for (const [pkg, names] of [
      ["backlog.md", ["Dockerfile", "Dockerfile.flowspec"]],
      ["@fission-ai/openspec", ["Dockerfile", "Dockerfile.openspec"]],
      ["get-shit-done-cc", ["Dockerfile", "Dockerfile.gsd"]],
    ] as const) {
      const versions = new Set(names.map((name) => pins(name).get(pkg)));
      expect(versions.size).toBe(1);
      expect([...versions][0]).toMatch(/^\d+\.\d+\.\d+$/);
    }
    const lean = read("lean/Dockerfile").match(/^ARG BACKLOG_VERSION=(\S+)$/m)?.[1];
    expect(lean).toBe(pins("Dockerfile").get("backlog.md")!);
  });

  test("version labels in the agents image match core", () => {
    const labels = (name: string) =>
      instructions(name).filter((line) => /^LABEL ai\.daax\.versions\.(claude-code|copilot|codex|gemini-cli)=/.test(line));
    expect(labels("Dockerfile.core").length).toBe(4);
    expect(labels("Dockerfile")).toEqual(labels("Dockerfile.core"));
  });
});

describe("shipped CLIs are checked", () => {
  // Names used in the ai.daax.includes label -> the command that must start.
  const COMMANDS: Record<string, string> = {
    "claude-code": "claude",
    "backlog.md": "backlog",
    "@fission-ai/openspec": "openspec",
    python: "python3",
    rust: "rustc",
  };
  const claims = (name: string) => {
    const label = instructions(name).find((line) => line.startsWith("LABEL ai.daax.includes="));
    return label!.match(/"(.*)"/)![1]!.split(",");
  };
  const checked = (name: string) =>
    instructions(name)
      .filter((line) => /^RUN .*\bdaax-verify-clis /.test(line))
      .flatMap((line) => line.match(/daax-verify-clis ([^&;]+)/)![1]!.trim().split(/\s+/));
  const checkedNames = (name: string) => checked(name).map((item) => item.split("=")[0]!);

  for (const name of [
    "Dockerfile",
    "Dockerfile.core",
    "Dockerfile.flowspec",
    "Dockerfile.gsd",
    "Dockerfile.openspec",
    "Dockerfile.code-server",
    "lean/Dockerfile",
  ]) {
    test(`${name}: every CLI in the includes label is started`, () => {
      const claimed = claims(name)
        .flatMap((item) => (item === "core" ? claims("Dockerfile.core") : [item]))
        .map((item) => COMMANDS[item] ?? item);
      expect(checkedNames(name)).toEqual(expect.arrayContaining(claimed));
    });
  }

  test("the base image starts the tools it installs", () => {
    expect(checkedNames("Dockerfile.base")).toEqual(
      expect.arrayContaining(["python", "node", "npm", "pnpm", "uv", "gh", "tmux", "nvim", "fzf", "ruff", "pytest"]),
    );
  });

  test("the version of every tool an image pins is checked", () => {
    const TOOLS: Record<string, string> = {
      "@anthropic-ai/claude-code": "claude",
      "@github/copilot": "copilot",
      "@openai/codex": "codex",
      "@google/gemini-cli": "gemini",
      "opencode-ai": "opencode",
      "@modelcontextprotocol/inspector": "mcp-inspector",
      "backlog.md": "backlog",
      "@fission-ai/openspec": "openspec",
    };
    for (const name of ["Dockerfile.base", "Dockerfile.core", "Dockerfile", "Dockerfile.flowspec", "Dockerfile.gsd", "Dockerfile.openspec", "lean/Dockerfile"]) {
      const text = instructions(name).join("\n");
      const npm = [...text.matchAll(/npm install -g (?:--\S+ )*(@?[^@\s]+)@(\S+)/g)];
      const uv = [...text.matchAll(/uv tool install ([\w-]+)==(\S+)/g)];
      const expected = [...npm, ...uv].map((match) => `${TOOLS[match[1]!] ?? match[1]}=${match[2]}`);
      expect(expected.length).toBeGreaterThan(0);
      expect(checked(name)).toEqual(expect.arrayContaining(expected));
    }
  });

  test("no check hides a missing CLI", () => {
    for (const name of ["Dockerfile", "Dockerfile.core", "Dockerfile.flowspec", "Dockerfile.gsd", "Dockerfile.openspec", "lean/Dockerfile"]) {
      expect(instructions(name).filter((line) => line.includes("not installed'"))).toEqual([]);
    }
  });
});

describe("verify-clis.sh", () => {
  let bin: string;
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  const verify = (...clis: string[]) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync(["/bin/sh", join(DIR, "verify-clis.sh"), ...clis], {
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin },
    });
    return { exitCode, output: `${stdout}${stderr}` };
  };

  beforeAll(() => {
    bin = mkdtempSync(join(tmpdir(), "daax-stub-"));
    stub("timeout", 'shift; exec "$@"');
    stub("good", 'echo "good 1.2.3"');
    stub("broken", "echo 'wrong libc' >&2; exit 1");
    // Installs itself unless asked for help, like the real one.
    stub("get-shit-done-cc", '[ "$1" = --help ] || exit 1');
    // Older releases ignore --version and start a server.
    stub("mcp-inspector", '[ "$1" = --help ] || exit 124');
  });
  afterAll(() => rmSync(bin, { recursive: true, force: true }));

  test("passes when every CLI starts", () => {
    expect(verify("good", "get-shit-done-cc", "mcp-inspector")).toEqual({ exitCode: 0, output: expect.stringContaining("good 1.2.3") });
  });

  test("reports every CLI that is missing or does not start", () => {
    const { exitCode, output } = verify("broken", "good", "absent");
    expect(exitCode).toBe(1);
    expect(output).toContain("broken");
    expect(output).toContain("wrong libc");
    expect(output).toContain("absent");
  });

  test("fails when a CLI does not report the pinned version", () => {
    expect(verify("good=1.2.3").exitCode).toBe(0);
    const { exitCode, output } = verify("good=1.2.4");
    expect(exitCode).toBe(1);
    expect(output).toContain("1.2.4");
    // Part of a longer version is not a match.
    expect(verify("good=2.3").exitCode).toBe(1);
    expect(verify("good=1.2").exitCode).toBe(1);
  });

  test("rejects an empty list", () => {
    expect(verify().exitCode).not.toBe(0);
  });
});
