import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'app-workspace-empty-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<section class="kw-empty" role="status">
    <h2 class="text-base font-semibold text-zinc-200">{{ title() }}</h2>
    @if (description()) { <p class="mx-auto mt-2 max-w-md text-sm text-zinc-400">{{ description() }}</p> }
    <div class="mt-4"><ng-content /></div>
  </section>`,
})
export class WorkspaceEmptyStateComponent {
  readonly title = input.required<string>();
  readonly description = input<string>('');
}
