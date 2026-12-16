import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Table shell with content projection; consumers own columns, rows and sorting. */
@Component({
  selector: 'app-workspace-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="kw-table-wrap" [attr.aria-label]="label()">
    <table class="kw-table"><ng-content /></table>
  </div>`,
})
export class WorkspaceTableComponent {
  readonly label = input<string>('Data table');
}
