// Builds data/timeline.json and assets/soundtrack.wav from per-line narration WAVs.
// Usage: node audio.cjs <voice-dir>   (voice-dir holds line00.wav ... lineNN.wav, one per narration line)
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const voiceDir = path.resolve(process.argv[2] || "../brag-output/work/voice");
const LINES = JSON.parse(fs.readFileSync(path.join(__dirname, "data/narration.json"), "utf8"));
const ff = (args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
const dur = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString();

// 1. trim silence, 2. lay lines on a timeline with a pause between scenes
const LEAD = 0.6, GAP = 0.9, EXTRA_BEFORE_FIX = 0.6;
let t = LEAD;
const scenes = LINES.map((_, i) => {
  const src = path.join(voiceDir, `line${String(i).padStart(2, "0")}.wav`);
  const out = path.join(voiceDir, `t${String(i).padStart(2, "0")}.wav`);
  ff(["-i", src, "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse", out]);
  const scene = { i, voice: +t.toFixed(2), dur: +dur(out).toFixed(2), file: out };
  t += scene.dur + GAP + (i === 8 ? EXTRA_BEFORE_FIX : 0);
  return scene;
});
const total = +(t + 1.4).toFixed(2);
fs.writeFileSync(path.join(__dirname, "data/timeline.json"), JSON.stringify({ total, scenes: scenes.map(({ file, ...s }) => s) }, null, 1));

// 3. voice track
const inputs = scenes.flatMap((s) => ["-i", s.file]);
const delays = scenes.map((s, i) => `[${i}]adelay=${Math.round(s.voice * 1000)}|${Math.round(s.voice * 1000)},aresample=44100[v${i}]`).join(";");
const mix = scenes.map((_, i) => `[v${i}]`).join("") + `amix=inputs=${scenes.length}:normalize=0,highpass=f=90,equalizer=f=3000:t=q:w=1.2:g=2,aecho=0.8:0.5:38:0.08,apad=whole_dur=${total}[voice]`;
const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "rg-audio-"));
ff([...inputs, "-filter_complex", `${delays};${mix}`, "-map", "[voice]", "-ac", "2", path.join(tmp, "voice.wav")]);

// 4. soft C-major pad + low pulse, then duck under the voice and master to -16 LUFS
const pad = `sine=f=130.81:d=${total}[a];sine=f=196:d=${total}[b];sine=f=261.63:d=${total}[c];sine=f=329.63:d=${total}[d];sine=f=65.41:d=${total}[e];` +
  `[a][b][c][d]amix=inputs=4:normalize=1,tremolo=f=0.15:d=0.5,lowpass=f=900,volume=0.5[p];` +
  `[e]volume=0.35,tremolo=f=1.0:d=0.6,lowpass=f=200[l];[p][l]amix=inputs=2:normalize=0,aecho=0.8:0.7:420|700:0.25|0.18,afade=t=in:d=3,afade=t=out:st=${(total - 4).toFixed(2)}:d=4,volume=0.55[m]`;
ff(["-filter_complex", pad, "-map", "[m]", "-ac", "2", "-ar", "44100", path.join(tmp, "music.wav")]);
ff(["-i", path.join(tmp, "music.wav"), "-i", path.join(tmp, "voice.wav"), "-filter_complex",
  "[0]volume=0.22[m];[1]asplit=2[v][sc];[m][sc]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[md];[md][v]amix=inputs=2:normalize=0,alimiter=limit=0.9,loudnorm=I=-16:TP=-1.5:LRA=11[out]",
  "-map", "[out]", "-ar", "44100", path.join(__dirname, "assets/soundtrack.wav")]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log("timeline total", total, "s; soundtrack written");
