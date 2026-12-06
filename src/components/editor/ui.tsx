import { Children, cloneElement, isValidElement, useEffect, useId, useRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LoaderCircle, X } from 'lucide-react'
import { Link } from 'react-router-dom'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

const buttonBase =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-[var(--radius-md)] border px-4 py-2 text-sm font-semibold leading-5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none'

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'border-[var(--brand)] bg-[var(--brand)] text-[var(--brand-contrast)] hover:brightness-95',
  secondary: 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-alt)]',
  ghost: 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]',
  danger: 'border-[var(--danger)] bg-[var(--danger)] text-white hover:brightness-95',
}

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-3 py-2 text-xs',
  md: 'min-h-11 px-4 py-2.5 text-sm',
  lg: 'min-h-12 px-5 py-3 text-base',
}

function buttonClassName(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', className = ''): string {
  return `${buttonBase} ${buttonVariants[variant]} ${buttonSizes[size]} ${className}`.trim()
}

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
  iconPosition?: 'start' | 'end'
  className?: string
  to?: string
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  iconPosition = 'start',
  className = '',
  to,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const classes = buttonClassName(variant, size, className)
  const content = (
    <>
      {loading ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : iconPosition === 'start' ? icon : null}
      {children}
      {!loading && iconPosition === 'end' ? icon : null}
    </>
  )

  if (to) {
    return (
      <Link to={to} className={classes} aria-disabled={disabled || loading || undefined} tabIndex={disabled || loading ? -1 : undefined}>
        {content}
      </Link>
    )
  }
  return (
    <button {...props} type={props.type ?? 'button'} className={classes} disabled={disabled || loading} aria-busy={loading || undefined}>
      {content}
    </button>
  )
}

export function IconButton({
  label,
  tooltip,
  loading = false,
  className = '',
  children,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> & { label: string; tooltip?: string; loading?: boolean; className?: string; children: ReactNode }) {
  const tip = tooltip ?? label
  return (
    <button
      {...props}
      type={props.type ?? 'button'}
      aria-label={label}
      title={tip}
      className={`${buttonClassName('ghost', 'sm', 'size-10 shrink-0 px-0')} ${className}`.trim()}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : children}
    </button>
  )
}

export function Card({ className = '', children, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...props}
      className={`rounded-[var(--radius-card)] border border-[var(--border-light)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6 ${className}`.trim()}
    >
      {children}
    </section>
  )
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  children,
  className = '',
}: {
  label: ReactNode
  htmlFor?: string
  hint?: ReactNode
  error?: string
  required?: boolean
  children: ReactNode
  className?: string
}) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const controls = Children.map(children, (child) => {
    if (!isValidElement(child)) return child
    const element = child as ReactElement<{ 'aria-describedby'?: string; 'aria-invalid'?: boolean }>
    if (typeof element.type !== 'string') return child
    return cloneElement(element, {
      'aria-describedby': [element.props['aria-describedby'], describedBy].filter(Boolean).join(' ') || undefined,
      'aria-invalid': error ? true : element.props['aria-invalid'],
    })
  })

  return (
    <div className={`grid min-w-0 gap-2 ${className}`.trim()}>
      <label htmlFor={htmlFor} className="text-sm font-semibold leading-6 text-[var(--text)]">
        {label}
        {required && <span className="ms-1 text-[var(--danger)]" aria-hidden="true">*</span>}
        {required && <span className="sr-only"> (الزامی)</span>}
      </label>
      {controls}
      {hint && <p id={hintId} className="m-0 text-xs leading-5 text-[var(--text-secondary)]">{hint}</p>}
      {error && <p id={errorId} role="alert" className="m-0 text-sm leading-5 text-[var(--danger)]">{error}</p>}
    </div>
  )
}

export function Modal({
  title,
  open = true,
  onClose,
  children,
  footer,
  className = '',
  closeLabel = 'بستن پنجره',
}: {
  title: ReactNode
  open?: boolean
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  className?: string
  closeLabel?: string
}) {
  const id = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select, button, [href], [tabindex]:not([tabindex="-1"])')?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'))
      if (focusable.length === 0) {
        event.preventDefault()
        dialogRef.current.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/50 p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        dir="rtl"
        className={`my-auto grid max-h-[min(90dvh,52rem)] w-full max-w-xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-light)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-card)] ${className}`.trim()}
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-light)] px-4 py-3 sm:px-5">
          <h2 id={`${id}-title`} className="m-0 text-base font-bold leading-7">{title}</h2>
          <IconButton label={closeLabel} onClick={onClose}><X aria-hidden="true" className="size-5" /></IconButton>
        </header>
        <div className="overflow-y-auto p-4 sm:p-5">{children}</div>
        {footer && <footer className="border-t border-[var(--border-light)] p-4 sm:px-5">{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}

export function Badge({ children, tone = 'neutral', className = '' }: { children: ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'danger'; className?: string }) {
  const tones = {
    neutral: 'border-[var(--border-light)] bg-[var(--surface-alt)] text-[var(--text-secondary)]',
    success: 'border-[color-mix(in_srgb,var(--success)_35%,transparent)] bg-[color-mix(in_srgb,var(--success)_12%,transparent)] text-[var(--success)]',
    warning: 'border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--warn)_12%,transparent)] text-[var(--warn)]',
    danger: 'border-[color-mix(in_srgb,var(--danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] text-[var(--danger)]',
  }
  return <span className={`inline-flex min-h-7 items-center rounded-full border px-2.5 py-1 text-xs font-semibold leading-4 ${tones[tone]} ${className}`.trim()}>{children}</span>
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex min-h-6 items-center rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface-alt)] px-1.5 font-mono text-[0.7rem] font-semibold leading-4 text-[var(--text-secondary)] shadow-[0_1px_0_var(--border-strong)]">{children}</kbd>
}
