import {thanas} from './thanas.ts';
export const bangladeshDistricts: Record<string, readonly string[]> = {
  Dhaka: ['Dhaka','Faridpur','Gazipur','Gopalganj','Kishoreganj','Madaripur','Manikganj','Munshiganj','Narayanganj','Narsingdi','Rajbari','Shariatpur','Tangail'],
  Chattogram: ['Bandarban','Brahmanbaria','Chandpur','Chattogram','Cumilla',"Cox's Bazar",'Feni','Khagrachhari','Lakshmipur','Noakhali','Rangamati'],
  Rajshahi: ['Bogura','Joypurhat','Naogaon','Natore','Chapainawabganj','Pabna','Rajshahi','Sirajganj'],
  Khulna: ['Bagerhat','Chuadanga','Jashore','Jhenaidah','Khulna','Kushtia','Magura','Meherpur','Narail','Satkhira'],
  Barishal: ['Barguna','Barishal','Bhola','Jhalokathi','Patuakhali','Pirojpur'],
  Sylhet: ['Habiganj','Moulvibazar','Sunamganj','Sylhet'],
  Rangpur: ['Dinajpur','Gaibandha','Kurigram','Lalmonirhat','Nilphamari','Panchagarh','Rangpur','Thakurgaon'],
  Mymensingh: ['Jamalpur','Mymensingh','Netrokona','Sherpur'],
};

// The existing city column holds the selected thana for new addresses.
export function validLocation({state,district,city}:{state:string;district?:string;city:string}) {
  return !!district && Object.hasOwn(bangladeshDistricts,state) && bangladeshDistricts[state].includes(district) && thanas[district].includes(city);
}
