import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COSMIC_TRACKS,
  createCosmicAudioEngine,
  DEFAULT_TRACK_ID,
  normalizarVolume,
  obterTrilhaValida,
  volumeParaGanho,
} from "./audioEngine";

function criarMockAudioContext() {
  const criarParam = (valorInicial = 0) => ({
    value: valorInicial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  });

  const criarNodeComConnect = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: criarParam(1),
    frequency: criarParam(440),
    Q: criarParam(1),
    delayTime: criarParam(0.4),
    threshold: criarParam(-16),
    knee: criarParam(18),
    ratio: criarParam(3),
    attack: criarParam(0.02),
    release: criarParam(0.25),
    type: "sine",
    buffer: null,
    start: vi.fn(),
    stop: vi.fn(),
    onended: null,
  });

  return {
    state: "running",
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createDynamicsCompressor: vi.fn(() => criarNodeComConnect()),
    createGain: vi.fn(() => criarNodeComConnect()),
    createConvolver: vi.fn(() => criarNodeComConnect()),
    createDelay: vi.fn(() => criarNodeComConnect()),
    createBiquadFilter: vi.fn(() => criarNodeComConnect()),
    createOscillator: vi.fn(() => criarNodeComConnect()),
    createBufferSource: vi.fn(() => criarNodeComConnect()),
    createBuffer: vi.fn((channels, length) => ({
      getChannelData: () => new Float32Array(length),
    })),
  };
}

describe("audioEngine", () => {
  const AudioOriginal = window.AudioContext;

  afterEach(() => {
    window.AudioContext = AudioOriginal;
    vi.restoreAllMocks();
  });

  it("normaliza volume entre 0 e 100", () => {
    expect(normalizarVolume(-20)).toBe(0);
    expect(normalizarVolume(150)).toBe(100);
    expect(normalizarVolume(42.7)).toBe(43);
    expect(normalizarVolume("abc", 50)).toBe(50);
  });

  it("valida trilhas cosmicas e aplica fallback padrao", () => {
    expect(COSMIC_TRACKS.length).toBeGreaterThanOrEqual(3);
    expect(obterTrilhaValida("orbital-lofi")).toBe("orbital-lofi");
    expect(obterTrilhaValida("inexistente")).toBe(DEFAULT_TRACK_ID);
  });

  it("converte volume em ganho perceptual crescente e zero quando mudo", () => {
    expect(volumeParaGanho(0)).toBe(0);
    expect(volumeParaGanho(50)).toBeGreaterThan(0);
    expect(volumeParaGanho(100)).toBeGreaterThan(volumeParaGanho(50));
  });

  it("nao falha quando AudioContext nao esta disponivel", async () => {
    window.AudioContext = undefined;
    const engine = createCosmicAudioEngine();

    expect(await engine.setMusicWanted(true)).toBe(false);
    expect(() => engine.playSfx("correct")).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });

  it("inicia, alterna trilha, ajusta volume e pausa com Web Audio API", async () => {
    const mockCtx = criarMockAudioContext();
    window.AudioContext = function MockAudioContext() {
      return mockCtx;
    };

    const engine = createCosmicAudioEngine();
    engine.setEnabled(true);
    engine.setVolume(65);
    await engine.setTrack("orbital-lofi");
    const tocando = await engine.setMusicWanted(true);

    expect(tocando).toBe(true);
    expect(engine.getState().playing).toBe(true);
    expect(engine.getState().track).toBe("orbital-lofi");
    expect(mockCtx.createOscillator).toHaveBeenCalled();

    engine.playSfx("finish");
    await engine.setMusicWanted(false);
    expect(engine.getState().playing).toBe(false);

    engine.dispose();
    expect(mockCtx.close).toHaveBeenCalled();
  });
});
