import { buttonClass } from '@tatva/ui-web';
import site from '@/components/site/site.module.css';

/**
 * Design Library: word search in one listing. A plain GET form, so the address holds the search and
 * it works without script. A new search starts without the filters of the last one.
 */
export function SearchForm({ action, q, label }: { action: string; q?: string; label: string }) {
  return (
    <form action={action} method="get" role="search" className={site.searchForm}>
      <label htmlFor="collections-q" className="visually-hidden">
        {label}
      </label>
      <input
        id="collections-q"
        name="q"
        type="search"
        maxLength={100}
        defaultValue={q}
        placeholder="For example, velvet sofa"
        className={site.searchInput}
        autoComplete="off"
      />
      <button type="submit" className={buttonClass('primary', 'md')}>
        Search
      </button>
    </form>
  );
}
