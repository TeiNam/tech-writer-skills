#!/usr/bin/env node
// tech-writer 멀티 프로바이더 빌드.
// core/ (SSOT) + providers/<id>/ (어댑터) -> dist/<id>/ (프로바이더별 산출물)
//
// 사용법:
//   node scripts/build.mjs            # 모든 프로바이더 빌드
//   node scripts/build.mjs claude     # 특정 프로바이더만
//   node scripts/build.mjs --check    # 빌드하지 않고 dist 가 최신인지 검증(CI용, drift 시 비0 종료)
//
// 토큰 규약:
//   {{TOKEN}}        provider.json 의 tokens[TOKEN] 으로 치환
//   {{include:NAME}} providers/<id>/snippets/NAME.md 내용 삽입(삽입 후 토큰도 치환)
//   치환 후 남은 {{...}} 는 빌드 실패(오타·미정의 토큰 방지)

import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CORE = join(ROOT, "core");
const PROVIDERS = join(ROOT, "providers");
const DIST = join(ROOT, "dist");

// --check 모드: 디스크에 쓰지 않고 산출물을 메모리에 모아 기존 dist 와 대조한다.
const argv = process.argv.slice(2);
const CHECK = argv.includes("--check");
const emitted = new Map(); // 절대경로 -> 산출 내용 (항상 수집, CHECK 비교용)

const readText = (p) => readFileSync(p, "utf8");
const readJSON = (p) => JSON.parse(readText(p));
const writeText = (p, s) => {
  const content = s.endsWith("\n") ? s : s + "\n";
  emitted.set(p, content);
  if (CHECK) return; // 검증 모드는 디스크를 건드리지 않는다
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
};

// --- 렌더러: include 확장 -> 토큰 치환 -> 미해결 토큰 검사 ---
function render(text, provider, providerDir) {
  // 1) include 확장
  let out = text.replace(/\{\{include:([a-zA-Z0-9_-]+)\}\}/g, (_, name) => {
    const snip = join(providerDir, "snippets", `${name}.md`);
    if (!existsSync(snip)) {
      throw new Error(`[${provider.id}] 누락된 스니펫: snippets/${name}.md`);
    }
    return readText(snip).replace(/\n$/, "");
  });
  // 2) 토큰 치환
  out = out.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, key) => {
    if (!(key in provider.tokens)) {
      throw new Error(`[${provider.id}] 미정의 토큰: {{${key}}}`);
    }
    return provider.tokens[key];
  });
  // 3) 미해결 검사
  const leftover = out.match(/\{\{[^}]+\}\}/g);
  if (leftover) {
    throw new Error(`[${provider.id}] 미해결 플레이스홀더: ${[...new Set(leftover)].join(", ")}`);
  }
  return out;
}

// 도구 intent -> 프로바이더 도구명 (중복 제거, 순서 보존)
function mapTools(toolsIntent, provider) {
  const seen = new Set();
  const result = [];
  for (const t of toolsIntent) {
    const mapped = provider.toolMap[t] ?? t;
    if (!seen.has(mapped)) {
      seen.add(mapped);
      result.push(mapped);
    }
  }
  return result;
}

function yamlEscape(s) {
  // description 은 한 줄 YAML 스칼라. 콜론·따옴표 충돌을 피하려 항상 큰따옴표로 감싼다.
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function buildClaude(registry, provider, providerDir) {
  const outRoot = join(DIST, "claude");
  // 스킬 (오케스트레이터 = SKILL.md)
  const orchBody = render(readText(join(CORE, registry.skill.body)), provider, providerDir);
  const skillDesc = render(registry.skill.description, provider, providerDir);
  const skillFm = [
    "---",
    `name: ${registry.skill.name}`,
    `version: ${yamlEscape(registry.skill.version)}`,
    `description: ${yamlEscape(skillDesc)}`,
    "---",
    "",
  ].join("\n");
  writeText(join(outRoot, "skill", "SKILL.md"), skillFm + orchBody);

  // references (verbatim)
  for (const f of readdirSync(join(CORE, "references"))) {
    writeText(join(outRoot, "skill", "references", f), readText(join(CORE, "references", f)));
  }

  // 워커 에이전트 (.md + frontmatter)
  for (const a of registry.agents) {
    const body = render(readText(join(CORE, "agents", a.body)), provider, providerDir);
    const desc = render(a.description, provider, providerDir);
    const tools = mapTools(a.tools, provider).join(", ");
    const fm = [
      "---",
      `name: ${a.name}`,
      `description: ${yamlEscape(desc)}`,
      `model: ${provider.model}`,
      `tools: ${tools}`,
      "---",
      "",
    ].join("\n");
    writeText(join(outRoot, "agents", `${a.name}.md`), fm + body);
  }
  return { skill: 1, references: readdirSync(join(CORE, "references")).length, agents: registry.agents.length };
}

function buildKiro(registry, provider, providerDir) {
  const outRoot = join(DIST, "kiro");
  const skillRoot = join(outRoot, "skills", registry.skill.name);

  // 스킬 (frontmatter + 오케스트레이터 본문) — 발견성/패리티용
  const orchBody = render(readText(join(CORE, registry.skill.body)), provider, providerDir);
  const skillDesc = render(registry.skill.description, provider, providerDir);
  const skillFm = [
    "---",
    `name: ${registry.skill.name}`,
    `description: ${yamlEscape(skillDesc)}`,
    "---",
    "",
  ].join("\n");
  writeText(join(skillRoot, "SKILL.md"), skillFm + orchBody);

  // references (verbatim)
  for (const f of readdirSync(join(CORE, "references"))) {
    writeText(join(skillRoot, "references", f), readText(join(CORE, "references", f)));
  }

  // 오케스트레이터 에이전트 (tech-writer.json) — 본문을 prompt 에 내장(자기완결)
  const orch = registry.orchestrator;
  const orchTools = mapTools(orch.tools, provider);
  const workerNames = registry.agents.map((a) => a.name);
  // resources URI 스키마는 프로바이더마다 다르다(kiro=file://, ~ 확장 지원).
  // 빌더가 스키마를 하드코딩하지 않고 provider.json 의 토큰으로 외부화한다.
  const resourceUri = provider.tokens.SKILL_RESOURCE_URI;
  if (!resourceUri) {
    throw new Error(`[${provider.id}] provider.json 에 SKILL_RESOURCE_URI 토큰이 필요합니다(오케스트레이터 resources).`);
  }
  const orchAgent = {
    name: orch.name,
    description: render(orch.description, provider, providerDir),
    prompt: orchBody,
    tools: orchTools,
    allowedTools: mapTools(["read", "glob"], provider),
    toolsSettings: {
      crew: {
        availableAgents: workerNames,
        trustedAgents: workerNames,
      },
    },
    resources: [resourceUri],
  };
  if (provider.model) orchAgent.model = provider.model;
  writeText(join(outRoot, "agents", `${orch.name}.json`), JSON.stringify(orchAgent, null, 2));

  // 워커 에이전트 (.json, prompt = 본문)
  for (const a of registry.agents) {
    const body = render(readText(join(CORE, "agents", a.body)), provider, providerDir);
    const tools = mapTools(a.tools, provider);
    const agent = {
      name: a.name,
      description: render(a.description, provider, providerDir),
      prompt: body,
      tools,
      allowedTools: tools,
    };
    if (provider.model) agent.model = provider.model;
    writeText(join(outRoot, "agents", `${a.name}.json`), JSON.stringify(agent, null, 2));
  }
  return {
    skill: 1,
    references: readdirSync(join(CORE, "references")).length,
    agents: registry.agents.length + 1,
  };
}

const BUILDERS = { claude: buildClaude, kiro: buildKiro };

// CHECK 모드: 방금 메모리에 생성한 산출물(emitted)을 디스크의 dist 와 대조한다.
// 내용 불일치·신규 파일·삭제돼야 할 stale 파일을 모두 drift 로 본다.
function verifyDist(ids) {
  const drift = [];
  // 1) 생성돼야 할 파일: 누락·내용 불일치 검사
  for (const [absPath, expected] of emitted) {
    if (!existsSync(absPath)) {
      drift.push(`누락: dist/${relative(DIST, absPath)} (빌드 산출물이 커밋되지 않음)`);
      continue;
    }
    if (readText(absPath) !== expected) {
      drift.push(`불일치: dist/${relative(DIST, absPath)} (core/providers 수정 후 재빌드 누락)`);
    }
  }
  // 2) stale 파일: dist 에는 있으나 이번 빌드가 만들지 않은 파일
  const walk = (dir) => {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = join(dir, e.name);
      return e.isDirectory() ? walk(p) : [p];
    });
  };
  for (const id of ids) {
    for (const p of walk(join(DIST, id))) {
      if (!emitted.has(p)) {
        drift.push(`잔존(stale): dist/${relative(DIST, p)} (빌드가 더 이상 생성하지 않음)`);
      }
    }
  }
  return drift;
}

function main() {
  const registry = readJSON(join(CORE, "registry.json"));
  const requested = argv.filter((a) => !a.startsWith("--"));
  const ids = requested.length ? requested : readdirSync(PROVIDERS).filter((d) => existsSync(join(PROVIDERS, d, "provider.json")));

  for (const id of ids) {
    const providerDir = join(PROVIDERS, id);
    const provider = readJSON(join(providerDir, "provider.json"));
    const builder = BUILDERS[id];
    if (!builder) {
      throw new Error(`알 수 없는 프로바이더: ${id} (빌더 미구현)`);
    }
    // registry 파생 토큰(프로바이더 무관)을 주입한다. 버전은 registry.skill.version 단일 SSOT.
    provider.tokens.VERSION = registry.skill.version;
    if (!CHECK) rmSync(join(DIST, id), { recursive: true, force: true });
    const stats = builder(registry, provider, providerDir);
    const verb = CHECK ? "검증" : "빌드";
    console.log(`✓ ${provider.label} (${id}) ${verb}  [skill:${stats.skill}, references:${stats.references}, agents:${stats.agents}]`);
  }

  if (CHECK) {
    const drift = verifyDist(ids);
    if (drift.length) {
      console.error(`\n✗ dist 가 core/providers 와 어긋났습니다(${drift.length}건). \`node scripts/build.mjs\` 후 커밋하세요:`);
      for (const d of drift) console.error(`  - ${d}`);
      process.exit(1);
    }
    console.log("dist 최신 상태 확인 — drift 없음.");
    return;
  }
  console.log("빌드 완료.");
}

main();
