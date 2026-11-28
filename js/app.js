(function () {
  'use strict';

  const DEFAULT_CATEGORIES = ['食費', '外食', '日用品', '交通', '衣服', '趣味・娯楽', '医療', '住居・光熱', '通信', 'その他'];
  const INCOME_CATEGORIES = ['給与', '賞与', '臨時収入', 'その他'];
  const COLORS = ['#2f7d5b', '#e07a3f', '#3d6fb6', '#c8a321', '#9b59b6', '#d14d72', '#1aa3a3', '#7a8b2f', '#8c6d4f', '#888888'];

  const $ = (id) => document.getElementById(id);
  const state = {
    records: [],
    categories: DEFAULT_CATEGORIES.slice(),
    budget: 0,
    month: monthKey(new Date()),
    editing: null, // 編集中の記録
    pendingImage: null, // 新しく撮影した画像 Blob
    query: '',
  };

  // ---------- ユーティリティ ----------
  function monthKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function todayStr() {
    const d = new Date();
    return monthKey(d) + '-' + String(d.getDate()).padStart(2, '0');
  }
  function shiftMonth(key, delta) {
    const [y, m] = key.split('-').map(Number);
    return monthKey(new Date(y, m - 1 + delta, 1));
  }
  const yen = (n) => '¥' + Math.round(n || 0).toLocaleString('ja-JP');
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }
  function colorOf(cat) {
    const i = state.categories.indexOf(cat);
    return COLORS[(i < 0 ? state.categories.length : i) % COLORS.length];
  }
  function weekday(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  }
  function monthRecords(key) {
    return state.records.filter((r) => r.date.slice(0, 7) === key);
  }

  // ---------- 描画 ----------
  function render() {
    const [y, m] = state.month.split('-');
    $('monthLabel').textContent = y + '年' + Number(m) + '月';
    renderList();
    renderStats();
  }

  function renderList() {
    const recs = monthRecords(state.month);
    const expense = recs.filter((r) => r.type !== 'income').reduce((s, r) => s + r.amount, 0);
    const income = recs.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0);
    $('sumExpense').textContent = yen(expense);
    $('sumIncome').textContent = yen(income);
    $('sumBalance').textContent = (income - expense < 0 ? '-' : '') + yen(Math.abs(income - expense));
    $('sumBalance').classList.toggle('minus', income - expense < 0);

    if (state.budget > 0) {
      $('budgetBox').hidden = false;
      const rate = expense / state.budget;
      const left = state.budget - expense;
      $('budgetText').textContent = left >= 0 ? `残り ${yen(left)}（${yen(state.budget)}）` : `${yen(-left)} 超過（${yen(state.budget)}）`;
      $('budgetBar').style.width = Math.min(100, rate * 100) + '%';
      $('budgetBar').className = rate >= 1 ? 'over' : rate >= 0.8 ? 'warn' : '';
    } else {
      $('budgetBox').hidden = true;
    }

    const q = state.query.trim().toLowerCase();
    const shown = recs
      .filter((r) => !q || [r.store, r.memo, r.category, (r.items || []).map((i) => i.name).join(' ')].join(' ').toLowerCase().includes(q))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));

    $('emptyMsg').hidden = shown.length > 0;
    const groups = {};
    shown.forEach((r) => (groups[r.date] = groups[r.date] || []).push(r));
    $('recordList').innerHTML = Object.keys(groups)
      .map((date) => {
        const list = groups[date];
        const daySum = list.filter((r) => r.type !== 'income').reduce((s, r) => s + r.amount, 0);
        return `<div class="day">
          <div class="day-head"><span>${Number(date.slice(5, 7))}/${Number(date.slice(8))}（${weekday(date)}）</span><span>${daySum ? yen(daySum) : ''}</span></div>
          ${list
            .map(
              (r) => `<button class="record" data-id="${esc(r.id)}">
              <span class="dot" style="background:${colorOf(r.category)}"></span>
              <span class="rec-main"><span class="rec-store">${esc(r.store || r.category || '（無題）')}</span>
              <span class="rec-sub">${esc(r.category)}${r.memo ? ' ・ ' + esc(r.memo) : ''}${r.hasImage ? ' ・ 🧾' : ''}</span></span>
              <span class="rec-amount ${r.type === 'income' ? 'plus' : ''}">${r.type === 'income' ? '+' : ''}${yen(r.amount)}</span>
            </button>`
            )
            .join('')}
        </div>`;
      })
      .join('');

    $('storeSuggest').innerHTML = [...new Set(state.records.map((r) => r.store).filter(Boolean))]
      .slice(0, 50)
      .map((s) => `<option value="${esc(s)}">`)
      .join('');
  }

  function renderStats() {
    const recs = monthRecords(state.month).filter((r) => r.type !== 'income');
    const total = recs.reduce((s, r) => s + r.amount, 0);
    const byCat = {};
    recs.forEach((r) => (byCat[r.category || 'その他'] = (byCat[r.category || 'その他'] || 0) + r.amount));
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

    if (!cats.length) {
      $('catChart').innerHTML = '<p class="empty small">この月の支出はありません</p>';
    } else {
      const stack = cats.map(([c, v]) => `<span style="width:${(v / total) * 100}%;background:${colorOf(c)}" title="${esc(c)}"></span>`).join('');
      const rows = cats
        .map(
          ([c, v]) => `<li><span class="dot" style="background:${colorOf(c)}"></span><span class="cat-name">${esc(c)}</span>
          <span class="cat-pct">${Math.round((v / total) * 100)}%</span><span class="cat-val">${yen(v)}</span></li>`
        )
        .join('');
      $('catChart').innerHTML = `<div class="stack-bar">${stack}</div><ul class="cat-rows">${rows}</ul>
        <div class="cat-total"><span>合計</span><span>${yen(total)}</span></div>`;
    }

    const months = [];
    for (let i = 5; i >= 0; i--) months.push(shiftMonth(state.month, -i));
    const sums = months.map((k) => monthRecords(k).filter((r) => r.type !== 'income').reduce((s, r) => s + r.amount, 0));
    const max = Math.max(state.budget || 0, ...sums, 1);
    const budgetLine = state.budget > 0 ? `<div class="budget-line" style="bottom:calc(22px + (100% - 42px) * ${state.budget / max})"><span>予算</span></div>` : '';
    $('trendChart').innerHTML =
      `<div class="bars">${budgetLine}` +
      months
        .map(
          (k, i) => `<div class="bar-col ${k === state.month ? 'current' : ''}">
          <span class="bar-val">${sums[i] ? (sums[i] >= 10000 ? (sums[i] / 10000).toFixed(1) + '万' : sums[i].toLocaleString()) : ''}</span>
          <div class="bar-fill" style="height:${(sums[i] / max) * 100}%"></div>
          <span class="bar-label">${Number(k.slice(5))}月</span></div>`
        )
        .join('') +
      '</div>';

    const byStore = {};
    recs.forEach((r) => {
      if (!r.store) return;
      const s = (byStore[r.store] = byStore[r.store] || { n: 0, v: 0 });
      s.n++;
      s.v += r.amount;
    });
    const ranks = Object.entries(byStore).sort((a, b) => b[1].v - a[1].v).slice(0, 5);
    $('storeRank').innerHTML = ranks.length
      ? ranks.map(([s, o]) => `<li><span>${esc(s)}</span><span>${o.n}回 ・ ${yen(o.v)}</span></li>`).join('')
      : '<p class="empty small">データがありません</p>';
  }

  function renderSettings() {
    $('budgetInput').value = state.budget || '';
    $('categoryList').innerHTML = state.categories
      .map((c) => `<li><span class="dot" style="background:${colorOf(c)}"></span>${esc(c)}<button data-cat="${esc(c)}" aria-label="${esc(c)}を削除">×</button></li>`)
      .join('');
  }

  // ---------- 入力シート ----------
  function currentType() {
    return document.querySelector('input[name="type"]:checked').value;
  }

  function renderCatPicker(selected) {
    const list = currentType() === 'income' ? INCOME_CATEGORIES : state.categories;
    if (selected && !list.includes(selected)) selected = list[0];
    $('catPicker').innerHTML = list
      .map(
        (c) => `<label><input type="radio" name="category" value="${esc(c)}" ${c === (selected || list[0]) ? 'checked' : ''}>
        <span><i class="dot" style="background:${colorOf(c)}"></i>${esc(c)}</span></label>`
      )
      .join('');
  }

  function itemsToText(items) {
    return (items || []).map((i) => `${i.name} ${i.price}`).join('\n');
  }
  function textToItems(text) {
    return text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const m = l.match(/^(.*?)\s+[¥\\]?([\d,]+)円?$/);
        return m ? { name: m[1], price: parseInt(m[2].replace(/,/g, ''), 10) } : { name: l, price: null };
      });
  }

  function openEditor(record, opts) {
    opts = opts || {};
    state.editing = record || null;
    const r = record || { type: 'expense', date: state.month === monthKey(new Date()) ? todayStr() : state.month + '-01', amount: '', store: '', category: '', memo: '', items: [] };
    $('editorTitle').textContent = record ? '記録を編集' : '記録を追加';
    document.querySelector(`input[name="type"][value="${r.type || 'expense'}"]`).checked = true;
    $('fAmount').value = r.amount || '';
    $('fDate').value = r.date;
    $('fStore').value = r.store || '';
    $('fMemo').value = r.memo || '';
    $('fItems').value = itemsToText(r.items);
    renderCatPicker(r.category || state.categories[0]);
    $('deleteRecord').hidden = !record;
    $('rawBox').hidden = true;
    $('ocrBox').hidden = !opts.showImage;
    $('editor').showModal();
    if (record && record.hasImage) showStoredImage(record.id);
  }

  async function showStoredImage(id) {
    const blob = await DB.getImage(id);
    if (!blob) return;
    $('ocrBox').hidden = false;
    $('ocrStatus').hidden = true;
    setPreview(blob);
  }

  let previewUrl = null;
  function setPreview(blob) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    $('previewImg').src = previewUrl;
  }

  function closeEditor() {
    $('editor').close();
    state.editing = null;
    state.pendingImage = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    $('previewImg').removeAttribute('src');
  }

  async function handleImage(file) {
    if (!file) return;
    openEditor(null, { showImage: true });
    $('ocrStatus').hidden = false;
    document.querySelector('#ocrStatus .spinner').hidden = false;
    $('ocrText').textContent = '画像を準備しています…';
    $('ocrBar').style.width = '0%';
    setPreview(file);
    try {
      state.pendingImage = await OCR.thumbnail(file);
    } catch (e) {
      state.pendingImage = null;
    }
    try {
      const text = await OCR.recognize(file, (m) => {
        if (m.status === 'recognizing text') {
          $('ocrText').textContent = '文字を読み取っています…';
          $('ocrBar').style.width = Math.round(m.progress * 100) + '%';
        } else if (/loading|initializ/.test(m.status)) {
          $('ocrText').textContent = '読み取りの準備中…（初回は時間がかかります）';
          if (m.progress) $('ocrBar').style.width = Math.round(m.progress * 100) + '%';
        }
      });
      if (!$('editor').open) return; // 途中でキャンセルされた
      const p = ReceiptParser.parseReceipt(text);
      const filled = [];
      if (p.amount && !$('fAmount').value) { $('fAmount').value = p.amount; filled.push('金額'); }
      if (p.date) { $('fDate').value = p.date; filled.push('日付'); }
      if (p.store && !$('fStore').value) { $('fStore').value = p.store; filled.push('店名'); }
      if (p.items.length && !$('fItems').value) $('fItems').value = itemsToText(p.items);
      const known = state.records.find((r) => r.store && r.store === p.store);
      const cat = (known && known.category) || p.category;
      if (cat && state.categories.includes(cat)) renderCatPicker(cat);
      $('rawText').textContent = text;
      $('rawBox').hidden = false;
      $('ocrStatus').hidden = true;
      toast(filled.length ? `${filled.join('・')}を読み取りました。内容を確認してください` : '読み取れませんでした。手入力してください');
      if (!p.amount) $('fAmount').focus();
    } catch (e) {
      console.error(e);
      $('ocrText').textContent = '読み取りに失敗しました：' + e.message + '（手入力できます）';
      $('ocrBar').style.width = '0%';
      document.querySelector('#ocrStatus .spinner').hidden = true;
    }
  }

  async function saveRecord(e) {
    e.preventDefault();
    const amount = parseInt($('fAmount').value, 10);
    if (!amount || amount < 0) {
      toast('金額を入力してください');
      $('fAmount').focus();
      return;
    }
    const prev = state.editing;
    const cat = document.querySelector('input[name="category"]:checked');
    const rec = {
      id: prev ? prev.id : uid(),
      type: currentType(),
      date: $('fDate').value || todayStr(),
      amount,
      store: $('fStore').value.trim(),
      category: cat ? cat.value : 'その他',
      memo: $('fMemo').value.trim(),
      items: textToItems($('fItems').value),
      hasImage: Boolean((prev && prev.hasImage) || state.pendingImage),
      createdAt: prev ? prev.createdAt : Date.now(),
      updatedAt: Date.now(),
    };
    if (state.pendingImage) await DB.putImage(rec.id, state.pendingImage);
    await DB.putRecord(rec);
    const i = state.records.findIndex((r) => r.id === rec.id);
    if (i >= 0) state.records[i] = rec;
    else state.records.push(rec);
    state.month = rec.date.slice(0, 7);
    closeEditor();
    render();
    toast(prev ? '更新しました' : '記録しました');
  }

  async function deleteCurrent() {
    const r = state.editing;
    if (!r || !confirm('この記録を削除しますか？')) return;
    await DB.deleteRecord(r.id);
    await DB.deleteImage(r.id);
    state.records = state.records.filter((x) => x.id !== r.id);
    closeEditor();
    render();
    toast('削除しました');
  }

  // ---------- 書き出し・バックアップ ----------
  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  }

  function exportCsv(all) {
    const recs = (all ? state.records : monthRecords(state.month)).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!recs.length) return toast('書き出す記録がありません');
    const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['日付', '収支', 'カテゴリ', '店名・内容', '金額', 'メモ', '明細']].concat(
      recs.map((r) => [r.date, r.type === 'income' ? '収入' : '支出', r.category, r.store, r.amount, r.memo, (r.items || []).map((i) => i.name + (i.price != null ? ' ' + i.price : '')).join(' / ')])
    );
    const csv = '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
    download(`kakeibo_${all ? 'all' : state.month}.csv`, csv, 'text/csv');
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.readAsDataURL(blob);
    });
  }

  async function backup() {
    const images = {};
    for (const r of state.records) {
      if (!r.hasImage) continue;
      const b = await DB.getImage(r.id);
      if (b) images[r.id] = await blobToDataUrl(b);
    }
    const data = { app: 'receipt-kakeibo', version: 1, exportedAt: new Date().toISOString(), records: state.records, categories: state.categories, budget: state.budget, images };
    download(`kakeibo_backup_${todayStr()}.json`, JSON.stringify(data), 'application/json');
  }

  async function restore(file) {
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'receipt-kakeibo' || !Array.isArray(data.records)) throw new Error('形式が違います');
      if (!confirm(`${data.records.length}件の記録を復元します。同じ記録は上書きされます。よろしいですか？`)) return;
      for (const r of data.records) await DB.putRecord(r);
      for (const [id, url] of Object.entries(data.images || {})) {
        await DB.putImage(id, await (await fetch(url)).blob());
      }
      if (Array.isArray(data.categories)) {
        state.categories = [...new Set(state.categories.concat(data.categories))];
        await DB.setSetting('categories', state.categories);
      }
      if (data.budget && !state.budget) {
        state.budget = data.budget;
        await DB.setSetting('budget', state.budget);
      }
      state.records = await DB.allRecords();
      render();
      renderSettings();
      toast('復元しました');
    } catch (e) {
      alert('復元できませんでした：' + e.message);
    }
  }

  // ---------- イベント ----------
  function bind() {
    document.querySelectorAll('.tabbar button').forEach((b) =>
      b.addEventListener('click', () => {
        document.querySelectorAll('.tabbar button').forEach((x) => x.classList.toggle('active', x === b));
        document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
        if (b.dataset.view === 'settings') renderSettings();
        window.scrollTo(0, 0);
      })
    );
    $('prevMonth').onclick = () => { state.month = shiftMonth(state.month, -1); render(); };
    $('nextMonth').onclick = () => { state.month = shiftMonth(state.month, 1); render(); };

    ['cameraInput', 'galleryInput'].forEach((id) =>
      $(id).addEventListener('change', (e) => {
        const f = e.target.files[0];
        e.target.value = '';
        handleImage(f);
      })
    );
    $('manualBtn').onclick = () => openEditor(null);
    $('searchBox').oninput = (e) => { state.query = e.target.value; renderList(); };
    $('recordList').addEventListener('click', (e) => {
      const b = e.target.closest('.record');
      if (b) openEditor(state.records.find((r) => r.id === b.dataset.id));
    });

    $('editForm').addEventListener('submit', saveRecord);
    $('cancelEdit').onclick = closeEditor;
    $('editor').addEventListener('cancel', (e) => { e.preventDefault(); closeEditor(); });
    $('deleteRecord').onclick = deleteCurrent;
    document.querySelectorAll('input[name="type"]').forEach((r) => r.addEventListener('change', () => renderCatPicker()));
    $('previewImg').onclick = () => {
      if (!$('previewImg').src) return;
      $('viewerImg').src = $('previewImg').src;
      $('imageViewer').showModal();
    };
    $('closeViewer').onclick = () => $('imageViewer').close();

    $('budgetSave').onclick = async () => {
      state.budget = Math.max(0, parseInt($('budgetInput').value, 10) || 0);
      await DB.setSetting('budget', state.budget);
      render();
      toast(state.budget ? '予算を保存しました' : '予算を解除しました');
    };
    $('addCategory').onclick = async () => {
      const name = $('newCategory').value.trim();
      if (!name || state.categories.includes(name)) return;
      state.categories.push(name);
      await DB.setSetting('categories', state.categories);
      $('newCategory').value = '';
      renderSettings();
    };
    $('categoryList').addEventListener('click', async (e) => {
      const c = e.target.dataset.cat;
      if (!c) return;
      if (state.categories.length <= 1) return toast('カテゴリは1つ以上必要です');
      if (!confirm(`カテゴリ「${c}」を削除しますか？（既存の記録はそのまま残ります）`)) return;
      state.categories = state.categories.filter((x) => x !== c);
      await DB.setSetting('categories', state.categories);
      renderSettings();
    });
    $('exportCsv').onclick = () => exportCsv(false);
    $('exportCsvAll').onclick = () => exportCsv(true);
    $('backupBtn').onclick = backup;
    $('restoreInput').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) restore(f);
    });
    $('clearAll').onclick = async () => {
      if (!confirm('すべての記録・画像・設定を削除します。元に戻せません。よろしいですか？')) return;
      await DB.clearAll();
      state.records = [];
      state.categories = DEFAULT_CATEGORIES.slice();
      state.budget = 0;
      render();
      renderSettings();
      toast('削除しました');
    };
  }

  async function init() {
    bind();
    try {
      state.records = (await DB.allRecords()) || [];
      state.categories = (await DB.getSetting('categories')) || state.categories;
      state.budget = (await DB.getSetting('budget')) || 0;
    } catch (e) {
      console.error(e);
      toast('データを読み込めませんでした（プライベートモードでは保存できない場合があります）');
    }
    render();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  init();
})();
