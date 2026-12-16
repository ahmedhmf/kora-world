import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-workspace-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" (click)="closed.emit()" role="presentation">
        <section role="dialog" aria-modal="true" [attr.aria-label]="title()" class="w-full max-w-lg rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl" (click)="$event.stopPropagation()">
          <header class="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
            <h2 class="text-lg font-semibold text-white">{{ title() }}</h2>
            <button type="button" class="kw-button kw-button-secondary" (click)="closed.emit()" aria-label="Close dialog">Close</button>
          </header>
          <div class="p-5"><ng-content /></div>
          <footer class="flex flex-wrap justify-end gap-2 border-t border-zinc-800 px-5 py-4"><ng-content select="[dialog-actions]" /></footer>
        </section>
      </div>
    }
  `,
})
export class WorkspaceDialogComponent {
  readonly title = input.required<string>();
  readonly open = input<boolean>(false);
  readonly closed = output<void>();
}
