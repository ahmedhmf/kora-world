import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { CommerceWorkspaceComponent } from './commerce-workspace.component';

describe('E-commerce workspace',()=>{
  it('renders actual listing readiness and supports paginated results',()=>{
    const row={kind:'sku',id:7,label:'Derby',state:'published',slug:'derby',category:'football',selected:1,variants:1,ready:false,issues:['Add an approved primary catalog image.']};
    const getCommerceListings=vi.fn().mockReturnValueOnce(of({items:[row],nextOffset:25})).mockReturnValueOnce(of({items:[{...row,id:8,label:'Drill',state:'draft'}],nextOffset:null}));
    TestBed.configureTestingModule({imports:[CommerceWorkspaceComponent],providers:[
      provideRouter([]),
      {provide:ApiService,useValue:{getCommerceListings}},{provide:AuthService,useValue:{currentUser:()=>({role:'admin'})}},
    ]});
    TestBed.inject(ActivatedRoute).snapshot.data={page:'listings'};
    const fixture=TestBed.createComponent(CommerceWorkspaceComponent);fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Published · blocked');
    expect(fixture.nativeElement.textContent).toContain('Add an approved primary catalog image.');
    fixture.componentInstance.load(true);fixture.detectChanges();
    expect(getCommerceListings).toHaveBeenLastCalledWith('','',25);
    expect(fixture.nativeElement.textContent).toContain('Drill');
    expect(fixture.componentInstance.nextOffset()).toBeNull();
  });
});
