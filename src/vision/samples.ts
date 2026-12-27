export interface SampleCardImage {
  id: string;
  label: string;
  hint: string;
  src: string;
}

export const SAMPLE_CARDS: SampleCardImage[] = [
  {
    id: 'charizard-base',
    label: 'Charizard · Base Set',
    hint: '4/102',
    src: '/samples/charizard-base.png',
  },
  {
    id: 'pikachu-base',
    label: 'Pikachu · Base Set',
    hint: '58/102',
    src: '/samples/pikachu-base.png',
  },
  {
    id: 'charizard-ex-151',
    label: 'Charizard ex · 151',
    hint: '199/165',
    src: '/samples/charizard-ex-151.png',
  },
  {
    id: 'blastoise-base',
    label: 'Blastoise · Base Set',
    hint: '2/102',
    src: '/samples/blastoise-base.png',
  },
];
