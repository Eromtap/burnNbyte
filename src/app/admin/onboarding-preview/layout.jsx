import { requireAdmin } from '@/lib/auth';
import { OnboardingProvider } from '@/lib/formState';

export default async function OnboardingPreviewLayout({ children }) {
  await requireAdmin();
  return <OnboardingProvider>{children}</OnboardingProvider>;
}
