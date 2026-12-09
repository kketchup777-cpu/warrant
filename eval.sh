#!/usr/bin/env bash
#
# Warrant frozen evaluation. Offline, deterministic, no model calls; never deploys or installs.
# (The only networked step is `forge lint`, which looks the app id up read-only.)
#
# Every check prints PASS / FAIL / SKIP. A check SKIPs only when its tool is genuinely absent and
# says why; a skipped check is never counted as passed.
#
# Exit: 0 when every non-skipped check passed, 1 when any check failed, 2 on a missing prerequisite.
#
set -uo pipefail
cd "$(dirname "$0")" || exit 2

PASS=0
FAIL=0
SKIP=0
FAILED=()
TS=(node --no-deprecation --import ./scripts/resolve-ts.mjs)

green() { printf '\033[32m%s\033[0m' "$1"; }
red() { printf '\033[31m%s\033[0m' "$1"; }
yellow() { printf '\033[33m%s\033[0m' "$1"; }
dim() { printf '\033[2m%s\033[0m' "$1"; }
now_ms() { node -e 'process.stdout.write(String(Date.now()))'; }

check() {
  local name="$1"
  shift
  printf '  %-54s' "$name"
  local started output status elapsed
  started=$(now_ms)
  output=$("$@" 2>&1)
  status=$?
  elapsed=$(( $(now_ms) - started ))
  if [ "$status" -eq 0 ] && printf '%s\n' "$output" | grep -q '^SKIP:'; then
    printf '%s %s\n' "$(yellow SKIP)" "$(dim "${elapsed}ms")"
    printf '%s\n' "$output" | grep '^SKIP:' | head -3 | sed 's/^/      /'
    SKIP=$((SKIP + 1))
  elif [ "$status" -eq 0 ]; then
    printf '%s %s\n' "$(green PASS)" "$(dim "${elapsed}ms")"
    printf '%s\n' "$output" | grep -E '^(OK|ok):' | tail -1 | sed 's/^/      /'
    PASS=$((PASS + 1))
  else
    printf '%s %s\n' "$(red FAIL)" "$(dim "${elapsed}ms")"
    printf '%s\n' "$output" | tail -30 | sed 's/^/      /'
    FAIL=$((FAIL + 1))
    FAILED+=("$name")
  fi
}

node_version() {
  local major
  major=$(node -p 'process.versions.node.split(".")[0]')
  if [ "$major" -lt 22 ]; then
    echo "Node $(node -v) found; need >= 22.6 for native TypeScript execution"
    return 1
  fi
  echo "OK: node $(node -v)"
}

run_tests() {
  local out status
  # A quoted glob and an explicit reporter behave the same on Node 22 and 26.
  out=$("${TS[@]}" --test-reporter=spec --test 'tests/**/*.test.ts' 2>&1)
  status=$?
  if [ "$status" -ne 0 ]; then
    printf '%s\n' "$out" | grep -E '✖|not ok|AssertionError|Error' | head -30
    printf '%s\n' "$out" | grep -E '^ℹ (tests|pass|fail)'
    return 1
  fi
  echo "OK: $(printf '%s\n' "$out" | grep -E '^ℹ (tests|pass|fail)' | tr '\n' ' ' | sed 's/ℹ //g')"
}

# The same suite on the other supported Node major, when it is installed (Homebrew node@22 / node@26).
run_tests_other_node() {
  local current other bin
  current=$(node -p 'process.versions.node.split(".")[0]')
  if [ "$current" -ge 26 ]; then other=22; else other=26; fi
  for bin in "/opt/homebrew/opt/node@${other}/bin/node" "/usr/local/opt/node@${other}/bin/node"; do
    if [ -x "$bin" ]; then
      local out status
      out=$("$bin" --no-deprecation --import ./scripts/resolve-ts.mjs --test-reporter=spec --test 'tests/**/*.test.ts' 2>&1)
      status=$?
      if [ "$status" -ne 0 ]; then
        printf '%s\n' "$out" | grep -E '✖|not ok|AssertionError' | head -20
        return 1
      fi
      echo "OK: node $("$bin" -v): $(printf '%s\n' "$out" | grep -E '^ℹ (tests|pass|fail)' | tr '\n' ' ' | sed 's/ℹ //g')"
      return 0
    fi
  done
  echo "SKIP: node@${other} is not installed; only node $(node -v) was exercised"
}

printf '\nWarrant frozen evaluation\n%s\n\n' "$(dim 'offline · deterministic · no model calls · nothing deployed')"

for required in manifest.yml package.json prompts/safety-case-assessor.txt scripts/resolve-ts.mjs src/core/index.ts skill.md; do
  if [ ! -f "$required" ]; then
    printf '  %s missing required file: %s\n' "$(red BLOCKED)" "$required"
    exit 2
  fi
done

printf 'Prerequisites\n'
check "node >= 22.6 (native TypeScript)" node_version

printf '\nBehaviour\n'
check "unit + integration suite (node --test tests/)" run_tests
check "same suite on the other Node major (22 / 26)" run_tests_other_node
check "judge story through Jira events (7 steps)" "${TS[@]}" scripts/run-scenarios.ts

printf '\nStatic guarantees\n'
check "strict type check (tsc --noEmit)" "${TS[@]}" scripts/check-types.ts
check "src/core is pure (no I/O, clock, randomness)" "${TS[@]}" scripts/check-core-purity.ts
check "manifest invariants (3 scopes, MCP + agent)" "${TS[@]}" scripts/check-manifest.ts
check "safety-assurance vocabulary only" "${TS[@]}" scripts/check-vocabulary.ts

printf '\nBuild & platform\n'
check "UI bundles build (build/ + demo/)" node scripts/build-ui.mjs --demo
check "zero external egress (src, prompts, build)" "${TS[@]}" scripts/check-no-egress.ts
check "real forge lint: 0 errors, 0 warnings" "${TS[@]}" scripts/check-forge-lint.ts

printf '\n%s\n' "$(dim '────────────────────────────────────────────────────────────')"
if [ "$FAIL" -gt 0 ]; then
  for name in "${FAILED[@]}"; do printf '  %s %s\n' "$(red '✗')" "$name"; done
fi
printf 'eval: %d passed, %d failed, %d skipped\n' "$PASS" "$FAIL" "$SKIP"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
