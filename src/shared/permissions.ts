export type AdminRole = 'owner' | 'manager' | 'catalog_editor' | 'call_agent' | 'warehouse';

export type AdminPermission =
  // Dashboard & Analytics
  | 'dashboard.view'
  | 'analytics.financial'
  // Orders & Fulfillment
  | 'orders.view'
  | 'orders.create_manual'
  | 'orders.update_status'
  | 'orders.dispatch_courier'
  | 'orders.call_log'
  | 'orders.block_phone'
  // Products & Catalog
  | 'products.view'
  | 'products.create'
  | 'products.edit'
  | 'products.archive'
  | 'products.view_cost'
  // Inventory & Barcodes
  | 'inventory.view'
  | 'inventory.stock_in'
  | 'inventory.stock_out'
  | 'inventory.barcodes'
  // Storefront, Marketing & Support
  | 'taxonomy.manage'
  | 'coupons.manage'
  | 'support.manage'
  // Settings & Team
  | 'settings.view'
  | 'settings.edit'
  | 'staff.manage';

export type AdminTabKey =
  | 'overview'
  | 'orders'
  | 'products'
  | 'inventory'
  | 'taxonomy'
  | 'engagement'
  | 'settings'
  | 'staff';

export interface PermissionDefinition {
  key: AdminPermission;
  label: string;
  description: string;
  sensitive?: boolean;
}

export interface PermissionGroup {
  id: string;
  title: string;
  description: string;
  permissions: PermissionDefinition[];
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    id: 'dashboard',
    title: 'Dashboard & Analytics',
    description: 'Overview KPIs and financial profitability metrics.',
    permissions: [
      {
        key: 'dashboard.view',
        label: 'View Dashboard',
        description: 'View dashboard overview & operational KPIs',
      },
      {
        key: 'analytics.financial',
        label: 'Financial Analytics',
        description: 'View delivered revenue, COGS, RTO loss, and estimated net profit',
        sensitive: true,
      },
    ],
  },
  {
    id: 'orders',
    title: 'Orders & Fulfillment',
    description: 'Order processing, manual POS entry, calling, and courier dispatch.',
    permissions: [
      {
        key: 'orders.view',
        label: 'View Orders',
        description: 'View orders list & order details',
      },
      {
        key: 'orders.create_manual',
        label: 'Create Manual / POS Orders',
        description: 'Create manual / phone / POS orders',
      },
      {
        key: 'orders.update_status',
        label: 'Update Order & Payment Status',
        description: 'Change order status, payment status & return/RTO fields',
      },
      {
        key: 'orders.dispatch_courier',
        label: 'Dispatch to Courier',
        description: 'Dispatch orders to Steadfast / Pathao / RedX / Own Rider',
      },
      {
        key: 'orders.call_log',
        label: 'Log Confirmation Calls',
        description: 'Log customer confirmation calls & notes',
      },
      {
        key: 'orders.block_phone',
        label: 'Manage Fraud Blocklist',
        description: 'Add/remove numbers on fraud blocklist',
      },
    ],
  },
  {
    id: 'products',
    title: 'Products & Catalog',
    description: 'Catalog management, media uploads, pricing, and purchase cost visibility.',
    permissions: [
      {
        key: 'products.view',
        label: 'View Products',
        description: 'View products & variants',
      },
      {
        key: 'products.create',
        label: 'Add Products & Media',
        description: 'Add new products & upload product media',
      },
      {
        key: 'products.edit',
        label: 'Edit Products',
        description: 'Edit existing products, prices, variants & publish/draft status',
      },
      {
        key: 'products.archive',
        label: 'Archive / Restore Products',
        description: 'Archive or restore products',
      },
      {
        key: 'products.view_cost',
        label: 'View & Edit Purchase Cost',
        description: 'View and edit variant costPriceBdt (purchase cost)',
        sensitive: true,
      },
    ],
  },
  {
    id: 'inventory',
    title: 'Inventory & Barcodes',
    description: 'Warehouse stock counts, stock-in bundles, write-offs, and thermal labels.',
    permissions: [
      {
        key: 'inventory.view',
        label: 'View Inventory',
        description: 'View stock levels & movement logs',
      },
      {
        key: 'inventory.stock_in',
        label: 'Stock In (Receive)',
        description: 'Receive stock (single & bundle stock-in)',
      },
      {
        key: 'inventory.stock_out',
        label: 'Stock Out / Damage',
        description: 'Deduct stock / damage write-off',
      },
      {
        key: 'inventory.barcodes',
        label: 'Barcode Generation & Printing',
        description: 'Generate & print thermal barcode labels',
      },
    ],
  },
  {
    id: 'storefront',
    title: 'Storefront, Marketing & Support',
    description: 'Categories, brands, hero banners, promo coupons, and customer support.',
    permissions: [
      {
        key: 'taxonomy.manage',
        label: 'Manage Taxonomy & Banners',
        description: 'Manage categories, subcategories, brands & homepage hero slides',
      },
      {
        key: 'coupons.manage',
        label: 'Manage Coupons',
        description: 'Create, pause & delete promo coupons',
      },
      {
        key: 'support.manage',
        label: 'Manage Support & Inquiries',
        description: 'Reply to support tickets & resolve contact inquiries',
      },
    ],
  },
  {
    id: 'settings_team',
    title: 'Settings & Team',
    description: 'Store configuration, delivery rules, payment accounts, and staff accounts.',
    permissions: [
      {
        key: 'settings.view',
        label: 'View Settings',
        description: 'View store settings & system readiness',
      },
      {
        key: 'settings.edit',
        label: 'Edit Store Settings',
        description: 'Modify store profile, delivery fees, payment accounts & policies',
        sensitive: true,
      },
      {
        key: 'staff.manage',
        label: 'Manage Staff & Permissions',
        description: 'Create/edit/suspend staff accounts, assign roles/permissions & reset passwords',
        sensitive: true,
      },
    ],
  },
] as const;

export const ALL_ADMIN_PERMISSIONS: readonly AdminPermission[] = PERMISSION_GROUPS.flatMap((g) =>
  g.permissions.map((p) => p.key)
);

const ALL_PERMISSION_SET = new Set<string>(ALL_ADMIN_PERMISSIONS);

export interface RolePresetMetadata {
  role: AdminRole;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  permissions: readonly AdminPermission[];
}

export const ADMIN_ROLE_PRESETS: Record<AdminRole, RolePresetMetadata> = {
  owner: {
    role: 'owner',
    label: 'Owner (Super Admin)',
    shortLabel: 'Owner',
    description: 'Full unrestricted access to every module, financial data, settings, and team accounts.',
    badgeClass: 'bg-[#06718B]/15 text-[#055A70] border-[#06718B]/30',
    permissions: [...ALL_ADMIN_PERMISSIONS],
  },
  manager: {
    role: 'manager',
    label: 'Store Manager',
    shortLabel: 'Manager',
    description: 'Full store operations, catalog, inventory, analytics, and settings (excluding staff management).',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    permissions: ALL_ADMIN_PERMISSIONS.filter((p) => p !== 'staff.manage'),
  },
  catalog_editor: {
    role: 'catalog_editor',
    label: 'Catalog & Product Executive',
    shortLabel: 'Catalog Editor',
    description: 'Add and edit products, upload media, print barcodes, and manage categories, brands & banners.',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    permissions: [
      'dashboard.view',
      'products.view',
      'products.create',
      'products.edit',
      'inventory.view',
      'inventory.barcodes',
      'taxonomy.manage',
    ],
  },
  call_agent: {
    role: 'call_agent',
    label: 'Call Center / Order Agent',
    shortLabel: 'Call Agent',
    description: 'Confirm customer orders by phone, create manual orders, manage fraud blocklist, and handle support.',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    permissions: [
      'dashboard.view',
      'orders.view',
      'orders.create_manual',
      'orders.update_status',
      'orders.call_log',
      'orders.block_phone',
      'support.manage',
    ],
  },
  warehouse: {
    role: 'warehouse',
    label: 'Warehouse & Dispatch Operator',
    shortLabel: 'Warehouse',
    description: 'Receive stock & bundles, deduct damaged stock, print thermal barcodes, pack and dispatch couriers.',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    permissions: [
      'dashboard.view',
      'orders.view',
      'orders.update_status',
      'orders.dispatch_courier',
      'inventory.view',
      'inventory.stock_in',
      'inventory.stock_out',
      'inventory.barcodes',
    ],
  },
};

export const ADMIN_ROLES: readonly AdminRole[] = [
  'owner',
  'manager',
  'catalog_editor',
  'call_agent',
  'warehouse',
];

export function isValidAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ADMIN_ROLE_PRESETS, value);
}

export function isValidAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === 'string' && ALL_PERMISSION_SET.has(value);
}

/**
 * Resolves the effective permission list for an admin user.
 * - `owner` ALWAYS receives every permission (cannot be restricted).
 * - When `useCustomPermissions` is true, validates & deduplicates `customPermissions`.
 * - Otherwise returns the preset permissions for `role` (falling back to `[]` if unknown).
 */
export function resolveEffectivePermissions(
  role: string,
  useCustomPermissions = false,
  customPermissions: unknown = []
): AdminPermission[] {
  if (role === 'owner') {
    return [...ALL_ADMIN_PERMISSIONS];
  }
  if (useCustomPermissions) {
    const raw = Array.isArray(customPermissions) ? customPermissions : [];
    const seen = new Set<AdminPermission>();
    for (const item of raw) {
      if (isValidAdminPermission(item)) {
        seen.add(item);
      }
    }
    return ALL_ADMIN_PERMISSIONS.filter((p) => seen.has(p));
  }
  if (isValidAdminRole(role)) {
    return [...ADMIN_ROLE_PRESETS[role].permissions];
  }
  return [];
}

export type PermissionSubject =
  | readonly AdminPermission[]
  | { role?: string; permissions?: readonly AdminPermission[] }
  | null
  | undefined;

function extractPermissionSet(subject: PermissionSubject): Set<AdminPermission> {
  if (!subject) return new Set();
  if (Array.isArray(subject)) {
    return new Set(subject as readonly AdminPermission[]);
  }
  const obj = subject as { role?: string; permissions?: readonly AdminPermission[] };
  if (obj.role === 'owner') {
    return new Set(ALL_ADMIN_PERMISSIONS);
  }
  return new Set(obj.permissions ?? []);
}

export function hasPermission(subject: PermissionSubject, permission: AdminPermission): boolean {
  return extractPermissionSet(subject).has(permission);
}

export function hasAnyPermission(
  subject: PermissionSubject,
  permissions: readonly AdminPermission[]
): boolean {
  const set = extractPermissionSet(subject);
  return permissions.some((p) => set.has(p));
}

export function getAllowedAdminTabs(subject: PermissionSubject): AdminTabKey[] {
  const set = extractPermissionSet(subject);
  const tabs: AdminTabKey[] = [];
  if (set.has('dashboard.view')) tabs.push('overview');
  if (set.has('orders.view')) tabs.push('orders');
  if (set.has('products.view')) tabs.push('products');
  if (set.has('inventory.view')) tabs.push('inventory');
  if (set.has('taxonomy.manage')) tabs.push('taxonomy');
  if (set.has('coupons.manage') || set.has('support.manage')) tabs.push('engagement');
  if (set.has('settings.view') || set.has('settings.edit')) tabs.push('settings');
  if (set.has('staff.manage')) tabs.push('staff');
  return tabs;
}
