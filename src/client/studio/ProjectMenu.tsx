import { useEffect, useRef, type ReactNode } from 'react';
export function ProjectMenu({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) ref.current?.removeAttribute('open'); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.open) { e.preventDefault(); e.stopPropagation(); ref.current.open = false; ref.current.querySelector('summary')?.focus(); } };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', escape, true); };
  }, []);
  return <details className="project-menu" ref={ref}><summary data-testid="project-menu">Project menu</summary><div className="project-menu-items" onClick={e => { if ((e.target as Element).closest('button') && ref.current) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); } }}>{children}</div></details>;
}
