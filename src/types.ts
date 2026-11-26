// Spec section 4. Every deviation is marked "변경:" with its reason.

// ───── ② Analyzer output ─────
export interface AnalysisResult {
  duration: number;
  sampleRate: number;
  bpm: number;
  beats: number[];
  downbeats: number[];
  beatsPerBar: number;
  bands: Record<BandId, Onset[]>;
  notes: Note[];
  frames: FrameFeatures[];
  frameHop: number;
  key: { tonic: PitchClass; scale: 'major' | 'minor'; strength: number };
  sections: Section[];
  global: GlobalStats;
  freeTime: boolean; // 변경: 12장 "박자가 없는 곡" 처리 여부를 Director에 전달
  seed: number; // 변경: 6장 PRNG 시드(오디오 해시)
  audible: { start: number; end: number }; // 변경: 5.1의 앞뒤 무음 위치
  notesFailed: boolean; // 변경: 노트 추출만 실패해도 나머지 결과로 계속 진행
}

export type BandId = 'low' | 'mid' | 'high';
export type PitchClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export interface Onset { time: number; strength: number }
export interface Note { start: number; end: number; midi: number; velocity: number }

export interface FrameFeatures {
  rms: number;
  centroid: number;
  chroma: number[];
  flux: number;
  spec: number[]; // 변경: 스펙트럼 패널용 24개 로그 대역(0~1)
  rmsSmooth: number; // 변경: 5.5의 평활값 저장
  centroidSmooth: number;
}

export interface Section {
  start: number; end: number;
  energy: number;
  label: 'intro' | 'verse' | 'build' | 'drop' | 'break' | 'outro';
}

export interface GlobalStats {
  meanEnergy: number;
  onsetDensity: number;
  meanCentroid: number;
  brightness: number; // 변경: 곡끼리 비교할 수 있는 실제 밝기(Hz). meanCentroid는 곡 안에서 정규화된 값
  dynamicRange: number;
}

// ───── ③ AutoDirector output ─────
export interface SceneScript {
  canvas: { width: 1080; height: 1920; fps: 30 | 60 };
  style: StylePreset;
  theme: Theme; // 변경: 분위기 또는 넣은 이미지에서 정한 색 테마
  layoutSeed: number; // 변경: 업로드마다 새로 뽑는 패널 배치 시드
  palette: Palette;
  rings: RingSpec[];
  timeline: TimelineEvent[];
  barDuration: (t: number) => number;
  seed: number;
  fade: { start: number; end: number }; // 변경: 6.6 outro 페이드아웃
}

export type RingRole = 'kick' | 'snare' | 'hat' | 'melody' | 'bass';

export interface RingSpec {
  id: string;
  role: RingRole;
  radius: number;
  steps: number; // 한 바퀴 칸 수 = 마디당 해상도 × barsPerRevolution
  barsPerRevolution: 1 | 2 | 4;
  // 변경: 6.4는 섹션별로 구하고 유클리드가 없으면 P를 쓰므로 단일 euclid 대신 배열로 저장
  guides: Guide[];
  hits: RingHit[];
  visibleFrom: number;
  visibleTo: number;
}

export interface Euclid { hits: number; steps: number; rotation: number }
export interface Guide { start: number; end: number; euclid?: Euclid; steps: number[] }

export interface RingHit {
  time: number;
  angle: number;
  strength: number;
  pitchClass?: PitchClass;
  duration?: number;
  offset?: number; // 변경: 화음이 겹치지 않게 음높이별 반지름 오프셋(px)
}

/** Hues the scheme runs between (degrees, may leave 0–360), and its saturation. */
export interface Theme {
  from: number; to: number; sat: number;
  jump?: boolean; // switch between the two hues instead of passing through those in between
}
export interface Palette { background: string; gradient: [string, string, string]; rings: string[]; accent: string; glow: string }
export type Mood = 'fresh' | 'calm' | 'warm' | 'dreamy' | 'passionate' | 'wistful';
export type StylePreset = 'calm' | 'groove' | 'energetic' | 'cinematic';

export interface TimelineEvent {
  time: number;
  type: 'ringEnter' | 'ringExit' | 'paletteShift' | 'flash' | 'zoomPulse' | 'styleChange';
  payload?: unknown;
}
