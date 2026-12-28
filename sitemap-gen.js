import fs from 'node:fs';
const domain = (process.env.SITE_URL||'https://aethexflow.online').replace(/\/$/,'');
const data = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+domain+'/</loc></url></urlset>';
fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/sitemap.xml',data);
fs.writeFileSync('dist/robots.txt','User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /aethi/\nSitemap: '+domain+'/sitemap.xml\n');
