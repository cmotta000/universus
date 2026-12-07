// src/lib/audioEngine.js
//
// Motor de audio procedural via Web Audio API.
// Gera trilhas sonoras ambientais originais inspiradas no universo e nos
// estudos (100% livres de direitos autorais / sem copyright), alem de
// efeitos sonoros sutis para quizzes e feedbacks.

export const COSMIC_TRACKS = [
  {
    id: "nebula-focus",
    nome: "Nebulosa & Foco",
    descricao:
      "Pads espaciais em modo Lídio com sinos estelares suaves para concentração nos estudos.",
    bpm: 64,
  },
  {
    id: "orbital-lofi",
    nome: "Órbita Lo-Fi",
    descricao:
      "Acordes quentes de piano elétrico com pulso orbital leve e ritmo calmo de estudo.",
    bpm: 72,
  },
  {
    id: "deep-cosmos",
    nome: "Cosmos Profundo",
    descricao:
      "Atmosfera cósmica meditativa sem batida, ideal para leitura e foco absoluto.",
    bpm: 50,
  },
];

export const DEFAULT_TRACK_ID = "nebula-focus";

export function normalizarVolume(valor, padrao = 50) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return padrao;
  return Math.max(0, Math.min(100, Math.round(numero)));
}

export function obterTrilhaValida(trackId) {
  return COSMIC_TRACKS.some((t) => t.id === trackId)
    ? trackId
    : DEFAULT_TRACK_ID;
}

// Curva perceptual suave para controle de volume (0..100 -> 0..0.55)
export function volumeParaGanho(volume) {
  const norm = normalizarVolume(volume, 50) / 100;
  if (norm <= 0) return 0;
  return Math.pow(norm, 1.8) * 0.55;
}

function criarImpulseResponse(ctx, duracao = 2.8, decay = 2.6) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * duracao);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let canal = 0; canal < 2; canal++) {
    const data = impulse.getChannelData(canal);
    let filtroAnterior = 0;

    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Fade-in suave nos primeiros 40ms para evitar ataque metalico
      const fadeIn = Math.min(1, i / (sampleRate * 0.04));
      const envelope = Math.pow(1 - t, decay) * fadeIn;
      const ruido = (Math.random() * 2 - 1) * envelope;
      // Filtro passa-baixa simples para deixar a reverberacao quente
      filtroAnterior = filtroAnterior * 0.72 + ruido * 0.28;
      data[i] = filtroAnterior;
    }
  }

  return impulse;
}

// Progressões harmônicas originais pensadas para estudo e atmosfera espacial
const PROGRESSOES = {
  // D Lídio: Dmaj9 -> Bm9 -> Gmaj7#11 -> A6add9
  "nebula-focus": {
    stepMs: 937, // ~64 BPM (seminima)
    stepsPorAcorde: 8,
    acordes: [
      { baixo: 73.42, pad: [146.83, 220.0, 277.18, 329.63], escala: [587.33, 659.25, 739.99, 830.61, 880.0, 1108.73] },
      { baixo: 61.74, pad: [123.47, 185.0, 220.0, 293.66], escala: [493.88, 587.33, 659.25, 739.99, 880.0, 987.77] },
      { baixo: 98.0, pad: [146.83, 196.0, 246.94, 369.99], escala: [587.33, 659.25, 739.99, 830.61, 987.77, 1174.66] },
      { baixo: 110.0, pad: [164.81, 220.0, 277.18, 329.63], escala: [554.37, 659.25, 739.99, 880.0, 987.77, 1108.73] },
    ],
  },
  // Cmaj9 -> Am9 -> Fmaj7 -> G6
  "orbital-lofi": {
    stepMs: 416, // ~72 BPM (colcheia)
    stepsPorAcorde: 8,
    acordes: [
      { baixo: 65.41, pad: [130.81, 196.0, 246.94, 293.66], escala: [523.25, 587.33, 659.25, 783.99, 987.77] },
      { baixo: 55.0, pad: [110.0, 164.81, 246.94, 261.63], escala: [440.0, 523.25, 587.33, 659.25, 783.99] },
      { baixo: 87.31, pad: [130.81, 174.61, 220.0, 261.63], escala: [523.25, 587.33, 659.25, 880.0, 1046.5] },
      { baixo: 98.0, pad: [146.83, 196.0, 246.94, 329.63], escala: [493.88, 587.33, 659.25, 783.99, 987.77] },
    ],
  },
  // Fmaj7#11 -> Em9 -> Dmaj9 -> Cmaj9
  "deep-cosmos": {
    stepMs: 1200, // ~50 BPM lento e fluido
    stepsPorAcorde: 8,
    acordes: [
      { baixo: 87.31, pad: [130.81, 174.61, 220.0, 246.94], escala: [523.25, 659.25, 783.99, 987.77] },
      { baixo: 82.41, pad: [123.47, 164.81, 196.0, 293.66], escala: [493.88, 587.33, 659.25, 739.99] },
      { baixo: 73.42, pad: [110.0, 146.83, 220.0, 277.18], escala: [440.0, 554.37, 659.25, 880.0] },
      { baixo: 65.41, pad: [130.81, 164.81, 196.0, 293.66], escala: [523.25, 587.33, 659.25, 783.99] },
    ],
  },
};

export function createCosmicAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let musicGain = null;
  let sfxGain = null;
  let dryBus = null;
  let wetBus = null;
  let delayBus = null;
  let noiseBuffer = null;

  let enabled = true;
  let volume = 50;
  let currentTrack = DEFAULT_TRACK_ID;
  let musicWanted = false;
  let playing = false;

  let schedulerId = null;
  let stepIndex = 0;
  let activeNodes = new Set();

  function getAudioContextClass() {
    if (typeof window === "undefined") return null;
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function ensureContext() {
    if (ctx) return ctx;

    const AudioCtx = getAudioContextClass();
    if (!AudioCtx) return null;

    ctx = new AudioCtx();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.25;
    compressor.connect(ctx.destination);

    masterGain = ctx.createGain();
    masterGain.gain.value = enabled ? volumeParaGanho(volume) : 0;
    masterGain.connect(compressor);

    musicGain = ctx.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(masterGain);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.9;
    sfxGain.connect(masterGain);

    dryBus = ctx.createGain();
    dryBus.gain.value = 0.68;
    dryBus.connect(musicGain);

    // Reverberação espacial suave
    const convolver = ctx.createConvolver();
    convolver.buffer = criarImpulseResponse(ctx, 2.8, 2.5);
    wetBus = ctx.createGain();
    wetBus.gain.value = 0.45;
    wetBus.connect(convolver);
    convolver.connect(musicGain);

    // Eco espacial filtrado (delay estéreo suave)
    const delay = ctx.createDelay(2.0);
    delay.delayTime.value = 0.44;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = "lowpass";
    delayFilter.frequency.value = 1250;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.28;

    delayBus = ctx.createGain();
    delayBus.gain.value = 0.3;

    delayBus.connect(delay);
    delay.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(delay);
    delayFilter.connect(musicGain);

    // Buffer de ruído filtrado sutil para textura lo-fi
    const len = ctx.sampleRate * 0.2;
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }

    return ctx;
  }

  function trackNode(node, endTime) {
    activeNodes.add(node);
    const cleanup = () => {
      activeNodes.delete(node);
      try {
        node.disconnect();
      } catch {
        // Ignora erro se ja desconectado
      }
    };
    if ("onended" in node) {
      node.onended = cleanup;
    } else if (ctx && endTime) {
      setTimeout(cleanup, Math.max(0, (endTime - ctx.currentTime) * 1000 + 200));
    }
  }

  function agendarPad(frequencias, duracaoSeg, filtroHz = 480, ganhoBase = 0.09) {
    if (!ctx || !dryBus || !wetBus) return;
    const inicio = ctx.currentTime + 0.04;
    const ataque = Math.min(2.0, duracaoSeg * 0.3);
    const fim = inicio + duracaoSeg + 1.2;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(filtroHz * 0.7, inicio);
    filter.frequency.linearRampToValueAtTime(filtroHz * 1.15, inicio + duracaoSeg * 0.5);
    filter.frequency.linearRampToValueAtTime(filtroHz * 0.65, fim);
    filter.Q.value = 0.7;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, inicio);
    env.gain.linearRampToValueAtTime(ganhoBase, inicio + ataque);
    env.gain.setValueAtTime(ganhoBase * 0.88, inicio + duracaoSeg * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, fim);

    filter.connect(env);
    env.connect(dryBus);
    env.connect(wetBus);

    frequencias.forEach((freq, idx) => {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      oscA.type = "sine";
      oscB.type = "triangle";

      oscA.frequency.setValueAtTime(freq, inicio);
      // Pequena desafinação espacial para efeito chorus natural
      oscB.frequency.setValueAtTime(freq * (idx % 2 === 0 ? 1.003 : 0.997), inicio);

      const gA = ctx.createGain();
      const gB = ctx.createGain();
      gA.gain.value = 0.65 / frequencias.length;
      gB.gain.value = 0.25 / frequencias.length;

      oscA.connect(gA);
      oscB.connect(gB);
      gA.connect(filter);
      gB.connect(filter);

      oscA.start(inicio);
      oscB.start(inicio);
      oscA.stop(fim + 0.05);
      oscB.stop(fim + 0.05);

      trackNode(oscA, fim + 0.05);
      trackNode(oscB, fim + 0.05);
    });
  }

  function agendarBaixo(freq, duracaoSeg, ganhoBase = 0.14) {
    if (!ctx || !dryBus) return;
    const inicio = ctx.currentTime + 0.04;
    const fim = inicio + duracaoSeg + 0.4;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, inicio);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, inicio);
    env.gain.linearRampToValueAtTime(ganhoBase, inicio + 0.25);
    env.gain.exponentialRampToValueAtTime(0.0001, fim);

    osc.connect(env);
    env.connect(dryBus);

    osc.start(inicio);
    osc.stop(fim + 0.05);
    trackNode(osc, fim + 0.05);
  }

  function agendarNotaEstelar(freq, duracaoSeg = 2.2, ganhoBase = 0.065) {
    if (!ctx || !dryBus || !wetBus || !delayBus) return;
    const inicio = ctx.currentTime + 0.04;
    const fim = inicio + duracaoSeg;

    const osc = ctx.createOscillator();
    const harmonico = ctx.createOscillator();
    osc.type = "sine";
    harmonico.type = "triangle";
    osc.frequency.setValueAtTime(freq, inicio);
    harmonico.frequency.setValueAtTime(freq * 2, inicio);

    const gHarm = ctx.createGain();
    gHarm.gain.value = 0.18;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2200, inicio);
    filter.frequency.exponentialRampToValueAtTime(750, fim);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, inicio);
    env.gain.linearRampToValueAtTime(ganhoBase, inicio + 0.035);
    env.gain.exponentialRampToValueAtTime(0.0001, fim);

    osc.connect(filter);
    harmonico.connect(gHarm);
    gHarm.connect(filter);
    filter.connect(env);

    env.connect(dryBus);
    env.connect(wetBus);
    env.connect(delayBus);

    osc.start(inicio);
    harmonico.start(inicio);
    osc.stop(fim + 0.05);
    harmonico.stop(fim + 0.05);

    trackNode(osc, fim + 0.05);
    trackNode(harmonico, fim + 0.05);
  }

  function agendarAcordeRhodes(frequencias, duracaoSeg, ganhoBase = 0.11) {
    if (!ctx || !dryBus || !wetBus) return;
    const inicio = ctx.currentTime + 0.04;
    const fim = inicio + duracaoSeg;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1400, inicio);
    filter.frequency.exponentialRampToValueAtTime(520, fim);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, inicio);
    env.gain.linearRampToValueAtTime(ganhoBase, inicio + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, fim);

    filter.connect(env);
    env.connect(dryBus);
    env.connect(wetBus);

    frequencias.forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, inicio);

      const g = ctx.createGain();
      g.gain.value = 1 / frequencias.length;
      osc.connect(g);
      g.connect(filter);

      osc.start(inicio);
      osc.stop(fim + 0.05);
      trackNode(osc, fim + 0.05);
    });
  }

  function agendarPulsoLofi(tipo) {
    if (!ctx || !dryBus) return;
    const inicio = ctx.currentTime + 0.04;

    if (tipo === "kick") {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(105, inicio);
      osc.frequency.exponentialRampToValueAtTime(42, inicio + 0.14);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, inicio);
      env.gain.linearRampToValueAtTime(0.11, inicio + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.24);

      osc.connect(env);
      env.connect(dryBus);
      osc.start(inicio);
      osc.stop(inicio + 0.26);
      trackNode(osc, inicio + 0.26);
    } else if (tipo === "brush" && noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1800;
      filter.Q.value = 1.2;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, inicio);
      env.gain.linearRampToValueAtTime(0.016, inicio + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.09);

      src.connect(filter);
      filter.connect(env);
      env.connect(dryBus);
      src.start(inicio);
      src.stop(inicio + 0.11);
      trackNode(src, inicio + 0.11);
    }
  }

  function executarPasso() {
    if (!ctx || ctx.state !== "running" || !playing) return;

    const prog = PROGRESSOES[currentTrack] || PROGRESSOES[DEFAULT_TRACK_ID];
    const totalSteps = prog.acordes.length * prog.stepsPorAcorde;
    const pos = stepIndex % totalSteps;
    const acordeIdx = Math.floor(pos / prog.stepsPorAcorde);
    const passoNoAcorde = pos % prog.stepsPorAcorde;
    const acorde = prog.acordes[acordeIdx];
    const duracaoAcordeSeg = (prog.stepMs * prog.stepsPorAcorde) / 1000;

    if (currentTrack === "nebula-focus") {
      if (passoNoAcorde === 0) {
        agendarPad(acorde.pad, duracaoAcordeSeg, 500, 0.12);
        agendarBaixo(acorde.baixo, duracaoAcordeSeg, 0.13);
      }
      if (passoNoAcorde === 1 || passoNoAcorde === 3 || passoNoAcorde === 5 || (passoNoAcorde === 7 && Math.random() < 0.6)) {
        const nota = acorde.escala[(stepIndex + acordeIdx) % acorde.escala.length];
        agendarNotaEstelar(nota, 2.5, 0.06);
      }
    } else if (currentTrack === "orbital-lofi") {
      if (passoNoAcorde === 0) {
        agendarPad(acorde.pad, duracaoAcordeSeg, 420, 0.07);
        agendarAcordeRhodes(acorde.pad.map((f) => f * 2), duracaoAcordeSeg * 0.85, 0.09);
        agendarBaixo(acorde.baixo, duracaoAcordeSeg * 0.9, 0.14);
      }
      if (passoNoAcorde === 4) {
        agendarAcordeRhodes(acorde.pad.map((f) => f * 2), duracaoAcordeSeg * 0.55, 0.065);
      }
      // Pulso suave de estudo (kick no 0 e 5, brush no 2 e 6)
      if (passoNoAcorde === 0 || passoNoAcorde === 5) {
        agendarPulsoLofi("kick");
      } else if (passoNoAcorde === 2 || passoNoAcorde === 6) {
        agendarPulsoLofi("brush");
      }
      if (passoNoAcorde % 2 === 1 && Math.random() < 0.72) {
        const nota = acorde.escala[Math.floor(Math.random() * acorde.escala.length)];
        agendarNotaEstelar(nota, 1.5, 0.048);
      }
    } else {
      // deep-cosmos
      if (passoNoAcorde === 0) {
        agendarPad(acorde.pad, duracaoAcordeSeg, 380, 0.13);
        agendarBaixo(acorde.baixo, duracaoAcordeSeg, 0.12);
      }
      if ((passoNoAcorde === 2 || passoNoAcorde === 6) && Math.random() < 0.75) {
        const nota = acorde.escala[Math.floor(Math.random() * acorde.escala.length)];
        agendarNotaEstelar(nota, 3.4, 0.05);
      }
    }

    stepIndex = (stepIndex + 1) % totalSteps;
  }

  function atualizarGanhos(imediato = false) {
    if (!ctx || !masterGain || !musicGain) return;
    const agora = ctx.currentTime;
    const alvoMaster = enabled ? volumeParaGanho(volume) : 0;
    const alvoMusic = enabled && musicWanted && volume > 0 ? 1 : 0;

    if (imediato) {
      masterGain.gain.setValueAtTime(alvoMaster, agora);
      musicGain.gain.setValueAtTime(alvoMusic, agora);
    } else {
      masterGain.gain.setTargetAtTime(alvoMaster, agora, 0.08);
      musicGain.gain.setTargetAtTime(alvoMusic, agora, 0.25);
    }
  }

  function pararScheduler() {
    if (schedulerId !== null) {
      clearInterval(schedulerId);
      schedulerId = null;
    }
  }

  function iniciarScheduler() {
    pararScheduler();
    const prog = PROGRESSOES[currentTrack] || PROGRESSOES[DEFAULT_TRACK_ID];
    executarPasso();
    schedulerId = setInterval(executarPasso, prog.stepMs);
  }

  async function syncPlayback() {
    const deveTocar = Boolean(enabled && musicWanted && volume > 0);

    if (!deveTocar) {
      playing = false;
      pararScheduler();
      atualizarGanhos(false);
      return false;
    }

    const audioCtx = ensureContext();
    if (!audioCtx) return false;

    if (audioCtx.state === "suspended") {
      try {
        await audioCtx.resume();
      } catch {
        return false;
      }
    }

    if (audioCtx.state !== "running") {
      return false;
    }

    if (!playing) {
      playing = true;
      stepIndex = 0;
      atualizarGanhos(false);
      iniciarScheduler();
    } else {
      atualizarGanhos(false);
    }

    return true;
  }

  return {
    setEnabled(valor) {
      enabled = Boolean(valor);
      return syncPlayback();
    },

    setVolume(valor) {
      volume = normalizarVolume(valor, 50);
      return syncPlayback();
    },

    setMusicWanted(valor) {
      musicWanted = Boolean(valor);
      return syncPlayback();
    },

    setTrack(trackId) {
      const proxima = obterTrilhaValida(trackId);
      if (proxima === currentTrack) return syncPlayback();
      currentTrack = proxima;
      stepIndex = 0;
      if (playing) {
        iniciarScheduler();
      }
      return syncPlayback();
    },

    async unlockAndSync() {
      const audioCtx = ensureContext();
      if (!audioCtx) return false;

      if (audioCtx.state === "suspended") {
        try {
          await audioCtx.resume();
        } catch {
          return false;
        }
      }

      return syncPlayback();
    },

    getState() {
      return {
        enabled,
        volume,
        musicWanted,
        track: currentTrack,
        playing: playing && ctx?.state === "running",
        contextState: ctx?.state ?? "uninitialized",
      };
    },

    playSfx(tipo = "test") {
      if (!enabled || volume <= 0) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;

      const disparar = () => {
        if (!sfxGain) return;
        const agora = audioCtx.currentTime;

        const tocarNota = (freq, atraso, duracao, tipoOnda = "sine", ganho = 0.22) => {
          const osc = audioCtx.createOscillator();
          const env = audioCtx.createGain();
          osc.type = tipoOnda;
          osc.frequency.setValueAtTime(freq, agora + atraso);

          env.gain.setValueAtTime(0.0001, agora + atraso);
          env.gain.linearRampToValueAtTime(ganho, agora + atraso + 0.018);
          env.gain.exponentialRampToValueAtTime(0.0001, agora + atraso + duracao);

          osc.connect(env);
          env.connect(sfxGain);

          osc.start(agora + atraso);
          osc.stop(agora + atraso + duracao + 0.03);
          trackNode(osc, agora + atraso + duracao + 0.03);
        };

        if (tipo === "correct") {
          tocarNota(587.33, 0, 0.22, "sine", 0.2);
          tocarNota(880.0, 0.09, 0.35, "triangle", 0.16);
        } else if (tipo === "wrong") {
          tocarNota(311.13, 0, 0.18, "triangle", 0.16);
          tocarNota(233.08, 0.11, 0.28, "sine", 0.15);
        } else if (tipo === "powerup") {
          tocarNota(523.25, 0, 0.16, "sine", 0.16);
          tocarNota(659.25, 0.06, 0.18, "sine", 0.16);
          tocarNota(1046.5, 0.12, 0.32, "triangle", 0.14);
        } else if (tipo === "finish") {
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            tocarNota(f, idx * 0.085, 0.45, "sine", 0.16);
          });
        } else {
          // "test"
          tocarNota(587.33, 0, 0.25, "sine", 0.18);
          tocarNota(880.0, 0.08, 0.32, "sine", 0.14);
        }
      };

      if (audioCtx.state === "suspended") {
        audioCtx.resume().then(disparar).catch(() => {});
      } else {
        disparar();
      }
    },

    dispose() {
      playing = false;
      pararScheduler();
      activeNodes.forEach((node) => {
        try {
          if (typeof node.stop === "function") node.stop();
          node.disconnect();
        } catch {
          // Ignora nos ja encerrados
        }
      });
      activeNodes.clear();
      if (ctx && typeof ctx.close === "function") {
        ctx.close().catch(() => {});
      }
      ctx = null;
    },
  };
}
