import {OnlineOrder,ShippingBooking} from '../../core/models/online-order.model';
// No HTML interpolation of customer-provided fields. Only local document content, no external resources.
export function printPackingLabel(order:OnlineOrder,booking:ShippingBooking):boolean{
 const w=window.open('','_blank','width=550,height=720');
 if(!w)return false;
 w.opener=null;
 const doc=w.document;doc.title='KORA packing label';
 const style=doc.createElement('style');style.textContent='@page{size:100mm 150mm;margin:5mm}body{font:13px Arial,sans-serif;color:#111;max-width:90mm;margin:8mm auto}h1{font-size:26px;margin:0}h2{font-size:15px;margin-top:12px;border-top:1px solid #111;padding-top:8px}p{margin:5px 0;overflow-wrap:anywhere;white-space:pre-wrap} .tracking{font-size:17px;font-weight:bold} @media print{body{margin:0}}';doc.head.append(style);
 const add=(tag:string,text:string,cls?:string)=>{const el=doc.createElement(tag);el.textContent=text;if(cls)el.className=cls;el.dir='auto';doc.body.append(el);};
 add('h1','KORA®');add('p','Internal packing label · '+order.orderNumber);add('p',booking.providerName);add('p',booking.trackingNumber,'tracking');
 add('h2','Deliver to / عنوان التوصيل');add('p',order.customerName);add('p',order.customerPhone);add('p',order.shippingAddress);add('p',order.shippingCity+', '+order.shippingGovernorate+', Egypt');
 add('h2','Payment / الدفع');add('p',order.paymentMethod==='cod'&&order.paymentStatus==='pending'?'COD: '+(order.totalMinor/100).toFixed(2)+' EGP':'Payment recorded · Do not collect cash');
 add('p','Items: '+order.lines.reduce((sum,l)=>sum+l.quantity,0));add('p','For external couriers, attach the official carrier label separately.');
 w.focus();w.print();return true;
}
