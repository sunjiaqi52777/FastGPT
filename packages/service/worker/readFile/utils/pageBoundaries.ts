import { ReadFileResponse } from '../type';

/** 归一化：只保留字母数字（NFKC + 小写），并记录每个归一化字符在原串中的偏移。 */
const normalizeWithMap = (text: string): { norm: string; map: number[] } => {
  const chars: string[] = [];
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const folded = text[i].normalize('NFKC').toLowerCase();
    for (const ch of folded) {
      if (/[\p{L}\p{N}]/u.test(ch)) {
        chars.push(ch);
        map.push(i);
      }
    }
  }
  return { norm: chars.join(''), map };
};

/**
 * 从内置解析结果（rawText + 每页文本）推导 pageBoundaries（字符偏移，0-based，首元素 0）。
 *
 * 做法：逐页取归一化后的前 40 字作锚点，在归一化 rawText 中顺序查找；
 * 找不到的页在相邻锚点之间插值，首个元素强制为 0，严格递增。
 * 任一环节不满足契约时返回 undefined（不输出错页码）。
 */
export const buildPageBoundaries = (
  rawText: string,
  pageTexts: string[]
): ReadFileResponse['pageBoundaries'] => {
  const pages = pageTexts.length;
  if (!rawText || pages === 0) return undefined;
  const { norm, map } = normalizeWithMap(rawText);
  if (!norm) return undefined;

  const found: (number | undefined)[] = new Array(pages).fill(undefined);
  let cursor = 0;
  for (let i = 0; i < pages; i++) {
    const probe = normalizeWithMap(pageTexts[i] || '').norm.slice(0, 40);
    if (probe.length < 8) continue;
    const at = norm.indexOf(probe, cursor);
    if (at < 0) continue;
    found[i] = map[at];
    cursor = at + probe.length;
  }

  const known = found.map((v, i) => (v === undefined ? -1 : i)).filter((i) => i >= 0);
  if (known.length === 0) return undefined;
  // 缺失页：相邻锚点之间线性插值
  for (let k = 0; k < known.length - 1; k++) {
    const a = known[k];
    const b = known[k + 1];
    if (b - a <= 1) continue;
    for (let i = a + 1; i < b; i++) {
      found[i] = Math.round(found[a]! + ((found[b]! - found[a]!) * (i - a)) / (b - a));
    }
  }
  for (let i = 0; i < pages; i++) {
    if (found[i] === undefined) found[i] = i === 0 ? 0 : found[i - 1];
  }
  found[0] = 0;
  for (let i = 1; i < pages; i++) {
    if (found[i]! <= found[i - 1]!) found[i] = found[i - 1]! + 1;
  }
  return found as number[];
};

/** OFD：pageMarkdowns 以 '\n\n' 拼接，边界可直接累加得出（精确）。 */
export const boundariesFromJoinedPages = (pageMarkdowns: string[]): number[] | undefined => {
  if (pageMarkdowns.length === 0) return undefined;
  const out: number[] = [];
  let offset = 0;
  for (const page of pageMarkdowns) {
    out.push(offset);
    offset += page.length + 2; // '\n\n'
  }
  return out;
};
