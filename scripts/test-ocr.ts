import { createWorker, PSM } from 'tesseract.js';
import path from 'node:path';

const samples = [
  { file: 'public/samples/charizard-base.png', expectName: 'charizard', expectNumber: '4/102' },
  { file: 'public/samples/pikachu-base.png', expectName: 'pikachu', expectNumber: '58/102' },
];

const worker = await createWorker('eng');
await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });

for (const sample of samples) {
  const result = await worker.recognize(path.resolve(sample.file));
  const text = result.data.text.toLowerCase();
  console.log('---', sample.file, 'confidence', result.data.confidence);
  console.log(result.data.text);
  console.log('name hit', text.includes(sample.expectName), 'number-ish', /\d+\s*\/\s*\d+/.test(result.data.text));
}

await worker.terminate();
