// Sonidos de los oficios sintetizados con WebAudio (sin archivos): silbido del lanzamiento de la caña, plof del
// flotador, chapoteo de la picada, carrete al recoger, tajo de hoz en la hierba, golpe de pico en la roca, corte del
// cuchillo y el tintineo del golpe perfecto. Volumen por distancia a la cámara y panorámica según hacia dónde mira
// (como combatSound.ts). El motor trabaja sobre un BaseAudioContext: `renderTest` lo renderiza fuera de línea.
import * as THREE from "three";

export type GatherSfx = "cast" | "plop" | "bite" | "reel" | "catch" | "sickle" | "pick" | "knife" | "perfect";

const VOL_DEFAULT = 0.7, MASTER = 0.6;
/** Ajuste de nivel por sonido (medido con renderTest a 3 m: picos de ~0,1 a 0,26, sin saturar todos a la vez). */
const TRIM: Record<GatherSfx, number> = { cast: 2.2, plop: 3.2, bite: 2, reel: 3.5, catch: 2.8, sickle: 0.95, pick: 2.2, knife: 3.5, perfect: 1.2 };
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** Ganancia por distancia (m): las faenas son sonidos pequeños, se apagan antes que el combate. */
export const gatherGain = (d: number, own: boolean) => (own ? 1 : 0.7) * Math.min(1, (own ? 10 : 6) / Math.max(d, 0.001)) * (1 - smooth(18, 38, d));

function makeEngine(ctx: BaseAudioContext, dest: AudioNode) {
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  let voices = 0;
  const last = new Map<GatherSfx, number>();
  const bus = (gain: number, pan: number) => {
    const g = ctx.createGain(); g.gain.value = gain;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p).connect(dest); } else g.connect(dest);
    return g;
  };
  const nz = (t: number, dur: number, rate = 1) => { const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true; n.playbackRate.value = rate; n.start(t, rnd(0, 0.9)); n.stop(t + dur); return n; };
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const env = (t: number, peak: number, a: number, d: number) => { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + d); return g; };
  const burst = (t: number, out: AudioNode, type: BiquadFilterType, f: number, q: number, peak: number, a: number, d: number, f2?: number) => {
    const b = filt(type, f, q); if (f2) { b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(f2, t + d); }
    nz(t, d + 0.02).connect(b).connect(env(t, peak, a, d)).connect(out);
  };
  const tone = (t: number, out: AudioNode, type: OscillatorType, f0: number, f1: number, peak: number, a: number, d: number) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d);
    o.connect(env(t, peak, a, d)).connect(out); o.start(t); o.stop(t + d + 0.02);
  };

  const SFX: Record<GatherSfx, (t: number, out: AudioNode, p: number) => number> = {
    // silbido de la vara al lanzar: ruido de banda que sube y baja, y el zumbido del sedal que sale
    cast: (t, out, p) => { burst(t, out, "bandpass", 600 * p, 3, 0.6, 0.12, 0.3, 2600 * p); burst(t + 0.18, out, "bandpass", 3800 * p, 6, 0.18, 0.05, 0.45, 2200); return 0.7; },
    // plof del flotador: "gota" grave (seno que sube rápido) y salpicadura corta
    plop: (t, out, p) => { tone(t, out, "sine", 260 * p, 720 * p, 0.55, 0.004, 0.09); burst(t + 0.01, out, "bandpass", 1600, 1.2, 0.3, 0.004, 0.16, 700); return 0.25; },
    // picada: chapoteo (ruido que baja) con dos gotas
    bite: (t, out, p) => {
      burst(t, out, "bandpass", 1900 * p, 1, 0.7, 0.01, 0.35, 450); tone(t + 0.03, out, "sine", 320 * p, 900 * p, 0.35, 0.004, 0.08);
      tone(t + 0.16, out, "sine", 420 * p, 1100 * p, 0.25, 0.004, 0.07); return 0.45;
    },
    // carrete: trinquete (clics rápidos y regulares) durante ~0,9 s
    reel: (t, out, p) => {
      const n = 22, dur = 0.9;
      for (let i = 0; i < n; i++) { const at = t + (i / n) * dur * (1 - i / (n * 4)); burst(at, out, "bandpass", 3600 * p, 8, 0.35, 0.001, 0.018); tone(at, out, "square", 1400 * p, 1300 * p, 0.03, 0.001, 0.012); }
      return 1;
    },
    // el pez sale del agua: chapoteo vivo y un coletazo
    catch: (t, out, p) => { burst(t, out, "bandpass", 2400 * p, 0.8, 0.75, 0.005, 0.3, 600); for (let i = 0; i < 3; i++) burst(t + 0.25 + i * 0.07, out, "bandpass", 1300 * p, 2, 0.2, 0.003, 0.05); return 0.5; },
    // tajo de hoz: "fsss" que corta y crujido de tallos
    sickle: (t, out, p) => {
      burst(t, out, "bandpass", 1200 * p, 1.5, 0.45, 0.05, 0.16, 5200 * p);
      for (let i = 0; i < 5; i++) burst(t + 0.09 + i * rnd(0.01, 0.025), out, "highpass", rnd(2500, 4200), 2, rnd(0.25, 0.45), 0.001, 0.025);
      burst(t + 0.1, out, "lowpass", 900, 0.7, 0.18, 0.01, 0.2, 300); return 0.4;
    },
    // pico contra roca: clanc metálico (parciales inarmónicos cortos), golpe sordo y gravilla
    pick: (t, out, p) => {
      for (const [f, a, d] of [[1180, 0.22, 0.16], [2650, 0.14, 0.12], [3920, 0.1, 0.08], [5300, 0.06, 0.05]] as const) tone(t, out, "sine", f * p, f * p * 0.98, a, 0.001, d);
      tone(t, out, "sine", 140 * p, 55, 0.7, 0.003, 0.14); burst(t, out, "highpass", 3000, 0.7, 0.4, 0.001, 0.03);
      for (let i = 0; i < 6; i++) burst(t + 0.05 + i * rnd(0.02, 0.05), out, "bandpass", rnd(1800, 4000), 5, rnd(0.08, 0.2), 0.001, 0.025);
      return 0.45;
    },
    // cuchillo: corte húmedo y apagado
    knife: (t, out, p) => { burst(t, out, "bandpass", 900 * p, 1.6, 0.35, 0.02, 0.18, 2400 * p); burst(t + 0.05, out, "lowpass", 500, 0.8, 0.2, 0.01, 0.14); return 0.25; },
    // golpe perfecto: dos campanillas en quinta
    perfect: (t, out, p) => { tone(t, out, "triangle", 1318 * p, 1318 * p, 0.3, 0.004, 0.5); tone(t + 0.07, out, "triangle", 1976 * p, 1976 * p, 0.22, 0.004, 0.55); return 0.65; },
  };

  return {
    play(kind: GatherSfx, gain: number, pan: number, pitch = 1): boolean {
      if (gain < 0.02 || voices >= 12) return false;
      const t = ctx.currentTime, prev = last.get(kind);
      if (prev !== undefined && t - prev < 0.03) return false;
      last.set(kind, t); voices++;
      const life = SFX[kind](t, bus(gain * TRIM[kind], pan), pitch * rnd(0.95, 1.05));
      if (typeof setTimeout === "function" && ctx instanceof AudioContext) setTimeout(() => voices--, life * 1000 + 200); else voices--;
      return true;
    },
  };
}

function master(ctx: BaseAudioContext, vol: number) {
  const g = ctx.createGain(); g.gain.value = vol * MASTER;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.15;
  g.connect(comp).connect(ctx.destination);
  return g;
}

export type GatherSound = ReturnType<typeof createGatherSound>;
export function createGatherSound(camera: THREE.Camera) {
  let ctx: AudioContext | null = null, eng: ReturnType<typeof makeEngine> | null = null, out: GainNode | null = null, vol = VOL_DEFAULT;
  const unlock = () => {
    if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return; }
    try { ctx = new AudioContext(); } catch { return; }
    out = master(ctx, vol); eng = makeEngine(ctx, out);
  };
  for (const ev of ["keydown", "pointerdown"]) addEventListener(ev, unlock, { capture: true });
  const dir = new THREE.Vector3();
  return {
    /** Suena `kind` en el punto (x, y, z). `own`: es tu faena (más presente). */
    play(kind: GatherSfx, x: number, y: number, z: number, own = false, pitch = 1) {
      if (!eng || !ctx || ctx.state !== "running") return;
      const c = camera.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, y - c.y, dz);
      camera.getWorldDirection(dir);
      const rx = -dir.z, rz = dir.x, rl = Math.hypot(rx, rz) || 1;
      const pan = d < 2.5 ? 0 : clamp((dx * rx + dz * rz) / (rl * d), -1, 1) * 0.8;
      eng.play(kind, gatherGain(d, own), pan, pitch);
    },
    setVolume(v: number) { vol = clamp(v); if (out && ctx) out.gain.setTargetAtTime(vol * MASTER, ctx.currentTime, 0.05); },
  };
}

/** Prueba fuera de línea: renderiza los sonidos (`at` en s) y devuelve pico y RMS. */
export async function renderTest(seq: { kind: GatherSfx; at?: number; dist?: number; own?: boolean }[], seconds = 1.5, vol = VOL_DEFAULT) {
  const rate = 32000, oc = new OfflineAudioContext(2, Math.ceil(rate * seconds), rate);
  const eng = makeEngine(oc, master(oc, vol));
  const byTime = new Map<number, typeof seq>();
  for (const s of seq) { const at = Math.round((s.at ?? 0) * 100) / 100; byTime.set(at, [...(byTime.get(at) ?? []), s]); }
  let played = 0;
  for (const [at, list] of byTime) {
    const fire = () => { for (const s of list) if (eng.play(s.kind, gatherGain(s.dist ?? 3, s.own ?? true), 0)) played++; };
    if (at <= 0) fire(); else void oc.suspend(at).then(() => { fire(); void oc.resume(); });
  }
  const buf = await oc.startRendering();
  let sum = 0, peak = 0, n = 0, clipped = 0;
  for (let ch = 0; ch < 2; ch++) for (const v of buf.getChannelData(ch)) { sum += v * v; n++; const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clipped++; }
  return { played, peak, rms: Math.sqrt(sum / Math.max(1, n)), clipped };
}
