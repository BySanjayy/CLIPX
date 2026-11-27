import { RegisterForm } from '@/components/auth-forms';

export const metadata = { title: 'Create brand account' };

export default function RegisterBrandPage() {
  return <RegisterForm intent="brand" />;
}
