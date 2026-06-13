fidelity-auditor와 clarity-reviewer는 **서로 독립**이다. **`{{T_AGENT}}` 도구 한 번에 `depends_on`이 없는 두 스테이지(fidelity·clarity)로 정의해** 병렬 실행한다(DAG의 fan-out). 둘 다 판정 파일만 {{T_WRITE}}하고 문서를 수정하지 않는다.
