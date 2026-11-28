/*
 * 画像の前処理と OCR（Tesseract.js を端末内で実行）
 * 初回のみ日本語の認識データ（約数MB〜十数MB）をダウンロードし、以降はブラウザにキャッシュされる。
 */
(function (root) {
  'use strict';
  const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let workerPromise = null;
  let progressCb = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (root.Tesseract) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('OCRライブラリを読み込めませんでした（通信環境を確認してください）'));
      document.head.appendChild(s);
    });
  }

  function getWorker() {
    if (!workerPromise) {
      workerPromise = loadScript(TESSERACT_URL)
        .then(() =>
          root.Tesseract.createWorker('jpn', 1, {
            logger: (m) => progressCb && progressCb(m),
          })
        )
        .then(async (w) => {
          await w.setParameters({
            tessedit_pageseg_mode: '4', // 1段組み（レシート向き）
            preserve_interword_spaces: '1',
          });
          return w;
        })
        .catch((e) => {
          workerPromise = null;
          throw e;
        });
    }
    return workerPromise;
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('画像を読み込めませんでした'));
      };
      img.src = url;
    });
  }

  function drawScaled(img, maxSide) {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  /** グレースケール化＋コントラスト補正（OCR精度向上のため） */
  function preprocess(img) {
    const c = drawScaled(img, 2000);
    const ctx = c.getContext('2d');
    const data = ctx.getImageData(0, 0, c.width, c.height);
    const px = data.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) {
      const g = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
      px[i] = g;
      hist[g | 0]++;
    }
    const total = px.length / 4;
    let lo = 0, hi = 255, acc = 0;
    for (; lo < 255 && (acc += hist[lo]) < total * 0.02; lo++);
    acc = 0;
    for (; hi > 0 && (acc += hist[hi]) < total * 0.02; hi--);
    const range = Math.max(1, hi - lo);
    for (let i = 0; i < px.length; i += 4) {
      const v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / range));
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(data, 0, 0);
    return c;
  }

  function toBlob(canvas, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  }

  root.OCR = {
    /** 保存用に縮小した画像（Blob）を作る */
    async thumbnail(file) {
      const { img, url } = await loadImage(file);
      try {
        return await toBlob(drawScaled(img, 1200), 0.7);
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    /** 画像から文字を読み取る */
    async recognize(file, onProgress) {
      progressCb = onProgress;
      const { img, url } = await loadImage(file);
      try {
        const canvas = preprocess(img);
        const worker = await getWorker();
        const { data } = await worker.recognize(canvas);
        return data.text || '';
      } finally {
        URL.revokeObjectURL(url);
        progressCb = null;
      }
    },
    /** 次回の撮影に備えて先に準備しておく */
    warmUp() {
      getWorker().catch(() => {});
    },
  };
})(self);
