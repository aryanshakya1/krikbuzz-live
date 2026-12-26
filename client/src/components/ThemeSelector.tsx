import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Palette } from 'lucide-react';
import { THEME_LIST, useTheme } from '../context/ThemeContext';

export function ThemeSelector() {
  const { theme, definition, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const activeIndex = optionRefs.current.findIndex((el) => el === document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (activeIndex + 1 + THEME_LIST.length) % THEME_LIST.length;
      optionRefs.current[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = (activeIndex - 1 + THEME_LIST.length) % THEME_LIST.length;
      optionRefs.current[prev]?.focus();
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Change theme (current: ${definition.name})`}
        title={`Theme: ${definition.name}`}
        className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg border border-kb-border bg-kb-elevated text-kb-muted hover:text-kb-text hover:border-kb-strong transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-primary"
      >
        <Palette className="h-4 w-4 text-kb-primary shrink-0" aria-hidden="true" />
        <span
          className="hidden xl:inline text-xs font-medium text-kb-text whitespace-nowrap"
          aria-hidden="true"
        >
          {definition.name.split(' ')[1] ?? definition.name}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Select stadium theme"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-11 w-72 rounded-xl border border-kb-strong bg-kb-surface p-2 shadow-xl z-50 space-y-1"
        >
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-kb-muted border-b border-kb-border mb-1">
            Stadium Theme
          </div>
          {THEME_LIST.map((item, idx) => {
            const isSelected = item.id === theme;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => {
                  setTheme(item.id);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary ${
                  isSelected
                    ? 'bg-kb-primary-soft border border-kb-primary/40'
                    : 'border border-transparent hover:bg-kb-elevated'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="grid grid-cols-2 gap-0.5 p-0.5 rounded-md border border-kb-strong shrink-0 bg-kb-bg"
                    aria-hidden="true"
                  >
                    {item.swatches.map((hex) => (
                      <span
                        key={hex}
                        className="h-2.5 w-2.5 rounded-[2px]"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-kb-text truncate">
                      {item.name}
                    </span>
                    <span className="block text-[11px] text-kb-muted truncate">
                      {item.description}
                    </span>
                  </div>
                </div>
                {isSelected && (
                  <Check className="h-4 w-4 text-kb-primary shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
