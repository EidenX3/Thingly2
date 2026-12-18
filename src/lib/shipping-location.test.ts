import test from 'node:test';
import assert from 'node:assert/strict';
import {bangladeshDistricts} from './bangladesh-districts.ts';
import {thanas} from './thanas.ts';
import {bodySchemas} from '../../server/validation.ts';

test('each district has selectable thanas and unrelated choices are rejected',()=>{
  const districts=Object.values(bangladeshDistricts).flat();
  assert.equal(new Set(districts).size,64);
  for(const name of districts) assert.ok(thanas[name]?.length,name);
  const address={fullName:'Example Buyer',phone:'01712345678',line1:'Test Road',state:'Dhaka',district:'Dhaka',city:'Dhanmondi',postalCode:'1205'};
  assert.ok(bodySchemas.address.safeParse(address).success);
  for(const change of [{district:''},{state:'Sylhet'},{district:'Gazipur'},{city:''},{postalCode:''}])
    assert.equal(bodySchemas.address.safeParse({...address,...change}).success,false);
});
