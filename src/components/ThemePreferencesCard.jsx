'use client';

import { THEMES, useTheme } from '@/components/ThemeProvider';
import { Check } from 'lucide-react';

export default function ThemePreferencesCard() {
  const { theme, setTheme } = useTheme();

  return (
    <article className="card bn-route-stage">
      <header className="card-head">
        <div>
          <h3>Appearance</h3>
          <div className="sub">Choose a color theme for this device.</div>
        </div>
      </header>
      <div className="theme-options" role="group" aria-label="Color theme">
        {THEMES.map((option) => (
          <button key={option.id} type="button" aria-pressed={theme === option.id}
            className={`theme-option${theme === option.id ? ' is-selected' : ''}`} onClick={() => setTheme(option.id)}>
            <span className="theme-option-swatch" style={{ '--swatch-bg': option.colors[0], '--swatch-accent': option.colors[1] }} aria-hidden="true"><i /></span>
            <span className="theme-option-copy"><strong>{option.name}</strong><small>{option.description}</small></span>
            {theme === option.id && <Check size={17} className="theme-option-check" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </article>
  );
}
