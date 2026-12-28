import { redirect } from 'next/navigation';
import { ProfileWorkspace } from '@/components/profile-workspace';
import { getCurrentUser } from '@/lib/auth';

export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return <ProfileWorkspace />;
}
