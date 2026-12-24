# Daax Development Container - Tools Layer
# Published to Docker Hub: jpoley/daax-agents
#
# This Dockerfile builds on the BASE layer (daax-agents-base) and adds:
# - AI coding assistant CLIs (Claude Code, Copilot, Codex, Gemini)
# - Task management (backlog.md, openspec)
# - Flowspec CLI
#
# The BASE layer contains stable dependencies (Python, Node, Go, dev tools).
# This TOOLS layer contains frequently-updated AI coding CLIs.
#
# Build order:
#   1. Build base: docker build -f Dockerfile.base -t jpoley/daax-agents-base .
#   2. Build tools: docker build -t jpoley/daax-agents .
#
# Usage:
#   docker pull jpoley/daax-agents:latest
#   Or reference in devcontainer.json: "image": "jpoley/daax-agents:latest"
#
# Rebuild Cadence:
#   - Base image: Rebuild monthly or when system deps change
#   - Tools image: Rebuild weekly or when AI CLIs release updates
#   - Builds/pushes are run manually via push.sh / build-push-docker.sh (no CI)
#
# =============================================================================
# VERSION TRACKING - Update these when upgrading AI CLI tools
# =============================================================================
# Last updated: 2026-12-23
# Flowspec: v0.4.004 (pinned)
# Backlog.md: backlog.md@2.0.5 (pinned)
# OpenSpec: @fission-ai/openspec@2.4.2 (pinned)
# Claude Code: @anthropic-ai/claude-code@2.1.357 (pinned, as in Dockerfile.core)
# GitHub Copilot: @github/copilot@1.0.129 (pinned, as in Dockerfile.core)
# OpenAI Codex: @openai/codex@0.180.0 (pinned, as in Dockerfile.core)
# Google Gemini: @google/gemini-cli@0.74.1 (pinned, as in Dockerfile.core)
# OpenCode: opencode-ai@1.19.6 (pinned, as in Dockerfile.core)
# Agent Browser: agent-browser@0.45.1 (pinned, as in Dockerfile.core)
# MCP Inspector: @modelcontextprotocol/inspector@2.20.0 (pinned, as in Dockerfile.core)
# Kiro CLI: only with KIRO_INSTALL_SHA256 set - AWS AI coding agent (curl installer)
# Get Shit Done: get-shit-done-cc@1.42.3 (pinned) - Meta-prompting system for Claude Code
# Herdr: 0.9.5 (pinned; checksum verified) - terminal workspace manager for agents
# =============================================================================

# Use the base image with all stable dependencies
ARG BASE_IMAGE=jpoley/daax-agents-base:latest
FROM ${BASE_IMAGE}

# Re-establish environment (inherited from base but making explicit)
ENV PNPM_HOME="/home/vscode/.local/share/pnpm"
ENV GOPATH="/home/vscode/go"
ENV PATH="/home/vscode/.local/bin:${PNPM_HOME}:${GOPATH}/bin:/usr/local/bin:${PATH}"

# Copy custom oh-my-posh theme (in case base doesn't have it)
COPY --chown=vscode:vscode daax.omp.json /home/vscode/.config/daax.omp.json

# =============================================================================
# KIRO CLI (from AWS) - Uses dedicated installer
# =============================================================================
# Kiro CLI is installed via curl-based installer (not npm)
# See: https://kiro.dev/docs/cli/
#
# SECURITY: Checksum verification is REQUIRED.
# Unverified installer scripts are never executed to prevent supply-chain attacks.
#
# Build arguments:
#   KIRO_INSTALL_SHA256 - Required for installation (checksum of installer script)
#
# Usage:
#   docker build --build-arg KIRO_INSTALL_SHA256="<sha256>" ...
#
# To obtain the current checksum:
#   curl -fsSL https://cli.kiro.dev/install | sha256sum
#
# If no checksum is provided, Kiro CLI installation is skipped.
# There is intentionally NO bypass option - all remote installer scripts
# must be integrity-verified to prevent supply-chain attacks.
#
# IMPORTANT: When updating the checksum, verify the installer content has not been
# tampered with by reviewing diffs or checking against official Kiro announcements.
#
ARG KIRO_INSTALL_SHA256=""
# Note: Using 'set -eu' without 'pipefail' for POSIX sh compatibility.
# This RUN doesn't use pipes, so pipefail isn't needed anyway.
RUN set -eu; \
    if [ -n "${KIRO_INSTALL_SHA256}" ]; then \
      echo "Downloading Kiro CLI installer from https://cli.kiro.dev/install"; \
      curl -fsSL https://cli.kiro.dev/install -o /tmp/kiro-install.sh; \
      chmod +x /tmp/kiro-install.sh; \
      echo "Verifying checksum..."; \
      echo "${KIRO_INSTALL_SHA256}  /tmp/kiro-install.sh" | sha256sum -c -; \
      echo "Checksum verified."; \
      /tmp/kiro-install.sh; \
      rm -f /tmp/kiro-install.sh; \
    else \
      echo "Note: Skipping Kiro CLI installation (no KIRO_INSTALL_SHA256 provided)"; \
      echo "      To install, provide --build-arg KIRO_INSTALL_SHA256=<checksum>"; \
    fi

# =============================================================================
# AI CODING ASSISTANT CLIs - This layer updates frequently
# =============================================================================
# Install AI coding assistant CLIs
# pnpm v10+ blocks build scripts by default; we allow them for native modules
# SECURITY: Package names verified against official sources (npm registry)
# See post-create.sh for runtime installation with package existence checks
# IMPORTANT: Configure pnpm global-bin-dir to avoid "not in PATH" errors
# claude-code and opencode ship platform-native binaries via postinstall, which
# pnpm v10+ blocks by default. Use pnpm's `--allow-build` flag (pnpm 10.4+) so
# those postinstalls run during install and the CLIs are functional. The old
# `pnpm approve-builds`/`pnpm rebuild -g` pair silently no-opped in non-TTY
# builds, shipping broken `claude`/`opencode` shims.
# Every CLI is pinned to the version Dockerfile.core installs and is required:
# one that fails to install fails the build. tests/agents-dockerfile.test.ts
# keeps the two files in step.
ARG CLAUDE_CODE_VERSION=2.1.357
ARG COPILOT_VERSION=1.0.129
ARG CODEX_VERSION=0.180.0
ARG GEMINI_CLI_VERSION=0.74.1
ARG OPENCODE_VERSION=1.19.6
ARG AGENT_BROWSER_VERSION=0.45.1
ARG MCP_INSPECTOR_VERSION=2.20.0
ARG GSD_VERSION=1.42.3
RUN pnpm config set global-bin-dir "${PNPM_HOME}" \
    && pnpm install -g --allow-build=@anthropic-ai/claude-code @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
    && pnpm install -g @github/copilot@${COPILOT_VERSION} \
    && pnpm install -g @openai/codex@${CODEX_VERSION} \
    && pnpm install -g @google/gemini-cli@${GEMINI_CLI_VERSION} \
    && pnpm install -g --allow-build=opencode-ai opencode-ai@${OPENCODE_VERSION} \
    && pnpm install -g agent-browser@${AGENT_BROWSER_VERSION} \
    && pnpm install -g @modelcontextprotocol/inspector@${MCP_INSPECTOR_VERSION} \
    && pnpm install -g get-shit-done-cc@${GSD_VERSION}

# =============================================================================
# TASK MANAGEMENT & SPEC-DRIVEN DEVELOPMENT
# =============================================================================
# Install task management and spec-driven development tools
# Note: Base image is now Debian (glibc), so no gcompat/musl workarounds needed
ARG BACKLOG_VERSION=2.0.5
RUN pnpm install -g backlog.md@${BACKLOG_VERSION} \
    && echo "backlog.md installed successfully" \
    && backlog --version
USER vscode

# Install openspec
ARG OPENSPEC_VERSION=2.4.2
RUN pnpm install -g @fission-ai/openspec@${OPENSPEC_VERSION}

# Fix pnpm package vulnerabilities by forcing semver upgrade
# - CVE-2022-25883: semver@<7.5.2 -> >=7.5.2 (ReDoS vulnerability; fixed in semver 7.5.2)
RUN cd "${PNPM_HOME}" && pnpm update semver --latest 2>/dev/null || echo "pnpm semver update skipped"

# =============================================================================
# FLOWSPEC CLI (from GitHub)
# =============================================================================
# Install flowspec CLI from GitHub
# Note: 'flowspec' is a SEPARATE project (jpoley/flowspec) providing specification-driven development CLI.
# CRITICAL: Must succeed - this is an essential tool
# --no-cache: avoids persisting flowspec's git checkout (which ships an
# sbom.spdx that syft would merge into the image SBOM as phantom Go CVEs).
# --build-constraints hatchling<1.27: flowspec's pyproject.toml includes
# src/flowspec_cli/templates via BOTH `packages` and a redundant
# `force-include`, mapping .mcp.json to the same wheel path twice. hatchling
# >=1.27 (pulled by uv's default Python 3.14 build env) rejects the duplicate;
# 1.26.x tolerates it. Build-time only — hatchling is not shipped in the image.
# Durable fix is upstream in jpoley/flowspec (drop the force-include block).
RUN printf 'hatchling<1.27\n' > /tmp/flowspec-build-constraints.txt \
    && /home/vscode/.local/bin/uv tool install --no-cache --build-constraints /tmp/flowspec-build-constraints.txt git+https://github.com/jpoley/flowspec.git@v0.4.004 \
    && echo "flowspec installed successfully" \
    && flowspec --version \
    && rm -f /tmp/flowspec-build-constraints.txt

# =============================================================================
# CACHE CLEANUP - Remove all build caches to minimize image size
# =============================================================================
RUN echo "=== Cleaning build caches ===" \
    # uv/pip: wheel cache, http cache, git checkouts
    && /home/vscode/.local/bin/uv cache clean \
    && rm -rf /home/vscode/.cache/uv 2>/dev/null || true \
    && rm -rf /home/vscode/.cache/pip 2>/dev/null || true \
    # pnpm: content-addressable store (already pruned, but ensure clean)
    && pnpm store prune 2>/dev/null || true \
    # npm: cache directory
    && npm cache clean --force 2>/dev/null || true \
    # General: temp files, logs, history
    && rm -rf /tmp/* 2>/dev/null || true \
    && rm -rf /home/vscode/.npm/_logs 2>/dev/null || true \
    && rm -rf /home/vscode/.local/state 2>/dev/null || true \
    && rm -f /home/vscode/.zsh_history 2>/dev/null || true \
    && rm -f /home/vscode/.bash_history 2>/dev/null || true \
    && echo "Cache cleanup complete"

# =============================================================================
# HERDR - Terminal workspace manager for AI coding agents
# =============================================================================
ARG TARGETARCH
ARG HERDR_VERSION=0.9.5
ARG HERDR_SHA256_AMD64=14d9e8bc8b4a9e0118d77c32266f76d461f09b40342eb23752960bd89f59929d
ARG HERDR_SHA256_ARM64=17d7536f2da50859523680ef279dffcac8e4a235f4e46fe8da6c2ec44141897c
ENV HERDR_VERSION="${HERDR_VERSION}"
COPY install-herdr.sh /tmp/install-herdr.sh
COPY verify-herdr.sh /usr/local/bin/daax-verify-herdr
USER root
RUN chmod +x /tmp/install-herdr.sh /usr/local/bin/daax-verify-herdr \
    && /tmp/install-herdr.sh \
    && rm -f /tmp/install-herdr.sh
USER vscode
RUN daax-verify-herdr build

# Labels for Docker Hub
LABEL org.opencontainers.image.title="Daax Agents"
LABEL org.opencontainers.image.description="Development container with AI coding assistants, Herdr terminal multiplexing, and task management tools"
LABEL org.opencontainers.image.source="https://github.com/jpoley/daax"
LABEL org.opencontainers.image.vendor="jpoley"
LABEL org.opencontainers.image.licenses="MIT"
LABEL org.opencontainers.image.base.name="jpoley/daax-agents-base:latest"
LABEL ai.daax.variant="agents"
LABEL ai.daax.includes="claude-code,copilot,codex,gemini,opencode,herdr,agent-browser,mcp-inspector,get-shit-done-cc,backlog.md,openspec,flowspec"
LABEL ai.daax.versions.claude-code="${CLAUDE_CODE_VERSION}"
LABEL ai.daax.versions.copilot="${COPILOT_VERSION}"
LABEL ai.daax.versions.codex="${CODEX_VERSION}"
LABEL ai.daax.versions.gemini-cli="${GEMINI_CLI_VERSION}"
LABEL ai.daax.versions.herdr="0.9.5"
LABEL ai.daax.licenses.herdr="AGPL-3.0-or-later"
LABEL ai.daax.source.herdr="https://github.com/ogulcancelik/herdr/archive/refs/tags/v0.9.5.tar.gz"

# Fail the build unless every CLI this image ships starts. Kiro is not listed:
# it is only installed when KIRO_INSTALL_SHA256 is set.
COPY --chmod=0755 verify-clis.sh /usr/local/bin/daax-verify-clis
RUN daax-verify-clis python node pnpm uv claude=${CLAUDE_CODE_VERSION} copilot=${COPILOT_VERSION} \
        codex=${CODEX_VERSION} gemini=${GEMINI_CLI_VERSION} opencode=${OPENCODE_VERSION} herdr=${HERDR_VERSION} \
        agent-browser=${AGENT_BROWSER_VERSION} mcp-inspector=${MCP_INSPECTOR_VERSION} \
        get-shit-done-cc=${GSD_VERSION} backlog=${BACKLOG_VERSION} openspec=${OPENSPEC_VERSION} flowspec \
    && daax-verify-herdr build \
    && { command -v kiro-cli >/dev/null || echo "Not installed (optional): kiro-cli"; }

# Default command
CMD ["zsh"]
