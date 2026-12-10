import { record } from './shiprocket.ts';

export type CourierOriginProvider = 'shiprocket' | 'delhivery' | 'dtdc';
export type CourierOrigin = {
  id: string; provider: CourierOriginProvider; nickname: string; pincode: string;
  details: Record<string, string>;
};

function text(value: unknown, label: string, maximum: number, optional = false): string {
  if (typeof value !== 'string' || value.trim().length > maximum || (!optional && !value.trim())) {
    throw new Error(`Enter a valid ${label}.`);
  }
  return value.trim();
}

export function parseCourierOrigin(value: unknown): CourierOrigin {
  const origin = record(value);
  const provider = origin.provider;
  if (provider !== 'shiprocket' && provider !== 'delhivery' && provider !== 'dtdc') {
    throw new Error('Invalid courier pickup address.');
  }
  const id = text(origin.id,'pickup address ID',100);
  const nickname = text(origin.nickname,'pickup nickname',100);
  const pincode = text(origin.pincode,'pickup pincode',6);
  if (!/^[1-9]\d{5}$/.test(pincode)) throw new Error('Enter a valid pickup pincode.');
  const input = record(origin.details);
  let details: Record<string, string>;
  if (provider === 'delhivery') {
    details = { warehouse: text(input.warehouse,'registered warehouse name',100) };
  } else if (provider === 'shiprocket') {
    details = {
      warehouse: text(input.warehouse,'registered pickup name',100),
      name: text(input.name,'pickup contact name',100),
      phone: text(input.phone,'pickup phone',30),
      address_line_1: text(input.address_line_1,'pickup address',200),
      address_line_2: text(input.address_line_2,'pickup address line 2',200,true),
      city: text(input.city,'pickup city',100),
      state: text(input.state,'pickup state',100),
    };
  } else {
    details = {
      name: text(input.name,'pickup contact name',100),
      phone: text(input.phone,'pickup phone',10),
      address_line_1: text(input.address_line_1,'pickup address',200),
      address_line_2: text(input.address_line_2,'pickup address line 2',200,true),
      city: text(input.city,'pickup city',100),
      state: text(input.state,'pickup state',100),
    };
    if (!/^[6-9]\d{9}$/.test(details.phone)) throw new Error('Enter a valid DTDC pickup phone.');
  }
  return { id,provider,nickname,pincode,details };
}

export function shiprocketOrigins(value: unknown): CourierOrigin[] {
  const data = record(record(value).data);
  if (!Array.isArray(data.shipping_address)) throw new Error('Shiprocket returned an invalid pickup address list.');
  return data.shipping_address.map(raw => {
    const item = record(raw);
    if ((typeof item.id !== 'string' && typeof item.id !== 'number') || !/^[1-9]\d*$/.test(String(item.id))) {
      throw new Error('Shiprocket returned an invalid pickup address ID.');
    }
    return parseCourierOrigin({
      id: String(item.id),provider: 'shiprocket',nickname: item.pickup_location,
      pincode: String(item.pin_code),
      details: { warehouse: item.pickup_location,name: item.name,phone: String(item.phone ?? ''),
        address_line_1: item.address,address_line_2: item.address_2 ?? '',city: item.city,state: item.state },
    });
  });
}

export function pickupRegistration(value: unknown): { origin: CourierOrigin; request: Record<string, string> } {
  const input = record(value);
  if (input.provider !== 'shiprocket' && input.provider !== 'delhivery') throw new Error('Invalid courier registration.');
  const id = text(input.id,'pickup registration ID',36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Invalid pickup registration ID.');
  }
  const nickname = text(input.nickname,'pickup nickname',input.provider === 'shiprocket' ? 36 : 100);
  const pincode = text(input.pincode,'pickup pincode',6);
  const name = text(input.name,'pickup contact name',100);
  const phone = text(input.phone,'pickup phone',10);
  const email = text(input.email,'pickup email',254);
  const address = text(input.address_line_1,'pickup address',input.provider === 'shiprocket' ? 80 : 200);
  const address2 = text(input.address_line_2,'pickup address line 2',input.provider === 'shiprocket' ? 80 : 200,true);
  const city = text(input.city,'pickup city',100);
  const state = text(input.state,'pickup state',100);
  if (!/^[1-9]\d{5}$/.test(pincode) || !/^[6-9]\d{9}$/.test(phone) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter a valid pickup pincode, phone and email.');
  }
  const origin = parseCourierOrigin({ id,provider: input.provider,nickname,pincode,
    details: input.provider === 'delhivery' ? { warehouse: nickname } : {
      warehouse: nickname,name,phone,address_line_1: address,address_line_2: address2,city,state,
    } });
  const request: Record<string, string> = input.provider === 'shiprocket'
    ? { pickup_location: nickname,name,phone,email,address,address_2: address2,city,state,country: 'India',pin_code: pincode }
    : { name: nickname,registered_name: nickname,phone,email,address: [address,address2].filter(Boolean).join(', '),
      city,pin: pincode,country: 'India',return_address: [address,address2].filter(Boolean).join(', '),
      return_pin: pincode,return_city: city,return_state: state,return_country: 'India' };
  return { origin,request };
}
