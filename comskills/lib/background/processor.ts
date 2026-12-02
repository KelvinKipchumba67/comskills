import type { ImageSegmenter } from "@mediapipe/tasks-vision";

export type BackgroundChoice =
    | { kind: "none" }
    | { kind: "blur" }
    | { kind: "preset"; id: string }
    | { kind: "image"; bitmap: ImageBitmap };

export type Preset = { id: string; label: string; stops: [number, string][]; css: string };

const grad = (...stops: [number, string][]) =>
    `linear-gradient(135deg, ${stops.map(([at, c]) => `${c} ${at * 100}%`).join(", ")})`;

export const PRESETS: Preset[] = [
    { id: "cream", label: "Cream", stops: [[0, "#FAF8F5"], [1, "#EFEAE2"]], css: grad([0, "#FAF8F5"], [1, "#EFEAE2"]) },
    { id: "navy", label: "Navy", stops: [[0, "#1D2F57"], [1, "#14213D"]], css: grad([0, "#1D2F57"], [1, "#14213D"]) },
    { id: "teal", label: "Teal", stops: [[0, "#5FC3D4"], [1, "#1F7A8C"]], css: grad([0, "#5FC3D4"], [1, "#1F7A8C"]) },
    { id: "warm", label: "Warm", stops: [[0, "#FFD166"], [1, "#FF7A59"]], css: grad([0, "#FFD166"], [1, "#FF7A59"]) },
];

export type EffectStatus = "idle" | "loading" | "ready" | "error";

const VERSION = "1.2.3";
const SOURCES = [
    { wasm: "/mediapipe/wasm", model: "/models/selfie_segmenter.tflite" },
    {
        wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`,
        model: "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
    },
];

async function createSegmenter(): Promise<ImageSegmenter> {
    const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
    for (const src of SOURCES) {
        for (const delegate of ["GPU", "CPU"] as const) {
            try {
                const files = await FilesetResolver.forVisionTasks(src.wasm);
                return await ImageSegmenter.createFromOptions(files, {
                    baseOptions: { modelAssetPath: src.model, delegate },
                    runningMode: "VIDEO",
                    outputCategoryMask: false,
                    outputConfidenceMasks: true,
                });
            } catch {
                // try the next delegate / source
            }
        }
    }
    throw new Error("The background effect could not be loaded");
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
export function looksInverted(data: ArrayLike<number>, w: number, h: number): boolean {
    let border = 0, bn = 0, center = 0, cn = 0, all = 0;
    const bx = Math.round(w * 0.12), by = Math.round(h * 0.12);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const v = data[y * w + x];
            all += v;
            if (x < bx || x >= w - bx || y < by || y >= h - by) { border += v; bn++; }
            else if (x > w * 0.3 && x < w * 0.7 && y > h * 0.3 && y < h * 0.7) { center += v; cn++; }
        }
    }
    const diff = center / Math.max(cn, 1) - border / Math.max(bn, 1);
    if (Math.abs(diff) > 0.1) return diff < 0;
    return all / (w * h) > 0.6;
}

const smoothstep = (lo: number, hi: number, x: number) => {
    const t = clamp01((x - lo) / (hi - lo));
    return t * t * (3 - 2 * t);
};

function boxBlur(src: Float32Array, dst: Float32Array, tmp: Float32Array, w: number, h: number, r: number) {
    const n = 2 * r + 1;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let sum = 0;
        for (let x = -r; x <= r; x++) sum += src[row + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++) {
            tmp[row + x] = sum / n;
            sum += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
        }
    }
    for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++) {
            dst[y * w + x] = sum / n;
            sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
        }
    }
}

export type MaskScratch = { a: Float32Array; b: Float32Array; c: Float32Array };
export const makeScratch = (n: number): MaskScratch => ({ a: new Float32Array(n), b: new Float32Array(n), c: new Float32Array(n) });
export function writeAlpha(
    conf: ArrayLike<number>,
    w: number,
    h: number,
    invert: boolean,
    prev: Float32Array,
    rgba: Uint8ClampedArray,
    scratch: MaskScratch
) {
    const { a, b, c } = scratch;
    for (let i = 0; i < conf.length; i++) a[i] = invert ? 1 - conf[i] : conf[i];
    boxBlur(a, b, c, w, h, 2);
    boxBlur(b, a, c, w, h, 2);
    for (let i = 0; i < conf.length; i++) {
        const target = smoothstep(0.4, 0.7, a[i]);
        const d = Math.abs(target - prev[i]);
        const k = Math.min(0.95, 0.3 + d * 1.2);
        const v = prev[i] + (target - prev[i]) * k;
        prev[i] = v;
        rgba[i * 4 + 3] = Math.round(v * 255);
    }
}

export class BackgroundProcessor {
    readonly stream: MediaStream;
    private canvas = document.createElement("canvas");
    private ctx = this.canvas.getContext("2d")!;
    private person = document.createElement("canvas");
    private personCtx = this.person.getContext("2d")!;
    private maskCanvas = document.createElement("canvas");
    private maskCtx = this.maskCanvas.getContext("2d")!;
    private small = document.createElement("canvas");
    private smallCtx = this.small.getContext("2d")!;
    private maskImage: ImageData | null = null;
    private prevAlpha = new Float32Array(0);
    private scratch: MaskScratch = makeScratch(0);
    private video = document.createElement("video");
    private segmenter: ImageSegmenter | null = null;
    private loading: Promise<void> | null = null;
    private choice: BackgroundChoice = { kind: "none" };
    private invert: boolean | null = null;
    private votes: boolean[] = [];
    private lastTs = 0;
    private timer: number | null = null;
    private stopped = false;
    private onStatus: (s: EffectStatus) => void;

    private constructor(camera: MediaStream, onStatus: (s: EffectStatus) => void) {
        this.onStatus = onStatus;
        const v = this.video;
        v.muted = true;
        v.playsInline = true;
        v.srcObject = new MediaStream(camera.getVideoTracks());
        v.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0";
        document.body.appendChild(v);

        this.stream = this.canvas.captureStream(30);
        camera.getAudioTracks().forEach((t) => this.stream.addTrack(t));
    }

    static async create(camera: MediaStream, onStatus: (s: EffectStatus) => void) {
        const p = new BackgroundProcessor(camera, onStatus);
        await p.video.play().catch(() => {});
        if (!p.video.videoWidth) {
            await new Promise<void>((resolve) => p.video.addEventListener("loadedmetadata", () => resolve(), { once: true }));
        }
        const scale = Math.min(1, 1280 / p.video.videoWidth);
        p.canvas.width = p.person.width = Math.round(p.video.videoWidth * scale);
        p.canvas.height = p.person.height = Math.round(p.video.videoHeight * scale);
        p.small.width = Math.max(16, Math.round(p.canvas.width / 12));
        p.small.height = Math.max(9, Math.round(p.canvas.height / 12));
        p.ctx.drawImage(p.video, 0, 0, p.canvas.width, p.canvas.height);
        p.tick();
        return p;
    }

    setChoice(choice: BackgroundChoice) {
        this.choice = choice;
        if (choice.kind !== "none" && !this.segmenter && !this.loading) {
            this.onStatus("loading");
            this.loading = createSegmenter().then(
                (s) => {
                    if (this.stopped) return s.close();
                    this.segmenter = s;
                    this.onStatus("ready");
                },
                () => {
                    this.loading = null;
                    this.onStatus("error");
                }
            );
        } else if (this.segmenter) {
            this.onStatus("ready");
        }
    }

    destroy() {
        this.stopped = true;
        if (this.timer) window.clearTimeout(this.timer);
        this.stream.getVideoTracks().forEach((t) => t.stop());
        this.segmenter?.close();
        this.video.srcObject = null;
        this.video.remove();
    }

    private tick = () => {
        if (this.stopped) return;
        this.renderFrame();
        if (document.hidden || !("requestVideoFrameCallback" in this.video)) {
            this.timer = window.setTimeout(this.tick, 33);
        } else {
            this.video.requestVideoFrameCallback(this.tick);
        }
    };

    private renderFrame() {
        const { video, canvas, ctx } = this;
        if (video.readyState < 2) return;
        const w = canvas.width, h = canvas.height;

        if (this.choice.kind === "none" || !this.segmenter) {
            ctx.drawImage(video, 0, 0, w, h);
            return;
        }

        let ts = performance.now();
        if (ts <= this.lastTs) ts = this.lastTs + 1;
        this.lastTs = ts;

        try {
            this.segmenter.segmentForVideo(video, ts, (result) => {
                const masks = result.confidenceMasks;
                if (!masks?.length) return;
                const mask = masks.length > 1 ? masks[1] : masks[0];
                const data = mask.getAsFloat32Array();
                this.compose(data, mask.width, mask.height, masks.length === 1);
            });
        } catch {
            ctx.drawImage(video, 0, 0, w, h);
        }
    }

    private compose(data: Float32Array, mw: number, mh: number, ambiguous: boolean) {
        if (!this.maskImage || this.maskImage.width !== mw || this.maskImage.height !== mh) {
            this.maskCanvas.width = mw;
            this.maskCanvas.height = mh;
            this.maskImage = new ImageData(mw, mh);
            this.prevAlpha = new Float32Array(mw * mh);
            this.scratch = makeScratch(mw * mh);
        }
        if (ambiguous && this.invert === null) {
            this.votes.push(looksInverted(data, mw, mh));
            if (this.votes.length >= 6) this.invert = this.votes.filter(Boolean).length > 3;
        }
        writeAlpha(data, mw, mh, ambiguous && this.invert === true, this.prevAlpha, this.maskImage.data, this.scratch);
        this.maskCtx.putImageData(this.maskImage, 0, 0);

        const { canvas, ctx, person, personCtx, video } = this;
        const w = canvas.width, h = canvas.height;

        this.drawBackground(w, h);
        personCtx.globalCompositeOperation = "source-over";
        personCtx.clearRect(0, 0, w, h);
        personCtx.drawImage(video, 0, 0, w, h);
        personCtx.globalCompositeOperation = "destination-in";
        personCtx.imageSmoothingEnabled = true;
        personCtx.imageSmoothingQuality = "high";
        personCtx.drawImage(this.maskCanvas, 0, 0, w, h);
        ctx.drawImage(person, 0, 0);
    }

    private drawBackground(w: number, h: number) {
        const { ctx, video, choice } = this;
        if (choice.kind === "blur") {
            this.smallCtx.drawImage(video, 0, 0, this.small.width, this.small.height);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(this.small, 0, 0, w, h);
        } else if (choice.kind === "preset") {
            const preset = PRESETS.find((p) => p.id === choice.id) ?? PRESETS[0];
            const g = ctx.createLinearGradient(0, 0, w, h);
            preset.stops.forEach(([at, c]) => g.addColorStop(at, c));
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
        } else if (choice.kind === "image") {
            const { bitmap } = choice;
            const s = Math.max(w / bitmap.width, h / bitmap.height);
            const dw = bitmap.width * s, dh = bitmap.height * s;
            ctx.drawImage(bitmap, (w - dw) / 2, (h - dh) / 2, dw, dh);
        }
    }
}