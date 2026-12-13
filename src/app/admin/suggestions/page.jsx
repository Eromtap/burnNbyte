import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import prisma from '@/lib/prisma';

const PAGE_SIZE = 30;
const LABELS = { ADDITION: 'Addition', CHANGE: 'Change', GENERAL_FEEDBACK: 'General feedback' };

export default async function AdminSuggestionsPage({ searchParams }) {
  await requireAdmin({ allowWithoutTerms: true });
  const params = await searchParams;
  const rawPage = Array.isArray(params?.page) ? params.page[0] : params?.page;
  const requestedPage = Number(rawPage);
  const total = await prisma.appSuggestion.count();
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, pages) : 1;
  const suggestions = await prisma.appSuggestion.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: { id: true, kind: true, message: true, createdAt: true, user: { select: { email: true } } },
  });

  return (
    <main className="bn-route-page bn-admin-page">
      <div className="page-shell stack">
        <header className="bn-route-intro">
          <div><div className="eyebrow">Admin</div><h1>Suggestion box</h1><p>Submissions are shown newest first, with the account email.</p></div>
          <Link href="/admin/access" className="btn btn-outline">Back to admin</Link>
        </header>
        <section className="card bn-route-stage stack" aria-label="Suggestion submissions">
          <div className="sub">{total} submission{total === 1 ? '' : 's'} · Times shown in UTC</div>
          {suggestions.length === 0 ? <p className="muted">No suggestions have been submitted yet.</p> : suggestions.map((suggestion) => (
            <article key={suggestion.id} className="admin-suggestion">
              <div className="admin-suggestion-meta">
                <strong>{LABELS[suggestion.kind] || suggestion.kind}</strong>
                <time dateTime={suggestion.createdAt.toISOString()}>{suggestion.createdAt.toISOString().replace('T', ' ').slice(0, 16)} UTC</time>
              </div>
              <div className="admin-suggestion-email">{suggestion.user.email}</div>
              <p>{suggestion.message}</p>
            </article>
          ))}
          {pages > 1 && <nav className="admin-suggestion-pages" aria-label="Suggestion pages">
            {page > 1 ? <Link className="btn btn-outline" href={`/admin/suggestions?page=${page - 1}`}>Previous</Link> : <span />}
            <span>Page {page} of {pages}</span>
            {page < pages ? <Link className="btn btn-outline" href={`/admin/suggestions?page=${page + 1}`}>Next</Link> : <span />}
          </nav>}
        </section>
      </div>
    </main>
  );
}
