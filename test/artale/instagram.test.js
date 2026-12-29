import assert from 'node:assert/strict';
import test from 'node:test';
import { captionCodes, couponDeadline, extractInstagramCodes, parseInstagram } from '../../src/artale/instagram.js';

const now = Date.parse('2026-12-29T16:20:00+08:00');
const owner = { username: 'artale.tc_official' };
const media = {
  id: '123',
  owner,
  shortcode: 'example_1',
  taken_at_timestamp: now / 1000,
  edge_media_to_caption: { edges: [{ node: { text: '每日紀念兌換券 🎁\n12/29(二) ～ 12/30(三) 08:00 (GMT+8)' } }] },
  edge_sidecar_to_children: {
    edges: [
      { node: { id: '1', is_video: false, display_url: 'https://scontent.cdninstagram.com/1.jpg?sig=abc' } },
      { node: { id: '2', is_video: true, display_url: 'https://scontent.cdninstagram.com/demo.jpg' } },
    ],
  },
};

function embed(...items) {
  const context = { ...owner, graphql_media: items.map(shortcode_media => ({ shortcode_media })) };
  return `<script>init(${JSON.stringify({ contextJSON: JSON.stringify({ context }) })})</script>`;
}

test('IG 從公開嵌入頁取出輪播靜態圖、原文網址、截止時間，略過重複、過期、未來及過舊貼文', () => {
  const html = embed(
    media,
    media,
    { ...media, shortcode: 'future', taken_at_timestamp: now / 1000 + 1 },
    { ...media, shortcode: 'old', taken_at_timestamp: now / 1000 - 8 * 86400 },
    { ...media, shortcode: 'expired', edge_media_to_caption: { edges: [{ node: { text: '截止：12/29 16:20' } }] } },
  );
  const posts = parseInstagram(html, now);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'https://www.instagram.com/p/example_1/');
  assert.equal(posts[0].deadline, Date.parse('2026-12-30T08:00:00+08:00'));
  assert.deepEqual(posts[0].images, ['https://scontent.cdninstagram.com/1.jpg?sig=abc']);
  assert.equal(parseInstagram(html.replace('sig=abc', 'sig=xyz'), now)[0].content, posts[0].content);
  assert.equal(couponDeadline('12/29 ～ 1/4(一) 11:59', posts[0].publishedAt), Date.parse('2027-01-04T11:59:00+08:00'));
});

test('IG 未提供公開資料、作者不符或圖片來源不可信時報錯', async () => {
  assert.throws(() => parseInstagram('登入', now), /未提供公開貼文/);
  assert.throws(() => parseInstagram(embed({ ...media, owner: { username: 'other' } }), now), /作者/);
  await assert.rejects(
    extractInstagramCodes({ caption: '', images: ['https://cdninstagram.com.example.org/x'] }, {}),
    /圖片來源/,
  );
});

test('IG 只擷取明確標記的序號，保留大小寫、排除示範碼、玩家代碼、日期和標籤', () => {
  assert.deepEqual(captionCodes('兌換券序號：「ＡＢＣ１２３」\n兌換碼：ABC123\nRedeem Code: My-09a'), [
    'ABC123',
    'My-09a',
  ]);
  assert.deepEqual(
    captionCodes('示範序號：DEMO88\n兌換券：ARTALE4YOU\n#玩家代碼 123456\n#Artale2026\n兌換券 12/29'),
    [],
  );
});

test('IG 支援多組序號清單，不把網址、範例或日期當作序號', () => {
  assert.deepEqual(captionCodes('序號：AAABBB、CCCDDD, X12345.\n兌換碼：\n- ABC123\n- DEF456'), [
    'AAABBB',
    'CCCDDD',
    'X12345',
    'ABC123',
    'DEF456',
  ]);
  assert.deepEqual(captionCodes('序號：https://instagram.com\n序號：ABC123（範例）\n序號：2026-12-30'), []);
});
