import { createWorker, PSM, type Worker } from 'tesseract.js';
import type { OcrExtraction } from '../types';
import { parseOcrText } from './parseOcr';
import type { PreprocessedCard } from './preprocess';

let workerPromise: Promise<Worker> | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await createWorker('eng');
      return worker;
    })();
  }
  return workerPromise;
}

export async function recognizeCard(preprocessed: PreprocessedCard): Promise<OcrExtraction> {
  const worker = await getWorker();

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789éÉ.' -",
  });
  const title = await worker.recognize(preprocessed.titleCanvas);

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: 'HP0123456789 ',
  });
  const hp = await worker.recognize(preprocessed.hpCanvas);

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: '0123456789/',
  });
  const number = await worker.recognize(preprocessed.numberCanvas);

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    tessedit_char_whitelist: '',
  });
  const full = await worker.recognize(preprocessed.cardCanvas);

  const confidence = average([title.data.confidence, hp.data.confidence, number.data.confidence, full.data.confidence]);

  return parseOcrText({
    titleText: title.data.text,
    hpText: hp.data.text,
    numberText: number.data.text,
    fullText: full.data.text,
    confidence,
    nameConfidence: title.data.confidence,
    numberConfidence: number.data.confidence,
  });
}

export async function terminateOcr(): Promise<void> {
  if (!workerPromise) return;
  const worker = await workerPromise;
  await worker.terminate();
  workerPromise = null;
}

function average(values: number[]): number {
  const usable = values.filter((value) => Number.isFinite(value));
  if (!usable.length) return 0;
  return usable.reduce((sum, value) => sum + value, 0) / usable.length;
}
