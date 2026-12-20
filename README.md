# 시험일정 검색

공무원·자격증·전문자격사·수능 등 주요 시험을 시험명(또는 9급·정처기·한능검 같은 줄임말)으로 입력하면 회차별 원서접수·시험·발표일과 D-day를 보여주는 정적 사이트입니다.
서버가 없고 GitHub Pages로 무료 배포됩니다. 공공데이터포털은 해외 서버(GitHub Actions) 접속을 막기 때문에, 한국에 있는 PC가 매일 일정을 받아 `data/raw/qnet.json`으로 올리고, 그 업로드를 계기로 GitHub Actions가 사이트를 다시 만들어 배포합니다.

## 구조
- `index.html` : 검색 화면 (외부 프레임워크 없음)
- `data/manual.json` : 직접 관리하는 일정과 시험 목록 (API가 없는 국가공인 민간자격, API 실패 시 기본값)
- `data/exams.json` : 화면이 읽는 최종 데이터 (스크립트가 생성)
- `data/changes.json` : 일정이 바뀐 기록 (블로그 "일정 변경 알림" 글감)
- `scripts/update.mjs` : 갱신 스크립트
- `.github/workflows/update.yml` : 매일 갱신 + Pages 배포

## PC 자동 갱신 설치 (Windows, 1회)
1. GitHub에서 [fine-grained 토큰](https://github.com/settings/personal-access-tokens/new) 발급: Repository access는 `exam-schedule`만, Permissions는 Contents: Read and write
2. PowerShell을 열고 아래 한 줄 실행 → 공공데이터포털 인증키(Decoding)와 토큰을 붙여 넣기
```
powershell -NoProfile -ExecutionPolicy Bypass -Command "iwr -UseBasicParsing https://raw.githubusercontent.com/readmalone/exam-schedule/main/scripts/pc/install.ps1 -OutFile $env:TEMP\exam-install.ps1; & $env:TEMP\exam-install.ps1"
```
- 작업 스케줄러에 `ExamScheduleUpdater`(매일 9시, PC가 꺼져 있었으면 켜진 뒤 실행)가 등록됩니다.
- 키는 이 Windows 사용자만 풀 수 있게 암호화되어 `%LOCALAPPDATA%\exam-schedule\config.json`에 저장됩니다.
- 실행 기록: `%LOCALAPPDATA%\exam-schedule\update.log`
- 제거: `Unregister-ScheduledTask ExamScheduleUpdater` 후 위 폴더 삭제

## (참고) 처음 저장소 설정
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
