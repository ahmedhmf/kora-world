# KORA World Design System — Phase 1

## Intent
A shared, dark, operational UI language across KORA World. Preserve existing routing, role-based visibility, API behavior, and business logic while progressively migrating modules.

## Tokens
Defined in `web/src/styles.css`: `--kw-bg`, `--kw-surface`, `--kw-surface-raised`, `--kw-border`, `--kw-text`, `--kw-muted`, `--kw-accent`, `--kw-radius`.

## Shared CSS component classes
- Page structure: `kw-page`, `kw-page-header`, `kw-page-title`, `kw-page-description`
- Panels: `kw-panel`, `kw-panel-header`, `kw-section-title`
- Buttons: `kw-button kw-button-primary`, `kw-button kw-button-secondary`
- Forms: `kw-label`, `kw-input`
- Tables: `kw-table-wrap`, `kw-table`
- Navigation: `kw-tabs`, `kw-tab`, `kw-tab-active`
- States: `kw-empty`, `kw-skeleton`

## Shell
Existing role-filtered navigation, mobile menu and user/password controls are preserved. Added a consistent desktop workspace context bar, a keyboard skip link and main-content focus target.

## Migration rules
1. Keep data-fetching, permissions, financial rules and routes unchanged during visual migration.
2. Apply shared components to one feature at a time; don't rewrite business logic as part of styling.
3. Test keyboard navigation, responsive layouts and empty/loading/error states.
4. Verify `cd web && npm run build` and relevant regression tests before merging.
5. The Account Workspace redesign lives in a separate PR and is not included in this branch.

## Future increments
- Navigation grouping and sidebar collapse with user preferences.
- Angular standalone UI components for headers, tables, tabs, drawers, notifications and form steps.
- Product, warehouse, supplier, purchase order and accounting screen migrations.
- Accessibility and E2E regression suite.

## Phase 1 continuation — navigation and Angular components
- Desktop sidebar can collapse to icon-only mode; the mobile drawer remains full-width.
- Navigation labels are grouped by workspace category without changing existing role filtering.
- `WorkspaceHeaderComponent` is available at `web/src/app/shared/ui/workspace-header.component.ts`.

Example:
```html
<app-workspace-header title="Products" description="Manage the product catalog" eyebrow="OPERATIONS">
  <a workspace-actions routerLink="/products/new" class="kw-button kw-button-primary">New product</a>
</app-workspace-header>
```

Import `WorkspaceHeaderComponent` into the consuming standalone component's `imports` array. Migration of existing pages is intentionally deferred to later increments.

### Checks before merge
- `cd web && npm run build`
- Test supplier, accountant, admin and employee sidebar visibility.
- Test mobile navigation, desktop compact mode and keyboard focus.
- Check responsive tables and forms on narrow viewports.

## Phase 1 component library (implemented)
Standalone Angular components in `web/src/app/shared/ui/`:
- `WorkspaceHeaderComponent`: title, eyebrow, description, projected actions.
- `WorkspaceStatusComponent`: accessible status text and tone (neutral/success/warning/danger/info).
- `WorkspaceEmptyStateComponent`: empty-state heading, guidance and projected action.
- `WorkspaceDialogComponent`: modal shell with title, close output and action slot.
- `WorkspaceTabsComponent`: controlled navigation tabs with selected output.
- `WorkspaceTableComponent`: consistent table shell with projected table markup.
- `WorkspaceFilterBarComponent`: shared filter container.

### Sidebar
The desktop sidebar is collapsible and saves its state to `localStorage` key `kora.sidebar.collapsed` (storage failures are ignored). Active items receive visual emphasis; mobile drawer behavior and role-based visibility remain intact.

### Known follow-ups
- Components are ready for adoption; migrating each feature page is **Phase 2+**.
- The generic dialog is a presentation shell, not yet a full focus-trapping modal; critical workflows should retain their existing tested dialogs until focus management is implemented.
- No production build or browser E2E run has been executed through the connector. Keep PR in draft until CI/local verification succeeds.

### Manual acceptance checklist
- [ ] `cd web && npm ci && npm run build`
- [ ] Desktop: sidebar collapses, expands and survives reload.
- [ ] Mobile: drawer opens/closes, links remain readable.
- [ ] Admin, employee, accountant and supplier: correct links and permissions.
- [ ] Active route highlighted in navigation.
- [ ] Keyboard: skip link, focus ring, nav and modal controls.
- [ ] Reduced motion and print views remain usable.
- [ ] Dashboard and Accounts work unchanged.
