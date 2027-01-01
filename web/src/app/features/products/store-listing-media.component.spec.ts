import { ComponentFixture,TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController,provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute,convertToParamMap,provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { DialogService } from '../../core/services/dialog.service';
import { ListingMedia,ListingView } from '../../core/models/store-listing.model';
import { StoreListingComponent } from './store-listing.component';
const base='http://localhost:3000';
const a:ListingMedia={id:'11111111-1111-4111-8111-111111111111',isPrimary:true,approved:false,position:0,altEn:'',altAr:'',hasFile:true,width:100,height:100};
const b:ListingMedia={...a,id:'22222222-2222-4222-8222-222222222222',isPrimary:false,position:1};
const text={name:'Sample',description:'Sample',shortDescription:'',seoTitle:'',seoDescription:''};
const view:ListingView={target:{kind:'group',id:10,label:'Sample'},listing:{id:5,revision:1,slug:'sample',content:{en:text,ar:text},
  category:'football',featured:false,sortOrder:0,packedWeightG:null,packedLengthMm:null,packedWidthMm:null,packedHeightMm:null,state:'draft',updatedAt:'',publishedAt:null},
  variants:[{productId:23,articleNumber:'SAMPLE-RED',sizeLabel:'5',colorLabel:'Red',isActive:true,amountMinor:100,selected:true}],media:[a,b],staleVariantIds:[],issues:['Approve image'],preview:null};
describe('Store listing catalog gallery UI',()=>{
  let fixture:ComponentFixture<StoreListingComponent>;let http:HttpTestingController;
  const user=signal({role:'admin'});
  beforeEach(()=>{
    user.set({role:'admin'});
    TestBed.configureTestingModule({imports:[StoreListingComponent],providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),
      {provide:AuthService,useValue:{currentUser:user}},{provide:DialogService,useValue:{confirm:async()=>true}},
      {provide:ActivatedRoute,useValue:{paramMap:of(convertToParamMap({kind:'group',id:'10'}))}}]});
    http=TestBed.inject(HttpTestingController);
  });
  afterEach(()=>{fixture?.destroy();http.verify();});
  function mount(initial:ListingView=view){fixture=TestBed.createComponent(StoreListingComponent);fixture.detectChanges();http.expectOne(base+'/store-listings/group/10').flush(initial);fixture.detectChanges();return fixture.componentInstance;}
  function reload(){http.expectOne(base+'/store-listings/group/10').flush({...view,listing:{...view.listing!,revision:2}});fixture.detectChanges();}
  it('uploads multipart file with listing revision, then refreshes',()=>{
    const c=mount();const file=new File(['sample'],'sample.png',{type:'image/png'});
    c.uploadImage({target:{files:[file],value:'sample.png'}} as unknown as Event);
    const req=http.expectOne(base+'/catalog-media/5/upload');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.get('revision')).toBe('1');
    expect(req.request.body.get('file').name).toBe('sample.png');
    req.flush({revision:2});reload();
  });
  it('reorders, selects primary and saves both alt descriptions',()=>{
    const c=mount();c.moveImage(1,-1);c.setPrimary(b.id);c.editAlt(b.id,'altAr','كرة');c.saveGallery();
    const req=http.expectOne(base+'/catalog-media/5/gallery');
    expect(req.request.body).toEqual({revision:1,items:[{id:b.id,isPrimary:true,altEn:'',altAr:'كرة'},{id:a.id,isPrimary:false,altEn:'',altAr:''}]});
    req.flush({revision:2});reload();
  });
  it('uploads directly for a selected SKU and assigns an existing image',()=>{
    const c=mount();const file=new File(['sample'],'red.png',{type:'image/png'});
    expect(fixture.nativeElement.querySelector('[data-variant-upload="23"]')).not.toBeNull();
    c.uploadImage({target:{files:[file],value:'red.png'}} as unknown as Event,23);
    const upload=http.expectOne(base+'/catalog-media/5/upload?productId=23');
    expect(upload.request.body.get('file').name).toBe('red.png');
    upload.flush({revision:2});reload();
    c.assignImage(b.id,23,true);
    expect(c.variantImages(23).map(m=>m.id)).toEqual([b.id]);
    c.saveGallery();
    const save=http.expectOne(base+'/catalog-media/5/gallery');
    expect(save.request.body.items[1].variantIds).toEqual([23]);
    save.flush({revision:3});reload();
  });
  it('approves only as administrator and removes with confirmation',async()=>{
    const c=mount();user.set({role:'employee'});await c.approveImage(a,true);http.expectNone(base+'/catalog-media/5/'+a.id+'/approval');
    user.set({role:'admin'});await c.approveImage(a,true);const req=http.expectOne(base+'/catalog-media/5/'+a.id+'/approval');
    expect(req.request.body).toEqual({revision:1,approved:true});req.flush({revision:2});reload();
    await c.removeImage(a);const del=http.expectOne(base+'/catalog-media/5/'+a.id+'?revision=2');expect(del.request.method).toBe('DELETE');del.flush({revision:3});reload();
  });
  it('provides only SKU GIF slots and uploads the selected SKU',async()=>{
    const c=mount();
    expect(fixture.nativeElement.querySelector('[data-rotation-upload="model"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-rotation-upload="23"]')).not.toBeNull();
    const file=new File(['sample'],'red.gif',{type:'image/gif'});
    await c.uploadRotation({target:{files:[file],value:'red.gif'}} as unknown as Event,23);
    const req=http.expectOne(base+'/catalog-media/5/rotation/upload?productId=23');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.get('file').name).toBe('red.gif');
    expect(req.request.body.get('revision')).toBe('1');
    req.flush({revision:2});reload();
  });
  it('reassigns a saved legacy GIF explicitly instead of offering a model upload',async()=>{
    const saved={id:a.id,productId:null,approved:true,width:64,height:64,columns:2,delays:[100,200]};
    const c=mount({...view,rotations:[saved]});
    expect(fixture.nativeElement.querySelectorAll('[data-rotation-upload]').length).toBe(1);
    await c.assignLegacyRotation(23);
    const req=http.expectOne(base+'/catalog-media/5/rotation/'+a.id+'/assign');
    expect(req.request.method).toBe('PUT');expect(req.request.body).toEqual({revision:1,productId:23});
    req.flush({revision:2});reload();
  });
  it('protects unsaved listing edits from gallery actions',()=>{
    const c=mount();c.update('slug','unsaved');c.moveImage(1,-1);expect(c.galleryDirty()).toBe(false);expect(c.mediaEditable()).toBe(false);
  });
});
