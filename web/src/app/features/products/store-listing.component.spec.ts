import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { DialogService } from '../../core/services/dialog.service';
import { ListingView } from '../../core/models/store-listing.model';
import { StoreListingComponent } from './store-listing.component';

const base = 'http://localhost:3000/store-listings';
const view: ListingView = { target:{kind:'group',id:10,label:'Sample Derby'},listing:null,
  variants:[{productId:7,articleNumber:'SAMPLE-7',sizeLabel:'5',colorLabel:null,isActive:true,amountMinor:319900,selected:false}],
  media:[],staleVariantIds:[],issues:['Save a draft to check publication readiness.'],preview:null };
describe('Store listing UI', () => {
  let fixture: ComponentFixture<StoreListingComponent>;
  let http: HttpTestingController;
  const user = signal({role:'admin'});
  beforeEach(() => {
    user.set({role:'admin'});
    TestBed.configureTestingModule({imports:[StoreListingComponent],providers:[
      provideHttpClient(),provideHttpClientTesting(),provideRouter([]),
      {provide:AuthService,useValue:{currentUser:user}}, {provide:DialogService,useValue:{confirm:async()=>true}},
      {provide:ActivatedRoute,useValue:{paramMap:of(convertToParamMap({kind:'product',id:'7'}))}},
    ]});
    http=TestBed.inject(HttpTestingController);
  });
  afterEach(()=>{fixture?.destroy();http.verify();});
  function mount(v=view) {
    fixture=TestBed.createComponent(StoreListingComponent); fixture.detectChanges();
    http.expectOne(base+'/product/7').flush(v); fixture.detectChanges();
    return fixture.componentInstance;
  }
  it('resolves group and saves bilingual incomplete draft with the canonical target and selected SKU',()=>{
    const c=mount();
    c.updateText('name','Sample Derby');
    c.locale.set('ar'); c.updateText('name','كرة');
    c.updateSpecification('construction','en','Thermally bonded');
    expect(c.incompleteSpecification('construction')).toBe(true);
    c.updateSpecification('construction','ar','ملحومة حرارياً');
    expect(c.specificationCount()).toBe(1);
    c.updateFaq('cleaning','en','Fixture answer');
    expect(c.incompleteFaq('cleaning')).toBe(true);
    c.updateFaq('cleaning','ar','إجابة تجريبية');
    expect(c.faqCount()).toBe(1);
    c.select(7,true); c.save();
    const req=http.expectOne(base+'/group/10');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body.content.en.name).toBe('Sample Derby');
    expect(req.request.body.content.ar.name).toBe('كرة');
    expect(req.request.body.variantIds).toEqual([7]);
    expect(req.request.body.content.publicSpecifications).toEqual({construction:{en:'Thermally bonded',ar:'ملحومة حرارياً'}});
    expect(req.request.body.content.publicFaqs).toEqual({cleaning:{en:'Fixture answer',ar:'إجابة تجريبية'}});
    req.flush({...view,issues:['Add an approved primary catalog image (Step 1.4).']});
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('approved primary catalog image');
  });
  it('displays exact retail price and blocks publish when readiness is incomplete',async()=>{
    const c=mount();
    expect(fixture.nativeElement.textContent).toContain('3199.00 EGP');
    await c.transition('published');
    http.expectNone(base+'/group/10/state');
  });
  it('employee cannot transition listing state',async()=>{
    user.set({role:'employee'});
    const c=mount();
    await c.transition('archived');
    http.expectNone(base+'/group/10/state');
    expect(fixture.nativeElement.textContent).toContain('An administrator manages publication status');
  });
});
