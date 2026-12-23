set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TAG="$GITHUB_REF_NAME"
VERSION="${TAG#v}"

if ! gh release view "$TAG" > /dev/null 2>&1; then
	CHANGES="$(gh api "repos/$GH_REPO/releases/generate-notes" -f tag_name="$TAG" --jq .body)"

	NOTES="$(< "$ROOT/build/release/notes.md")"
	NOTES="${NOTES//@@RELEASE_NOTES@@/"$CHANGES"}"
	NOTES="${NOTES//@@DOWNLOAD@@/"https://github.com/$GH_REPO/releases/download/$TAG"}"
	NOTES="${NOTES//@@VERSION@@/"$VERSION"}"

	NOTES_FILE="$(mktemp)"
	printf '%s\n' "$NOTES" > "$NOTES_FILE"

	gh release create "$TAG" --title "RuneIDE $TAG" --notes-file "$NOTES_FILE" || true
fi

gh release upload "$TAG" "$@" --clobber
