# Ringform

음악 파일(mp3/wav/m4a) 하나로 1080×1920 궤도 시각화 영상을 만드는 브라우저 앱. 서버로 보내는 데이터는 없습니다.

```
npm install
npm run dev      # 개발 서버
npm test         # 단위 테스트
npm run build    # dist/ 생성
```

- Vite 8은 OneDrive 폴더에서 모듈을 찾지 못해 Vite 7로 고정했습니다.
- 브라우저 검증: 콘솔에서 `await import('/tests/dev-harness.js'); await load(S.song())`
- 명세와 다르게 한 타입은 `src/types.ts`의 `변경:` 주석에 있습니다.
- 라이선스: Essentia.js가 AGPL-3.0입니다. 앱을 배포하면 전체 소스 공개 의무가 생길 수 있습니다.
