// 正式執行與常駐排程只輸出錯誤。手動預覽保留進度、略過原因及訊息內容。
const preview = process.argv.includes('--dry-run');

// 產生本地時間字串，格式為「2026-11-17 12:05:00」（借用瑞典語系剛好是這個格式）
const timestamp = () => new Date().toLocaleString('sv-SE', { hour12: false });

export function log(message) {
  if (preview) console.log(`[${timestamp()}] ${message}`);
}

// 錯誤訊息，輸出到 stderr
export const logError = message => console.error(`[${timestamp()}] ${message}`);
