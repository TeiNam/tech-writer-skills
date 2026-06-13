fidelity-auditor와 clarity-reviewer는 **서로 독립**이다. **한 메시지에 두 개의 읽기 전용 `{{T_AGENT}}` 호출을 동시에 보내** 병렬 실행한다(순차 금지). 둘 다 판정 파일만 {{T_WRITE}}하고 문서를 수정하지 않는다.
