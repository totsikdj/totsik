// salaclub-seven.vercel.app abre direto a página do Sala Club (sem mudar o endereço na barra).
// Em qualquer outro endereço (ex.: totsik-seven.vercel.app) nada muda.
export const config = { matcher: '/' };

export default function middleware(request) {
  const url = new URL(request.url);
  if (url.hostname === 'salaclub-seven.vercel.app') {
    return new Response(null, { headers: { 'x-middleware-rewrite': new URL('/sala-club', url).toString() } });
  }
}
