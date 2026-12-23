// An operation override takes precedence over the writing group. No model default changes.
const writing = new Set(['reference-analysis', 'media-hook-diagnosis'])
// Success-reel analysis and plans are headline output, so they default to the script-writing model. Where a reel's views
// came from decides what students see in 영감찾기, and smaller models mistook a clip of a news briefing for the creator's own work.
export const premiumOperations = new Set(['success-reel-analysis', 'success-reel-plan', 'success-reel-hook-split', 'success-reel-category'])
// CREATOR_STUDIO_MODEL moves every 훅ai (Creator Studio 2) call to one model; a Claude model needs its API key,
// and without one the stages stay on the premium OpenAI model.
export function studioModel(env = process.env) {
  const model = env.CREATOR_STUDIO_MODEL?.trim()
  return model && (!model.startsWith('claude-') || env.ANTHROPIC_API_KEY?.trim()) ? model : null
}
// 프로필 만들기 is 훅ai's free taste of its copywriting and runs on Claude Opus whatever model the studio stages use.
const FIXED = { 'studio-profile': 'claude-opus-5-5' }
export function operationModel(operation, fallback, env = process.env, premiumFallback = fallback) {
  const key = `CREATOR_MODEL_${String(operation).toUpperCase().replace(/[^A-Z0-9]/g, '_')}`
  if (FIXED[operation] && env.ANTHROPIC_API_KEY?.trim()) return env[key]?.trim() || FIXED[operation]
  if (String(operation).startsWith('studio-')) return env[key]?.trim() || studioModel(env) || premiumFallback
  if (premiumOperations.has(operation)) return env[key]?.trim() || premiumFallback
  return env[key]?.trim() || (writing.has(operation) && env.CREATOR_WRITING_MODEL?.trim()) || env.CREATOR_TEXT_MODEL || fallback
}
export function parseJsonCompletion(response) {
  const choice = response.choices?.[0]
  if (choice?.message?.refusal || choice?.finish_reason !== 'stop' || !choice?.message?.content?.trim()) {
    throw structuredResponseError('CREATOR_INCOMPLETE_RESPONSE')
  }
  try { return JSON.parse(choice.message.content) }
  catch { throw structuredResponseError('CREATOR_INVALID_JSON') }
}
export function structuredResponseError(code) {
  const error = new Error('AI 응답을 완성하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해주세요.')
  error.code = code
  error.statusCode = 422
  error.exposeMessage = true
  return error
}
