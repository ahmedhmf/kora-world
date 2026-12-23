// Egypt-only delivery market. Canonical display names are independent of historic rate keys.
// Governorates: https://www.presidency.eg/en/مصر/خريطة-المحافظات/
const definitions: readonly [string,string,...string[]][] = [
  ['Alexandria','الإسكندرية','Alex','الاسكندرية'],
  ['Aswan','أسوان','اسوان'],
  ['Asyut','أسيوط','Assiut','Asyout','اسيوط'],
  ['Beheira','البحيرة','Behera','El Beheira'],
  ['Beni Suef','بني سويف','Beni Sweif'],
  ['Cairo','القاهرة','Al Qahirah','Al Qahira'],
  ['Dakahlia','الدقهلية','Daqahlia','Dakahliya'],
  ['Damietta','دمياط','Dumyat'],
  ['Faiyum','الفيوم','Fayoum','Fayum','Faiyum'],
  ['Gharbia','الغربية','Gharbiya'],
  ['Giza','الجيزة','Gizeh'],
  ['Ismailia','الإسماعيلية','Ismailiya','الاسماعيلية'],
  ['Kafr El Sheikh','كفر الشيخ','Kafr El-Sheikh','Kafr al Sheikh'],
  ['Luxor','الأقصر','الاقصر'],
  ['Matrouh','مطروح','Marsa Matrouh','Matruh'],
  ['Minya','المنيا','Minia','El Minya'],
  ['Monufia','المنوفية','Menoufia','Menofia','Monofia','Menufia'],
  ['New Valley','الوادي الجديد','Al Wadi Al Jadid','El Wadi El Gedid'],
  ['North Sinai','شمال سيناء'],
  ['Port Said','بورسعيد','Portsaid'],
  ['Qalyubia','القليوبية','Qalyubiya','Qalyoubia','Kalyoubia','Qalyubia'],
  ['Qena','قنا','Kena'],
  ['Red Sea','البحر الأحمر','البحر الاحمر','Al Bahr Al Ahmar'],
  ['Sharqia','الشرقية','Sharkia','Sharqiya','Sharkiya','El Sharkia'],
  ['Sohag','سوهاج','Suhag'],
  ['South Sinai','جنوب سيناء'],
  ['Suez','السويس'],
];
const normalize=(value:string)=>value.trim().toLowerCase().replace(/[-_\s]+/g,' ').replace(/[أإآ]/g,'ا');
export const egyptGovernorates=definitions.map(([nameEn,nameAr])=>({value:nameEn,nameEn,nameAr}));
export function egyptRegion(value:string){
  const found=definitions.find(names=>names.some(name=>normalize(name)===normalize(value)));
  return found?{value:found[0],nameEn:found[0],nameAr:found[1]}:null;
}
export function shippingRegionLabel(value:string){
  const region=egyptRegion(value);
  // Preserve the actual stored rate key for quote/order requests, including legacy names.
  return {value,nameEn:region?.nameEn??value,nameAr:region?.nameAr??value};
}
export function shippingRegionCatalog(){
  return [{code:'EG' as const,nameEn:'Egypt',nameAr:'مصر',regions:egyptGovernorates}];
}
