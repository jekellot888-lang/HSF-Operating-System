import type { CSSProperties } from 'react';
import type { Company } from '../api';

// Company logos, keyed by company slug. Files live in public/brand/companies/ (see the README there for where each
// came from). Every logo sits on a white plate so dark and coloured marks read the same on the graphite UI; the
// artwork itself is never recoloured. A company without an approved logo keeps its monogram on its own colour, so
// a missing logo stays visibly missing rather than being invented.
const LOGOS: Record<string, { mark: string; full: string }> = {
  hsf: { mark: '/brand/companies/hsf-mark.png', full: '/brand/companies/hsf-full.png' },
  uno: { mark: '/brand/companies/uno-mark.png', full: '/brand/companies/uno-full.png' },
  pss: { mark: '/brand/companies/psg-mark.png', full: '/brand/companies/psg-full.png' },
  almubark: { mark: '/brand/companies/almubark-mark.png', full: '/brand/companies/almubark-full.png' },
  ave: { mark: '/brand/companies/ave-mark.png', full: '/brand/companies/ave-full.png' },
};

type Co = Pick<Company, 'slug' | 'mark' | 'accent' | 'name'>;
export const logoOf = (co?: Pick<Company, 'slug'> | null) => (co ? LOGOS[co.slug] : undefined);

/** Square mark: the logo symbol on a white plate, or the monogram on the company colour. Decorative by default,
 *  because the company name always sits next to it; pass `labelled` where the mark stands alone. */
export function CoMark({ co, size = 24, labelled = false }: { co: Co; size?: number; labelled?: boolean }) {
  const l = logoOf(co), style = { '--s': `${size}px`, '--c': co.accent } as CSSProperties;
  const a11y = labelled ? { role: 'img', 'aria-label': co.name, title: co.name } : { 'aria-hidden': true };
  return l
    ? <span className="comark has-logo" style={style} {...a11y}><img src={l.mark} alt="" loading="lazy" decoding="async" /></span>
    : <span className="comark" style={style} {...a11y}>{co.mark}</span>;
}

/** Full logo on a white plate, for headers. Falls back to the square mark with a "logo not on file" note. */
export function CoLogoFull({ co }: { co: Co }) {
  const l = logoOf(co);
  return l
    ? <span className="cologo"><img src={l.full} alt={`${co.name} logo`} decoding="async" /></span>
    : <span className="cologo none"><CoMark co={co} size={30} /><small>Logo not on file</small></span>;
}
