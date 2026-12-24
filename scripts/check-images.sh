#!/usr/bin/env bash
# Build the images a change affects, for amd64, without pushing anything. Each
# Dockerfile starts every CLI it ships, so a successful build means they work.
#
# Usage:
#   scripts/check-images.sh <base-ref>   build what changed since <base-ref>
#   scripts/check-images.sh --plan       read changed paths on stdin and list
#                                        the images, without building
#
# An image whose parent did not change is built on the published parent. The
# lean image is left out: its base needs a registry login, which pull requests
# do not have. The publish workflow builds and checks it.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Parents come before the images built from them.
ORDER="base core agents flowspec gsd openspec code-server"

plan() {
  local path wanted=" " image
  while IFS= read -r path; do
    case "$path" in
      devcontainer/Dockerfile.base | devcontainer/daax.omp.json) wanted+="base " ;;
      devcontainer/Dockerfile) wanted+="agents " ;;
      devcontainer/Dockerfile.*) wanted+="${path##*.} " ;;
      devcontainer/install-herdr.sh | devcontainer/verify-herdr.sh) wanted+="core agents code-server " ;;
      devcontainer/verify-clis.sh) wanted+="$ORDER " ;;
      # A change to the check itself is tried on every image.
      scripts/check-images.sh | .github/workflows/devcontainer-check.yml) wanted+="$ORDER " ;;
    esac
  done
  # A new parent changes every image built from it.
  if [[ "$wanted" == *" base "* ]]; then wanted+="core agents "; fi
  if [[ "$wanted" == *" core "* ]]; then wanted+="flowspec gsd openspec "; fi
  for image in $ORDER; do
    if [[ "$wanted" == *" $image "* ]]; then echo "$image"; fi
  done
}

if [[ "${1:-}" == "--plan" ]]; then
  plan
  exit 0
fi

base_ref="${1:?usage: check-images.sh <base-ref> | --plan}"
changed="$(git diff --name-only --no-renames "$base_ref...HEAD")"
images="$(plan <<<"$changed")"
if [[ -z "$images" ]]; then
  echo "No image to build for this change."
  exit 0
fi
echo "Images to build:" $images

# Local tag of a parent built in this run, otherwise its published image.
parent() {
  if grep -qx "$1" <<<"$images"; then echo "daax-check-$1"; else echo "jpoley/daax-agents-$1:latest"; fi
}

for image in $images; do
  dockerfile="Dockerfile.$image"
  args=(--build-arg TARGETARCH=amd64)
  case "$image" in
    core) args+=(--build-arg "BASE_IMAGE=$(parent base)") ;;
    agents)
      dockerfile=Dockerfile
      args+=(--build-arg "BASE_IMAGE=$(parent base)")
      ;;
    flowspec | gsd | openspec) args+=(--build-arg "CORE_IMAGE=$(parent core)") ;;
  esac
  echo "==> $image"
  docker build --platform linux/amd64 --progress plain "${args[@]}" \
    -f "devcontainer/$dockerfile" -t "daax-check-$image" devcontainer
done
echo "Built and checked:" $images
