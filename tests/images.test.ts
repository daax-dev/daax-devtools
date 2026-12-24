import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "..", "devcontainer");
/** A file with any ARG version defaults it sets filled in. */
const read = (path: string) => {
  const text = readFileSync(join(DIR, path), "utf8");
  const defaults = new Map([...text.matchAll(/^ARG (\w+_VERSION)=(\S+)$/gm)].map((match) => [match[1]!, match[2]!]));
  return text.replaceAll(/\$\{(\w+)\}/g, (whole, name: string) => defaults.get(name) ?? whole);
};

const dockerfiles = Object.fromEntries(
  [
    ...readdirSync(DIR).filter((name) => name.startsWith("Dockerfile")),
    "lean/Dockerfile",
  ].map((name) => [name, read(name)]),
);
const installer = read("install-herdr.sh");
const verifier = read("verify-herdr.sh");
const readme = read("README.md");

/** First capture group of a pattern that must match; names the file if not. */
function capture(name: string, text: string, pattern: RegExp): string {
  const value = text.match(pattern)?.[1];
  if (value === undefined) throw new Error(`${name}: no match for ${pattern}`);
  return value;
}

const label = (name: string, key: string) =>
  capture(name, dockerfiles[name]!, new RegExp(`^LABEL ${key.replaceAll(".", "\\.")}="([^"]+)"$`, "m"));

const cliPin = (name: string, pkg: string) =>
  capture(name, dockerfiles[name]!, new RegExp(`^(?!#).*pnpm install -g .*${pkg}@(\\d+\\.\\d+\\.\\d+)\\b`, "m"));

describe("AI CLI pins", () => {
  test("Claude Code is at least 2.1.251, and the same in core and lean", () => {
    const pins = ["Dockerfile.core", "lean/Dockerfile"].map((name) => cliPin(name, "@anthropic-ai/claude-code"));
    for (const pin of pins) {
      expect(Bun.semver.order(pin, "2.1.251")).toBeGreaterThanOrEqual(0);
    }
    expect(new Set(pins).size).toBe(1);
  });

  test("core labels and version comments report the versions core installs", () => {
    const core = dockerfiles["Dockerfile.core"]!;
    for (const [pkg, key] of [
      ["@anthropic-ai/claude-code", "claude-code"],
      ["@github/copilot", "copilot"],
      ["@openai/codex", "codex"],
      ["@google/gemini-cli", "gemini-cli"],
    ] as const) {
      const pin = cliPin("Dockerfile.core", pkg);
      expect(label("Dockerfile.core", `ai.daax.versions.${key}`)).toBe(pin);
      expect(capture("Dockerfile.core", core, new RegExp(`^# .*${pkg}@(\\S+) +\\(pinned`, "m"))).toBe(pin);
    }
  });
});

describe("Herdr pins", () => {
  // Everything but the base layer ships Herdr, directly or through core.
  const shipping = Object.keys(dockerfiles).filter((name) => name !== "Dockerfile.base");
  const installing = shipping.filter((name) => dockerfiles[name]!.includes("COPY install-herdr.sh"));

  test("one version across Dockerfiles, labels, scripts and README", () => {
    expect(installing.toSorted()).toEqual(
      ["Dockerfile", "Dockerfile.code-server", "Dockerfile.core", "lean/Dockerfile"].toSorted(),
    );
    const versions: Record<string, string> = {
      installer: capture("install-herdr.sh", installer, /HERDR_VERSION:-([\d.]+)\}/),
      verifier: capture("verify-herdr.sh", verifier, /HERDR_VERSION:-([\d.]+)\}/),
      readme: capture("README.md", readme, /pinned to `([\d.]+)`/),
      "readme source": capture("README.md", readme, /herdr\/archive\/refs\/tags\/v([\d.]+)\.tar\.gz/),
    };
    for (const name of installing) {
      versions[`${name} ARG`] = capture(name, dockerfiles[name]!, /^ARG HERDR_VERSION=(\S+)$/m);
    }
    for (const name of shipping) {
      versions[`${name} label`] = label(name, "ai.daax.versions.herdr");
      versions[`${name} source`] = capture(
        name,
        label(name, "ai.daax.source.herdr"),
        /\/v([\d.]+)\.tar\.gz$/,
      );
    }
    const expected = Object.fromEntries(Object.keys(versions).map((key) => [key, versions.installer!]));
    expect(versions).toEqual(expected);
  });

  test("one checksum pair across Dockerfiles and install-herdr.sh", () => {
    for (const arch of ["AMD64", "ARM64"]) {
      const sums = installing.map((name) =>
        capture(name, dockerfiles[name]!, new RegExp(`^ARG HERDR_SHA256_${arch}=([0-9a-f]{64})$`, "m")),
      );
      sums.push(capture("install-herdr.sh", installer, new RegExp(`HERDR_SHA256_${arch}:-([0-9a-f]{64})\\}`)));
      expect(new Set(sums).size).toBe(1);
    }
  });
});

describe("GitHub CLI pins", () => {
  const names = ["Dockerfile.base", "lean/Dockerfile"];
  const arg = (name: string, key: string) =>
    capture(name, dockerfiles[name]!, new RegExp(`^ARG ${key}=(\\S+)$`, "m"));

  test("gh is at least 2.102.1, the first release that passes the publish gate", () => {
    for (const name of names) {
      expect(Bun.semver.order(arg(name, "GH_VERSION"), "2.102.1")).toBeGreaterThanOrEqual(0);
    }
  });

  test("base and lean pin the same release and checksums", () => {
    for (const key of ["GH_VERSION", "GH_SHA256_AMD64", "GH_SHA256_ARM64"]) {
      expect(arg("lean/Dockerfile", key)).toBe(arg("Dockerfile.base", key));
    }
  });
});

describe("lean image", () => {
  test("removes Alpine's npm in the layer that installs it", () => {
    const steps = dockerfiles["lean/Dockerfile"]!.replaceAll("\\\n", " ").split("\n");
    const install = steps.filter((step) => /^RUN .*\bapk add\b.*\snpm\s/.test(step));
    expect(install.length).toBe(1);
    expect(install[0]).toMatch(/npm install -g npm@\S+ .*&& apk del --no-cache npm\s*$/);
  });
});

describe("code-server image", () => {
  const text = dockerfiles["Dockerfile.code-server"]!;

  test("every base image is pinned by digest", () => {
    const bases = [...text.matchAll(/^FROM (?:--\S+ )*(\S+)/gm)]
      .map((match) => match[1]!)
      .filter((base) => base !== "scratch");
    expect(bases.length).toBeGreaterThan(0);
    for (const base of bases) expect(base).toMatch(/:[^@]+@sha256:[0-9a-f]{64}$/);
  });

  test("fixuid keeps the setuid bit the entrypoint depends on", () => {
    expect(text).toMatch(/^COPY --from=\S+ --chmod=4755 \S+ \/usr\/local\/bin\/fixuid$/m);
  });

  test("the base label names the pinned base", () => {
    const pinned = capture("Dockerfile.code-server", text, /^FROM (codercom\/code-server:\S+) AS upstream$/m);
    const name = label("Dockerfile.code-server", "org.opencontainers.image.base.name");
    const digest = label("Dockerfile.code-server", "org.opencontainers.image.base.digest");
    expect(`${name}@${digest}`).toBe(`docker.io/${pinned}`);
  });

  test("the build stage uses the Go release the image ships", () => {
    const shipped = capture("Dockerfile.code-server", text, /^ARG GO_VERSION=(\S+)$/m);
    expect(capture("Dockerfile.code-server", text, /^FROM .*golang:([\d.]+)-/m)).toBe(shipped);
  });
});
