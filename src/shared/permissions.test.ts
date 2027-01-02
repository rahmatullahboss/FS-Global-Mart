import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_ROLE_PRESETS,
  ADMIN_ROLES,
  ALL_ADMIN_PERMISSIONS,
  PERMISSION_GROUPS,
  getAllowedAdminTabs,
  hasAnyPermission,
  hasPermission,
  isValidAdminPermission,
  isValidAdminRole,
  resolveEffectivePermissions,
  type AdminPermission,
} from './permissions';

describe('Admin RBAC Permissions Catalog & Pure Helpers', () => {
  test('catalog defines all 23 unique permissions across 6 groups and 5 role presets', () => {
    assert.equal(PERMISSION_GROUPS.length, 6);
    assert.equal(ALL_ADMIN_PERMISSIONS.length, 23);
    assert.equal(new Set(ALL_ADMIN_PERMISSIONS).size, 23);
    assert.deepEqual(ADMIN_ROLES, ['owner', 'manager', 'catalog_editor', 'call_agent', 'warehouse']);
  });

  test('isValidAdminRole and isValidAdminPermission validate strictly', () => {
    for (const role of ADMIN_ROLES) {
      assert.equal(isValidAdminRole(role), true);
    }
    assert.equal(isValidAdminRole('superadmin'), false);
    assert.equal(isValidAdminRole(''), false);
    assert.equal(isValidAdminRole(null), false);

    for (const perm of ALL_ADMIN_PERMISSIONS) {
      assert.equal(isValidAdminPermission(perm), true);
    }
    assert.equal(isValidAdminPermission('orders.delete_all'), false);
    assert.equal(isValidAdminPermission(123), false);
  });

  test('owner ALWAYS resolves to all permissions regardless of custom override flags', () => {
    const defaultOwner = resolveEffectivePermissions('owner', false, []);
    const customEmptyOwner = resolveEffectivePermissions('owner', true, []);
    const customSubsetOwner = resolveEffectivePermissions('owner', true, ['dashboard.view']);

    assert.deepEqual(defaultOwner, [...ALL_ADMIN_PERMISSIONS]);
    assert.deepEqual(customEmptyOwner, [...ALL_ADMIN_PERMISSIONS]);
    assert.deepEqual(customSubsetOwner, [...ALL_ADMIN_PERMISSIONS]);
  });

  test('role presets resolve cleanly when useCustomPermissions is false', () => {
    const managerPerms = resolveEffectivePermissions('manager', false, ['dashboard.view']);
    assert.equal(managerPerms.includes('staff.manage'), false);
    assert.equal(managerPerms.includes('analytics.financial'), true);
    assert.equal(managerPerms.length, ALL_ADMIN_PERMISSIONS.length - 1);

    const catalogPerms = resolveEffectivePermissions('catalog_editor', false);
    assert.deepEqual(catalogPerms, [...ADMIN_ROLE_PRESETS.catalog_editor.permissions]);
    assert.equal(catalogPerms.includes('products.view_cost'), false);
    assert.equal(catalogPerms.includes('products.archive'), false);

    const callAgentPerms = resolveEffectivePermissions('call_agent', false);
    assert.deepEqual(callAgentPerms, [...ADMIN_ROLE_PRESETS.call_agent.permissions]);
    assert.equal(callAgentPerms.includes('orders.dispatch_courier'), false);

    const warehousePerms = resolveEffectivePermissions('warehouse', false);
    assert.deepEqual(warehousePerms, [...ADMIN_ROLE_PRESETS.warehouse.permissions]);
    assert.equal(warehousePerms.includes('orders.dispatch_courier'), true);
    assert.equal(warehousePerms.includes('inventory.stock_in'), true);
  });

  test('custom permissions deduplicate, filter invalid keys, and preserve canonical order', () => {
    const resolved = resolveEffectivePermissions('call_agent', true, [
      'orders.view',
      'invalid.perm',
      'dashboard.view',
      'orders.view',
      42,
      null,
      'products.view_cost',
    ]);

    assert.deepEqual(resolved, ['dashboard.view', 'orders.view', 'products.view_cost']);
  });

  test('unknown role with useCustomPermissions=false falls back to empty array', () => {
    assert.deepEqual(resolveEffectivePermissions('ghost_role', false), []);
  });

  test('hasPermission and hasAnyPermission work for arrays, objects, owner override, and nullish subjects', () => {
    const perms: AdminPermission[] = ['dashboard.view', 'orders.view'];
    assert.equal(hasPermission(perms, 'orders.view'), true);
    assert.equal(hasPermission(perms, 'staff.manage'), false);
    assert.equal(hasAnyPermission(perms, ['staff.manage', 'orders.view']), true);
    assert.equal(hasAnyPermission(perms, ['staff.manage', 'settings.edit']), false);

    assert.equal(hasPermission({ role: 'owner', permissions: [] }, 'staff.manage'), true);
    assert.equal(hasPermission({ role: 'call_agent', permissions: perms }, 'orders.view'), true);
    assert.equal(hasPermission({ role: 'call_agent', permissions: perms }, 'products.view'), false);

    assert.equal(hasPermission(null, 'dashboard.view'), false);
    assert.equal(hasPermission(undefined, 'dashboard.view'), false);
  });

  test('getAllowedAdminTabs maps permissions to visible navigation tabs accurately', () => {
    assert.deepEqual(getAllowedAdminTabs({ role: 'owner', permissions: [] }), [
      'overview',
      'orders',
      'products',
      'inventory',
      'taxonomy',
      'engagement',
      'settings',
      'staff',
    ]);

    assert.deepEqual(getAllowedAdminTabs(resolveEffectivePermissions('manager')), [
      'overview',
      'orders',
      'products',
      'inventory',
      'taxonomy',
      'engagement',
      'settings',
    ]);

    assert.deepEqual(getAllowedAdminTabs(resolveEffectivePermissions('catalog_editor')), [
      'overview',
      'products',
      'inventory',
      'taxonomy',
    ]);

    assert.deepEqual(getAllowedAdminTabs(resolveEffectivePermissions('call_agent')), [
      'overview',
      'orders',
      'engagement',
    ]);

    assert.deepEqual(getAllowedAdminTabs(resolveEffectivePermissions('warehouse')), [
      'overview',
      'orders',
      'inventory',
    ]);

    assert.deepEqual(getAllowedAdminTabs(['settings.edit']), ['settings']);
    assert.deepEqual(getAllowedAdminTabs(['coupons.manage']), ['engagement']);
    assert.deepEqual(getAllowedAdminTabs([]), []);
  });
});
