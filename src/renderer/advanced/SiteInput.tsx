import { useId, useState, type InputHTMLAttributes } from 'react'
import { normalizeSite } from '../../shared/advanced/site-url'

/** Keep the text while typing; normalize only when the user leaves the field. */
export function SiteInput({value, onValue, optional = false, ...props}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {value:string;onValue:(value:string)=>void;optional?:boolean}) {
  const [error, setError] = useState('')
  const errorId = useId()
  return <>
    <input {...props} type="text" inputMode="url" value={value}
      aria-invalid={!!error} aria-describedby={error ? errorId : props['aria-describedby']}
      onChange={event => { setError(''); onValue(event.target.value) }}
      onBlur={event => {
        if (!props.readOnly && !props.disabled) {
          try { const normalized = normalizeSite(event.currentTarget.value, optional); setError(''); if (normalized !== value) onValue(normalized) }
          catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
        }
        props.onBlur?.(event)
      }} />
    {error && <span id={errorId} role="alert" className="dica">{error}</span>}
  </>
}
