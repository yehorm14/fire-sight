#!/usr/bin/env bash
# Run every check in its own container: no network, read-only, no privileges.
#   bash data-pipeline/uk_risk/run_checks.sh [part ...]
# Needs the four .npz files in raw/uk_risk (see docs/UK_RISK.md). About three minutes.
# CA_FILE=<path> adds a certificate for pip, for machines behind a proxy.
set -uo pipefail
cd "$(dirname "$0")/.."
release="$(cd .. && pwd)/frontend/fire_website/public/data/uk-risk"
build=(docker build -q -f uk_risk/Dockerfile -t fire-sight-uk-risk-checks)
[ -n "${CA_FILE:-}" ] && build+=(--network host --secret "id=ca,src=$CA_FILE" --build-arg HTTPS_PROXY)
"${build[@]}" . || exit 1
parts=("$@"); [ $# -eq 0 ] && parts=(leak simulate learn strict release null scotland borrowed)
inputs=()
for nation in england scotland wales northern_ireland; do
  inputs+=(-v "$PWD/raw/uk_risk/$nation.npz:/data/$nation.npz:ro")
done
declare -A running
for part in "${parts[@]}"; do
  running[$part]=$(docker run -d --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    -e OMP_NUM_THREADS=1 -e OPENBLAS_NUM_THREADS=1 -e UK_RISK_INPUTS=/data -e UK_RISK_RELEASE=/release \
    "${inputs[@]}" -v "$release:/release:ro" fire-sight-uk-risk-checks "$part") || exit 1
done
failed=0
for part in "${parts[@]}"; do
  code=$(docker wait "${running[$part]}")
  echo "== $part"
  docker logs "${running[$part]}" 2>&1
  docker rm "${running[$part]}" >/dev/null
  [ "$code" = 0 ] || failed=1
done
exit $failed
