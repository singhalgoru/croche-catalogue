const returnKeys = ['payu_test_return', 'ccavenue_test_return', 'phonepe_test_return', 'cashfree_test_return', 'easebuzz_test_return'];

export function hasGatewayTestReturn() {
  const search = new URLSearchParams(window.location.search);
  return returnKeys.some(key => search.has(key));
}
