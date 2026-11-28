"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { formatDuration } from "@/lib/format";

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const clock = (s: number) => formatDuration(Math.max(0, Math.floor(s)));
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

type Props = {
    src: string;
    durationHint?: number;
    videoRef?: React.RefObject<HTMLVideoElement | null>;
    fill?: boolean;
};

const timeFont = "font-[family-name:var(--font-sora)] tabular-nums";

const iconBtn =
    "grid h-9 w-9 place-items-center rounded-full text-white hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white";

export default function VideoPlayer({ src, durationHint = 0, videoRef, fill = false }: Props) {
    const ownRef = useRef<HTMLVideoElement>(null);
    const ref = videoRef ?? ownRef;
    const wrapRef = useRef<HTMLDivElement>(null);
    const idleTimer = useRef<number | null>(null);
    const probing = useRef(false);

    const [playing, setPlaying] = useState(false);
    const [current, setCurrent] = useState(0);
    const [realDuration, setRealDuration] = useState<number | null>(null);
    const [buffered, setBuffered] = useState(0);
    const [volume, setVolume] = useState(1);
    const [muted, setMuted] = useState(false);
    const [speedIndex, setSpeedIndex] = useState(0);
    const [fullscreen, setFullscreen] = useState(false);
    const [showUI, setShowUI] = useState(true);
    const [hover, setHover] = useState<{ x: number; t: number } | null>(null);

    const total = realDuration ?? durationHint;
    const pct = total > 0 ? clamp((current / total) * 100, 0, 100) : 0;
    const bufferedPct = total > 0 ? clamp((buffered / total) * 100, 0, 100) : 0;
    const visible = showUI || !playing;

    const syncDuration = useCallback(() => {
        const v = ref.current;
        if (v && Number.isFinite(v.duration) && v.duration > 0) setRealDuration(v.duration);
    }, [ref]);

    const syncBuffered = useCallback(() => {
        const v = ref.current;
        if (v && v.buffered.length) setBuffered(v.buffered.end(v.buffered.length - 1));
    }, [ref]);


    function onLoadedMetadata(e: React.SyntheticEvent<HTMLVideoElement>) {
        const v = e.currentTarget;
        if (v.duration === Infinity) {
            probing.current = true;
            const done = () => {
                v.removeEventListener("timeupdate", done);
                v.currentTime = 0;
                probing.current = false;
                syncDuration();
            };
            v.addEventListener("timeupdate", done);
            v.currentTime = 1e101;
        } else {
            syncDuration();
        }
    }

    function togglePlay() {
        const v = ref.current;
        if (!v) return;
        if (v.paused) v.play().catch(() => {});
        else v.pause();
    }

    function seekTo(t: number) {
        const v = ref.current;
        if (!v || !total) return;
        const next = clamp(t, 0, total);
        v.currentTime = next;
        setCurrent(next);
    }

    function toggleMute() {
        const v = ref.current;
        if (v) v.muted = !v.muted;
    }

    function changeVolume(n: number) {
        const v = ref.current;
        if (!v) return;
        v.muted = n === 0;
        v.volume = n;
    }

    function cycleSpeed() {
        const v = ref.current;
        const next = (speedIndex + 1) % SPEEDS.length;
        if (v) v.playbackRate = SPEEDS[next];
        setSpeedIndex(next);
    }

    async function toggleFullscreen() {
        const w = wrapRef.current;
        const v = ref.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
        if (!w) return;
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (w.requestFullscreen) await w.requestFullscreen();
        else v?.webkitEnterFullscreen?.(); // iPhone Safari
    }

    const poke = useCallback(() => {
        setShowUI(true);
        if (idleTimer.current) window.clearTimeout(idleTimer.current);
        idleTimer.current = window.setTimeout(() => {
            if (ref.current && !ref.current.paused) setShowUI(false);
        }, 2500);
    }, [ref]);

    useEffect(() => {
        const onChange = () => setFullscreen(document.fullscreenElement === wrapRef.current);
        document.addEventListener("fullscreenchange", onChange);
        return () => {
            document.removeEventListener("fullscreenchange", onChange);
            if (idleTimer.current) window.clearTimeout(idleTimer.current);
        };
    }, []);

    function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
        if (e.target !== e.currentTarget) return;
        const keys: Record<string, () => void> = {
            " ": togglePlay,
            k: togglePlay,
            ArrowLeft: () => seekTo(current - 5),
            ArrowRight: () => seekTo(current + 5),
            m: toggleMute,
            f: () => void toggleFullscreen(),
        };
        const action = keys[e.key];
        if (action) {
            e.preventDefault();
            action();
        }
    }

    function onBarMove(e: React.MouseEvent<HTMLDivElement>) {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = clamp(e.clientX - rect.left, 0, rect.width);
        setHover({ x, t: (x / rect.width) * total });
    }

    return (
        <div
            ref={wrapRef}
            tabIndex={0}
            onKeyDown={onKeyDown}
            onPointerMove={poke}
            onPointerDown={poke}
            onFocus={() => setShowUI(true)}
            onMouseLeave={() => playing && setShowUI(false)}
            className={`relative select-none overflow-hidden bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1F7A8C] ${
                fill ? "h-full w-full" : "aspect-video rounded-[28px]"
            }`}
        >
            <video
                ref={ref}
                src={src}
                playsInline
                preload="metadata"
                onClick={togglePlay}
                onLoadedMetadata={onLoadedMetadata}
                onDurationChange={syncDuration}
                onTimeUpdate={(e) => !probing.current && setCurrent(e.currentTarget.currentTime)}
                onProgress={syncBuffered}
                onPlay={() => {
                    setPlaying(true);
                    poke();
                }}
                onPause={() => setPlaying(false)}
                onEnded={() => {
                    setPlaying(false);
                    setShowUI(true);
                }}
                onVolumeChange={(e) => {
                    setVolume(e.currentTarget.volume);
                    setMuted(e.currentTarget.muted);
                }}
                className="h-full w-full cursor-pointer object-contain"
            />

            {!playing && (
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 m-auto grid h-16 w-16 place-items-center rounded-full bg-black/55 text-white"
                >
          <Play size={26} className="ml-1 fill-current" />
        </span>
            )}

            <div
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-3 pt-12 transition-opacity duration-200 focus-within:pointer-events-auto focus-within:opacity-100 ${
                    visible ? "opacity-100" : "pointer-events-none opacity-0"
                }`}
            >
                {/* Seek bar */}
                <div
                    className="group/bar relative flex h-5 cursor-pointer items-center"
                    onMouseMove={onBarMove}
                    onMouseLeave={() => setHover(null)}
                >
                    <div className="relative h-1 w-full rounded-full bg-white/25 transition-[height] group-hover/bar:h-1.5">
                        <div className="absolute inset-y-0 left-0 rounded-full bg-white/40" style={{ width: `${bufferedPct}%` }} />
                        <div className="absolute inset-y-0 left-0 rounded-full bg-[#FF7A59]" style={{ width: `${pct}%` }} />
                        <div
                            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-[#FF7A59] transition-transform group-hover/bar:scale-100 group-focus-within/bar:scale-100"
                            style={{ left: `${pct}%` }}
                        />
                    </div>
                    {hover && total > 0 && (
                        <span
                            className={`pointer-events-none absolute bottom-6 -translate-x-1/2 rounded bg-black/85 px-2 py-1 ${timeFont} text-xs font-semibold text-white`}
                            style={{ left: hover.x }}
                        >
              {clock(hover.t)}
            </span>
                    )}
                    <input
                        type="range"
                        min={0}
                        max={total || 1}
                        step={0.1}
                        value={clamp(current, 0, total || 1)}
                        disabled={!total}
                        onChange={(e) => seekTo(Number(e.target.value))}
                        aria-label="Seek"
                        aria-valuetext={`${clock(current)} of ${clock(total)}`}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                </div>

                {/* Buttons */}
                <div className="mt-1 flex items-center gap-1 text-white">
                    <button onClick={togglePlay} aria-label={playing ? "Pause" : "Play"} className={iconBtn}>
                        {playing ? <Pause size={20} className="fill-current" /> : <Play size={20} className="fill-current" />}
                    </button>

                    <div className="group/vol flex items-center">
                        <button onClick={toggleMute} aria-label={muted || volume === 0 ? "Unmute" : "Mute"} className={iconBtn}>
                            {muted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
                        </button>
                        <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={muted ? 0 : volume}
                            onChange={(e) => changeVolume(Number(e.target.value))}
                            aria-label="Volume"
                            style={{
                                background: `linear-gradient(to right, #FF7A59 ${(muted ? 0 : volume) * 100}%, rgba(255,255,255,0.3) 0)`,
                            }}
                            className="hidden h-1 w-0 cursor-pointer appearance-none rounded-full opacity-0 transition-all duration-200 group-hover/vol:w-20 group-hover/vol:opacity-100 focus-visible:w-20 focus-visible:opacity-100 sm:block [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[#FF7A59] [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#FF7A59]"
                        />
                    </div>

                    <span className={`ml-2 ${timeFont} text-sm font-semibold`}>
            {clock(current)} <span className="text-white/60">/ {clock(total)}</span>
          </span>

                    <span className="flex-1" />

                    <button
                        onClick={cycleSpeed}
                        aria-label={`Playback speed ${SPEEDS[speedIndex]}x. Click to change.`}
                        className={`h-9 rounded-full px-3 ${timeFont} text-xs font-bold text-white hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white`}
                    >
                        {SPEEDS[speedIndex]}x
                    </button>
                    <button onClick={() => void toggleFullscreen()} aria-label={fullscreen ? "Exit full screen" : "Full screen"} className={iconBtn}>
                        {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
                    </button>
                </div>
            </div>
        </div>
    );
}