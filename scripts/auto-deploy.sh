#!/usr/bin/env bash
# Automatic deployment entry point on the VM. Install as root-owned
# /opt/chalkline/bin/auto-deploy. GitHub Actions reaches it only through the
# deploy user's forced SSH command and sends "COMMIT IMAGE@DIGEST" on stdin.
set -euo pipefail
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }

checkout=${AUTO_DEPLOY_CHECKOUT:-/opt/chalkline/app}
repo_url=https://github.com/ubclaunchpad/chalkline.git

read -r commit image extra || fail 'Expected "COMMIT IMAGE@DIGEST" on stdin.'
[[ -z ${extra:-} ]] || fail 'Expected exactly a commit and an image.'
[[ $commit =~ ^[0-9a-f]{40}$ ]] || fail 'Commit must be a full 40-character SHA.'
[[ $image =~ ^ghcr\.io/ubclaunchpad/chalkline@sha256:[0-9a-f]{64}$ ]] ||
  fail 'Image must be ghcr.io/ubclaunchpad/chalkline@sha256:DIGEST.'

# A checkout only automation uses, so a teammate's working copy is never moved.
if [[ ! -d $checkout/.git ]]; then
  git clone --quiet "$repo_url" "$checkout"
fi
git -C "$checkout" fetch --quiet origin dev
# Only merged code reaches the server, even if the deploy key leaks.
git -C "$checkout" merge-base --is-ancestor "$commit" origin/dev ||
  fail "Commit $commit is not on dev."
git -C "$checkout" checkout --quiet --force --detach "$commit"

exec "$checkout/scripts/deploy.sh" "$image"
