// Seeded, pure-JS audio degradations applied to the PCM of a spoken utterance BEFORE it is recorded to webm/opus and sent to real
// Whisper. No ffmpeg/sox needed (neither is installed on the dev machine). Pitch and tempo are coupled in "rate" (plain resampling).
"use strict";

const KINDS = ["noise_white", "noise_pink", "noise_babble", "noise_music", "reverb", "rate", "phone", "clip", "lowbit", "overlap_voice", "pad_silence"];

const rms = (x) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)) || 1e-9; };
const clamp = (v) => (v > 1 ? 1 : v < -1 ? -1 : v);

function resample(x, ratio) { // ratio > 1 = faster and higher
  const n = Math.max(1, Math.floor(x.length / ratio));
  const out = new Array(n);
  for (let i = 0; i < n; i++) { const p = i * ratio, j = Math.floor(p), f = p - j; out[i] = (x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f; }
  return out;
}
function whiteNoise(n, rng) { const o = new Array(n); for (let i = 0; i < n; i++) o[i] = rng.next() * 2 - 1; return o; }
function pinkish(n, rng) { const o = new Array(n); let y = 0; for (let i = 0; i < n; i++) { y = 0.985 * y + 0.015 * (rng.next() * 2 - 1); o[i] = y; } return o; }
function music(n, sr) { const o = new Array(n); for (let i = 0; i < n; i++) { const t = i / sr; o[i] = (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t)) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 2 * t)); } return o; }
function babble(n, sr, rng, source) {
  if (!source || !source.length) { const p = pinkish(n, rng); return p.map((v, i) => v * (0.5 + 0.5 * Math.sin((2 * Math.PI * 4 * i) / sr))); }
  const o = new Array(n).fill(0);
  for (const r of [0.9, 1.0, 1.12]) { const s = resample(source, r); const off = Math.floor(rng.next() * s.length); for (let i = 0; i < n; i++) o[i] += s[(i + off) % s.length]; }
  return o;
}
function reverb(x, sr) { // three feedback combs: a small room
  const out = x.slice(); const pad = Math.floor(sr * 0.25); for (let i = 0; i < pad; i++) out.push(0);
  for (const [ms, g] of [[29, 0.45], [37, 0.38], [53, 0.3]]) { const d = Math.floor((sr * ms) / 1000); for (let i = d; i < out.length; i++) out[i] += g * out[i - d] * 0.6; }
  return out;
}
function phone(x, sr) { // ~300-3400 Hz band, then 8 kHz sample-and-hold
  let lp = 0, hp = 0, prev = 0; const aL = Math.exp((-2 * Math.PI * 3400) / sr), aH = Math.exp((-2 * Math.PI * 300) / sr);
  const o = new Array(x.length); const hold = Math.max(1, Math.round(sr / 8000)); let h = 0;
  for (let i = 0; i < x.length; i++) { lp = (1 - aL) * x[i] + aL * lp; hp = aH * (hp + lp - prev); prev = lp; if (i % hold === 0) h = hp; o[i] = h; }
  const g = rms(x) / rms(o); return o.map((v) => v * g);
}
function mixAt(base, other, gain, offset = 0) { const out = base.slice(); for (let i = 0; i < other.length && i + offset < out.length; i++) out[i + offset] += other[i] * gain; return out; }

/** spec: { kinds: [...], snr (dB), rate (0.85..1.2), gain (clip drive) }.  extras: { babble: pcm, background: pcm of another voice }. Returns { samples, applied }. */
function degrade(samples, sr, spec, rng, extras = {}) {
  let x = Array.from(samples); const speechRms = rms(x);
  const kinds = spec.kinds || [];
  const applied = [];
  if (kinds.includes("rate")) { x = resample(x, spec.rate || 1.1); applied.push(`rate x${(spec.rate || 1.1).toFixed(2)}`); }
  if (kinds.includes("reverb")) { x = reverb(x, sr); applied.push("reverb"); }
  if (kinds.includes("phone")) { x = phone(x, sr); applied.push("phone-band 8k"); }
  if (kinds.includes("lowbit")) { x = x.map((v) => Math.round(v * 64) / 64); applied.push("6-bit"); }
  if (kinds.includes("clip")) { const g = spec.gain || 4; x = x.map((v) => clamp(v * g)); applied.push(`clip x${g}`); }
  if (kinds.includes("pad_silence")) { const lead = Math.floor(sr * (0.6 + rng.next() * 1.2)), tail = Math.floor(sr * (0.6 + rng.next() * 1.2)); x = [...new Array(lead).fill(0), ...x, ...new Array(tail).fill(0)]; applied.push("silence pad"); }
  const noiseKind = ["noise_white", "noise_pink", "noise_babble", "noise_music"].find((k) => kinds.includes(k));
  if (noiseKind) {
    const n = x.length; const noise = noiseKind === "noise_white" ? whiteNoise(n, rng) : noiseKind === "noise_pink" ? pinkish(n, rng) : noiseKind === "noise_music" ? music(n, sr) : babble(n, sr, rng, extras.babble);
    const snr = spec.snr == null ? 10 : spec.snr; const k = speechRms / (rms(noise) * Math.pow(10, snr / 20));
    x = x.map((v, i) => v + noise[i] * k); applied.push(`${noiseKind} @${snr}dB`);
  }
  if (kinds.includes("overlap_voice") && extras.background) {
    const off = Math.floor(rng.next() * Math.min(x.length / 3, sr * 0.8)); const bg = extras.background; const g = (speechRms / rms(bg)) * 0.9; // nearly as loud as the speaker
    x = mixAt(x, bg, g, off); applied.push("second voice over");
  }
  return { samples: x.map(clamp), applied };
}

function randomSpec(rng, { forceKinds } = {}) {
  const kinds = forceKinds || rng.sample(KINDS.filter((k) => k !== "overlap_voice"), rng.pick([1, 1, 2]));
  return { kinds: [...new Set(kinds)], snr: rng.pick([20, 10, 5, 0]), rate: rng.pick([0.85, 0.92, 1.1, 1.2]), gain: rng.pick([3, 6]) };
}

module.exports = { KINDS, degrade, randomSpec, rms, resample };
