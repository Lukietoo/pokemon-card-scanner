import { loadImage } from '../vision';
import type { DemoCardSlot, NormBox } from './arTypes';

const DEMO_CARDS: Array<Omit<DemoCardSlot, 'box'>> = [
  {
    cardId: 'base1-4',
    name: 'Charizard',
    setName: 'Base Set',
    collectorNumber: '4/102',
    src: '/samples/charizard-base.png',
    fallbackPrice: 954.65,
  },
  {
    cardId: 'base1-2',
    name: 'Blastoise',
    setName: 'Base Set',
    collectorNumber: '2/102',
    src: '/samples/blastoise-base.png',
    fallbackPrice: 226.58,
  },
  {
    cardId: 'sv3pt5-199',
    name: 'Charizard ex',
    setName: '151',
    collectorNumber: '199/165',
    src: '/samples/charizard-ex-151.png',
    fallbackPrice: 323.37,
  },
  {
    cardId: 'base1-58',
    name: 'Pikachu',
    setName: 'Base Set',
    collectorNumber: '58/102',
    src: '/samples/pikachu-base.png',
    fallbackPrice: 5.77,
  },
];

export interface DemoPortfolio {
  dataUrl: string;
  width: number;
  height: number;
  cards: DemoCardSlot[];
}

export async function composeDemoPortfolio(): Promise<DemoPortfolio> {
  const images = await Promise.all(DEMO_CARDS.map((card) => loadImage(card.src)));
  const width = 1400;
  const height = 1800;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#141820');
  gradient.addColorStop(1, '#0b0d12');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(232, 184, 74, 0.08)';
  roundRect(ctx, 48, 48, width - 96, height - 96, 36);
  ctx.fill();

  const cardHeight = 0.38;
  const cardWidth = (cardHeight * height * (63 / 88)) / width;
  const slots: NormBox[] = [
    { x: 0.1, y: 0.08, width: cardWidth, height: cardHeight },
    { x: 0.9 - cardWidth, y: 0.08, width: cardWidth, height: cardHeight },
    { x: 0.1, y: 0.54, width: cardWidth, height: cardHeight },
    { x: 0.9 - cardWidth, y: 0.54, width: cardWidth, height: cardHeight },
  ];

  const cards = DEMO_CARDS.map((card, index) => {
    const box = slots[index];
    const x = box.x * width;
    const y = box.y * height;
    const w = box.width * width;
    const h = box.height * height;

    ctx.fillStyle = 'rgba(8, 10, 14, 0.72)';
    roundRect(ctx, x - 10, y - 10, w + 20, h + 20, 18);
    ctx.fill();

    ctx.save();
    roundRect(ctx, x, y, w, h, 12);
    ctx.clip();
    ctx.drawImage(images[index], x, y, w, h);
    ctx.restore();

    return { ...card, box };
  });

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.9),
    width,
    height,
    cards,
  };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
