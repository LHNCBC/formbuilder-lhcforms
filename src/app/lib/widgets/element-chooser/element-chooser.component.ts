import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import {SchemaFormModule, WidgetChooserComponent} from '@lhncbc/ngx-schema-form';

@Component({
  imports: [SchemaFormModule],
  selector: 'lfb-element-chooser',
  // eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection -- Schema Form assigns properties directly to the widget created in this host.
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<div #target></div>`,
  styles: []
})
export class ElementChooserComponent extends WidgetChooserComponent {
  @Input()
  nolabel = true;
  @Input()
  layout: string;
  @Input()
  labelWidthClass: string;
  @Input()
  controlWidthClass: string;
  @Input()
  booleanControlled = false;
  @Input()
  booleanLabel: string;

  override ngOnChanges(): void {
    this.container?.clear();
    if(this.widgetInfo?.id) {
      super.ngOnChanges();
    }
  }
}
