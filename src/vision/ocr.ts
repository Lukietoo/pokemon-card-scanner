import { createWorker, PSM, type Worker } from 'tesseract.js';
import { parseOcrText } from './parseOcr';
import type { CardOcrExtraction } from './cardGate';
import type { PreprocessedCard } from './preprocess';

let workerPromise: Promise<Worker> | null = null;
let workerChain: Promise<unknown> = Promise.resolve();

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await createWorker('eng');
      return worker;
    })();
  }
  return workerPromise;
}

function enqueueWorker<T>(task: () => Promise<T>): Promise<T> {
  const run = workerChain.then(task, task);
  workerChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function warmupOcr(): Promise<void> {
  await getWorker();
}

export async function recognizeCard(preprocessed: PreprocessedCard): Promise<CardOcrExtraction> {
  return enqueueWorker(() => recognizeCardUnlocked(preprocessed, false));
}

export async function recognizeCardLive(preprocessed: PreprocessedCard): Promise<CardOcrExtraction> {
  return enqueueWorker(() => recognizeCardUnlocked(preprocessed, true));
}

async function recognizeCardUnlocked(preprocessed: PreprocessedCard, live: boolean): Promise<CardOcrExtraction> {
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
    tessedit_char_whitelist: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/- ',
  });
  let number = await worker.recognize(preprocessed.numberCanvas);
  if (!/\d/.test(number.data.text)) {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_WORD,
      tessedit_char_whitelist: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/- ',
    });
    number = await worker.recognize(preprocessed.numberCanvas);
  }

  let fullText = '';
  let fullConfidence = number.data.confidence;
  if (!live) {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      tessedit_char_whitelist: '',
    });
    const full = await worker.recognize(preprocessed.cardCanvas);
    fullText = full.data.text;
    fullConfidence = full.data.confidence;
  }

  const confidence = average([title.data.confidence, hp.data.confidence, number.data.confidence, fullConfidence]);

  return parseOcrText({
    titleText: title.data.text,
    hpText: hp.data.text,
    numberText: number.data.text,
    fullText,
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
