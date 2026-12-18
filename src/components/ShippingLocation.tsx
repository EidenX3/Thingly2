import {bangladeshDistricts} from '../lib/bangladesh-districts.ts';
import {thanas} from '../lib/thanas.ts';

export function ShippingLocation({division,district,thana,onChange}:{
  division:string;district:string;thana:string;onChange:(division:string,district:string,thana:string)=>void;
}) {
  const districts=bangladeshDistricts[division]??[];
  const choices=districts.includes(district)?thanas[district]:[];
  const field=(label:string,value:string,options:readonly string[],change:(v:string)=>void)=>(
    <label className="grid min-w-0 gap-1 text-xs font-medium text-gray-700">{label} *
      <select required disabled={!options.length} value={value} onChange={e=>change(e.target.value)}
        className="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-normal focus:ring-2 focus:ring-indigo-500 disabled:bg-gray-100">
        <option value="">Select {label.split(' ')[0].toLowerCase()}</option>
        {options.map(name=><option key={name} value={name}>{name}</option>)}
      </select>
    </label>
  );
  return <>
    {field('Division / Area',division,Object.keys(bangladeshDistricts).sort(),v=>onChange(v,'',''))}
    {field('District',district,districts,v=>onChange(division,v,''))}
    {field('Thana / Upazila',thana,choices,v=>onChange(division,district,v))}
  </>;
}
