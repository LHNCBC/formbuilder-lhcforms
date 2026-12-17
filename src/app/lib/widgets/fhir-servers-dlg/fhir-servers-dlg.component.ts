/**
 * Dialog to select FHIR server from the list of servers.
 */
import { FormsModule } from '@angular/forms';
import { ChangeDetectorRef, Component, Input, inject } from '@angular/core';
import {NgbActiveModal, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {FHIRServer, FhirService} from '../../../services/fhir.service';
import { UserSpecifiedServerDlgComponent } from '../user-specified-server-dlg/user-specified-server-dlg.component';

@Component({
  imports: [FormsModule],
  selector: 'lfb-fhir-servers-dlg',
  template: `
    <div role="dialog" aria-labelledby="serverDlgTitle" aria-describedby="ServerListCaption">
      <div class="modal-header bg-primary">
        <h4 id="serverDlgTitle" class="modal-title text-white">Choose a FHIR server</h4>
        <button type="button" class="btn-close btn-close-white" aria-label="Close" (click)="dismiss()"></button>
      </div>
      <div class="modal-body">
        <table class="table table-sm table-striped table-bordered">
          <caption id="serverListCaption">List of available FHIR servers.</caption>
          <thead>
            <tr>
              <th scope="col"></th>
              <th scope="col">Fhir Server</th>
              <th scope="col">FHIR Version</th>
              <th scope="col">Description</th>
            </tr>
          </thead>
          <tbody>
            @for (fhirServer of fhirServerList; track fhirServer.id; let i = $index) {
              <tr>
                <th scope="row" class="align-middle">
                  <label class="m-0 p-0">
                    <input [attr.id]="fhirServer.endpoint" type="radio" [value]="fhirServer" name="fhirServer" [(ngModel)]="selectedServer" [ngModelOptions]="{standalone: true}">
                  </label>
                </th>
                <td class="align-middle"><label [attr.for]="fhirServer.endpoint">{{fhirServer.endpoint}}</label></td>
                <td class="align-middle">{{ fhirServer.version}}</td>
                <td class="align-middle">{{ fhirServer.desc}}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="modal-footer btn-group-sm border-0">
        <button type="button" class="btn btn-primary" (click)="addFHIRServer()">Add your FHIR server...</button>
        <button type="button" class="btn btn-primary" (click)="continue()">Continue</button>
        <button type="button" class="btn btn-primary" (click)="dismiss()">Cancel</button>
      </div>
    </div>
    `,
  styles: [`
    caption {
      caption-side: top;
      font-size: 130%;
    }
  `]
})
export class FhirServersDlgComponent {
  private changeDetector = inject(ChangeDetectorRef);
  private fhirService = inject(FhirService);
  private modalService = inject(NgbModal);
  private activeModal = inject(NgbActiveModal);


  @Input()
  fhirServerList: FHIRServer[];
  @Input()
  applySelection = true;
  selectedServer: FHIRServer;

  constructor() {
    this.fhirServerList = this.fhirService.fhirServerList;
    this.selectedServer = this.fhirService.getFhirServer();
  }


  /**
   * Button handler to add user specified FHIR server to the list.
   */
  addFHIRServer() {
    const modalRef = this.modalService.open(UserSpecifiedServerDlgComponent);
    modalRef.result.then((fhirServer: FHIRServer) => {
      if(!this.fhirService.hasFhirServer(fhirServer.endpoint)) {
        this.fhirService.addNewFhirServer(fhirServer, this.applySelection);
      }
      this.selectedServer = this.applySelection
        ? this.fhirService.getFhirServer()
        : this.fhirServerList.find(server => server.endpoint === fhirServer.endpoint);
      this.changeDetector.markForCheck();
    }, (cancelled) => {});
  }


  /**
   * Handler for continue button
   */
  continue() {
    if(this.applySelection) {
      this.fhirService.setFhirServer(this.selectedServer);
    }
    this.activeModal.close(this.selectedServer);
  }

  /**
   * Handle dialog dismiss
   */
  dismiss() {
    this.activeModal.close(false);
  }
}
