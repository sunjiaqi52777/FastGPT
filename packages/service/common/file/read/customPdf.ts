import FormData from 'form-data';
import z from 'zod';
import { isValidHttpUrl } from '@fastgpt/global/common/string/url';
import type { IultmzhFileParseConfigType } from '@fastgpt/global/core/dataset/type';
import { axiosWithoutSSRF } from '../../api/axios';
import { appendIultmzhFileParseFields } from '../../../thirdProvider/sangfor/parseConfig';

export const CustomPdfParseResponseSchema = z.object({
  pages: z.number().int().nonnegative(),
  markdown: z.string(),
  /** 每页在 markdown 中的起始行号（1-based），缺省时不产出页码 */
  page_boundaries: z.array(z.number().int()).nullish()
});

/**
 * 归一化 page_boundaries：只接受正整数、严格递增且首元素为 1 的序列。
 * 任一元素非法则整体丢弃——跳过单个元素会让后续页的索引前移，造成页码静默错位。
 */
export const normalizePageBoundaries = (value: unknown): number[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const out: number[] = [];
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0) return undefined;
    if (out.length > 0 && item <= out[out.length - 1]) return undefined;
    out.push(item);
  }
  // 首元素 0 = 字符偏移（0-based）；1 = 行号（1-based），两者都合法
  return out.length > 0 && (out[0] === 0 || out[0] === 1) ? out : undefined;
};

export type CustomPdfParseResponse = z.infer<typeof CustomPdfParseResponseSchema>;

/**
 * 向管理员配置的自建或深信服文档解析服务发起 multipart/form-data 请求并校验返回协议。
 *
 * 自建与深信服服务地址均由 root 管理员在系统配置中维护，允许指向内网或本机部署；
 * 运行时与后台「测试」统一复用 axiosWithoutSSRF（保留代理路由与响应体上限），
 * 解析结果 Markdown 中的图片 URL 仍由上层下载链路执行 SSRF 校验。
 */
export const requestMultipartDocumentParse = async ({
  url,
  key,
  fileBuffer,
  filename,
  contentType,
  timeoutMs,
  sangforFileParseConfig,
  signal
}: {
  url: string;
  key?: string;
  fileBuffer: Buffer;
  filename: string;
  contentType?: string;
  timeoutMs: number;
  sangforFileParseConfig?: IultmzhFileParseConfigType;
  signal?: AbortSignal;
}): Promise<CustomPdfParseResponse> => {
  const trimmedUrl = url.trim();
  if (!trimmedUrl || !isValidHttpUrl(trimmedUrl)) {
    throw new Error('Invalid parser service URL');
  }

  const form = new FormData();
  form.append('file', fileBuffer, {
    filename,
    ...(contentType ? { contentType } : {})
  });
  appendIultmzhFileParseFields(form, sangforFileParseConfig);

  const { data } = await axiosWithoutSSRF.post<unknown>(trimmedUrl, form, {
    timeout: timeoutMs,
    signal,
    headers: {
      ...form.getHeaders(),
      Authorization: key?.trim() ? `Bearer ${key.trim()}` : undefined
    }
  });

  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw data.error;
  }

  return CustomPdfParseResponseSchema.parse(data);
};
