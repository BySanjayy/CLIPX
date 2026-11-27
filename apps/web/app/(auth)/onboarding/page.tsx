import { Onboarding } from '@/components/creator/onboarding';

export const metadata = { title: 'Set up your creator profile' };

/** MS §12 guided onboarding (auth area layout). Requires a signed-in creator. */
export default function OnboardingPage() {
  return <Onboarding />;
}
