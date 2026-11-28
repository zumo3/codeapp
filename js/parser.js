/*
 * レシートOCRテキストの解析
 * OCR結果の文字列から 店名・日付・合計金額・明細 を推定する。
 * ブラウザでは window.ReceiptParser、Node では module.exports として使える。
 */
(function (root) {
  'use strict';

  const CJK = '\\u3040-\\u30ff\\u3400-\\u9fff\\uff66-\\uff9f';
  const CJK_SPACE_RE = new RegExp('([' + CJK + '])\\s+(?=[' + CJK + '])', 'g');

  /** 全角英数を半角にし、OCRが入れがちな余分な空白を詰める */
  function normalizeLine(line) {
    let s = line
      .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[，､]/g, ',')
      .replace(/[．]/g, '.')
      .replace(/[￥]/g, '¥')
      .replace(/[：]/g, ':')
      .replace(/[／]/g, '/')
      .replace(/[－−‐]/g, '-')
      .replace(/[（]/g, '(')
      .replace(/[）]/g, ')')
      .replace(/　/g, ' ');
    // 「合 計」→「合計」のような日本語文字間の空白を除去
    s = s.replace(CJK_SPACE_RE, '$1');
    // 「1, 234」「1 ,234」→「1,234」
    s = s.replace(/(\d)\s*,\s*(\d{3})(?!\d)/g, '$1,$2');
    // 「¥ 1,234」→「¥1,234」
    s = s.replace(/([¥\\])\s+(\d)/g, '$1$2');
    return s.replace(/\s+/g, ' ').trim();
  }

  /** 行に含まれる金額候補を返す */
  function amountsIn(line) {
    const out = [];
    const re = /([¥\\])?(\d{1,3}(?:[,.]\d{3})+|\d+)(\s*円)?/g;
    let m;
    while ((m = re.exec(line))) {
      const before = line[m.index - 1] || '';
      const after = line[m.index + m[0].length] || '';
      // 時刻・電話番号・日付・パーセントの一部は除外
      if (/[:\/\-]/.test(before) || /^[:\/\-%]/.test(after)) continue;
      if (/[年月]/.test(after)) continue;
      const value = parseInt(m[2].replace(/[,.]/g, ''), 10);
      if (!isFinite(value)) continue;
      out.push({ value, marked: Boolean(m[1] || m[3]), index: m.index });
    }
    return out;
  }

  function lastAmount(line, maxValue) {
    const list = amountsIn(line).filter((a) => a.value > 0 && a.value <= maxValue);
    if (!list.length) return null;
    const marked = list.filter((a) => a.marked);
    return (marked.length ? marked[marked.length - 1] : list[list.length - 1]).value;
  }

  const MAX_TOTAL = 3000000;
  const TOTAL_RE = /(総合計|合計|お?買上げ?計|お?買上げ?金額|お会計|ご請求額|ご利用額|領収金額|お支払金?額|支払金?額|税込計)/;
  const SUBTOTAL_RE = /小計/;
  const EXCLUDE_TOTAL_RE = /(対象|内税|外税|消費税|税額|税率|預|釣|点数|値引|割引|ポイント|pt)/i;
  const NON_ITEM_RE = /(合計|小計|計\b|税|預|釣|対象|点数|値引|割引|ポイント|領収|レシート|TEL|電話|登録番号|クレジット|現金|お支払|支払|担当|レジ|No\.|[0-9]{2}:[0-9]{2})/i;

  function findTotal(lines) {
    // 1) 合計系キーワードの行（同じ行に金額が無ければ次の行）
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!TOTAL_RE.test(l) || SUBTOTAL_RE.test(l) || EXCLUDE_TOTAL_RE.test(l)) continue;
      const v = lastAmount(l.replace(/\d+点/g, ''), MAX_TOTAL);
      if (v) return { value: v, line: i };
      const next = lines[i + 1];
      if (next && !EXCLUDE_TOTAL_RE.test(next)) {
        const nv = lastAmount(next, MAX_TOTAL);
        if (nv) return { value: nv, line: i };
      }
    }
    // 2) 小計
    for (let i = 0; i < lines.length; i++) {
      if (!SUBTOTAL_RE.test(lines[i])) continue;
      const v = lastAmount(lines[i].replace(/\d+点/g, ''), MAX_TOTAL);
      if (v) return { value: v, line: i };
    }
    // 3) ¥/円付きの金額の最大値（預り・釣りの行は除く）
    let best = null;
    lines.forEach((l, i) => {
      if (/(預|釣|TEL|電話)/i.test(l)) return;
      amountsIn(l)
        .filter((a) => a.marked && a.value <= MAX_TOTAL)
        .forEach((a) => {
          if (!best || a.value > best.value) best = { value: a.value, line: i };
        });
    });
    return best;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function validDate(y, m, d) {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1) return null;
    return y + '-' + pad(m) + '-' + pad(d);
  }

  function findDate(lines) {
    const text = lines.join('\n');
    // 令和
    let m = text.match(/(?:令和|R)\s*(\d{1,2}|元)\s*[年.\/]\s*(\d{1,2})\s*[月.\/]\s*(\d{1,2})/);
    if (m) {
      const n = m[1] === '元' ? 1 : parseInt(m[1], 10);
      const d = validDate(2018 + n, parseInt(m[2], 10), parseInt(m[3], 10));
      if (d) return d;
    }
    // 西暦（4桁）
    m = text.match(/(20\d{2})\s*[年.\/-]\s*(\d{1,2})\s*[月.\/-]\s*(\d{1,2})/);
    if (m) {
      const d = validDate(+m[1], +m[2], +m[3]);
      if (d) return d;
    }
    // 西暦（2桁）: 26/11/28
    m = text.match(/(?:^|[^\d])(\d{2})[.\/-](\d{1,2})[.\/-](\d{1,2})(?!\d)/);
    if (m) {
      const d = validDate(2000 + +m[1], +m[2], +m[3]);
      if (d) return d;
    }
    return null;
  }

  const STORE_SKIP_RE = /(TEL|電話|領収|レシート|〒|登録番号|^T\d|ようこそ|ありがとう|いらっしゃいませ|毎度|\d{2,4}-\d{2,4}-\d{3,4}|[都道府県].*[市区町村]|\d+丁目|\d+-\d+)/i;

  function findStore(lines) {
    for (const l of lines.slice(0, 8)) {
      if (STORE_SKIP_RE.test(l)) continue;
      const cleaned = l.replace(/[*＊■□◆◇●○★☆【】\[\]<>《》「」=_~|]/g, '').trim();
      const letters = (cleaned.match(new RegExp('[' + CJK + 'A-Za-z]', 'g')) || []).length;
      const digits = (cleaned.match(/\d/g) || []).length;
      if (letters >= 2 && digits <= letters / 2) return cleaned.slice(0, 40);
    }
    return '';
  }

  function findItems(lines, totalLine) {
    const end = totalLine == null ? lines.length : totalLine;
    const items = [];
    for (let i = 0; i < end; i++) {
      const l = lines[i];
      if (NON_ITEM_RE.test(l)) continue;
      const m = l.match(/^(.*?[A-Za-z぀-ヿ㐀-鿿ｦ-ﾟ].*?)\s*[¥\\]?(\d{1,3}(?:,\d{3})+|\d{2,6})\s*(?:円)?\s*[※*軽外内税]*$/);
      if (!m) continue;
      const name = m[1].replace(/[*＊※]+$/, '').replace(/^\d+\s+/, '').trim();
      const price = parseInt(m[2].replace(/,/g, ''), 10);
      if (!name || name.length > 40 || price <= 0 || price > 1000000) continue;
      items.push({ name, price });
    }
    return items;
  }

  const CATEGORY_RULES = [
    ['外食', /(レストラン|食堂|カフェ|珈琲|コーヒー|喫茶|ラーメン|そば|うどん|寿司|すし|焼肉|居酒屋|ダイナー|バーガー|ピザ|弁当|定食|ランチ|ディナー|COFFEE|CAFE|DINING)/i],
    ['日用品', /(ドラッグ|薬局|ホームセンター|100円|ティッシュ|洗剤|シャンプー|トイレット|日用品)/],
    ['医療', /(病院|クリニック|医院|歯科|調剤|処方)/],
    ['交通', /(駅|鉄道|バス|タクシー|ガソリン|石油|ENEOS|パーキング|駐車|高速|SS\b)/i],
    ['衣服', /(衣料|ファッション|シューズ|靴|洋服|ユニフォーム|CLOTH)/i],
    ['趣味・娯楽', /(書店|書房|ブックス|BOOK|映画|シネマ|ゲーム|おもちゃ|スポーツ)/i],
    ['食費', /(スーパー|マーケット|マート|ストア|食品|青果|精肉|鮮魚|ベーカリー|パン|コンビニ|牛乳|たまご|卵|野菜|豆腐|納豆|米|肉|魚|MART|MARKET|FOOD)/i],
  ];

  function guessCategory(store, items) {
    const text = [store].concat((items || []).map((i) => i.name)).join(' ');
    for (const [cat, re] of CATEGORY_RULES) if (re.test(store)) return cat;
    for (const [cat, re] of CATEGORY_RULES) if (re.test(text)) return cat;
    return '';
  }

  function parseReceipt(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map(normalizeLine)
      .filter((l) => l.length > 0);
    const total = findTotal(lines);
    const store = findStore(lines);
    const items = findItems(lines, total ? total.line : null);
    return {
      store,
      date: findDate(lines),
      amount: total ? total.value : null,
      items,
      category: guessCategory(store, items),
      lines,
    };
  }

  const api = { parseReceipt, normalizeLine, amountsIn, guessCategory };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ReceiptParser = api;
})(typeof self !== 'undefined' ? self : this);
