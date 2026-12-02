import { handleCCAvenueTestCheckout } from '../_shared/ccavenueTestCheckout.ts';

Deno.serve(request => handleCCAvenueTestCheckout(request, 'recover'));
