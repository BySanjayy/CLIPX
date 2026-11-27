import { RegisterForm } from '@/components/auth-forms';

export const metadata = { title: 'Create creator account' };

export default function RegisterCreatorPage() {
  return <RegisterForm intent="creator" />;
}
