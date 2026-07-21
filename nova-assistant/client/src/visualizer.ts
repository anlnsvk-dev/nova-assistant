export type OrbState = "idle" | "listening" | "thinking" | "speaking";

const COLORS = {
  idle: "76, 224, 210",
  listening: "76, 224, 210",
  thinking: "255, 122, 69",
  speaking: "255, 122, 69",
};

/**
 * Draws a reactive HUD orb onto a canvas. In "listening" mode the rings scale with
 * live mic amplitude (fed in via setAmplitude). Other states use idle synthetic motion.
 */
export class OrbVisualizer {
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private state: OrbState = "idle";
  private amplitude = 0; // 0..1, driven by mic analyser while listening
  private t = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    this.ctx = ctx;
  }

  setState(state: OrbState) {
    this.state = state;
  }

  setAmplitude(value: number) {
    this.amplitude = Math.max(0, Math.min(1, value));
  }

  start() {
    const loop = () => {
      this.t += 1;
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  private draw() {
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const base = Math.min(w, h) * 0.5;
    const color = COLORS[this.state];

    ctx.clearRect(0, 0, w, h);

    // Synthetic "breathing" motion, faster in active states
    const speed = this.state === "idle" ? 0.02 : this.state === "thinking" ? 0.05 : 0.035;
    const breathe = (Math.sin(this.t * speed) + 1) / 2; // 0..1

    // Amplitude drives extra energy only while listening; other states use synthetic breathing
    const energy = this.state === "listening" ? Math.max(breathe * 0.3, this.amplitude) : breathe;

    // --- Outer rings ---
    const ringCount = 3;
    for (let i = 0; i < ringCount; i++) {
      const spread = 0.12 + i * 0.09;
      const wobble = this.state === "thinking" ? Math.sin(this.t * 0.08 + i * 2) * 0.03 : 0;
      const radius = base * (0.42 + spread * energy + wobble);
      const alpha = 0.28 - i * 0.07 + energy * 0.15;

      ctx.beginPath();
      if (this.state === "thinking") {
        // rotating dashed ring
        ctx.setLineDash([10, 14]);
        ctx.lineDashOffset = -this.t * (1.4 + i * 0.4);
      } else {
        ctx.setLineDash([]);
      }
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${color}, ${Math.max(alpha, 0.05)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // --- Speaking bars (simple rhythmic pulse ring) ---
    if (this.state === "speaking") {
      const bars = 28;
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2;
        const jitter = (Math.sin(this.t * 0.25 + i * 1.7) + 1) / 2;
        const len = base * (0.08 + jitter * 0.1);
        const r1 = base * 0.5;
        const r2 = r1 + len;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
        ctx.strokeStyle = `rgba(${color}, 0.5)`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // --- Core glow ---
    const coreRadius = base * (0.28 + energy * 0.06);
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreRadius * 1.6);
    gradient.addColorStop(0, `rgba(${color}, ${0.55 + energy * 0.25})`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    ctx.beginPath();
    ctx.arc(cx, cy, coreRadius * 1.6, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, coreRadius * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${color}, 0.9)`;
    ctx.fill();
  }
}
