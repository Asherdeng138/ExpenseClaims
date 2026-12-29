'use strict';
// The worker and the compatibility path share one set of crop and OCR rules.
const ScanCore = (() => {
  let enginePromise;
  async function initialise() {
    if (typeof ort === 'undefined' || typeof WebAssembly === 'undefined') throw Error('ocr-unavailable');
    Object.assign(ort.env.wasm, { wasmPaths: '/assets/ocr/', numThreads: 1, proxy: false });
    async function asset(name) {
      const response = await fetch('/assets/ocr/' + name);
      if (!response.ok) throw Error('missing ' + name);
      return name.endsWith('.txt') ? response.text() : new Uint8Array(await response.arrayBuffer());
    }
    const [det, rec, dict, carefulRec, carefulDict] = await Promise.all(['det.onnx', 'rec-tiny.onnx', 'dict-tiny.txt', 'rec.onnx', 'dict.txt'].map(asset));
    // Light on the phone's CPU: the tiny model reads every line, the small one only what it was unsure about.
    return ReceiptOCR.createEngine({ ort, det, rec, dict, careful: { rec: carefulRec, dict: carefulDict }, tuning: { detSide: 960 } });
  }
  function engine() {
    if (!enginePromise) enginePromise = initialise().catch(error => {
      enginePromise = null;
      throw error;
    });
    return enginePromise;
  }
  async function processImage(img, { edges, quad, rotate = 0, auto }) {
    const eng = await engine();
    if (edges) {
      const area = ReceiptOCR.receiptQuad(await eng.detect(img), img.width, img.height);
      return area ? area.quad.map(([x,y]) => [x / img.width, y / img.height]) : null;
    }
    const corners = quad && quad.map(([x,y]) => [x * img.width, y * img.height]);
    const scan = await ReceiptOCR.scanReceipt(eng, img, { crop: true, quad: corners, rotate: (rotate % 360 + 360) % 360 });
    let crop = null;
    if (scan.crop && !scan.crop.skipped) {
      const normalised = scan.crop.quad.map(([x,y]) => [+(x/img.width).toFixed(5), +(y/img.height).toFixed(5)]);
      crop = { quad: normalised, rotate, auto };
    } else if (rotate) {
      crop = { quad: [[0,0],[1,0],[1,1],[0,1]], rotate, auto };
    }
    // Never send tensors or detection boxes back to the form.
    return { text: scan.text, quality: scan.quality, crop };
  }
  return { engine, processImage };
})();
