// src/components/admin/notiser/NotisVaxlare.tsx
// Växlare (switch) i samma stil som TechnicianCard.

interface Props {
  pa: boolean
  onChange: () => void
  etikett: string
  disabled?: boolean
}

export default function NotisVaxlare({ pa, onChange, etikett, disabled }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={pa}
      aria-label={etikett}
      title={pa ? 'På' : 'Av'}
      onClick={onChange}
      disabled={disabled}
      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] -my-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] disabled:opacity-50"
    >
      <span
        className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border transition-colors ${
          pa ? 'bg-[#20c58f] border-[#20c58f]' : 'bg-slate-700 border-slate-600'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#fff] transition-transform ${
            pa ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </span>
    </button>
  )
}
