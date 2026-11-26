// Sonidos de combate sintetizados con WebAudio (sin archivos): golpe cortante, golpe contundente, crítico (más grave y
// con chasquido), bloqueo metálico, golpe recibido, impacto mágico, silbido de proyectil y muerte de criatura según su
// tipo. Atenuación por distancia a la cámara y panorámica según hacia dónde mira; límite de voces y descarte de
// repeticiones casi simultáneas. Un compresor en el bus evita que un montón de golpes a la vez sature.
// El contexto se crea con el primer gesto del jugador (como dragonSound.ts). El motor trabaja sobre un
// BaseAudioContext, así que también se puede renderizar fuera de línea (`renderTest`).

import * as THREE from "three";

export type CombatSfx = "slash" | "blunt" | "crit" | "combo" | "block" | "hurt" | "magic" | "whoosh" | "spit" | "dieBeast" | "dieSpider" | "dieBone" | "dieHeavy" | "dieHuman";

const VOL_DEFAULT = 0.7;
/** Ajuste de nivel por sonido (medido con renderTest: golpes con pico ~0,25–0,35 a 2 m, críticos algo más). */
const TRIM: Record<CombatSfx, number> = { slash: 3, blunt: 2.8, crit: 2.8, combo: 2.6, block: 2.3, hurt: 3, magic: 3.2, whoosh: 1.8, spit: 2.2, dieBeast: 1, dieSpider: 1.3, dieBone: 2, dieHeavy: 0.7, dieHuman: 0.95 };
const MASTER = 0.55;
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** Atenuación tipo 1/d con tope en `ref` y caída a 0 hacia `max`. */
const att = (d: number, ref: number, max: number) => Math.min(1, ref / Math.max(d, 0.001)) * (1 - smooth(max * 0.5, max, d));

/** Ganancia según la distancia (m) a la cámara. `own`: golpes en los que participas (se oyen algo más). */
export const combatGain = (d: number, own: boolean) => (own ? 1 : 0.6) * att(d, own ? 14 : 8, own ? 70 : 50);

function makeEngine(ctx: BaseAudioContext, dest: AudioNode) {
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 3); }
  let voices = 0;
  const last = new Map<CombatSfx, number>();

  const bus = (gain: number, pan: number) => {
    const g = ctx.createGain(); g.gain.value = gain;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p).connect(dest); } else g.connect(dest);
    return g;
  };
  const nz = (t: number, dur: number, rate = 1) => { const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true; n.playbackRate.value = rate; n.start(t, rnd(0, 0.9)); n.stop(t + dur); return n; };
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  /** Envolvente percusiva: ataque `a` s hasta `peak` y caída exponencial hasta `t + d`. */
  const env = (t: number, peak: number, a: number, d: number) => { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + d); return g; };
  /** Golpe grave: seno que cae de `f0` a `f1` (el "pum" que se siente). */
  const thump = (t: number, out: AudioNode, f0: number, f1: number, peak: number, d: number) => {
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d * 0.8);
    o.connect(env(t, peak, 0.004, d)).connect(out); o.start(t); o.stop(t + d + 0.02);
  };
  /** Ráfaga de ruido filtrado. */
  const burst = (t: number, out: AudioNode, type: BiquadFilterType, f: number, q: number, peak: number, a: number, d: number, f2?: number, rate = 1) => {
    const b = filt(type, f, q); if (f2) { b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(f2, t + d); }
    nz(t, d + 0.02, rate).connect(b).connect(env(t, peak, a, d)).connect(out);
  };

  const SFX: Record<CombatSfx, (t: number, out: AudioNode, p: number) => number> = {
    // tajo: chasquido brillante que baja + golpe sordo corto
    slash: (t, out, p) => { burst(t, out, "bandpass", 3200 * p, 1.1, 0.9, 0.003, 0.13, 1100 * p); burst(t, out, "highpass", 5000, 0.7, 0.25, 0.002, 0.05); thump(t, out, 150 * p, 70, 0.55, 0.09); return 0.2; },
    // contundente: retumbo grave con algo de saturación y polvo
    blunt: (t, out, p) => {
      const sat = ctx.createGain(), crunch = ctx.createWaveShaper(), cg = ctx.createGain(); sat.gain.value = 0.7; crunch.curve = curve; cg.gain.value = 0.6; sat.connect(crunch).connect(cg).connect(out);
      thump(t, sat, 110 * p, 45, 1, 0.2); burst(t, out, "lowpass", 900 * p, 0.8, 0.7, 0.003, 0.14, 300); return 0.3;
    },
    // crítico: más grave y largo, con un "crack" seco encima
    crit: (t, out, p) => {
      thump(t, out, 85 * p, 32, 1, 0.34); burst(t, out, "lowpass", 700, 0.9, 0.6, 0.004, 0.22, 180);
      burst(t, out, "highpass", 2400, 0.8, 0.9, 0.001, 0.035); burst(t + 0.012, out, "bandpass", 1800 * p, 3, 0.7, 0.001, 0.06); // el crack
      burst(t, out, "bandpass", 2600 * p, 1, 0.45, 0.003, 0.16, 900); return 0.42;
    },
    // combo (3.er golpe seguido): doble impacto en cadena, el segundo más grave, con un timbre metálico que queda
    combo: (t, out, p) => {
      thump(t, out, 120 * p, 55, 0.7, 0.12); burst(t, out, "bandpass", 2800 * p, 1, 0.5, 0.002, 0.1, 1200);
      thump(t + 0.07, out, 80 * p, 30, 1, 0.3); burst(t + 0.07, out, "lowpass", 800, 0.9, 0.6, 0.003, 0.2, 200);
      for (const [f, a] of [[740, 0.14], [1870, 0.08]] as const) { const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f * p; o.connect(env(t + 0.07, a, 0.003, 0.35)).connect(out); o.start(t + 0.07); o.stop(t + 0.45); }
      return 0.5;
    },
    // escupitajo de araña: chasquido húmedo y silbido corto
    spit: (t, out, p) => { burst(t, out, "bandpass", 1500 * p, 3, 0.5, 0.004, 0.08, 700); burst(t + 0.02, out, "bandpass", 900 * p, 2, 0.3, 0.05, 0.25, 1800); return 0.3; },
    // bloqueo: parciales inarmónicos de metal que resuenan + clic
    block: (t, out, p) => {
      for (const [f, a, d] of [[523, 0.32, 0.5], [1347, 0.24, 0.42], [2213, 0.17, 0.32], [3171, 0.12, 0.25], [4410, 0.07, 0.18]] as const) {
        const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f * p; o.connect(env(t, a, 0.002, d)).connect(out); o.start(t); o.stop(t + d + 0.02);
      }
      burst(t, out, "highpass", 3500, 0.7, 0.5, 0.001, 0.03); return 0.55;
    },
    // te dan: golpe sordo cercano y un quejido de aire apagado
    hurt: (t, out, p) => { thump(t, out, 130 * p, 55, 0.9, 0.16); burst(t, out, "lowpass", 600, 0.7, 0.55, 0.004, 0.12, 220); burst(t + 0.01, out, "bandpass", 380 * p, 2, 0.3, 0.02, 0.18, 260); return 0.25; },
    // impacto mágico: chispazo que cae y un zumbido breve
    magic: (t, out, p) => {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(1300 * p, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.22); o.connect(env(t, 0.45, 0.003, 0.24)).connect(out); o.start(t); o.stop(t + 0.26);
      burst(t, out, "bandpass", 2400 * p, 1.4, 0.6, 0.002, 0.15, 700); thump(t, out, 120, 60, 0.35, 0.1); return 0.3;
    },
    // silbido de proyectil: ruido que se cierra y abre + un tono que sube
    whoosh: (t, out, p) => {
      burst(t, out, "bandpass", 700 * p, 2.5, 0.5, 0.08, 0.32, 2600 * p);
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(900 * p, t); o.frequency.exponentialRampToValueAtTime(1700 * p, t + 0.28); o.connect(env(t, 0.12, 0.06, 0.3)).connect(out); o.start(t); o.stop(t + 0.32);
      return 0.35;
    },
    // bestia (lobo, jabalí): gañido que cae y golpe contra el suelo
    dieBeast: (t, out, p) => {
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(620 * p, t); o.frequency.exponentialRampToValueAtTime(900 * p, t + 0.06); o.frequency.exponentialRampToValueAtTime(240 * p, t + 0.5);
      const f = filt("bandpass", 1100 * p, 2.2); f.frequency.setValueAtTime(1300 * p, t); f.frequency.exponentialRampToValueAtTime(600, t + 0.5);
      o.connect(f).connect(env(t, 0.35, 0.02, 0.55)).connect(out); o.start(t); o.stop(t + 0.58);
      thump(t + 0.32, out, 90, 40, 0.7, 0.2); burst(t + 0.32, out, "lowpass", 500, 0.7, 0.4, 0.004, 0.2); return 0.7;
    },
    // araña: siseo con chasquidos de quitina
    dieSpider: (t, out, p) => {
      burst(t, out, "highpass", 3800 * p, 0.8, 0.4, 0.03, 0.5, 2200);
      for (let i = 0; i < 7; i++) burst(t + 0.05 + i * rnd(0.03, 0.07), out, "bandpass", rnd(1800, 3200) * p, 4, 0.5, 0.001, 0.025);
      thump(t + 0.4, out, 80, 40, 0.5, 0.16); return 0.7;
    },
    // esqueleto: huesos que caen y se desparraman
    dieBone: (t, out, p) => {
      for (let i = 0; i < 11; i++) { const at = t + i * rnd(0.025, 0.06) + (i > 5 ? 0.12 : 0); burst(at, out, "bandpass", rnd(1200, 2800) * p, 6, rnd(0.25, 0.6), 0.001, rnd(0.03, 0.06)); }
      thump(t + 0.1, out, 140, 70, 0.35, 0.1); return 0.8;
    },
    // trol: gemido grave y un golpe pesado contra el suelo
    dieHeavy: (t, out, p) => {
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(95 * p, t); o.frequency.exponentialRampToValueAtTime(55 * p, t + 0.6);
      o.connect(filt("lowpass", 420, 1.2)).connect(env(t, 0.55, 0.06, 0.65)).connect(out); o.start(t); o.stop(t + 0.7);
      thump(t + 0.5, out, 70, 28, 1, 0.4); burst(t + 0.5, out, "lowpass", 380, 0.7, 0.8, 0.005, 0.35); return 1;
    },
    // bandido: quejido humano (formantes) y caída
    dieHuman: (t, out, p) => {
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(190 * p, t); o.frequency.exponentialRampToValueAtTime(120 * p, t + 0.45);
      const g = env(t, 0.5, 0.03, 0.48); o.connect(g); o.start(t); o.stop(t + 0.5);
      for (const [f, a] of [[650, 1], [1080, 0.5], [2400, 0.15]] as const) { const b = filt("bandpass", f, 5), ba = ctx.createGain(); ba.gain.value = a; g.connect(b).connect(ba).connect(out); }
      thump(t + 0.4, out, 100, 45, 0.6, 0.2); burst(t + 0.4, out, "lowpass", 600, 0.7, 0.35, 0.004, 0.18); return 0.7;
    },
  };

  return {
    /** Lanza un sonido. `gain`: ya atenuado por la distancia. Devuelve false si se descarta. */
    play(kind: CombatSfx, gain: number, pan: number, pitch = 1): boolean {
      if (gain < 0.02 || voices >= 14) return false;
      const t = ctx.currentTime, prev = last.get(kind);
      if (prev !== undefined && t - prev < 0.03) return false; // el mismo sonido dos veces en el mismo instante suena a uno más fuerte
      last.set(kind, t); voices++;
      const life = SFX[kind](t, bus(gain * TRIM[kind], pan), pitch * rnd(0.93, 1.07));
      if (typeof setTimeout === "function" && ctx instanceof AudioContext) setTimeout(() => voices--, life * 1000 + 200); else voices--;
      return true;
    },
  };
}

/** Bus maestro: volumen y un compresor suave para que muchos golpes a la vez no saturen. */
function master(ctx: BaseAudioContext, vol: number) {
  const g = ctx.createGain(); g.gain.value = vol * MASTER;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.15;
  g.connect(comp).connect(ctx.destination);
  return g;
}

export function createCombatSound(camera: THREE.Camera) {
  let ctx: AudioContext | null = null, eng: ReturnType<typeof makeEngine> | null = null, out: GainNode | null = null, vol = VOL_DEFAULT;
  const unlock = () => {
    if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return; }
    try { ctx = new AudioContext(); } catch { return; }
    out = master(ctx, vol); eng = makeEngine(ctx, out);
  };
  for (const ev of ["keydown", "pointerdown"]) addEventListener(ev, unlock, { capture: true });
  const dir = new THREE.Vector3();
  return {
    /** Suena `kind` en el punto del mundo (x, y, z). `own`: lo haces o lo recibes tú (más presente). */
    play(kind: CombatSfx, x: number, y: number, z: number, own = false, pitch = 1) {
      if (!eng || !ctx || ctx.state !== "running") return;
      const c = camera.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, y - c.y, dz);
      camera.getWorldDirection(dir);
      const rx = -dir.z, rz = dir.x, rl = Math.hypot(rx, rz) || 1; // derecha de la cámara en el plano del suelo
      const pan = d < 2.5 ? 0 : clamp((dx * rx + dz * rz) / (rl * d), -1, 1) * 0.8;
      eng.play(kind, combatGain(d, own), pan, pitch);
    },
    /** Volumen 0..1 de los efectos de combate. */
    setVolume(v: number) { vol = clamp(v); if (out && ctx) out.gain.setTargetAtTime(vol * MASTER, ctx.currentTime, 0.05); },
  };
}

/** Prueba fuera de línea: renderiza una serie de sonidos (`at` en segundos) y devuelve pico y RMS (estéreo). */
export async function renderTest(seq: { kind: CombatSfx; at?: number; dist?: number; own?: boolean }[], seconds = 1.5, vol = VOL_DEFAULT) {
  const rate = 32000, oc = new OfflineAudioContext(2, Math.ceil(rate * seconds), rate);
  const eng = makeEngine(oc, master(oc, vol));
  // OfflineAudioContext no avanza currentTime antes de renderizar: los sonidos con retardo se programan con suspend
  const byTime = new Map<number, typeof seq>();
  for (const s of seq) { const at = Math.round((s.at ?? 0) * 100) / 100; byTime.set(at, [...(byTime.get(at) ?? []), s]); }
  let played = 0;
  for (const [at, list] of byTime) {
    const fire = () => { for (const s of list) if (eng.play(s.kind, combatGain(s.dist ?? 3, s.own ?? true), 0)) played++; };
    if (at <= 0) fire(); else void oc.suspend(at).then(() => { fire(); void oc.resume(); });
  }
  const buf = await oc.startRendering();
  let sum = 0, peak = 0, n = 0, clipped = 0;
  for (let ch = 0; ch < 2; ch++) for (const v of buf.getChannelData(ch)) { sum += v * v; n++; const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clipped++; }
  return { played, peak, rms: Math.sqrt(sum / Math.max(1, n)), clipped };
}
