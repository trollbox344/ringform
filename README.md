# Ringform

음악 파일(mp3/wav/m4a) 하나로 1080×1920 궤도 시각화 영상을 만드는 브라우저 앱. 서버로 보내는 데이터는 없습니다.

```
npm install
npm run dev      # 개발 서버
npm test         # 단위 테스트
npm run build    # dist/index.html 한 파일 생성
```

`npm run build`의 결과는 코드·분석 Worker·음 추출 모델이 모두 들어간 `dist/index.html` 한 파일입니다(약 7MB). 더블클릭해 `file://`로 열어도, 웹 서버에 그대로 올려도 동작합니다.

- Vite 8은 OneDrive 폴더에서 모듈을 찾지 못해 Vite 7로 고정했습니다.
- 브라우저 검증: 콘솔에서 `await import('/tests/dev-harness.js'); await load(S.song())`
- 명세와 다르게 한 타입은 `src/types.ts`의 `변경:` 주석에 있습니다.
- 라이선스: Essentia.js가 AGPL-3.0입니다. 앱을 배포하면 전체 소스 공개 의무가 생길 수 있습니다.
