import { axiosWithoutSSRF } from '../../common/api/axios';
import { getLogger, LogCategories } from '../../common/logger';
import { getErrText } from '@fastgpt/global/common/error/utils';
import { DatasetErrEnum } from '@fastgpt/global/common/error/code/dataset';

const logger = getLogger(LogCategories.MODULE.DATASET.FILE_PARSE);

type IultmzhChunkItem = {
  text: string;
  /** 该分块在原文 markdown 中的起止行号（1-based），服务可能不返回 */
  start_line?: number;
  end_line?: number;
  /** 该分块在原文 markdown 中的起止字符偏移（0-based），服务可能不返回 */
  start_char?: number;
  end_char?: number;
};
type IultmzhChunkResponse = {
  chunks?: IultmzhChunkItem[];
  count?: number;
};

/**
 * 调用 sangfor 智能分块服务完成「文本→chunk」。服务契约:
 * POST JSON { markdown, chunk_sizes? } → 200 { chunks: [{ index, text, start_line, end_line, type }], count }
 * 鉴权为可选的 `Authorization: Bearer <key>`。平台消费每个 chunk 的 text，并在服务返回行号时
 * 把 `start_line` / `end_line` 落到分块 metadata（供前端展示原文件页码）。
 *
 * 未配置地址时不静默回退本地分块,直接抛错,避免用户在不知情的情况下拿到低质量分块。
 */
export const chunkByIultmzh = async ({
  text,
  imageIdList,
  url,
  key,
  chunkSize,
  timeoutMs
}: {
  text: string;
  imageIdList?: string[];
  url?: string;
  key?: string;
  chunkSize: number;
  timeoutMs: number;
}): Promise<
  {
    q: string;
    a: string;
    indexes: string[];
    imageIdList?: string[];
  }[]
> => {
  if (!url) {
    throw DatasetErrEnum.externalChunkNotConfigured;
  }

  const markdown = (text || '').trim();
  if (!markdown) {
    return [];
  }

  const startedAt = Date.now();

  logger.info('Iultmzh chunking: routing text-to-chunk to external service', {
    url,
    textLength: markdown.length,
    chunkSize,
    timeoutMs,
    hasServiceKey: Boolean(key)
  });

  let data: IultmzhChunkResponse;
  try {
    const { data: res } = await axiosWithoutSSRF.post<IultmzhChunkResponse>(
      url,
      { markdown, chunk_sizes: { text: chunkSize } },
      {
        headers: key ? { Authorization: `Bearer ${key}` } : undefined,
        timeout: timeoutMs
      }
    );
    data = res;
  } catch (err) {
    logger.error('Iultmzh chunking request failed', {
      url,
      textLength: markdown.length,
      chunkSize,
      timeoutMs,
      durationMs: Date.now() - startedAt,
      error: getErrText(err)
    });
    throw DatasetErrEnum.externalChunkFailed;
  }

  if (!Array.isArray(data?.chunks)) {
    logger.error('Iultmzh chunking response invalid', {
      url,
      textLength: markdown.length,
      chunkSize,
      durationMs: Date.now() - startedAt,
      serviceCount: data?.count
    });
    throw DatasetErrEnum.externalChunkInvalidResponse;
  }

  const chunks: {
    text: string;
    startLine?: number;
    endLine?: number;
    startChar?: number;
    endChar?: number;
  }[] = [];
  for (const item of data.chunks) {
    if (!item || typeof item !== 'object' || typeof item.text !== 'string' || !item.text.trim()) {
      logger.error('Iultmzh chunking response invalid', {
        url,
        textLength: markdown.length,
        chunkSize,
        durationMs: Date.now() - startedAt,
        responseChunkCount: data.chunks.length,
        serviceCount: data.count
      });
      throw DatasetErrEnum.externalChunkInvalidResponse;
    }
    chunks.push({
      text: item.text,
      ...(Number.isInteger(item.start_char) && Number.isInteger(item.end_char)
        ? { startChar: item.start_char as number, endChar: item.end_char as number }
        : {}),
      ...(Number.isInteger(item.start_line) && Number.isInteger(item.end_line)
        ? { startLine: item.start_line as number, endLine: item.end_line as number }
        : {})
    });
  }

  // 平台只在文本足够长时才调用服务,返回 0 个分块视为异常,不静默产出空结果。
  if (chunks.length === 0) {
    logger.error('Iultmzh chunking response empty', {
      url,
      textLength: markdown.length,
      chunkSize,
      durationMs: Date.now() - startedAt,
      responseChunkCount: 0,
      serviceCount: data.count
    });
    throw DatasetErrEnum.externalChunkInvalidResponse;
  }

  logger.info('Iultmzh chunking request completed', {
    url,
    textLength: markdown.length,
    chunkSize,
    durationMs: Date.now() - startedAt,
    responseChunkCount: chunks.length,
    serviceCount: data.count
  });

  return chunks.map((item) => ({
    q: item.text,
    a: '',
    indexes: [],
    imageIdList,
    // 优先字符偏移（与内置解析的 0-based 字符边界同一单位），否则退回行号
    ...(item.startChar !== undefined && item.endChar !== undefined
      ? { metadata: { startChar: item.startChar, endChar: item.endChar } }
      : item.startLine !== undefined && item.endLine !== undefined
        ? { metadata: { startLine: item.startLine, endLine: item.endLine } }
        : {})
  }));
};
