/* What a decision asks for besides a reason, where the item says so (Sales
   Pulse 2.0): boxes to tick, a score to give, one of a few choices, a line of
   text. The sheet shows the fields; these two functions check what was
   entered and turn it into what is sent.

     field = { key, label, type: 'check' | 'number' | 'choice' | 'text',
               required?, min?, max?, options?, hint?, missing? }
     values = { [key]: true | '12' | 'A choice' | 'text' }                    */

const blank = (value) => value === undefined || value === null || String(value).trim() === ''

/** The first thing wrong with what was entered: { key, message }, or null */
export function fieldProblem(fields, values) {
  for (const field of fields || []) {
    const value = (values || {})[field.key]
    if (field.type === 'check') {
      if (field.required && value !== true) return { key: field.key, message: field.missing || 'Tick every item first.' }
    } else if (blank(value)) {
      if (field.required) {
        return { key: field.key, message: field.missing || (field.type === 'choice' ? 'Choose one first.' : `Fill in “${field.label}”.`) }
      }
    } else if (field.type === 'number') {
      const n = Number(value)
      const low = typeof field.min === 'number' ? field.min : -Infinity
      const high = typeof field.max === 'number' ? field.max : Infinity
      if (!Number.isFinite(n) || n < low || n > high) {
        const range =
          Number.isFinite(low) && Number.isFinite(high) ? `a number from ${low} to ${high}` : Number.isFinite(low) ? `a number, ${low} or more` : 'a number'
        return { key: field.key, message: field.missing || `Enter ${range}.` }
      }
    }
  }
  return null
}

/** What goes with the decision: only what was filled in, numbers as numbers */
export function inputsFrom(fields, values) {
  const out = {}
  ;(fields || []).forEach((field) => {
    const value = (values || {})[field.key]
    if (field.type === 'check') {
      if (value === true) out[field.key] = true
    } else if (!blank(value)) {
      out[field.key] = field.type === 'number' ? Number(value) : String(value).trim()
    }
  })
  return out
}
