#!/usr/bin/env bash
# Run every check in its own container: no network, read-only, no privileges.
#   bash data-pipeline/uk_risk/run_checks.sh [part ...]
# Needs the five .npz inputs in raw/uk_risk (see docs/UK_RISK.md). About seven minutes.
# CA_FILE=<path> adds a certificate for pip, for machines behind a proxy.
set -uo pipefail
cd "$(dirname "$0")/.."
data="$(cd .. && pwd)/frontend/fire_website/public/data"
build=(docker build -q -f uk_risk/Dockerfile -t fire-sight-uk-risk-checks)
[ -n "${CA_FILE:-}" ] && build+=(--network host --secret "id=ca,src=$CA_FILE" --build-arg HTTPS_PROXY)
"${build[@]}" . || exit 1
inputs=()
for name in england scotland wales northern_ireland london; do
  inputs+=(-v "$PWD/raw/uk_risk/$name.npz:/data/$name.npz:ro")
done
failed=0

# All parts given run at once.
run() {
  local part code
  local -A running
  for part in "$@"; do
    running[$part]=$(docker run -d --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
      -e OMP_NUM_THREADS=1 -e OPENBLAS_NUM_THREADS=1 -e UK_RISK_INPUTS=/data -e UK_RISK_RELEASE=/release \
      -e UK_RISK_BUILDINGS=/buildings "${inputs[@]}" -v "$data/uk-risk:/release:ro" \
      -v "$data/uk-risk-buildings:/buildings:ro" fire-sight-uk-risk-checks "$part") || exit 1
  done
  for part in "$@"; do
    code=$(docker wait "${running[$part]}")
    echo "== $part"
    docker logs "${running[$part]}" 2>&1
    docker rm "${running[$part]}" >/dev/null
    [ "$code" = 0 ] || failed=1
  done
}

if [ $# -gt 0 ]; then
  run "$@"
else
  run leak simulate learn strict release null scotland borrowed loop
  run london_past london_leak london_made_up london_release  # each needs about 3 GB of memory
fi
exit $failed
