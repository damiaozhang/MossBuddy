// The UI, transcripts, logs and preferences share the same credential rules.
const secrets=/\b(?:sk-[a-z0-9._~+/=-]{10,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|bearer[ \t]+[a-z0-9._~+/=-]{10,})/gi
export const redact=(value:string)=>value.replace(secrets,'[凭据已隐藏]')
export const hasSecret=(value:string)=>value!==redact(value)
