import { CommerceOrdersService } from './commerce-orders.service';
import { egyptRegion, shippingRegionCatalog, shippingRegionLabel } from './shipping-regions';
describe('Egypt shipping regions',()=>{
  it('lists the 27 unique Egypt governorates with Arabic and English names',()=>{
    const [country]=shippingRegionCatalog();
    expect(country.code).toBe('EG');
    expect(country.regions).toHaveLength(27);
    expect(new Set(country.regions.map(r=>r.value)).size).toBe(27);
    expect(country.regions.every(r=>r.nameEn&&r.nameAr)).toBe(true);
    expect(egyptRegion('Sharkia')?.value).toBe('Sharqia');
    expect(egyptRegion('القاهرة')?.value).toBe('Cairo');
    expect(shippingRegionLabel('شمال سيناء')).toEqual({value:'شمال سيناء',nameEn:'North Sinai',nameAr:'شمال سيناء'});
    expect(shippingRegionLabel('Legacy zone')).toEqual({value:'Legacy zone',nameEn:'Legacy zone',nameAr:'Legacy zone'});
  });
  const base={country:'EG',governorate:'Cairo',rateMinor:5000,freeFromMinor:null,active:true,revision:0};
  it('rejects unsupported countries and unrecognized new structured regions',async()=>{
    const transaction=jest.fn(),service=new CommerceOrdersService({transaction} as any,{} as any);
    await expect(service.saveShippingRate({...base,country:'DE'},1)).rejects.toThrow('Only Egypt');
    await expect(service.saveShippingRate({...base,governorate:'Not a governorate'},1)).rejects.toThrow('Select a governorate');
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects duplicate canonical region when a legacy alias exists',async()=>{
    const query=jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{governorate:'القاهرة'}]);
    const service=new CommerceOrdersService({transaction:(_fn:any)=>_fn({query})} as any,{} as any);
    await expect(service.saveShippingRate(base,1)).rejects.toThrow('already exists');
    expect(query).toHaveBeenCalledTimes(3);
  });
  it('allows editing a legacy custom rate without renaming it',async()=>{
    const query=jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{id:12,revision:2}]).mockResolvedValueOnce([]).mockResolvedValueOnce([{governorate:'Legacy zone'}]);
    const service=new CommerceOrdersService({transaction:(_fn:any)=>_fn({query})} as any,{} as any);
    await expect(service.saveShippingRate({...base,governorate:'Legacy zone',revision:2},1)).resolves.toEqual([{governorate:'Legacy zone',country:'EG',regionName:null}]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE commerce_shipping_rates'),[12,'Legacy zone',5000,null,true,1]);
  });
});
