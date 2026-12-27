export type ArSource = 'idle' | 'camera' | 'photo' | 'video' | 'demo';

export interface NormBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type DetectionStatus = 'scanning' | 'matched' | 'unmatched';

export interface ArDetection {
  id: string;
  box: NormBox;
  status: DetectionStatus;
  name?: string;
  setName?: string;
  eraYear?: string;
  collectorNumber?: string;
  price?: number | null;
  cardId?: string;
}

export interface DemoCardSlot {
  cardId: string;
  name: string;
  setName: string;
  collectorNumber: string;
  src: string;
  fallbackPrice: number;
  box: NormBox;
}
