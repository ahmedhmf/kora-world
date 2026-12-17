import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

export interface WorkspaceTab { id: string; label: string; disabled?: boolean; }

@Component({
  selector: 'app-workspace-tabs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<nav class="kw-tabs" aria-label="Workspace sections">
    @for (tab of tabs(); track tab.id) {
      <button type="button" class="kw-tab" [class.kw-tab-active]="active() === tab.id"
        [attr.aria-current]="active() === tab.id ? 'page' : null"
        [disabled]="tab.disabled" (click)="selected.emit(tab.id)">{{ tab.label }}</button>
    }
  </nav>`,
})
export class WorkspaceTabsComponent {
  readonly tabs = input.required<readonly WorkspaceTab[]>();
  readonly active = input.required<string>();
  readonly selected = output<string>();
}
