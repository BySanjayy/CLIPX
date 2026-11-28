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
  Star,
  Tags,
  Inbox,
  Briefcase,
  MailOpen,
} from 'lucide-react';

/** Build phase the product is in; nav items from later phases show a "Soon" label. */
export const CURRENT_BUILD_PHASE = 2;

/** Phase in which the screen becomes functional (D-003). */
export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  phase: 1 | 2 | 3 | 4;
  group?: string;
  /** Shown only to holders of one of these platform permissions (UI only; the API decides). */
  anyOf?: string[];
}

/** P-1 (D-036): support_agent, risk_reviewer and super_admin read the queue. */
const SUPPORT_QUEUE = ['admin:support:read', 'admin:support:tickets'];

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
  {
    href: '/creator/invitations',
    label: 'Invitations',
    icon: MailOpen,
    phase: 2,
    group: 'Discover',
  },
  { href: '/creator/applications', label: 'Applications', icon: FileText, phase: 2, group: 'Work' },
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
  { href: '/creator/profile', label: 'Profile', icon: Users, phase: 2, group: 'Account' },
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
  {
    href: '/brand/notifications',
    label: 'Notifications',
    icon: Bell,
    phase: 2,
    group: 'Organization',
  },
  { href: '/brand/support', label: 'Support', icon: LifeBuoy, phase: 2, group: 'Organization' },
  { href: '/brand/settings', label: 'Settings', icon: Settings, phase: 1, group: 'Organization' },
];

export const ADMIN_NAV: NavItem[] = [
  { href: '/admin', label: 'Overview', icon: Shield, phase: 2, group: 'Review' },
  {
    href: '/admin/campaigns',
    label: 'Campaign review',
    icon: Megaphone,
    phase: 2,
    group: 'Review',
  },
  { href: '/admin/featured', label: 'Featured', icon: Star, phase: 2, group: 'Marketplace' },
  { href: '/admin/categories', label: 'Categories', icon: Tags, phase: 2, group: 'Marketplace' },
  {
    href: '/admin/support',
    label: 'Support',
    icon: LifeBuoy,
    phase: 2,
    group: 'Operations',
    anyOf: SUPPORT_QUEUE,
  },
  { href: '/admin/users', label: 'Users', icon: Users, phase: 4, group: 'Operations' },
  { href: '/admin/fraud', label: 'Fraud', icon: Shield, phase: 4, group: 'Operations' },
  { href: '/admin/ledger', label: 'Ledger', icon: Receipt, phase: 4, group: 'Operations' },
  { href: '/admin/audit-logs', label: 'Audit logs', icon: FileText, phase: 4, group: 'Operations' },
  {
    href: '/admin/feature-flags',
    label: 'Feature flags',
    icon: Settings,
    phase: 4,
    group: 'Operations',
  },
];

export const AGENCY_NAV: NavItem[] = [
  { href: '/agency', label: 'Overview', icon: Home, phase: 2, group: 'Agency' },
  { href: '/agency/clients', label: 'Clients', icon: Briefcase, phase: 2, group: 'Agency' },
  { href: '/agency/campaigns', label: 'Campaigns', icon: Megaphone, phase: 2, group: 'Agency' },
  { href: '/agency/analytics', label: 'Analytics', icon: BarChart3, phase: 2, group: 'Insights' },
  { href: '/agency/reports', label: 'Reports', icon: FileText, phase: 2, group: 'Insights' },
  { href: '/agency/billing', label: 'Billing', icon: Receipt, phase: 4, group: 'Organization' },
  { href: '/agency/team', label: 'Team', icon: Users, phase: 1, group: 'Organization' },
  { href: '/agency/settings', label: 'Settings', icon: Settings, phase: 1, group: 'Organization' },
];

/** Bottom tab bar on small screens: 4 primary destinations + "More" (opens the full menu). */
export const MOBILE_TABS: Record<'creator' | 'brand' | 'agency' | 'admin', NavItem[]> = {
  creator: [
    { href: '/creator', label: 'Home', icon: Home, phase: 2 },
    { href: '/creator/discover', label: 'Discover', icon: Compass, phase: 2 },
    { href: '/creator/campaigns', label: 'Campaigns', icon: Megaphone, phase: 2 },
    { href: '/creator/notifications', label: 'Alerts', icon: Inbox, phase: 2 },
  ],
  brand: [
    { href: '/brand', label: 'Home', icon: Home, phase: 2 },
    { href: '/brand/campaigns', label: 'Campaigns', icon: Megaphone, phase: 2 },
    { href: '/brand/creators', label: 'Creators', icon: Users, phase: 2 },
    { href: '/brand/notifications', label: 'Alerts', icon: Inbox, phase: 2 },
  ],
  agency: [
    { href: '/agency', label: 'Home', icon: Home, phase: 2 },
    { href: '/agency/clients', label: 'Clients', icon: Briefcase, phase: 2 },
    { href: '/agency/campaigns', label: 'Campaigns', icon: Megaphone, phase: 2 },
    { href: '/agency/reports', label: 'Reports', icon: FileText, phase: 2 },
  ],
  admin: [
    { href: '/admin', label: 'Overview', icon: Shield, phase: 2 },
    { href: '/admin/campaigns', label: 'Review', icon: Megaphone, phase: 2 },
    { href: '/admin/support', label: 'Support', icon: LifeBuoy, phase: 2, anyOf: SUPPORT_QUEUE },
    { href: '/admin/featured', label: 'Featured', icon: Star, phase: 2 },
  ],
};

export function findNav(items: NavItem[], path: string): NavItem | undefined {
  return items.find((i) => i.href === path);
}
