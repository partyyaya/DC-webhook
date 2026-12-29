import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDiscordMessages } from '../../src/artale/format.js';
import {
  buildSummaryPrompt,
  parseMaintenanceSummary,
  parseShopSummary,
  previewShopSummary,
} from '../../src/artale/summarize.js';

test('提示詞只依分類決定，不要求 Codex 註明公告已更新（由排版程式加上）', () => {
  const announcement = { title: '公告', category: '更新', publishedAt: '2026.11.17 08:13', content: '內容' };
  for (const category of ['update', 'bm', 'maintenance']) {
    assert.doesNotMatch(buildSummaryPrompt(announcement, category), /修改後的版本|（公告已更新）/);
  }
});

test('版本更新公告：整理更新項目，每項 50 字以內並附連結', () => {
  const announcement = { title: '更新公告', category: '更新', publishedAt: '2026.11.17 08:13', content: '更新內容' };
  const prompt = buildSummaryPrompt(announcement, 'update');
  assert.match(prompt, /這次版本更新了什麼/);
  assert.match(prompt, /不超過 50 字/);
  assert.match(prompt, /每個更新項目之間空一行/);
  assert.match(prompt, /\[連結文字\]\(網址\)/);
  assert.doesNotMatch(prompt, /WC/);
  assert.match(prompt, /"""\n更新內容\n"""/);
});

test('維護公告分別擷取時段與具體遊戲異動，排除維護套話與一般連線提醒', () => {
  const announcement = {
    title: '維護公告',
    category: '維護',
    publishedAt: '2026.11.17 08:00',
    content: '維護及補償資訊',
  };
  const prompt = buildSummaryPrompt(announcement, 'maintenance');
  assert.match(prompt, /periods：/);
  assert.match(prompt, /summary：/);
  assert.match(prompt, /日期、開始時間、結束時間/);
  assert.match(prompt, /不要把公告發布時間/);
  assert.match(prompt, /新職業、新地區、技能調整/);
  assert.match(prompt, /具體補償道具、數量或領取條件/);
  assert.match(prompt, /優先依該清單的項目與順序整理/);
  assert.match(prompt, /排除維護目的與客套話/);
  assert.match(prompt, /維護期間無法登入/);
  assert.match(prompt, /其他遊戲內容優化/);
  assert.match(prompt, /不超過 80 字/);
  assert.match(prompt, /summary 不要重複已填入 periods 的維護時段/);
  assert.doesNotMatch(prompt, /這次版本更新了什麼|每個更新項目|（公告已更新）/);
});

test('維護摘要先列時間再列內容，去除空白及重複項目；未提供欄位內容時明確標示', () => {
  assert.equal(
    parseMaintenanceSummary(
      JSON.stringify({
        periods: [' 11/24 07:00～12:00（GMT+8） ', '11/24 07:00～12:00（GMT+8）', '', '平台維護：11/24 06:00～07:00'],
        summary: [' 修正任務異常。 ', '', '修正任務異常。', '補償：經驗加倍券 2 張。\n維護後發放。'],
      }),
    ),
    '維護時間：11/24 07:00～12:00（GMT+8）\n維護時間：平台維護：11/24 06:00～07:00\n\n維護內容：\n\n- 修正任務異常。\n\n- 補償：經驗加倍券 2 張。 維護後發放。',
  );
  assert.equal(parseMaintenanceSummary('{"periods":[],"summary":[]}'), '維護時間：公告未註明\n\n維護內容：公告未註明');
  assert.equal(
    parseMaintenanceSummary(JSON.stringify({ periods: [], summary: ['新增皇家騎士團職業。'] })),
    '維護時間：公告未註明\n\n維護內容：\n\n- 新增皇家騎士團職業。',
  );
  assert.equal(
    parseMaintenanceSummary(JSON.stringify({ periods: ['11/24 07:00～12:00'], summary: [' ', ''] })),
    '維護時間：11/24 07:00～12:00\n\n維護內容：公告未註明',
  );
});

test('維護摘要不是 JSON、缺少時間或摘要欄位、欄位型別錯誤時拋錯', () => {
  assert.throws(() => parseMaintenanceSummary('維護公告全文'), /不是有效的 JSON/);
  for (const data of [
    null,
    {},
    { periods: [], summary: '內容' },
    { periods: [123], summary: [] },
    { periods: [] },
    { summary: [] },
    { periods: [], summary: [123] },
  ]) {
    assert.throws(() => parseMaintenanceSummary(JSON.stringify(data)), /格式不符/);
  }
});

test('購物商場公告：要求以 JSON 整理商品、WC 價格、內容物、圖片與連結', () => {
  const announcement = {
    title: '購物商場更新公告',
    category: '購物商場',
    publishedAt: '2026.11.17 08:12',
    content: '商品內容',
  };
  const prompt = buildSummaryPrompt(announcement, 'bm');
  assert.match(prompt, /需要多少 WC/);
  for (const field of [
    'products',
    'name',
    'price',
    'contents',
    'image',
    'links',
    'purchaseConditions',
    'purchaseLimit',
    'salePeriod',
    'otherChanges',
  ]) {
    assert.match(prompt, new RegExp(`${field}：`));
  }
  assert.match(prompt, /原價 1,000 WC/);
  assert.match(prompt, /不要修改或自行編造/);
  assert.match(prompt, /不要以公告發布時間代替/);
  assert.match(prompt, /公告未註明時填空字串/);
  assert.match(prompt, /下架、刪除、移除、停止販售或結束販售的商品一律排除/);
  assert.match(prompt, /不要放入 products、otherChanges/);
  assert.match(prompt, /products 與 otherChanges 都填空陣列/);
  assert.match(prompt, /僅註明未來販售截止時間的商品保留/);
  assert.doesNotMatch(prompt, /這次版本更新了什麼/);
});

// 購物商場公告原文（節錄），用來測試網址核對與預覽擷取
const SHOP_CONTENT = [
  '## [商品列表]',
  '',
  '1. 每週突襲重置獎勵通行證',
  '',
  '## 1. 每週突襲重置獎勵通行證',
  '',
  '![](https://cdn.example/pass.webp)',
  '',
  '> 販售價格：4,000 WC',
  '',
  '[[前往通行證說明頁面](https://artale.live/tw/guide/pass)]',
  '',
  '## 2. 角色養成禮包',
  '',
  '> 販售價格：1,000 WC 800 WC（優惠20%）',
].join('\n');

test('解析 Codex 回覆的購物商場 JSON，並移除不在公告原文中的圖片與連結', () => {
  const reply = JSON.stringify({
    products: [
      {
        name: ' 每週突襲重置獎勵通行證 ',
        price: '4,000 WC',
        contents: ['突襲額外入場券', '凍結加持器', '突襲額外入場券', ''],
        purchaseConditions: ' 角色等級 70 以上 ',
        purchaseLimit: ' 每帳號每週限購 1 次，週二 00:00 重置 ',
        salePeriod: ' 11/17 維護後～11/24 維護前（UTC+8） ',
        image: 'https://cdn.example/pass.webp',
        links: [
          { text: '前往通行證說明頁面', url: 'https://artale.live/tw/guide/pass' },
          { text: '編造的連結', url: 'https://fake.example/page' },
        ],
      },
      { name: '角色養成禮包', price: '', contents: [], image: 'https://fake.example/made-up.webp', links: [] },
    ],
    otherChanges: ['常駐禮包價格調整'],
  });

  assert.deepEqual(parseShopSummary(reply, SHOP_CONTENT), {
    products: [
      {
        name: '每週突襲重置獎勵通行證',
        price: '4,000 WC',
        contents: ['突襲額外入場券', '凍結加持器'],
        purchaseConditions: '角色等級 70 以上',
        purchaseLimit: '每帳號每週限購 1 次，週二 00:00 重置',
        salePeriod: '11/17 維護後～11/24 維護前（UTC+8）',
        image: 'https://cdn.example/pass.webp',
        links: [{ text: '前往通行證說明頁面', url: 'https://artale.live/tw/guide/pass' }],
      },
      {
        name: '角色養成禮包',
        price: '價格未註明',
        contents: [],
        image: null,
        links: [],
        purchaseConditions: '',
        purchaseLimit: '',
        salePeriod: '',
      },
    ],
    otherChanges: ['常駐禮包價格調整'],
  });
});

test('Codex 回覆的購物商場資料格式不符時拋錯', () => {
  assert.throws(() => parseShopSummary('這不是 JSON', SHOP_CONTENT), /不是有效的 JSON/);
  assert.throws(() => parseShopSummary('{"items":[]}', SHOP_CONTENT), /格式不符/);
  assert.throws(
    () => parseShopSummary('{"products":[{"name":" "}],"otherChanges":[]}', SHOP_CONTENT),
    /沒有任何商品或異動/,
  );
});

test('排除下架商品後沒有通知內容時，不產生任何 Discord 訊息', () => {
  const summary = parseShopSummary('{"products":[],"otherChanges":[]}', '## 商品刪除\n舊禮包已下架');
  assert.deepEqual(summary, { products: [], otherChanges: [] });
  assert.deepEqual(buildDiscordMessages({ title: '購物商場更新公告' }, summary, 'new'), []);
  assert.deepEqual(buildDiscordMessages({ title: '購物商場更新公告' }, summary, 'updated'), []);
});

test('購買資訊為空白、非文字或舊版未註明文字時留空', () => {
  const { products } = parseShopSummary(
    JSON.stringify({
      products: [
        { name: '禮包', purchaseConditions: '  ', purchaseLimit: 3, salePeriod: null },
        { name: '舊版禮包', purchaseConditions: ' 公告未註明 ', purchaseLimit: '公告未註明', salePeriod: '公告未註明' },
      ],
      otherChanges: [],
    }),
    SHOP_CONTENT,
  );
  for (const product of products) {
    assert.equal(product.purchaseConditions, '');
    assert.equal(product.purchaseLimit, '');
    assert.equal(product.salePeriod, '');
  }
});

test('預覽模式從公告原文擷取商品名稱、價格、圖片與連結', () => {
  const { products } = previewShopSummary(SHOP_CONTENT);
  for (const product of products) {
    assert.equal(product.purchaseConditions, '');
    assert.equal(product.purchaseLimit, '');
    assert.equal(product.salePeriod, '');
  }
  assert.deepEqual(
    products.map(({ name, price, image, links }) => ({ name, price, image, links })),
    [
      {
        name: '每週突襲重置獎勵通行證',
        price: '4,000 WC',
        image: 'https://cdn.example/pass.webp',
        links: [{ text: '前往通行證說明頁面', url: 'https://artale.live/tw/guide/pass' }],
      },
      { name: '角色養成禮包', price: '1,000 WC 800 WC（優惠20%）', image: null, links: [] },
    ],
  );
});

test('預覽模式省略標示下架或刪除的商品，保留僅註明未來截止時間的商品', () => {
  const content = [
    '## 1. 期間限定禮包',
    '> 販售價格：800 WC',
    '> 11/24 維護前結束販售',
    '## 2. 商品下架',
    '舊禮包 A',
    '## 3. 商品刪除',
    '舊禮包 B',
    '## 4. 結束販售商品',
    '舊禮包 C',
  ].join('\n');
  const { products } = previewShopSummary(content);
  assert.deepEqual(
    products.map(({ name }) => name),
    ['期間限定禮包'],
  );
  assert.deepEqual(previewShopSummary('## 1. 商品刪除\n舊禮包'), { products: [], otherChanges: [] });
});
