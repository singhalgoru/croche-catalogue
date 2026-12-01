import type { Cart } from '../types/cart';
import { hasRepeatedAddressText, isRepeatedPhone } from './customer';

export function cartQualityFlags(cart: Cart): string[] {
  const flags: string[] = [];
  const details = cart.deliveryDetails;
  if (details) {
    if (isRepeatedPhone(details.phone.trim())) flags.push('Repeated-digit phone number');
    if (hasRepeatedAddressText(details.addressLine1)) flags.push('Repeated text in street address');
    if (/^(?:abc|test|asdf|qwerty)$/i.test(details.name.trim())) flags.push('Name may be a placeholder');
    if (/@(?:example\.(?:com|org|net)|[^@]+\.(?:invalid|test|example|localhost))$/i.test(details.email.trim())) {
      flags.push('Email uses a reserved example domain');
    }
  }
  if (cart.deliveryPinCode && cart.deliveryPinCheckedAt && !cart.deliveryPinLocation) {
    flags.push('Pincode postal area could not be confirmed');
  }
  return flags;
}
