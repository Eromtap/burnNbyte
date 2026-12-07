import { notFound } from 'next/navigation';
import OnboardingForm from '@/components/OnboardingForm';

export default async function OnboardingPreviewPage({ params }) {
  const { step } = await params;
  if (!['1', '2', '3', '4', '5'].includes(step)) notFound();
  return <OnboardingForm preview />;
}
