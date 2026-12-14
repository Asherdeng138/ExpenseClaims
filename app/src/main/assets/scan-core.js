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
    const [det, rec, dict] = await Promise.all(['det.onnx', 'rec.onnx', 'dict.txt'].map(asset));
    return ReceiptOCR.createEngine({ ort, det, rec, dict });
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
      const small = ReceiptOCR.scaleImage(img, 1280);
      const area = ReceiptOCR.receiptQuad(await eng.detect(small), small.width, small.height, small);
      return area ? area.quad.map(([x,y]) => [x / small.width, y / small.height]) : null;
    }
    const corners = quad && quad.map(([x,y]) => [x * img.width, y * img.height]);
    const scan = await ReceiptOCR.scanReceipt(eng, img, { crop: true, quad: corners });
    const result = rotate ? await eng.recognize(ReceiptOCR.rotate(scan.image, (rotate % 360 + 360) % 360)) : scan;
    let crop = null;
    if (scan.crop && !scan.crop.skipped) {
      const normalised = scan.crop.quad.map(([x,y]) => [+(x/img.width).toFixed(5), +(y/img.height).toFixed(5)]);
      crop = { quad: normalised, rotate, auto };
    } else if (rotate) {
      crop = { quad: [[0,0],[1,0],[1,1],[0,1]], rotate, auto };
    }
    // Never send the warped image, tensors or detection boxes back to the form.
    return { text: result.text, quality: scan.quality, crop };
  }
  return { engine, processImage };
})();
