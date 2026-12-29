import P from '../parser.cjs';

// Work with a single decoded source even when Tesseract needs several orientations.
// Scale each attempt directly from the original, never from a previous rotation.
async function imagePNG(bitmap, rotation, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const sideways = rotation % 180 !== 0;
  const canvas = new OffscreenCanvas(sideways ? h : w, sideways ? w : h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  const png = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await png.arrayBuffer());
}

const ocrText = result => typeof result === 'string' ? result : result.text;

async function recognizePhoto(source, currency, ocr) {
  const bitmap = await createImageBitmap(new Blob([source.bytes], { type: source.mime }));
  try {
    const result = await ocr(await imagePNG(bitmap, 0, 3200));
    // PP-OCR already handles orientation and returns quality warnings.
    if (result.engine === 'ppocr') return { text: result.text, warnings: result.warnings };
    const text = ocrText(result);
    if (P.parse(text, { currency }).amount) return { text, warnings: [] };

    let best = null;
    for (const rotation of [90, 270, 180]) {
      const rotated = ocrText(await ocr(await imagePNG(bitmap, rotation, 2400)));
      const parsed = P.parse(rotated, { currency });
      if (parsed.amount && !parsed.warnings.includes('未找到明确的总额字段，金额为候选值，请核对')) {
        if (!best || parsed.date) best = { text: rotated, date: parsed.date };
        if (parsed.date) break;
      }
    }
    return best
      ? { text: best.text, warnings: ['已旋转临时图片进行识别，原始文件保留；请核对金额和日期。'] }
      : { text, warnings: [] };
  } finally {
    bitmap.close();
  }
}

// Chinese e-invoices store every label first and the values after them. Put the words back into
// printed rows, so that a label and its value share a line.
function printedRows(items) {
  const words = items.filter(item => item.str.trim()).map(item => ({
    text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, height: item.height || Math.hypot(item.transform[2], item.transform[3])
  })).sort((a, b) => b.y - a.y);
  const rows = [];
  for (const word of words) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].y - word.y) <= Math.max(2, Math.min(row[0].height, word.height) * 0.5)) row.push(word);
    else rows.push([word]);
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x).reduce((line, word, i) => {
    const last = row[i - 1];
    return line + (last && word.x - last.x - last.width > word.height * 0.2 ? ' ' : '') + word.text;
  }, '')).join('\n');
}

export async function recognizeSource(source, currency, ocr, loadPDF, drawPDF) {
  if (source.mime !== 'application/pdf') return recognizePhoto(source, currency, ocr);
  const pdf = await loadPDF(source.bytes);
  try {
    const parts = [];
    for (let n = 1; n <= Math.min(3, pdf.numPages); n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      let text = content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('');
      if (currency === 'CNY' || /价\s*税\s*合\s*计/.test(text)) text = printedRows(content.items);
      if (text.replace(/\s/g, '').length < 35) {
        const canvas = await drawPDF(pdf, n, 2400);
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!png) throw Error('图片处理失败');
        text = ocrText(await ocr(new Uint8Array(await png.arrayBuffer())));
      }
      parts.push(text);
    }
    return { text: parts.join('\n'), warnings: pdf.numPages > 3 ? ['识别读取 PDF 前 3 页；导出时会包含全部页面。'] : [] };
  } finally {
    await pdf.destroy();
  }
}
