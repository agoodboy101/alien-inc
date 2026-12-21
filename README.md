# 에일리언 주식회사 (Alien Inc.)

트렌드에 관심 있는 사람이 쉬는 시간에, 지구인이 요즘 뭘 좋아하는지 AI 순위로 예측하며 노는 픽셀 주식 게임.

지구를 무력으로 뺏지 못한 외계인이 돈으로 지구를 사기로 했습니다. 지구 AI들의 브랜드 추천 순위를 도청해 주식을 굴리고, 번 돈으로 지구 땅을 사들이세요.
모든 점수와 순위는 GenRank.com API의 실제 데이터입니다.

## 플레이
1. 도청 장치로 정보 열람 (회차당 2개): 순위 기록, AI별 추천 차이, 출처 기사
2. 오를 것 같으면 매수, 떨어질 것 같으면 공매도
3. 다음 회차 → 실제 AI 순위 변화대로 정산
4. 사령관 임무 달성, 라이벌 외계인보다 빨리 지구 매입

## 실행 방법
1. `npm install`
2. 테스트 데이터로 바로 해보기: `npm run mock` → http://localhost:5173
3. 실제 데이터로 실행:
   - `.env.example`을 `.env`로 복사하고 GenRank API 키 입력
   - `npm i -g vercel` → `vercel login` → `npm start` → http://localhost:3000

## 기술
- 순수 HTML/CSS/JavaScript + Vite
- `api/genrank.js` Vercel 서버 함수: API 키 보호, 허용 경로만 호출, CDN 캐시

Source: GenRank.com · 각 상표는 해당 기업 소유이며 본 게임과 제휴 관계가 없습니다.
