export function extractActiveDecision(payload) {
  const messages = (payload.output ?? []).filter((entry) => entry.type === 'message')
  const finalMessages = messages.filter((entry) => entry.phase === 'final_answer')
  const selected = finalMessages.length ? finalMessages : messages
  const parts = selected.flatMap((entry) => entry.content ?? []).filter((entry) => entry.type === 'output_text').map((entry) => entry.text)
  if (!parts.length && payload.output_text) parts.push(payload.output_text)
  const candidates = parts.map((part) => JSON.parse(part))
  const distinct = [...new Map(candidates.map((candidate) => [JSON.stringify(candidate), candidate])).values()]
  if (distinct.length !== 1 || !distinct[0]?.action || !Array.isArray(distinct[0]?.findings)) throw new Error('Expected exactly one valid structured decision; raw response retained')
  return distinct[0]
}
