// Sonido ambiente de Aldamar (Puerto Escama y las islas), sintetizado con WebAudio (sin archivos). Solo suena con el
// oyente en la región (x > ISLES_REGION_X). Capas continuas (oleaje según la distancia a la costa, brisa, grillos
// tropicales de noche), que se construyen cuando se oyen y se liberan tras un rato en silencio, y eventos cortos
// (gaviotas, loros y aves tropicales de día, ranas de noche, la campana lejana de la ermita) con límite de simultáneos.
// El contexto se crea con el primer gesto del jugador (como ambience.ts). El motor trabaja sobre un BaseAudioContext,
// así que también se puede renderizar en un OfflineAudioContext (ver `renderTest`).
import { BELL_TOWER, ISLES_REGION_X, seaDist } from "@mmorpg/shared";

const VOL_DEFAULT = 0.6;
const MASTER = 0.8; // ganancia fija del bus; el volumen del jugador se multiplica encima

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)] as T;

type Pos = { x: number; y: number; z: number };
interface Live { out: AudioNode; srcs: AudioScheduledSourceNode[]; nodes: number; tick?: (dt: number) => void }
interface Layer { name: string; live: Live | null; g: GainNode | null; idle: number; level: number; set(level: number, dt: number): void }

function noiseBuf(ctx: BaseAudioContext, sec: number, pink: boolean): AudioBuffer {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate), d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (!pink) { d[i] = w; continue; }
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
  }
  return b;
}

function makeEngine(ctx: BaseAudioContext, dest: AudioNode, vol: number, only?: Set<string>, boost = 1) {
  const master = ctx.createGain(); master.gain.value = vol * MASTER; master.connect(dest);
  const white = noiseBuf(ctx, 3, false), pink = noiseBuf(ctx, 4, true);
  const allow = (n: string) => !only || only.has(n);

  const builder = () => {
    const srcs: AudioScheduledSourceNode[] = []; let nodes = 0;
    const gain = (v: number) => { nodes++; const g = ctx.createGain(); g.gain.value = v; return g; };
    const filt = (type: BiquadFilterType, f: number, q = 1) => { nodes++; const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const noise = (buf: AudioBuffer) => { nodes++; const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * buf.duration); srcs.push(s); return s; };
    const osc = (type: OscillatorType, f: number) => { nodes++; const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); srcs.push(o); return o; };
    return { srcs, gain, filt, noise, osc, count: () => nodes };
  };

  const layers: Layer[] = [];
  function makeLayer(name: string, build: (b: ReturnType<typeof builder>) => { out: AudioNode; tick?: (dt: number) => void }): Layer {
    const L: Layer = {
      name, live: null, g: null, idle: 0, level: 0,
      set(level, dt) {
        if (!allow(name)) level = 0;
        L.level = level;
        const t = ctx.currentTime;
        if (level < 0.003) { // silencio: tras unos segundos se libera todo
          if (!L.live) return;
          L.g!.gain.setTargetAtTime(0, t, 0.3);
          if ((L.idle += dt) > 4) {
            for (const s of L.live.srcs) { try { s.stop(); } catch { /* ya parada */ } }
            L.live.out.disconnect(); L.g!.disconnect(); L.live = null; L.g = null; L.idle = 0;
          }
          return;
        }
        L.idle = 0;
        if (!L.live) {
          const b = builder(), r = build(b);
          L.g = ctx.createGain(); L.g.gain.value = 0; r.out.connect(L.g); L.g.connect(master);
          L.live = { out: r.out, srcs: b.srcs, nodes: b.count() + 1, tick: r.tick };
        }
        L.g!.gain.setTargetAtTime(level, t, 0.5);
        L.live.tick?.(dt);
      },
    };
    layers.push(L);
    return L;
  }
  const jitter = (lo: number, hi: number, fn: () => void) => { let left = rnd(lo, hi); return (dt: number) => { if ((left -= dt) <= 0) { left = rnd(lo, hi); fn(); } }; };
  const to = (p: AudioParam, v: number, tau: number) => p.setTargetAtTime(v, ctx.currentTime, tau);

  // Oleaje: marejada lenta (LFO) que sube y rompe con un siseo de espuma algo retrasado, más un fondo grave de mar.
  const surf = makeLayer("surf", b => {
    const out = b.gain(1);
    const body = b.gain(0.5), lp = b.filt("lowpass", 600, 0.5);
    b.noise(pink).connect(lp).connect(body).connect(out);
    const foam = b.gain(0.2), hp = b.filt("highpass", 1800);
    b.noise(white).connect(hp).connect(b.filt("bandpass", 4200, 0.5)).connect(foam).connect(out);
    const l1 = b.osc("sine", 0.13), d1 = b.gain(0.45), d2 = b.gain(380); // cuerpo y brillo siguen la marejada
    l1.connect(d1).connect(body.gain); l1.connect(d2).connect(lp.frequency);
    const l2 = b.osc("sine", 0.115), d3 = b.gain(0.19); // la espuma va con otra frecuencia: se desfasa y nunca se repite
    l2.connect(d3).connect(foam.gain);
    return { out, tick: jitter(6, 14, () => { to(l1.frequency, rnd(0.1, 0.17), 3); to(l2.frequency, rnd(0.09, 0.15), 3); }) };
  });

  // Brisa tropical: ruido rosa filtrado con rachas.
  const breeze = makeLayer("breeze", b => {
    const out = b.gain(1), gust = b.gain(0.6), bp = b.filt("bandpass", 380, 0.5);
    b.noise(pink).connect(bp).connect(gust).connect(out);
    return { out, tick: jitter(0.9, 2.6, () => { to(gust.gain, rnd(0.35, 1), 1); to(bp.frequency, rnd(260, 620), 1.2); }) };
  });

  // Grillos tropicales: tres voces con trinos rápidos y compuerta lenta.
  const bugs = makeLayer("bugs", b => {
    const out = b.gain(1), voices: { car: OscillatorNode; l1: OscillatorNode; l2: OscillatorNode; amp: GainNode }[] = [];
    for (const f of [3300, 3900, 4600]) {
      const car = b.osc("sine", f * rnd(0.97, 1.03)), a = b.gain(0.5), a2 = b.gain(0.4), amp = b.gain(0.3);
      const l1 = b.osc("sine", rnd(30, 44)), d1 = b.gain(0.5), l2 = b.osc("sine", rnd(1.4, 3.2)), d2 = b.gain(0.55);
      l1.connect(d1).connect(a.gain); l2.connect(d2).connect(a2.gain);
      car.connect(a).connect(a2).connect(amp).connect(out);
      voices.push({ car, l1, l2, amp });
    }
    return { out, tick: jitter(1.5, 4, () => { for (const v of voices) { to(v.l1.frequency, rnd(28, 46), 1); to(v.l2.frequency, rnd(1.1, 3.6), 1); to(v.amp.gain, rnd(0.12, 0.4), 1.5); } }) };
  });

  // --- Eventos cortos ------------------------------------------------------------------------------------------
  const active: { end: number; k: number; type: string }[] = [];
  const count = (type: string) => active.reduce((n, e) => n + (e.type === type ? 1 : 0), 0);
  const launched: Record<string, number> = {};
  function launch(type: string, cap: number, fn: (t: number, o: AudioNode) => { dur: number; k: number }, pan: number, vol: number) {
    if (!allow(type) || vol < 0.004 || count(type) >= cap || active.length >= 6) return;
    const t = ctx.currentTime + 0.03;
    const g = ctx.createGain(); g.gain.value = vol; const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
    g.connect(p).connect(master);
    const r = fn(t, g);
    active.push({ end: t + r.dur + 0.1, type, k: r.k + 2 }); launched[type] = (launched[type] ?? 0) + 1;
  }

  /** Nota con barrido de frecuencia, armónico opcional y vibrato opcional. Devuelve nº de nodos. */
  function tone(t: number, f0: number, f1: number, dur: number, vol: number, dest: AudioNode, o: { type?: OscillatorType; harm?: number; vib?: [number, number]; attack?: number; f1?: number } = {}): number {
    const env = ctx.createGain(), at = Math.min(o.attack ?? 0.012, dur * 0.4);
    env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(vol, t + at); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    env.connect(dest);
    let k = 2;
    const mkOsc = (f: number, g: number, type: OscillatorType) => {
      const os = ctx.createOscillator(); os.type = type;
      os.frequency.setValueAtTime(f, t);
      if (o.f1) { os.frequency.linearRampToValueAtTime(Math.max(20, f * o.f1 / f0), t + dur * 0.35); os.frequency.exponentialRampToValueAtTime(Math.max(20, f * f1 / f0), t + dur); } // pico a mitad (grito de gaviota)
      else if (f1 !== f0) os.frequency.exponentialRampToValueAtTime(Math.max(20, f * f1 / f0), t + dur);
      if (g === 1) os.connect(env); else { const gg = ctx.createGain(); gg.gain.value = g; os.connect(gg).connect(env); k++; }
      os.start(t); os.stop(t + dur + 0.03); k++;
      return os;
    };
    const main = mkOsc(f0, 1, o.type ?? "sine");
    if (o.harm) mkOsc(f0 * 2, o.harm, "sine");
    if (o.vib) {
      const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = o.vib[0]; lg.gain.value = f0 * o.vib[1];
      l.connect(lg).connect(main.frequency); l.start(t); l.stop(t + dur + 0.03); k += 2;
    }
    return k;
  }
  const bandpass = (f: number, q: number, o: AudioNode) => { const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = q; bp.connect(o); return bp; };

  /** Gaviota: "kiaa-kiaa-kia": gritos agudos con pico a mitad, vibrato rápido y formante nasal; a veces solo dos. */
  const gull = (t: number, o: AudioNode) => {
    const bp = bandpass(rnd(2000, 2600), 0.9, o), n = Math.random() < 0.25 ? 2 : 3 + Math.floor(Math.random() * 3);
    let at = t, k = 3; const f = rnd(1250, 1600); let v = 1;
    for (let i = 0; i < n; i++) {
      const d = i === 0 ? rnd(0.3, 0.45) : rnd(0.16, 0.3);
      k += tone(at, f, f * 0.8, d, 0.9 * v, bp, { type: "sawtooth", f1: f * rnd(1.45, 1.75), vib: [rnd(30, 48), 0.035], attack: 0.03 });
      at += d + rnd(0.08, 0.2); v *= 0.88;
    }
    return { dur: at - t + 0.1, k };
  };
  /** Loro / guacamayo: graznido áspero "rraak" descendente (ruido+sierra en un formante bajo), a menudo doble. */
  const parrot = (t: number, o: AudioNode) => {
    const bp = bandpass(rnd(1100, 1700), 1.6, o), n = 1 + Math.floor(Math.random() * 3);
    let at = t, k = 3; const f = rnd(620, 900);
    for (let i = 0; i < n; i++) {
      const d = rnd(0.2, 0.34);
      k += tone(at, f * 1.5, f * 0.8, d, 0.9, bp, { type: "sawtooth", vib: [rnd(55, 80), 0.07], attack: 0.015 });
      k += tone(at, f * 3, f * 1.6, d * 0.8, 0.28, bp, { type: "square", attack: 0.015 });
      at += d + rnd(0.1, 0.22);
    }
    return { dur: at - t + 0.1, k };
  };
  /** Ave tropical: silbido en escalera con trino (reclamo de pájaro de selva). */
  const tropical = (t: number, o: AudioNode) => {
    const kind = pick(["whistle", "trill", "ladder"] as const); let at = t, k = 0;
    const base = rnd(1900, 3300);
    if (kind === "whistle") { const d = rnd(0.35, 0.6); k += tone(at, base, base * rnd(0.55, 0.7), d, 0.6, o, { harm: 0.12, vib: [rnd(6, 9), 0.02], attack: 0.05 }); at += d; }
    else if (kind === "trill") { const d = rnd(0.5, 0.9); k += tone(at, base * 0.9, base * 1.1, d, 0.5, o, { vib: [rnd(22, 34), 0.08], attack: 0.06 }); at += d; }
    else { let f = base * 0.7; for (let i = 0; i < 4; i++) { const d = rnd(0.09, 0.14); k += tone(at, f, f * 1.12, d, 0.5, o, { harm: 0.1, attack: 0.02 }); at += d + 0.04; f *= rnd(1.08, 1.2); } }
    return { dur: at - t + 0.1, k };
  };
  /** Rana arborícola tropical: "ko-kí" de dos notas silbadas, repetido. */
  const frog = (t: number, o: AudioNode) => {
    const f = rnd(1000, 1300), n = 2 + Math.floor(Math.random() * 3); let at = t, k = 0;
    for (let i = 0; i < n; i++) {
      k += tone(at, f * 0.9, f, 0.09, 0.55, o, { harm: 0.1, attack: 0.02 }); at += 0.12;
      k += tone(at, f * 1.45, f * 1.5, 0.2, 0.6, o, { harm: 0.1, attack: 0.03 }); at += 0.2 + rnd(0.25, 0.5);
    }
    return { dur: at - t + 0.1, k };
  };
  /** Campana lejana: 1-3 golpes de bronce (parciales inarmónicos con caída lenta) tras un filtro que la aleja. */
  const bell = (t: number, o: AudioNode) => {
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1500; lp.connect(o);
    const f = rnd(300, 360), strokes = 1 + Math.floor(Math.random() * 3); let k = 3;
    for (let s = 0; s < strokes; s++) {
      const at = t + s * rnd(2.3, 2.9);
      for (const [m, g, d] of [[1, 1, 4.2], [2.0, 0.55, 3.2], [2.76, 0.45, 2.4], [4.07, 0.22, 1.5], [5.4, 0.14, 1.0]] as const) {
        const env = ctx.createGain(); env.gain.setValueAtTime(0.0001, at); env.gain.linearRampToValueAtTime(g * 0.5, at + 0.006); env.gain.exponentialRampToValueAtTime(0.0001, at + d); env.connect(lp);
        const os = ctx.createOscillator(); os.type = "sine"; os.frequency.value = f * m; os.connect(env); os.start(at); os.stop(at + d + 0.05); k += 2;
      }
    }
    return { dur: strokes * 2.9 + 4, k };
  };

  const poisson = (rate: number, dt: number) => rate > 0 && Math.random() < 1 - Math.exp(-rate * boost * dt);
  const info = { surf: 0, breeze: 0, bugs: 0, gullRate: 0 };

  function update(dt: number, p: Pos, night: number) {
    dt = clamp(dt, 0, 0.5);
    for (let i = active.length - 1; i >= 0; i--) if (active[i]!.end < ctx.currentTime) active.splice(i, 1);
    const inside = p.x > ISLES_REGION_X;
    const sd = inside ? seaDist(p.x, p.z) : Infinity;
    // Oleaje: máximo en la orilla (más audible desde el agua que tierra adentro); fondo suave en mar abierto.
    const dAbs = sd < 0 ? -sd * 1.3 : sd * 0.8;
    const shore = inside ? 1 / (1 + (dAbs / 14) ** 2) : 0;
    const open = inside ? smooth(5, 40, sd) * 0.18 : 0;
    const high = smooth(3, 40, p.y);
    const day = 1 - night, land = inside ? smooth(-4, -30, sd) : 0; // 1 = tierra adentro, 0 = costa o mar
    info.surf = (shore * 0.5 + open) * (1 - 0.3 * high); info.breeze = inside ? (0.05 + 0.1 * high + 0.04 * smooth(5, 60, sd)) : 0;
    info.bugs = inside ? night * (0.2 + 0.8 * smooth(0, -25, sd)) * 0.06 * (1 - 0.9 * high) : 0;
    surf.set(info.surf, dt); breeze.set(info.breeze, dt); bugs.set(info.bugs, dt);
    if (!inside) return;
    // Gaviotas: sobre todo en la costa y de día; las ve y las oye el que pasea por el puerto.
    const coastal = 1 / (1 + (Math.abs(sd) / 55) ** 2);
    info.gullRate = (0.02 + 0.2 * day) * (0.25 + 0.75 * coastal);
    if (poisson(info.gullRate, dt)) launch("gull", 2, gull, rnd(-0.85, 0.85), rnd(0.05, 0.11) * (0.5 + 0.5 * coastal));
    // Loros y aves de selva: de día, entre las palmeras (tierra adentro) y en el puerto, que tiene palmeras.
    const green = clamp(0.35 + land);
    if (poisson(day * 0.09 * green, dt)) launch("parrot", 2, parrot, rnd(-0.85, 0.85), rnd(0.04, 0.09));
    if (poisson(day * 0.14 * green + 0.01, dt)) launch("tropical", 2, tropical, rnd(-0.85, 0.85), rnd(0.04, 0.09));
    // Ranas arborícolas de noche, en tierra.
    if (poisson(night * (0.1 + 0.5 * land), dt)) launch("frog", 2, frog, rnd(-0.8, 0.8), rnd(0.05, 0.1));
    // Campana de la ermita, lejos, cada minuto largo; solo se oye si el oyente no está muy lejos de la ciudad.
    const dBell = Math.hypot(p.x - BELL_TOWER.x, p.z - BELL_TOWER.z);
    if (poisson(1 / 70, dt)) launch("bell", 1, bell, clamp((BELL_TOWER.z - p.z) / 120) * 0.5, 0.22 * smooth(300, 60, dBell));
  }

  return {
    update, master,
    setVolume: (v: number) => master.gain.setTargetAtTime(clamp(v) * MASTER, ctx.currentTime, 0.1),
    stats: () => ({ layers: layers.filter(l => l.live).map(l => l.name), layerNodes: layers.reduce((n, l) => n + (l.live?.nodes ?? 0), 0), eventNodes: active.reduce((n, e) => n + e.k, 0), events: active.length, launched: { ...launched }, info: { ...info } }),
  };
}

// --- API pública -----------------------------------------------------------------------------------------------

export function createIsleSound() {
  let ctx: AudioContext | null = null, eng: ReturnType<typeof makeEngine> | null = null, vol = VOL_DEFAULT;
  const unlock = () => {
    if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return; }
    try { ctx = new AudioContext(); } catch { return; }
    eng = makeEngine(ctx, ctx.destination, vol);
  };
  for (const ev of ["keydown", "pointerdown"]) addEventListener(ev, unlock, { capture: true });
  return {
    /** Cada fotograma. `pos`: oyente (la cámara); `night`: 0 día .. 1 noche (`sky.night`). Fuera de Aldamar se calla solo. */
    update(dt: number, pos: { x: number; y: number; z: number }, night: number): void {
      if (!eng || !ctx || ctx.state !== "running") return;
      eng.update(dt, pos, clamp(night));
    },
    /** Volumen general 0..1 (por defecto 0.6). */
    setVolume(v: number): void { vol = clamp(v); eng?.setVolume(vol); },
    renderTest,
  };
}

// --- Pruebas ---------------------------------------------------------------------------------------------------

/**
 * Renderiza `seconds` s en un OfflineAudioContext con el oyente fijo y devuelve RMS y pico (estéreo, descartando los
 * primeros `skip` s). `only` limita a capas/eventos: surf, breeze, bugs, gull, parrot, tropical, frog, bell.
 * `boost` multiplica la frecuencia de los eventos (para comprobar que suenan sin esperar minutos).
 */
export async function renderTest(scn: { x: number; y?: number; z: number; night?: number }, o: { seconds?: number; skip?: number; only?: string[]; volume?: number; boost?: number } = {}) {
  const seconds = o.seconds ?? 12, skip = o.skip ?? 4, rate = 32000, step = 0.25;
  const oc = new OfflineAudioContext(2, Math.floor(seconds * rate), rate);
  const eng = makeEngine(oc, oc.destination, o.volume ?? VOL_DEFAULT, o.only ? new Set(o.only) : undefined, o.boost ?? 1);
  const pos = { x: scn.x, y: scn.y ?? 2, z: scn.z }, night = scn.night ?? 0;
  eng.update(step, pos, night);
  let maxNodes = 0, maxEvents = 0;
  for (let t = step; t < seconds - 0.01; t += step) {
    oc.suspend(t).then(() => { eng.update(step, pos, night); const s = eng.stats(); maxNodes = Math.max(maxNodes, s.layerNodes + s.eventNodes); maxEvents = Math.max(maxEvents, s.events); void oc.resume(); });
  }
  const buf = await oc.startRendering();
  let sum = 0, peak = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = Math.floor(skip * rate); i < d.length; i++) { sum += d[i]! * d[i]!; n++; if (Math.abs(d[i]!) > peak) peak = Math.abs(d[i]!); }
  }
  return { rms: Math.sqrt(sum / Math.max(1, n)), peak, maxNodes, maxEvents, final: eng.stats() };
}
