'use strict';
importScripts('ocr/ort.wasm.min.js', 'receipt-ocr.js', 'scan-core.js');

async function pixels(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error('preview-unavailable');
  const bitmap = await createImageBitmap(await response.blob());
  const {width, height} = bitmap;
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return { width, height, data: ctx.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
  }
}

self.onmessage = async ({data: job}) => {
  try {
    const result = await ScanCore.processImage(await pixels(job.url), job);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  }
};
