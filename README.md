# 자격증 시험일정 검색

시험명(또는 정처기·한능검 같은 줄임말)을 입력하면 회차별 원서접수·시험·발표일과 D-day를 보여주는 정적 사이트입니다.
서버가 없고 GitHub Pages로 무료 배포되며, GitHub Actions가 매일 오전 6시(한국시간)에 공공데이터포털 API로 일정을 갱신합니다.

## 구조
- `index.html` : 검색 화면 (외부 프레임워크 없음)
- `data/manual.json` : 직접 관리하는 일정과 시험 목록 (API가 없는 국가공인 민간자격, API 실패 시 기본값)
- `data/exams.json` : 화면이 읽는 최종 데이터 (스크립트가 생성)
- `data/changes.json` : 일정이 바뀐 기록 (블로그 "일정 변경 알림" 글감)
- `scripts/update.mjs` : 갱신 스크립트
- `.github/workflows/update.yml` : 매일 갱신 + Pages 배포

## 처음 설정 (1회)
1. [공공데이터포털](https://www.data.go.kr/data/15074408/openapi.do)에서 「한국산업인력공단_국가자격 시험일정 조회 서비스」 활용신청 → 일반 인증키(Decoding) 복사
2. GitHub 저장소 Settings → Secrets and variables → Actions → `QNET_KEY` 이름으로 키 저장
3. Settings → Pages → Source를 **GitHub Actions**로 선택
4. Actions 탭에서 "시험일정 갱신 및 배포" 워크플로를 한 번 수동 실행

## 시험 추가
`data/manual.json`의 `exams`에 한 줄 추가합니다. 공단 종목코드(`jmCd`, 4자리)를 적으면 그 종목만의 일정(회차 미시행 반영)을 API로 따로 받아옵니다.

## 로컬 확인
```
node scripts/update.mjs          # 키 없이 manual.json만으로 생성
npx serve .                      # http://localhost:3000
```
