import { redirect } from 'next/navigation';
import { StipendWorkspace } from '@/components/stipend-workspace';
import { getCurrentUser } from '@/lib/auth';

const ALLOWED_ROLES = ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ACCOUNTANT'];

export default async function StipendPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!ALLOWED_ROLES.includes(user.role)) {
    redirect('/dashboard');
  }

  return <StipendWorkspace />;
}
