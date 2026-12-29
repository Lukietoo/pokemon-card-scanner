import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { extractName, extractCollectorNumber, parseOcrText } from './parseOcr';
import { isStrongPokemonName, type CardOcrExtraction } from './cardGate';
import { cropCanvas, detailCrop, type PreprocessedCard } from './preprocess';

let workerPromise: Promise<Worker> | null = null;
let workerChain: Promise<unknown> = Promise.resolve();

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    const assets = new URL(import.meta.env.BASE_URL + 'ocr/', document.baseURI);
    workerPromise = createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: new URL('worker.min.js', assets).href,
      workerBlobURL: false,
      corePath: assets.href,
      langPath: assets.href,
    }).catch((error) => {
      workerPromise = null;
      throw error;
    });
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

export async function recognizeCard(preprocessed: PreprocessedCard, originalCrop?: HTMLCanvasElement): Promise<CardOcrExtraction> {
  return enqueueWorker(() => recognizeCardUnlocked(preprocessed, false, originalCrop));
}

export async function recognizeCardLive(preprocessed: PreprocessedCard): Promise<CardOcrExtraction> {
  return enqueueWorker(() => recognizeCardUnlocked(preprocessed, true));
}

async function recognizeCardUnlocked(preprocessed: PreprocessedCard, live: boolean, originalCrop?: HTMLCanvasElement): Promise<CardOcrExtraction> {
  const worker = await getWorker();

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789éÉ.' -",
  });
  let title = await worker.recognize(preprocessed.titleCanvas);
  if (!isStrongPokemonName(extractName(title.data.text)) && title.data.confidence < 70) {
    for (const area of ['classicTitle', 'modernTitle'] as const) {
      const retry = await worker.recognize(detailCrop(preprocessed.originalCanvas, area));
      const name = extractName(retry.data.text);
      if (isStrongPokemonName(name)) {
        title = retry;
        break;
      }
      if (name && retry.data.confidence >= 70) title = retry;
    }
  }

  // Binarization can erase letter shapes against the artwork. For uncertain
  // stills only, read the original header before accepting a low-confidence name.
  if (!live && originalCrop && title.data.confidence < 40) {
    const header = cropCanvas(originalCrop, {
      x: 0, y: originalCrop.height * 0.03,
      width: originalCrop.width * 0.77, height: originalCrop.height * 0.12,
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: '' });
    const second = await worker.recognize(header);
    if (second.data.confidence >= 80 && extractName(second.data.text)) title = second;
  }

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
  if (!extractCollectorNumber(number.data.text)) {
    await worker.setParameters({ tessedit_char_whitelist: '0123456789/' });
    for (const [area, ink] of [['classicNumber', false], ['classicNumber', true], ['modernNumber', true]] as const) {
      const retry = await worker.recognize(detailCrop(preprocessed.originalCanvas, area, ink));
      if (extractCollectorNumber(retry.data.text)) {
        number = retry;
        break;
      }
    }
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
