import { useEffect, useRef, useState } from 'react'
import { MapPin, Loader2, CheckCircle2 } from 'lucide-react'
import { searchLocations } from '../api/routingApi'
import type { LocationSuggestion } from '../types/routing'

interface LocationInputProps {
  label: string
  placeholder: string
  value: string
  selected: LocationSuggestion | null
  onChangeText: (text: string) => void
  onSelect: (loc: LocationSuggestion) => void
  accentColor?: string
}

export function LocationInput({
  label,
  placeholder,
  value,
  selected,
  onChangeText,
  onSelect,
  accentColor = 'text-teal-400',
}: LocationInputProps) {
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    if (selected && value === selected.label) {
      setSuggestions([])
      return
    }
    if (value.trim().length < 2) {
      setSuggestions([])
      return
    }

    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await searchLocations(value)
        setSuggestions(res)
        setOpen(res.length > 0)
      } finally {
        setLoading(false)
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [value, selected])

  return (
    <div ref={containerRef} className="relative">
      <label className="mb-1 block text-xs font-medium uppercase tracking-wider text-slate-400">
        {label}
      </label>
      <div className="relative flex items-center">
        <MapPin className={`pointer-events-none absolute left-3 h-4 w-4 ${accentColor}`} />
        <input
          type="text"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChangeText(e.target.value)}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          className="w-full rounded-lg border border-white/10 bg-[#0d1422] py-2 pl-9 pr-8 text-sm text-slate-100 placeholder-slate-500 transition focus:border-teal-400 focus:outline-none focus:ring-1 focus:ring-teal-400"
        />
        {loading ? (
          <Loader2 className="absolute right-2.5 h-4 w-4 animate-spin text-slate-400" />
        ) : selected ? (
          <CheckCircle2 className="absolute right-2.5 h-4 w-4 text-emerald-400" />
        ) : null}
      </div>

      {open && suggestions.length > 0 && (
        <ul className="absolute z-50 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border border-white/15 bg-[#0b111e] py-1 shadow-2xl">
          {suggestions.map((item, idx) => (
            <li key={`${item.label}-${idx}`}>
              <button
                type="button"
                onClick={() => {
                  onSelect(item)
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
