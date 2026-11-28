const assert = require('assert');
const { parseReceipt } = require('../js/parser.js');

const cases = [
  {
    name: '一般的なスーパーのレシート',
    text: `ハ ッ ピ ー ス ー パ ー 中 央 店
東京都千代田区丸の内1-2-3
TEL 03-1234-5678
2026年11月28日(土) 18:32
レジ0003 担当 山田
牛 乳            ¥228 軽
食 パ ン          ¥158 軽
た ま ご 10 個     ¥268 軽
小 計            ¥654
(8%対象   ¥654)
内 消 費 税       ¥48
合 計   3点      ¥654
お 預 り          ¥1,000
お 釣 り           ¥346`,
    expect: { store: 'ハッピースーパー中央店', date: '2026-11-28', amount: 654, category: '食費', items: 3 },
  },
  {
    name: '全角数字・令和・円表記',
    text: `喫茶 こもれび
令和8年11月3日 12:05
ブレンドコーヒー  ５００円
ナポリタン        ９８０円
合計            １，４８０円
現金            ２，０００円
釣銭              ５２０円`,
    expect: { store: '喫茶こもれび', date: '2026-11-03', amount: 1480, category: '外食', items: 2 },
  },
  {
    name: '合計の金額が次の行にある / 2桁年',
    text: `ドラッグ ひまわり
26/10/05 09:10
シャンプー 698
ティッシュ 5箱 328
お買上計
¥1,026
クレジット ¥1,026`,
    expect: { store: 'ドラッグひまわり', date: '2026-10-05', amount: 1026, category: '日用品', items: 2 },
  },
  {
    name: '合計キーワード無し → ¥付き最大値',
    text: `MOON BOOKS
2026.09.10
文庫本 ¥880
雑誌 ¥690
¥1,570`,
    expect: { store: 'MOON BOOKS', date: '2026-09-10', amount: 1570, category: '趣味・娯楽' },
  },
];

let failed = 0;
for (const c of cases) {
  const r = parseReceipt(c.text);
  try {
    assert.strictEqual(r.store, c.expect.store, 'store');
    assert.strictEqual(r.date, c.expect.date, 'date');
    assert.strictEqual(r.amount, c.expect.amount, 'amount');
    if (c.expect.category) assert.strictEqual(r.category, c.expect.category, 'category');
    if (c.expect.items != null) assert.strictEqual(r.items.length, c.expect.items, 'items ' + JSON.stringify(r.items));
    console.log('ok   ' + c.name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + c.name + ': ' + e.message + '\n  got ' + JSON.stringify({ ...r, lines: undefined }));
  }
}
process.exit(failed ? 1 : 0);
