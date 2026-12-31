// ===================== Shared engine types =====================
export type TrackKind = 'video' | 'audio';
export type MediaKind = 'video' | 'audio' | 'image';
export type ClipKind = 'media' | 'text' | 'magnifier';
export type PlacementKind = MediaKind | 'text' | 'magnifier';
export type TransitionType =
  | 'none' | 'fade' | 'fade-black' | 'fade-white'
  | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down'
  | 'push-left' | 'push-right' | 'push-up' | 'push-down' | 'reveal-left' | 'reveal-right'
  | 'wipe-left' | 'wipe-right' | 'wipe-up' | 'wipe-down' | 'barn-h' | 'barn-v'
  | 'iris' | 'diamond' | 'clock' | 'blinds-h' | 'blinds-v'
  | 'zoom' | 'zoom-out' | 'cross-zoom' | 'spin' | 'flip' | 'blur' | 'pixelate';
export type FitMode = 'contain' | 'cover' | 'stretch';
export type TextAlign = 'left' | 'center' | 'right';
export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn'
  | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';
export type KeyframeEase = 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'hold';
export type MagnifierShape = 'circle' | 'rounded' | 'rect';

/**
 * Colour grade of a picture layer, after the Lumetri-style grading panel of FilmCraft
 * (github.com/storytold/filmcraft, MIT/Apache-2.0): Basic Correction, Creative and Vignette, each with
 * its own on/off switch. Sliders are in the panel's units (mostly −100…100, exposure in stops).
 */
export interface Grade {
  basicOn: boolean; temperature: number; tint: number; exposure: number; contrast: number;
  highlights: number; shadows: number; whites: number; blacks: number; saturation: number;
  creativeOn: boolean; vibrance: number; fadedFilm: number; creativeSat: number; shadowTint: string; highlightTint: string;
  vignetteOn: boolean; vignetteAmount: number; vignetteMidpoint: number; vignetteRoundness: number; vignetteFeather: number;
  /** RGB curves: a master curve on all channels, then one per channel; points are [input, output] in 0…1. */
  curvesOn: boolean; curves: Curves;
}

export type CurvePoint = [number, number];
export interface Curves { luma: CurvePoint[]; red: CurvePoint[]; green: CurvePoint[]; blue: CurvePoint[] }

/**
 * Audio effects of a clip, after FilmCraft's clip effects: filters, a three-band EQ, a compressor,
 * echo, reverb and pan. Neutral values (0 Hz filters, 0 dB bands, 0 mixes) leave the sound untouched.
 */
export interface AudioFx {
  /** High-pass / low-pass corner in Hz; 0 = off. */
  highPass: number; lowPass: number;
  /** Shelf at 120 Hz, a bell at `eqMidFreq`, shelf at 8 kHz; gains in dB. */
  eqLow: number; eqMid: number; eqMidFreq: number; eqHigh: number;
  compOn: boolean; compThreshold: number; compRatio: number; compAttack: number; compRelease: number; compMakeup: number;
  /** Echo: time in seconds, feedback 0…0.9, mix 0…1. */
  delayTime: number; delayFeedback: number; delayMix: number;
  /** Reverb: decay in seconds, mix 0…1. */
  reverbDecay: number; reverbMix: number;
  /** −1 (left) … 1 (right). */
  pan: number;
}

export type SpeedCurveKey = 'none' | 'montage' | 'hero' | 'bullet' | 'jumpCut' | 'flashIn' | 'flashOut';
export type CanvasFill = 'none' | 'blur' | 'color';
export type MaskType = 'none' | 'linear' | 'mirror' | 'circle' | 'rect' | 'heart' | 'star';
export type VideoEffect =
  | 'none' | 'glitch' | 'rgbSplit' | 'vhs' | 'grain' | 'oldFilm' | 'shake' | 'zoomPulse' | 'flash'
  | 'lightLeak' | 'waves' | 'mirror' | 'kaleidoscope' | 'mosaic' | 'neon';
export type TextAnimIn = 'none' | 'typewriter' | 'words' | 'fadeUp' | 'pop' | 'bounce' | 'slide' | 'blur' | 'drop';
export type TextAnimOut = 'none' | 'typewriter' | 'fadeDown' | 'shrink' | 'slide' | 'blur' | 'fall';
export type TextAnimLoop = 'none' | 'pulse' | 'wave' | 'shake' | 'swing' | 'blink' | 'rainbow' | 'karaoke';

/** Green screen: pixels near `color` become transparent. similarity / smooth / spill in 0…100. */
export interface ChromaKey { on: boolean; color: string; similarity: number; smooth: number; spill: number }
/** Shape mask in % of the (cropped) picture: centre, size, turn in degrees and soft edge. */
export interface Mask { type: MaskType; x: number; y: number; width: number; height: number; rotation: number; feather: number; invert: boolean }
/** A moving picture effect; intensity 0…100, speed 1 = normal. */
export interface Vfx { type: VideoEffect; intensity: number; speed: number }

/** A named point (or range) on the timeline. */
export interface Marker { id: string; time: number; duration: number; name: string; color: string; comment: string }

/** The properties a keyframe animates, with their value at one moment. */
export interface KeyframeValues { x: number; y: number; scale: number; rotation: number; opacity: number }
/** `t` is seconds from the clip's start; `ease` shapes the way to the next keyframe. */
export interface Keyframe extends KeyframeValues { t: number; ease: KeyframeEase }

export interface Transition { type: TransitionType; duration: number }

export interface Track {
  id: string; kind: TrackKind; name: string;
  muted: boolean; solo: boolean; locked: boolean; hidden: boolean; volume: number;
  /** Opacity of the whole layer (video tracks), multiplied with each clip's own opacity. */
  opacity: number;
}

export interface Clip {
  id: string; trackId: string | null; mediaId: string | null; kind: ClipKind; name: string;
  start: number; duration: number; offset: number;
  volume: number; muted: boolean; fadeIn: number; fadeOut: number;
  opacity: number; fit: FitMode; scale: number; x: number; y: number;
  transIn: Transition; transOut: Transition;
  text: string; fontFamily: string; fontSize: number; color: string; bold: boolean; italic: boolean; align: TextAlign;
  bgEnabled: boolean; bgColor: string; bgOpacity: number; outlineColor: string; outlineWidth: number; shadow: boolean; lineHeight: number;
  /** Text shadow: colour, opacity, blur and offset (blur/offsets in % of the font size). */
  shadowColor: string; shadowOpacity: number; shadowBlur: number; shadowX: number; shadowY: number;
  /** Mirror image of the text below it: opacity at the top, gap and fade length (in % of the text block height). */
  reflection: boolean; reflectionOpacity: number; reflectionGap: number; reflectionLength: number;
  letterSpacing: number;
  /** Rotation around the layer's centre, in degrees (clockwise). */
  rotation: number;
  /** Crop: how much of the source is cut away on each side, in % of the source width/height. */
  cropL: number; cropT: number; cropR: number; cropB: number;
  flipH: boolean; flipV: boolean;
  /** How the layer mixes with the layers below it. */
  blendMode: BlendMode;
  /** Colour adjustments in %, hue in degrees, blur in % of the frame height (×10). */
  brightness: number; contrast: number; saturation: number; hue: number; blur: number; sepia: number; grayscale: number;
  /** Animation of position/scale/rotation/opacity; empty = the plain values above apply. */
  keyframes: Keyframe[];
  /** Magnifier layer: zoom factor, lens radius (% of frame height), shape, border and shadow. */
  magZoom: number; magSize: number; magShape: MagnifierShape; magBorderColor: string; magBorderWidth: number; magShadow: boolean;
  /** Colour grade (picture layers). */
  grade: Grade;
  /** Audio effects (clips with sound). */
  audioFx: AudioFx;
  /** Playback speed and its curve – see engine/speed.ts for what curveFrom / curveSpan mean. */
  speed: number; speedCurve: SpeedCurveKey; curveFrom: number; curveSpan: number;
  /** Keep the voice's pitch when the speed changes. */
  keepPitch: boolean;
  /** Set on a clip that plays a reversed copy: the original media and the stretch of it that was reversed. */
  reversedFrom: { mediaId: string; offset: number; length: number } | null;
  /** What fills the frame behind a picture that does not cover it. */
  canvasFill: CanvasFill; canvasColor: string;
  chroma: ChromaKey; mask: Mask; vfx: Vfx;
  /** Text animation: in and out with their length in seconds, and one that runs throughout. */
  animIn: TextAnimIn; animInDur: number; animOut: TextAnimOut; animOutDur: number; animLoop: TextAnimLoop; highlightColor: string;
  /** When each word is said, seconds from the clip's start (automatic captions); empty = words share the time evenly. */
  wordTimes: number[];
}

export interface Project {
  name: string; width: number; height: number; fps: number; background: string;
  tracks: Track[]; clips: Clip[];
  markers: Marker[];
}

export interface Thumbnail { time: number; url: string }

export interface MediaItem {
  id: string; name: string; kind: MediaKind; file: File; url: string; size: number; type: string;
  duration: number; width: number; height: number;
  thumbnails: Thumbnail[]; peaks: Float32Array | null; poster: string | null; analyzing: boolean;
  image?: HTMLImageElement; hasAudio?: boolean; recorded?: boolean;
  /** Waveform was not computed because the file is too large to decode in memory. */
  peaksSkipped?: boolean;
  /** The file was converted with ffmpeg.wasm because the browser could not decode the original. */
  transcoded?: boolean;
  /** Where the conversion ran, when one was needed. */
  convertedBy?: 'server' | 'browser';
  originalType?: string;
}

export interface MediaSummary { id: string; name: string; kind: MediaKind; duration: number; width: number; height: number; size: number; type: string }

export interface Marks { in: number | null; out: number | null }
/** Where the user was in the project: not part of the film, but part of carrying on. */
export interface ViewState {
  time: number; /** Timeline zoom (pixels per second) and scroll. */ pps: number | null; scrollLeft: number;
  clipIds: string[]; trackId: string | null; /** The file in the import player. */ source: string | null;
  programMarks: Marks; sourceMarks: [mediaId: string, marks: Marks][];
}
export interface ProjectFile { app: 'veditor'; version: number; project: Project; media: MediaSummary[]; view?: ViewState }

export interface ExportFormat { mime: string; label: string; ext: string; video: boolean }
export interface ExportOptions { format: ExportFormat; fps: number; videoBitrate?: number; audioBitrate?: number; muteMonitor?: boolean; /** Record while playing even where the fast way would work. */ realtime?: boolean }
export interface ExportProgress { time: number; duration: number; progress: number; /** The browser cannot encode ahead: the film is being recorded while it plays. */ realtime?: boolean }
export interface ExportResult { blob: Blob; ext: string; duration: number; realtime?: boolean }
