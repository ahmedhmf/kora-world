import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Consistent heading for workspace pages.
 * Actions are projected into the named [workspace-actions] slot.
 */
@Component({
  selector: 'app-workspace-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="kw-page-header">
      <div class="min-w-0">
        @if (eyebrow()) {
          <p class="mb-1 text-xs font-semibold uppercase tracking-widest text-red-400">{{ eyebrow() }}</p>
        }
        <h1 class="kw-page-title">{{ title() }}</h1>
        @if (description()) {
          <p class="kw-page-description">{{ description() }}</p>
        }
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <ng-content select="[workspace-actions]" />
      </div>
    </header>
  `,
})
export class WorkspaceHeaderComponent {
  readonly title = input.required<string>();
  readonly description = input<string>('');
  readonly eyebrow = input<string>('');
}
