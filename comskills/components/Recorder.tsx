"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, Camera, ImagePlus, ImageIcon } from "lucide-react";
import { formatTime, useRecorder, type RecordingResult } from "@/hooks/useRecorder";
import { PRESETS, type BackgroundChoice } from "@/lib/background/processor";

const display = "font-[family-name:var(--font-sora)] tracking-[-0.03em]";
const focus =
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FAF8F5]";

function Tile({
                  label,
                  selected,
                  onClick,
                  children,
                  style,
              }: {
    label: string;
    selected: boolean;
    onClick: () => void;
    children?: React.ReactNode;
    style?: React.CSSProperties;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            aria-label={label}
            className={`flex w-full flex-col items-center gap-1 ${focus}`}
        >
            <span
                style={style}
                className={`grid h-14 w-full place-items-center overflow-hidden rounded-xl border-2 bg-[#2A3A5E] text-[#FAF8F5] ${
                    selected ? "border-[#FF7A59]" : "border-white/20 hover:border-white/50"
                }`}
            >
                {children}
            </span>
            <span className="text-[11px] font-semibold text-[#FAF8F5]/85">{label}</span>
        </button>
    );
}

export default function Recorder({
                                     onComplete,
                                     maxSeconds = 300,
                                 }: {
    onComplete: (result: RecordingResult) => void;
    maxSeconds?: number;
}) {
    const r = useRecorder({ onComplete, maxSeconds });
    const videoRef = useRef<HTMLVideoElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const thumbRef = useRef<string | null>(null);
    const [panelOpen, setPanelOpen] = useState(false);
    const [thumb, setThumb] = useState<string | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);

    useEffect(() => {
        if (videoRef.current) videoRef.current.srcObject = r.stream;
    }, [r.stream]);

    useEffect(() => {
        thumbRef.current = thumb;
    }, [thumb]);
    useEffect(() => () => {
        if (thumbRef.current) URL.revokeObjectURL(thumbRef.current);
    }, []);
    useEffect(() => {
        if (r.status !== "ready") setPanelOpen(false);
    }, [r.status]);

    const live = r.status === "ready" || r.status === "countdown" || r.status === "recording";
    const loadingEffect = r.effectStatus === "loading";
    const bg = r.background;

    function choose(choice: BackgroundChoice) {
        setUploadError(null);
        void r.setBackground(choice);
    }

    async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
            setUploadError("Choose an image under 10 MB.");
            return;
        }
        try {
            const bitmap = await createImageBitmap(file);
            setThumb((old) => {
                if (old) URL.revokeObjectURL(old);
                return URL.createObjectURL(file);
            });
            choose({ kind: "image", bitmap });
        } catch {
            setUploadError("Couldn't read that image.");
        }
    }

    return (
        <div className="relative grid aspect-[3/4] place-items-center overflow-hidden rounded-[28px] bg-[#14213D] p-6 text-center sm:aspect-video">
            <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`absolute inset-0 h-full w-full -scale-x-100 object-cover ${live ? "" : "invisible"}`}
            />
            {!live && (
                <div className="relative flex max-w-md flex-col items-center gap-5">
                    <h2 className={`${display} text-[clamp(26px,4.5vw,44px)] font-extrabold leading-[1.02] text-[#FAF8F5]`}>
                        {r.status === "error" ? "We can't reach your camera" : "Ready to practice?"}
                    </h2>
                    <p className="text-sm leading-normal text-[#C9C3B8]">
                        {r.error ?? "Your video stays on this device until you choose to save it."}
                    </p>
                    <button
                        onClick={r.openCamera}
                        disabled={r.status === "requesting"}
                        className={`inline-flex items-center gap-2 rounded-full bg-[#FAF8F5] px-6 py-3 text-xs font-extrabold uppercase tracking-[0.14em] text-[#14213D] hover:bg-white disabled:opacity-60 ${focus}`}
                    >
                        <Camera size={16} />
                        {r.status === "requesting" ? "Waiting for permission..." : r.status === "error" ? "Try again" : "Turn on camera"}
                    </button>
                </div>
            )}
            {r.status === "countdown" && (
                <div className="absolute inset-0 grid place-items-center bg-[#14213D]/55" aria-live="assertive">
                    <span className={`${display} text-[clamp(96px,20vw,200px)] font-extrabold leading-none text-[#FAF8F5]`}>
                        {r.count}
                    </span>
                    <button
                        onClick={r.cancelCountdown}
                        className={`absolute bottom-6 text-xs font-extrabold uppercase tracking-[0.14em] text-[#FAF8F5] ${focus}`}
                    >
                        Cancel
                    </button>
                </div>
            )}
            {r.status === "recording" && (
                <span className="absolute left-5 top-5 flex items-center gap-2 rounded-full bg-[#14213D]/70 px-3 py-1.5 font-mono text-xs font-semibold text-[#FAF8F5]">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[#FF7A59] motion-reduce:animate-none" />
                    {formatTime(r.elapsed)} / {formatTime(r.maxSeconds)}
                </span>
            )}
            {r.status === "ready" && (
                <>
                    <button
                        type="button"
                        onClick={() => setPanelOpen((o) => !o)}
                        aria-expanded={panelOpen}
                        aria-label="Background"
                        className={`absolute bottom-5 left-5 inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-[#14213D]/75 px-3 text-xs font-bold titlecase tracking-[0.14em] text-[#FAF8F5] backdrop-blur hover:bg-[#14213D] sm:px-4 ${focus}`}
                    >
                        <ImageIcon size={16} aria-hidden />
                        <span className="hidden sm:inline">{bg.kind === "none" ? "Background" : "Background on"}</span>
                    </button>

                    {panelOpen && (
                        <div
                            role="group"
                            aria-label="Choose a background"
                            onKeyDown={(e) => e.key === "Escape" && setPanelOpen(false)}
                            className="absolute bottom-28 left-3 right-3 max-h-[calc(100%-8rem)] overflow-y-auto rounded-2xl bg-[#14213D]/92 p-4 text-left backdrop-blur sm:left-5 sm:right-auto sm:w-[340px]"
                        >
                            <p className="text-[11px] font-extrabold titlecase tracking-[0.14em] text-[#5FC3D4]">Background</p>
                            <div className="mt-3 grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-4">
                                <Tile label="None" selected={bg.kind === "none"} onClick={() => choose({ kind: "none" })}>
                                    <Ban size={20} />
                                </Tile>
                                <Tile
                                    label="Blur"
                                    selected={bg.kind === "blur"}
                                    onClick={() => choose({ kind: "blur" })}
                                    style={{ background: "radial-gradient(circle at 35% 40%, #8C97B2 0%, #4A5878 55%, #2A3A5E 100%)" }}
                                >
                                    <span className="h-6 w-6 rounded-full bg-[#FAF8F5]/80 blur-[3px]" />
                                </Tile>
                                {PRESETS.map((p) => (
                                    <Tile
                                        key={p.id}
                                        label={p.label}
                                        selected={bg.kind === "preset" && bg.id === p.id}
                                        onClick={() => choose({ kind: "preset", id: p.id })}
                                        style={{ background: p.css }}
                                    />
                                ))}
                                <Tile
                                    label="Your image"
                                    selected={bg.kind === "image"}
                                    onClick={() => fileRef.current?.click()}
                                    style={thumb ? { backgroundImage: `url(${thumb})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
                                >
                                    {!thumb && <ImagePlus size={20} />}
                                </Tile>
                            </div>
                            <input ref={fileRef} type="file" accept="image/*" onChange={onFile} className="hidden" aria-label="Upload a background image" />

                            <div aria-live="polite" className="mt-3 min-h-4 text-xs leading-snug">
                                {loadingEffect && <p className="text-[#C9C3B8]">Loading the effect. The first time can take a few seconds.</p>}
                                {(r.effectError || uploadError) && <p className="font-semibold text-[#FFB4A2]">{r.effectError ?? uploadError}</p>}
                                {!loadingEffect && !r.effectError && !uploadError && bg.kind !== "none" && (
                                    <p className="text-[#C9C3B8]">Done on your device. Keep this tab open while you record.</p>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Record / stop */}
            {(r.status === "ready" || r.status === "recording") && (
                <div className="absolute bottom-5 flex flex-col items-center gap-2">
                    <button
                        onClick={r.status === "ready" ? r.start : r.stop}
                        disabled={r.status === "ready" && loadingEffect}
                        aria-label={r.status === "ready" ? "Start recording" : "Stop recording"}
                        className={`grid h-16 w-16 place-items-center rounded-full bg-[#FAF8F5] ring-4 ring-[#FAF8F5]/30 hover:scale-105 disabled:opacity-50 motion-reduce:hover:scale-100 ${focus}`}
                    >
                        {r.status === "ready" ? (
                            <span className="h-7 w-7 rounded-full bg-[#FF7A59]" />
                        ) : (
                            <span className="h-6 w-6 rounded-md bg-[#FF7A59]" />
                        )}
                    </button>
                    {r.status === "ready" && (
                        <span className="text-xs text-[#FAF8F5]/80">
                            {loadingEffect ? "Getting your background ready..." : "Starts after a 3 second countdown"}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}