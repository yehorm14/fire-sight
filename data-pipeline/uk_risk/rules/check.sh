#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=0
passed=0
a_rule_is_broken=12
for config in *.cfg; do
  model=Release; [[ $config == learn* ]] && model=Learn
  mkdir "$work/$config"; cp "$model.tla" "$config" "$work/$config"
  graph=(); [ "$config" = learn-good.cfg ] && graph=(-dump dot,actionlabels steps)
  code=0
  (cd "$work/$config" && java -cp "$TLA" tlc2.TLC -workers 1 -config "$config" "${graph[@]}" "$model.tla") \
    > "$work/$config/out" 2>&1 || code=$?
  if [[ $config == *-good.cfg ]]; then want=$passed; else want=$a_rule_is_broken; fi
  [ $code = $want ] && word=PASS || { word=FAIL; failed=1; }
  echo "$word $config | $(grep -E 'is violated|No error' "$work/$config/out" | head -1) $(grep 'distinct states found,' "$work/$config/out" | tail -1)"
done
lean Points.lean > "$work/examples" && diff -q "$work/examples" points-examples.json && echo "PASS Points.lean, proofs and examples" || failed=1
(cd ../.. && python -m uk_risk.rules.compare "$work/learn-good.cfg/steps.dot") && echo "PASS learn.py takes the steps of Learn.tla" || failed=1
exit $failed
