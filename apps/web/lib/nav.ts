import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  Bell,
  Compass,
  FileText,
  Home,
  LifeBuoy,
  Link2,
  Megaphone,
  Receipt,
  Settings,
  Shield,
  Users,
  Wallet,
  Gift,
  Send,
  Building2,
} from 'lucide-react';

/** Phase in which the screen becomes functional (D-003). 1 = works now. */
export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  phase: 1 | 2 | 3 | 4;
  group?: string;
}

export const MARKETING_NAV = [
  { href: '/discover', label: 'Discover' },
  { href: '/creators', label: 'Creators' },
  { href: '/brands', label: 'Brands' },
  { href: '/agencies', label: 'Agencies' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/how-it-works', label: 'How it works' },
] as const;

export const CREATOR_NAV: NavItem[] = [
  { href: '/creator', label: 'Home', icon: Home, phase: 2, group: 'Discover' },
  { href: '/creator/discover', label: 'Discover', icon: Compass, phase: 2, group: 'Discover' },
  {
    href: '/creator/campaigns',
    label: 'My campaigns',
    icon: Megaphone,
    phase: 2,
    group: 'Discover',
  },
  { href: '/creator/submissions', label: 'Submissions', icon: Send, phase: 3, group: 'Work' },
  { href: '/creator/analytics', label: 'Analytics', icon: BarChart3, phase: 3, group: 'Work' },
  { href: '/creator/earnings', label: 'Earnings', icon: Receipt, phase: 3, group: 'Money' },
  { href: '/creator/wallet', label: 'Wallet', icon: Wallet, phase: 4, group: 'Money' },
  {
    href: '/creator/social-accounts',
    label: 'Social accounts',
    icon: Link2,
    phase: 3,
    group: 'Account',
  },
  { href: '/creator/referrals', label: 'Referrals', icon: Gift, phase: 2, group: 'Account' },
  {
    href: '/creator/notifications',
    label: 'Notifications',
    icon: Bell,
    phase: 2,
    group: 'Account',
  },
  { href: '/creator/support', label: 'Support', icon: LifeBuoy, phase: 2, group: 'Account' },
  { href: '/creator/settings', label: 'Settings', icon: Settings, phase: 1, group: 'Account' },
];

export const BRAND_NAV: NavItem[] = [
  { href: '/brand', label: 'Dashboard', icon: Home, phase: 2, group: 'Campaigns' },
  { href: '/brand/campaigns', label: 'Campaigns', icon: Megaphone, phase: 2, group: 'Campaigns' },
  { href: '/brand/submissions', label: 'Submissions', icon: Send, phase: 3, group: 'Campaigns' },
  { href: '/brand/creators', label: 'Creators', icon: Users, phase: 2, group: 'Campaigns' },
  { href: '/brand/analytics', label: 'Analytics', icon: BarChart3, phase: 3, group: 'Insights' },
  { href: '/brand/billing', label: 'Billing', icon: Receipt, phase: 4, group: 'Money' },
  { href: '/brand/invoices', label: 'Invoices', icon: FileText, phase: 4, group: 'Money' },
  { href: '/brand/team', label: 'Team', icon: Users, phase: 1, group: 'Organization' },
  {
    href: '/brand/organizations',
    label: 'Organizations',
    icon: Building2,
    phase: 1,
    group: 'Organization',
  },
  { href: '/brand/settings', label: 'Settings', icon: Settings, phase: 1, group: 'Organization' },
];

export const ADMIN_NAV: NavItem[] = [
  { href: '/admin', label: 'Overview', icon: Shield, phase: 4 },
  { href: '/admin/users', label: 'Users', icon: Users, phase: 4 },
  { href: '/admin/campaigns', label: 'Campaigns', icon: Megaphone, phase: 4 },
  { href: '/admin/fraud', label: 'Fraud', icon: Shield, phase: 4 },
  { href: '/admin/ledger', label: 'Ledger', icon: Receipt, phase: 4 },
  { href: '/admin/audit-logs', label: 'Audit logs', icon: FileText, phase: 4 },
  { href: '/admin/feature-flags', label: 'Feature flags', icon: Settings, phase: 4 },
];

export function findNav(items: NavItem[], path: string): NavItem | undefined {
  return items.find((i) => i.href === path);
}
