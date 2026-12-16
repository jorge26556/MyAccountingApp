import { receiptTotal } from '../lib/plan';
export async function readTotal(file: File) {
  const { createWorker } = await import('tesseract.js');
  const base = location.origin + '/assets/ocr/';
  const worker = await createWorker('spa', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base + 'tesseract-core-lstm.wasm.js',
    langPath: base + 'es',
    workerBlobURL: false,
  });
  try {
    return receiptTotal((await worker.recognize(file)).data.text);
  } finally {
    await worker.terminate();
  }
}
