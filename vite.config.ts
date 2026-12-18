import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  cacheDir: 'node_modules/.vite-hsf-preview',
  plugins: [react(), cloudflare(), {
    name: 'hsf-local-watch',
    configureServer(server) {
      const http=server.httpServer;
      if(!http || process.env.CLOUDFLARE_ENV) return;
      http.once('listening',()=>{
        const address=http.address();
        if(!address||typeof address==='string'||!['127.0.0.1','::1'].includes(address.address))return;
        const origin='http://'+(address.address==='::1'?'[::1]':'127.0.0.1')+':'+address.port;
        const tick=async()=>{
          try{
            const result=await fetch(origin+'/api/dev/watch-tick',{method:'POST',headers:{'X-HSF-Client':'web'},redirect:'error'});
            if(!result.ok)console.warn('Watch check unavailable',result.status);
          }catch{console.warn('Local watch will retry');}
        };
        const start=setTimeout(tick,8000),timer=setInterval(tick,3600000);
        http.once('close',()=>{clearTimeout(start);clearInterval(timer)});
      });
    }
  }],
  server: { port: 5173 },
});
