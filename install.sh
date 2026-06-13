#!/usr/bin/env bash
# tech-writer 프로바이더별 설치 스크립트 (멱등 — 재설치 시 stale 파일 자동 정리)
#
# 사용법:
#   ./install.sh claude        # ~/.claude 에 설치
#   ./install.sh kiro          # ~/.kiro (또는 $KIRO_HOME) 에 설치
#   ./install.sh kiro --build  # 설치 전 dist 재빌드(node 필요)
#
# dist/ 는 빌드 산출물이다. core/ 를 수정했으면 `node scripts/build.mjs` 후 설치한다.
set -euo pipefail

PROVIDER="${1:-}"
REBUILD="${2:-}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_NAME="tech-writer"
# 에이전트 디렉토리는 다른 프로젝트와 공유한다. 이전 설치가 남긴 에이전트 파일명을
# 이 매니페스트(스킬 디렉토리 = 우리 소유)에 기록해, 재설치 시 그 파일만 정확히 제거한다.
MANIFEST_NAME=".installed-agents.manifest"

usage() {
  echo "사용법: ./install.sh <claude|kiro> [--build]" >&2
  exit 1
}

[ -z "$PROVIDER" ] && usage

if [ "$REBUILD" = "--build" ]; then
  command -v node >/dev/null 2>&1 || { echo "node 가 필요합니다(--build)." >&2; exit 1; }
  node "$ROOT/scripts/build.mjs" "$PROVIDER"
fi

# 이전 설치가 남긴 에이전트 파일을 제거한다(공유 디렉토리에서 우리 것만).
# $1 = 에이전트 디렉토리, $2 = 매니페스트 경로
remove_stale_agents() {
  local agents_dir="$1" manifest="$2"
  [ -f "$manifest" ] || return 0
  while IFS= read -r fname; do
    [ -n "$fname" ] || continue
    rm -f "$agents_dir/$fname"
  done < "$manifest"
}

# 설치한 에이전트 파일명을 매니페스트에 기록한다(다음 재설치의 정리 대상).
# $1 = 소스 에이전트 디렉토리(dist), $2 = glob 확장자, $3 = 매니페스트 경로
write_manifest() {
  local src_dir="$1" ext="$2" manifest="$3"
  : > "$manifest"
  local f
  for f in "$src_dir"/*."$ext"; do
    [ -e "$f" ] || continue
    basename "$f" >> "$manifest"
  done
}

case "$PROVIDER" in
  claude)
    DIST="$ROOT/dist/claude"
    [ -d "$DIST" ] || { echo "dist/claude 없음. 먼저 'node scripts/build.mjs claude' 실행." >&2; exit 1; }
    SKILLS_DIR="$HOME/.claude/skills/$SKILL_NAME"
    AGENTS_DIR="$HOME/.claude/agents"
    MANIFEST="$SKILLS_DIR/$MANIFEST_NAME"

    # 1) 공유 에이전트 디렉토리에서 이전 설치분 정리(매니페스트가 사라지기 전에)
    remove_stale_agents "$AGENTS_DIR" "$MANIFEST"
    # 2) 스킬 디렉토리는 전용이므로 통째로 교체(제거된 reference 등 stale 정리)
    rm -rf "$SKILLS_DIR"
    mkdir -p "$SKILLS_DIR" "$AGENTS_DIR"
    cp -R "$DIST/skill/." "$SKILLS_DIR/"
    cp "$DIST"/agents/*.md "$AGENTS_DIR/"
    # 3) 이번에 설치한 에이전트 목록 기록
    write_manifest "$DIST/agents" "md" "$MANIFEST"
    echo "✓ Claude Code 설치 완료"
    echo "  스킬:      $SKILLS_DIR"
    echo "  에이전트:  $AGENTS_DIR (5종)"
    ;;
  kiro)
    DIST="$ROOT/dist/kiro"
    [ -d "$DIST" ] || { echo "dist/kiro 없음. 먼저 'node scripts/build.mjs kiro' 실행." >&2; exit 1; }
    KIRO_ROOT="${KIRO_HOME:-$HOME/.kiro}"
    SKILLS_DIR="$KIRO_ROOT/skills/$SKILL_NAME"
    AGENTS_DIR="$KIRO_ROOT/agents"
    MANIFEST="$SKILLS_DIR/$MANIFEST_NAME"

    # 1) 공유 에이전트 디렉토리에서 이전 설치분 정리(매니페스트가 사라지기 전에)
    remove_stale_agents "$AGENTS_DIR" "$MANIFEST"
    # 2) 스킬 디렉토리는 전용이므로 통째로 교체
    rm -rf "$SKILLS_DIR"
    mkdir -p "$SKILLS_DIR" "$AGENTS_DIR"
    cp -R "$DIST/skills/$SKILL_NAME/." "$SKILLS_DIR/"
    cp "$DIST"/agents/*.json "$AGENTS_DIR/"
    # 3) 이번에 설치한 에이전트 목록 기록
    write_manifest "$DIST/agents" "json" "$MANIFEST"
    echo "✓ Kiro CLI 설치 완료"
    echo "  스킬·룰북:        $SKILLS_DIR"
    echo "  오케스트레이터:   $AGENTS_DIR/$SKILL_NAME.json"
    echo "  워커 에이전트:    $AGENTS_DIR (5종)"
    echo ""
    echo "진입: kiro-cli chat --agent $SKILL_NAME"
    ;;
  *)
    echo "알 수 없는 프로바이더: $PROVIDER" >&2
    usage
    ;;
esac
