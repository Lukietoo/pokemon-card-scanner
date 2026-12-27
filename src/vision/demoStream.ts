import { loadImage } from './preprocess';
import { SAMPLE_CARDS } from './samples';

export type DemoStreamMode = 'single' | 'spread' | 'binder';

export interface DemoCardSpec {
  name: string;
  collectorNumber: string;
  hp: string;
  accent: string;
  imageSrc?: string;
  era?: string;
  stage?: string;
}

export interface DemoCardStreamOptions {
  mode?: DemoStreamMode;
  width?: number;
  height?: number;
  fps?: number;
}

export interface DemoCardStream {
  canvas: HTMLCanvasElement;
  stream: MediaStream | null;
  mode: DemoStreamMode;
  setMode(mode: DemoStreamMode): void;
  start(): void;
  stop(): void;
  attachTo(video: HTMLVideoElement): Promise<void>;
}

const DEMO_CARDS: DemoCardSpec[] = [
  {
    name: 'Charizard',
    collectorNumber: '4/102',
    hp: '120',
    accent: '#e25822',
    imageSrc: SAMPLE_CARDS[0]?.src,
    era: 'WOTC Base',
    stage: 'Stage 2',
  },
  {
    name: 'Dragonite',
    collectorNumber: '4/62',
    hp: '100',
    accent: '#d4a017',
    era: 'WOTC Fossil',
    stage: 'Stage 2',
  },
  {
    name: 'Charizard ex',
    collectorNumber: '100/109',
    hp: '160',
    accent: '#c2410c',
    era: 'EX Ruby & Sapphire',
    stage: 'Stage 2',
  },
  {
    name: 'Rayquaza',
    collectorNumber: '107/107',
    hp: '90',
    accent: '#15803d',
    era: 'EX Deoxys Gold Star',
    stage: 'Basic',
  },
  {
    name: 'Dialga',
    collectorNumber: '121/130',
    hp: '90',
    accent: '#64748b',
    era: 'Diamond & Pearl',
    stage: 'Basic',
  },
  {
    name: 'Ho-Oh',
    collectorNumber: '95/102',
    hp: '90',
    accent: '#ea580c',
    era: 'HGSS',
    stage: 'Basic',
  },
  {
    name: 'Zekrom',
    collectorNumber: '114/114',
    hp: '130',
    accent: '#1e3a8a',
    era: 'Black & White',
    stage: 'Basic',
  },
  {
    name: 'Umbreon VMAX',
    collectorNumber: '215/203',
    hp: '310',
    accent: '#2c3e70',
    era: 'Sword & Shield',
    stage: 'VMAX',
  },
  {
    name: 'Charizard ex',
    collectorNumber: '199/165',
    hp: '330',
    accent: '#d97706',
    imageSrc: SAMPLE_CARDS[2]?.src,
    era: 'Scarlet & Violet 151',
    stage: 'Stage 2',
  },
  {
    name: 'Pikachu',
    collectorNumber: '58/102',
    hp: '40',
    accent: '#f2c230',
    imageSrc: SAMPLE_CARDS[1]?.src,
    era: 'WOTC Base',
    stage: 'Basic',
  },
  {
    name: 'Blastoise',
    collectorNumber: '2/102',
    hp: '100',
    accent: '#3b82c4',
    imageSrc: SAMPLE_CARDS[3]?.src,
    era: 'WOTC Base',
    stage: 'Stage 2',
  },
  {
    name: 'Gengar',
    collectorNumber: 'SVP 085',
    hp: '130',
    accent: '#6d4aff',
    era: 'Scarlet & Violet Promo',
    stage: 'Stage 2',
  },
];

export function createDemoCardStream(options: DemoCardStreamOptions = {}): DemoCardStream {
  return new DemoCardStreamEngine(options);
}

class DemoCardStreamEngine implements DemoCardStream {
  readonly canvas: HTMLCanvasElement;
  stream: MediaStream | null = null;
  mode: DemoStreamMode;
  private raf = 0;
  private running = false;
  private startedAt = 0;
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly fps: number;

  constructor(options: DemoCardStreamOptions) {
    this.mode = options.mode ?? 'binder';
    this.fps = options.fps ?? 30;
    this.canvas = document.createElement('canvas');
    this.canvas.width = options.width ?? 1280;
    this.canvas.height = options.height ?? 720;
    void this.preload();
  }

  setMode(mode: DemoStreamMode): void {
    this.mode = mode;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAt = performance.now();
    if (!this.stream && typeof this.canvas.captureStream === 'function') {
      this.stream = this.canvas.captureStream(this.fps);
    }
    const loop = (now: number) => {
      if (!this.running) return;
      this.draw(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  async attachTo(video: HTMLVideoElement): Promise<void> {
    this.start();
    if (this.stream) {
      video.srcObject = this.stream;
    }
    video.playsInline = true;
    video.muted = true;
    await video.play();
  }

  private async preload(): Promise<void> {
    await Promise.all(
      DEMO_CARDS.map(async (card) => {
        if (!card.imageSrc) return;
        try {
          const image = await loadImage(card.imageSrc);
          this.images.set(card.imageSrc, image);
        } catch {
          // Demo still works with drawn card faces if sample art is unavailable.
        }
      }),
    );
  }

  private draw(now: number): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const t = (now - this.startedAt) / 1000;
    drawTable(ctx, this.canvas.width, this.canvas.height, t);

    const cards = cardsForMode(this.mode, t);
    const layout = layoutCards(this.mode, cards.length, this.canvas.width, this.canvas.height);
    const panX = Math.sin(t * 0.35) * 10;
    const panY = Math.cos(t * 0.28) * 8;
    const tilt = Math.sin(t * 0.22) * 0.012;

    ctx.save();
    ctx.translate(this.canvas.width / 2 + panX, this.canvas.height / 2 + panY);
    ctx.rotate(tilt);
    ctx.translate(-this.canvas.width / 2, -this.canvas.height / 2);

    cards.forEach((card, index) => {
      const slot = layout[index];
      const bob = Math.sin(t * 0.8 + index) * 2.2;
      this.drawCard(ctx, card, slot.x, slot.y + bob, slot.width, slot.height);
    });
    ctx.restore();
  }

  private drawCard(
    ctx: CanvasRenderingContext2D,
    card: DemoCardSpec,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, x, y, width, height, 10);
    ctx.fillStyle = '#f4d35e';
    ctx.fill();
    ctx.shadowColor = 'transparent';

    const inset = Math.max(6, width * 0.045);
    const image = card.imageSrc ? this.images.get(card.imageSrc) : undefined;
    ctx.fillStyle = '#f7f1de';
    roundRect(ctx, x + 4, y + 4, width - 8, height - 8, 8);
    ctx.fill();
    if (image) {
      ctx.drawImage(image, x + 8, y + height * 0.16, width - 16, height * 0.66);
    } else {
      ctx.fillStyle = card.accent;
      ctx.fillRect(x + inset, y + height * 0.18, width - inset * 2, height * 0.58);
    }

    ctx.strokeStyle = '#d6b43a';
    ctx.lineWidth = Math.max(2, width * 0.018);
    roundRect(ctx, x + inset * 0.7, y + height * 0.17, width - inset * 1.4, height * 0.62, 6);
    ctx.stroke();

    ctx.fillStyle = '#fffdf6';
    ctx.fillRect(x + 6, y + 6, width - 12, height * 0.13);
    ctx.fillRect(x + 6, y + height * 0.82, width - 12, height * 0.16);
    ctx.fillStyle = '#111';
    ctx.font = `700 ${Math.max(12, Math.round(width * 0.11))}px sans-serif`;
    ctx.fillText(card.name, x + inset, y + height * 0.09);
    ctx.font = `700 ${Math.max(11, Math.round(width * 0.09))}px sans-serif`;
    ctx.fillText(`HP${card.hp}`, x + width - inset - width * 0.28, y + height * 0.09);
    ctx.font = `600 ${Math.max(9, Math.round(width * 0.07))}px sans-serif`;
    ctx.fillText(card.stage ?? 'Basic', x + inset, y + height * 0.145);
    ctx.font = `700 ${Math.max(13, Math.round(width * 0.13))}px sans-serif`;
    ctx.fillText(card.collectorNumber, x + inset, y + height * 0.91);
    ctx.font = `600 ${Math.max(8, Math.round(width * 0.055))}px sans-serif`;
    ctx.fillText('Weakness  Resistance  Retreat', x + inset, y + height * 0.965);
    ctx.restore();
  }
}

function cardsForMode(mode: DemoStreamMode, t = 0): DemoCardSpec[] {
  if (mode === 'single') {
    const index = Math.floor(t / 3.5) % DEMO_CARDS.length;
    return [DEMO_CARDS[index]];
  }
  if (mode === 'spread') return [DEMO_CARDS[0], DEMO_CARDS[3], DEMO_CARDS[6], DEMO_CARDS[8]];
  return DEMO_CARDS.slice(0, 9);
}

function layoutCards(
  mode: DemoStreamMode,
  count: number,
  width: number,
  height: number,
): Array<{ x: number; y: number; width: number; height: number }> {
  const aspect = 63 / 88;
  if (mode === 'single') {
    const cardHeight = height * 0.78;
    const cardWidth = cardHeight * aspect;
    return [{ x: (width - cardWidth) / 2, y: (height - cardHeight) / 2, width: cardWidth, height: cardHeight }];
  }

  const cols = mode === 'spread' ? 2 : 3;
  const rows = Math.ceil(count / cols);
  const gap = mode === 'spread' ? 28 : 18;
  const maxHeight = (height * 0.88 - gap * (rows - 1)) / rows;
  const maxWidth = (width * 0.88 - gap * (cols - 1)) / cols;
  const cardHeight = Math.min(maxHeight, maxWidth / aspect);
  const cardWidth = cardHeight * aspect;
  const gridWidth = cols * cardWidth + (cols - 1) * gap;
  const gridHeight = rows * cardHeight + (rows - 1) * gap;
  const originX = (width - gridWidth) / 2;
  const originY = (height - gridHeight) / 2;

  return Array.from({ length: count }, (_, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
      x: originX + col * (cardWidth + gap),
      y: originY + row * (cardHeight + gap),
      width: cardWidth,
      height: cardHeight,
    };
  });
}

function drawTable(ctx: CanvasRenderingContext2D, width: number, height: number, t: number): void {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#1d3b2a');
  gradient.addColorStop(1, '#12261c');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 18; i += 1) {
    const x = ((i * 97 + t * 12) % (width + 40)) - 20;
    ctx.fillRect(x, 0, 2, height);
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

export { DEMO_CARDS };
