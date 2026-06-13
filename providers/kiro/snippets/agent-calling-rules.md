**모델:** 각 에이전트 설정의 기본 모델을 사용한다(필요 시 스테이지 `model`로 오버라이드).

**호출 방식:** 오케스트레이터(`tech-writer` 에이전트)가 `{{T_AGENT}}` 도구의 스테이지 `role`로 워커 에이전트명을 지정해 실행한다. 워커는 `{{AGENTS_INSTALL_DIR}}`에 설치되고 부모의 `toolsSettings.crew.availableAgents`에 등록돼야 한다. 워커는 sub-subagent를 만들 수 없으므로 `tech-writer`는 항상 최상위(사용자 대면) 에이전트로 실행한다. 핸드오프는 `_workspace` 파일로 중계한다.
