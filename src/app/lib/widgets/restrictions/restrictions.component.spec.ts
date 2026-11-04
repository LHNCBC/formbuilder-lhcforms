import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RestrictionsComponent } from './restrictions.component';

xdescribe('RestrictionsComponent', () => {
  let component: RestrictionsComponent;
  let fixture: ComponentFixture<RestrictionsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ RestrictionsComponent ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(RestrictionsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('RestrictionsComponent MIME occurrence metadata', () => {
  let component: RestrictionsComponent;
  const url = 'http://hl7.org/fhir/StructureDefinition/mimeType';

  beforeEach(() => {
    component = Object.create(RestrictionsComponent.prototype);
    component.dataType = 'attachment';
    (component as any).mimeExtensions = new Map();
    (component as any).nextMimeExtensionId = 0;
    component.formProperty = {properties: [], root: {getProperty: () => ({value: 'attachment'})}} as any;
  });

  for (const removed of [0, 1, 2]) {
    it(`should keep each surviving MIME occurrence's metadata when occurrence ${removed} is cleared or removed`, () => {
      const extensions: any[] = ['application/pdf', 'image/png', 'text/plain'].map((valueCode, index) => ({
        url, valueCode, id: `metadata-${index}`, _valueCode: {id: `primitive-${index}`}
      }));
      const expected = extensions.filter((_, index) => index !== removed);
      const rows = extensions.map(extension => component.getRestrictionValue(extension));
      rows[removed].value = '';

      component.updateOptionExtensions(extensions, 'mimeType', rows.filter(row => row.value !== ''));

      expect(extensions).toEqual(expected);
      // Removing the cleared row and editing a survivor must keep the same association.
      rows.splice(removed, 1);
      rows[0].value = 'image/jpeg';
      component.updateOptionExtensions(extensions, 'mimeType', rows);
      expect(extensions).toEqual([{...expected[0], valueCode: 'image/jpeg'}, expected[1]]);
    });
  }

  for (const id of [undefined, 'duplicate']) {
    it(`should distinguish equal MIME values with ${id ? 'duplicate' : 'missing'} extension ids`, () => {
      const extensions: any[] = ['first', 'second'].map(primitiveId => ({
        url, valueCode: 'application/pdf', ...(id ? {id} : {}), _valueCode: {id: primitiveId}
      }));
      const expected = {...extensions[1]};
      const rows = extensions.map(extension => component.getRestrictionValue(extension));
      component.updateOptionExtensions(extensions, 'mimeType', rows.slice(1));
      expect(extensions).toEqual([expected]);
      expect(component.updateOptionExtensions(extensions, 'mimeType', rows.slice(1))).toBeFalse();
    });
  }

  it('should move metadata with reordered rows and give a new occurrence its own extension', () => {
    const extensions: any[] = [
      {url, valueCode: 'application/pdf', id: 'pdf'}, {url, valueCode: 'image/png', id: 'png'}
    ];
    const rows = extensions.map(extension => component.getRestrictionValue(extension));
    rows.reverse();
    component.updateOptionExtensions(extensions, 'mimeType', rows);
    expect(extensions).toEqual([
      {url, valueCode: 'image/png', id: 'png'}, {url, valueCode: 'application/pdf', id: 'pdf'}
    ]);
    rows[1] = {operator: 'mimeType', value: 'text/plain'};
    component.updateOptionExtensions(extensions, 'mimeType', rows);
    expect(extensions).toEqual([
      {url, valueCode: 'image/png', id: 'png'}, {url, valueCode: 'text/plain'}
    ]);
  });
});
