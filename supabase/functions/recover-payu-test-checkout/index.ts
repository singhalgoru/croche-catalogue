import { handlePayUTestCheckout } from '../_shared/payuTestCheckout.ts';

Deno.serve(request => handlePayUTestCheckout(request, 'recover'));
