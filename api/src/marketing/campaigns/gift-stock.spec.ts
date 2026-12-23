import { DataSource,EntityManager } from 'typeorm';
import { WarehouseService } from '../../warehouse/warehouse.service';

describe('Gift stock protection',()=>{
  const line={productId:1,locationId:1,warehouseId:1,quantity:2};
  function setup(free=10,online=0,held=0,retail=0){
    const query=jest.fn(async(sql:string)=>{
      if(sql.includes('is_active FROM products'))return [{id:1,is_active:true}];
      if(sql.includes('GREATEST'))return [{locationId:1,warehouseId:1,free}];
      if(sql.includes('allocation_revisions'))return [{online,b2b:0,retail,buffer:0}];
      if(sql.includes('sum(l.quantity)'))return [{held}];
      return [];
    });
    const m={query} as unknown as EntityManager;
    const svc=new WarehouseService({} as DataSource);
    const issue=jest.spyOn(svc,'recordInTransaction').mockResolvedValue({movement:{id:'10'},quantityBefore:10,quantityAfter:8});
    return {svc,m,issue};
  }
  it.each([[10,9,0,0],[1,0,0,0],[10,0,0,9]])('rejects insufficient free or unallocated quantities (%i,%i,%i,%i)',async(free,online,held,retail)=>{
    const {svc,m,issue}=setup(free,online,held,retail);
    await expect(svc.issueMarketingGiftInTransaction(m,[line],'MKT-GIFT-1',1)).rejects.toThrow('Insufficient');
    expect(issue).not.toHaveBeenCalled();
  });
  it('does not count held online stock twice',async()=>{
    const {svc,m,issue}=setup(5,5,3);
    await expect(svc.issueMarketingGiftInTransaction(m,[line],'MKT-GIFT-1',1)).resolves.toEqual([{productId:1,locationId:1,movementId:'10'}]);
    expect(issue).toHaveBeenCalledWith(m,1,'issue',expect.objectContaining({quantity:2,reference:'MKT-GIFT-1'}),1);
  });
  it('rejects duplicate lines before any issue',async()=>{
    const {svc,m,issue}=setup();
    await expect(svc.issueMarketingGiftInTransaction(m,[line,line],'MKT-GIFT-1',1)).rejects.toThrow('unique');
    expect(issue).not.toHaveBeenCalled();
  });
});
