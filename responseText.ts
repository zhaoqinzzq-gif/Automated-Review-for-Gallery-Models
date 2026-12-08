export function responseText(payload: { status?: string; incomplete_details?: { reason?: string }; output_text?: string; output?: Array<{ type?: string; phase?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }> }) {
  if (payload.status === 'incomplete' || payload.status === 'failed') throw new Error('AI 返回未完成：' + (payload.incomplete_details?.reason ?? payload.status))
  const messages = (payload.output ?? []).filter((item) => item.type === 'message' || !item.type)
  const final = messages.filter((item) => item.phase === 'final_answer')
  const parts = (final.length ? final : messages).flatMap((item) => item.content ?? []).filter((item) => item.type === 'output_text').map((item) => item.text?.trim()).filter((value): value is string => !!value)
  const unique = [...new Set(parts)]
  if (unique.length === 1) return unique[0]
  if (!unique.length && payload.output_text) return payload.output_text
  if (unique.length > 1) throw new Error('AI 返回多个不同的最终结果，未拼接成无效 JSON')
  throw new Error('AI 未返回可用的最终文本')
}

