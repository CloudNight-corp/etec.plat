import { ArrowRight, Map as MapIcon } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import { getGroupedNavForRole } from '@/lib/navigation';

export default async function SitemapPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  const locale = await getRequestLocale(user.preferredLocale);
  const dict = getDictionary(locale);
  const groups = getGroupedNavForRole(user.role, dict, locale);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <MapIcon className="h-6 w-6 text-etec-600" />
            {dict.nav.sitemap}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Все модули АИС «ETEC Platonus», доступные для активной роли
          </p>
        </div>
        <Badge variant="default" className="text-xs px-3 py-1">
          Активная роль: {dict.roles[user.role]}
        </Badge>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {groups.map((group) => (
          <Card key={group.key} className="border-slate-200">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base text-slate-900">{group.title}</CardTitle>
            </CardHeader>
            <CardContent className="pt-3 divide-y divide-slate-100">
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-start justify-between gap-3 py-2.5 hover:text-etec-700 transition"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900 group-hover:text-etec-700">
                      {item.label}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{item.description}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-etec-600 mt-0.5" />
                </Link>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
