import { JournalClient } from '@/components/journal-client';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';

export default async function JournalPage({
  searchParams,
}: {
  searchParams: Promise<{ streamId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  const locale = await getRequestLocale(user.preferredLocale);
  const dict = getDictionary(locale);
  const sp = await searchParams;

  return (
    <JournalClient
      role={user.role}
      locale={locale}
      dict={dict}
      initialStreamId={sp.streamId}
    />
  );
}
