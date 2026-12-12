import SiteHeader from '@/components/SiteHeader';

/** Standard page frame: shared header and the warm page background. */
export default function PageShell({ children, width = 'max-w-6xl' }) {
  return (
    <div className="min-h-screen bg-[#F9F6F0] dark:bg-stone-950 text-stone-900 dark:text-stone-100 transition-colors duration-500">
      <SiteHeader />
      <main className={`${width} mx-auto px-4 sm:px-6 py-10 sm:py-12`}>{children}</main>
    </div>
  );
}

export function PageIntro({ eyebrow, title, children }) {
  return (
    <div className="flex flex-col gap-3 mb-10">
      <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-stone-500 dark:text-stone-400">
        <span className="w-8 h-[1px] bg-stone-300 dark:bg-stone-600" />
        {eyebrow}
      </div>
      <h1 className="text-4xl md:text-5xl font-serif">{title}</h1>
      {children && <p className="text-stone-600 dark:text-stone-400 max-w-2xl">{children}</p>}
    </div>
  );
}

export const card = 'bg-white dark:bg-stone-900/70 border border-stone-200/70 dark:border-stone-800 rounded-2xl shadow-lg';
export const inputClass = 'w-full rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/60 focus:border-orange-500';
export const labelClass = 'block text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5';
export const primaryButton = 'inline-flex items-center justify-center gap-2 bg-stone-900 text-white dark:bg-white dark:text-stone-900 px-6 py-3 rounded-lg font-semibold hover:bg-black dark:hover:bg-stone-200 transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
export const secondaryButton = 'inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 dark:border-stone-700 px-5 py-3 font-medium text-stone-700 dark:text-stone-200 hover:border-stone-500 hover:text-stone-900 dark:hover:text-white transition-colors';
