import { describe, expect, it } from 'vitest';
import {
  boundariesFromJoinedPages,
  buildPageBoundaries
} from '../../../../worker/readFile/utils/pageBoundaries';

describe('boundariesFromJoinedPages', () => {
  it('按 \\n\\n 拼接的页文本累加字符偏移', () => {
    expect(boundariesFromJoinedPages(['aa', 'bbb', 'c'])).toEqual([0, 4, 9]);
  });

  it('空列表返回 undefined', () => {
    expect(boundariesFromJoinedPages([])).toBeUndefined();
  });
});

describe('buildPageBoundaries', () => {
  const p1 = '第一页的内容在这里写一些字';
  const p2 = '第二页的内容也在这里写一些字';
  const p3 = '第三页的内容继续写一些字';

  it('每页锚点都能命中时返回字符偏移', () => {
    const rawText = `${p1}\n\n${p2}\n\n${p3}`;
    expect(buildPageBoundaries(rawText, [p1, p2, p3])).toEqual([
      0,
      p1.length + 2,
      p1.length + 2 + p2.length + 2
    ]);
  });

  it('中间页找不到锚点时插值，并保持严格递增', () => {
    const rawText = `${p1}\n\n${p3}`;
    const b = buildPageBoundaries(rawText, [p1, p2, p3])!;
    expect(b).toHaveLength(3);
    expect(b[0]).toBe(0);
    expect(b[1]).toBeGreaterThan(b[0]);
    expect(b[2]).toBeGreaterThan(b[1]);
  });

  it('全部页面都找不到锚点时返回 undefined', () => {
    expect(buildPageBoundaries('完全无关的一段文本内容', [p1, p2])).toBeUndefined();
  });

  it('页文本过短（归一化后 < 8 字）时跳过锚点', () => {
    expect(buildPageBoundaries('一些文本', ['短', '也短'])).toBeUndefined();
  });
});
