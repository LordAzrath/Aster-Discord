#!/data/data/com.termux/files/usr/bin/bash
set -uo pipefail
ROOT="${ASTER_ROOT:-$HOME/Aster}"
cd "$ROOT" || { echo "Aster repository not found: $ROOT"; exit 2; }
command -v git >/dev/null 2>&1 || { echo "Git is required."; exit 2; }
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo "This folder is not a Git repository."; exit 2; fi

PASS=0 WARN=0 FAIL=0
pass(){ echo "[PASS] $1"; PASS=$((PASS+1)); }
warn(){ echo "[WARN] $1"; WARN=$((WARN+1)); }
fail(){ echo "[FAIL] $1"; FAIL=$((FAIL+1)); }
section(){ printf '\n=== %s ===\n' "$1"; }

echo "=== Aster Publicity — Public Repository Readiness Audit ==="
echo "Read-only. No credentials are printed, changed, revoked, uploaded or published."
echo "Repository: $(git remote get-url origin 2>/dev/null | sed -E 's#(https?://)[^/@]+:[^/@]+@#\1[REDACTED]@#; s#(://)[^/]+@#\1[REDACTED]@#' || echo unknown)"
echo "Branch: $(git branch --show-current 2>/dev/null || echo detached)"
echo "Commit: $(git rev-parse --short HEAD 2>/dev/null || echo unknown)"

section "Git history and repository integrity"
if git fsck --full --no-reflogs --unreachable >/dev/null 2>&1; then pass "Git object database integrity"; else warn "Git object database reports errors or unreachable objects; inspect git fsck manually."; fi
if git remote get-url origin >/dev/null 2>&1; then pass "Origin remote configured"; else fail "No origin remote configured"; fi
if git fetch --all --tags --prune; then pass "Fetched all configured remotes and tags"; else warn "Could not fetch all refs; historical scan may be incomplete."; fi
if git rev-list --all --count >/dev/null 2>&1; then echo "Reachable commits: $(git rev-list --all --count)"; fi
if git log --all --format='%H' | grep -q .; then pass "Commit history available for scanning"; else warn "No reachable Git history found."; fi

section "Secrets and credential exposure"
if command -v gitleaks >/dev/null 2>&1; then
  REPORT="$(mktemp)"
  if gitleaks git . --redact --report-format json --report-path "$REPORT" >/dev/null 2>&1; then
    pass "Gitleaks history scan found no detected secrets"
  else
    COUNT="$(node -e 'try{const x=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(Array.isArray(x)?x.length:0)}catch{console.log("unknown")}' "$REPORT" 2>/dev/null)"
    if [ "$COUNT" = "0" ]; then warn "Gitleaks returned a non-zero status; inspect tool/version output."; else fail "Gitleaks detected $COUNT potential secret(s). Values were suppressed. Rotate confirmed credentials and review affected history."; fi
  fi
  rm -f "$REPORT"
else
  warn "Gitleaks is not installed: full historical secret scanning was NOT performed. Install Gitleaks and rerun Publicity."
fi
SENSITIVE="$(git ls-files | grep -Ei '(^|/)(\.env($|\.)|.*\.(pem|key|p12|pfx|jks|keystore|sqlite|db|log|bak|backup|tar|gz|zip)$|id_rsa|id_ed25519|.*secret.*|.*credential.*)' || true)"
if [ -n "$SENSITIVE" ]; then
  fail "Potentially sensitive tracked paths found (names only):"
  printf '%s\n' "$SENSITIVE" | sed 's/^/  - /'
else pass "No obvious credential/database/backup filenames are tracked"; fi
if git ls-files --error-unmatch .env >/dev/null 2>&1; then fail ".env is tracked by Git"; else pass ".env is not tracked at repository root"; fi
if [ -f .gitignore ] && grep -Eq '(^|/)(\.env|.*\.pem|.*\.key|.*\.sqlite|.*\.db|.*\.log|.*backup)' .gitignore; then pass ".gitignore contains common private-file exclusions"; else warn ".gitignore may be missing common private-file exclusions"; fi
if git grep -I -n -E '(gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|discord(app)?[_ -]?(bot)?[_ -]?token[[:space:]]*[:=])' HEAD -- ':!*.lock' >/dev/null 2>&1; then
  warn "Credential-like patterns found in current tracked files. Matching values suppressed; inspect the named files manually."
else pass "No common high-confidence credential patterns in current tracked files"; fi

section "Public repository content hygiene"
for d in Memory logs data backups Aster-Backups; do
  if [ -d "$d" ] && git check-ignore -q "$d"; then pass "$d is locally ignored"; elif [ -d "$d" ]; then warn "$d exists locally and is not confirmed ignored; verify it is untracked"; fi
done
if git ls-files | grep -Ei '(^|/)(\.env|logs?/|memory/|backups?/|aster-backups/|data/.*\.(json|sqlite|db))' >/dev/null; then
  fail "Tracked paths resemble runtime/private data; inspect the tracked-path list before publication."
else pass "No obvious runtime Memory/log/backup paths are tracked"; fi
if git ls-files | grep -Ei '(^|/)(\.DS_Store|Thumbs\.db|\.idea/|\.vscode/|\.gradle/|build/|node_modules/)' >/dev/null; then warn "Generated or editor files appear tracked; review repository hygiene."; else pass "No common generated/editor directories tracked"; fi
if git ls-files | grep -Ei '\.(apk|aab|exe|msi|zip|tar\.gz)$' >/dev/null; then warn "Binary build/release artifacts are tracked; check for embedded credentials and unnecessary binaries."; else pass "No obvious release binaries tracked"; fi

section "GitHub publication and Actions configuration"
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  pass "GitHub CLI authenticated"
  META="$(gh repo view --json nameWithOwner,visibility,defaultBranchRef,hasIssuesEnabled,hasWikiEnabled,hasDiscussionsEnabled 2>/dev/null || true)"
  if [ -n "$META" ]; then echo "$META"; else warn "Could not read repository metadata through gh."; fi
  if gh secret list >/dev/null 2>&1; then pass "Repository Actions secret names are queryable (values remain hidden)"; else warn "Could not inspect Actions secret names."; fi
  if gh variable list >/dev/null 2>&1; then pass "Repository Actions variable names are queryable"; else warn "Could not inspect Actions variable names."; fi
  if gh api "repos/$(gh repo view --json nameWithOwner -q .nameWithOwner)/actions/artifacts" --jq '.artifacts | length' >/dev/null 2>&1; then pass "Actions artifact inventory is queryable"; else warn "Could not inspect Actions artifacts."; fi
  if gh api "repos/$(gh repo view --json nameWithOwner -q .nameWithOwner)/branches/$(git branch --show-current)/protection" >/dev/null 2>&1; then pass "Branch protection endpoint is readable"; else warn "Branch protection unavailable or not configured; verify manually."; fi
else
  warn "GitHub CLI is missing or unauthenticated; repository settings, Actions secrets, artifacts and branch protections were not inspected."
fi
if grep -RIlE 'pull_request_target|permissions:[[:space:]]*$|write-all' .github/workflows 2>/dev/null | grep -q .; then
  warn "Workflow files contain elevated-trigger/permission markers. Review every workflow's trigger, permissions and checkout trust boundary."
else pass "No obvious pull_request_target or write-all workflow markers"; fi
if [ -d .github/workflows ]; then
  WF="$(find .github/workflows -maxdepth 1 -type f | wc -l | tr -d ' ')"
  echo "Workflow files: $WF"
  grep -RInE 'permissions:|pull_request_target|workflow_dispatch|secrets\.' .github/workflows 2>/dev/null | sed -E 's/(secrets\.[A-Za-z0-9_]+).*/\1=[REDACTED]/' | head -80 || true
fi

section "Public-facing documentation and licensing"
if [ -f LICENSE ]; then pass "LICENSE file exists"; else warn "No LICENSE file: public visibility does not grant others permission to reuse the code. Consider an explicit license."; fi
if [ -f README.md ]; then pass "README exists"; else warn "README is missing"; fi
if grep -RInE '(127\.0\.0\.1|localhost)' README.md docs 2>/dev/null | head -10; then :; fi
if grep -RInE 'BEGIN (RSA |EC )?PRIVATE KEY|password[[:space:]]*[:=][[:space:]]*[^<]' README.md docs 2>/dev/null >/dev/null; then warn "Documentation may contain credential-like examples; review manually."; else pass "No obvious private-key/password patterns in README/docs"; fi

section "Summary"
echo "Passed: $PASS | Warnings: $WARN | Failures: $FAIL"
echo "This audit is a triage tool, not a guarantee. It cannot prove the absence of secrets, inspect private external copies, or automatically revoke credentials."
echo "Do NOT change repository visibility while any failure remains. Resolve warnings and rerun, especially install Gitleaks for a full history scan."
[ "$FAIL" -eq 0 ] || exit 1
[ "$WARN" -eq 0 ] || exit 2
exit 0
