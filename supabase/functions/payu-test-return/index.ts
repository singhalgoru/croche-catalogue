Deno.serve(request => {
  if (request.method !== 'POST') return new Response('Method not allowed.', { status: 405 });
  const origin = Deno.env.get('PAYU_TEST_RETURN_ORIGIN') || 'https://luviacreations.com';
  let destination: URL;
  try {
    const url = new URL(origin);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || !(url.origin === 'https://luviacreations.com' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
      return new Response('Invalid test return configuration.', { status: 500 });
    }
    destination = new URL('/?payu_test_return=1#admin', url);
  } catch {
    return new Response('Invalid test return configuration.', { status: 500 });
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: destination.href,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
});
