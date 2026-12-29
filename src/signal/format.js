/**
 * 組成 Discord 訊息：每個市場一則訊息，每個標的一張卡片（做多為綠色、做空為橘色、觀望為灰色、無法取得資料為紅色），
 * 共用標題與日期放在第一個市場最上方，最後一則訊息是免責聲明卡片。
 *
 * 訊息標題：
 *   # 技術分析｜2026-11-20（週五）
 *
 *   ## 🪙 虛擬貨幣
 *   -# 🕒 日線・💵 價格單位：美元（USDT 交易對）
 *
 * 卡片內容（每行以「圖示 小標題：」開頭，價位以程式碼格式凸顯）：
 *   🏷️ 標的：BTC，是否做單：🟢 做多（做空為 🟠 做空）
 *   💰 進場（現價）：62000，風險報酬比：1:2.1          （限價單顯示「進場（限價・待觸發）」）
 *   🎯 止盈：65000（+4.8%），止損：60000（-3.2%）
 *   📊 原因：……
 *   📝 注意事項：若……，則直接撤單      （選填）
 * 風險報酬比為扣除交易成本後的數值（signals.js）。
 * 觀望時不顯示進場、止盈、止損。每張卡片底部都顯示現價與資料來源。
 * 卡片順序：指定的代號 → 無法取得行情的代號 → AUTO 挑選的標的（與指定代號混用時標示「（AUTO）」）。
 * AUTO 沒有挑出任何標的時（找不到符合條件的標的，或市場不適合做單），顯示一張觀望卡片。
 */
import { AUTO_MAX_PICKS, INTERVALS, marketOf } from './markets.js';
import { formatPrice } from './signals.js';
import { truncate } from '../shared/news.js';

export const DISCLAIMER = '此通知為 AI 自動生成，不構成投資建議';
// 最後一則訊息：免責聲明卡片，卡片底部以小字補充說明
export const DISCLAIMER_MESSAGE = {
  embeds: [
    {
      description: `⚠️ **${DISCLAIMER}**`,
      color: 0xf1c40f,
      footer: { text: '技術指標僅反映過去的價格與成交量，實際交易請自行判斷並控制風險' },
    },
  ],
};
// AUTO 沒有挑出任何標的時顯示（AI 找不到符合條件的標的，或市場不適合做單）
export const NO_PICK_TEXT = '目前沒有符合做單條件的標的，或市場不適合做單，建議觀望。';

const COLORS = { long: 0x2ecc71, short: 0xe67e22, wait: 0x95a5a6, error: 0xe74c3c };
const ACTIONS = { long: '🟢 **做多**', short: '🟠 **做空**', wait: '⚪ **觀望**' };
const ENTRY_TYPES = { market: '進場（現價）', limit: '進場（限價・待觸發）' };
// 卡片內容的每一行以「圖示 小標題：」開頭
const item = (icon, label, text) => `${icon} **${label}**：${text}`;
// 一則 Discord 訊息最多 10 張卡片
const MAX_EMBEDS = 10;

/**
 * 組成要發送的 Discord 訊息。
 *
 * @param {object[]} results parseSignals() 的結果
 * @param {object} options
 * @param {string} options.dateLabel 標題中的日期，例如「2026-11-20（週五）」
 * @param {Map} [options.charts] 以「市場:代號」索引的 PNG 附件
 * @returns {object[]}
 */
export function buildDiscordMessages(results, { dateLabel, charts = new Map() }) {
  const messages = results.map(market => buildMarketMessage(market, charts));
  if (messages.length > 0) messages[0].content = `# 技術分析｜${dateLabel}\n\n${messages[0].content}`;
  return [...messages, DISCLAIMER_MESSAGE];
}

function buildMarketMessage(market, charts) {
  const info = marketOf(market.key);
  const autoSignals = market.autoSignals ?? [];
  const notes = [`🕒 ${INTERVALS[market.interval].label}`, `💵 價格單位：${info.unitNote}`];
  if (market.auto && !market.failure) {
    notes.push(
      `🤖 AUTO：${market.mixed ? '另' : ''}從${info.autoUniverse}的 ${market.candidates} 個標的中篩選出${market.allowShort ? '趨勢明確' : '趨勢向上'}` +
        `的 ${market.analyzed} 個，由 AI 挑選最多 ${market.autoLimit ?? AUTO_MAX_PICKS} 個`,
    );
  }

  // 指定的代號（依設定順序）→ 無法取得行情的代號 → AUTO 挑選的標的（或沒有挑選、無法取得候選的說明）
  const embeds = market.signals.map(signal => signalEmbed(signal, info));
  for (const error of market.errors) {
    embeds.push({
      description: [
        item('🏷️', '標的', `**${error.symbol}**`),
        item('❌', '原因', `無法取得行情資料，本次略過：${truncate(error.message, 200)}`),
      ].join('\n'),
      color: COLORS.error,
    });
  }
  if (market.failure) {
    embeds.push({
      description: item('❌', `${info.name} AUTO`, `${truncate(market.failure, 300)}，本次略過。`),
      color: COLORS.error,
    });
  } else if (market.auto && autoSignals.length === 0) {
    embeds.push({
      description: market.mixed ? `💤 **AUTO**：${NO_PICK_TEXT}` : `💤 ${NO_PICK_TEXT}`,
      color: COLORS.wait,
    });
  } else {
    // 與指定代號混用時，在標的後面標示（AUTO），與指定的代號區分
    embeds.push(...autoSignals.map(signal => signalEmbed(signal, info, { autoTag: market.mixed })));
  }
  const visibleEmbeds = embeds.slice(0, MAX_EMBEDS);
  const files = [];
  for (const signal of [...market.signals, ...autoSignals]) {
    const chart = charts.get(`${market.key}:${signal.symbol}`);
    if (!market.includeChart || signal.action !== 'trade' || !chart) continue;
    // 以標的順序對應卡片，避免行情錯誤卡片造成 AUTO 的圖片放錯位置。
    const index = market.signals.includes(signal)
      ? market.signals.indexOf(signal)
      : market.signals.length + market.errors.length + autoSignals.indexOf(signal);
    if (!visibleEmbeds[index]) continue;
    visibleEmbeds[index].image = { url: `attachment://${chart.name}` };
    files.push(chart);
  }
  return {
    content: `## ${info.heading}\n-# ${notes.join('・')}`,
    embeds: visibleEmbeds,
    ...(files.length > 0 ? { files } : {}),
  };
}

/** 單一標的的卡片。 */
function signalEmbed(signal, info, { autoTag = false } = {}) {
  const price = value => formatPrice(value, signal.price);
  const percent = value => {
    const change = ((value - signal.entry) / signal.entry) * 100;
    return `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`;
  };
  const name = `${signal.name ? `${signal.symbol} ${truncate(signal.name, 20)}` : signal.symbol}${autoTag ? '（AUTO）' : ''}`;
  const trade = signal.action === 'trade';
  // 可以做單時依方向（做多／做空）顯示，觀望另外顯示
  const kind = trade ? signal.direction : 'wait';
  const lines = [`${item('🏷️', '標的', `**${name}**`)}，**是否做單**：${ACTIONS[kind]}`];
  if (trade) {
    lines.push(
      `${item('💰', ENTRY_TYPES[signal.entryType], `\`${price(signal.entry)}\``)}，**風險報酬比**：1:${signal.riskReward.toFixed(1)}`,
      `${item('🎯', '止盈', `\`${price(signal.takeProfit)}\`（${percent(signal.takeProfit)}）`)}，**止損**：\`${price(signal.stopLoss)}\`（${percent(signal.stopLoss)}）`,
    );
  }
  lines.push(item('📊', '原因', signal.reason));
  if (signal.note) lines.push(item('📝', '注意事項', signal.note));
  // 卡片底部：現價（含價格單位）與資料來源
  return {
    description: lines.join('\n'),
    color: COLORS[kind],
    footer: { text: `現價 ${price(signal.price)} ${info.currency}・資料來源：${signal.source} ${signal.ticker}` },
  };
}
