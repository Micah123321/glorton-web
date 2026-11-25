import {defineConfig} from 'vite';
export default defineConfig({
 cacheDir:'.local/vite-cache',
 server:{proxy:{'/api':{target:'http://127.0.0.1:8787',changeOrigin:true,ws:true,configure(proxy){proxy.on('proxyReqWs',(proxyReq,request)=>{if(request.headers.origin==='http://'+request.headers.host)proxyReq.setHeader('Origin','http://127.0.0.1:8787');});proxy.on('proxyReq',(proxyReq,request)=>{if(request.headers.origin==='http://'+request.headers.host)proxyReq.setHeader('Origin','http://127.0.0.1:8787');});}}}},
});
