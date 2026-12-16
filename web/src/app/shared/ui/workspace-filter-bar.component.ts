import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-workspace-filter-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<section class="mb-5 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4" aria-label="Filters">
    <ng-content />
  </section>`,
})
export class WorkspaceFilterBarComponent {}
