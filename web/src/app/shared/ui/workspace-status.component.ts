import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type WorkspaceStatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

@Component({
  selector: 'app-workspace-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium" [class]="toneClass()">
    <span class="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true"></span>{{ label() }}
  </span>`,
})
export class WorkspaceStatusComponent {
  readonly label = input.required<string>();
  readonly tone = input<WorkspaceStatusTone>('neutral');
  readonly toneClass = computed(() => ({
    neutral: 'border-zinc-700 bg-zinc-800 text-zinc-300',
    success: 'border-emerald-800 bg-emerald-950/60 text-emerald-300',
    warning: 'border-amber-800 bg-amber-950/60 text-amber-300',
    danger: 'border-red-800 bg-red-950/60 text-red-300',
    info: 'border-sky-800 bg-sky-950/60 text-sky-300',
  })[this.tone()]);
}
