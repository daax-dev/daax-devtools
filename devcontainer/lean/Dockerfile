# Daax Lean Development Container
# Minimal image: Claude Code + Flowspec only
# No Go toolchain in the final image (fzf is built in a throwaway golang stage
# and only its static binary is copied in), keeping the Go CVE surface at zero.
# Includes Herdr for terminal-native multi-agent session management.
#
# Build: docker build -t daax-lean -f .devcontainer/lean/Dockerfile .devcontainer

# Used by the backlog-builder stage and by the final check
ARG BACKLOG_VERSION=2.0.5

# fzf builder stage — build with a current Go toolchain to avoid the outdated
# golang/stdlib CVEs shipped in Alpine's apk fzf and the upstream release binary.
# buildx runs this stage per target platform, so GOARCH matches automatically.
FROM golang:1.26-alpine AS fzf-builder
ARG FZF_VERSION=0.73.1
ENV CGO_ENABLED=0
RUN go install "github.com/junegunn/fzf@v${FZF_VERSION}" \
    && /go/bin/fzf --version

# backlog.md builder stage. The npm package only carries a glibc binary, which
# does not start on Alpine, so compile the tagged source for musl. The compiler
# runs on the build host's architecture; `bun-target` only supplies the runtime
# that is embedded for the target, so nothing here runs under emulation.
FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS bun-target
FROM --platform=$BUILDPLATFORM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS backlog-builder
ARG TARGETARCH
ARG BACKLOG_VERSION
ARG BACKLOG_COMMIT=eadc94ecff417a8180e1ed66c14f05220e2e5b7f
RUN apk add --no-cache git \
    && git clone --quiet --depth 1 --branch "v${BACKLOG_VERSION}" https://github.com/MrLesk/Backlog.md /src \
    && cd /src \
    && test "$(git rev-parse HEAD)" = "${BACKLOG_COMMIT}" \
    && bun install --frozen-lockfile --ignore-scripts
COPY --from=bun-target /usr/local/bin/bun /bun-target
RUN case "${TARGETARCH}" in \
        "amd64") BUN_ARCH="x64" ;; \
        "arm64") BUN_ARCH="arm64" ;; \
        *) echo "Unsupported arch: ${TARGETARCH}" && exit 1 ;; \
    esac \
    && cd /src \
    && BACKLOG_BUILD_TARGET="bun-linux-${BUN_ARCH}-musl" BACKLOG_BUILD_EXECUTABLE_PATH=/bun-target \
       bun scripts/build.ts

# Python 3.14: 3.13.x carries CVE-2026-6100 in CPython with no stable 3.13 fix
# (fixed in 3.14.5+). The 3.14 DHI base is 0-critical.
FROM dhi.io/python:3.14-alpine3.22-dev

# System dependencies (no Go)
# apk upgrade first to pull patched Alpine packages (e.g. openssl security fixes)
# Alpine's npm only bootstraps the current npm and pnpm. Remove it in the same
# layer: a copy left in any layer ships its outdated bundled dependencies, which
# fail the publish CVE gate.
ARG NPM_VERSION=12.2.3
ARG PNPM_VERSION=12.30.1
RUN apk upgrade --no-cache && apk add --no-cache \
    bash \
    curl \
    git \
    nodejs \
    npm \
    zsh \
    shadow \
    sudo \
    jq \
    tar \
    gzip \
    libc-utils \
    tmux \
    && npm install -g npm@${NPM_VERSION} \
    && npm cache clean --force \
    && npm install -g pnpm@${PNPM_VERSION} \
    && apk del --no-cache npm

# Install GitHub CLI
# Version: 2.102.1 (2026-10) - Go 1.27.3, x/net 0.60.0; older releases fail the publish CVE gate
ARG GH_VERSION=2.102.1
ARG GH_SHA256_AMD64=77b9e297e94c50336823d0f84de7ef1be60cba704601fa0d98f129f47a94987b
ARG GH_SHA256_ARM64=5019b3cc6e8a03bb4d88600f8dbda2add8e6407705c159b0c63151036e77a1af
ARG TARGETARCH
RUN case "${TARGETARCH}" in \
        "amd64") GH_ARCH="linux_amd64"; GH_SHA256="${GH_SHA256_AMD64}" ;; \
        "arm64") GH_ARCH="linux_arm64"; GH_SHA256="${GH_SHA256_ARM64}" ;; \
        *) echo "Unsupported arch: ${TARGETARCH}" && exit 1 ;; \
    esac \
    && curl -sL "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_${GH_ARCH}.tar.gz" -o /tmp/gh.tar.gz \
    && echo "${GH_SHA256}  /tmp/gh.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/gh.tar.gz -C /tmp \
    && mv "/tmp/gh_${GH_VERSION}_${GH_ARCH}/bin/gh" /usr/local/bin/gh \
    && chmod +x /usr/local/bin/gh \
    && rm -rf /tmp/gh*

# Install fzf — built from source with a current Go toolchain (see fzf-builder
# stage above). Static (CGO_ENABLED=0) so it runs on musl with no runtime libs.
COPY --from=fzf-builder /go/bin/fzf /usr/local/bin/fzf
RUN chmod +x /usr/local/bin/fzf && fzf --version

# Create vscode user
RUN addgroup -g 1000 vscode \
    && adduser -u 1000 -G vscode -h /home/vscode -s /bin/zsh -D vscode \
    && echo "vscode ALL=(ALL) NOPASSWD:ALL" >> /etc/sudoers.d/vscode \
    && chmod 0440 /etc/sudoers.d/vscode

USER vscode
WORKDIR /home/vscode

# Environment
ENV PNPM_HOME="/home/vscode/.local/share/pnpm"
ENV PATH="/home/vscode/.local/bin:${PNPM_HOME}:/usr/local/bin:${PATH}"

# Install uv (Python package manager) with SHA256 checksum verification
# Checksums for musl libc tarballs from uv 0.11.26 release assets:
#   - linux/amd64: uv-x86_64-unknown-linux-musl.tar.gz
#   - linux/arm64: uv-aarch64-unknown-linux-musl.tar.gz
# See: https://github.com/astral-sh/uv/releases/download/0.11.26/
ARG UV_VERSION=0.11.26
ARG UV_SHA256_AMD64=62bf1a53501adf4083224b69b33737450ac516935f5a5e483e9dfaf2665084de
ARG UV_SHA256_ARM64=47418cfdb34b1ca42e503da72631ac8c475602e2411ac6c39aa84c2373fe6324
RUN mkdir -p /home/vscode/.local/bin \
    && case "${TARGETARCH}" in \
        "amd64") UV_ARCH="x86_64-unknown-linux-musl"; UV_SHA256="${UV_SHA256_AMD64}" ;; \
        "arm64") UV_ARCH="aarch64-unknown-linux-musl"; UV_SHA256="${UV_SHA256_ARM64}" ;; \
        *) echo "Unsupported arch: ${TARGETARCH}" && exit 1 ;; \
    esac \
    && curl -sL "https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-${UV_ARCH}.tar.gz" -o /tmp/uv.tar.gz \
    && echo "${UV_SHA256}  /tmp/uv.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/uv.tar.gz --strip-components=1 -C /home/vscode/.local/bin \
    && rm -rf /tmp/uv*

# Configure pnpm
RUN mkdir -p "$PNPM_HOME" && pnpm config set global-bin-dir "$PNPM_HOME"

# Install Claude Code CLI. --allow-build lets pnpm run claude-code's postinstall
# so the platform-native binary is fetched (pnpm v10+ blocks build scripts by
# default, otherwise shipping a non-functional `claude` shim).
# Pinned to the latest tag (2026-12-23) so a rebuild busts this layer and ships
# the current Claude Code rather than a cache-frozen older build.
ARG CLAUDE_CODE_VERSION=2.1.357
RUN pnpm install -g --allow-build=@anthropic-ai/claude-code @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
    && timeout 15 claude --version

# Install task management (see the backlog-builder stage)
COPY --from=backlog-builder --chmod=0755 /src/dist/backlog /usr/local/bin/backlog

# Install flowspec
# flowspec is core to the lean image, so this must succeed (no silent skip).
# --no-cache: keeps flowspec's checked-out sbom.spdx out of build layers (syft
# would otherwise merge its entries into the image SBOM as phantom Go CVEs).
# --build-constraints hatchling<1.27: flowspec's pyproject double-includes
# templates/.mcp.json (packages + a redundant force-include). hatchling >=1.27
# (uv's default Python 3.14 build env) rejects the duplicate; 1.26.x tolerates
# it. Build-time only. Durable fix is upstream in jpoley/flowspec.
RUN printf 'hatchling<1.27\n' > /tmp/flowspec-build-constraints.txt \
    && /home/vscode/.local/bin/uv tool install --no-cache --build-constraints /tmp/flowspec-build-constraints.txt git+https://github.com/jpoley/flowspec.git@v0.4.004 \
    && flowspec --version \
    && rm -f /tmp/flowspec-build-constraints.txt

# Python tools
ARG RUFF_VERSION=0.17.8
ARG PYTEST_VERSION=9.2.0
RUN /home/vscode/.local/bin/uv tool install ruff==${RUFF_VERSION} \
    && /home/vscode/.local/bin/uv tool install pytest==${PYTEST_VERSION}

# Shell config
RUN echo 'export PNPM_HOME="/home/vscode/.local/share/pnpm"' > /home/vscode/.zshenv \
    && echo 'export PATH="/home/vscode/.local/bin:$PNPM_HOME:/usr/local/bin:$PATH"' >> /home/vscode/.zshenv

# Cleanup
RUN /home/vscode/.local/bin/uv cache clean \
    && pnpm store prune 2>/dev/null || true \
    && npm cache clean --force 2>/dev/null || true \
    && rm -rf /tmp/* 2>/dev/null || true

# Install Herdr from the official static Linux release binary. The same binary
# runs on Alpine/musl because upstream ships it as static PIE.
USER root
ARG HERDR_VERSION=0.9.5
ARG HERDR_SHA256_AMD64=14d9e8bc8b4a9e0118d77c32266f76d461f09b40342eb23752960bd89f59929d
ARG HERDR_SHA256_ARM64=17d7536f2da50859523680ef279dffcac8e4a235f4e46fe8da6c2ec44141897c
ENV HERDR_VERSION="${HERDR_VERSION}"
COPY install-herdr.sh /tmp/install-herdr.sh
COPY verify-herdr.sh /usr/local/bin/daax-verify-herdr
RUN chmod +x /tmp/install-herdr.sh /usr/local/bin/daax-verify-herdr \
    && /tmp/install-herdr.sh \
    && rm -f /tmp/install-herdr.sh
USER vscode

# Fail the build unless every CLI this image ships starts.
COPY --chmod=0755 verify-clis.sh /usr/local/bin/daax-verify-clis
ARG BACKLOG_VERSION
RUN daax-verify-clis python node npm=${NPM_VERSION} pnpm=${PNPM_VERSION} uv=${UV_VERSION} gh=${GH_VERSION} \
        git zsh jq tmux fzf ruff=${RUFF_VERSION} pytest=${PYTEST_VERSION} claude=${CLAUDE_CODE_VERSION} \
        flowspec backlog=${BACKLOG_VERSION} herdr=${HERDR_VERSION} \
    && daax-verify-herdr build

LABEL org.opencontainers.image.title="Daax Lean"
LABEL org.opencontainers.image.description="Minimal devcontainer: Claude Code + Flowspec + Herdr (no Go tools)"
LABEL ai.daax.variant="lean"
LABEL ai.daax.includes="claude-code,herdr,flowspec,backlog.md"
LABEL ai.daax.versions.herdr="0.9.5"
LABEL ai.daax.licenses.herdr="AGPL-3.0-or-later"
LABEL ai.daax.source.herdr="https://github.com/ogulcancelik/herdr/archive/refs/tags/v0.9.5.tar.gz"

CMD ["zsh"]
