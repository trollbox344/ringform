import { Application } from 'pixi.js';
import { decode, SAMPLE_RATE, UserError } from './audio/decode';
import type { AnalyzeRequest, WorkerMessage } from './analysis/worker';
import AnalysisWorker from './analysis/worker?worker&inline'; // inline: a separate worker file is refused under file://
import { direct } from './director/index';
import { exportWebm } from './export/mediarecorder';
import { canExportMp4, exportMp4 } from './export/webcodecs';
import { fitRatio } from './render/layout';
import { Renderer } from './render/Renderer';
import type { AnalysisResult, SceneScript } from './types';
import { initDrop, initPicker } from './ui/DropZone';
import { closeMedia, isVideo, loadMedia, type Media } from './ui/media';
import { Player } from './ui/Player';
import { drawWave, Progress } from './ui/Progress';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const progress = new Progress($('progress'), $('bar'), $('progressLabel'));
const message = $('message'), wave = $<HTMLCanvasElement>('wave');
const playBtn = $<HTMLButtonElement>('play'), exportBtn = $<HTMLButtonElement>('export'), cancelBtn = $<HTMLButtonElement>('cancel');
const backBtn = $<HTMLButtonElement>('back'), remakeBtn = $<HTMLButtonElement>('remake');

const app = new Application();
const ready = app.init({
  width: 1080, height: 1920, resolution: 1, preference: 'webgl', antialias: true,
  preserveDrawingBuffer: true, autoStart: false, background: 0x000000,
}).then(() => $('stage').append(app.canvas));

let job = 0; // bumped for every new file so stale work is dropped
let worker: Worker | undefined, renderer: Renderer | undefined, player: Player | undefined, exporting: AbortController | undefined;
let media: Media | undefined, mediaJob = 0, stripUrl = '';
let song: { file: File; original: AudioBuffer; a: AnalysisResult } | undefined;

function analyze(req: AnalyzeRequest): Promise<AnalysisResult> {
  return new Promise((ok, fail) => {
    worker = new AnalysisWorker();
    // An error without a message means the worker script itself could not be fetched.
    worker.onerror = (e) => fail(e.message ? new Error(e.message)
      : new UserError('앱 서버에 연결할 수 없습니다. 서버를 다시 실행하고 페이지를 새로고침해 주세요.'));
    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.type === 'progress') progress.show(data.label, data.value / 100);
      else if (data.type === 'done') ok(data.result);
      else fail(new Error(data.message));
    };
    worker.postMessage(req, [req.mono.buffer, req.mono22.buffer]);
  });
}

function reset(): void {
  exporting?.abort();
  worker?.terminate();
  player?.destroy();
  renderer?.destroy();
  worker = renderer = player = song = undefined;
  showSetup();
}

function showSetup(): void {
  document.body.classList.remove('ready');
  remakeBtn.hidden = !song;
  message.textContent = '';
  for (const v of ['--page', '--sky', '--ink']) document.documentElement.style.removeProperty(v);
}

async function open(file: File): Promise<void> {
  const id = ++job;
  reset();
  $('name').textContent = file.name;
  wave.hidden = true;
  progress.show('파일 여는 중', 0);
  try {
    await ready;
    const { original, mono, mono22 } = await decode(file);
    if (id !== job) return;
    wave.hidden = false;
    drawWave(wave, mono);
    if (original.duration > 600) message.textContent = '10분이 넘는 곡입니다. 분석과 내보내기가 오래 걸릴 수 있습니다.';
    const a = await analyze({ mono, mono22, sampleRate: SAMPLE_RATE });
    if (id !== job) return;
    worker?.terminate();
    song = { file, original, a };
    player = new Player(original);
    if (a.notesFailed) message.textContent = '음 추출에 실패해 타악 링만 표시합니다.';
    showScene();
  } catch (e) {
    if (id !== job) return;
    console.error(e);
    message.textContent = e instanceof UserError ? e.message : '분석하지 못했습니다. 다른 파일로 다시 시도해 주세요.';
  } finally {
    if (id === job) progress.hide();
  }
}

/** (Re)builds the picture for the loaded song. Analysis is deterministic; the arrangement is drawn anew each time. */
function showScene(): void {
  if (!song || !player) return;
  const { file, original, a } = song, p = player;
  const script = direct(a, crypto.getRandomValues(new Uint32Array(1))[0], media?.theme);
  renderer?.destroy();
  const r = (renderer = new Renderer(app, script, a, media));
  const css = document.documentElement.style;
  css.setProperty('--page', `linear-gradient(160deg, ${script.palette.gradient.join(', ')})`);
  css.setProperty('--sky', script.palette.glow);
  css.setProperty('--ink', script.palette.accent);
  p.onFrame = (t) => r.render(t);
  p.onState = (on) => { playBtn.textContent = on ? '일시정지' : '재생'; };
  playBtn.onclick = () => (p.playing ? p.pause() : void p.play());
  exportBtn.onclick = () => void save(file, original, script, r, p);
  p.onFrame(p.time);
  document.body.classList.add('ready');
}

/** The first frame as an object URL, for the start screen's preview. */
function firstFrameUrl(m: Media): string {
  const { image } = m.frames[0], c = document.createElement('canvas');
  c.width = image.width;
  c.height = image.height;
  c.getContext('2d')!.drawImage(image, 0, 0);
  return c.toDataURL('image/jpeg', 0.85);
}

async function setMedia(file: File | null): Promise<void> {
  if (exporting) {
    message.textContent = '영상을 만드는 동안에는 이미지를 바꿀 수 없습니다.';
    return;
  }
  const id = ++mediaJob, shown = $('mediaName').textContent;
  try {
    if (file) $('mediaName').textContent = `${file.name} 불러오는 중…`; // videos take a moment to decode
    const next = file ? await loadMedia(file) : undefined;
    if (id !== mediaJob || exporting) {
      if (next) closeMedia(next);
      return;
    }
    const old = media;
    media = next;
    if (renderer) showScene(); // on the setup screen the image just waits
    if (old) closeMedia(old); // only after the scene drawing from it is gone
    URL.revokeObjectURL(stripUrl);
    stripUrl = file ? (isVideo(file) ? firstFrameUrl(next!) : URL.createObjectURL(file)) : ''; // CSS cannot show a video
    document.documentElement.style.setProperty('--strip', file ? `url("${stripUrl}")` : '');
    document.documentElement.style.setProperty('--ratio', next ? String(fitRatio(next.aspect)) : '');
    $('mediaName').textContent = file ? file.name : '';
    $('mediaClear').hidden = !file;
    message.textContent = '';
  } catch (e) {
    if (id !== mediaJob) return;
    $('mediaName').textContent = shown;
    message.textContent = e instanceof UserError ? e.message : '이미지를 넣지 못했습니다.';
  }
}

async function save(file: File, audio: AudioBuffer, script: SceneScript, r: Renderer, p: Player): Promise<void> {
  if (exporting) return;
  const ctl = (exporting = new AbortController());
  p.pause();
  playBtn.disabled = exportBtn.disabled = backBtn.disabled = true;
  cancelBtn.hidden = false;
  cancelBtn.onclick = () => ctl.abort();
  message.textContent = '';
  try {
    const task = {
      canvas: app.canvas, audio, size: script.canvas, signal: ctl.signal,
      render: (t: number) => r.render(t),
      progress: (v: number) => progress.show('영상 만드는 중', v),
    };
    const mp4 = await canExportMp4(script.canvas);
    if (!mp4) message.textContent = '이 브라우저는 mp4를 지원하지 않아 webm으로 실시간 녹화합니다. 탭을 닫거나 가리지 마세요.';
    const blob = await (mp4 ? exportMp4 : exportWebm)(task);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${file.name.replace(/\.[^.]+$/, '')}.${mp4 ? 'mp4' : 'webm'}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    message.textContent = `저장했습니다: ${link.download} (${(blob.size / 1e6).toFixed(1)} MB)`;
  } catch (e) {
    if (!ctl.signal.aborted) console.error(e);
    if (renderer === r) message.textContent = ctl.signal.aborted ? '내보내기를 취소했습니다.' : '영상을 만들지 못했습니다.';
  } finally {
    exporting = undefined;
    playBtn.disabled = exportBtn.disabled = backBtn.disabled = false;
    cancelBtn.hidden = true;
    if (renderer === r) {
      progress.hide();
      p.seek(p.time);
    }
  }
}

initPicker($<HTMLInputElement>('file'), (f) => void open(f));
initPicker($<HTMLInputElement>('media'), (f) => void setMedia(f));
initDrop((f) => void (f.type.startsWith('image/') || isVideo(f) ? setMedia(f) : open(f)));
// Back to the choices; the analysed song is kept so that only a new picture has to be made.
backBtn.onclick = () => {
  player?.pause(); // first: seeking while playing would resume
  player?.seek(0);
  renderer?.destroy();
  renderer = undefined;
  showSetup();
};
remakeBtn.onclick = showScene;
$('mediaClear').onclick = () => void setMedia(null);
ready.catch((e) => {
  console.error(e);
  message.textContent = 'WebGL을 사용할 수 없는 브라우저입니다.';
});
