Deno.serve(request => {
  if (request.method !== 'POST') return new Response('Method not allowed.', { status: 405 });
  return new Response(null, {
    status: 303,
    headers: {
      Location: 'https://luviacreations.com/?easebuzz_test_return=1#admin',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
});
