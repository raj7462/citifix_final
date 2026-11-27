// One source of truth for admin navigation, shared by the admin console and the
// city workspace so both sidebars are identical.
export const ADMIN_NAV = [
  {
    label: 'Administration',
    items: [
      { id: 'home', label: 'Overview', icon: 'home', to: '/admin' },
      { id: 'applications', label: 'Registrations', icon: 'shield', to: '/admin/approvals', countKey: 'pending' },
      { id: 'accounts', label: 'Accounts', icon: 'people', to: '/admin/accounts' },
      { id: 'reports', label: 'Portal Reports', icon: 'alert', to: '/admin/reports', countKey: 'openReports' },
    ],
  },
  {
    label: 'City workspace',
    items: [
      { id: 'board', label: 'Complaint Board', icon: 'clip', to: '/dashboard?view=board' },
      { id: 'stats', label: 'City Statistics', icon: 'chart', to: '/dashboard?view=stats' },
      { id: 'notifications', label: 'Notifications', icon: 'bell', to: '/dashboard?view=notifications' },
    ],
  },
  {
    label: 'Account & assistance',
    items: [
      { id: 'profile', label: 'Profile', icon: 'user', to: '/dashboard?view=profile' },
      { id: 'help', label: 'Help & Support', icon: 'help', to: '/dashboard?view=help' },
    ],
  },
];

const ITEMS = ADMIN_NAV.flatMap((group) => group.items);

/** Views that the shared /dashboard workspace renders for an administrator. */
export const ADMIN_WORKSPACE_VIEWS = ITEMS.filter((i) => i.to.startsWith('/dashboard')).map((i) => i.id);

/** Admin views that live on their own /admin pages. */
export const adminPagePath = (id) => ITEMS.find((i) => i.id === id && i.to.startsWith('/admin'))?.to;
